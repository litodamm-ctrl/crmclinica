// Lectura del CSV de pacientes (sin dependencias, también se prueba con Node).

export function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0] || '';
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((v) => v.trim() !== '')) rows.push(row);
  return rows.map((r) => r.map((v) => v.trim()));
}

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const ALIASES = {
  name: ['nombre', 'nombre completo', 'paciente', 'cliente', 'name', 'nombres'],
  last: ['apellido', 'apellidos'],
  phone: ['celular', 'telefono', 'movil', 'whatsapp', 'phone', 'tel', 'numero', 'contacto'],
  email: ['correo', 'email', 'e mail', 'correo electronico', 'mail'],
  city: ['ciudad', 'city'],
  country: ['pais', 'country'],
  origin: ['origen', 'fuente', 'canal', 'como nos conocio'],
  interest: ['interes', 'servicio de interes', 'consulta'],
  treatment: ['tratamiento', 'procedimiento', 'servicio', 'tratamiento realizado'],
  date: ['fecha', 'fecha tratamiento', 'fecha del tratamiento', 'fecha procedimiento', 'ultima visita', 'fecha de atencion', 'fecha cita'],
  zone: ['zona', 'area'],
  price: ['valor', 'precio', 'monto', 'total'],
  birthday: ['cumpleanos', 'fecha de nacimiento', 'nacimiento'],
  consent: ['autoriza', 'autorizacion', 'consentimiento', 'acepta mensajes'],
  notes: ['notas', 'observaciones', 'comentarios']
};

export function mapColumns(header) {
  const map = {};
  header.forEach((h, i) => {
    const n = norm(h);
    for (const [key, list] of Object.entries(ALIASES)) {
      if (map[key] === undefined && list.includes(n)) { map[key] = i; return; }
    }
    for (const [key, list] of Object.entries(ALIASES)) {
      if (map[key] === undefined && list.some((a) => n.startsWith(a + ' ') || n.endsWith(' ' + a))) { map[key] = i; return; }
    }
  });
  return map;
}

export function normalizePhone(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (!d) return null;
  if (d.length === 10 && d[0] === '3') d = '57' + d;
  return d.length >= 10 ? d : null;
}

// Acepta 2026-03-15, 15/03/2026, 15-03-26, 15.03.2026 y números de serie de Excel.
export function parseDate(v) {
  v = String(v || '').trim();
  if (!v) return null;
  let m;
  if ((m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return iso(+m[1], +m[2], +m[3]);
  if ((m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/))) { let y = +m[3]; if (y < 100) y += 2000; return iso(y, +m[2], +m[1]); }
  if (/^\d{5}$/.test(v)) { const d = new Date(Date.UTC(1899, 11, 30) + Number(v) * 864e5); return d.toISOString().slice(0, 10); }
  return null;
}
function iso(y, mo, d) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const TYPE_HINTS = [
  ['botox', ['botox', 'toxina', 'bótox']],
  ['labios', ['labio']],
  ['ojeras', ['ojera']],
  ['rinomodelacion', ['rinomodel', 'nariz']],
  ['armonizacion', ['armoniz']],
  ['jawline', ['jawline', 'mandib']],
  ['masc_fem', ['masculiniz', 'feminiz']],
  ['bioestimulador', ['bioestim', 'radiesse', 'harmonyca', 'colageno']],
  ['gluteos', ['glute', 'sculptra']],
  ['pdrn', ['pdrn', 'salmon']],
  ['endolifting_corporal', ['endolifting corporal']],
  ['endolifting_facial', ['endolift']],
  ['capilar', ['capilar', 'exosoma', 'cabello']],
  ['sueroterapia', ['suero']],
  ['peptidos', ['peptido']],
  ['correccion_rellenos', ['correccion']],
  ['acido_hialuronico', ['hialuron', 'relleno']],
  ['ecografia', ['ecograf', 'doppler', 'biopsia']],
  ['alastin', ['alastin']],
  ['pectorales', ['pectoral']],
  ['masculino', ['pene', 'peneano', 'escroto']],
  ['valoracion', ['valoracion', 'consulta']]
];
export function guessType(text, types) {
  const n = norm(text);
  if (!n) return null;
  const exact = types.find((t) => norm(t.name) === n || t.id === n.replace(/ /g, '_'));
  if (exact) return exact.id;
  for (const [id, hints] of TYPE_HINTS) if (hints.some((h) => n.includes(norm(h))) && types.some((t) => t.id === id)) return id;
  return null;
}

const yes = (v) => /^(si|sí|s|yes|y|1|true|x|acepta|autoriza)$/i.test(String(v || '').trim());

export function toPatientRows(rows, map, types) {
  const get = (r, k) => (map[k] === undefined ? '' : (r[map[k]] || '').trim());
  const patients = new Map(); const treatments = []; const unknown = new Set(); const errors = [];
  rows.slice(1).forEach((r, i) => {
    const name = [get(r, 'name'), get(r, 'last')].filter(Boolean).join(' ').replace(/\s+/g, ' ');
    if (!name) { errors.push(i + 2); return; }
    const phone = normalizePhone(get(r, 'phone'));
    const key = phone || norm(name);
    if (!patients.has(key)) {
      patients.set(key, {
        key, name, phone, email: get(r, 'email') || null, city: get(r, 'city') || null, country: get(r, 'country') || 'Colombia',
        origin: get(r, 'origin') || 'Base importada', interest: get(r, 'interest') || null, birthday: parseDate(get(r, 'birthday')),
        marketing_consent: yes(get(r, 'consent')), notes: get(r, 'notes') || null
      });
    }
    const p = patients.get(key);
    const tText = get(r, 'treatment');
    if (tText) {
      const type = guessType(tText, types);
      const date = parseDate(get(r, 'date'));
      if (type && date) {
        const price = Number(String(get(r, 'price')).replace(/[^\d]/g, '')) || null;
        treatments.push({ key, type_id: type, performed_at: date, zone: get(r, 'zone') || null, price });
      } else {
        if (!type) unknown.add(tText);
        p.notes = [p.notes, `Tratamiento anterior: ${tText}${get(r, 'date') ? ' (' + get(r, 'date') + ')' : ''}`].filter(Boolean).join(' · ');
      }
    }
  });
  return { patients: [...patients.values()], treatments, unknownTypes: [...unknown], errors };
}
