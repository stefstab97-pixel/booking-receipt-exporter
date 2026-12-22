# QA & Security Verification Report — Booking.com Receipt & CSV Exporter

**Date:** 2026-12-22
**Runtime:** Pure Vanilla JS (Zero Dependencies), Chrome Extension Manifest V3
**Test Runner:** `node tests/run-tests.js` (Node.js v24.13.0)

---

## 1. Automated QA Test Results (`27 / 27 PASSED`)

| # | Test Suite & Case | Status |
|---|---|---|
| 1.1 | `manifest.json` enforces MV3 least-privilege permissions (`activeTab`, `downloads`), `host_permissions`, `content_scripts`, strict CSP, and valid PNG icons | PASS |
| 1.2 | Zero forbidden XSS sinks (`innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`, inline `on*`) across production files | PASS |
| 1.3 | `content.js` contains zero CSS class selectors (structural HTML tags & attributes only) | PASS |
| 2.1 | Extracts all 7 trips accurately from anonymized `tests/mock-mytrips.html` (`€`, `$`, `£`, `CHF`, real archived summary `mybooking_archivedsummary.it.html`, `"N/A"` fallbacks, duplicate link merging, strikethrough/tax filtering, nested split spans, `isPrintView=1`) and ignores all 5 malicious/noise links | PASS |
| 2.2 | Extracts standalone single archived booking card wrapped in `<a>` on real `?tid=...&tab=bookings` page layout while ignoring `"Prenotazioni"` section header | PASS |
| 2.3 | Extracts ordinal date `"1º giu 2022 - 2 giu 2022"` (`isoDate: 2022-06-01`) and city `"Sasso di Castalda"` while ignoring `"Prenotazioni"` / `"Bookings"` / `"Reservations"` headers | PASS |
| 3.1 | Multi-currency parser handles `€`, `$`, `£`, `CHF`, `US$`, space/NBSP/apostrophe/EU/US number formats, and earliest-match precedence | PASS |
| 3.2 | Date parser preserves ISO `YYYY-MM-DD` hyphens, handles ordinal (`1º`, `1°`, `1st`, `2nd`, `3rd`, `4th`, `1er`), German & cross-year ranges, and rejects impossible calendar dates (`31 Feb`) | PASS |
| 3.3 | URL validators pin strictly to `https://secure.booking.com` with default port, no userinfo, and `/mybooking` path | PASS |
| 3.4 | Logged-out session warning triggers on sign-in DOM and folder-view guidance triggers on `view=trip_history` overview | PASS |
| 4.1 | `sanitizeFilename` strips `/ \ : * ? " < > |`, control chars, `..`, BiDi RLO (`\u202E`), Windows reserved names (`CON`, `CON.html`, `NUL`, `COM1`), and truncates surrogate pairs safely | PASS |
| 4.2 | `buildReceiptFilename` generates schema-compliant unique filenames (`_2` deduplication, `.html` / `.pdf`) | PASS |
| 5.1 | `buildCsvContent` includes UTF-8 BOM (`\uFEFF`), CRLF line endings, 14-column accounting ISO headers (`Confirmation_Number,Check_In,Check_Out,Nights,Hotel,City,Country,Status,Subtotal,Taxes_Fees,Total_Amount,Currency,Tax_Notes,Receipt_URL`), RFC 4180 quoting/escaping, numeric `0` preservation, and Excel formula-injection neutralization | PASS |
| 5.2 | `escapeCsvField` converts `null`/`undefined` to `"N/A"` and neutralizes leading whitespace/newline/pipe formula payloads by default | PASS |
| 5.3 | `buildCsvContent` supports `Semicolon (;)` delimiter with EU/IT comma decimals (`61,00;4,00;65,00`), UTF-8 BOM, and RFC 4180 `;` escaping | PASS |
| 5.4 | `detectDefaultCsvDelimiter` auto-selects `;` for EU/IT locales and `,` for US/UK/CH locales, and `formatSelectionTotal` computes single/multi-currency totals | PASS |
| 6.1 | Sequential download queue guarantees concurrency `= 1`, `credentials: 'include'`, `400–600ms` delay strictly between network calls, HTML/PDF handling, and single-item failure isolation (HTTP 429 & invalid URL do not abort queue) | PASS |
| 6.2 | Expired session detection covers HTTP 401/403, sign-in redirect URLs, login HTML walls after >20KB `<head>`, MV3 CORS `TypeError` + `opaqueredirect` probe, and post-redirect origin pinning | PASS |
| 6.3 | `AbortController` enforces per-item timeouts without stalling the queue and supports immediate cancellation without saving aborted downloads | PASS |
| 7.1 | Deep Scan extracts destination folders (`tid=`), fetches sequentially with `400–600ms` delay and `credentials: 'include'`, merges/deduplicates across folders with unique IDs, and enriches missing city from folder label | PASS |
| 7.2 | Deep Scan gracefully detects client-side JS empty HTML shells (`clientRenderedFolders`), stops on expired sessions, and blocks off-origin folder URLs | PASS |
| 7.3 | `looksLikeLoginPage` does not false-positive on logged-in Booking.com logout form (`account.booking.com/sso/logout/v3`) or >250KB inline `<script>` blocks | PASS |
| 7.4 | `enrichOfflineReceiptHtml` fills empty archived Booking.com cost summary (`totalPrice: null` / empty `summary__big-num`) with strict HTML escaping while leaving populated receipts untouched | PASS |
| 7.5 | Tax calculation handles excluded taxes (`+` added to total), included taxes (itemized in `Subtotal` + `Taxes_Fees` without double counting), and cross-currency taxes safely | PASS |
| 7.6 | `extractReceiptAccountingDetails` parses Apollo confirmation number, ISO country code, payment channel, and non-null receipt tax breakdown | PASS |
| 7.7 | Rejects Booking.com promo banners (`"Iscriviti a Booking.com for Business e risparmia fino al 20%"`) from `City` and falls back to destination folder label / official Apollo city | PASS |
| 7.8 | `enrichTripsFromReceipts` sequentially enriches `Confirmation_Number`, `Country`, and official `City` with `400–600ms` delay before CSV export and skips already-enriched trips | PASS |

