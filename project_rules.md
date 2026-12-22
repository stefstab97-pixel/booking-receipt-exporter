# Project Rules — Engineering, Security & CWS Compliance

All code written for **Booking.com Receipt & CSV Exporter** MUST strictly follow these rules.

## 1. Architecture & Boilerplate Constraints
- **Pure Vanilla JavaScript (ES2020+):** Zero external runtime dependencies, zero bundlers, zero CDNs.
- **Strict Separation of Concerns:**
  - `manifest.json` — Extension metadata, MV3 permissions, content script registration, CSP.
  - `content.js` — Booking.com `mytrips` DOM parsing, normalization, and message listener (`SCAN_TRIPS`).
  - `popup.html` — Semantic static markup shell (no inline `<script>` or inline event attributes).
  - `popup.css` — Clean English white-card UI styling (no external fonts/stylesheets).
  - `popup.js` — Popup controller, DOM rendering via safe APIs, CSV builder, filename sanitizer, and sequential rate-limited download queue.
- **Testability Guard:** Pure functions in `content.js` and `popup.js` may be conditionally exported via `if (typeof module !== 'undefined' && module.exports)` so automated Node tests execute the exact production code without altering browser runtime behavior.

## 2. Resilient DOM Parsing Rules (CRITICAL)
- **STRICTLY FORBIDDEN:** Obfuscated, hashed, or build-generated CSS class selectors (e.g., `.b87e236937`, `.c82435a4b8`, `.e1eebb6a1e`, `[class*="b87e"]`).
- **ALLOWED SELECTORS ONLY:**
  - Structural URL/attribute selectors: `a[href*="mybooking"]`, `time[datetime]`, `img[alt]`, `address`.
  - Semantic HTML tags: `h2`, `h3`, `h4`, `article`, `li`, `section`, `main`, `del`, `s`.
  - DOM tree traversal (`parentElement`, `TreeWalker` / `childNodes` text nodes) and language-resilient regular expressions for dates and currencies.
- **Safe Fallbacks:** Any missing or unparseable field (`date`, `hotel`, `city`, `price`, `currency`, `receiptUrl`) MUST default to `"N/A"`. The parser must never throw an uncaught exception on malformed DOM nodes.
- **Deduplication:** Multiple `a[href*="mybooking"]` anchors pointing to the same booking (e.g., thumbnail link + title link + CTA button) MUST collapse into a single trip record.

## 3. Security & XSS Prevention Rules (CRITICAL)
- **Zero `innerHTML` with External/Dynamic Data:** `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, and `new Function` are **STRICTLY FORBIDDEN** across the entire codebase.
- **Safe DOM Construction Only:** Build all UI elements using `document.createElement`, `textContent`, `classList`, and safe `setAttribute` calls.
- **URL Validation & Origin Pinning:**
  - Every extracted `receiptUrl` MUST be parsed with `new URL(...)`, verified to use `https:` protocol, and strictly restricted to hostname `secure.booking.com` (matching `host_permissions`).
  - Reject `javascript:`, `data:`, `http:`, or third-party host URLs (fallback to `"N/A"`).
- **CSV Formula Injection Mitigation:**
  - Text fields starting with `=`, `+`, `-`, `@`, `\t`, or `\r` MUST be neutralized (prefixed with `'`) when serialized to CSV so Excel cannot execute injected formulas from untrusted hotel/city strings.
- **Blob Lifecycle Hygiene:** Every `URL.createObjectURL(blob)` created for CSV or receipt downloads MUST be revoked via `URL.revokeObjectURL(...)` after the download completes/starts or on error.

## 4. Chrome Web Store (CWS) & Manifest V3 Compliance
- **Principle of Least Privilege:**
  - `permissions`: `["activeTab", "downloads"]` ONLY. No `tabs`, no `cookies`, no `scripting`, no `<all_urls>`.
  - `host_permissions`: `["https://secure.booking.com/*"]` ONLY.
  - `content_scripts`: `matches: ["https://secure.booking.com/mytrips*"]` ONLY.
- **No Remote Code:** All JS/CSS/images must be packaged locally inside the extension directory.
- **Strict Content Security Policy:**
  - `extension_pages`: `"script-src 'self'; object-src 'none';"`
- **Minimal Data Exposure:** Never store user trip data in `localStorage` or `chrome.storage` unless explicitly required, and never transmit trip data to any server other than fetching the user's own printable receipts from `https://secure.booking.com/`.

## 5. Rate Limiting & Error Handling Rules
- **Sequential Queue Only:** Receipt downloads MUST run strictly one-by-one (`for ... of` with `await`), never via `Promise.all`.
- **Mandatory Delay Window:** Wait **400–600ms** (randomized jitter between 400ms and 600ms inclusive) between consecutive `fetch(receiptUrl, { credentials: 'include' })` requests to prevent HTTP 429 anti-bot throttling.
- **Error Isolation:**
  - Incompatible active tab (not matching `https://secure.booking.com/mytrips*`) -> Display a clear warning card with an action button to open `https://secure.booking.com/mytrips`.
  - Expired session (HTTP 401/403, redirect to sign-in/login page, or HTML login wall) -> Show a clear session-expired alert advising the user to sign in again.
  - Single receipt failure (HTTP 404, 429, 5xx, network timeout, invalid URL) -> Record the failure for that item, display it in the status summary, and **continue** processing the remaining items in the queue.

## 6. Code Style & UI Standards
- Use `'use strict';` in all JavaScript files.
- Clear `camelCase` identifiers, `UPPER_SNAKE_CASE` constants, JSDoc comments on exported functions, small single-responsibility functions.
- UI copy strictly in concise, professional **English** with accessible labels (`aria-live`, `role="progressbar"`, semantic buttons, high-contrast colors).
