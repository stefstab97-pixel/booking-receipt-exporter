# Project Goals — Booking.com Receipt & CSV Exporter

## 1. Product Vision
**Booking.com Receipt & CSV Exporter** is a zero-dependency Chrome Extension (Manifest V3) built in pure Vanilla JavaScript that enables users to extract their trip history from `https://secure.booking.com/mytrips`, export clean accounting-ready CSV reports, and batch-download printable HTML/PDF receipts with built-in rate-limiting protection.

## 2. Target Audience
- **Primary Persona — Business Travelers:** Consultants, founders, sales representatives, and remote workers who book frequent hotels on Booking.com and submit monthly expense reports.
- **Secondary Persona — Finance & Operations Assistants:** Bookkeepers and executive assistants reconciling travel invoices in Excel, Google Sheets, Expensify, SAP Concur, or QuickBooks.

### Core User Pain Points Solved
1. Opening each booking manually to reach the print view (`isPrintView=1`) and saving receipts one by one.
2. Copy-pasting hotel names, dates, cities, and multi-currency totals into spreadsheets.
3. Fixing broken UTF-8 encoding (e.g., `€`, accented European city/hotel names) when opening CSV files in Microsoft Excel.
4. Dealing with broken filenames caused by special characters in hotel names (`Hotel / Spa: "Grand"`).

## 3. MVP Scope & Core Features
| ID | Capability | MVP Requirement |
|----|------------|-----------------|
| G1 | Resilient DOM Extraction | Extract `Date`, `Hotel`, `City`, `Price`, `Currency`, and printable `Receipt_URL` (`isPrintView=1`) from `https://secure.booking.com/mytrips*` using structural selectors only (no obfuscated CSS classes). |
| G2 | Multi-Currency Parsing | Accurately recognize and normalize amounts in `€` (`EUR`), `$` (`USD`), `£` (`GBP`), and `CHF`, handling both prefix/suffix placements and US/EU/Swiss number formatting. |
| G3 | Excel-Ready CSV Export | Export selected or all parsed trips to a `.csv` file with UTF-8 BOM (`\uFEFF`), RFC 4180 escaping, CSV formula-injection neutralization, and exact columns: `Date,Hotel,City,Price,Currency,Receipt_URL`. |
| G4 | Rate-Limited Receipt Batch Download | Download receipts sequentially via `fetch(receiptUrl, { credentials: 'include' })` with a 400–600ms delay between requests, sanitized filenames, live progress bar, cancel control, and per-item failure isolation. |
| G5 | Graceful Error & State Handling | Clear English UI states for loading, incompatible page (not on `mytrips`), empty results, expired Booking.com sessions, and partial download failures. |
| G6 | Privacy & CWS Readiness | 100% local execution, zero telemetry, zero remote code, strict least-privilege Manifest V3 permissions. |

## 4. Non-Goals (Out of Scope for MVP)
- Automated headless PDF rendering via third-party cloud APIs or external libraries.
- Background scraping across multiple paginated pages without user interaction.
- Direct OAuth integrations with external accounting software (Expensify, Xero, QuickBooks).
- User accounts, cloud storage, or analytics tracking.

## 5. Success Criteria (Definition of Done)
1. **Zero Dependencies:** Loads directly as an unpacked Chrome Manifest V3 extension without a build step (`manifest.json`, `content.js`, `popup.html`, `popup.css`, `popup.js`, `icons/`).
2. **Parsing Accuracy:** 100% pass rate on the `/tests` anonymized Booking.com DOM suite covering multi-currency prices (`€`, `$`, `£`, `CHF`), missing fields (`"N/A"` fallback), duplicate links per card, and `isPrintView=1` URL construction.
3. **Security & Compliance:** Passes Phase 3 Security & Chrome Web Store audit with zero high/medium issues (no `innerHTML` with external data, strict CSP, minimal permissions, URL host validation).
4. **Resilient Batch Export:** Sequential downloads respect the 400–600ms delay window, isolate individual HTTP/network failures without aborting the queue, and detect expired sessions cleanly.
5. **Spreadsheet Fidelity:** Generated CSV begins with `\uFEFF`, properly escapes commas/quotes/newlines, and opens cleanly in Excel with accented characters and currency values intact.