---

## 2. Phase 3 Security & CWS Compliance Audit Summary
- **Critical Issues:** `0`
- **Remediated High Findings (4/4):** Space/NBSP thousands separator truncation + nested inline span parsing (`content.js`); ISO date hyphen preservation (`content.js`); post-redirect origin pinning + MV3 cross-origin sign-in redirect probe (`popup.js`); per-item `AbortController` fetch timeout & immediate cancellation (`popup.js`).
- **Remediated Medium Findings (7/7):** Hardened CSV formula neutralization (leading spaces/`\n`/`|`, `null` -> `"N/A"`); hardened filename sanitizer (`CON.html`, `..`, BiDi RLO, code-point truncation); strict origin/port/userinfo URL validation; city extraction false-positive/substring fixes; `<div>`-grouped card boundary & distant duplicate anchor guards; script/style-stripped login-wall detection up to 220KB; `chrome.tabs.onUpdated` reload completion handling.
- **Remediated Low Findings (5/5):** Skip rate-limit sleep on locally-invalid URLs; leak-free `chrome.downloads.onChanged` + timeout cleanup; German ordinal dates & cross-year ISO dates + calendar validation; tax/discount price tie-breaking; `scanGeneration` race guard & message sender ID check.

---

## 3. Manual Testing Checklist for Google Chrome

Follow these steps to validate the extension end-to-end in Google Chrome:

### Setup & Manifest Verification
- [ ] Open `chrome://extensions` in Google Chrome and enable **Developer mode** (top right).
- [ ] Click **Load unpacked** and select `C:\Users\Comma\.gemini\antigravity\scratch\booking-receipt-exporter`.
- [ ] Confirm the extension loads as **Booking.com Receipt & CSV Exporter v1.0.0** with the navy receipt icon and **zero** manifest or service-worker warnings/errors.
- [ ] Pin the extension to the Chrome toolbar.

### Incompatible Page & Pre-Existing Tab States
- [ ] Open any non-Booking.com tab (e.g., `https://example.com`) and click the extension icon.
- [ ] Verify the **Incompatible Page** white card appears clearly in English.
- [ ] Click **Open Booking.com My Trips** and verify a new tab opens at `https://secure.booking.com/mytrips`.
- [ ] *(Optional reload check)* Keep `https://secure.booking.com/mytrips` open, click **Reload** on the extension card in `chrome://extensions`, then reopen the popup on that tab -> verify **Tab Reload Required** appears and clicking **Reload Tab** reloads and automatically scans once finished.

### Live Booking.com My Trips Scanning
- [ ] Sign in to your Booking.com account and navigate to `https://secure.booking.com/mytrips`.
- [ ] Scroll down if Booking.com lazy-loads past trips, then open the extension popup.
- [ ] Verify each reservation card displays the expected **Hotel**, **Date**, **City**, and **Price + Currency** (and `"N/A"` gracefully if a field is not shown on the card).
- [ ] Toggle **Select All** and individual trip checkboxes; verify the counter and **Download Receipts (N)** button update accurately and disable when `0` trips are selected.

### Excel-Ready CSV Export
- [ ] Select multiple trips (ideally with commas/quotes/accented characters in hotel or city names) and click **Export CSV**.
- [ ] Verify `Booking_Trips_Export_YYYY-MM-DD.csv` downloads to your default Chrome Downloads folder.
- [ ] Double-click the `.csv` file in **Microsoft Excel** (Windows/macOS):
  - [ ] Columns match `Date,Hotel,City,Price,Currency,Receipt_URL`.
  - [ ] Accented characters (`Zürich`, `Hôtel`, `Milano`) render cleanly without UTF-8 mojibake (confirming `\uFEFF` BOM works).
  - [ ] Commas/quotes inside hotel names do not shift columns.
  - [ ] Clicking any `Receipt_URL` opens the printable `isPrintView=1` Booking.com confirmation page.

### Rate-Limited Batch Receipt Download & Cancellation
- [ ] Select 3–5 trips and click **Download Receipts (N)**.
- [ ] Confirm the progress bar updates sequentially item by item, pausing ~400–600ms between receipts (`Pausing to prevent rate limiting...`).
- [ ] Confirm saved filenames in Downloads follow `Booking_Receipt_<date>_<hotel>_<city>.html` (or `.pdf`) with no illegal characters.
- [ ] Open a downloaded `.html` receipt file locally and confirm it displays the Booking.com printable receipt.
- [ ] Start another batch download and click **Cancel** mid-queue -> verify the queue stops cleanly and reports partial saved count without freezing UI controls.

### Expired Session / Error Handling
- [ ] Sign out of Booking.com in another tab (while keeping the old `mytrips` tab visible) and click **Download Receipts**.
- [ ] Verify the popup detects the expired session, displays the amber **Session Expired** banner, stops hammering Booking.com endpoints, and keeps the popup responsive.
