// Supabase falso en memoria para probar la interfaz sin backend (lo usa scripts/ui-test.mjs).
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
const ago = (n) => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const uid = () => crypto.randomUUID();
const ME = '11111111-1111-1111-1111-111111111111';
const p1 = uid(), p2 = uid(), p3 = uid(), p4 = uid();
const db = {
  members: [{ user_id: ME, email: 'laura@clinica.test', name: 'Laura Gómez', role: 'admin', active: true }],
  settings: [['daily_limit', 60], ['min_gap_seconds', 45], ['max_gap_seconds', 120], ['send_window', { from: 8, to: 19 }], ['review_link', ''], ['clinic_name', 'Clínica Dr. Jorge Vives'], ['dormant_days', 180]].map(([key, value]) => ({ key, value })),
  treatment_types: [
    { id: 'botox', name: 'Bótox', category: 'facial', active: true, sort: 1, steps: [{ day: 14, kind: 'control', template: 'Hola {nombre}' }, { day: 120, kind: 'retoque', template: 'Retoque {nombre}' }] },
    { id: 'labios', name: 'Aumento de labios', category: 'facial', active: true, sort: 2, steps: [{ day: 240, kind: 'mantenimiento', template: 'x' }] }
  ],
  patients: [
    { id: p1, name: 'Daniela Restrepo', phone: '573001234567', stage: 'fidelizado', origin: 'Instagram', marketing_consent: true, last_visit_at: ago(120), owner: ME, created_at: new Date().toISOString() },
    { id: p2, name: 'Valentina Ríos', phone: '573009998888', stage: 'nuevo', origin: 'WhatsApp', interest: 'Labios', marketing_consent: false, created_at: new Date().toISOString() },
    { id: p3, name: 'Isabel <b>Torres</b>', phone: '573022223334', stage: 'presupuesto', budget: 2400000, next_action: 'Llamar', next_action_at: ago(1), marketing_consent: true, last_visit_at: ago(400), created_at: new Date().toISOString() },
    { id: p4, name: 'Sin Teléfono', stage: 'contactado', created_at: new Date().toISOString() }
  ],
  treatments: [{ id: uid(), patient_id: p1, type_id: 'botox', performed_at: ago(120), zone: 'frente', price: 900000 }],
  appointments: [{ id: uid(), patient_id: p3, starts_at: new Date(Date.now() + 3600e3).toISOString(), kind: 'valoracion', status: 'agendada', owner: ME }],
  activities: [{ id: 1, patient_id: p1, kind: 'tratamiento', body: 'Bótox · frente', actor: 'Laura', created_at: new Date().toISOString() }],
  message_queue: [
    { id: uid(), patient_id: p1, kind: 'retoque', due_on: today, body: 'Hola Daniela, ya van 4 meses desde tu bótox.', status: 'pendiente' },
    { id: uid(), patient_id: p3, kind: 'reactivacion', due_on: ago(2), body: 'Hola Isabel, hace tiempo no te vemos.', status: 'pendiente' },
    { id: uid(), patient_id: p1, kind: 'control', due_on: ago(5), body: 'x', status: 'fallido', skip_reason: 'Número no existe' }
  ],
  campaigns: [],
  wa_session: [{ id: 'main', status: 'connected', phone: '573243045018' }],
  wa_chats: [{ jid: '573009998888@s.whatsapp.net', name: 'Valentina', phone: '573009998888', patient_id: p2, last_at: new Date().toISOString(), preview: '¿Cuánto cuestan los labios?', unread: 2, archived: false }],
  wa_messages: [{ chat_jid: '573009998888@s.whatsapp.net', id: 'm1', from_me: false, body: '¿Cuánto cuestan los labios?', type: 'text', ts: new Date().toISOString() }],
  wa_gateway_devices: [], wa_outbox: [], wa_commands: []
};
export const calls = [];

