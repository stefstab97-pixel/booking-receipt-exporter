# Project Schema — Data Structures, CSV Specification & File Naming

## 1. Runtime Messaging Protocol (`popup.js` <-> `content.js`)

### Request (`popup.js` -> `content.js`)
```json
{
  "type": "SCAN_TRIPS"
}
```

### Response (`content.js` -> `popup.js`)
```json
{
  "ok": true,
  "pageUrl": "https://secure.booking.com/mytrips",
  "scannedAt": "2026-12-22T17:15:00.000Z",
  "sessionWarning": false,
  "trips": [
    {
      "id": "booking-4189234567",
      "bookingNumber": "4189234567",
      "date": "12 May 2026 - 15 May 2026",
      "checkIn": "2026-05-12",
      "checkOut": "2026-05-15",
      "isoDate": "2026-05-12",
      "hotel": "Grand Hotel Milano",
      "city": "Milan",
      "status": "Confirmed",
      "price": "485.50",
      "amount": "485.50",
      "currency": "EUR",
      "receiptUrl": "https://secure.booking.com/mybooking.html?bn=4189234567&pincode=8842&isPrintView=1"
    }
  ]
}
```

### Trip Object Field Contract
| Field | Type | Required | Normalization / Fallback |
|-------|------|----------|--------------------------|
| `id` | `string` | Yes | Unique stable key (`booking-<bn>` or `trip-<index>`). |
| `bookingNumber` | `string` | Yes | Extracted from `bn` query param if present, else `"N/A"`. |
| `date` | `string` | Yes | Human-readable date or date range (whitespace normalized, en/em-dash normalized to `-`). Fallback: `"N/A"`. |
| `checkIn` | `string` | Yes | Normalized ISO start date `YYYY-MM-DD`. Fallback: `"N/A"`. |
| `checkOut` | `string` | Yes | Normalized ISO end date `YYYY-MM-DD` (for date ranges). Fallback: `"N/A"`. |
| `isoDate` | `string` | Yes | Alias of `checkIn` for receipt filenames (fallback: `"unknown-date"`). |
| `hotel` | `string` | Yes | Trimmed hotel/property title extracted structurally (`h3`/`h2`/`h4`/anchor). Fallback: `"N/A"`. |
| `city` | `string` | Yes | Trimmed city/location name read strictly inside the card. Fallback: `"N/A"`. |
| `status` | `string` | Yes | Normalized English reservation status (`"Completed"`, `"Confirmed"`, `"Cancelled"`, `"Upcoming"`, `"Past"`). Fallback: `"N/A"`. |
| `amount` / `price` | `string` | Yes | Canonical decimal number with dot separator, 2 decimal places, and no thousands separators (e.g., `"485.50"`, `"1250.00"`, `"320.00"`). Fallback: `"N/A"`. |
| `currency` | `string` | Yes | Standardized ISO-4217 code: `"EUR"`, `"USD"`, `"GBP"`, `"CHF"` (mapped from `€`, `$`, `£`, `CHF`, etc.). Fallback: `"N/A"`. |
| `receiptUrl` | `string` | Yes | Validated `https://secure.booking.com/...` URL with query parameter `isPrintView=1` enforced and hash removed. Fallback: `"N/A"`. |

## 2. Multi-Currency Normalization Rules
| Input Examples | Normalized `price` | Normalized `currency` |
|----------------|--------------------|-----------------------|
| `€ 245,50`, `245,50 €`, `€245.50`, `EUR 245.50` | `"245.50"` | `"EUR"` |
| `€ 1.250,50`, `1.250,50 €` | `"1250.50"` | `"EUR"` |
| `$1,250.00`, `US$ 1,250.00`, `USD 1250.00`, `1,250.00 $` | `"1250.00"` | `"USD"` |
| `£89.99`, `£ 89.99`, `GBP 89.99`, `89.99 £` | `"89.99"` | `"GBP"` |
| `CHF 420.00`, `CHF 1'250.50`, `420,00 CHF` | `"420.00"` / `"1250.50"` | `"CHF"` |
| Missing or unparseable price | `"N/A"` | `"N/A"` |

## 3. CSV Export Format Specification (V1.1 — Accounting & Expense Deduction Ready)
- **Encoding:** UTF-8 with BOM prefix (`\uFEFF`) for seamless Excel opening on Windows/macOS.
- **Delimiter & Regional Decimal Formatting:** User-selectable in popup (auto-detected from browser locale):
  - **US / Global — Comma (`,`)** with dot decimals (`58.74`, `0.00`)
  - **Europe / Italy — Semicolon (`;`)** with comma decimals (`58,74`, `0,00`) so EU/IT Excel parses numeric columns directly for `=SUM()` / `=SOMMA()` without date/thousands misformatting.
