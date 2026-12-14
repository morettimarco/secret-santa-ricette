'use strict';
/**
 * Server di sviluppo: serve frontend/ su :8080 e un finto Apps Script su :8081 (origine diversa, come in produzione).
 * Il finto backend esegue il vero Code.gs sui mock di test/gas-mock.js e, come Apps Script,
 * - risponde ai POST con un redirect 302 verso l'URL del risultato;
 * - non gestisce le richieste OPTIONS (un preflight CORS fallirebbe, come su Google).
 * Apri http://localhost:8080/_links per i link di prova di ogni schermata.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createEnv, people } = require('./gas-mock');

const FRONT_PORT = Number(process.env.PORT || 8080);
const API_PORT = FRONT_PORT + 1;
const FRONT = `http://localhost:${FRONT_PORT}/`;
const ROOT = path.join(__dirname, '..', 'frontend');
const quiet = (env) => { env.g.console = { log() {}, error() {} }; return env; };

function pad(n) { return String(n).padStart(2, '0'); }
function stamp(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function toPhase2(env, allergie) {
  env.g.fase1();
  env.part().rows().forEach((r, i) => env.post({ action: 'saveAllergie', token: r.Token_Allergie, allergie: allergie[i % allergie.length] }));
  env.g.fase2();
}
function writeAll(env, skipFirst) {
  env.part().rows().forEach((r, i) => {
    if (skipFirst && i === 0) return;
    env.post({ action: 'saveRicetta', token: r.Token_Ricetta, titolo: 'Panettone al cioccolato di ' + r.Nome,
      ingredienti: '500 g farina\n150 g burro\n120 g zucchero\n100 g cioccolato fondente\n3 uova',
      procedimento: 'Impasta farina, uova e zucchero, poi incorpora il burro a pezzetti.\nLascia lievitare due ore, aggiungi il cioccolato e cuoci a 180 °C per 45 minuti.',
      auguri: 'Buon Natale! Con affetto, il tuo Secret Santa.' });
  });
}

/* Scenari: ogni token appartiene a uno solo, quindi basta cercarlo in tutti. */
const S = {};
S.fase1 = quiet(createEnv().seed(people(5), { FRONTEND_URL: FRONT }));
S.fase1.g.fase1();
S.fase1.post({ action: 'saveAllergie', token: S.fase1.part().rows()[1].Token_Allergie, allergie: 'Lattosio, frutta secca' });

S.anonimo = quiet(createEnv().seed(people(5), { FRONTEND_URL: FRONT, DELIVERY_DATE: '2026-12-25 09:00' }));
toPhase2(S.anonimo, ['Lattosio, frutta secca', 'Nessuna', 'Glutine']);

S.conNome = quiet(createEnv().seed(people(4), { FRONTEND_URL: FRONT, SHOW_RECIPIENT_NAME: 'TRUE' }));
toPhase2(S.conNome, ['Crostacei']);
S.conNome.part().rows().forEach((r) => S.conNome.part().set(r.ID + 1, 6, '')); // nessuna allergia segnalata

S.natale = quiet(createEnv().seed(people(4), { FRONTEND_URL: FRONT }));
toPhase2(S.natale, ['Nessuna']);
writeAll(S.natale, true);
S.natale.g.setConfig_('CURRENT_PHASE', 3);

S.countdown = quiet(createEnv().seed(people(3), { FRONTEND_URL: FRONT, DELIVERY_DATE: stamp(new Date(Date.now() + 120000)) }));
toPhase2(S.countdown, ['Nessuna']);
writeAll(S.countdown);

const BAD = JSON.stringify({ ok: false, error: 'Link non valido o scaduto.' });
function route(fn) {
  for (const env of Object.values(S)) {
    const out = fn(env);
    if (out !== BAD) return out;
  }
  return BAD;
}

/* ---------- finto Apps Script ---------- */
const results = new Map(); let seq = 0;
http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${API_PORT}`);
  const cors = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json; charset=utf-8' };
  if (req.method === 'GET' && url.pathname === '/exec') {
    const q = Object.fromEntries(url.searchParams);
    res.writeHead(200, cors); return res.end(route((env) => env.g.doGet({ parameter: q }).getContent()));
  }
  if (req.method === 'POST' && url.pathname === '/exec') {
    if (!/^text\/plain/.test(req.headers['content-type'] || '')) { res.writeHead(415); return res.end(); }
    let body = '';
    req.on('data', (c) => (body += c));
    return req.on('end', () => {
      const out = route((env) => env.g.doPost({ postData: { contents: body } }).getContent());
      const id = String(++seq); results.set(id, out);
      res.writeHead(302, { Location: `/echo?id=${id}`, 'Access-Control-Allow-Origin': '*' }); res.end();
    });
  }
  if (req.method === 'GET' && url.pathname === '/echo') {
    res.writeHead(200, cors); return res.end(results.get(url.searchParams.get('id')) || BAD);
  }
  res.writeHead(405); res.end(); // incluso OPTIONS: niente preflight, come Google
}).listen(API_PORT);

/* ---------- frontend statico ---------- */
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
function links() {
  const r = (env) => env.part().rows();
  const L = [
    ['Benvenuto → Allergie (prima visita, F)', 'allergie', r(S.fase1)[0].Token_Allergie],
    ['Allergie già inviate (M)', 'allergie', r(S.fase1)[1].Token_Allergie],
    ['Allergie, fase chiusa (sola lettura)', 'allergie', r(S.anonimo)[0].Token_Allergie],
    ['Ricetta, destinatario anonimo', 'ricetta', r(S.anonimo)[0].Token_Ricetta],
    ['Ricetta, con nome e senza allergie', 'ricetta', r(S.conNome)[0].Token_Ricetta],
    ['Ricetta, fase chiusa (sola lettura)', 'ricetta', r(S.natale)[1].Token_Ricetta],
    ['Regalo bloccato fino al 25/12 (countdown)', 'regalo', r(S.anonimo)[0].Token_Regalo],
    ['Regalo che si apre tra ~2 minuti', 'regalo', r(S.countdown)[0].Token_Regalo],
    ['Regalo aperto', 'regalo', r(S.natale).find((p) => p.ID !== r(S.natale)[0].Destinatario_ID).Token_Regalo],
    ['Regalo con ricetta mancante', 'regalo', r(S.natale).find((p) => p.ID === r(S.natale)[0].Destinatario_ID).Token_Regalo],
    ['Token errato', 'allergie', '00000000-0000-0000-0000-000000000000'],
  ];
  return L.map(([label, mode, token]) => ({ label, href: `/?mode=${mode}&token=${token}` })).concat([{ label: 'Link senza token', href: '/?mode=ricetta' }]);
}
http.createServer((req, res) => {
  const url = new URL(req.url, FRONT);
  if (url.pathname === '/config.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript' });
    return res.end(`window.API_URL = "${process.env.API_URL || `http://localhost:${API_PORT}/exec`}";`);
  }
  if (url.pathname === '/_links') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end('<!doctype html><meta charset="utf-8"><title>Link di prova</title><ul style="font:16px/2 sans-serif">' +
      links().map((l) => `<li><a href="${l.href}">${l.label}</a></li>`).join('') + '</ul>');
  }
  const file = path.join(ROOT, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
  if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); return res.end('404'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(FRONT_PORT, () => {
  console.log(`Frontend: ${FRONT}  ·  finto Apps Script: http://localhost:${API_PORT}/exec`);
  console.log(`Link di prova: ${FRONT}_links`);
  links().forEach((l) => console.log(' - ' + l.label + ': ' + FRONT.slice(0, -1) + l.href));
});
