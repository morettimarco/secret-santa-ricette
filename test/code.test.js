'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEnv, people } = require('./gas-mock');

const FRONT = 'https://example.github.io/secret-santa/';
function fresh(n = 5, config = {}, opts) {
  return createEnv(opts).seed(people(n), Object.assign({ FRONTEND_URL: FRONT }, config));
}
function tokens(env, col) { return env.part().rows().map((r) => r[col]); }
function runToPhase2(env) {
  env.g.fase1();
  env.part().rows().forEach((r) => env.post({ action: 'saveAllergie', token: r.Token_Allergie, allergie: 'Allergie di ' + r.Nome }));
  env.outbox.length = 0;
  env.g.fase2();
}
function writeAll(env, skip = []) {
  env.part().rows().forEach((r) => {
    if (skip.includes(r.ID)) return;
    const res = env.post({ action: 'saveRicetta', token: r.Token_Ricetta, titolo: 'Ricetta di ' + r.Nome, ingredienti: 'farina\nuova', procedimento: 'mescola', auguri: 'Auguri!' });
    assert.equal(res.ok, true);
  });
}

test('setupSheet crea Config e intestazioni', () => {
  const env = createEnv(); env.g.setupSheet();
  const cfg = env.g.getConfig_();
  assert.equal(cfg.CURRENT_PHASE, 0);
  assert.equal(cfg.DELIVERY_DATE, '2026-12-25 09:00');
  assert.equal(env.part().getRange(1, 17).getValue(), 'Sesso');
});

test('fase 1: ID, token ed email con link corretto', () => {
  const env = fresh(4);
  env.g.fase1();
  const rows = env.part().rows();
  assert.deepEqual(rows.map((r) => r.ID), [1, 2, 3, 4]);
  assert.equal(new Set(rows.map((r) => r.Token_Allergie)).size, 4);
  assert.equal(env.outbox.length, 4);
  const mail = env.outbox[0];
  assert.equal(mail.to, 'user1@example.com');
  assert.equal(env.tokenFromLink(mail.html, 'allergie'), rows[0].Token_Allergie);
  assert.ok(mail.html.includes(FRONT + '?mode=allergie&amp;token='));
  assert.equal(env.g.getConfig_().CURRENT_PHASE, 1);
});

test('fase 1 rilanciata: scrive solo ai nuovi e non duplica gli ID', () => {
  const env = fresh(3);
  env.g.fase1();
  // l'organizzatore cancella la riga 2 (ID 2) e ne aggiunge due nuove
  const p = env.part();
  p.set(3, 4, ''); p.set(3, 1, ''); p.set(3, 5, '');
  p.set(5, 2, 'Nuovo'); p.set(5, 3, 'X'); p.set(5, 4, 'new@example.com');
  env.outbox.length = 0;
  env.g.fase1();
  const ids = env.g.readAll_().map((r) => r.ID);
  assert.equal(new Set(ids).size, ids.length, 'ID duplicati: ' + ids);
  assert.deepEqual(env.outbox.map((m) => m.to), ['new@example.com']);
});

test('fase 1: email fallita non consuma il token e viene ritentata', () => {
  const env = fresh(3, {}, { failFor: ['user2@example.com'] });
  env.g.fase1();
  assert.equal(env.outbox.length, 2);
  assert.equal(env.part().rows()[1].Token_Allergie, '');
  assert.match(env.alerts.at(-1), /Non inviate \(1\)[\s\S]*user2@example.com/);
  env.state.failFor.clear(); env.outbox.length = 0;
  env.g.fase1();
  assert.deepEqual(env.outbox.map((m) => m.to), ['user2@example.com']);
});

test('email: testo escapato e alias con ripiego', () => {
  const env = createEnv().seed([{ nome: '<b>Eva</b>', email: 'a@example.com' }, { nome: 'B', email: 'b@example.com' }], { FRONTEND_URL: FRONT, SENDER_ALIAS: 'alias@example.com' });
  env.state.badAlias = true;
  env.g.fase1();
  assert.ok(env.outbox[0].html.includes('&lt;b&gt;Eva&lt;/b&gt;'));
  assert.ok(!env.outbox[0].html.includes('<b>Eva</b>'));
  assert.equal(env.outbox[0].from, undefined, 'ripiego senza from');
  assert.equal(env.outbox[0].name, 'Secret Santa Ricette');
});

