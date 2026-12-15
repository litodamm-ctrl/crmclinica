// CRM comercial de la clínica: interfaz (Supabase en el navegador, protegido por RLS).
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';
import { parseCSV, mapColumns, toPatientRows } from './csv.js';

const cfg = window.CRM_CONFIG || {};
const sb = createClient(cfg.supabaseUrl, cfg.supabaseKey);
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ini = (n) => esc(String(n || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase());
const TZ = 'America/Bogota';
const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const fmtDate = (d) => d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ }) : '—';
const fmtDT = (d) => d ? new Date(d).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: TZ }) : '—';
const fmtTime = (d) => new Date(d).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
const money = (n) => n == null || n === '' ? '—' : '$ ' + Number(n).toLocaleString('es-CO');
const addDays = (dateStr, n) => { const d = new Date(dateStr + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5);

function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 3200); }
async function run(promise, okText) {
  const { data, error } = await promise;
  if (error) { toast(error.message || 'No se pudo guardar.'); throw error; }
  if (okText) toast(okText);
  return data;
}

const STAGES = [['nuevo', 'Nuevo lead'], ['contactado', 'Contactado'], ['valoracion', 'Valoración'], ['presupuesto', 'Presupuesto'], ['tratamiento', 'Tratamiento'], ['fidelizado', 'Fidelizado'], ['perdido', 'Perdido']];
const stageName = Object.fromEntries(STAGES);
const KINDS = { cuidados: 'Cuidados', control: 'Control', sesion: 'Sesión', retoque: 'Retoque', mantenimiento: 'Mantenimiento', resena: 'Reseña', venta_cruzada: 'Venta cruzada', reposicion: 'Reposición', reactivacion: 'Reactivación', cumpleanos: 'Cumpleaños', seguimiento: 'Seguimiento', campana: 'Campaña' };
const ORIGINS = ['Instagram', 'WhatsApp', 'Web', 'Doctoralia', 'Referido', 'Ecografías', 'Facebook', 'TikTok', 'Google', 'Otro'];
const VIEWS = [['dia', 'Mi día'], ['retoques', 'Retoques'], ['embudo', 'Embudo'], ['pacientes', 'Pacientes'], ['agenda', 'Agenda'], ['whatsapp', 'WhatsApp'], ['tratamientos', 'Tratamientos'], ['campanas', 'Campañas'], ['metricas', 'Métricas'], ['ajustes', 'Ajustes']];

const S = { me: null, members: [], patients: [], types: [], queue: [], appts: [], session: null, chats: [], settings: {}, curChat: null };

// ---------- Acceso ----------
let signUpMode = false;
$('#lgToggle').onclick = () => {
  signUpMode = !signUpMode;
  $('#lgNameRow').hidden = !signUpMode;
  $('#lgBtn').textContent = signUpMode ? 'Crear cuenta' : 'Ingresar';
  $('#lgToggle').textContent = signUpMode ? 'Ya tengo cuenta' : '¿Primera vez? Crear cuenta';
};
$('#loginForm').onsubmit = async (e) => {
  e.preventDefault();
  const email = $('#lgEmail').value.trim(), password = $('#lgPass').value;
  $('#lgMsg').textContent = '';
  const res = signUpMode
    ? await sb.auth.signUp({ email, password, options: { data: { name: $('#lgName').value.trim() } } })
    : await sb.auth.signInWithPassword({ email, password });
  if (res.error) { $('#lgMsg').textContent = res.error.message; return; }
  if (signUpMode && !res.data.session) { $('#lgMsg').textContent = 'Revisa tu correo para confirmar la cuenta y luego ingresa.'; return; }
  boot();
};
$('#logout').onclick = async () => { await sb.auth.signOut(); location.reload(); };

async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { $('#login').hidden = false; $('#app').hidden = true; return; }
  const status = await sb.rpc('claim_first_admin', { p_name: session.user.user_metadata?.name || '' });
  if (status.data === 'not_member') {
    $('#login').hidden = false; $('#app').hidden = true;
    $('#lgMsg').textContent = 'Tu cuenta está creada. Pide al administrador que te agregue al equipo (Ajustes → Equipo) y vuelve a entrar.';
    await sb.auth.signOut();
    return;
  }
  $('#login').hidden = true; $('#app').hidden = false;
  const { data: me } = await sb.from('members').select('*').eq('user_id', session.user.id).maybeSingle();
  S.me = me;
  $('#meName').textContent = me ? `${me.name} · ${me.role}` : '';
  $('#nav').innerHTML = VIEWS.map(([id, t]) => `<a href="#${id}" data-v="${id}">${t}<i hidden></i></a>`).join('');
  await loadAll();
  subscribe();
  addEventListener('hashchange', show);
  show();
}

// ---------- Datos ----------
async function fetchAll(table, select = '*', order = 'created_at') {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select(select).order(order, { ascending: false }).range(from, from + 999);
    if (error) { toast(error.message); break; }
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}
async function loadAll() {
  const [patients, types, queue, appts, members, settings, session, chats] = await Promise.all([
    fetchAll('patients'),
    sb.from('treatment_types').select('*').order('sort').then((r) => r.data || []),
    sb.from('message_queue').select('*').in('status', ['pendiente', 'fallido']).order('due_on').limit(2000).then((r) => r.data || []),
    sb.from('appointments').select('*').gte('starts_at', addDays(todayStr(), -30)).order('starts_at').then((r) => r.data || []),
    sb.from('members').select('*').order('name').then((r) => r.data || []),
    sb.from('settings').select('*').then((r) => r.data || []),
    sb.from('wa_session').select('*').eq('id', 'main').maybeSingle().then((r) => r.data),
    sb.from('wa_chats').select('*').eq('archived', false).order('last_at', { ascending: false, nullsFirst: false }).limit(300).then((r) => r.data || [])
  ]);
  Object.assign(S, { patients, types, queue, appts, members, session, chats });
  S.settings = Object.fromEntries(settings.map((s) => [s.key, s.value]));
  badges();
}
const P = (id) => S.patients.find((p) => p.id === id);
const typeName = (id) => S.types.find((t) => t.id === id)?.name || id;
const memberName = (id) => S.members.find((m) => m.user_id === id)?.name || 'Sin asignar';

function badges() {
  const set = (v, n) => { const i = $(`nav a[data-v="${v}"] i`); if (i) { i.hidden = !n; i.textContent = n; } };
  set('retoques', S.queue.filter((q) => q.status === 'pendiente' && q.due_on <= todayStr()).length);
  set('whatsapp', S.chats.reduce((a, c) => a + (c.unread || 0), 0));
  const st = S.session?.status || 'sin pasarela';
  const on = st === 'connected';
  $('#waSide').innerHTML = `WhatsApp · QR<br><b class="${on ? 'on' : 'off'}">● ${on ? 'Conectado' : esc(st === 'qr' ? 'Esperando QR' : st)}</b>${S.session?.phone ? ' · +' + esc(S.session.phone) : ''}`;
}

let reloadTimer;
function subscribe() {
  const soon = (fn) => { clearTimeout(reloadTimer); reloadTimer = setTimeout(fn, 600); };
  sb.channel('crm')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'wa_messages' }, (p) => { if (S.curChat && p.new?.chat_jid === S.curChat) loadMessages(S.curChat); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'wa_chats' }, () => soon(async () => {
      S.chats = (await sb.from('wa_chats').select('*').eq('archived', false).order('last_at', { ascending: false, nullsFirst: false }).limit(300)).data || [];
      badges(); if (view() === 'whatsapp') drawChatList();
    }))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'wa_session' }, (p) => { S.session = p.new; badges(); if (view() === 'whatsapp' || view() === 'ajustes') show(); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'message_queue' }, () => soon(async () => {
      S.queue = (await sb.from('message_queue').select('*').in('status', ['pendiente', 'fallido']).order('due_on').limit(2000)).data || [];
      badges(); if (view() === 'retoques' || view() === 'dia') show();
    }))
    .subscribe();
}

