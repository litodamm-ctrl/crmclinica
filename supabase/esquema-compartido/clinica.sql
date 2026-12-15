-- Generado por scripts/build-schema-sql.py: CRM de la clínica dentro del esquema «clinica».
create schema if not exists clinica;
grant usage on schema clinica to anon, authenticated, service_role;
set search_path to clinica, public, extensions;
-- CRM comercial de la clínica: pacientes, tratamientos, retoques automáticos y WhatsApp por QR.
-- Ejecutar una sola vez en el SQL Editor de un proyecto Supabase NUEVO (no compartir con otros negocios).

create extension if not exists pgcrypto with schema extensions;

-- ============ Equipo ============
create table members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text not null,
  role text not null default 'asesora' check (role in ('admin','asesora')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create function crm_is_member() returns boolean language sql stable security definer set search_path = clinica, public as
$$ select exists(select 1 from members where user_id = auth.uid() and active) $$;
create function crm_is_admin() returns boolean language sql stable security definer set search_path = clinica, public as
$$ select exists(select 1 from members where user_id = auth.uid() and active and role = 'admin') $$;

-- El primer usuario que entra cuando aún no hay equipo queda como administrador.
create function claim_first_admin(p_name text) returns text language plpgsql security definer set search_path = clinica, public as $$
begin
  if auth.uid() is null then raise exception 'Inicia sesión primero.'; end if;
  if exists(select 1 from members) then
    return case when crm_is_member() then 'member' else 'not_member' end;
  end if;
  insert into members(user_id, email, name, role)
  select id, email, coalesce(nullif(p_name,''), split_part(email,'@',1)), 'admin' from auth.users where id = auth.uid();
  return 'admin';
end $$;

-- ============ Configuración ============
create table settings (
  key text primary key,
  value jsonb not null
);
insert into settings values
  ('daily_limit', '60'),          -- máximo de mensajes automáticos por día (protege el número QR)
  ('min_gap_seconds', '45'),      -- espera mínima entre envíos
  ('max_gap_seconds', '120'),     -- espera máxima entre envíos
  ('send_window', '{"from": 8, "to": 19}'), -- horas de envío (hora de Colombia)
  ('review_link', '""'),          -- enlace para pedir reseña en Google
  ('clinic_name', '"Clínica Dr. Jorge Vives"'),
  ('dormant_days', '180'),        -- días sin visita para considerar un paciente dormido
  ('timezone', '"America/Bogota"');

create function setting(p_key text) returns jsonb language sql stable security definer set search_path = clinica, public as
$$ select value from settings where key = p_key $$;

-- ============ Catálogo de tratamientos y sus reglas ============
-- steps: [{ "day": 14, "kind": "control", "template": "Hola {nombre}..." }]
-- kind: cuidados | control | sesion | retoque | mantenimiento | resena | venta_cruzada | reposicion
create table treatment_types (
  id text primary key,
  name text not null,
  category text not null default 'facial',
  steps jsonb not null default '[]',
  active boolean not null default true,
  sort int not null default 100
);

-- ============ Pacientes ============
create table patients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,                     -- solo dígitos con indicativo, ej. 573001234567
  email text,
  city text,
  country text default 'Colombia',
  origin text,                    -- Instagram, WhatsApp, Web, Doctoralia, Referido, Ecografías...
  interest text,                  -- lo que preguntó / tratamiento de interés
  stage text not null default 'nuevo' check (stage in ('nuevo','contactado','valoracion','presupuesto','tratamiento','fidelizado','perdido')),
  owner uuid references members(user_id) on delete set null,
  marketing_consent boolean not null default false,  -- Ley 1581: autorización para mensajes comerciales
  consent_at timestamptz,
  opted_out_at timestamptz,       -- pidió no recibir más mensajes
  birthday date,
  budget numeric,                 -- presupuesto abierto en COP
  next_action text,
  next_action_at date,
  last_visit_at date,
  last_contact_at timestamptz,
  notes text,                     -- solo notas comerciales; la historia clínica NO va aquí
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index patients_phone_uq on patients(phone) where phone is not null and phone <> '';
create index patients_stage_idx on patients(stage);

create function normalize_phone(p text) returns text language plpgsql immutable set search_path = clinica, public as $$
declare d text := regexp_replace(coalesce(p,''), '\D', '', 'g');
begin
  if d = '' then return null; end if;
  if length(d) = 10 and left(d,1) = '3' then d := '57' || d; end if; -- celular colombiano sin indicativo
  return d;
end $$;

create function patients_before() returns trigger language plpgsql set search_path = clinica, public as $$
begin
  new.phone := normalize_phone(new.phone);
  new.updated_at := now();
  if new.marketing_consent and (tg_op = 'INSERT' or not old.marketing_consent) then new.consent_at := coalesce(new.consent_at, now()); end if;
  return new;
end $$;
create trigger patients_before before insert or update on patients for each row execute function patients_before();

-- ============ Tratamientos realizados, citas e historial ============
create table treatments (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id) on delete cascade,
  type_id text not null references treatment_types(id),
  performed_at date not null default current_date,
  zone text,
  product text,
  price numeric,
  notes text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index treatments_patient_idx on treatments(patient_id, performed_at desc);

create table appointments (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id) on delete cascade,
  starts_at timestamptz not null,
  kind text not null default 'valoracion' check (kind in ('valoracion','virtual','tratamiento','control')),
  status text not null default 'agendada' check (status in ('agendada','confirmada','asistio','no_asistio','cancelada')),
  owner uuid references members(user_id) on delete set null,
  notes text,
  created_at timestamptz not null default now()
);
create index appointments_starts_idx on appointments(starts_at);

create table activities (
  id bigint generated always as identity primary key,
  patient_id uuid not null references patients(id) on delete cascade,
  kind text not null,             -- nota, etapa, tratamiento, cita, mensaje, consentimiento, importacion
  body text not null,
  actor text,
  created_at timestamptz not null default now()
);
create index activities_patient_idx on activities(patient_id, created_at desc);

create function actor_name() returns text language sql stable security definer set search_path = clinica, public as
$$ select coalesce((select name from members where user_id = auth.uid()), 'Sistema') $$;

create function log_activity(p_patient uuid, p_kind text, p_body text) returns void language sql security definer set search_path = clinica, public as
$$ insert into activities(patient_id, kind, body, actor) values (p_patient, p_kind, p_body, actor_name()) $$;

-- Al registrar un tratamiento: última visita, etapa y historial.
create function treatments_after() returns trigger language plpgsql security definer set search_path = clinica, public as $$
declare tname text;
begin
  select name into tname from treatment_types where id = new.type_id;
  update patients set
    last_visit_at = greatest(coalesce(last_visit_at, new.performed_at), new.performed_at),
    stage = case when new.type_id = 'valoracion' then (case when stage in ('nuevo','contactado','valoracion') then 'presupuesto' else stage end)
                 when stage in ('nuevo','contactado','valoracion','presupuesto','perdido') then 'tratamiento' else stage end
  where id = new.patient_id;
  perform log_activity(new.patient_id, 'tratamiento', tname || coalesce(' · ' || new.zone, '') || ' (' || to_char(new.performed_at, 'DD/MM/YYYY') || ')');
  -- Un retoque nuevo deja sin efecto los recordatorios pendientes del tratamiento anterior del mismo tipo.
  update message_queue q set status = 'omitido', skip_reason = 'Ya se hizo un tratamiento nuevo'
  from treatments t
  where q.treatment_id = t.id and t.patient_id = new.patient_id and t.type_id = new.type_id
    and t.id <> new.id and t.performed_at <= new.performed_at and q.status = 'pendiente';
  return new;
