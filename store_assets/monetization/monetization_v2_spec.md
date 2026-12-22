# Monetization Operations — Freemium Paywall Architecture (Phase V2)

**Progetto:** Receipt & Expense CSV Exporter for Booking.com  
**Stato:** Documento di progettazione V2 *(la release V1.1 in `dist/release_v1.1.0.zip` resta 100% gratuita per massimizzare installazioni organiche, recensioni iniziali e posizionamento SEO negli store).*

---

## 1. Strategia Freemium & Posizionamento Micro-SaaS

L'obiettivo della V2 è monetizzare il traffico organico proveniente da Chrome Web Store e Microsoft Edge Add-ons con **zero server proprietari**, **zero gestione manuale IVA/OSS** e attrito minimo per l'utente business.

### Struttura dei Piani (Value Ladder)
| Funzionalità | Free Tier (Illimitato nel tempo) | Pro Unlock (Pagamento Unico o Annuale) |
|---|---|---|
| Scansione pagina `My Trips` & anteprima lista | Illimitata | Illimitata |
| **Deep Scan** cartelle destinazioni | Anteprima completa di tutti i viaggi trovati | Illimitato |
| **Export CSV contabile (14 colonne, EU/US)** | Fino a **3 prenotazioni** per export | **Illimitato** |
| **Download massivo ricevute HTML + Cost Summary** | Fino a **3 ricevute** per batch | **Illimitato** |
| Privacy & esecuzione locale | 100% locale | 100% locale |

### Pricing Consigliato (Target Business Traveler)
- **Opzione Consigliata — Lifetime / One-Time Pass (`$9` – `$12` una tantum):** conversione 2–3× più alta sulle estensioni Chrome rispetto agli abbonamenti mensili, perfetto per chi fa note spese trimestrali o annuali (nessun "subscription fatigue", facile da rimborsare in nota spese aziendale).
- **Alternativa — Annual Pass (`$12/anno`):** utile se prevedi manutenzione continuativa multi-piattaforma (es. aggiunta Airbnb + Expedia nella V3).

---

## 2. Confronto Provider (Merchant of Record — Zero Gestione IVA)

Entrambi i provider gestiscono pagamenti con carta/Apple Pay/PayPal e operano (o integrano Stripe Tax / MoR) senza richiedere un backend proprietario:

| Criterio | **Lemon Squeezy** *(Consigliato)* | **ExtensionPay** |
|---|---|---|
| **Merchant of Record (MoR)** | **Sì (totale):** gestisce IVA UE/OSS, Sales Tax US, fatture fiscali per clienti business B2B con P.IVA! | No (usa Stripe diretto; per fatture B2B con P.IVA UE serve Stripe Tax / configurazione fiscale propria). |
| **Commissioni** | 5% + \$0.50 per transazione (include MoR & tasse) | 5% + commissioni Stripe standard |
| **API Verifica Licenza MV3** | `POST https://api.lemonsqueezy.com/v1/licenses/validate` (zero SDK remoto, pura `fetch` Vanilla JS!) | Libreria `ExtPay.js` open-source da includere **localmente** nel bundle ZIP |
| **Esperienza Utente** | L'utente riceve una **License Key** via email + fattura PDF con P.IVA, la incolla nel popup una volta sola | Login/checkout integrato via popup ExtensionPay (`extpay.openPaymentPage()`) |
| **Compatibilità Chrome + Edge** | **100% identica** su Chrome, Edge, Brave, Opera, Arc | **100% identica** su Chrome, Edge, Firefox |
| **Complessità Codice** | Bassissima (~120 righe in `license.js`, zero dipendenze) | Bassissima (~40 righe + file `ExtPay.js` locale) |

### Scelta Raccomandata: **Lemon Squeezy**
Per un'estensione rivolta a **viaggiatori business e liberi professionisti europei**, il fatto che Lemon Squeezy sia **Merchant of Record** e rilasci automaticamente una **fattura scaricabile con campo Partita IVA (VAT ID)** al momento dell'acquisto è un vantaggio decisivo sia per la conversione sia per eliminare qualsiasi adempimento IVA/OSS lato sviluppatore.

---

## 3. Architettura Tecnica V2 (Zero Backend, 100% CWS Compliant)

