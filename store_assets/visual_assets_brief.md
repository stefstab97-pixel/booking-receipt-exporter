# Visual Assets Brief — Chrome Web Store & Microsoft Edge Add-ons

Questo brief definisce **tutte le dimensioni esatte, i vincoli tecnici e i testi (in inglese)** per preparare gli asset visivi ad alta conversione organica per **Receipt & Expense CSV Exporter for Booking.com**.

---

## 1. Specifiche Tecniche Esatte degli Asset Obbligatori

| Asset | Dimensioni (px) | Formato | Chrome Web Store | Microsoft Edge Add-ons | Stato Attuale |
|---|---|---|---|---|---|
| **Toolbar / Manifest Icons** | `16x16`, `48x48`, `128x128` | PNG 32-bit (trasparenza OK) | Obbligatorio (in ZIP) | Obbligatorio (in ZIP) | **Pronti** in `/icons/` |
| **Store Icon (CWS)** | `128x128` *(artwork `96x96` centrato + `16px` margine trasparente)* | PNG | Obbligatorio (Dashboard) | — | Usa `icons/icon128.png` *(consigliato centrare con margine 16px in Canva/Figma)* |
| **Store Logo (Edge)** | `300x300` | PNG | — | Obbligatorio (Partner Center) | Da esportare da Canva/Figma |
| **Screenshots (1–5 slide)** | **`1280x800`** *(consigliato)* oppure `640x400` | **JPEG o PNG 24-bit (NO canale alpha!)** | Min 1, consigliati **4–5** | Min 1, consigliati **4–5** | Da catturare seguendo lo storyboard sotto |
| **Small Promo Tile** | **`440x280`** | **JPEG o PNG 24-bit (NO canale alpha!)** | Obbligatorio per discovery | Consigliato | Da creare (vedi sezione 4) |
| **Marquee Promo Tile** | `1400x560` | **JPEG o PNG 24-bit (NO canale alpha!)** | Opzionale (featured) | Opzionale (promotional) | Da creare per V1.1+ |

> **Attenzione al canale Alpha:** Google Chrome Web Store rifiuta automaticamente screenshot e promo tile in PNG con trasparenza (32-bit RGBA). Esporta sempre con sfondo solido **PNG 24-bit (RGB)** o **JPEG qualità 92%**.

---

## 2. Identità Visiva (Palette Coerente con il Popup)
- **Sfondo slide:** Gradiente chiaro `#F3F6FA` → `#E8F1FC` oppure navy `#003580` per il Promo Tile.
- **Primario (Testo titoli):** Deep Navy `#003580`
- **Accento CTA / Badge:** Booking Blue `#006CE4`
- **Badge Privacy / Successo:** Emerald `#065F46` su `#ECFDF5`
- **Font consigliato:** Inter / Segoe UI / Plus Jakarta Sans (Bold per headline, Regular/Medium per sottotitoli).

---

## 3. Storyboard degli Screenshot (`1280x800`) — Testi Inglesi ad Alta Conversione

Usa uno sfondo pulito (`#F3F6FA`) con un mockup del browser / popup centrato o affiancato, headline grande in alto o a sinistra e callout chiari.

### Slide 1 — Hero Value Proposition (La più importante per il CTR!)
- **Cosa mostrare:** Pagina `Booking.com My Trips` (con dati anonimizzati) + popup aperto con 5 prenotazioni selezionate (`5/5 selected · EUR 485.74`), selettore `Excel CSV format` e pulsanti `Export CSV` + `Download Receipts (5)`.
- **Headline (grande, `#003580`):**
  `Export Booking.com Trips to Excel CSV & Receipts`
- **Subheadline (`#475569`):**
  `Turn your Booking.com history into accounting-ready expense reports in seconds.`
- **3 Pill Callout:**
  `One-Click Deep Scan` · `EU & US Excel Ready` · `100% Local & Private`

### Slide 2 — One-Click Deep Scan Across All Past Trip Folders
- **Cosa mostrare:** Vista `My Trips` con le cartelle destinazione + popup che mostra `Trip Folders Detected` -> `Scan All Trips (5 folders)` e la barra di avanzamento blu `Scanning folder: Stockholm (2 / 5)`.
- **Headline:**
  `Deep Scan Every Trip Folder Automatically`
- **Subheadline:**
  `No more clicking into every city one by one. Built-in 400–600ms rate limiting keeps your account safe.`