// ---------- Navegación ----------
const view = () => { const h = location.hash.slice(1); return VIEWS.some((v) => v[0] === h) ? h : 'dia'; };
function show() {
  const v = view();
  document.querySelectorAll('nav a').forEach((a) => a.classList.toggle('on', a.dataset.v === v));
  const m = $('#main');
  m.innerHTML = '';
  ({ dia, retoques, embudo, pacientes, agenda, whatsapp, tratamientos, campanas, metricas, ajustes })[v](m);
}

// ---------- Mi día ----------
function dia(m) {
  const t = todayStr();
  const mine = (p) => !S.me || S.me.role === 'admin' || !p.owner || p.owner === S.me.user_id;
  const dueQ = S.queue.filter((q) => q.status === 'pendiente' && q.due_on <= t).length;
  const newLeads = S.patients.filter((p) => p.stage === 'nuevo' && mine(p));
  const todayAppts = S.appts.filter((a) => a.starts_at.slice(0, 10) <= t && new Date(a.starts_at).toLocaleDateString('en-CA', { timeZone: TZ }) === t && a.status !== 'cancelada');
  const budget = S.patients.filter((p) => p.stage === 'presupuesto');
  const actions = S.patients.filter((p) => mine(p) && p.next_action_at && p.next_action_at <= t && !['perdido'].includes(p.stage))
    .sort((a, b) => a.next_action_at.localeCompare(b.next_action_at));
  const name = (S.me?.name || '').split(' ')[0];
  m.innerHTML = `
  <header class="h"><div><h1>Hola${name ? ', ' + esc(name) : ''}</h1><p class="sub">${new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ })} · primero lo vencido, luego lo de hoy.</p></div><button class="pri" id="newP">+ Nuevo paciente</button></header>
  <div class="kpis">
    <a class="kpi hot" href="#retoques"><span class="tag">Mensajes por aprobar</span><b>${dueQ}</b><span class="tag">Retoques, controles y reseñas</span></a>
    <a class="kpi" href="#embudo"><span class="tag">Leads nuevos sin contactar</span><b>${newLeads.length}</b><span class="tag">${newLeads[0] ? 'Más antiguo: ' + fmtDT(newLeads.at(-1).created_at) : 'Al día'}</span></a>
    <a class="kpi" href="#agenda"><span class="tag">Citas hoy</span><b>${todayAppts.length}</b><span class="tag">${todayAppts.filter((a) => a.kind === 'virtual').length} virtuales</span></a>
    <div class="kpi"><span class="tag">Presupuestos abiertos</span><b>${money(budget.reduce((s, p) => s + Number(p.budget || 0), 0))}</b><span class="tag">${budget.length} pacientes</span></div>
  </div>
  <div class="grid2">
    <div class="card"><h2>Tus próximas acciones</h2><div>${[...newLeads.slice(0, 8).map((p) => rowP(p, 'Lead nuevo · ' + esc(p.interest || p.origin || ''), 'r', 'Nuevo')), ...actions.slice(0, 20).map((p) => rowP(p, esc(p.next_action || 'Seguimiento'), p.next_action_at < t ? 'r' : 'y', p.next_action_at < t ? 'Vencida' : 'Hoy'))].join('') || '<p class="empty">No tienes acciones pendientes para hoy.</p>'}</div></div>
    <div class="card"><h2>Agenda de hoy</h2>${todayAppts.map((a) => `<div class="row click" data-p="${a.patient_id}"><b style="width:64px">${fmtTime(a.starts_at)}</b><div class="grow"><b>${esc(P(a.patient_id)?.name)}</b><span>${esc(a.kind)} · ${esc(a.status)}</span></div></div>`).join('') || '<p class="empty">Sin citas hoy.</p>'}</div>
  </div>`;
  $('#newP').onclick = () => editPatient();
  m.onclick = (e) => { const r = e.target.closest('[data-p]'); if (r) openPatient(r.dataset.p); };
}
const rowP = (p, desc, cls, pill) => `<div class="row click" data-p="${p.id}"><div class="av">${ini(p.name)}</div><div class="grow"><b>${esc(p.name)}</b><span>${desc}</span></div><span class="pill ${cls}">${pill}</span></div>`;

// ---------- Retoques (cola) ----------
let qFilter = 'hoy';
function retoques(m) {
  const t = todayStr();
  const list = S.queue.filter((q) => q.status === 'pendiente' && (qFilter === 'todos' || (qFilter === 'hoy' ? q.due_on <= t : q.kind === qFilter)) && q.due_on <= addDays(t, 7));
  const failed = S.queue.filter((q) => q.status === 'fallido');
  const kinds = [...new Set(S.queue.map((q) => q.kind))];
  m.innerHTML = `
  <header class="h"><div><h1>Cola de mensajes</h1><p class="sub">El sistema prepara cada mensaje según el tratamiento y la fecha. Revísalo, edítalo si quieres y apruébalo: sale por WhatsApp espaciado y en horario.</p></div>
  <div class="acts"><button id="gen">Generar ahora</button><button class="pri" id="all" ${list.length ? '' : 'disabled'}>Aprobar los ${list.length} visibles</button></div></header>
  <div class="filters"><select id="qf"><option value="hoy">Para hoy y vencidos</option><option value="todos">Próximos 7 días</option>${kinds.map((k) => `<option value="${esc(k)}">${esc(KINDS[k] || k)}</option>`).join('')}</select></div>
  ${failed.length ? `<div class="card"><h2>No se pudieron enviar (${failed.length})</h2>${failed.map(qRow).join('')}</div>` : ''}
  <div class="card" id="ql">${list.map(qRow).join('') || '<p class="empty">No hay mensajes pendientes. La cola se llena sola cada mañana a las 6:00.</p>'}</div>
  <p class="tag">Protección del número: máximo ${esc(S.settings.daily_limit ?? 60)} mensajes automáticos por día, con ${esc(S.settings.min_gap_seconds ?? 45)} a ${esc(S.settings.max_gap_seconds ?? 120)} segundos entre cada uno, de ${esc(S.settings.send_window?.from ?? 8)}:00 a ${esc(S.settings.send_window?.to ?? 19)}:00. Si el paciente responde «BAJA», deja de recibir mensajes.</p>`;
  $('#qf').value = qFilter;
  $('#qf').onchange = (e) => { qFilter = e.target.value; show(); };
  $('#gen').onclick = async () => { const n = await run(sb.rpc('generate_reminders')); toast(`${n} mensajes nuevos en la cola`); await loadAll(); show(); };
  $('#all').onclick = () => approve(list.map((q) => q.id));
  m.onclick = async (e) => {
    const b = e.target.closest('button[data-a]'); const pr = e.target.closest('[data-p]');
    if (!b) { if (pr && !e.target.closest('textarea')) openPatient(pr.dataset.p); return; }
    const id = b.dataset.id;
    if (b.dataset.a === 'ok') approve([id]);
    if (b.dataset.a === 'skip') { await run(sb.rpc('skip_messages', { p_ids: [id] }), 'Descartado'); S.queue = S.queue.filter((q) => q.id !== id); show(); badges(); }
  };
}
function qRow(q) {
  const p = P(q.patient_id) || {};
  const late = q.due_on < todayStr();
  return `<div class="row" data-q="${q.id}"><div class="av">${ini(p.name)}</div><div class="grow click" data-p="${q.patient_id}"><b>${esc(p.name)}</b><span>${esc(KINDS[q.kind] || q.kind)} · ${q.status === 'fallido' ? 'Error: ' + esc(q.skip_reason) : 'para ' + fmtDate(q.due_on)}${p.phone ? ' · +' + esc(p.phone) : ' · sin teléfono'}</span></div>
  <span class="pill ${late ? 'r' : 'y'}">${esc(KINDS[q.kind] || q.kind)}</span>
  <div class="acts"><button class="sm" data-a="skip" data-id="${q.id}">Descartar</button><button class="sm pri" data-a="ok" data-id="${q.id}">Aprobar y enviar</button></div>
  <textarea class="msg" id="body-${q.id}" aria-label="Mensaje">${esc(q.body)}</textarea></div>`;
}
async function approve(ids) {
  const bodies = {};
  ids.forEach((id) => { const ta = document.getElementById('body-' + id); if (ta) bodies[id] = ta.value; });
  const r = await run(sb.rpc('approve_messages', { p_ids: ids, p_bodies: bodies }));
  toast(`${r.approved} en cola de envío${r.skipped ? ` · ${r.skipped} omitidos (sin autorización o sin teléfono)` : ''}${r.last_slot ? ' · último sale ' + fmtDT(r.last_slot) : ''}`);
  S.queue = S.queue.filter((q) => !ids.includes(q.id));
  badges(); show();
}

