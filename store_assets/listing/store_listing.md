# Store Listing — ASO & Organic SEO Copy (Chrome Web Store & Microsoft Edge Add-ons)

> **Lingua testi store:** Inglese (traffico organico globale, zero ads).  
> **Nota CWS Trademark:** Google Chrome Web Store talvolta segnala le estensioni che iniziano direttamente con un marchio terzo (*"Booking.com ..."*). Qui sotto trovi l'**Opzione A (Consigliata — Trademark-Safe)** con formula *"... for Booking.com"* e l'**Opzione B** allineata al nome attuale in `manifest.json`. Ricorda che su Chrome Web Store il Titolo nello store deve coincidere con `"name"` in `manifest.json` (lo allineeremo in `@Asset_Packager` in base alla tua scelta).

---

## 1. SEO Title (Max 45–75 caratteri)

### Opzione A — Trademark-Safe (Consigliata per CWS & Edge)
```text
Receipt & Expense CSV Exporter for Booking.com
```
- **Lunghezza esatta:** `46 caratteri` (entro il range ottimale 45–75; include tutte le keyword ad alto intento: *Receipt*, *Expense*, *CSV Exporter*, *Booking.com*).

### Opzione B — Allineata al nome attuale + estensione keyword
```text
Booking.com Receipt & CSV Exporter — Expense Reports
```
- **Lunghezza esatta:** `52 caratteri` *(variante corta attuale in `manifest.json`: `Booking.com Receipt & CSV Exporter` — `34 caratteri`)*.

---

## 2. Short Description (Max 132 caratteri — Limite Rigido CWS)

### Variante Principale (Consigliata)
```text
Export Booking.com trips to Excel CSV (EU/US) and batch-download printable receipts for expense reports. 100% local & private.
```
- **Lunghezza esatta:** `126 caratteri` *(margine di sicurezza: 6 caratteri sotto il limite di 132)*.

### Variante Alternativa (Focus Contabilità & Tasse)
```text
Export Booking.com stays to accounting CSV with confirmation #s, dates, taxes & multi-currency totals, plus batch receipts.
```
- **Lunghezza esatta:** `123 caratteri`.

---

## 3. Full Description (Copia-Incolla — Chrome Web Store & Edge Add-ons)

