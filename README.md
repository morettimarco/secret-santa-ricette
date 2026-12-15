# Secret Santa Ricette di Natale 🎄

Frontend statico (GitHub Pages) + Google Apps Script + Google Sheets. Le email partono dal tuo account Gmail (limite gratuito: 100 al giorno, ampiamente sufficiente per 10–15 persone).

```
frontend/   index.html, style.css, app.js, config.js  → GitHub Pages
backend/    Code.gs, appsscript.json                   → Apps Script dello Sheet
test/       mock di Apps Script, test e server locale  → solo sviluppo
design/     riferimento visivo delle schermate         → non pubblicato
```

## 1. Crea il Google Sheet e lo script
1. Crea un nuovo Google Sheet.
2. **Estensioni → Apps Script**. Cancella il contenuto di `Codice.gs` e incolla `backend/Code.gs`.
3. **Impostazioni progetto (⚙️) → spunta "Mostra file manifest appsscript.json nell'editor"**. Apri `appsscript.json` e sostituiscilo con `backend/appsscript.json` (imposta il fuso `Europe/Rome`, usato per `DELIVERY_DATE`). Salva.
4. Ricarica lo Sheet: compare il menu **🎄 Secret Santa**. Esegui **0. Crea/Ripara fogli (setup)** e concedi le autorizzazioni (Gmail, Fogli, trigger). Se Google avvisa che l'app non è verificata: *Avanzate → Vai a … (non sicuro)*: è il tuo script.
5. Nel foglio `Config` imposta `SENDER_NAME`, `DELIVERY_DATE` (testo, formato `2026-12-25 09:00`, ora italiana), e, se lo usi, `SENDER_ALIAS` (deve essere un alias "Invia come" già verificato in Gmail, altrimenti si usa l'indirizzo principale). `FRONTEND_URL` lo compili al passo 3.
6. Nel foglio `Partecipanti` compila **solo** `Nome`, `Cognome`, `Email` (colonne B–D) e, se vuoi, `Sesso` (colonna Q: `M` o `F`, serve a scrivere "selezionato/a"). Gli `ID` li assegna lo script.

## 2. Distribuisci la Web App
1. In Apps Script: **Distribuisci → Nuova distribuzione → tipo: App web**.
2. *Esegui come*: **Me**. *Chi ha accesso*: **Chiunque**.
3. Copia l'URL che finisce con `/exec`.
4. Ogni modifica a `Code.gs` va pubblicata: **Distribuisci → Gestisci distribuzioni → ✏️ → Versione: Nuova versione**. L'URL resta lo stesso.

Prova veloce dal terminale (deve rispondere con JSON, non con una pagina di login):

```bash
curl -sL "https://script.google.com/macros/s/ID/exec?mode=allergie&token=prova"
```

Risposta attesa: `{"ok":false,"error":"Link non valido o scaduto."}`.

## 3. Pubblica il frontend
1. In `frontend/config.js` incolla l'URL `/exec` in `API_URL`.
2. Pubblica il repository su GitHub (`main`).
3. **Settings → Pages → Build and deployment → Source: GitHub Actions**. Il workflow `.github/workflows/pages.yml` pubblica la cartella `frontend/` a ogni push che la modifica (oppure avvialo a mano da *Actions*).
4. Copia l'indirizzo del sito (`https://<utente>.github.io/<repo>/`) in `Config!FRONTEND_URL`.

## 4. Svolgimento
| Passo | Menu | Cosa succede |
|---|---|---|
| Fase 1 | 1. Genera Token e Invia Email Allergie | Token ed email con link `?mode=allergie`. Al primo accesso si vede la schermata di benvenuto, poi il form. Modificabile finché `CURRENT_PHASE = 1`. Rilanciala dopo aver aggiunto persone: scrive solo ai nuovi |
| Fase 2 | 2. Esegui Abbinamenti e Invia Email Ricette | Abbinamento casuale (nessuno con se stesso, un solo giro), nuovi token, email `?mode=ricetta`. Chiede conferma se mancano allergie o se esistono già abbinamenti (rifarli cancella le ricette) |
| Fase 3 | 3. Programma Trigger Invio Regali | Programma l'invio a `DELIVERY_DATE`: a quell'ora parte l'email `?mode=regalo` e la fase passa a 3. Avvisa se mancano ricette |
| Test | Invia Regali Ora | Invio immediato (fase 3: le ricette non sono più modificabili) |
| Extra | Invia Promemoria a chi non ha risposto | Solo a chi non ha ancora risposto nella fase in corso. Serve anche a reinviare email non partite |

Se un'email non parte, l'avviso finale elenca a chi. In Fase 1 il token non viene salvato, quindi basta rilanciare la Fase 1.

Il link del regalo si apre da `DELIVERY_DATE` in poi anche se il trigger non è ancora partito; prima mostra un conto alla rovescia.

## 5. Prova generale (prima di invitare tutti)
Usa 3–4 indirizzi tuoi (anche alias `tuonome+1@gmail.com`):
1. Fase 1: arrivano le email, i link aprono benvenuto → allergie, il salvataggio compare nello Sheet.
2. Fase 2: nessuno ha `Destinatario_ID` uguale al proprio `ID`; ogni ID compare una sola volta come destinatario. Scrivi le ricette dai link.
3. Imposta `DELIVERY_DATE` a 5 minuti da ora ed esegui la Fase 3: il link del regalo mostra il conto alla rovescia, poi arriva l'email e il pacco si apre. In Apps Script → *Trigger* il trigger sparisce dopo l'invio, in *Esecuzioni* compare `inviaRegaliProgrammati`.
4. Stampa la ricetta (o salva in PDF) dal telefono.

Per ripartire usa il menu **🎄 Secret Santa → Reset: azzera token, abbinamenti e ricette**: cancella le colonne E–P di `Partecipanti`, elimina il trigger dei regali e rimette `CURRENT_PHASE` a `0`. Nome, Cognome, Email e Sesso restano; i link già inviati smettono di funzionare.

## Sviluppo locale
Servono solo Node 18+ (nessuna dipendenza).

```bash
node --test test/
```

```bash
node test/mock-server.js
```

Il server locale simula lo Sheet e Apps Script con 5 partecipanti fittizi e stampa i link di prova per ogni schermata.

## Note
- Il frontend usa `POST` con `Content-Type: text/plain` per evitare il preflight CORS di Apps Script.
- Chi gestisce lo Sheet può vedere abbinamenti e ricette: non aprire il foglio `Partecipanti` se vuoi la sorpresa.
- Non committare dati dei partecipanti: nel repository ci sono solo segnaposto.