test('derangement: nessun punto fisso, biiezione, ciclo unico (n=2..15, 500 prove)', () => {
  const env = createEnv();
  for (let n = 2; n <= 15; n++) {
    const ids = Array.from({ length: n }, (_, i) => i + 1);
    for (let k = 0; k < 500; k++) {
      const map = env.g.derange_(ids);
      const vals = ids.map((i) => map[i]);
      ids.forEach((i) => assert.notEqual(map[i], i));
      assert.equal(new Set(vals).size, n);
      let cur = 1, steps = 0;
      do { cur = map[cur]; steps++; } while (cur !== 1 && steps <= n);
      assert.equal(steps, n, 'non è un ciclo unico');
    }
  }
});

test('fase 2: abbinamenti validi, token distinti, email ricetta', () => {
  const env = fresh(6);
  runToPhase2(env);
  const rows = env.part().rows();
  rows.forEach((r) => assert.notEqual(r.Destinatario_ID, r.ID));
  assert.equal(new Set(rows.map((r) => r.Destinatario_ID)).size, 6);
  const all = rows.flatMap((r) => [r.Token_Allergie, r.Token_Ricetta, r.Token_Regalo]);
  assert.equal(new Set(all).size, 18);
  assert.equal(env.outbox.length, 6);
  assert.equal(env.tokenFromLink(env.outbox[0].html, 'ricetta'), rows[0].Token_Ricetta);
  assert.equal(env.g.getConfig_().CURRENT_PHASE, 2);
});

test('fase 2: senza fase 1 si blocca; con allergie mancanti chiede conferma', () => {
  const env = fresh(3);
  env.g.fase2();
  assert.match(env.alerts.at(-1), /Fase 1/);
  env.g.fase1();
  env.state.uiAnswer = 'NO';
  env.g.fase2();
  assert.match(env.alerts.at(-1), /Mancano le allergie di 3/);
  assert.equal(env.part().rows()[0].Destinatario_ID, '');
});

test('fase 2 rilanciata: chiede conferma e azzera le ricette', () => {
  const env = fresh(4);
  runToPhase2(env);
  writeAll(env);
  env.state.uiAnswer = 'NO';
  env.g.fase2();
  assert.equal(env.part().rows()[0].Ricetta_Inviata, true, 'con NO non cambia nulla');
  env.state.uiAnswer = 'YES';
  env.g.fase2();
  const r = env.part().rows()[0];
  assert.equal(r.Ricetta_Inviata, false);
  assert.equal(r.Titolo_Ricetta, '');
});

test('API allergie: GET, POST, fase chiusa, token errato, limite', () => {
  const env = fresh(2);
  env.g.fase1();
  const t = env.part().rows()[0].Token_Allergie;
  let d = env.get({ mode: 'allergie', token: t });
  assert.deepEqual(d, { ok: true, nome: 'Giulia', sesso: 'F', allergie: '', giaInviato: false, faseAttiva: true });
  assert.equal(env.post({ action: 'saveAllergie', token: t, allergie: '  Lattosio ' }).ok, true);
  d = env.get({ mode: 'allergie', token: t });
  assert.equal(d.allergie, 'Lattosio'); assert.equal(d.giaInviato, true);
  assert.equal(env.post({ action: 'saveAllergie', token: t, allergie: '' }).ok, false);
  assert.match(env.post({ action: 'saveAllergie', token: t, allergie: 'x'.repeat(5001) }).error, /troppo lungo/);
  assert.deepEqual(env.get({ mode: 'allergie', token: 'sbagliato-123' }), { ok: false, error: 'Link non valido o scaduto.' });
  assert.equal(env.get({ mode: 'allergie' }).ok, false);
  assert.equal(env.get({ mode: 'altro', token: t }).ok, false);
  assert.equal(env.post({ action: 'boh', token: t }).ok, false);
  // il token ricetta non vale come token allergie
  env.g.setConfig_('CURRENT_PHASE', 2);
  assert.equal(env.get({ mode: 'allergie', token: t }).faseAttiva, false);
  assert.match(env.post({ action: 'saveAllergie', token: t, allergie: 'X' }).error, /chiusa/);
});

