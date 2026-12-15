// Prueba la lectura del CSV de pacientes: node scripts/test-csv.mjs
import assert from 'node:assert/strict';
import { parseCSV, mapColumns, toPatientRows, parseDate, normalizePhone } from '../public/csv.js';

const types = ['botox', 'labios', 'acido_hialuronico', 'ecografia', 'bioestimulador'].map((id) => ({ id, name: id }));
const csv = '﻿Nombre;Apellido;Celular;Correo;Tratamiento;Fecha;Valor;Autoriza\n' +
  'Daniela;Restrepo;300 123 4567;d@x.co;Toxina botulínica;15/08/2026;$ 900.000;si\n' +
  'Daniela;Restrepo;3001234567;;Relleno de labios;2026-03-10;1.200.000;si\n' +
  '"Carolina, M";;+57 301 222 3333;;Láser raro;01/02/2026;;no\n' +
  ';;3000000000;;;;;\n';
const rows = parseCSV(csv);
assert.equal(rows.length, 5);
assert.equal(rows[3][0], 'Carolina, M');
const map = mapColumns(rows[0]);
assert.deepEqual(Object.keys(map).sort(), ['consent', 'date', 'email', 'last', 'name', 'phone', 'price', 'treatment'].sort());
const r = toPatientRows(rows, map, types);
assert.equal(r.patients.length, 2, 'Daniela se une por celular');
assert.equal(r.patients[0].name, 'Daniela Restrepo');
assert.equal(r.patients[0].phone, '573001234567');
assert.equal(r.patients[0].marketing_consent, true);
assert.deepEqual(r.treatments.map((t) => [t.type_id, t.performed_at, t.price]), [['botox', '2026-08-15', 900000], ['labios', '2026-03-10', 1200000]]);
assert.deepEqual(r.unknownTypes, ['Láser raro']);
assert.match(r.patients[1].notes, /Láser raro/);
assert.deepEqual(r.errors, [5]);
assert.equal(parseDate('45658'), '2025-01-01');
assert.equal(parseDate('31/13/2026'), null);
assert.equal(normalizePhone('12'), null);
console.log('csv ok');
