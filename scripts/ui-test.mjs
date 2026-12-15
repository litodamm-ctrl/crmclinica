// Recorre todas las pantallas con un Supabase falso y falla si hay errores de JavaScript.
// Uso: node scripts/ui-test.mjs  (requiere playwright y un Chromium instalado)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = p.startsWith('/scripts/') ? path.join(root, p) : path.join(root, 'public', p);
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'text/plain' }); res.end(buf); });
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/fonts|Failed to load resource/.test(m.text())) errors.push(m.text()); });
await page.route('**/cdn.jsdelivr.net/npm/@supabase/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(path.join(root, 'scripts/mock-supabase.mjs'), 'utf8') }));
await page.route('**/fonts.googleapis.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));

const shots = process.env.SHOTS;
async function visit(v, check) {
  await page.goto(`${base}/#${v}`); await page.waitForTimeout(400);
  const txt = await page.locator('main').innerText();
  if (!check.test(txt)) errors.push(`#${v}: no aparece ${check}`);
  if (shots) await page.screenshot({ path: `${shots}/${v}.png` });
}
await visit('dia', /Mensajes por aprobar/);
await visit('retoques', /No se pudieron enviar[\s\S]*Daniela Restrepo/);
await page.locator('button[data-a="ok"]').first().click(); await page.waitForTimeout(200);
await visit('embudo', /Presupuesto/);
await visit('pacientes', /Isabel <b>Torres<\/b>/); // el nombre con etiquetas debe verse como texto
await page.locator('tr.click').first().click(); await page.waitForTimeout(300);
if (!(await page.locator('#dlg[open]').count())) errors.push('La ficha no abrió');
if (shots) await page.screenshot({ path: `${shots}/ficha.png` });
await page.locator('#pt').click(); await page.locator('#tf button.pri').click(); await page.waitForTimeout(300);
await page.locator('[data-close]').first().click();
await visit('agenda', /valoracion/);
await visit('whatsapp', /Valentina/);
await page.locator('[data-c]').first().click(); await page.waitForTimeout(300);
await page.fill('#tx', 'Hola Valentina'); await page.locator('#sf button').click(); await page.waitForTimeout(200);
if (shots) await page.screenshot({ path: `${shots}/whatsapp-chat.png` });
await visit('tratamientos', /Bótox/);
await visit('campanas', /Nueva campaña/);
await page.fill('#c_name', 'Prueba'); await page.locator('#cf button.pri').click(); await page.waitForTimeout(300);
await visit('metricas', /61 %/);
await visit('ajustes', /Equipo/);
await page.setViewportSize({ width: 400, height: 800 });
await visit('dia', /Mensajes por aprobar/);
const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
if (wide) errors.push('La página se desborda a lo ancho en móvil');

await browser.close(); server.close();
if (errors.length) { console.error('FALLOS:\n' + errors.join('\n')); process.exit(1); }
console.log('ui ok');