### Separazione dei Moduli (V2)
- **`license.js`** *(nuovo modulo Vanilla JS puro, caricato localmente in `popup.html`)*:
  - `FREE_EXPORT_LIMIT = 3`
  - `getLicenseState()` -> legge da `chrome.storage.local` (`{ status, keyMasked, instanceId, validatedAt, expiresAt }`).
  - `activateLicenseKey(key)` -> chiama `POST https://api.lemonsqueezy.com/v1/licenses/activate` con `license_key` e `instance_name` generico (es. `"Chrome Extension"` — **mai** inviare dati Booking.com o email dell'utente!).
  - `revalidateIfStale()` -> rivalida silenziosamente con `POST .../v1/licenses/validate` ogni **7 giorni** (con **grace period offline di 72 ore** se la rete fallisce, così un viaggiatore in aereo/hotel con Wi-Fi scarso non perde mai l'accesso Pro).
  - `deactivateLicense()` -> permette all'utente di spostare la licenza su un altro PC.
- **Impatto sul flusso `popup.js`:**
  - L'utente vede sempre **tutti** i viaggi scansionati (Deep Scan gratuito per mostrare subito il valore reale: es. *"Found 18 trips across 9 folders!"*).
  - Se l'utente è su piano **Free** e ha selezionato `> 3` viaggi:
    - I pulsanti restano chiari e onesti: `Export CSV (Free: first 3)` / `Download Receipts (Free: first 3)` accompagnati da un banner discreto e non invasivo:
      > *"Free plan exports up to 3 trips at a time. Unlock unlimited exports with Pro (\$9 one-time) → [Upgrade] [Enter License Key]"*
  - Il popup di attivazione licenza usa esclusivamente `document.createElement` + `textContent` (zero `innerHTML`, zero codice remoto!).

---

## 4. Impatto su `manifest.json`, CWS Policy & Privacy Policy (Obbligatorio prima di V2)

### A. Modifiche a `manifest.json` per V2
1. Aggiungere `"storage"` in `permissions` (per salvare localmente stato/token della licenza):
   ```json
   "permissions": ["activeTab", "downloads", "storage"]
   ```
2. Aggiungere l'endpoint di verifica licenza in `host_permissions` (strictly pinned, nessun wildcard su altri domini):
   - Con **Lemon Squeezy:** `"https://api.lemonsqueezy.com/*"`
   - Con **ExtensionPay:** `"https://extensionpay.com/*"`
3. **Zero Remote Code:** la CSP rimane `"script-src 'self'; object-src 'none';"` — nessun script viene mai scaricato da CDN esterne (il checkout si apre in una normale scheda browser con `chrome.tabs.create({ url: CHECKOUT_URL })`).

### B. Aggiornamenti Obbligatori nella Dashboard Store (V2)
- **Chrome Web Store -> Store Listing -> Payments:** impostare *"This item offers in-app purchases"* (flag informativo Google per estensioni freemium).
- **Chrome Web Store -> Privacy Practices:**
  - Aggiungere la giustificazione per il nuovo permesso `storage` (*"Stores only the user's Pro license activation status and timestamp locally so the user does not need to re-enter their license key."*) e per `https://api.lemonsqueezy.com/*` (*"Validates optional Pro license keys entered by the user; no Booking.com data is ever sent."*).
  - Aggiornare `privacy_policy.html` aggiungendo un breve paragrafo *"Optional Pro Licensing"* specificando che il pagamento è gestito esternamente da Lemon Squeezy (MoR) e che l'estensione trasmette solo la chiave di licenza all'API di validazione.

---

## 5. Roadmap di Rilascio Consigliata (V1.1 → V2)

1. **Settimane 1–4 (Lancio V1.1 — 100% Free):**
   - Pubblica `dist/release_v1.1.0.zip` su Chrome Web Store (\$5) e Microsoft Edge Add-ons (gratuito).
   - Punta alle prime **100–300 installazioni organiche** e alle prime **5–10 recensioni a 5 stelle** (un'estensione gratuita all'inizio raccoglie recensioni e ranking ASO molto più velocemente).
2. **Mese 2 (Lancio V2.0 — Freemium con Lemon Squeezy):**
   - Crea prodotto su Lemon Squeezy (*License Keys enabled*, *Activation limit: 3 devices*, prezzo \$9–\$12 one-time).
   - Implementa `license.js` + banner upgrade in `popup.html`/`popup.js`, aggiorna `manifest.json` (`storage` + `api.lemonsqueezy.com`) e `privacy_policy.html`, testa e pubblica `release_v2.0.0.zip`.
3. **Mese 3+ (Espansione Organica V2.1):**
   - Aggiungi supporto multi-piattaforma o filtri per anno fiscale (es. *"Select 2026 trips only"*) come funzionalità Pro ad altissimo valore percepito per i commercialisti.