- **Line Ending:** CRLF (`\r\n`) per RFC 4180.
- **Exact Header Row (14 columns):**
  ```csv
  Confirmation_Number,Check_In,Check_Out,Nights,Hotel,City,Country,Status,Subtotal,Taxes_Fees,Total_Amount,Currency,Tax_Notes,Receipt_URL
  ```
- **Accounting Identity:** Whenever numeric pricing is available, `Subtotal + Taxes_Fees = Total_Amount`:
  - Excluded taxes (`+ € 12.00 city tax / taxes excluded`): added to base price (`Total_Amount = Subtotal + Taxes_Fees`).
  - Included taxes (`Includes € 18.00 city tax`): itemized cleanly without double counting (`Subtotal = Total_Amount - Taxes_Fees`).
  - Undisclosed taxes on archived summaries: `Taxes_Fees = 0.00`, `Subtotal = Total_Amount`, `Tax_Notes = "Not itemized by Booking.com"` (never fabricates VAT rates).
  - Cross-currency taxes: recorded in `Tax_Notes` without summing mismatched currencies.
- **Escaping Rules:**
  1. Convert `null` / `undefined` to `"N/A"`.
  2. Neutralize CSV formula injection on text fields: if the string begins with `=`, `+`, `-`, `@`, `|`, `\t`, `\r`, or `\n` (even after leading spaces), prefix with `'`.
  3. If the field contains the active delimiter (`,` or `;`), `"`, `\n`, or `\r`, wrap the entire field in double quotes `"` and escape every internal `"` as `""`.

### Example CSV Output (Comma)
```csv
\uFEFFConfirmation_Number,Check_In,Check_Out,Nights,Hotel,City,Country,Status,Subtotal,Taxes_Fees,Total_Amount,Currency,Tax_Notes,Receipt_URL
4189234567,2026-05-12,2026-05-15,3,"Grand Hotel ""Palace"", Spa",Milan,IT,Confirmed,1232.50,18.00,1250.50,EUR,Includes EUR 18.00 taxes/fees,https://secure.booking.com/mybooking.html?bn=4189234567&pincode=8842&isPrintView=1
9001122334,2022-12-19,2022-12-20,1,Nordic Valley Apartments & Rooms,Selfoss,IS,Completed,81.00,0.00,81.00,EUR,Not itemized by Booking.com,https://secure.booking.com/mybooking_archivedsummary.it.html?aid=304142&auth_key=mock&isPrintView=1
```

## 4. File Naming & Sanitization Convention

### Sanitization Pipeline (`sanitizeFilename`)
1. Replace illegal filesystem characters `/ \ : * ? " < > |` and ASCII control chars (`\x00-\x1F`, `\x7F`) with a single hyphen or remove them cleanly.
2. Collapse repeated whitespace/underscores/hyphens and trim leading/trailing dots, spaces, hyphens, and underscores.
3. Guard against Windows reserved filenames (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`) by prefixing `_`.
4. Cap individual filename segments (e.g., hotel max 60 chars, city max 30 chars) and total basename length (max 140 chars) for cross-platform path safety.
5. Fallback to `"unknown"` if sanitization leaves an empty string.

### Filename Templates
- **Receipt File:**
  ```text
  Booking_Receipt_<isoDateOrDate>_<SanitizedHotel>_<SanitizedCity>.<ext>
  ```
  - `<ext>`: `pdf` if HTTP `Content-Type` contains `application/pdf`, otherwise `html`.
  - Duplicate collisions in a batch append `_2`, `_3`, etc. before `.<ext>`.
  - Example: `Booking_Receipt_2026-05-12_Grand-Hotel-Milano_Milan.html`
- **CSV Export File:**
  ```text
  Booking_Trips_Export_<YYYY-MM-DD>.csv
  ```
  - Example: `Booking_Trips_Export_2026-12-22.csv`

## 5. Receipt Download Queue Result Schema
```json
{
  "total": 4,
  "succeeded": 3,
  "failed": 1,
  "cancelled": false,
  "sessionExpired": false,
  "errors": [
    {
      "id": "booking-4189234567",
      "hotel": "Grand Hotel Milano",
      "reason": "HTTP 429: Rate limited by Booking.com"
    }
  ]
}
```
