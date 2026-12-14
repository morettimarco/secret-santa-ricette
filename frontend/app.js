(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var mode = params.get('mode'), token = params.get('token');

  function show(id) {
    ['loading', 'benvenuto', 'error', 'countdown', 'allergie', 'ricetta', 'regalo'].forEach(function (v) { $('v-' + v).hidden = v !== id; });
  }
  function showError(msg, title) {
    if (title) $('err-title').textContent = title;
    $('err-msg').textContent = msg || ''; $('err-msg').hidden = !msg;
    show('error');
  }
  function api(query, body) {
    var opts = { redirect: 'follow' };
    var url = window.API_URL;
    if (body) { opts.method = 'POST'; opts.headers = { 'Content-Type': 'text/plain;charset=utf-8' }; opts.body = JSON.stringify(body); }
    else url += '?' + new URLSearchParams(query).toString();
    return fetch(url, opts).then(function (r) {
      return r.text().then(function (t) {
        try { return JSON.parse(t); } catch (e) { throw new Error('BAD_RESPONSE'); }
      });
    });
  }
  var NET = 'Impossibile contattare il server. Controlla la connessione e riprova.';
  var BADRESP = 'Il server ha risposto in modo inatteso. Avvisa chi organizza: la Web App potrebbe non essere pubblica.';
  function errMsg(e) { return e && e.message === 'BAD_RESPONSE' ? BADRESP : NET; }

  function setBusy(btn, busy, label) { btn.disabled = busy; btn.textContent = busy ? 'Salvataggio…' : label; }
  function lockForm(form, closed) {
    Array.prototype.forEach.call(form.elements, function (el) { el.disabled = closed; });
  }

  /* --- Allergie --- */
  function initAllergie(d) {
    $('al-nome').textContent = d.nome;
    var txt = $('al-text'), none = $('al-none');
    if (d.allergie && String(d.allergie).toLowerCase() === 'nessuna') none.checked = true;
    else txt.value = d.allergie || '';
    function sync() { txt.disabled = none.checked || !d.faseAttiva; if (none.checked) txt.value = ''; }
    none.addEventListener('change', sync); sync();
    if (!d.faseAttiva) { $('al-closed').hidden = false; lockForm($('f-allergie'), true); }
    $('f-allergie').addEventListener('submit', function (e) {
      e.preventDefault();
      var val = none.checked ? 'Nessuna' : txt.value.trim();
      $('al-ok').hidden = true;
      if (!val) { $('al-err').textContent = 'Scrivi le tue allergie oppure spunta "Nessuna".'; $('al-err').hidden = false; return; }
      $('al-err').hidden = true;
      setBusy($('al-btn'), true);
      api(null, { action: 'saveAllergie', token: token, allergie: val }).then(function (r) {
        if (r.ok) { $('al-ok').textContent = r.message + ' Puoi riaprire il link e modificare finché la fase è aperta.'; $('al-ok').hidden = false; }
        else { $('al-err').textContent = r.error; $('al-err').hidden = false; }
      }).catch(function (e) { $('al-err').textContent = errMsg(e); $('al-err').hidden = false; })
        .then(function () { setBusy($('al-btn'), false, 'Salva'); sync(); });
    });
  }

  /* --- Ricetta --- */
  function initRicetta(d) {
    $('ri-all').textContent = d.destinatarioAllergie;
    if (d.destinatarioNome) { $('ri-name').textContent = 'La tua ricetta è per: ' + d.destinatarioNome; $('ri-name').hidden = false; }
    var r = d.ricetta || {};
    $('ri-titolo').value = r.titolo || ''; $('ri-ingr').value = r.ingredienti || '';
    $('ri-proc').value = r.procedimento || ''; $('ri-auguri').value = r.auguri || '';
    if (!d.faseAttiva) { $('ri-closed').hidden = false; lockForm($('f-ricetta'), true); }
    $('f-ricetta').addEventListener('submit', function (e) {
      e.preventDefault();
      var b = { action: 'saveRicetta', token: token, titolo: $('ri-titolo').value.trim(), ingredienti: $('ri-ingr').value.trim(),
        procedimento: $('ri-proc').value.trim(), auguri: $('ri-auguri').value.trim() };
      $('ri-ok').hidden = true;
      if (!b.titolo || !b.ingredienti || !b.procedimento) { $('ri-err').textContent = 'Titolo, ingredienti e procedimento sono obbligatori.'; $('ri-err').hidden = false; return; }
      $('ri-err').hidden = true;
      setBusy($('ri-btn'), true);
      api(null, b).then(function (res) {
        if (res.ok) { $('ri-ok').textContent = res.message + ' Puoi modificarla finché la fase è aperta.'; $('ri-ok').hidden = false; }
        else { $('ri-err').textContent = res.error; $('ri-err').hidden = false; }
      }).catch(function (e) { $('ri-err').textContent = errMsg(e); $('ri-err').hidden = false; })
        .then(function () { setBusy($('ri-btn'), false, 'Salva la ricetta'); });
    });
  }

  /* --- Regalo --- */
  function initRegalo(d) {
    if (d.nomeDestinatario) $('rg-nome').textContent = ', ' + d.nomeDestinatario;
    var r = d.ricetta;
    $('rg-titolo').textContent = r.titolo; $('rg-ingr').textContent = r.ingredienti; $('rg-proc').textContent = r.procedimento;
    if (r.auguri) { $('rg-auguri').textContent = r.auguri; $('rg-auguri').hidden = false; }
    var opened = false;
    function open() {
      if (opened) return; opened = true;
      var g = $('gift-btn'); g.classList.add('open'); g.style.animation = 'none'; $('gift-btn2').disabled = true;
      setTimeout(function () {
        $('gift-closed').hidden = true; $('gift-open').hidden = false; window.scrollTo(0, 0);
        $('rg-titolo').setAttribute('tabindex', '-1'); $('rg-titolo').focus();
      }, 750);
    }
    $('gift-btn').addEventListener('click', open); $('gift-btn2').addEventListener('click', open);
    $('rg-print').addEventListener('click', function () { window.print(); });
  }
  function initCountdown(iso) {
    var target = new Date(iso).getTime();
    $('cd-date').textContent = new Date(iso).toLocaleString('it-IT', { dateStyle: 'long', timeStyle: 'short' });
    (function tick() {
      var s = Math.max(0, Math.ceil((target + 1000 - Date.now()) / 1000));
      if (s === 0) {
        // Ricarica una sola volta: se l'orologio del server è indietro, riprova ogni 30 s invece di entrare in un loop.
        var k = 'cd-reload-' + token;
        if (!sessionStorage.getItem(k)) { sessionStorage.setItem(k, '1'); return location.reload(); }
        return setTimeout(function () { location.reload(); }, 30000);
      }
      $('cd-d').textContent = Math.floor(s / 86400); $('cd-h').textContent = String(Math.floor(s % 86400 / 3600)).padStart(2, '0');
      $('cd-m').textContent = String(Math.floor(s % 3600 / 60)).padStart(2, '0'); $('cd-s').textContent = String(s % 60).padStart(2, '0');
      setTimeout(tick, 1000);
    })();
    show('countdown');
  }

  /* --- Routing --- */
  if (!mode || !token || ['allergie', 'ricetta', 'regalo'].indexOf(mode) < 0) {
    showError('Controlla di aver aperto il link dell\'email per intero.', 'Link non valido o mancante.');
  } else if (!window.API_URL || /INSERISCI_ID/.test(window.API_URL)) {
    showError('API_URL non configurato in config.js.', 'Sito non configurato');
  } else {
    api({ mode: mode, token: token }).then(function (d) {
      if (d.locked) return initCountdown(d.deliveryDate);
      if (!d.ok) {
        if (/^Link non valido/.test(d.error || '')) return showError('Controlla di aver aperto il link dell\'email per intero.', d.error);
        return showError('', d.error || 'Errore del server.');
      }
      if (mode === 'allergie') initAllergie(d);
      else if (mode === 'ricetta') initRicetta(d);
      else initRegalo(d);
      if (mode === 'allergie' && !d.giaInviato && d.faseAttiva) {
        var o = d.sesso === 'M' ? 'o' : d.sesso === 'F' ? 'a' : 'o/a';
        $('bv-nome').textContent = d.nome; $('bv-o').textContent = o; $('bv-o2').textContent = o;
        $('bv-go').addEventListener('click', function () { show('allergie'); window.scrollTo(0, 0); });
        return show('benvenuto');
      }
      show(mode);
    }).catch(function (e) { showError(errMsg(e), e && e.message === 'BAD_RESPONSE' ? 'Errore del server' : 'Errore di rete'); });
  }
})();
