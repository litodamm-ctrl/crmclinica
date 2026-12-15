-- Pruebas de la lógica en un Postgres local (scripts/test-db.sh).
\set ON_ERROR_STOP 1
set timezone = 'America/Bogota';
grant all on all tables in schema public to authenticated;
insert into auth.users values ('11111111-1111-1111-1111-111111111111','admin@clinica.test'), ('22222222-2222-2222-2222-222222222222','otra@x.test');
set request.jwt.sub = '11111111-1111-1111-1111-111111111111';
select claim_first_admin('Laura') as primer_admin;
set request.jwt.sub = '22222222-2222-2222-2222-222222222222';
select claim_first_admin('Intrusa') as segunda;  -- debe ser not_member
set request.jwt.sub = '11111111-1111-1111-1111-111111111111';

insert into patients(id,name,phone,marketing_consent,origin) values
 ('aaaaaaaa-0000-0000-0000-000000000001','daniela restrepo','300 123 4567',true,'Instagram'),
 ('aaaaaaaa-0000-0000-0000-000000000002','Carolina Méndez','+57 301 222 3333',false,'Web'),
 ('aaaaaaaa-0000-0000-0000-000000000003','Isabel Torres','3022223334',true,'WhatsApp');
select name, phone, consent_at is not null as con_fecha from patients order by name;

-- bótox hace 120 días (retoque hoy), labios hace 15 días (control), Isabel dormida (rinomodelación hace 400 días)
insert into treatments(patient_id,type_id,performed_at,zone) values
 ('aaaaaaaa-0000-0000-0000-000000000001','botox',current_date-120,'frente'),
 ('aaaaaaaa-0000-0000-0000-000000000002','labios',current_date-15,null),
 ('aaaaaaaa-0000-0000-0000-000000000002','labios',current_date-240,null),
 ('aaaaaaaa-0000-0000-0000-000000000003','rinomodelacion',current_date-400,null);
select name, stage, last_visit_at = current_date-15 or last_visit_at=current_date-120 or last_visit_at=current_date-400 ok from patients order by name;

select generate_reminders() as generados;
select p.name, q.kind, q.due_on - current_date as dias, left(q.body,70) body from message_queue q join patients p on p.id=q.patient_id order by p.name, q.kind;
-- Carolina no autorizó marketing: solo debe recibir el control (no el mantenimiento de 240 días)
select count(*) = 0 as carolina_sin_mantenimiento from message_queue q where q.patient_id='aaaaaaaa-0000-0000-0000-000000000002' and kind='mantenimiento';
select generate_reminders() as segunda_corrida_cero;

-- aprobar todo: deben quedar espaciados y dentro del horario
select approve_messages(array(select id from message_queue where status='pendiente'));
select to_phone, auto, send_after > now() as futuro, extract(hour from send_after at time zone 'America/Bogota') between 8 and 18 as en_horario from wa_outbox order by send_after;
select bool_and(d >= interval '45 seconds') as espaciados from (select send_after - lag(send_after) over (order by send_after) d from wa_outbox) x where d is not null;

-- simula envío de la pasarela
update wa_outbox set status='sent', sent_at=now() where id=(select id from wa_outbox order by send_after limit 1);
select status, count(*) from message_queue group by 1 order by 1;

-- un retoque nuevo omite recordatorios pendientes del anterior
insert into treatments(patient_id,type_id,performed_at) values ('aaaaaaaa-0000-0000-0000-000000000003','rinomodelacion',current_date-200);
insert into message_queue(patient_id,treatment_id,step_key,kind,body) select patient_id,id,'x','mantenimiento','x' from treatments where patient_id='aaaaaaaa-0000-0000-0000-000000000003' and performed_at=current_date-400;
insert into treatments(patient_id,type_id) values ('aaaaaaaa-0000-0000-0000-000000000003','rinomodelacion');
select status, skip_reason from message_queue where step_key='x';

-- WhatsApp entrante de un número nuevo crea un lead; BAJA lo saca de los mensajes
select wa_touch_chat('573009998888@s.whatsapp.net','Valentina','',now(),'Hola, cuánto cuestan los labios?',true);
select name, stage, origin, interest from patients where phone='573009998888';
select wa_touch_chat('573001234567@s.whatsapp.net','Daniela','',now(),'BAJA',true);
select opted_out_at is not null as baja from patients where phone='573001234567';

-- límite diario: con límite 2, el tercer mensaje pasa al día siguiente
update settings set value='2' where key='daily_limit';
delete from wa_outbox; 
insert into message_queue(patient_id,step_key,kind,body) values ('aaaaaaaa-0000-0000-0000-000000000003','l1','retoque','a'),('aaaaaaaa-0000-0000-0000-000000000003','l2','retoque','b'),('aaaaaaaa-0000-0000-0000-000000000003','l3','retoque','c');
select approve_messages(array(select id from message_queue where step_key in ('l1','l2','l3')));
select count(distinct (send_after at time zone 'America/Bogota')::date) as dias_distintos from wa_outbox;

-- campaña y captación web
update settings set value='60' where key='daily_limit';
select create_campaign('Chequeo', '{"dormant_days": 100}', 'Hola {nombre}, te invitamos a {clinica}.');
select capture_lead('Ana Web','3015556677','ana@x.co','Botox','Web', true);
select name, origin, marketing_consent from patients where phone='573015556677';
select crm_metrics() ->> 'patients' as pacientes, crm_metrics() ->> 'queue_pending' as cola;
select render_template('Hola {nombre} , te esperamos', p) from patients p where name='daniela restrepo';