end $$;

create function appointments_after() returns trigger language plpgsql security definer set search_path = clinica, public as $$
begin
  if tg_op = 'INSERT' then
    update patients set stage = 'valoracion' where id = new.patient_id and stage in ('nuevo','contactado') and new.kind in ('valoracion','virtual');
    perform log_activity(new.patient_id, 'cita', 'Cita de ' || new.kind || ' para ' || to_char(new.starts_at at time zone 'America/Bogota', 'DD/MM/YYYY HH24:MI'));
  elsif new.status <> old.status then
    perform log_activity(new.patient_id, 'cita', 'Cita ' || to_char(new.starts_at at time zone 'America/Bogota', 'DD/MM HH24:MI') || ': ' || new.status);
  end if;
  return new;
end $$;
create trigger appointments_after after insert or update on appointments for each row execute function appointments_after();

create function patients_after() returns trigger language plpgsql security definer set search_path = clinica, public as $$
begin
  if new.stage <> old.stage then perform log_activity(new.id, 'etapa', 'Etapa: ' || old.stage || ' → ' || new.stage); end if;
  if new.marketing_consent <> old.marketing_consent then
    perform log_activity(new.id, 'consentimiento', case when new.marketing_consent then 'Autorizó mensajes comerciales' else 'Retiró la autorización de mensajes comerciales' end);
  end if;
  if new.opted_out_at is not null and old.opted_out_at is null then
    update message_queue set status = 'omitido', skip_reason = 'Pidió no recibir mensajes' where patient_id = new.id and status = 'pendiente';
    perform log_activity(new.id, 'consentimiento', 'Pidió no recibir más mensajes');
  end if;
  return new;
end $$;
create trigger patients_after after update on patients for each row execute function patients_after();

-- ============ Cola de mensajes (retoques, controles, reseñas, campañas) ============
create table message_queue (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id) on delete cascade,
  treatment_id uuid references treatments(id) on delete cascade,
  campaign_id uuid,
  step_key text not null,         -- evita duplicados: un mensaje por paciente y paso
  kind text not null,
  due_on date not null default current_date,
  body text not null,
  status text not null default 'pendiente' check (status in ('pendiente','aprobado','enviado','omitido','fallido')),
  skip_reason text,
  outbox_id uuid,
  approved_by text,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (patient_id, step_key)
);
create index message_queue_status_idx on message_queue(status, due_on);

create trigger treatments_after after insert on treatments for each row execute function treatments_after();

create table campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  segment jsonb not null default '{}',
  template text not null,
  total int not null default 0,
  created_by text,
  created_at timestamptz not null default now()
);
alter table message_queue add constraint message_queue_campaign_fk foreign key (campaign_id) references campaigns(id) on delete set null;