test('API ricetta: allergie del destinatario, nome solo se configurato', () => {
  const env = fresh(3);
  runToPhase2(env);
  const rows = env.part().rows();
  const me = rows[0]; const dest = rows.find((r) => r.ID === me.Destinatario_ID);
  let d = env.get({ mode: 'ricetta', token: me.Token_Ricetta });
  assert.equal(d.ok, true);
  assert.equal(d.destinatarioAllergie, 'Allergie di ' + dest.Nome);
  assert.equal('destinatarioNome' in d, false);
  assert.equal(d.faseAttiva, true);
  // anonimato: nessun nome/cognome del destinatario in tutta la risposta
  assert.equal(JSON.stringify(d).includes(dest.Cognome), false);
  assert.equal(JSON.stringify(d).includes(dest.Nome + ' '), false);
  // allergie vuote
  env.part().set(dest.ID + 1, 6, '');
  assert.equal(env.get({ mode: 'ricetta', token: me.Token_Ricetta }).destinatarioAllergie, 'Nessun cibo da evitare segnalato');
  // il token allergie non apre la ricetta
  assert.equal(env.get({ mode: 'ricetta', token: me.Token_Allergie }).ok, false);
  // salvataggio
  assert.match(env.post({ action: 'saveRicetta', token: me.Token_Ricetta, titolo: 'T', ingredienti: '', procedimento: 'P' }).error, /obbligatori/);
  assert.equal(env.post({ action: 'saveRicetta', token: me.Token_Ricetta, titolo: 'T', ingredienti: 'I', procedimento: 'P' }).ok, true);
  d = env.get({ mode: 'ricetta', token: me.Token_Ricetta });
  assert.deepEqual(d.ricetta, { titolo: 'T', ingredienti: 'I', procedimento: 'P', auguri: '' });
  assert.equal(d.giaInviato, true);
  env.g.setConfig_('CURRENT_PHASE', 3);
  assert.match(env.post({ action: 'saveRicetta', token: me.Token_Ricetta, titolo: 'T', ingredienti: 'I', procedimento: 'P' }).error, /chiusa/);
});

test('API regalo: bloccato prima della data, aperto dopo, ricetta mancante', () => {
  const env = fresh(3, { DELIVERY_DATE: '2099-12-25 09:00' });
  runToPhase2(env);
  const rows = env.part().rows();
  writeAll(env, [rows[0].ID]); // il primo non scrive
  const victim = rows.find((r) => r.ID === rows[0].Destinatario_ID);
  const lucky = rows.find((r) => r.ID !== victim.ID);
  let d = env.get({ mode: 'regalo', token: lucky.Token_Regalo });
  assert.equal(d.locked, true);
  assert.equal(new Date(d.deliveryDate).toISOString(), '2099-12-25T08:00:00.000Z', 'ora italiana');
  env.g.setConfig_('CURRENT_PHASE', 3);
  d = env.get({ mode: 'regalo', token: lucky.Token_Regalo });
  assert.equal(d.ok, true);
  assert.equal(d.nomeDestinatario, lucky.Nome);
  const author = rows.find((r) => r.Destinatario_ID === lucky.ID);
  assert.equal(d.ricetta.titolo, 'Ricetta di ' + author.Nome);
  // anonimato: la risposta non contiene dati dell'autore (solo il titolo ne cita il nome nei dati di test)
  assert.deepEqual(Object.keys(d.ricetta).sort(), ['auguri', 'ingredienti', 'procedimento', 'titolo']);
  assert.equal(JSON.stringify(d).includes(author.Cognome), false);
  assert.equal(JSON.stringify(d).includes(author.Email), false);
  assert.match(env.get({ mode: 'regalo', token: victim.Token_Regalo }).error, /non è ancora arrivata/);
  // data passata senza fase 3: si apre comunque
  env.g.setConfig_('CURRENT_PHASE', 2); env.g.setConfig_('DELIVERY_DATE', '2020-01-01 00:00');
  assert.equal(env.get({ mode: 'regalo', token: lucky.Token_Regalo }).ok, true);
  assert.equal(env.get({ mode: 'regalo', token: lucky.Token_Ricetta }).ok, false);
});

test('fase 3: trigger pubblico, sostituisce il precedente, invio e pulizia', () => {
  const env = fresh(3, { DELIVERY_DATE: '2099-12-25 09:00' });
  runToPhase2(env);
  writeAll(env);
  env.g.fase3(); env.g.fase3();
  assert.equal(env.triggers.length, 1);
  const t = env.triggers[0];
  assert.equal(t.fn, 'inviaRegaliProgrammati');
  assert.equal(typeof env.g[t.fn], 'function');
  assert.ok(!t.fn.endsWith('_'), 'i trigger non possono chiamare funzioni private');
  assert.equal(t.at.toISOString(), '2099-12-25T08:00:00.000Z');
  env.outbox.length = 0;
  env.g[t.fn]();
  assert.equal(env.triggers.length, 0);
  assert.equal(env.outbox.length, 3);
  assert.equal(env.g.getConfig_().CURRENT_PHASE, 3);
  assert.ok(env.part().rows().every((r) => r.Regalo_Inviato === true));
  assert.equal(env.tokenFromLink(env.outbox[0].html, 'regalo'), env.part().rows()[0].Token_Regalo);
  // rilancio: nessun doppio invio
  env.outbox.length = 0; env.g.inviaRegaliOra();
  assert.equal(env.outbox.length, 0);
});