class Q {
  constructor(t) { this.t = t; this.f = []; this.op = 'select'; this.one = null; this.lim = null; this.ord = null; }
  select() { if (this.op === 'select') this.op = 'select'; this.ret = true; return this; }
  eq(c, v) { this.f.push((r) => String(r[c]) === String(v)); return this; }
  in(c, v) { this.f.push((r) => v.includes(r[c])); return this; }
  gte(c, v) { this.f.push((r) => String(r[c] ?? '') >= v); return this; }
  not(c, op, v) { this.f.push((r) => r[c] != null); return this; }
  order(c, o = {}) { this.ord = [c, o.ascending !== false]; return this; }
  range(a, b) { this.lim = [a, b + 1]; return this; }
  limit(n) { this.lim = [0, n]; return this; }
  maybeSingle() { this.one = 'maybe'; return this; }
  single() { this.one = 'single'; return this; }
  insert(rows) { this.op = 'insert'; this.rows = [].concat(rows); return this; }
  update(v) { this.op = 'update'; this.val = v; return this; }
  then(res, rej) { return Promise.resolve(this.exec()).then(res, rej); }
  exec() {
    calls.push([this.op, this.t]);
    const tbl = (db[this.t] ??= []);
    let out;
    if (this.op === 'insert') { out = this.rows.map((r) => ({ id: uid(), created_at: new Date().toISOString(), ...r })); tbl.push(...out); }
    else {
      out = tbl.filter((r) => this.f.every((fn) => fn(r)));
      if (this.op === 'update') out.forEach((r) => Object.assign(r, this.val));
      if (this.ord) { const [c, asc] = this.ord; out = [...out].sort((a, b) => String(a[c] ?? '').localeCompare(String(b[c] ?? '')) * (asc ? 1 : -1)); }
      if (this.lim) out = out.slice(...this.lim);
    }
    out = JSON.parse(JSON.stringify(out));
    if (this.one) return { data: out[0] ?? null, error: !out[0] && this.one === 'single' ? { message: 'no rows' } : null };
    return { data: out, error: null };
  }
}
const RPC = {
  claim_first_admin: () => 'member',
  generate_reminders: () => 3,
  approve_messages: ({ p_ids }) => { db.message_queue.forEach((q) => { if (p_ids.includes(q.id)) q.status = 'aprobado'; }); return { approved: p_ids.length, skipped: 0, last_slot: new Date().toISOString() }; },
  skip_messages: ({ p_ids }) => { db.message_queue.forEach((q) => { if (p_ids.includes(q.id)) q.status = 'omitido'; }); return p_ids.length; },
  send_whatsapp: () => uid(),
  crm_metrics: () => ({ patients: 4, active: 1, dormant: 1, leads: 2, by_stage: { nuevo: 1, contactado: 1, presupuesto: 1, fidelizado: 1 }, by_origin: [{ origin: 'Instagram', n: 3 }, { origin: 'WhatsApp', n: 1 }], sent_30: 10, auto_sent_30: 7, queue_pending: 2, treatments_30: 3, revenue_30: 2700000, botox_return: 61, reactivated_90: 4 }),
  campaign_patients: () => db.patients.filter((p) => p.marketing_consent),
  create_campaign: ({ p_name }) => { const c = { id: uid(), name: p_name, total: 2, created_at: new Date().toISOString() }; db.campaigns.push(c); return { id: c.id, total: 2 }; },
  add_member: () => 'ok',
  wa_gateway_decide: () => 'approved'
};
export function createClient() {
  const session = { user: { id: ME, email: 'laura@clinica.test', user_metadata: {} } };
  return {
    auth: { getSession: async () => ({ data: { session } }), signInWithPassword: async () => ({ data: { session } }), signUp: async () => ({ data: { session } }), signOut: async () => ({}) },
    from: (t) => new Q(t),
    rpc: (name, args) => { calls.push(['rpc', name]); const data = RPC[name]?.(args || {}); const p = Promise.resolve({ data, error: RPC[name] ? null : { message: 'rpc ' + name } }); p.select = () => p; return p; },
    channel: () => { const ch = { on: () => ch, subscribe: () => ch }; return ch; }
  };
}