-- Rellena la plantilla con los datos del paciente.
create function render_template(p_tpl text, p_patient patients, p_type text default null, p_zone text default null, p_date date default null)
returns text language plpgsql stable security definer set search_path = clinica, public as $$
declare s text := coalesce(p_tpl, '');
begin
  s := replace(s, '{nombre}', initcap(split_part(trim(p_patient.name), ' ', 1)));
  s := replace(s, '{nombre_completo}', p_patient.name);
  s := replace(s, '{tratamiento}', coalesce(lower(p_type), 'tu tratamiento'));
  s := replace(s, '{zona}', coalesce(p_zone, ''));
  s := replace(s, '{fecha}', coalesce(to_char(p_date, 'DD/MM/YYYY'), ''));
  s := replace(s, '{resena}', coalesce(setting('review_link') #>> '{}', ''));
  s := replace(s, '{clinica}', coalesce(setting('clinic_name') #>> '{}', ''));
  return regexp_replace(s, '\s+([.,!?])', '\1', 'g');
end $$;

-- Pasos que no son comerciales (cuidados y control) se envían aunque no haya autorización de marketing.
create function needs_consent(p_kind text) returns boolean language sql immutable set search_path = clinica, public as
$$ select p_kind not in ('cuidados','control','sesion') $$;

-- Genera la cola del día. La corre pg_cron cada mañana y también el botón «Generar ahora».
-- p_backfill: días hacia atrás que todavía vale la pena recordar (para no inundar al importar la base).
create function generate_reminders(p_backfill int default 45) returns int language plpgsql security definer set search_path = clinica, public as $$
declare n int := 0; k int; today date := (now() at time zone 'America/Bogota')::date; dormant int := coalesce((setting('dormant_days'))::int, 180);
begin
  -- 1. Pasos de cada tratamiento
  insert into message_queue (patient_id, treatment_id, step_key, kind, due_on, body)
  select t.patient_id, t.id, t.id::text || ':' || (s->>'day'), s->>'kind', t.performed_at + (s->>'day')::int,
         render_template(s->>'template', p, tt.name, t.zone, t.performed_at)
  from treatments t
  join treatment_types tt on tt.id = t.type_id and tt.active
  join patients p on p.id = t.patient_id
  cross join lateral jsonb_array_elements(tt.steps) s
  -- cuidados y controles solo tienen sentido a tiempo; retoques y mantenimientos se recuperan hasta p_backfill días
  where t.performed_at + (s->>'day')::int between today - case s->>'kind' when 'cuidados' then 1 when 'control' then 5 when 'resena' then 7 else p_backfill end and today
    and p.opted_out_at is null and p.phone is not null
    and (not needs_consent(s->>'kind') or p.marketing_consent)
    -- si ya volvió a hacerse el mismo tratamiento, no se le recuerda el retoque del anterior
    and not exists (select 1 from treatments t2 where t2.patient_id = t.patient_id and t2.type_id = t.type_id
                    and t2.performed_at > t.performed_at and t2.performed_at <= t.performed_at + (s->>'day')::int)
  on conflict (patient_id, step_key) do nothing;
  get diagnostics k = row_count; n := n + k;

  -- 2. Reactivación de pacientes dormidos (una vez por semestre)
  insert into message_queue (patient_id, step_key, kind, due_on, body)
  select p.id, 'reactivacion:' || to_char(today, 'YYYY') || '-' || case when extract(month from today) <= 6 then 'S1' else 'S2' end,
         'reactivacion', today,
         render_template('Hola {nombre}, te escribimos de {clinica}. Hace un tiempo no te vemos y queremos invitarte a un chequeo con ecografía de tus tratamientos anteriores, para revisar cómo están y si conviene un mantenimiento. ¿Te gustaría agendarlo?', p)
  from patients p
  where p.last_visit_at is not null and p.last_visit_at < today - dormant
    and p.opted_out_at is null and p.marketing_consent and p.phone is not null
  on conflict (patient_id, step_key) do nothing;
  get diagnostics k = row_count; n := n + k;

  -- 3. Cumpleaños
  insert into message_queue (patient_id, step_key, kind, due_on, body)
  select p.id, 'cumple:' || extract(year from today), 'cumpleanos', today,
         render_template('¡Feliz cumpleaños, {nombre}! 🎉 Todo el equipo de {clinica} te desea un gran día. Este mes tienes un detalle especial con nosotros; escríbenos y te contamos.', p)
  from patients p
  where p.birthday is not null and extract(month from p.birthday) = extract(month from today) and extract(day from p.birthday) = extract(day from today)
    and p.opted_out_at is null and p.marketing_consent and p.phone is not null
  on conflict (patient_id, step_key) do nothing;
  get diagnostics k = row_count; n := n + k;

  -- 4. Leads sin respuesta: seguimiento a los 2 y 7 días si siguen en «nuevo» o «contactado»
  insert into message_queue (patient_id, step_key, kind, due_on, body)
  select p.id, 'lead:' || d.day, 'seguimiento', today,
         render_template(d.tpl, p)
  from patients p
  cross join (values (2, 'Hola {nombre}, ¿pudiste ver la información que te enviamos? Si quieres, te agendo una valoración con el doctor para resolver todas tus dudas.'),
                     (7, 'Hola {nombre}, te escribo para saber si sigues interesada en tu valoración. Esta semana tenemos espacios disponibles, incluso virtuales.')) d(day, tpl)
  where p.stage in ('nuevo','contactado') and p.opted_out_at is null and p.phone is not null
    and p.created_at::date = today - d.day
  on conflict (patient_id, step_key) do nothing;
  get diagnostics k = row_count; n := n + k;

  return n;
end $$;

-- ============ WhatsApp por QR (pasarela en Railway) ============
create table wa_session (id text primary key, status text not null default 'disconnected', qr text, phone text, message text, updated_at timestamptz not null default now());
create table wa_auth (id text primary key, data jsonb not null, updated_at timestamptz not null default now());
create table wa_chats (jid text primary key, name text, phone text, patient_id uuid references patients(id) on delete set null, last_at timestamptz, preview text, unread int not null default 0, archived boolean not null default false, updated_at timestamptz not null default now());
create table wa_messages (chat_jid text not null, id text not null, from_me boolean not null default false, sender text, body text, type text not null default 'text', media_path text, media_mime text, status text, ts timestamptz not null default now(), primary key (chat_jid, id));
create index wa_messages_chat_ts on wa_messages(chat_jid, ts desc);
create table wa_outbox (id uuid primary key default gen_random_uuid(), chat_jid text, to_phone text, body text not null, patient_id uuid references patients(id) on delete set null, auto boolean not null default false, send_after timestamptz not null default now(), status text not null default 'pending', error text, message_id text, created_by text, created_at timestamptz not null default now(), sent_at timestamptz);
create index wa_outbox_pending on wa_outbox(status, send_after);
create table wa_commands (id uuid primary key default gen_random_uuid(), action text not null, status text not null default 'pending', created_by text, created_at timestamptz not null default now());
create table wa_gateway_devices (id uuid primary key, token_hash text not null, label text, status text not null default 'pending', created_at timestamptz not null default now(), approved_at timestamptz, approved_by text, last_seen timestamptz);

create function wa_gateway_limit_pending() returns trigger language plpgsql security definer set search_path = clinica, public as $$
begin
  if (select count(*) from wa_gateway_devices where status = 'pending') >= 10 then raise exception 'Demasiadas solicitudes pendientes.'; end if;
  return new;
end $$;
create trigger wa_gateway_limit_pending before insert on wa_gateway_devices for each row execute function wa_gateway_limit_pending();

create function wa_gateway_decide(p_id uuid, p_approve boolean) returns text language plpgsql security definer set search_path = clinica, public as $$
declare v_admin text;
begin
  select name into v_admin from members where user_id = auth.uid() and active and role = 'admin';
  if v_admin is null then raise exception 'Solo el administrador puede autorizar la pasarela.'; end if;
  if p_approve then
    update wa_gateway_devices set status = 'revoked' where status = 'approved' and id <> p_id;
    update wa_gateway_devices set status = 'approved', approved_at = now(), approved_by = v_admin where id = p_id and status = 'pending';
  else
    update wa_gateway_devices set status = 'revoked' where id = p_id;
  end if;
  if not found then raise exception 'La solicitud ya no está pendiente.'; end if;
  return case when p_approve then 'approved' else 'revoked' end;
end $$;

create function wa_gw_check(p_device uuid, p_token text) returns void language plpgsql stable security definer set search_path = clinica, public, extensions as $$
begin
  if p_device is null or p_token is null or p_token !~ '^[0-9a-f]{64}$' or not exists (
    select 1 from wa_gateway_devices where id = p_device and status = 'approved' and token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
  ) then raise exception 'GATEWAY_UNAUTHORIZED'; end if;
end $$;

create function wa_gw_status(p_device uuid, p_token text) returns text language sql stable security definer set search_path = clinica, public, extensions as $$
  select coalesce((select status from wa_gateway_devices where id = p_device and p_token ~ '^[0-9a-f]{64}$'
                   and token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')), 'unknown');
$$;

-- Al llegar un mensaje: se vincula el chat con su paciente; si el número no existe, se crea como lead nuevo.
create function wa_touch_chat(p_jid text, p_name text, p_phone text, p_last_at timestamptz, p_preview text, p_inc boolean)
returns void language plpgsql security definer set search_path = clinica, public as $$
declare v_phone text := normalize_phone(p_phone); v_patient uuid;
begin
  if v_phone is null and p_jid like '%@s.whatsapp.net' then v_phone := normalize_phone(split_part(p_jid, '@', 1)); end if;
  if v_phone is not null then
    select id into v_patient from patients where phone = v_phone;
    if v_patient is null and p_inc then
      insert into patients(name, phone, origin, stage, interest)
      values (coalesce(nullif(p_name,''), '+' || v_phone), v_phone, 'WhatsApp', 'nuevo', left(p_preview, 200))
      on conflict do nothing returning id into v_patient;
      if v_patient is not null then
        insert into activities(patient_id, kind, body, actor) values (v_patient, 'mensaje', 'Lead creado al escribir por WhatsApp', 'Sistema');
      end if;
    end if;
    if v_patient is not null and p_inc then
      update patients set last_contact_at = p_last_at,
        -- «BAJA», «STOP» o «no más mensajes» = deja de recibir mensajes automáticos
        opted_out_at = case when upper(trim(coalesce(p_preview,''))) in ('BAJA','STOP','NO MAS','NO MÁS','NO MAS MENSAJES','NO MÁS MENSAJES') then now() else opted_out_at end
      where id = v_patient;
    end if;
  end if;
  insert into wa_chats as c (jid, name, phone, patient_id, last_at, preview, unread, updated_at)
  values (p_jid, nullif(p_name,''), v_phone, v_patient, p_last_at, left(coalesce(p_preview,''),160), case when p_inc then 1 else 0 end, now())
  on conflict (jid) do update set
    name = coalesce(nullif(excluded.name,''), c.name),
    phone = coalesce(excluded.phone, c.phone),
    patient_id = coalesce(c.patient_id, excluded.patient_id),
    last_at = greatest(coalesce(c.last_at, excluded.last_at), excluded.last_at),
    preview = case when excluded.last_at >= coalesce(c.last_at, excluded.last_at) then excluded.preview else c.preview end,
    unread = case when p_inc then c.unread + 1 else c.unread end,
    updated_at = now();
end $$;

-- Única puerta de la pasarela a la base.
create function wa_gw(p_device uuid, p_token text, p_op text, p_args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = clinica, public, extensions as $$
declare r jsonb; n int; m wa_messages;
begin
  perform wa_gw_check(p_device, p_token);
  p_args := coalesce(p_args, '{}'::jsonb);
  case p_op
  when 'session_set' then
    insert into wa_session as s (id, status, qr, phone, message, updated_at)
    values ('main', coalesce(p_args->>'status', 'disconnected'), p_args->>'qr', p_args->>'phone', p_args->>'message', now())
    on conflict (id) do update set status = excluded.status,
      qr = case when p_args ? 'qr' then excluded.qr else s.qr end,
      phone = case when p_args ? 'phone' then excluded.phone else s.phone end,
      message = case when p_args ? 'message' then excluded.message else s.message end,
      updated_at = now();
    update wa_gateway_devices set last_seen = now() where id = p_device;
    return null;
  when 'auth_get' then
    select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'data', a.data)), '[]') into r
    from wa_auth a where a.id in (select jsonb_array_elements_text(coalesce(p_args->'ids', '[]')));
    return r;
  when 'auth_page' then
    select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'data', a.data) order by a.id), '[]') into r
    from (select id, data from wa_auth where id > coalesce(p_args->>'after', '') order by id
          limit least(greatest(coalesce((p_args->>'limit')::int, 500), 1), 1000)) a;
    return r;
  when 'auth_set' then
    insert into wa_auth (id, data, updated_at)
    select x->>'id', x->'data', now() from jsonb_array_elements(coalesce(p_args->'rows', '[]')) x
    on conflict (id) do update set data = excluded.data, updated_at = now();
    delete from wa_auth where id in (select jsonb_array_elements_text(coalesce(p_args->'remove', '[]')));
    return null;
  when 'auth_clear' then
    delete from wa_auth where true;
    return null;
  when 'msg_upsert' then
    m := jsonb_populate_record(null::wa_messages, p_args->'row');
    if m.chat_jid is null or m.id is null then raise exception 'Mensaje inválido'; end if;
    if coalesce((p_args->>'ignore')::boolean, false) then
      insert into wa_messages (chat_jid, id, from_me, sender, body, type, media_path, media_mime, status, ts)
      values (m.chat_jid, m.id, coalesce(m.from_me, false), m.sender, m.body, coalesce(m.type, 'text'), m.media_path, m.media_mime, m.status, coalesce(m.ts, now()))
      on conflict (chat_jid, id) do nothing;
    else
      insert into wa_messages as w (chat_jid, id, from_me, sender, body, type, media_path, media_mime, status, ts)
      values (m.chat_jid, m.id, coalesce(m.from_me, false), m.sender, m.body, coalesce(m.type, 'text'), m.media_path, m.media_mime, m.status, coalesce(m.ts, now()))
      on conflict (chat_jid, id) do update set from_me = excluded.from_me, sender = coalesce(excluded.sender, w.sender), body = excluded.body, type = excluded.type,
        media_path = coalesce(excluded.media_path, w.media_path), media_mime = coalesce(excluded.media_mime, w.media_mime),
        status = coalesce(w.status, excluded.status), ts = excluded.ts;
    end if;
    return null;
  when 'msg_status' then
    update wa_messages set status = p_args->>'status' where chat_jid = p_args->>'chat_jid' and id = p_args->>'id';
    return null;
  when 'chat_touch' then
    perform wa_touch_chat(p_args->>'jid', p_args->>'name', p_args->>'phone', (p_args->>'last_at')::timestamptz, p_args->>'preview', coalesce((p_args->>'inc')::boolean, false));
    return null;
  when 'chat_name' then
    if coalesce((p_args->>'only_if_null')::boolean, false) then
      update wa_chats set name = p_args->>'name' where jid = p_args->>'jid' and name is null;
    else
      update wa_chats set name = p_args->>'name' where jid = p_args->>'jid';
    end if;
    return null;
  when 'outbox_pending' then
    -- Solo lo que ya cumplió su hora: el espaciado entre envíos se decide al aprobar.
    select coalesce(jsonb_agg(to_jsonb(o) order by o.send_after), '[]') into r
    from (select * from wa_outbox where status = 'pending' and send_after <= now() order by send_after
          limit least(coalesce((p_args->>'limit')::int, 10), 50)) o;
    return r;
  when 'outbox_claim' then
    update wa_outbox set status = 'sending' where id = (p_args->>'id')::uuid and status = 'pending';
    get diagnostics n = row_count;
    return to_jsonb(n > 0);
  when 'outbox_done' then
    update wa_outbox set status = p_args->>'status', error = p_args->>'error',
      message_id = coalesce(p_args->>'message_id', message_id),
      sent_at = case when p_args->>'status' = 'sent' then now() else sent_at end
    where id = (p_args->>'id')::uuid;
    return null;
  when 'commands_take' then
    with taken as (
      update wa_commands set status = 'done' where id in (select id from wa_commands where status = 'pending' order by created_at limit 5)
      returning id, action, created_at)
    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at), '[]') into r from taken t;
    return r;
  else
    raise exception 'Operación no disponible';
  end case;