// ---------- Embudo ----------
let funnelOwner = '';
function embudo(m) {
  const ps = S.patients.filter((p) => !funnelOwner || p.owner === funnelOwner || (funnelOwner === 'none' && !p.owner));
  m.innerHTML = `<header class="h"><div><h1>Embudo de pacientes</h1><p class="sub">Arrastra una tarjeta para cambiarla de etapa.</p></div>
  <select id="fo" style="width:auto"><option value="">Todo el equipo</option>${S.members.map((x) => `<option value="${x.user_id}">${esc(x.name)}</option>`).join('')}<option value="none">Sin asignar</option></select></header>
  <div class="board">${STAGES.map(([k, t]) => { const c = ps.filter((p) => p.stage === k); return `<div class="col" data-stage="${k}"><h3>${t}<span class="tag">${c.length}</span></h3>${c.slice(0, 60).map((p) => `<div class="tk" draggable="true" data-p="${p.id}"><b>${esc(p.name)}</b><span>${esc(p.interest || p.origin || '')}${p.budget ? ' · ' + money(p.budget) : ''}</span>${p.next_action_at ? `<br><span>${esc(p.next_action || '')} · ${fmtDate(p.next_action_at)}</span>` : ''}</div>`).join('')}${c.length > 60 ? `<p class="tag">y ${c.length - 60} más (ver Pacientes)</p>` : ''}</div>`; }).join('')}</div>`;
  $('#fo').value = funnelOwner;
  $('#fo').onchange = (e) => { funnelOwner = e.target.value; show(); };
  let drag = null;
  m.addEventListener('dragstart', (e) => { drag = e.target.closest('.tk')?.dataset.p; });
  m.addEventListener('dragover', (e) => { const c = e.target.closest('.col'); if (c) { e.preventDefault(); document.querySelectorAll('.col').forEach((x) => x.classList.toggle('drop', x === c)); } });
  m.addEventListener('drop', async (e) => {
    const c = e.target.closest('.col'); document.querySelectorAll('.col').forEach((x) => x.classList.remove('drop'));
    if (!c || !drag) return;
    await run(sb.from('patients').update({ stage: c.dataset.stage }).eq('id', drag), 'Etapa actualizada');
    P(drag).stage = c.dataset.stage; drag = null; show();
  });
  m.addEventListener('click', (e) => { const t = e.target.closest('.tk'); if (t) openPatient(t.dataset.p); });
}

