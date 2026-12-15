/**
 * Secret Santa Ricette di Natale - Google Apps Script (container-bound allo Sheet)
 * Tab: Config (Chiave/Valore) e Partecipanti.
 */
var HEADERS = ['ID','Nome','Cognome','Email','Token_Allergie','Allergie','Allergie_Inviate',
  'Destinatario_ID','Token_Ricetta','Titolo_Ricetta','Ingredienti','Procedimento',
  'Messaggio_Auguri','Ricetta_Inviata','Token_Regalo','Regalo_Inviato','Sesso'];
var MAX_LEN = 5000;

/* ---------- Menu ---------- */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('🎄 Secret Santa')
    .addItem('0. Crea/Ripara fogli (setup)', 'setupSheet')
    .addSeparator()
    .addItem('1. Genera Token e Invia Email Allergie (Fase 1)', 'fase1')
    .addItem('2. Esegui Abbinamenti e Invia Email Ricette (Fase 2)', 'fase2')
    .addItem('3. Programma Trigger Invio Regali (Fase 3)', 'fase3')
    .addItem('Invia Regali Ora (Test / Invio Manuale)', 'inviaRegaliOra')
    .addItem('Invia Promemoria a chi non ha risposto', 'inviaPromemoria')
    .addSeparator()
    .addItem('Reset: azzera token, abbinamenti e ricette', 'resetTutto')
    .addToUi();
}

function setupSheet() {
  var ss = SpreadsheetApp.getActive();
  var cfg = ss.getSheetByName('Config') || ss.insertSheet('Config');
  if (cfg.getLastRow() === 0) {
    cfg.getRange(1, 1, 6, 2).setValues([
      ['Chiave', 'Valore'],
      ['FRONTEND_URL', 'https://USER.github.io/REPO/'],
      ['SENDER_NAME', 'Secret Santa Ricette'],
      ['SENDER_ALIAS', ''],
      ['DELIVERY_DATE', '2026-12-25 09:00'],
      ['CURRENT_PHASE', 0]
    ]);
    cfg.getRange('B5').setNumberFormat('@'); // mantiene la data come testo
    cfg.getRange('B5').setValue('2026-12-25 09:00');
    cfg.setColumnWidth(1, 200); cfg.setColumnWidth(2, 380);
  }
  var p = ss.getSheetByName('Partecipanti') || ss.insertSheet('Partecipanti');
  p.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
  p.setFrozenRows(1);
  SpreadsheetApp.getUi().alert('Fogli pronti. Compila Config e inserisci Nome, Cognome, Email (colonne B-D) e Sesso (colonna Q: M o F, facoltativo) dei partecipanti.');
}