end $$;

-- Calcula cuándo puede salir el próximo mensaje automático: dentro del horario, con espera aleatoria y sin pasar el límite diario.
create function next_send_slot() returns timestamptz language plpgsql security definer set search_path = clinica, public as $$
declare
  tz text := coalesce(setting('timezone') #>> '{}', 'America/Bogota');
  lim int := coalesce((setting('daily_limit'))::int, 60);
  gmin int := coalesce((setting('min_gap_seconds'))::int, 45);
  gmax int := greatest(coalesce((setting('max_gap_seconds'))::int, 120), gmin);
  h_from int := coalesce((setting('send_window')->>'from')::int, 8);
  h_to int := coalesce((setting('send_window')->>'to')::int, 19);
  last_at timestamptz; slot timestamptz; local_ts timestamp; day_count int;
begin
  select max(send_after) into last_at from wa_outbox where auto and status in ('pending','sending','sent') and send_after > now() - interval '1 day';
  slot := greatest(now(), coalesce(last_at, now())) + make_interval(secs => gmin + floor(random() * (gmax - gmin + 1)));
  for i in 1..60 loop
    local_ts := slot at time zone tz;
    if extract(hour from local_ts) < h_from then
      slot := (date_trunc('day', local_ts) + make_interval(hours => h_from, mins => floor(random()*20)::int)) at time zone tz;
    elsif extract(hour from local_ts) >= h_to then
      slot := (date_trunc('day', local_ts) + interval '1 day' + make_interval(hours => h_from, mins => floor(random()*20)::int)) at time zone tz;
    end if;
    local_ts := slot at time zone tz;
    select count(*) into day_count from wa_outbox
    where auto and status in ('pending','sending','sent') and (send_after at time zone tz)::date = local_ts::date;
    exit when day_count < lim;
    slot := (date_trunc('day', local_ts) + interval '1 day' + make_interval(hours => h_from, mins => floor(random()*20)::int)) at time zone tz;
  end loop;
  return slot;
end $$;

-- La asesora aprueba: el mensaje pasa a la bandeja de salida con su hora de envío.
create function approve_messages(p_ids uuid[], p_bodies jsonb default '{}') returns jsonb language plpgsql security definer set search_path = clinica, public as $$
declare q record; v_slot timestamptz; ok int := 0; skipped int := 0; v_out uuid; v_body text;
begin
  if not crm_is_member() then raise exception 'Sin permiso.'; end if;
  for q in
    select mq.*, p.phone, p.opted_out_at, p.marketing_consent from message_queue mq join patients p on p.id = mq.patient_id
    where mq.id = any(p_ids) and mq.status = 'pendiente' order by mq.due_on, mq.created_at
    for update of mq
  loop
    v_body := coalesce(nullif(trim(p_bodies->>(q.id::text)), ''), q.body);
    if q.phone is null or q.opted_out_at is not null or (needs_consent(q.kind) and not q.marketing_consent) then
      update message_queue set status = 'omitido', skip_reason = case when q.phone is null then 'Sin teléfono' when q.opted_out_at is not null then 'Pidió no recibir mensajes' else 'Sin autorización de mensajes comerciales' end where id = q.id;
      skipped := skipped + 1; continue;
    end if;
    v_slot := next_send_slot();
    insert into wa_outbox(to_phone, body, patient_id, auto, send_after, created_by) values (q.phone, v_body, q.patient_id, true, v_slot, actor_name()) returning id into v_out;
    update message_queue set status = 'aprobado', body = v_body, outbox_id = v_out, approved_by = actor_name(), approved_at = now() where id = q.id;
    ok := ok + 1;
  end loop;
  return jsonb_build_object('approved', ok, 'skipped', skipped, 'last_slot', v_slot);
end $$;

create function skip_messages(p_ids uuid[], p_reason text default 'Descartado por la asesora') returns int language plpgsql security definer set search_path = clinica, public as $$
declare n int;
begin
  if not crm_is_member() then raise exception 'Sin permiso.'; end if;
  update message_queue set status = 'omitido', skip_reason = p_reason where id = any(p_ids) and status = 'pendiente';
  get diagnostics n = row_count; return n;
end $$;

-- Mensaje manual de la asesora (sale de inmediato, sin cola).
create function send_whatsapp(p_patient uuid, p_body text, p_chat_jid text default null) returns uuid language plpgsql security definer set search_path = clinica, public as $$
declare v_phone text; v_id uuid;
begin
  if not crm_is_member() then raise exception 'Sin permiso.'; end if;
  if coalesce(trim(p_body),'') = '' then raise exception 'Mensaje vacío.'; end if;
  select phone into v_phone from patients where id = p_patient;
  if v_phone is null and p_chat_jid is null then raise exception 'El paciente no tiene teléfono.'; end if;
  insert into wa_outbox(chat_jid, to_phone, body, patient_id, created_by) values (p_chat_jid, v_phone, p_body, p_patient, actor_name()) returning id into v_id;
  if p_patient is not null then
    update patients set stage = 'contactado' where id = p_patient and stage = 'nuevo';
  end if;
  return v_id;
end $$;

-- Estado de la bandeja de salida → estado de la cola e historial.
create function wa_outbox_after() returns trigger language plpgsql security definer set search_path = clinica, public as $$
begin
  if new.status is distinct from old.status and new.status in ('sent','failed') then
    update message_queue set status = case when new.status = 'sent' then 'enviado' else 'fallido' end,
      skip_reason = case when new.status = 'failed' then new.error else skip_reason end
    where outbox_id = new.id;
    if new.patient_id is not null and new.status = 'sent' then
      insert into activities(patient_id, kind, body, actor) values (new.patient_id, 'mensaje', 'WhatsApp enviado: ' || left(new.body, 140), coalesce(new.created_by, 'Sistema'));
    end if;
  end if;
  return new;
end $$;
create trigger wa_outbox_after after update on wa_outbox for each row execute function wa_outbox_after();

-- ============ Campañas ============
-- p_segment: { "dormant_days": 180, "type_id": "botox", "stage": "fidelizado", "origin": "Instagram" }
create function campaign_patients(p_segment jsonb) returns setof patients language sql stable security definer set search_path = clinica, public as $$
  select p.* from patients p
  where crm_is_member() and p.opted_out_at is null and p.marketing_consent and p.phone is not null
    and (p_segment->>'stage' is null or p.stage = p_segment->>'stage')
    and (p_segment->>'origin' is null or p.origin = p_segment->>'origin')
    and (p_segment->>'dormant_days' is null or p.last_visit_at < current_date - (p_segment->>'dormant_days')::int)
    and (p_segment->>'type_id' is null or exists (select 1 from treatments t where t.patient_id = p.id and t.type_id = p_segment->>'type_id'))
$$;

create function create_campaign(p_name text, p_segment jsonb, p_template text) returns jsonb language plpgsql security definer set search_path = clinica, public as $$
declare v_id uuid; n int;
begin
  if not crm_is_member() then raise exception 'Sin permiso.'; end if;
  insert into campaigns(name, segment, template, created_by) values (p_name, p_segment, p_template, actor_name()) returning id into v_id;
  insert into message_queue (patient_id, campaign_id, step_key, kind, due_on, body)
  select p.id, v_id, 'campana:' || v_id, 'campana', current_date, render_template(p_template, p)
  from campaign_patients(p_segment) p
  on conflict (patient_id, step_key) do nothing;
  get diagnostics n = row_count;
  update campaigns set total = n where id = v_id;
  return jsonb_build_object('id', v_id, 'total', n);
end $$;

-- ============ Captación desde la web ============
-- El formulario de la web llama a esta función con la clave pública. Limitada para evitar abuso.
create function capture_lead(p_name text, p_phone text, p_email text default null, p_interest text default null, p_source text default 'Web', p_consent boolean default false)
returns text language plpgsql security definer set search_path = clinica, public as $$
declare v_phone text := normalize_phone(p_phone); v_id uuid;
begin
  if coalesce(trim(p_name),'') = '' or v_phone is null or length(v_phone) < 10 then raise exception 'Nombre y celular son obligatorios.'; end if;
  if (select count(*) from patients where created_at > now() - interval '10 minutes' and origin like 'Web%') > 30 then raise exception 'Intenta de nuevo en unos minutos.'; end if;
  select id into v_id from patients where phone = v_phone;
  if v_id is null then
    insert into patients(name, phone, email, interest, origin, marketing_consent)
    values (left(trim(p_name),120), v_phone, left(p_email,160), left(p_interest,300), left(coalesce(p_source,'Web'),60), coalesce(p_consent,false)) returning id into v_id;
    insert into activities(patient_id, kind, body, actor) values (v_id, 'nota', 'Lead desde ' || coalesce(p_source,'Web') || coalesce(': ' || p_interest, ''), 'Web');
  else
    insert into activities(patient_id, kind, body, actor) values (v_id, 'nota', 'Volvió a escribir desde ' || coalesce(p_source,'Web') || coalesce(': ' || p_interest, ''), 'Web');
  end if;
  return 'ok';
end $$;

-- ============ Métricas ============
create function crm_metrics() returns jsonb language plpgsql stable security definer set search_path = clinica, public as $$
declare r jsonb; today date := (now() at time zone 'America/Bogota')::date;
begin
  if not crm_is_member() then raise exception 'Sin permiso.'; end if;
  select jsonb_build_object(
    'patients', (select count(*) from patients),
    'active', (select count(*) from patients where last_visit_at >= today - coalesce((setting('dormant_days'))::int,180)),
    'dormant', (select count(*) from patients where last_visit_at < today - coalesce((setting('dormant_days'))::int,180)),
    'leads', (select count(*) from patients where stage in ('nuevo','contactado')),
    'by_stage', (select coalesce(jsonb_object_agg(stage, c), '{}') from (select stage, count(*) c from patients group by stage) s),
    'by_origin', (select coalesce(jsonb_agg(jsonb_build_object('origin', o, 'n', c) order by c desc), '[]') from (select coalesce(origin,'Sin dato') o, count(*) c from patients where created_at > now() - interval '90 days' group by 1) s),
    'sent_30', (select count(*) from wa_outbox where status = 'sent' and sent_at > now() - interval '30 days'),
    'auto_sent_30', (select count(*) from wa_outbox where auto and status = 'sent' and sent_at > now() - interval '30 days'),
    'queue_pending', (select count(*) from message_queue where status = 'pendiente'),
    'treatments_30', (select count(*) from treatments where performed_at > today - 30),
    'revenue_30', (select coalesce(sum(price),0) from treatments where performed_at > today - 30),
    -- tasa de retoque de bótox: de los bótox hechos hace 4 a 10 meses, cuántos tuvieron otro bótox dentro de los 7 meses siguientes
    'botox_return', (select case when count(*) = 0 then null else round(100.0 * count(*) filter (where exists (
        select 1 from treatments t2 where t2.patient_id = t.patient_id and t2.type_id = 'botox' and t2.performed_at > t.performed_at and t2.performed_at <= t.performed_at + 210)) / count(*)) end
      from treatments t where t.type_id = 'botox' and t.performed_at between today - 300 and today - 120),
    'reactivated_90', (select count(distinct q.patient_id) from message_queue q join treatments t on t.patient_id = q.patient_id
        where q.kind = 'reactivacion' and q.status = 'enviado' and t.performed_at >= q.approved_at::date and t.performed_at > today - 90)
  ) into r;
  return r;
end $$;

-- ============ Seguridad (RLS): solo miembros activos del equipo ============
do $$
declare t text;
begin
  foreach t in array array['members','settings','treatment_types','patients','treatments','appointments','activities','message_queue','campaigns',
                           'wa_session','wa_auth','wa_chats','wa_messages','wa_outbox','wa_commands','wa_gateway_devices'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
  foreach t in array array['patients','treatments','appointments','activities'] loop
    execute format('create policy %I on %I for all to authenticated using (crm_is_member()) with check (crm_is_member())', t || '_members', t);
  end loop;
  foreach t in array array['message_queue','campaigns','wa_session','wa_chats','wa_messages','wa_outbox','wa_commands','wa_gateway_devices','treatment_types','settings'] loop
    execute format('create policy %I on %I for select to authenticated using (crm_is_member())', t || '_read', t);
  end loop;
end $$;
create policy members_read on members for select to authenticated using (crm_is_member() or user_id = auth.uid());
create policy members_admin on members for all to authenticated using (crm_is_admin()) with check (crm_is_admin());
create policy settings_admin on settings for update to authenticated using (crm_is_admin()) with check (crm_is_admin());
create policy types_admin on treatment_types for all to authenticated using (crm_is_admin()) with check (crm_is_admin());
create policy queue_update on message_queue for update to authenticated using (crm_is_member()) with check (crm_is_member());
create policy chats_update on wa_chats for update to authenticated using (crm_is_member()) with check (crm_is_member());
create policy commands_insert on wa_commands for insert to authenticated with check (crm_is_member() and action in ('logout','restart'));
create policy gateway_register_pending on wa_gateway_devices for insert to anon, authenticated
  with check (status = 'pending' and approved_at is null and approved_by is null);
-- wa_auth (credenciales de la sesión de WhatsApp) no tiene políticas: solo la pasarela vía wa_gw.

revoke execute on function wa_gw(uuid, text, text, jsonb), wa_gw_status(uuid, text), wa_gw_check(uuid, text) from public;
grant execute on function wa_gw(uuid, text, text, jsonb), wa_gw_status(uuid, text) to anon, authenticated;
revoke execute on function capture_lead(text, text, text, text, text, boolean) from public;
grant execute on function capture_lead(text, text, text, text, text, boolean) to anon, authenticated;
revoke execute on function generate_reminders(int), next_send_slot(), log_activity(uuid, text, text), wa_touch_chat(text, text, text, timestamptz, text, boolean) from public, anon;
grant execute on function generate_reminders(int) to authenticated;

-- Tiempo real para la bandeja y la cola
do $$ begin
  alter publication supabase_realtime add table wa_chats, wa_messages, wa_session, wa_outbox, message_queue;
exception when others then raise notice 'Realtime no disponible: %', sqlerrm; end $$;

-- Archivos de WhatsApp (privados)
do $$ begin
  insert into storage.buckets (id, name, public) values ('clinica-wa-media', 'clinica-wa-media', false) on conflict do nothing;
  create policy clinica_wa_media_member_read on storage.objects for select to authenticated using (bucket_id = 'clinica-wa-media' and clinica.crm_is_member());
exception when others then raise notice 'Storage no disponible: %', sqlerrm; end $$;

-- Tarea diaria: 6:00 a. m. de Colombia (11:00 UTC)
do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('clinica-generar-recordatorios', '0 11 * * *', 'select clinica.generate_reminders()');
exception when others then raise notice 'pg_cron no disponible: %', sqlerrm; end $$;

-- ============ Equipo: el administrador agrega a quien ya creó su cuenta ============
create function add_member(p_email text, p_name text, p_role text default 'asesora') returns text language plpgsql security definer set search_path = clinica, public as $$
declare v_user uuid;
begin
  if not crm_is_admin() then raise exception 'Solo el administrador puede agregar personas.'; end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then raise exception 'Esa persona aún no ha creado su cuenta. Pídele que entre al CRM y pulse «Crear cuenta».'; end if;
  insert into members(user_id, email, name, role) values (v_user, lower(trim(p_email)), coalesce(nullif(trim(p_name),''), split_part(p_email,'@',1)), case when p_role = 'admin' then 'admin' else 'asesora' end)
  on conflict (user_id) do update set name = excluded.name, role = excluded.role, active = true;
  return 'ok';
end $$;

-- Catálogo inicial con las reglas de seguimiento de cada tratamiento. Se edita luego desde el CRM (Tratamientos).
-- Variables: {nombre} {tratamiento} {zona} {fecha} {resena} {clinica}
insert into treatment_types (id, name, category, sort, steps) values
('botox', 'Bótox', 'facial', 10, '[
  {"day": 1, "kind": "cuidados", "template": "Hola {nombre}, ¿cómo te sientes después de tu bótox? Recuerda: nada de masajes en la zona ni ejercicio fuerte por 24 horas, y no acostarte en las próximas 4 horas. Cualquier duda, escríbenos."},
  {"day": 14, "kind": "control", "template": "Hola {nombre}, ya van 2 semanas de tu bótox y es cuando se ve el resultado final. ¿Cómo lo ves? Si quieres un ajuste, este es el momento de agendar el control."},
  {"day": 21, "kind": "resena", "template": "{nombre}, ¡qué bueno que estés contenta con tu resultado! Si te gustó la experiencia en {clinica}, nos ayuda muchísimo tu opinión en Google: {resena}"},
  {"day": 120, "kind": "retoque", "template": "Hola {nombre} 👋 ya van 4 meses desde tu bótox. Es el mejor momento para el retoque y mantener el resultado sin que se note el cambio. ¿Te reservo un espacio esta semana o la próxima?"},
  {"day": 150, "kind": "retoque", "template": "Hola {nombre}, te recordamos que ya pasó el tiempo ideal para el retoque de tu bótox. Tenemos espacios disponibles; dime qué día te queda bien y te agendo."}
]'),
('acido_hialuronico', 'Ácido hialurónico', 'facial', 20, '[
  {"day": 1, "kind": "cuidados", "template": "Hola {nombre}, ¿cómo vas con tu relleno? Es normal algo de inflamación los primeros días. Evita calor intenso, alcohol y ejercicio fuerte por 48 horas. Estamos atentos."},
  {"day": 15, "kind": "control", "template": "Hola {nombre}, ya pasaron 15 días de tu ácido hialurónico. ¿Cómo te sientes con el resultado? Si quieres, agendamos el control con ecografía."},
  {"day": 21, "kind": "resena", "template": "{nombre}, nos encantaría saber tu opinión sobre tu experiencia en {clinica}. Si puedes, déjanos tu reseña aquí: {resena}"},
  {"day": 270, "kind": "mantenimiento", "template": "Hola {nombre}, han pasado 9 meses desde tu relleno de {zona}. Te invitamos a una valoración con ecografía para ver cómo está el producto y decidir si conviene un mantenimiento."},
  {"day": 330, "kind": "mantenimiento", "template": "Hola {nombre}, es buen momento para el mantenimiento de tu relleno y conservar el resultado. ¿Agendamos tu valoración?"}
]'),
('labios', 'Aumento de labios', 'facial', 21, '[
  {"day": 1, "kind": "cuidados", "template": "Hola {nombre}, ¿cómo están tus labios? La inflamación baja en 2 a 3 días. Usa frío local, evita besos intensos, calor y ejercicio fuerte por 48 horas."},
  {"day": 15, "kind": "control", "template": "Hola {nombre}, ya se ve el resultado final de tus labios. ¿Cómo te sientes? Si quieres, agendamos tu control."},
  {"day": 21, "kind": "resena", "template": "{nombre}, si te gustaron tus labios, ¡cuéntaselo a otras personas! Tu reseña en Google nos ayuda mucho: {resena}"},
  {"day": 240, "kind": "mantenimiento", "template": "Hola {nombre}, ya van 8 meses desde tus labios. ¿Quieres revisar con ecografía cómo está el relleno y planear tu mantenimiento?"}
]'),
('ojeras', 'Ácido hialurónico para ojeras', 'facial', 22, '[
  {"day": 1, "kind": "cuidados", "template": "Hola {nombre}, ¿cómo vas con el tratamiento de ojeras? Frío suave en la zona y duerme con la cabeza un poco elevada esta noche."},
  {"day": 15, "kind": "control", "template": "Hola {nombre}, ¿cómo ves tus ojeras después de 15 días? Si quieres, agendamos el control."},
  {"day": 300, "kind": "mantenimiento", "template": "Hola {nombre}, han pasado 10 meses desde tu tratamiento de ojeras. Te invitamos a una valoración con ecografía para planear el mantenimiento."}
]'),
('rinomodelacion', 'Rinomodelación', 'facial', 23, '[
  {"day": 1, "kind": "cuidados", "template": "Hola {nombre}, ¿cómo te sientes después de tu rinomodelación? Evita gafas apoyadas en la nariz y presionar la zona por unos días."},
  {"day": 15, "kind": "control", "template": "Hola {nombre}, ya puedes ver el resultado final de tu rinomodelación. ¿Agendamos el control?"},
  {"day": 330, "kind": "mantenimiento", "template": "Hola {nombre}, se acerca el año de tu rinomodelación. ¿Te gustaría una valoración con ecografía para revisar el resultado?"}
]'),
('armonizacion', 'Armonización facial', 'facial', 24, '[
  {"day": 1, "kind": "cuidados", "template": "Hola {nombre}, ¿cómo vas después de tu armonización? Es normal algo de inflamación. Cualquier duda, escríbenos."},
  {"day": 15, "kind": "control", "template": "Hola {nombre}, han pasado 15 días de tu armonización facial. Agendemos el control para ver juntos el resultado."},
  {"day": 21, "kind": "resena", "template": "{nombre}, tu opinión es muy valiosa para nosotros. Si estás contenta con tu armonización, déjanos tu reseña: {resena}"},
  {"day": 300, "kind": "mantenimiento", "template": "Hola {nombre}, ya van 10 meses de tu armonización facial. Te invitamos a una valoración con ecografía para planear el mantenimiento."}
]'),
('jawline', 'Perfilamiento mandibular (jawline)', 'facial', 25, '[
  {"day": 15, "kind": "control", "template": "Hola {nombre}, ¿cómo ves tu perfil mandibular después de 15 días? Si quieres, agendamos el control."},
  {"day": 330, "kind": "mantenimiento", "template": "Hola {nombre}, se cumple casi un año de tu perfilamiento mandibular. ¿Agendamos una valoración para el mantenimiento?"}
]'),
('masc_fem', 'Masculinización / feminización facial', 'facial', 26, '[
  {"day": 15, "kind": "control", "template": "Hola {nombre}, han pasado 15 días de tu tratamiento. Agendemos el control para ver el resultado juntos."},
  {"day": 300, "kind": "mantenimiento", "template": "Hola {nombre}, es buen momento para revisar tu tratamiento y planear el mantenimiento. ¿Te agendo una valoración?"}
]'),
('bioestimulador', 'Bioestimuladores de colágeno', 'facial', 30, '[
  {"day": 1, "kind": "cuidados", "template": "Hola {nombre}, recuerda masajear la zona como te indicamos (regla 5-5-5: 5 minutos, 5 veces al día, por 5 días)."},
  {"day": 30, "kind": "sesion", "template": "Hola {nombre}, te toca tu siguiente sesión de bioestimulador. ¿Qué día te queda bien esta semana?"},
  {"day": 60, "kind": "sesion", "template": "Hola {nombre}, es momento de tu última sesión de bioestimulador para completar el protocolo. ¿Te agendo?"},
  {"day": 365, "kind": "mantenimiento", "template": "Hola {nombre}, se cumple un año de tu tratamiento con bioestimuladores. Una sesión de mantenimiento ayuda a conservar el colágeno. ¿Agendamos?"}
]'),
('pdrn', 'PDRN (esperma de salmón)', 'facial', 31, '[
  {"day": 21, "kind": "sesion", "template": "Hola {nombre}, te toca tu siguiente sesión de PDRN. ¿Qué día te queda bien?"},
  {"day": 180, "kind": "mantenimiento", "template": "Hola {nombre}, han pasado 6 meses desde tu PDRN. Es buen momento para una sesión de mantenimiento. ¿Te agendo?"}
]'),
('endolifting_facial', 'Endolifting facial', 'facial', 32, '[
  {"day": 1, "kind": "cuidados", "template": "Hola {nombre}, ¿cómo te sientes después de tu endolifting? Es normal algo de inflamación unos días. Usa protector solar y evita calor intenso."},
  {"day": 7, "kind": "control", "template": "Hola {nombre}, ya pasó una semana de tu endolifting. ¿Cómo vas? Si quieres, agendamos el control."},
  {"day": 21, "kind": "resena", "template": "{nombre}, si estás feliz con tu endolifting, nos ayuda mucho tu reseña en Google: {resena}"},
  {"day": 365, "kind": "mantenimiento", "template": "Hola {nombre}, se cumple un año de tu endolifting facial. ¿Agendamos una valoración para revisar y mantener el resultado?"}
]'),
('endolifting_corporal', 'Endolifting corporal', 'corporal', 40, '[
  {"day": 7, "kind": "control", "template": "Hola {nombre}, ya pasó una semana de tu endolifting corporal. ¿Cómo te sientes? Recuerda usar la faja como te indicamos."},
  {"day": 365, "kind": "mantenimiento", "template": "Hola {nombre}, se cumple un año de tu endolifting corporal. ¿Te gustaría una valoración?"}
]'),
('gluteos', 'Aumento de glúteos / Sculptra en glúteos', 'corporal', 41, '[
  {"day": 1, "kind": "cuidados", "template": "Hola {nombre}, ¿cómo vas después de tu tratamiento de glúteos? Sigue las indicaciones de masaje y evita sentarte mucho tiempo seguido hoy."},
  {"day": 30, "kind": "sesion", "template": "Hola {nombre}, te toca tu siguiente sesión de glúteos. ¿Qué día te agendo?"},
  {"day": 365, "kind": "mantenimiento", "template": "Hola {nombre}, se cumple un año de tu tratamiento de glúteos. ¿Agendamos una valoración de mantenimiento?"}
]'),
('masculino', 'Tratamientos íntimos masculinos', 'corporal', 42, '[
  {"day": 15, "kind": "control", "template": "Hola {nombre}, han pasado 15 días de tu tratamiento. ¿Cómo te sientes? Si quieres, agendamos el control de forma privada."},
  {"day": 300, "kind": "mantenimiento", "template": "Hola {nombre}, es buen momento para revisar tu tratamiento y planear el mantenimiento. ¿Te agendo una cita privada?"}
]'),
('pectorales', 'Aumento de pectorales', 'corporal', 43, '[
  {"day": 15, "kind": "control", "template": "Hola {nombre}, han pasado 15 días de tu tratamiento de pectorales. ¿Agendamos el control?"},
  {"day": 330, "kind": "mantenimiento", "template": "Hola {nombre}, se acerca el año de tu tratamiento de pectorales. ¿Te gustaría una valoración?"}
]'),
('capilar', 'Mesoterapia / exosomas capilares', 'capilar', 50, '[
  {"day": 30, "kind": "sesion", "template": "Hola {nombre}, te toca tu siguiente sesión capilar. La constancia es la clave del resultado. ¿Qué día te agendo?"},
  {"day": 60, "kind": "sesion", "template": "Hola {nombre}, vamos por la siguiente sesión de tu protocolo capilar. ¿Te reservo un espacio?"},
  {"day": 90, "kind": "sesion", "template": "Hola {nombre}, sigue tu sesión capilar. ¿Cómo ves el avance? Agendemos la próxima."},
  {"day": 180, "kind": "mantenimiento", "template": "Hola {nombre}, han pasado 6 meses desde tu tratamiento capilar. Una sesión de mantenimiento ayuda a conservar el resultado. ¿Agendamos?"}
]'),
('sueroterapia', 'Sueroterapia', 'bienestar', 60, '[
  {"day": 30, "kind": "sesion", "template": "Hola {nombre}, ya es momento de tu siguiente sueroterapia. ¿Te mantengo el mismo día y hora de la vez pasada?"}
]'),
('peptidos', 'Péptidos', 'bienestar', 61, '[
  {"day": 30, "kind": "control", "template": "Hola {nombre}, ya llevas un mes con tus péptidos. ¿Cómo te has sentido? Agendemos el control para ajustar el plan."}
]'),
('correccion_rellenos', 'Corrección de rellenos con ecografía', 'eco-estetica', 70, '[
  {"day": 7, "kind": "control", "template": "Hola {nombre}, ¿cómo vas después de la corrección? Agendemos el control con ecografía para confirmar que todo está bien."},
  {"day": 21, "kind": "resena", "template": "{nombre}, sabemos lo importante que era para ti corregir ese relleno. Si quieres contar tu experiencia, te dejamos el enlace: {resena}"}
]'),
('ecografia', 'Ecografía diagnóstica', 'ecografias', 80, '[
  {"day": 10, "kind": "venta_cruzada", "template": "Hola {nombre}, gracias por confiar en nosotros para tu ecografía. ¿Sabías que el Dr. Vives también hace tratamientos estéticos guiados por ecografía, más seguros y precisos? Si te interesa, te agendamos una valoración."}
]'),
('alastin', 'Productos Alastin', 'tienda', 90, '[
  {"day": 50, "kind": "reposicion", "template": "Hola {nombre}, tu producto Alastin debe estar por terminarse. ¿Quieres que te apartemos uno nuevo? Te lo podemos enviar."}
]'),
('valoracion', 'Valoración (sin tratamiento)', 'consulta', 95, '[
  {"day": 3, "kind": "seguimiento", "template": "Hola {nombre}, gracias por venir a tu valoración. ¿Te quedó alguna duda sobre el plan que te propuso el doctor? Si quieres, te reservo la fecha del tratamiento."},
  {"day": 15, "kind": "seguimiento", "template": "Hola {nombre}, queremos saber si ya decidiste sobre tu tratamiento. Seguimos con espacios esta semana."}
]')
on conflict (id) do nothing;

-- Permisos del esquema (en «public» Supabase los da solo; aquí hay que darlos)
grant select, insert, update, delete on all tables in schema clinica to authenticated, service_role;
grant usage, select on all sequences in schema clinica to authenticated, service_role;
grant insert on clinica.wa_gateway_devices to anon;
reset search_path;

