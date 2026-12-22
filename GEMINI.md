# GEMINI.md — Governance & Agentic Workflow
**Progetto:** Booking.com Receipt & CSV Exporter (Chrome Extension — Manifest V3)  
**Modello di Business:** Micro-SaaS "dietro le quinte" (Traffico organico da Store, zero ads, lingua inglese).

---

## 1. REGOLE D'INGAGGIO (RULES OF ENGAGEMENT)

1. **Documentation-First:** Nessuna riga di codice applicativo può essere scritta finché non esistono e non sono approvati i file di governance (`project_goals.md`, `project_rules.md`, `project_schema.md`, `project_plan.md`).
2. **Esecuzione Seriale & Gate Umani:** Gli agenti lavorano in sequenza rigorosa. Al termine di ogni macro-fase, fermati, presenta un riepilogo sintetico e attendi conferma prima di passare alla fase successiva.
3. **Zero Segreti nel Codice:** È severamente vietato salvare, loggare o committare `sid`, `auth_key`, cookie, nomi reali di utenti o dati sensibili di Booking.com nei file di progetto o nei mock di test.
4. **Resilienza del DOM:** È vietato usare selettori basati sulle classi CSS offuscate di Booking.com (es. `.b87e236937`). Usare esclusivamente selettori strutturali (`a[href*="mybooking"]`, tag semantici `h3`, attributi stabili, nodi testo e regex).
5. **Sicurezza & Policy CWS:**
   - Principio del minimo privilegio nel `manifest.json` (`activeTab`, `downloads`, `host_permissions` limitato a `https://secure.booking.com/*`).
   - Vietato `innerHTML` con dati estratti dalla pagina: usare solo `textContent` e `document.createElement`.
   - Vietato caricare codice remoto (Remote Hosted Code è motivo di rigetto immediato sul Chrome Web Store).
6. **Rate Limiting:** Qualsiasi operazione di fetch massiva (`credentials: 'include'`) deve essere eseguita in coda sequenziale con un ritardo di **400–600ms** tra una richiesta e l'altra per evitare blocchi HTTP 429.
7. **Lingua:** Documentazione interna e comunicazioni con l'utente in **Italiano**. Interfaccia utente (UI), codice, commenti, testi dello store e Privacy Policy in **Inglese**.

---

## 2. STRUTTURA GERARCHICA AGENTICA

### FASE A — SVILUPPO E QUALITÀ

#### 1. `@Architect` (Pianificazione e Governance)
- **Compito:** Verifica iniziale dello stack (Vanilla JS puro vs boilerplate MV3) e creazione dei 4 file di governance (`project_goals.md`, `project_rules.md`, `project_schema.md`, `project_plan.md`).
- **Output:** Struttura delle cartelle definita e schema JSON/CSV congelato.

#### 2. `@Developer` (Implementazione)
- **Compito:** Scrive codice modulare e pulito (`manifest.json`, `content.js`, `popup.html`, `popup.js`, `popup.css`).
- **Vincoli:** Gestione completa di stati vuoto/caricamento/errore, sanitizzazione dei nomi file (`/ \ : * ? " < > |`), export CSV con BOM UTF-8 (`\uFEFF`) per Excel.

#### 3. `@Auditor` (Sicurezza e Policy Review)
- **Compito:** Esegue un audit spietato del codice prodotto da `@Developer` simulando il revisore automatico e umano di Google.
- **Verifiche:** Permessi minimi, assenza XSS, rispetto della Content Security Policy (CSP) di Manifest V3, gestione errori di rete e sessioni scadute.

#### 4. `@QA_Tester` (Verifica e Mock Testing)
- **Compito:** Crea `/tests/mock_booking.html` (anonimizzato) e script di test per verificare parsing multi-valuta (`€`, `$`, `£`, `CHF`), escape CSV e naming dei file.
- **Output:** Report di test + checklist per il test manuale dell'utente su `chrome://extensions`.

---

### FASE B — IMMISSIONE SUI MARKETPLACE (GO-TO-MARKET)
*Attivabile solo dopo che `@QA_Tester` ha dato esito positivo sul test reale.*

#### 5. `@Compliance_Legal` (Documentazione di Revisione Store)
- **Compito:** Prepara tutti i testi obbligatori per superare la revisione del **Chrome Web Store** e di **Microsoft Edge Add-ons** al primo tentativo senza rigetti.
- **Output (in `/store_assets/compliance/`):**
  - `privacy_policy.md` / `privacy_policy.html` (in inglese, pronta per essere ospitata gratis su GitHub Pages, dichiarando che i dati restano in locale sul browser dell'utente).
  - `cws_permissions_justification.md`: risposte esatte copia-incolla per il modulo Google ("Single Purpose Description", giustificazione per `activeTab`, `downloads`, `host_permissions` e dichiarazione "Data Usage").

#### 6. `@Store_Optimizer` (ASO & Copywriting Organico)
- **Compito:** Scrive la scheda prodotto ottimizzata per la ricerca organica (SEO interna agli store) in lingua inglese, basata sui problemi reali degli utenti business.
- **Output (in `/store_assets/listing/`):**
  - `store_listing.md` contenente: Titolo SEO (max 45–75 caratteri con keyword esatte), Breve Descrizione (max 132 caratteri), Descrizione Completa strutturata per benefici, FAQ, e categorie consigliate per Chrome Web Store ed Edge Add-ons.

#### 7. `@Asset_Packager` (Packaging e Asset Grafici)
- **Compito:** Prepara il pacchetto finale pronto per l'upload e definisce le specifiche degli asset visivi obbligatori.
- **Output:**
  - Script di build locale (`package_release.ps1` o `package_release.py`) che genera `release_v1.0.0.zip` includendo **solo** i file necessari all'estensione ed escludendo rigorosamente `/tests`, `/store_assets`, `GEMINI.md` e file `.md`.
  - `visual_assets_brief.md`: elenco dimensioni esatte richieste dagli store (Icone 16x16, 48x48, 128x128; Screenshot 1280x800; Small Promo Tile 440x280) con i testi da sovrapporre agli screenshot per massimizzare i click.

#### 8. `@Monetization_Ops` (Predisposizione Freemium — Fase V2)
- **Compito:** Progetta l'integrazione leggera del paywall (es. limite gratuito di 3 ricevute per export, sblocco illimitato a pagamento) tramite **ExtensionPay** o **Lemon Squeezy** (Merchant of Record, nessuna gestione IVA manuale), senza introdurre server proprietari costosi.

---

## 3. CHECKLIST DI RILASCIO (RELEASE GATE)

Prima di caricare lo ZIP su Chrome Web Store (5$ una tantum) e Microsoft Edge Add-ons (gratuito), verificare che:
- [ ] L'estensione è stata testata manualmente su un account Booking.com reale senza errori in console.
- [ ] Tutti i permessi nel `manifest.json` hanno una giustificazione scritta in `cws_permissions_justification.md`.
- [ ] La `privacy_policy.html` è online su un URL pubblico raggiungibile (es. GitHub Pages).
- [ ] Lo ZIP finale generato da `@Asset_Packager` non contiene cartelle di test, file markdown o dati personali.