// ---------- Pacientes ----------
let pSearch = '', pStage = '', pState = '';
function pState_(p) {
  const d = Number(S.settings.dormant_days ?? 180);
  if (p.opted_out_at) return ['Baja', 'r'];
  if (!p.last_visit_at) return [stageName[p.stage] === 'Perdido' ? 'Perdido' : 'Lead', 'y'];
  return daysBetween(p.last_visit_at, todayStr()) > d ? ['Dormido', 'r'] : ['Activo', 'g'];
}
function pacientes(m) {
  const q = pSearch.toLowerCase();
  const list = S.patients.filter((p) => (!q || [p.name, p.phone, p.email, p.interest].some((v) => String(v || '').toLowerCase().includes(q)))
    && (!pStage || p.stage === pStage) && (!pState || pState_(p)[0] === pState));
  const counts = S.patients.reduce((a, p) => { const s = pState_(p)[0]; a[s] = (a[s] || 0) + 1; return a; }, {});
  m.innerHTML = `<header class="h"><div><h1>Pacientes</h1><p class="sub">${S.patients.length} en la base · ${counts.Activo || 0} activos · ${counts.Dormido || 0} dormidos · ${counts.Lead || 0} leads</p></div>
  <div class="acts"><button id="imp">Importar CSV</button><button id="exp">Exportar CSV</button><button class="pri" id="newP">+ Nuevo</button></div></header>
  <div class="filters"><input id="ps" placeholder="Buscar nombre, celular, correo…" value="${esc(pSearch)}"><select id="pst"><option value="">Todas las etapas</option>${STAGES.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
  <select id="pss"><option value="">Todos los estados</option>${['Activo', 'Dormido', 'Lead', 'Baja'].map((s) => `<option>${s}</option>`).join('')}</select></div>
  <div class="card scroll"><table class="stack"><thead><tr><th>Paciente</th><th>Celular</th><th>Etapa</th><th>Última visita</th><th>Estado</th><th>Origen</th><th>Responsable</th></tr></thead>
  <tbody>${list.slice(0, 400).map((p) => { const [s, c] = pState_(p); return `<tr class="click" data-p="${p.id}"><td><b>${esc(p.name)}</b></td><td>${p.phone ? '+' + esc(p.phone) : '—'}</td><td>${esc(stageName[p.stage])}</td><td>${fmtDate(p.last_visit_at)}</td><td><span class="pill ${c}">${s}</span></td><td>${esc(p.origin || '—')}</td><td>${esc(memberName(p.owner))}</td></tr>`; }).join('')}</tbody></table>
  ${list.length > 400 ? `<p class="tag">Mostrando 400 de ${list.length}. Usa el buscador para encontrar el resto.</p>` : ''}${!list.length ? '<p class="empty">No hay pacientes con estos filtros.</p>' : ''}</div>`;
  $('#pst').value = pStage; $('#pss').value = pState;
  $('#ps').oninput = (e) => { pSearch = e.target.value; clearTimeout(pacientes.t); pacientes.t = setTimeout(() => { show(); const i = $('#ps'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); };
  $('#pst').onchange = (e) => { pStage = e.target.value; show(); };
  $('#pss').onchange = (e) => { pState = e.target.value; show(); };
  $('#newP').onclick = () => editPatient();
  $('#imp').onclick = importDialog;
  $('#exp').onclick = () => exportCSV(list);
  m.querySelector('tbody').onclick = (e) => { const r = e.target.closest('[data-p]'); if (r) openPatient(r.dataset.p); };
}
function exportCSV(list) {
  const cols = ['name', 'phone', 'email', 'city', 'country', 'origin', 'interest', 'stage', 'last_visit_at', 'marketing_consent', 'birthday', 'budget', 'notes'];
  const csv = [cols.join(','), ...list.map((p) => cols.map((c) => `"${String(p[c] ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = `pacientes-${todayStr()}.csv`; a.click();
}

// ---------- Ficha de paciente ----------
const dlg = $('#dlg');
const openDlg = (html) => { $('#dlgBody').innerHTML = html; if (!dlg.open) dlg.showModal(); };
dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });

function editPatient(p = {}) {
  openDlg(`<form id="pf"><div class="dlgHead"><h2>${p.id ? 'Editar paciente' : 'Nuevo paciente'}</h2><button type="button" data-close class="sm">Cerrar</button></div>
  <div class="form2">
    <div><label for="f_name">Nombre completo</label><input id="f_name" required value="${esc(p.name)}"></div>
    <div><label for="f_phone">Celular (WhatsApp)</label><input id="f_phone" inputmode="tel" value="${esc(p.phone)}" placeholder="300 123 4567"></div>
    <div><label for="f_email">Correo</label><input id="f_email" type="email" value="${esc(p.email)}"></div>
    <div><label for="f_city">Ciudad</label><input id="f_city" value="${esc(p.city)}"></div>
    <div><label for="f_country">País</label><input id="f_country" value="${esc(p.country || 'Colombia')}"></div>
    <div><label for="f_origin">Origen</label><select id="f_origin"><option value=""></option>${ORIGINS.map((o) => `<option>${o}</option>`).join('')}</select></div>
    <div><label for="f_interest">Interés</label><input id="f_interest" value="${esc(p.interest)}"></div>
    <div><label for="f_stage">Etapa</label><select id="f_stage">${STAGES.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></div>
    <div><label for="f_owner">Responsable</label><select id="f_owner"><option value="">Sin asignar</option>${S.members.map((x) => `<option value="${x.user_id}">${esc(x.name)}</option>`).join('')}</select></div>
    <div><label for="f_budget">Presupuesto abierto (COP)</label><input id="f_budget" type="number" min="0" step="1000" value="${esc(p.budget)}"></div>
    <div><label for="f_next">Próxima acción</label><input id="f_next" value="${esc(p.next_action)}" placeholder="Llamar para confirmar valoración"></div>
    <div><label for="f_nextd">Fecha de la próxima acción</label><input id="f_nextd" type="date" value="${esc(p.next_action_at)}"></div>
    <div><label for="f_bday">Cumpleaños</label><input id="f_bday" type="date" value="${esc(p.birthday)}"></div>
  </div>
  <label for="f_notes">Notas comerciales (no historia clínica)</label><textarea id="f_notes">${esc(p.notes)}</textarea>
  <label class="chk"><input type="checkbox" id="f_consent" ${p.marketing_consent ? 'checked' : ''}> Autoriza recibir mensajes comerciales (Ley 1581)</label>
  ${p.opted_out_at ? `<label class="chk"><input type="checkbox" id="f_optout" checked> Pidió no recibir mensajes (${fmtDate(p.opted_out_at)})</label>` : ''}
  <div class="acts" style="margin-top:16px"><button class="pri">Guardar</button></div></form>`);
  $('#f_origin').value = p.origin || ''; $('#f_stage').value = p.stage || 'nuevo'; $('#f_owner').value = p.owner || (p.id ? '' : S.me?.user_id || '');
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    const v = (id) => $('#' + id).value.trim() || null;
    const row = { name: v('f_name'), phone: v('f_phone'), email: v('f_email'), city: v('f_city'), country: v('f_country'), origin: v('f_origin'), interest: v('f_interest'), stage: v('f_stage'), owner: v('f_owner'), budget: v('f_budget'), next_action: v('f_next'), next_action_at: v('f_nextd'), birthday: v('f_bday'), notes: v('f_notes'), marketing_consent: $('#f_consent').checked };
    if ($('#f_optout') && !$('#f_optout').checked) row.opted_out_at = null;
    const saved = p.id ? await run(sb.from('patients').update(row).eq('id', p.id).select().single(), 'Guardado')
      : await run(sb.from('patients').insert(row).select().single(), 'Paciente creado');
    const i = S.patients.findIndex((x) => x.id === saved.id);
    if (i >= 0) S.patients[i] = saved; else S.patients.unshift(saved);
    openPatient(saved.id); if (view() !== 'whatsapp') show();
  };
}

async function openPatient(id) {
  const p = P(id); if (!p) return;
  const [tr, ap, act, mq] = await Promise.all([
    sb.from('treatments').select('*').eq('patient_id', id).order('performed_at', { ascending: false }).then((r) => r.data || []),
    sb.from('appointments').select('*').eq('patient_id', id).order('starts_at', { ascending: false }).then((r) => r.data || []),
    sb.from('activities').select('*').eq('patient_id', id).order('created_at', { ascending: false }).limit(50).then((r) => r.data || []),
    sb.from('message_queue').select('*').eq('patient_id', id).order('due_on', { ascending: false }).limit(30).then((r) => r.data || [])
  ]);
  const [st, cls] = pState_(p);
  // Próximos pasos según las reglas de cada tratamiento
  const t = todayStr(), upcoming = [];
  tr.forEach((x) => (S.types.find((y) => y.id === x.type_id)?.steps || []).forEach((s) => { const d = addDays(x.performed_at, s.day); if (d > t) upcoming.push([d, KINDS[s.kind] || s.kind, typeName(x.type_id)]); }));
  upcoming.sort((a, b) => a[0].localeCompare(b[0]));
  openDlg(`<div class="dlgHead"><div><h2 style="margin:0">${esc(p.name)}</h2><span class="tag">${p.phone ? '+' + esc(p.phone) : 'Sin celular'}${p.email ? ' · ' + esc(p.email) : ''} · ${esc(p.origin || 'Origen sin dato')}</span></div><button data-close class="sm">Cerrar</button></div>
  <div class="acts"><span class="pill">${esc(stageName[p.stage])}</span><span class="pill ${cls}">${st}</span><span class="pill ${p.marketing_consent ? 'g' : 'r'}">${p.marketing_consent ? 'Autoriza mensajes' : 'Sin autorización comercial'}</span>${p.budget ? `<span class="pill">${money(p.budget)}</span>` : ''}</div>
  ${p.next_action ? `<p><b>Próxima acción:</b> ${esc(p.next_action)} · ${fmtDate(p.next_action_at)}</p>` : ''}${p.notes ? `<p class="tag">${esc(p.notes)}</p>` : ''}
  <div class="acts" style="margin:12px 0"><button class="sm" id="pe">Editar</button><button class="sm" id="pw">WhatsApp</button><button class="sm" id="pt">+ Tratamiento</button><button class="sm" id="pa">+ Cita</button><button class="sm" id="pn">+ Nota</button></div>
  <div class="form2"><div><h3>Tratamientos</h3>${tr.map((x) => `<div class="row"><div class="grow"><b>${esc(typeName(x.type_id))}${x.zone ? ' · ' + esc(x.zone) : ''}</b><span>${fmtDate(x.performed_at)}${x.price ? ' · ' + money(x.price) : ''}${x.product ? ' · ' + esc(x.product) : ''}</span></div></div>`).join('') || '<p class="tag">Aún sin tratamientos.</p>'}
  <h3>Próximos mensajes automáticos</h3>${upcoming.slice(0, 6).map(([d, k, n]) => `<div class="tag">${fmtDate(d)} · ${esc(k)} de ${esc(n)}</div>`).join('') || '<p class="tag">Ninguno programado.</p>'}</div>
  <div><h3>Citas</h3>${ap.map((a) => `<div class="row"><div class="grow"><b>${fmtDT(a.starts_at)}</b><span>${esc(a.kind)}</span></div><select class="apst" data-id="${a.id}" style="width:auto">${['agendada', 'confirmada', 'asistio', 'no_asistio', 'cancelada'].map((s) => `<option ${s === a.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>`).join('') || '<p class="tag">Sin citas.</p>'}
  <h3>Mensajes</h3>${mq.map((q) => `<div class="tag">${fmtDate(q.due_on)} · ${esc(KINDS[q.kind] || q.kind)} · ${esc(q.status)}</div>`).join('') || '<p class="tag">Ninguno todavía.</p>'}</div></div>
  <h3>Historial</h3><div class="hist">${act.map((a) => `<div>${esc(a.body)} <span>· ${esc(a.actor || '')} · ${fmtDT(a.created_at)}</span></div>`).join('') || '<p class="tag">Sin movimientos.</p>'}</div>`);
  $('#pe').onclick = () => editPatient(p);
  $('#pw').onclick = () => { const c = S.chats.find((x) => x.patient_id === id || x.phone === p.phone); dlg.close(); if (c) S.curChat = c.jid; else S.newChatFor = id; location.hash = 'whatsapp'; if (view() === 'whatsapp') show(); };
  $('#pt').onclick = () => addTreatment(p);
  $('#pa').onclick = () => addAppointment(p);
  $('#pn').onclick = () => noteDialog(p);
  document.querySelectorAll('.apst').forEach((s) => s.onchange = async () => { await run(sb.from('appointments').update({ status: s.value }).eq('id', s.dataset.id), 'Cita actualizada'); const a = S.appts.find((x) => x.id === s.dataset.id); if (a) a.status = s.value; });
}
function noteDialog(p) {
  openDlg(`<form id="nf"><div class="dlgHead"><h2>Nota para ${esc(p.name)}</h2><button type="button" data-close class="sm">Cerrar</button></div><textarea id="n_body" required></textarea><div class="acts" style="margin-top:12px"><button class="pri">Guardar nota</button><button type="button" id="nback">Volver a la ficha</button></div></form>`);
  $('#nback').onclick = () => openPatient(p.id);
  $('#nf').onsubmit = async (e) => { e.preventDefault(); await run(sb.from('activities').insert({ patient_id: p.id, kind: 'nota', body: $('#n_body').value.trim(), actor: S.me?.name }), 'Nota guardada'); openPatient(p.id); };
}
function addTreatment(p) {
  openDlg(`<form id="tf"><div class="dlgHead"><h2>Tratamiento de ${esc(p.name)}</h2><button type="button" data-close class="sm">Cerrar</button></div>
  <div class="form2"><div><label for="t_type">Tratamiento</label><select id="t_type" required>${S.types.filter((t) => t.active).map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select></div>
  <div><label for="t_date">Fecha</label><input id="t_date" type="date" required value="${todayStr()}"></div>
  <div><label for="t_zone">Zona</label><input id="t_zone" placeholder="frente, labios, ojeras…"></div>
  <div><label for="t_prod">Producto</label><input id="t_prod"></div>
  <div><label for="t_price">Valor (COP)</label><input id="t_price" type="number" min="0" step="1000"></div></div>
  <p class="tag">Al guardar, el CRM programa solo los mensajes de cuidados, control, reseña y retoque de este tratamiento.</p>
  <div class="acts"><button class="pri">Guardar</button><button type="button" id="tback">Volver</button></div></form>`);
  $('#tback').onclick = () => openPatient(p.id);
  $('#tf').onsubmit = async (e) => {
    e.preventDefault();
    await run(sb.from('treatments').insert({ patient_id: p.id, type_id: $('#t_type').value, performed_at: $('#t_date').value, zone: $('#t_zone').value || null, product: $('#t_prod').value || null, price: $('#t_price').value || null }), 'Tratamiento registrado');
    const { data } = await sb.from('patients').select('*').eq('id', p.id).single(); Object.assign(p, data);
    openPatient(p.id);
  };
}
function addAppointment(p) {
  openDlg(`<form id="af"><div class="dlgHead"><h2>Cita para ${esc(p.name)}</h2><button type="button" data-close class="sm">Cerrar</button></div>
  <div class="form2"><div><label for="a_kind">Tipo</label><select id="a_kind"><option value="valoracion">Valoración</option><option value="virtual">Valoración virtual</option><option value="tratamiento">Tratamiento</option><option value="control">Control</option></select></div>
  <div><label for="a_dt">Fecha y hora (Colombia)</label><input id="a_dt" type="datetime-local" required></div>
  <div><label for="a_owner">Asesora</label><select id="a_owner">${S.members.map((x) => `<option value="${x.user_id}">${esc(x.name)}</option>`).join('')}</select></div></div>
  <label for="a_notes">Notas</label><input id="a_notes">
  <label class="chk"><input type="checkbox" id="a_wa" ${p.phone ? 'checked' : 'disabled'}> Enviar confirmación por WhatsApp</label>
  <div class="acts" style="margin-top:12px"><button class="pri">Agendar</button><button type="button" id="aback">Volver</button></div></form>`);
  $('#a_owner').value = S.me?.user_id || '';
  $('#aback').onclick = () => openPatient(p.id);
  $('#af').onsubmit = async (e) => {
    e.preventDefault();
    const local = $('#a_dt').value; // hora de Colombia (UTC-5, sin horario de verano)
    const starts = new Date(local + ':00-05:00').toISOString();
    const a = await run(sb.from('appointments').insert({ patient_id: p.id, kind: $('#a_kind').value, starts_at: starts, owner: $('#a_owner').value || null, notes: $('#a_notes').value || null }).select().single(), 'Cita agendada');
    S.appts.push(a);
    if ($('#a_wa').checked) {
      const first = p.name.split(' ')[0];
      const txt = `Hola ${first}, te confirmamos tu cita de ${a.kind === 'virtual' ? 'valoración virtual' : a.kind} el ${new Date(starts).toLocaleString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: TZ })} en ${S.settings.clinic_name || 'la clínica'}. Si necesitas cambiarla, respóndenos por aquí.`;
      await run(sb.rpc('send_whatsapp', { p_patient: p.id, p_body: txt }), 'Cita agendada y confirmación enviada');
    }
    const { data } = await sb.from('patients').select('*').eq('id', p.id).single(); Object.assign(p, data);
    openPatient(p.id);
  };
}

// ---------- Agenda ----------
function agenda(m) {
  const t = todayStr();
  const list = S.appts.filter((a) => a.starts_at >= addDays(t, -1)).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  m.innerHTML = `<header class="h"><div><h1>Agenda</h1><p class="sub">Valoraciones, tratamientos y controles desde hoy.</p></div></header>
  <div class="card scroll"><table class="stack"><thead><tr><th>Fecha y hora</th><th>Paciente</th><th>Tipo</th><th>Estado</th><th>Asesora</th></tr></thead>
  <tbody>${list.map((a) => `<tr class="click" data-p="${a.patient_id}"><td><b>${fmtDT(a.starts_at)}</b></td><td>${esc(P(a.patient_id)?.name)}</td><td>${esc(a.kind)}</td><td><span class="pill ${a.status === 'confirmada' || a.status === 'asistio' ? 'g' : a.status === 'cancelada' || a.status === 'no_asistio' ? 'r' : 'y'}">${esc(a.status)}</span></td><td>${esc(memberName(a.owner))}</td></tr>`).join('')}</tbody></table>
  ${list.length ? '' : '<p class="empty">No hay citas próximas. Agéndalas desde la ficha del paciente.</p>'}</div>`;
  m.onclick = (e) => { const r = e.target.closest('[data-p]'); if (r) openPatient(r.dataset.p); };
}

// ---------- WhatsApp ----------
function whatsapp(m) {
  const s = S.session;
  if (!s || s.status !== 'connected') {
    m.innerHTML = `<header class="h"><div><h1>WhatsApp</h1><p class="sub">Conecta el WhatsApp Business de la clínica escaneando el código QR.</p></div></header><div class="card" id="waSetup"></div>`;
    drawWaSetup($('#waSetup'));
    if (!S.chats.length) return;
  } else m.innerHTML = `<header class="h"><div><h1>Bandeja de WhatsApp</h1><p class="sub">Cada chat con su paciente al lado. Número conectado: +${esc(s.phone || '')}</p></div><span class="pill g">● Conectado por QR</span></header>`;
  m.insertAdjacentHTML('beforeend', `<div class="filters"><input id="cs" placeholder="Buscar chat…"></div><div class="chat"><div class="list" id="chats"></div><div class="conv" id="conv"><p class="empty">Elige un chat.</p></div></div>`);
  $('#cs').oninput = drawChatList;
  drawChatList();
  if (S.newChatFor) { const id = S.newChatFor; S.newChatFor = null; drawNewChat(id); }
  else if (S.curChat) loadMessages(S.curChat);
  $('#chats').onclick = (e) => { const d = e.target.closest('[data-c]'); if (d) { S.curChat = d.dataset.c; drawChatList(); loadMessages(S.curChat); } };
}
async function drawWaSetup(box) {
  const s = S.session;
  const { data: devices } = await sb.from('wa_gateway_devices').select('*').order('created_at', { ascending: false }).limit(5);
  const pending = (devices || []).filter((d) => d.status === 'pending');
  const approved = (devices || []).find((d) => d.status === 'approved');
  let html = '';
  if (!approved) html += `<h2>1. Autorizar la pasarela</h2>${pending.length ? pending.map((d) => `<div class="row"><div class="grow"><b>${esc(d.label || 'Pasarela')}</b><span>Solicitud del ${fmtDT(d.created_at)}</span></div>${S.me?.role === 'admin' ? `<button class="pri sm" data-dev="${d.id}">Autorizar</button>` : '<span class="tag">Debe autorizarla un administrador</span>'}</div>`).join('') : '<p class="tag">Aún no hay ninguna pasarela pidiendo autorización. Despliega la carpeta gateway/ en Railway (ver README) y esta pantalla mostrará la solicitud.</p>'}`;
  else html += `<p class="tag">Pasarela autorizada (${esc(approved.label || '')}) · última señal ${fmtDT(approved.last_seen)}</p>`;
  if (s?.status === 'qr' && s.qr) html += `<h2>2. Escanea el código</h2><p class="tag">En el celular de la clínica: WhatsApp Business → Dispositivos vinculados → Vincular dispositivo.</p><div class="qr" id="qrBox"></div>`;
  else if (approved) html += `<p>Estado: <b>${esc(s?.status || 'esperando a la pasarela')}</b> ${esc(s?.message || '')}</p>`;
  box.innerHTML = html;
  box.onclick = async (e) => { const b = e.target.closest('[data-dev]'); if (b) { await run(sb.rpc('wa_gateway_decide', { p_id: b.dataset.dev, p_approve: true }), 'Pasarela autorizada'); drawWaSetup(box); } };
  if (s?.status === 'qr' && s.qr) {
    const QR = await import('https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm');
    $('#qrBox').innerHTML = await QR.default.toString(s.qr, { type: 'svg', width: 260, margin: 1 });
  }
}
function drawChatList() {
  const box = $('#chats'); if (!box) return;
  const q = ($('#cs')?.value || '').toLowerCase();
  box.innerHTML = S.chats.filter((c) => !q || [c.name, c.phone, P(c.patient_id)?.name].some((v) => String(v || '').toLowerCase().includes(q)))
    .map((c) => `<div data-c="${esc(c.jid)}" class="${c.jid === S.curChat ? 'on' : ''}">${c.unread ? `<i>${c.unread}</i>` : ''}<b>${esc(P(c.patient_id)?.name || c.name || '+' + (c.phone || ''))}</b><span>${esc(c.preview || '')}</span></div>`).join('') || '<p class="empty">Sin chats todavía.</p>';
}
async function loadMessages(jid) {
  const c = S.chats.find((x) => x.jid === jid); if (!c) return;
  const { data } = await sb.from('wa_messages').select('*').eq('chat_jid', jid).order('ts', { ascending: false }).limit(80);
  if (c.unread) { await sb.from('wa_chats').update({ unread: 0 }).eq('jid', jid); c.unread = 0; badges(); drawChatList(); }
  const p = P(c.patient_id);
  const box = $('#conv'); if (!box || S.curChat !== jid) return;
  box.innerHTML = `<div class="ctx"><b>${esc(p?.name || c.name || '+' + c.phone)}</b>${p ? `<span class="pill">${esc(stageName[p.stage])}</span><span class="pill ${pState_(p)[1]}">${pState_(p)[0]}</span><button class="sm" id="cf" style="margin-left:auto">Ver ficha</button>` : '<span class="tag">Sin ficha</span>'}</div>
  <div class="bub" id="bub">${(data || []).reverse().map((x) => `<p class="${x.from_me ? 'me' : ''}">${esc(x.body || '[' + x.type + ']')}<small>${fmtDT(x.ts)}${x.from_me && x.status ? ' · ' + esc(x.status) : ''}</small></p>`).join('')}</div>
  <form class="send" id="sf"><input id="tx" placeholder="Escribe una respuesta…" autocomplete="off"><button class="pri">Enviar</button></form>`;
  const bub = $('#bub'); bub.scrollTop = bub.scrollHeight;
  if (p) $('#cf').onclick = () => openPatient(p.id);
  $('#sf').onsubmit = async (e) => {
    e.preventDefault(); const v = $('#tx').value.trim(); if (!v) return;
    $('#tx').value = '';
    await run(sb.rpc('send_whatsapp', { p_patient: c.patient_id, p_body: v, p_chat_jid: jid }));
    bub.insertAdjacentHTML('beforeend', `<p class="me">${esc(v)}<small>enviando…</small></p>`); bub.scrollTop = bub.scrollHeight;
  };
}
function drawNewChat(pid) {
  const p = P(pid); const box = $('#conv'); if (!p || !box) return;
  box.innerHTML = `<div class="ctx"><b>${esc(p.name)}</b><span class="tag">Nuevo chat · +${esc(p.phone || '')}</span></div><div class="bub"></div><form class="send" id="sf"><input id="tx" placeholder="Escribe el primer mensaje…"><button class="pri">Enviar</button></form>`;
  $('#sf').onsubmit = async (e) => { e.preventDefault(); const v = $('#tx').value.trim(); if (!v) return; await run(sb.rpc('send_whatsapp', { p_patient: pid, p_body: v }), 'Mensaje enviado'); $('#tx').value = ''; };
}

// ---------- Tratamientos y reglas ----------
function tratamientos(m) {
  const admin = S.me?.role === 'admin';
  m.innerHTML = `<header class="h"><div><h1>Tratamientos y reglas</h1><p class="sub">Cada tratamiento programa sus mensajes solo. Variables: {nombre} {tratamiento} {zona} {fecha} {resena} {clinica}.</p></div>${admin ? '<button class="pri" id="nt">+ Tratamiento</button>' : ''}</header>
  <div class="card scroll"><table class="stack"><thead><tr><th>Tratamiento</th><th>Mensajes que programa</th><th></th></tr></thead><tbody>
  ${S.types.map((t) => `<tr><td><b>${esc(t.name)}</b><br><span class="tag">${esc(t.category)}${t.active ? '' : ' · inactivo'}</span></td><td><div class="tl">${(t.steps || []).map((s) => `<span>Día ${esc(s.day)} · ${esc(KINDS[s.kind] || s.kind)}</span>`).join('')}</div></td><td>${admin ? `<button class="sm" data-t="${esc(t.id)}">Editar</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
  if (!admin) return;
  $('#nt').onclick = () => editType({ id: '', name: '', category: 'facial', steps: [], active: true, sort: 100 });
  m.querySelector('tbody').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) editType(S.types.find((t) => t.id === b.dataset.t)); };
}
function editType(t) {
  const stepRow = (s = {}) => `<div class="step"><input type="number" min="0" class="s_day" value="${esc(s.day ?? 14)}" aria-label="Día"><select class="s_kind" aria-label="Tipo">${Object.entries(KINDS).filter(([k]) => !['reactivacion', 'cumpleanos', 'campana'].includes(k)).map(([k, v]) => `<option value="${k}" ${k === s.kind ? 'selected' : ''}>${v}</option>`).join('')}</select><textarea class="s_tpl" aria-label="Mensaje">${esc(s.template)}</textarea><button type="button" class="sm s_del">Quitar</button></div>`;
  openDlg(`<form id="tyf"><div class="dlgHead"><h2>${t.id ? esc(t.name) : 'Nuevo tratamiento'}</h2><button type="button" data-close class="sm">Cerrar</button></div>
  <div class="form2"><div><label for="ty_name">Nombre</label><input id="ty_name" required value="${esc(t.name)}"></div><div><label for="ty_cat">Categoría</label><input id="ty_cat" value="${esc(t.category)}"></div></div>
  <label class="chk"><input type="checkbox" id="ty_act" ${t.active ? 'checked' : ''}> Activo (genera mensajes)</label>
  <h3>Mensajes (día después del tratamiento · tipo · texto)</h3><div class="steps" id="steps">${(t.steps || []).map(stepRow).join('')}</div>
  <div class="acts" style="margin-top:12px"><button type="button" id="addS">+ Paso</button><button class="pri">Guardar</button></div>
  <p class="tag">Cuidados, control y sesión se envían a todos los pacientes; los demás solo a quienes autorizaron mensajes comerciales.</p></form>`);
  $('#addS').onclick = () => $('#steps').insertAdjacentHTML('beforeend', stepRow());
  $('#steps').onclick = (e) => { if (e.target.classList.contains('s_del')) e.target.closest('.step').remove(); };
  $('#tyf').onsubmit = async (e) => {
    e.preventDefault();
    const steps = [...document.querySelectorAll('.step')].map((r) => ({ day: Number($('.s_day', r).value), kind: $('.s_kind', r).value, template: $('.s_tpl', r).value.trim() })).filter((s) => s.template).sort((a, b) => a.day - b.day);
    const row = { name: $('#ty_name').value.trim(), category: $('#ty_cat').value.trim() || 'facial', active: $('#ty_act').checked, steps };
    if (!t.id) row.id = row.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const saved = t.id ? await run(sb.from('treatment_types').update(row).eq('id', t.id).select().single(), 'Reglas guardadas') : await run(sb.from('treatment_types').insert(row).select().single(), 'Tratamiento creado');
    const i = S.types.findIndex((x) => x.id === saved.id); if (i >= 0) S.types[i] = saved; else S.types.push(saved);
    dlg.close(); show();
  };
}

// ---------- Campañas ----------
async function campanas(m) {
  const { data: camps } = await sb.from('campaigns').select('*').order('created_at', { ascending: false }).limit(50);
  const { data: stats } = await sb.from('message_queue').select('campaign_id,status').not('campaign_id', 'is', null).limit(10000);
  const st = {}; (stats || []).forEach((x) => { st[x.campaign_id] ??= {}; st[x.campaign_id][x.status] = (st[x.campaign_id][x.status] || 0) + 1; });
  m.innerHTML = `<header class="h"><div><h1>Campañas</h1><p class="sub">Elige un grupo de pacientes y un mensaje. Los mensajes pasan a la cola de Retoques para aprobarlos y salen en tandas, respetando el límite diario.</p></div></header>
  <div class="grid2"><form class="card" id="cf"><h2>Nueva campaña</h2>
    <label for="c_name">Nombre</label><input id="c_name" required placeholder="Chequeo ecográfico de rellenos">
    <div class="form2"><div><label for="c_dorm">Sin visita hace más de (días)</label><input id="c_dorm" type="number" min="0" placeholder="180"></div>
    <div><label for="c_type">Se hizo el tratamiento</label><select id="c_type"><option value="">Cualquiera</option>${S.types.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select></div>
    <div><label for="c_stage">Etapa</label><select id="c_stage"><option value="">Cualquiera</option>${STAGES.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></div>
    <div><label for="c_origin">Origen</label><select id="c_origin"><option value="">Cualquiera</option>${ORIGINS.map((o) => `<option>${o}</option>`).join('')}</select></div></div>
    <label for="c_tpl">Mensaje</label><textarea id="c_tpl" required>Hola {nombre}, te escribimos de {clinica}. Este mes tenemos el chequeo con ecografía de tus rellenos para pacientes de la clínica. ¿Te gustaría agendarlo?</textarea>
    <p class="tag" id="c_count">Solo se incluyen pacientes con autorización de mensajes y sin baja.</p>
    <div class="acts"><button type="button" id="c_prev">Contar pacientes</button><button class="pri">Crear campaña</button></div></form>
  <div class="card"><h2>Campañas anteriores</h2>${(camps || []).map((c) => { const s = st[c.id] || {}; return `<div class="row"><div class="grow"><b>${esc(c.name)}</b><span>${fmtDate(c.created_at)} · ${c.total} pacientes</span></div><span class="tag">${s.enviado || 0} enviados · ${s.pendiente || 0} por aprobar</span></div>`; }).join('') || '<p class="empty">Aún no hay campañas.</p>'}</div></div>`;
  const seg = () => { const o = {}; const d = $('#c_dorm').value, t = $('#c_type').value, s = $('#c_stage').value, g = $('#c_origin').value; if (d) o.dormant_days = Number(d); if (t) o.type_id = t; if (s) o.stage = s; if (g) o.origin = g; return o; };
  $('#c_prev').onclick = async () => { const r = await run(sb.rpc('campaign_patients', { p_segment: seg() }).select('id')); $('#c_count').textContent = `${r.length} pacientes recibirían esta campaña.`; };
  $('#cf').onsubmit = async (e) => { e.preventDefault(); const r = await run(sb.rpc('create_campaign', { p_name: $('#c_name').value, p_segment: seg(), p_template: $('#c_tpl').value })); toast(`Campaña creada: ${r.total} mensajes en la cola de Retoques`); await loadAll(); show(); };
}

// ---------- Métricas ----------
async function metricas(m) {
  const r = await run(sb.rpc('crm_metrics'));
  const stages = STAGES.map(([k, t]) => [t, r.by_stage?.[k] || 0]);
  const maxS = Math.max(1, ...stages.map((s) => s[1]));
  const origins = r.by_origin || []; const maxO = Math.max(1, ...origins.map((o) => o.n));
  m.innerHTML = `<header class="h"><div><h1>${r.botox_return == null ? 'Métricas del CRM' : `${r.botox_return} % de los pacientes de bótox vuelven a tiempo`}</h1><p class="sub">Calculado con los datos registrados en el CRM.</p></div></header>
  <div class="kpis">
    <div class="kpi hot"><span class="tag">Tasa de retoque bótox</span><b>${r.botox_return == null ? '—' : r.botox_return + ' %'}</b><span class="tag">bótox de hace 4 a 10 meses que volvieron</span></div>
    <div class="kpi"><span class="tag">Dormidos reactivados (90 días)</span><b>${r.reactivated_90}</b><span class="tag">de ${r.dormant} dormidos hoy</span></div>
    <div class="kpi"><span class="tag">Mensajes automáticos (30 días)</span><b>${r.auto_sent_30}</b><span class="tag">${r.sent_30} WhatsApp en total</span></div>
    <div class="kpi"><span class="tag">Tratamientos (30 días)</span><b>${r.treatments_30}</b><span class="tag">${money(r.revenue_30)} registrados</span></div>
  </div>
  <div class="grid2"><div class="card"><h2>Pacientes por etapa</h2>${stages.map(([t, n]) => `<div class="brow"><span>${t}</span><div class="bar"><i style="width:${(100 * n / maxS).toFixed(1)}%"></i></div><b>${n}</b></div>`).join('')}</div>
  <div class="card"><h2>Pacientes nuevos por origen (90 días)</h2>${origins.map((o) => `<div class="brow"><span>${esc(o.origin)}</span><div class="bar"><i style="width:${(100 * o.n / maxO).toFixed(1)}%"></i></div><b>${o.n}</b></div>`).join('') || '<p class="empty">Sin datos todavía.</p>'}</div></div>`;
}

// ---------- Ajustes ----------
function ajustes(m) {
  const admin = S.me?.role === 'admin';
  const s = S.settings;
  m.innerHTML = `<header class="h"><div><h1>Ajustes</h1><p class="sub">Equipo, protección del número de WhatsApp y datos de la clínica.</p></div></header>
  <div class="grid2"><form class="card" id="sf2"><h2>Envíos y datos</h2>
    <div class="form2"><div><label for="s_lim">Máximo de mensajes automáticos por día</label><input id="s_lim" type="number" min="1" max="300" value="${esc(s.daily_limit ?? 60)}"></div>
    <div><label for="s_dorm">Días sin visita para «dormido»</label><input id="s_dorm" type="number" min="30" value="${esc(s.dormant_days ?? 180)}"></div>
    <div><label for="s_min">Espera mínima entre envíos (s)</label><input id="s_min" type="number" min="10" value="${esc(s.min_gap_seconds ?? 45)}"></div>
    <div><label for="s_max">Espera máxima entre envíos (s)</label><input id="s_max" type="number" min="10" value="${esc(s.max_gap_seconds ?? 120)}"></div>
    <div><label for="s_from">Enviar desde (hora)</label><input id="s_from" type="number" min="0" max="23" value="${esc(s.send_window?.from ?? 8)}"></div>
    <div><label for="s_to">Hasta (hora)</label><input id="s_to" type="number" min="1" max="24" value="${esc(s.send_window?.to ?? 19)}"></div></div>
    <label for="s_rev">Enlace para reseñas de Google</label><input id="s_rev" value="${esc(s.review_link || '')}" placeholder="https://g.page/r/...">
    <label for="s_name">Nombre de la clínica en los mensajes</label><input id="s_name" value="${esc(s.clinic_name || '')}">
    ${admin ? '<div class="acts" style="margin-top:14px"><button class="pri">Guardar</button></div>' : '<p class="tag">Solo el administrador puede cambiar estos datos.</p>'}</form>
  <div class="card"><h2>Equipo</h2>${S.members.map((x) => `<div class="row"><div class="av">${ini(x.name)}</div><div class="grow"><b>${esc(x.name)}</b><span>${esc(x.email)} · ${esc(x.role)}${x.active ? '' : ' · inactiva'}</span></div>${admin && x.user_id !== S.me.user_id ? `<button class="sm" data-m="${x.user_id}" data-act="${x.active}">${x.active ? 'Desactivar' : 'Activar'}</button>` : ''}</div>`).join('')}
    ${admin ? `<form id="mf"><h3>Agregar persona</h3><p class="tag">Primero esa persona entra al CRM y pulsa «Crear cuenta». Luego la agregas aquí con su correo.</p><div class="form2"><div><label for="m_email">Correo</label><input id="m_email" type="email" required></div><div><label for="m_name">Nombre</label><input id="m_name" required></div><div><label for="m_role">Rol</label><select id="m_role"><option value="asesora">Asesora</option><option value="admin">Administrador</option></select></div></div><div class="acts" style="margin-top:12px"><button class="pri">Agregar</button></div></form>` : ''}
    <h3>WhatsApp</h3><p class="tag">Estado: ${esc(S.session?.status || 'sin pasarela')}${S.session?.phone ? ' · +' + esc(S.session.phone) : ''}</p>${admin ? '<div class="acts"><button class="sm" id="wrs">Reiniciar conexión</button><button class="sm" id="wlo">Desvincular número</button></div>' : ''}</div></div>`;
  if (!admin) return;
  $('#sf2').onsubmit = async (e) => {
    e.preventDefault();
    const rows = { daily_limit: Number($('#s_lim').value), dormant_days: Number($('#s_dorm').value), min_gap_seconds: Number($('#s_min').value), max_gap_seconds: Number($('#s_max').value), send_window: { from: Number($('#s_from').value), to: Number($('#s_to').value) }, review_link: $('#s_rev').value.trim(), clinic_name: $('#s_name').value.trim() };
    for (const [key, value] of Object.entries(rows)) await run(sb.from('settings').update({ value }).eq('key', key));
    Object.assign(S.settings, rows); toast('Ajustes guardados');
  };
  $('#mf').onsubmit = async (e) => { e.preventDefault(); await run(sb.rpc('add_member', { p_email: $('#m_email').value, p_name: $('#m_name').value, p_role: $('#m_role').value }), 'Persona agregada'); await loadAll(); show(); };
  m.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-m]');
    if (b) { await run(sb.from('members').update({ active: b.dataset.act !== 'true' }).eq('user_id', b.dataset.m), 'Equipo actualizado'); await loadAll(); show(); }
  });
  $('#wrs').onclick = () => run(sb.from('wa_commands').insert({ action: 'restart', created_by: S.me.name }), 'Reinicio pedido');
  $('#wlo').onclick = () => { if (confirmBox('¿Desvincular el número? Habrá que escanear un QR nuevo.')) run(sb.from('wa_commands').insert({ action: 'logout', created_by: S.me.name }), 'Desvinculación pedida'); };
}
const confirmBox = (text) => { try { return window.confirm(text); } catch { return true; } };

// ---------- Importar CSV ----------
function importDialog() {
  openDlg(`<div class="dlgHead"><h2>Importar la base de pacientes</h2><button data-close class="sm">Cerrar</button></div>
  <p>Sube un CSV (desde Excel: Guardar como → CSV UTF-8). Columnas que reconoce: <b>nombre, celular, correo, ciudad, país, origen, interés, tratamiento, fecha del tratamiento, zona, valor, cumpleaños, autoriza, notas</b>. Un paciente con varios tratamientos puede venir en varias filas.</p>
  <input type="file" id="csvf" accept=".csv,text/csv"><div id="csvp"></div>`);
  $('#csvf').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const rows = parseCSV(await f.text());
    if (rows.length < 2) { $('#csvp').innerHTML = '<p class="tag">El archivo está vacío.</p>'; return; }
    const map = mapColumns(rows[0]);
    const { patients, treatments, unknownTypes, errors } = toPatientRows(rows, map, S.types);
    $('#csvp').innerHTML = `<h3>Vista previa</h3><p>${patients.length} pacientes y ${treatments.length} tratamientos. Columnas reconocidas: ${Object.keys(map).map(esc).join(', ') || 'ninguna'}.</p>
    ${unknownTypes.length ? `<p class="tag">Tratamientos que no están en el catálogo (se guardan como nota): ${unknownTypes.slice(0, 15).map(esc).join(', ')}</p>` : ''}
    ${errors.length ? `<p class="tag">${errors.length} filas sin nombre se omiten.</p>` : ''}
    <label class="chk"><input type="checkbox" id="csvc"> Todos estos pacientes autorizaron mensajes comerciales (márcalo solo si es cierto)</label>
    <div class="acts" style="margin-top:12px"><button class="pri" id="csvgo">Importar</button></div><p class="tag" id="csvst"></p>`;
    $('#csvgo').onclick = async () => {
      $('#csvgo').disabled = true;
      const consent = $('#csvc').checked;
      const byPhone = new Map(S.patients.filter((p) => p.phone).map((p) => [p.phone, p.id]));
      let created = 0, merged = 0;
      const idFor = new Map();
      for (let i = 0; i < patients.length; i += 200) {
        const chunk = patients.slice(i, i + 200);
        const fresh = chunk.filter((p) => !(p.phone && byPhone.has(p.phone)));
        chunk.filter((p) => p.phone && byPhone.has(p.phone)).forEach((p) => { idFor.set(p.key, byPhone.get(p.phone)); merged++; });
        if (fresh.length) {
          const ins = await run(sb.from('patients').insert(fresh.map(({ key, ...p }) => ({ ...p, marketing_consent: consent || p.marketing_consent, stage: 'fidelizado' }))).select('id,phone,name'));
          ins.forEach((r, j) => idFor.set(fresh[j].key, r.id));
          created += ins.length;
        }
        $('#csvst').textContent = `Pacientes: ${created} nuevos, ${merged} ya existían…`;
      }
      const trs = treatments.filter((t) => idFor.has(t.key)).map(({ key, ...t }) => ({ ...t, patient_id: idFor.get(key) }));
      for (let i = 0; i < trs.length; i += 300) { await run(sb.from('treatments').insert(trs.slice(i, i + 300))); $('#csvst').textContent = `Tratamientos: ${Math.min(i + 300, trs.length)} de ${trs.length}…`; }
      // Nuevos sin tratamientos quedan como leads, no como fidelizados
      const noTr = [...idFor.values()].filter((id) => !trs.some((t) => t.patient_id === id));
      for (let i = 0; i < noTr.length; i += 200) await sb.from('patients').update({ stage: 'nuevo' }).in('id', noTr.slice(i, i + 200)).eq('stage', 'fidelizado');
      const n = await run(sb.rpc('generate_reminders'));
      $('#csvst').textContent = `Listo: ${created} pacientes nuevos, ${merged} ya existían, ${trs.length} tratamientos. Se prepararon ${n} mensajes en Retoques.`;
      await loadAll();
    };
  };
}

boot();