- **Callout freccia sulla progress bar:**
  `Sequential queue prevents HTTP 429 blocks`

### Slide 3 — Expense-Ready 14-Column Excel CSV (EU & US Formats)
- **Cosa mostrare:** Screenshot pulito di Microsoft Excel / Google Sheets aperto sul CSV esportato (con nomi/numeri fittizi!) che evidenzia le colonne `Confirmation_Number`, `Check_In`, `Check_Out`, `Nights`, `Hotel`, `City`, `Country`, `Subtotal`, `Taxes_Fees`, `Total_Amount`, `Currency`, con una formula `=SUM()` funzionante in fondo.
- **Headline:**
  `Clean 14-Column CSV — Ready for Excel & Accountants`
- **Subheadline:**
  `Auto-detects US ( , | 58.74 ) & European ( ; | 58,74 ) Excel formats with UTF-8 BOM.`
- **Callout sulle colonne:**
  `Auto-extracted Confirmation # & Country Code` · `Multi-Currency (€, $, £, CHF)`

### Slide 4 — Batch Printable Receipts + Offline Cost Summary
- **Cosa mostrare:** Una ricevuta HTML scaricata aperta nel browser con la sezione **PREZZO** e la card blu **Expense & Tax Summary (Booking.com Accounting Attachment)** ben visibile + una mini anteprima della cartella Download con nomi file puliti (`Booking_Receipt_2026-05-12_Grand-Hotel_Milan.html`).
- **Headline:**
  `Batch-Download Clean, Print-Ready Receipts`
- **Subheadline:**
  `Sanitized filenames and an automatic Cost & Tax Summary ready for Ctrl+P → Save as PDF.`
- **Callout:**
  `Works even on archived stays` · `Clean OS-safe filenames`

### Slide 5 — Privacy-First & 3-Step Simplicity
- **Cosa mostrare:** Il popup con la card **`? How to Use (3 Quick Steps)`** aperta e il banner verde `100% local in your browser`.
- **Headline:**
  `100% Local. Zero Servers. Zero Tracking.`
- **Subheadline:**
  `Your Booking.com login session, trip history, and receipts never leave your browser.`
- **3 Icone/Punti:**
  `No Account Needed` · `Minimal MV3 Permissions` · `No Remote Code`

---

## 4. Small Promo Tile (`440x280` — Obbligatorio CWS)
- **Sfondo:** Gradiente Deep Navy `#003580` → `#004B9A` (alta visibilità nella griglia chiara del Chrome Web Store).
- **Layout:** Icona ricevuta bianca a sinistra (`72x72`) + testo pulito e grande a destra (evita testo piccolo: su 440×280 deve leggersi anche da miniatura!).
- **Testo principale (Bianco, Bold):**
  `Booking.com`  
  `Receipt & CSV`  
  `Exporter`
- **Badge inferiore (Verde `#10B981` o Azzurro `#38BDF8`):**
  `EXCEL CSV • BATCH RECEIPTS • 100% LOCAL`

---

## 5. Marquee Promo Tile (`1400x560` — Opzionale CWS / Edge Feature)
- **Sinistra (55%):**
  - **Eyebrow pill:** `FOR BUSINESS TRAVELERS & ACCOUNTANTS`
  - **Headline:** `Booking.com Trips to Excel CSV & Receipts — In Seconds`
  - **Subtext:** `Deep-scan trip folders, export 14-column expense spreadsheets, and batch-download printable receipts. 100% private & local.`
- **Destra (45%):** Mockup inclinato leggermente del popup bianco + anteprima tabella Excel dietro.

---

## 6. Checklist Privacy & Anonimizzazione Prima di Catturare gli Screenshot (CRITICO!)
Prima di scattare gli screenshot reali su Chrome:
- [ ] **Barra indirizzi nascosta o ritagliata:** non mostrare mai `sid=...`, `auth_key=...` o `label=...` reali nell'URL di Chrome.
- [ ] **Dati personali oscurati o mockati:** usa il file locale `tests/mock-mytrips.html` oppure sostituisci via DevTools nomi reali, email, numeri di conferma reali (`#2978...`), telefoni e indirizzi privati prima di scattare lo screenshot.
- [ ] **Nessun segnalibro personale visibile:** disattiva la barra dei preferiti (`Ctrl+Shift+B`) prima della cattura.
- [ ] **Formato finale verificato:** controlla che ogni screenshot sia esattamente `1280x800` senza trasparenza (RGB 24-bit).