/* ---------- Helpers ---------- */
function getConfig_() {
  var rows = SpreadsheetApp.getActive().getSheetByName('Config').getDataRange().getValues();
  var c = {};
  rows.forEach(function (r) { if (r[0]) c[String(r[0]).trim()] = r[1]; });
  c.CURRENT_PHASE = Number(c.CURRENT_PHASE) || 0;
  return c;
}
function setConfig_(key, value) {
  var sh = SpreadsheetApp.getActive().getSheetByName('Config');
  var rows = sh.getDataRange().getValues();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === key) { sh.getRange(i + 1, 2).setValue(value); return; }
  }
  sh.appendRow([key, value]);
}
function sheet_() { return SpreadsheetApp.getActive().getSheetByName('Partecipanti'); }
/** Legge tutti i partecipanti come oggetti con _row (indice riga 1-based). */
function readAll_() {
  var v = sheet_().getDataRange().getValues();
  var out = [];
  for (var i = 1; i < v.length; i++) {
    if (!v[i][3]) continue; // serve almeno l'email
    var o = { _row: i + 1 };
    HEADERS.forEach(function (h, j) { o[h] = v[i][j]; });
    o.Email = String(o.Email).trim();
    out.push(o);
  }
  return out;
}
function col_(h) { return HEADERS.indexOf(h) + 1; }
function writeFields_(row, obj) {
  var sh = sheet_();
  Object.keys(obj).forEach(function (k) { sh.getRange(row, col_(k)).setValue(obj[k]); });
}
function isTrue_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }
function esc_(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function link_(cfg, mode, token) {
  var u = String(cfg.FRONTEND_URL || '').trim();
  if (!u) throw new Error('FRONTEND_URL mancante in Config');
  return u + (u.indexOf('?') === -1 ? '?' : '&') + 'mode=' + mode + '&token=' + encodeURIComponent(token);
}
function parseDate_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return v;
  var m = String(v).trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (!m) throw new Error('DELIVERY_DATE non valida (usa AAAA-MM-GG HH:MM)');
  return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)); // fuso dello script
}
function sendMail_(cfg, to, subject, innerHtml) {
  var html = '<meta charset="utf-8">' +
    '<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;background:#FBF5E9;border:1px solid #E3D3AE;border-radius:12px;overflow:hidden">' +
    '<div style="background:#1F4D3A;color:#FBF5E9;padding:16px 24px;font-weight:bold">Secret Santa Ricette</div>' +
    '<div style="padding:24px;color:#2B1A17;line-height:1.5">' + innerHtml + '</div></div>';
  var opts = { name: cfg.SENDER_NAME || 'Secret Santa Ricette', htmlBody: html };
  if (cfg.SENDER_ALIAS) opts.from = cfg.SENDER_ALIAS;
  try { GmailApp.sendEmail(to, subject, 'Apri questa email in un client che supporta HTML.', opts); }
  catch (e) { // alias non valido: ripiego senza from
    delete opts.from; GmailApp.sendEmail(to, subject, 'Apri questa email in un client che supporta HTML.', opts);
  }
}
function btn_(url, label) {
  return '<p style="text-align:center;margin:28px 0"><a href="' + esc_(url) + '" style="background:#7A1F2B;color:#fff;text-decoration:none;padding:14px 28px;border-radius:10px;font-weight:bold;display:inline-block">' + esc_(label) + '</a></p>' +
    '<p style="font-size:12px;color:#6B5A52">Se il pulsante non funziona, copia questo link: ' + esc_(url) + '</p>';
}
function ui_() { return SpreadsheetApp.getUi(); }
/** Invia una email senza interrompere il ciclo: restituisce true se partita, altrimenti registra l'errore in fails. */
function trySend_(cfg, p, subject, html, fails) {
  try { sendMail_(cfg, p.Email, subject, html); return true; }
  catch (e) { fails.push(p.Nome + ' ' + p.Cognome + ' <' + p.Email + '>: ' + (e && e.message || e)); return false; }
}
function report_(msg, n, fails) {
  return msg + n + (fails.length ? '\n\nNon inviate (' + fails.length + '):\n' + fails.join('\n') : '');
}
function fmtDate_(d) { return Utilities.formatDate(d, Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm'); }
/** Numero di destinatari la cui ricetta non è ancora stata scritta. */
function ricetteMancanti_(list) {
  return list.filter(function (p) { return p.Destinatario_ID !== '' && p.Destinatario_ID != null && !isTrue_(p.Ricetta_Inviata); }).length;
}

/* ---------- Fase 1 ---------- */
function fase1() {
  var cfg = getConfig_(); var list = readAll_();
  if (!list.length) return ui_().alert('Nessun partecipante nel foglio.');
  var n = 0, fails = [];
  var maxId = list.reduce(function (m, p) { return Math.max(m, Number(p.ID) || 0); }, 0);
  list.forEach(function (p) {
    if (!p.ID) { p.ID = ++maxId; writeFields_(p._row, { ID: p.ID }); }
    if (p.Token_Allergie) return;
    p.Token_Allergie = Utilities.getUuid();
    // Il token si scrive solo se l'email parte: così un invio fallito viene ritentato al prossimo lancio.
    if (trySend_(cfg, p, 'Secret Santa: cosa non puoi o non vuoi mangiare', allergieMail_(cfg, p), fails)) {
      writeFields_(p._row, { Token_Allergie: p.Token_Allergie, Allergie_Inviate: false });
      n++;
    }
  });
  setConfig_('CURRENT_PHASE', 1);
  ui_().alert(report_('Fase 1 avviata. Email inviate: ', n, fails));
}
function allergieMail_(cfg, p) {
  return '<h2 style="color:#7A1F2B;margin-top:0">Ciao ' + esc_(p.Nome) + '!</h2>' +
    '<p>Parte il Secret Santa delle ricette del <b>VTO AntiTruffe di Roma e Milano</b>. Ognuno scriverà una ricetta per un altro collega e ci scambieremo le ricette <b>lunedì 21 dicembre</b>, durante il meeting di auguri.</p>' +
    '<p>Prima ci serve sapere quali sono i <b>cibi che non puoi o non vuoi mangiare</b>.</p>' +
    btn_(link_(cfg, 'allergie', p.Token_Allergie), 'Indica le mie allergie');
}

/* ---------- Fase 2 ---------- */
/** Derangement a ciclo unico: shuffle Fisher-Yates e lista[i] -> lista[(i+1)%n]. */
function derange_(ids) {
  var a = ids.slice();
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t;
  }
  var map = {};
  for (var k = 0; k < a.length; k++) map[a[k]] = a[(k + 1) % a.length];
  return map;
}
function fase2() {
  var cfg = getConfig_(); var list = readAll_();
  if (list.length < 2) return ui_().alert('Servono almeno 2 partecipanti.');
  if (list.some(function (p) { return !p.ID || !p.Token_Allergie; }))
    return ui_().alert('Esegui prima la Fase 1 per tutti i partecipanti.');
  var missing = list.filter(function (p) { return !isTrue_(p.Allergie_Inviate); });
  if (missing.length) {
    var r0 = ui_().alert('Mancano le allergie di ' + missing.length + ' persone. Proseguire comunque?', ui_().ButtonSet.YES_NO);
    if (r0 !== ui_().Button.YES) return;
  }
  if (list.some(function (p) { return p.Destinatario_ID !== '' && p.Destinatario_ID != null; })) {
    var r = ui_().alert('Gli abbinamenti esistono già. Sovrascriverli cancella anche le ricette scritte. Confermi?', ui_().ButtonSet.YES_NO);
    if (r !== ui_().Button.YES) return;
  }
  var map = derange_(list.map(function (p) { return p.ID; }));
  list.forEach(function (p) {
    writeFields_(p._row, {
      Destinatario_ID: map[p.ID], Token_Ricetta: Utilities.getUuid(), Token_Regalo: Utilities.getUuid(),
      Titolo_Ricetta: '', Ingredienti: '', Procedimento: '', Messaggio_Auguri: '',
      Ricetta_Inviata: false, Regalo_Inviato: false
    });
  });
  setConfig_('CURRENT_PHASE', 2);
  SpreadsheetApp.flush();
  var n = 0, fails = [];
  readAll_().forEach(function (p) {
    if (trySend_(cfg, p, 'Secret Santa: scrivi la tua ricetta', ricettaMail_(cfg, p), fails)) n++;
  });
  ui_().alert(report_('Fase 2 avviata. Email inviate: ', n, fails) +
    (fails.length ? '\n\nPer reinviarle usa "Invia Promemoria".' : ''));
}
function ricettaMail_(cfg, p) {
  return '<h2 style="color:#7A1F2B;margin-top:0">Ciao ' + esc_(p.Nome) + '!</h2>' +
    '<p>Sono stati fatti gli abbinamenti. Apri il link per scoprire i cibi che la persona che ti è capitata non può o non vuole mangiare e scrivere la tua <b>ricetta</b>.</p>' +
    btn_(link_(cfg, 'ricetta', p.Token_Ricetta), 'Scrivi la ricetta');
}

/* ---------- Fase 3 ---------- */
function fase3() {
  var cfg = getConfig_(); var d = parseDate_(cfg.DELIVERY_DATE);
  if (d.getTime() <= Date.now()) return ui_().alert('DELIVERY_DATE è nel passato. Usa "Invia Regali Ora".');
  var list = readAll_();
  if (!list.some(function (p) { return p.Token_Regalo; })) return ui_().alert('Esegui prima la Fase 2.');
  deleteGiftTriggers_();
  ScriptApp.newTrigger(GIFT_HANDLER).timeBased().at(d).create();
  var miss = ricetteMancanti_(list);
  ui_().alert('Invio programmato per il ' + fmtDate_(d) + ' (' + Session.getScriptTimeZone() + ').' +
    (miss ? '\n\nAttenzione: mancano ancora ' + miss + ' ricette. Chi non la riceve vedrà "non è ancora arrivata".' : ''));
}
/* Il gestore del trigger deve essere pubblico: Apps Script non esegue funzioni private (con "_" finale) dai trigger. */
var GIFT_HANDLER = 'inviaRegaliProgrammati';
function deleteGiftTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === GIFT_HANDLER) ScriptApp.deleteTrigger(t);
  });
}
/** Riporta il gioco alla Fase 0 mantenendo i partecipanti (Nome, Cognome, Email, Sesso). */
function resetTutto() {
  var sh = SpreadsheetApp.getActive().getSheetByName('Partecipanti');
  var last = sh ? sh.getLastRow() : 0;
  var r = ui_().alert('Reset completo: verranno cancellati token, allergie, abbinamenti, ricette e stato degli invii (colonne E-P di ' + Math.max(0, last - 1) + ' righe), ' +
    'il trigger dei regali e la fase tornerà a 0. Nome, Cognome, Email e Sesso restano.\n\n' +
    'I link già inviati smetteranno di funzionare e le email partite non si possono richiamare. Confermi?', ui_().ButtonSet.YES_NO);
  if (r !== ui_().Button.YES) return;
  if (last >= 2) sh.getRange(2, 5, last - 1, 12).clearContent(); // E..P
  deleteGiftTriggers_();
  setConfig_('CURRENT_PHASE', 0);
  ui_().alert('Reset fatto. Fase 0: puoi modificare i partecipanti e ripartire dalla Fase 1.');
}
function inviaRegaliOra() {
  var miss = ricetteMancanti_(readAll_());
  var r = ui_().alert('Inviare ora i regali a tutti? La fase passerà a 3 e le ricette non saranno più modificabili.' +
    (miss ? '\n\nAttenzione: mancano ancora ' + miss + ' ricette.' : ''), ui_().ButtonSet.YES_NO);
  if (r !== ui_().Button.YES) return;
  var res = inviaRegali_();
  ui_().alert(report_('Email inviate: ', res.n, res.fails));
}
function inviaRegaliProgrammati() {
  deleteGiftTriggers_();
  var res = inviaRegali_();
  if (res.fails.length) console.error(report_('Regali inviati: ', res.n, res.fails));
}
function inviaRegali_() {
  var cfg = getConfig_(); setConfig_('CURRENT_PHASE', 3); var n = 0, fails = [];
  readAll_().forEach(function (p) {
    if (isTrue_(p.Regalo_Inviato) || !p.Token_Regalo) return;
    var html = '<h2 style="color:#7A1F2B;margin-top:0">Buon Natale, ' + esc_(p.Nome) + '!</h2>' +
      '<p>Qualcuno ha scritto una ricetta solo per te. Vuoi scartarla?</p>' + btn_(link_(cfg, 'regalo', p.Token_Regalo), 'Scarta il regalo');
    if (trySend_(cfg, p, 'Hai un regalo di Natale!', html, fails)) { writeFields_(p._row, { Regalo_Inviato: true }); n++; }
  });
  return { n: n, fails: fails };
}