```text
Stop wasting hours opening Booking.com reservations one by one for your monthly expense report.

Receipt & Expense CSV Exporter for Booking.com turns your Booking.com "Bookings & Trips" history into a clean, accounting-ready Excel CSV spreadsheet and batch-downloads printable receipts directly to your computer — all in a few clicks and 100% locally in your browser.

DESIGNED FOR BUSINESS TRAVELERS, FREELANCERS & ACCOUNTANTS
Whether you reconcile monthly travel expenses in Microsoft Excel, Google Sheets, Expensify, SAP Concur, or QuickBooks, this extension eliminates manual copy-pasting, broken European accents, and garbled decimal formats.

KEY FEATURES
• One-Click Deep Scan Across All Trip Folders
  Automatically scans Booking.com's destination trip folders (Past & Upcoming trips) from your My Trips overview and merges every reservation into one clean, selectable list.

• Accounting-Ready 14-Column Excel CSV Export
  Exports UTF-8 BOM (.csv) files ready to open directly in Microsoft Excel with zero character garbling:
  Confirmation_Number, Check_In, Check_Out, Nights, Hotel, City, Country, Status, Subtotal, Taxes_Fees, Total_Amount, Currency, Tax_Notes, Receipt_URL.

• Automatic Regional Excel Formatting (US / Global & Europe / Italy)
  Automatically adapts to your browser locale (or lets you switch in one click):
  - US / Global Excel: Comma separator (,) with dot decimals (58.74)
  - Europe / Italy Excel: Semicolon separator (;) with comma decimals (58,74) — ready for =SUM() / =SOMMA() immediately.

• Multi-Currency & Smart Tax Breakdown
  Accurately extracts EUR (€), USD ($), GBP (£), and CHF amounts across US, European, and Swiss number formats. Automatically separates included taxes and adds excluded taxes/city fees when itemized by Booking.com, keeping Subtotal + Taxes_Fees = Total_Amount mathematically consistent.

• Batch Printable Receipt Downloads (With Offline Cost Summary)
  Downloads selected printable Booking.com confirmations (isPrintView=1) directly to your Downloads folder with clean, cross-platform sanitized filenames (e.g., Booking_Receipt_2026-05-12_Grand-Hotel_Milan.html). For older archived Booking.com stays where the print view omits live price hydration offline, the extension automatically appends a crisp, print-ready Cost & Tax Summary ready for Ctrl+P -> Save as PDF.

• Built-In Rate-Limiting Protection
  Runs strictly sequential requests with a 400–600ms delay, live progress bar, cancel control, and automatic expired-session detection to avoid anti-bot throttling.

HOW IT WORKS (3 SIMPLE STEPS)
1. Sign in to your Booking.com account and open "Bookings & Trips" (https://secure.booking.com/mytrips).
2. Click the extension icon. If Booking.com groups your past stays by city, click "Scan All Trips" to gather all bookings automatically.
3. Select the trips you need, choose your Excel CSV format, and click "Export CSV" or "Download Receipts".

100% LOCAL & PRIVACY-FIRST
• Zero external servers — your booking history, login cookies, and files never leave your browser.
• Zero analytics, zero tracking, zero ads, and zero remote hosted code.
• Minimal Manifest V3 permissions strictly scoped to https://secure.booking.com/*.

FREQUENTLY ASKED QUESTIONS (FAQ)
Q: Why are my numbers formatted cleanly in Italian/European Excel?
A: Choose "Europe / Italy ( ; | 12,50 )" in the popup (auto-selected on European browsers). The file uses a UTF-8 BOM, semicolon columns, and comma decimals so Excel opens every amount as a true number.

Q: How do I turn a downloaded HTML receipt into a PDF?
A: Double-click any downloaded .html receipt to open it in Chrome or Edge, then press Ctrl+P (Cmd+P on Mac) and select "Save as PDF".

Q: Why does an older archived trip show "Not itemized" for Taxes & Fees?
A: For archived stays, Booking.com does not expose a VAT or city-tax split in its page data. Rather than guessing tax rates, the extension displays "Not itemized" transparently. For a formal VAT invoice, please request one directly from the accommodation property.

Q: Does the extension store or upload my Booking.com account data?
A: Never. Everything runs locally in temporary popup memory and is cleared the moment you close the popup.

DISCLAIMER
This extension is an independent productivity utility and is not affiliated with, endorsed by, or sponsored by Booking.com B.V. or Booking Holdings Inc. All trademarks belong to their respective owners.
```

---

## 4. Categories, Language & Store Metadata

### Chrome Web Store
- **Primary Category:** `Workflow & Planning` *(o `Tools` / `Productivity`, in base alle etichette attive nella dashboard CWS — priorità: **Workflow & Planning** o **Productivity**)*
- **Language:** `English`
- **Pricing / Distribution:** `Free` (Fase V1 — traffico organico; predisposizione Freemium in V2)
- **Regions:** `All regions`
- **Official URL / Homepage:** URL GitHub Pages del progetto (stesso repository della `privacy_policy.html`)
- **Support Email:** Stessa email inserita in `store_assets/compliance/privacy_policy.html`

### Microsoft Edge Add-ons
- **Category:** `Productivity`
- **Language:** `English (United States)`
- **Search Terms / Keywords (max 7 consigliati su Edge Partner Center):**
  1. `booking receipt exporter`
  2. `booking.com csv export`
  3. `hotel expense report`
  4. `booking invoice download`
  5. `travel expense csv`
  6. `booking my trips export`
  7. `printable booking receipt`

---

## 5. Keyword Coverage Matrix (ASO Check)

| Intent Utente Business | Keyword Target | Presente in Titolo | Presente in Short Desc | Presente in Full Desc |
|---|---|---|---|---|
| Scaricare ricevute in blocco | `Booking.com receipt`, `batch-download receipts` | Sì | Sì | Sì |
| Esportare in Excel / CSV | `CSV exporter`, `Excel CSV` | Sì | Sì | Sì |
| Note spese / commercialista | `expense reports`, `accounting CSV` | Sì | Sì | Sì |
| Tasse / multi-valuta | `taxes`, `multi-currency`, `EUR/USD/GBP/CHF` | — | Variante Alt | Sì |
| Privacy & sicurezza | `100% local & private`, `zero servers` | — | Sì | Sì |
