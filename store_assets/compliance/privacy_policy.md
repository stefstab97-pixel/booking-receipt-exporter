# Privacy Policy — Receipt & Expense CSV Exporter for Booking.com

**Effective Date:** December 22, 2026  
**Last Updated:** December 22, 2026  
**Extension Name:** Receipt & Expense CSV Exporter for Booking.com

---

## 1. Overview & Core Privacy Commitment

**Receipt & Expense CSV Exporter for Booking.com** ("the Extension") is a browser utility designed to help travelers export their reservation history from `https://secure.booking.com/mytrips` into an Excel-ready CSV file and download printable reservation receipts to their own computer.

**Our core privacy principle is simple: 100% of data processing happens locally inside your browser. We do not collect, transmit, store, sell, or share any personal data.**

---

## 2. Non-Affiliation Notice

Receipt & Expense CSV Exporter for Booking.com is an independent productivity tool and is **not** affiliated with, endorsed by, sponsored by, or officially connected to Booking.com B.V. or Booking Holdings Inc. All trademarks and brand names belong to their respective owners.

---

## 3. Data Accessed Locally in Your Browser

The Extension only accesses webpage content when you actively open the Extension popup while visiting your own Booking.com My Trips page (`https://secure.booking.com/mytrips*`):

- **Reservation metadata displayed on your page:** Property/hotel name, stay dates, destination city, price, currency, and printable receipt URL (`isPrintView=1`).
- **Printable receipt documents:** When you click **Download Receipts**, the Extension fetches the printable receipt pages directly from `https://secure.booking.com/` using your browser's existing authenticated session (`credentials: "include"`) and saves them straight to your local Downloads folder.

---

## 4. Zero Collection, Storage, or External Transmission

- **No External Servers:** The Extension has no backend server and never sends your booking data, credentials, cookies, browsing history, or downloaded receipts to the developer or any third party.
- **No Persistent Storage:** Parsed reservation lists exist only temporarily in the popup's volatile memory while the popup window is open and are automatically cleared when the popup closes. The Extension does not write reservation data to `localStorage`, `chrome.storage`, or cookies.
- **No Analytics, Telemetry, or Advertising:** The Extension contains zero tracking pixels, zero analytics libraries, zero crash reporters, and zero third-party scripts or remote hosted code.
- **Strict Origin Pinning:** Network requests initiated by the Extension are strictly limited to `https://secure.booking.com/` booking receipt URLs over HTTPS. Off-origin redirects are automatically blocked and never saved.

---

## 5. Browser Permissions Explained

The Extension requests the minimum set of Chrome/Edge Manifest V3 permissions required for its single purpose:

| Permission | Purpose |
|---|---|
| `activeTab` | Checks whether your currently active tab is on `https://secure.booking.com/mytrips*` when you open the popup and communicates with the local content script to read visible bookings on demand. |
| `downloads` | Saves the locally generated `.csv` export and downloaded `.html`/`.pdf` receipt files directly to your computer's Downloads folder with sanitized filenames. |
| `host_permissions`: `https://secure.booking.com/*` | Injects the local parsing script exclusively on `https://secure.booking.com/mytrips*` and allows your browser to fetch printable receipts from `https://secure.booking.com/` sequentially with rate-limiting protection. |

---

## 6. Chrome Web Store & Microsoft Edge User Data Policy Compliance

The Extension's use and handling of information received from browser APIs strictly adheres to the **Chrome Web Store User Data Policy** (including the **Limited Use** requirements) and the **Microsoft Edge Add-ons Developer Policies**:

- User data is never sold or transferred to third parties.
- User data is never used for advertising, profiling, creditworthiness, lending, or any purpose unrelated to the Extension's single purpose of exporting your Booking.com trips and receipts locally.

---

## 7. Your Rights (GDPR / CCPA)

Because the developer never collects, receives, or retains any of your personal data, you maintain complete ownership and control of all exported CSV files and receipts on your own device. You may remove the Extension at any time via `chrome://extensions` or `edge://extensions`, leaving no data stored on any remote server.

---

## 8. Changes to This Privacy Policy

If future versions introduce optional features (such as licensing or cloud integrations), this Privacy Policy will be updated prior to release with a revised "Last Updated" date and clear notice on the store listing.

---

## 9. Contact

If you have questions or privacy inquiries regarding Receipt & Expense CSV Exporter for Booking.com, please contact:

- **Developer / Support Email:** `stef.stab97@gmail.com`
- **Project / Policy Page:** `https://stefstab97-pixel.github.io/booking-receipt-exporter/store_assets/compliance/privacy_policy.html`
