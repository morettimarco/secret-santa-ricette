'use strict';
/**
 * Mock in memoria dei servizi Google Apps Script usati da backend/Code.gs.
 * Carica Code.gs in un contesto vm e restituisce { g (globali dello script), sheets, outbox, triggers, ui, ... }.
 */
process.env.TZ = 'Europe/Rome';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const CODE = fs.readFileSync(path.join(__dirname, '..', 'backend', 'Code.gs'), 'utf8');

function a1(ref) {
  const m = ref.match(/^([A-Z]+)(\d+)$/);
  let col = 0;
  for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
  return [Number(m[2]), col];
}

class Sheet {
  constructor(name) { this.name = name; this.data = []; }
  getLastRow() {
    for (let r = this.data.length; r > 0; r--) if ((this.data[r - 1] || []).some((v) => v !== '' && v != null)) return r;
    return 0;
  }
  getLastColumn() { return this.data.reduce((m, r) => Math.max(m, (r || []).length), 0); }
  get(r, c) { const row = this.data[r - 1]; const v = row ? row[c - 1] : undefined; return v === undefined || v === null ? '' : v; }
  set(r, c, v) { while (this.data.length < r) this.data.push([]); const row = this.data[r - 1]; while (row.length < c) row.push(''); row[c - 1] = v; }
  getRange(r, c, nr, nc) {
    if (typeof r === 'string') { [r, c] = a1(r); }
    return new Range(this, r, c, nr || 1, nc || 1);
  }
  getDataRange() { return new Range(this, 1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
  appendRow(vals) { const r = this.getLastRow() + 1; vals.forEach((v, i) => this.set(r, i + 1, v)); }
  setFrozenRows() {} setColumnWidth() {}
  /** Helper per i test: righe come oggetti indicizzati per intestazione. */
  rows() {
    const v = this.getDataRange().getValues(); const h = v[0];
    return v.slice(1).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]])));
  }
}
class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  getValues() {
    const out = [];
    for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(this.sh.get(this.r + i, this.c + j)); out.push(row); }
    return out;
  }
  clearContent() { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sh.set(this.r + i, this.c + j, ''); return this; }
  getValue() { return this.sh.get(this.r, this.c); }
  setValues(vals) {
    // come Apps Script: le dimensioni dei dati devono coincidere con il range
    if (vals.length !== this.nr) throw new Error('Exception: The number of rows in the data does not match the number of rows in the range. The data has ' + vals.length + ' but the range has ' + this.nr + '.');
    if (vals.some((row) => row.length !== this.nc)) throw new Error('Exception: The number of columns in the data does not match the number of columns in the range.');
    vals.forEach((row, i) => row.forEach((v, j) => this.sh.set(this.r + i, this.c + j, v))); return this; }
  setValue(v) { this.sh.set(this.r, this.c, v); return this; }
  setNumberFormat() { return this; } setFontWeight() { return this; }
}

function createEnv(opts = {}) {
  const sheets = {};
  const outbox = [];
  const alerts = [];
  const triggers = [];
  const state = { failFor: new Set(opts.failFor || []), uiAnswer: 'YES', badAlias: false };

  const ss = {
    getSheetByName: (n) => sheets[n] || null,
    insertSheet: (n) => (sheets[n] = new Sheet(n)),
  };
  const Button = { YES: 'YES', NO: 'NO', OK: 'OK' };
  const ui = {
    ButtonSet: { YES_NO: 'YES_NO', OK: 'OK' }, Button,
    alert(msg, buttons) { alerts.push(msg); return buttons ? state.uiAnswer : Button.OK; },
    createMenu() { const m = { addItem: () => m, addSeparator: () => m, addToUi: () => m }; return m; },
  };
  const ctx = {
    console,
    SpreadsheetApp: { getActive: () => ss, getUi: () => ui, flush() {} },
    GmailApp: {
      sendEmail(to, subject, body, o) {
        if (state.failFor.has(to)) throw new Error('Invio fallito (simulato)');
        if (o && o.from && state.badAlias) throw new Error('Invalid argument: from');
        outbox.push({ to, subject, body, html: o && o.htmlBody, name: o && o.name, from: o && o.from });
      },
    },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: (d, tz, fmt) => d.toLocaleString('it-IT', { timeZone: tz }) + ' [' + fmt + ']',
    },
    Session: { getScriptTimeZone: () => 'Europe/Rome' },
    ScriptApp: {
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger: (t) => { const i = triggers.indexOf(t); if (i >= 0) triggers.splice(i, 1); },
      newTrigger: (fn) => ({ timeBased: () => ({ at: (d) => ({ create: () => { const t = { fn, at: d, getHandlerFunction: () => fn }; triggers.push(t); return t; } }) }) }),
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (s) => ({ content: s, mime: null, setMimeType(m) { this.mime = m; return this; }, getContent() { return this.content; } }),
    },
  };
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx, { filename: 'Code.gs' });

  const env = {
    g: ctx, sheets, outbox, alerts, triggers, state,
    cfg: () => sheets.Config,
    part: () => sheets.Partecipanti,
    /** Esegue setupSheet e aggiunge i partecipanti [{nome, cognome, email, sesso}]. */
    seed(list, config = {}) {
      ctx.setupSheet();
      const p = sheets.Partecipanti;
      list.forEach((x, i) => {
        p.set(i + 2, 2, x.nome); p.set(i + 2, 3, x.cognome || 'Test'); p.set(i + 2, 4, x.email);
        if (x.sesso) p.set(i + 2, 17, x.sesso);
      });
      Object.entries(config).forEach(([k, v]) => ctx.setConfig_(k, v));
      return env;
    },
    get(query) { return JSON.parse(ctx.doGet({ parameter: query }).getContent()); },
    post(body) { return JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).getContent()); },
    tokenFromLink(html, mode) { const m = String(html).match(new RegExp('mode=' + mode + '&amp;token=([0-9a-f-]+)')); return m && m[1]; },
  };
  return env;
}

function people(n) {
  const names = ['Giulia', 'Marco', 'Sara', 'Luca', 'Anna', 'Paolo', 'Elena', 'Davide', 'Chiara', 'Matteo', 'Laura', 'Andrea', 'Marta', 'Simone', 'Irene'];
  return Array.from({ length: n }, (_, i) => ({ nome: names[i % names.length], email: `user${i + 1}@example.com`, sesso: i % 2 ? 'M' : 'F' }));
}

module.exports = { createEnv, people };