test('fase 3: data nel passato o fase 2 mancante', () => {
  const env = fresh(2, { DELIVERY_DATE: '2020-01-01 09:00' });
  runToPhase2(env);
  env.g.fase3();
  assert.match(env.alerts.at(-1), /passato/);
  assert.equal(env.triggers.length, 0);
  const env2 = fresh(2, { DELIVERY_DATE: '2099-01-01 09:00' });
  env2.g.fase3();
  assert.match(env2.alerts.at(-1), /Fase 2/);
});

test('fase 3: avvisa se mancano ricette; invio fallito ritentabile', () => {
  const env = fresh(3, { DELIVERY_DATE: '2099-12-25 09:00' }, { failFor: [] });
  runToPhase2(env);
  writeAll(env, [1]);
  env.g.fase3();
  assert.match(env.alerts.at(-1), /mancano ancora 1 ricette/);
  env.state.failFor.add('user3@example.com');
  env.outbox.length = 0; env.g.inviaRegaliOra();
  assert.equal(env.outbox.length, 2);
  assert.equal(env.part().rows()[2].Regalo_Inviato, false);
  env.state.failFor.clear(); env.outbox.length = 0; env.g.inviaRegaliOra();
  assert.deepEqual(env.outbox.map((m) => m.to), ['user3@example.com']);
});

test('promemoria: solo a chi non ha risposto, nella fase corrente', () => {
  const env = fresh(4);
  env.g.inviaPromemoria();
  assert.match(env.alerts.at(-1), /solo in Fase 1 o 2/);
  env.g.fase1();
  const rows = env.part().rows();
  env.post({ action: 'saveAllergie', token: rows[0].Token_Allergie, allergie: 'Nessuna' });
  env.outbox.length = 0; env.g.inviaPromemoria();
  assert.deepEqual(env.outbox.map((m) => m.to).sort(), ['user2@example.com', 'user3@example.com', 'user4@example.com']);
  assert.ok(env.outbox.every((m) => m.subject.includes('mangiare')));
  env.state.uiAnswer = 'YES'; env.g.fase2();
  env.post({ action: 'saveRicetta', token: env.part().rows()[1].Token_Ricetta, titolo: 'T', ingredienti: 'I', procedimento: 'P' });
  env.outbox.length = 0; env.g.inviaPromemoria();
  assert.equal(env.outbox.length, 3);
  assert.ok(!env.outbox.some((m) => m.to === 'user2@example.com'));
  assert.ok(env.outbox.every((m) => m.subject.includes('ricetta')));
});

test('Config: booleani e fase letti come stringa o tipo nativo', () => {
  const env = fresh(2);
  env.g.setConfig_('CURRENT_PHASE', '2');
  const c = env.g.getConfig_();
  assert.equal(c.CURRENT_PHASE, 2);
  assert.equal(env.g.isTrue_('TRUE'), true); assert.equal(env.g.isTrue_(true), true); assert.equal(env.g.isTrue_('FALSE'), false);
  // DELIVERY_DATE come Date (cella formattata come data)
  const d = new Date(2026, 11, 25, 9, 0);
  assert.equal(env.g.parseDate_(d), d);
  assert.throws(() => env.g.parseDate_('25/12/2026'));
});

test('reset: azzera E-P, trigger e fase; mantiene partecipanti e chiede conferma', () => {
  const env = fresh(3, { DELIVERY_DATE: '2099-12-25 09:00' });
  runToPhase2(env); writeAll(env);
  env.g.fase3();
  assert.equal(env.triggers.length, 1);
  const before = env.part().rows();
  const oldToken = before[0].Token_Ricetta;
  // risposta NO: non cambia nulla
  env.state.uiAnswer = 'NO'; env.g.resetTutto();
  assert.equal(env.part().rows()[0].Token_Ricetta, oldToken);
  assert.equal(env.triggers.length, 1);
  // risposta SI
  env.state.uiAnswer = 'YES'; env.g.resetTutto();
  const after = env.part().rows();
  after.forEach((r, i) => {
    assert.equal(r.Nome, before[i].Nome); assert.equal(r.Email, before[i].Email); assert.equal(r.ID, before[i].ID);
    ['Token_Allergie','Allergie','Allergie_Inviate','Destinatario_ID','Token_Ricetta','Titolo_Ricetta','Ingredienti',
     'Procedimento','Messaggio_Auguri','Ricetta_Inviata','Token_Regalo','Regalo_Inviato'].forEach((k) => assert.equal(r[k], '', k));
  });
  assert.equal(env.triggers.length, 0);
  assert.equal(env.g.getConfig_().CURRENT_PHASE, 0);
  assert.equal(env.get({ mode: 'ricetta', token: oldToken }).ok, false);
  // si può ripartire
  env.outbox.length = 0; env.g.fase1();
  assert.equal(env.outbox.length, 3);
});
