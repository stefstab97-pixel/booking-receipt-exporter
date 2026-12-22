# Chrome Web Store & Microsoft Edge Add-ons — Compliance & Permissions Justification

Questo documento contiene le risposte esatte **copia-incolla (in inglese)** per compilare senza errori la scheda **Privacy Practices** della Chrome Web Store Developer Dashboard e le **Certification Notes** di Microsoft Edge Add-ons.

---

## 1. Single Purpose Description (Copia-Incolla)

> **Campo Google CWS:** *Single purpose description*

```text
Receipt & Expense CSV Exporter for Booking.com has a single purpose: allowing users to export their visible Booking.com My Trips reservations into an Excel-compatible UTF-8 CSV file and batch-download printable receipts directly to their local computer.
```

---

## 2. Permission Justifications (Copia-Incolla)

### `activeTab`
> **Campo Google CWS:** *activeTab justification*

```text
Used only when the user clicks the extension toolbar icon to check whether the active tab is on https://secure.booking.com/mytrips*, send a local SCAN_TRIPS message to the content script to read visible reservation cards on demand, or reload the active tab if it was opened before installation. The extension never accesses tabs in the background or reads browsing history across other websites.
```

### `downloads`
> **Campo Google CWS:** *downloads justification*

```text
Used exclusively to save user-initiated local files to the user's Downloads folder via chrome.downloads.download: (1) the locally generated UTF-8 BOM CSV trip report, and (2) the printable HTML/PDF receipt files fetched sequentially from https://secure.booking.com/ when the user clicks "Download Receipts". Filenames are sanitized locally and temporary Blob URLs are revoked immediately after download completion.
```

### `host_permissions`: `https://secure.booking.com/*`
> **Campo Google CWS:** *Host permission justification*

```text
Strictly scoped to https://secure.booking.com/* for two core functions: (1) injecting the local content script on https://secure.booking.com/mytrips* to extract visible reservation metadata (check-in/check-out dates, hotel name, city, status, amount, currency, and printable receipt URL) and trip folder links, and (2) allowing the popup to sequentially fetch the user's selected trip folders (Deep Scan) and printable receipt pages (isPrintView=1) with credentials: 'include' and a 400-600ms rate-limiting delay. Strict origin validation enforces HTTPS on secure.booking.com only and blocks any off-origin redirects. No other domains are accessed.
```

---

## 3. Remote Code Declaration (Copia-Incolla)

> **Domanda Google CWS:** *Are you using remote code?*

- **Seleziona:** **`No, I am not using Remote code`**
- **Motivazione (se richiesta nelle note):**
```text
All JavaScript, HTML, CSS, and icon assets are 100% locally packaged inside the extension bundle using pure Vanilla JavaScript with zero third-party dependencies, zero external CDNs, no eval/new Function calls, and a strict Manifest V3 CSP ("script-src 'self'; object-src 'none';").
```

---

## 4. Data Usage & Limited Use Certifications (Istruzioni Dashboard CWS)

### A. Checkbox *"What user data do you plan to collect from users now or in the future?"*
- **Non spuntare alcuna casella** (*Leave ALL checkboxes unchecked*).
- **Perché:** Secondo la definizione ufficiale della Chrome Web Store User Data Policy, per *"data collection"* si intende la trasmissione o l'invio di dati utente fuori dal dispositivo locale verso server dello sviluppatore o di terze parti. Questa estensione elabora il 100% dei dati **localmente in memoria nel browser**, non utilizza server esterni, non utilizza `chrome.storage`/`localStorage` per conservare prenotazioni e non invia telemetria/analytics.

### B. Checkbox *"I certify that the following disclosures are true"* (SPUNTA TUTTE E 3)
- [x] **I do not sell or transfer user data to third parties, outside of the approved use cases**
- [x] **I do not use or transfer user data for purposes that are unrelated to the item's single purpose**
- [x] **I do not use or transfer user data to determine creditworthiness or for lending purposes**

### C. Privacy Policy URL
- **Campo Google CWS / Edge Add-ons:** *Privacy policy URL*
- Pubblica `privacy_policy.html` su GitHub Pages (`main` -> `/ root`) e inserisci l'URL HTTPS pubblico:
  `https://stefstab97-pixel.github.io/booking-receipt-exporter/store_assets/compliance/privacy_policy.html`

---

## 5. Reviewer Notes (Consigliato per Google CWS "Test Instructions" & Microsoft Edge "Notes for certification")

Copia questo testo nel campo note per il revisore (riduce drasticamente il rischio di rigetti automatici o richieste di chiarimento):

```text
REVIEWER TESTING NOTES:
1. Local-Only Architecture: This extension has zero external servers, zero remote code, zero analytics, and zero persistent storage. All CSV generation and receipt downloads run strictly inside the user's browser.
2. Quick Verification Without a Booking.com Account:
   - Click the extension icon on any non-Booking.com webpage -> confirms the "Incompatible Page" notice and "Open Booking.com My Trips" button.
   - Inspect manifest.json -> confirms least-privilege MV3 permissions (activeTab, downloads, host_permissions strictly limited to https://secure.booking.com/*) and strict CSP.
3. Full Functional Verification With a Booking.com Account:
   - Sign in to https://secure.booking.com/mytrips (if Booking.com shows destination trip folders under Past Trips, click into a trip folder so individual reservations are displayed).
   - Click the extension icon -> reservations appear with Hotel, Date, City, and normalized multi-currency Price.
   - Click "Export CSV" -> downloads a UTF-8 BOM CSV file (Confirmation_Number,Check_In,Check_Out,Nights,Hotel,City,Country,Status,Subtotal,Taxes_Fees,Total_Amount,Currency,Tax_Notes,Receipt_URL) using comma or semicolon delimiter.
   - Click "Download Receipts" -> sequentially fetches printable receipt pages (isPrintView=1) from https://secure.booking.com/ with a 400-600ms delay between requests and saves sanitized filenames directly to Downloads.
4. Independence Notice: This extension is an independent user utility and is not affiliated with Booking.com B.V.
```

---

## 6. Checklist Pre-Invio Compliance (Da completare prima dell'upload)
- [x] Sostituire `REPLACE_WITH_YOUR_SUPPORT_EMAIL` in `store_assets/compliance/privacy_policy.html` e `privacy_policy.md` con `stef.stab97@gmail.com`.
- [ ] Caricare `privacy_policy.html` su GitHub Pages (o dominio pubblico HTTPS) e verificare che risponda con HTTP 200 senza login.
- [ ] Verificare che l'email inserita nella Privacy Policy coincida con la *Support email* della Developer Dashboard.
