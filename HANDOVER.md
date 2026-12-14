# Handover: Secret Santa Ricette di Natale

Per Claude Code. Il codice è scritto ma **mai eseguito** su Google Sheets/Apps Script o GitHub Pages: ha solo superato un controllo di sintassi (`node --check`). Il tuo compito è renderlo funzionante e verificarlo.

## Obiettivo
App per ~10–15 persone: (1) raccolta allergie via link, (2) abbinamento casuale senza auto-assegnazioni e scrittura ricetta, (3) consegna il 25 dicembre ("scarta il regalo"). Frontend statico su GitHub Pages, backend Google Apps Script collegato a un Google Sheet, email da Gmail.

## Struttura
- `backend/Code.gs`: menu admin, `setupSheet`, fasi 1–3, promemoria, `doGet`/`doPost`.
- `frontend/`: `index.html`, `style.css`, `app.js`, `config.js` (`API_URL`).
- `design/*.dc.html`: riferimento visivo delle schermate (Benvenuto, Allergie=Main, Ricetta, Regalo, Countdown, Errore). Sono sorgenti di un editor di design: servono solo da guida, non vanno pubblicati.
- `README.md`: guida di deploy per l'organizzatore.

Il design vive anche come artifact: https://claude.ai/artifact/DNsJ3LM4a9mECdGC62Dvy8

## Decisioni già prese
- Sheet: tab `Config` (chiave/valore) e `Partecipanti` con 17 colonne A–Q; la colonna **Q `Sesso`** (M/F, facoltativa) è in fondo per non spostare le altre.
- POST dal frontend con `Content-Type: text/plain;charset=utf-8` (niente preflight CORS), risposte sempre JSON.
- Abbinamento: shuffle Fisher-Yates e `lista[i] -> lista[(i+1)%n]` (ciclo unico, zero auto-abbinamenti).
- Tre token UUID distinti: allergie, ricetta, regalo.
- Il backend rifiuta i salvataggi fuori fase (allergie solo con `CURRENT_PHASE=1`, ricette solo con 2); limite 5000 caratteri per campo; testo escapato nelle email; `LockService` sui POST.
- `mode=regalo`: bloccato (`locked:true`) finché non è `DELIVERY_DATE` o fase 3. Se l'autore non ha scritto la ricetta: errore "non è ancora arrivata".
- Prima visita (`mode=allergie`, non ancora inviato, fase attiva): schermata di benvenuto con "selezionato/a" in base a `Sesso`, poi il form.
- Stile: borgogna `#7A1F2B`, verde pino `#1F4D3A`, crema `#FBF5E9`, oro `#E3BE6A`; Fraunces (titoli) + Inter; mobile-first; stampa con `@media print`.

## Da fare / verificare (in ordine)
1. **Backend su Sheet reale** (account di test): incolla `Code.gs`, esegui `setupSheet`, compila 4–5 partecipanti con email proprie, poi:
   - Fase 1: token generati, email arrivate, link corretti (`?mode=allergie&token=...`).
   - Fase 2: nessuno abbinato a se stesso, ciascuno riceve e dà esattamente 1; rilanciando chiede conferma e azzera le ricette.
   - Fase 3: `fase3()` crea il trigger (data nel futuro) e `inviaRegali_` parte; "Invia Regali Ora" funziona.
   - Promemoria: solo chi non ha risposto.
2. **Web App**: deploy "Esegui come: me / Accesso: chiunque"; testa GET e POST con `curl -L`. Controlla che il POST `text/plain` con redirect funzioni dal browser.
3. **Frontend**: servi `frontend/` (es. `python3 -m http.server`) con `API_URL` reale e passa per tutti i flussi: benvenuto→allergie→salva; ricetta (con e senza `SHOW_RECIPIENT_NAME`); regalo prima/dopo la data (countdown, poi animazione e stampa); token mancante/errato; offline.
4. **Punti da guardare con attenzione** (scritti senza poterli eseguire):
   - `parseDate_` e fuso orario di `DELIVERY_DATE`; `.at(date)` del trigger.
   - `sendMail_` con `SENDER_ALIAS` (fallback senza `from`).
   - Valori booleani letti dallo Sheet (`TRUE` come boolean o stringa).
   - Performance: `readAll_()` rilegge tutto il foglio a ogni richiesta (ok per 15 persone).
   - Animazione del pacco (`transform-box` sul coperchio SVG) su Safari iOS.
   - Contrasto e target ≥44px sono stati curati nel design: mantienili.
5. **Pulizia**: `baseUrl_` in `Code.gs` è inutilizzata; aggiungi `.gitignore`; eventuale `clasp` per versionare il backend.
6. **Deploy**: GitHub Pages dalla cartella `frontend/` (o `/docs`), poi aggiorna `Config!FRONTEND_URL`.

## Fuori scope / attenzione
- L'organizzatore vede abbinamenti e ricette nello Sheet: è un limite accettato.
- Mai committare l'URL reale della Web App insieme a dati dei partecipanti; nel repo ci sono solo placeholder.
- Non inserire email reali dei partecipanti in test finché i flussi non sono verificati.