/* ---------- Promemoria ---------- */
function inviaPromemoria() {
  var cfg = getConfig_(); var ph = cfg.CURRENT_PHASE; var n = 0, fails = [];
  if (ph !== 1 && ph !== 2) return ui_().alert('I promemoria servono solo in Fase 1 o 2.');
  readAll_().forEach(function (p) {
    if (ph === 1 && !isTrue_(p.Allergie_Inviate) && p.Token_Allergie) {
      if (trySend_(cfg, p, 'Promemoria: cosa non puoi o non vuoi mangiare', allergieMail_(cfg, p), fails)) n++;
    } else if (ph === 2 && !isTrue_(p.Ricetta_Inviata) && p.Token_Ricetta) {
      if (trySend_(cfg, p, 'Promemoria: la tua ricetta', ricettaMail_(cfg, p), fails)) n++;
    }
  });
  ui_().alert(report_('Promemoria inviati: ', n, fails));
}

/* ---------- API ---------- */
function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
var BAD = { ok: false, error: 'Link non valido o scaduto.' };
function findBy_(field, token) {
  if (!token || typeof token !== 'string' || token.length < 10) return null;
  var l = readAll_();
  for (var i = 0; i < l.length; i++) if (l[i][field] === token) return l[i];
  return null;
}
function doGet(e) {
  try {
    var q = (e && e.parameter) || {}; var cfg = getConfig_();
    if (q.mode === 'allergie') {
      var p = findBy_('Token_Allergie', q.token); if (!p) return json_(BAD);
      return json_({ ok: true, nome: p.Nome, sesso: String(p.Sesso || '').trim().toUpperCase().charAt(0), allergie: p.Allergie, giaInviato: isTrue_(p.Allergie_Inviate), faseAttiva: cfg.CURRENT_PHASE === 1 });
    }
    if (q.mode === 'ricetta') {
      var me = findBy_('Token_Ricetta', q.token); if (!me) return json_(BAD);
      var dest = readAll_().filter(function (x) { return String(x.ID) === String(me.Destinatario_ID); })[0];
      if (!dest) return json_(BAD);
      var out = { ok: true, destinatarioAllergie: String(dest.Allergie || '').trim() || 'Nessun cibo da evitare segnalato',
        ricetta: { titolo: me.Titolo_Ricetta, ingredienti: me.Ingredienti, procedimento: me.Procedimento, auguri: me.Messaggio_Auguri },
        giaInviato: isTrue_(me.Ricetta_Inviata), faseAttiva: cfg.CURRENT_PHASE === 2 };
      // Anonimato: mai nome/cognome del destinatario a chi scrive, né dell'autore a chi riceve.
      return json_(out);
    }
    if (q.mode === 'regalo') {
      var m = findBy_('Token_Regalo', q.token); if (!m) return json_(BAD);
      var due = parseDate_(cfg.DELIVERY_DATE);
      if (cfg.CURRENT_PHASE !== 3 && Date.now() < due.getTime())
        return json_({ ok: false, locked: true, deliveryDate: due.toISOString() });
      var autore = readAll_().filter(function (x) { return String(x.Destinatario_ID) === String(m.ID); })[0];
      if (!autore || !isTrue_(autore.Ricetta_Inviata))
        return json_({ ok: false, error: 'La tua ricetta non è ancora arrivata. Riprova più tardi.' });
      return json_({ ok: true, nomeDestinatario: m.Nome,
        ricetta: { titolo: autore.Titolo_Ricetta, ingredienti: autore.Ingredienti, procedimento: autore.Procedimento, auguri: autore.Messaggio_Auguri } });
    }
    return json_({ ok: false, error: 'Richiesta non valida.' });
  } catch (err) { return json_({ ok: false, error: 'Errore del server.' }); }
}
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var b = JSON.parse(e.postData.contents); var cfg = getConfig_();
    var clean = function (s, req) {
      s = String(s == null ? '' : s).trim();
      if (req && !s) throw new Error('Compila tutti i campi obbligatori.');
      if (s.length > MAX_LEN) throw new Error('Testo troppo lungo (max ' + MAX_LEN + ' caratteri).');
      return s;
    };
    if (b.action === 'saveAllergie') {
      var p = findBy_('Token_Allergie', b.token); if (!p) return json_(BAD);
      if (cfg.CURRENT_PHASE !== 1) return json_({ ok: false, error: 'La raccolta delle allergie è chiusa.' });
      writeFields_(p._row, { Allergie: clean(b.allergie, true), Allergie_Inviate: true });
      return json_({ ok: true, message: 'Salvato con successo!' });
    }
    if (b.action === 'saveRicetta') {
      var m = findBy_('Token_Ricetta', b.token); if (!m) return json_(BAD);
      if (cfg.CURRENT_PHASE !== 2) return json_({ ok: false, error: 'La scrittura delle ricette è chiusa.' });
      writeFields_(m._row, { Titolo_Ricetta: clean(b.titolo, true), Ingredienti: clean(b.ingredienti, true),
        Procedimento: clean(b.procedimento, true), Messaggio_Auguri: clean(b.auguri, false), Ricetta_Inviata: true });
      return json_({ ok: true, message: 'Salvato con successo!' });
    }
    return json_({ ok: false, error: 'Azione non valida.' });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || 'Errore del server.') });
  } finally { try { lock.releaseLock(); } catch (x) {} }
}
