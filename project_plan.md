# Project Plan — Booking.com Receipt & CSV Exporter

## Phase 0 — Boilerplate Verification
- [x] Confirm architecture approach with user (**Pure Vanilla JS**, zero dependencies).

## Phase 1 — Architect Agent (Governance & Schema)
- [x] Create `project_goals.md` (MVP goals, business traveler persona, success criteria).
- [x] Create `project_rules.md` (coding rules, security/XSS ban, CWS compliance, anti-obfuscated-CSS rule).
- [x] Create `project_schema.md` (JSON contract, multi-currency rules, CSV BOM/escaping spec, filename naming).
- [x] Create `project_plan.md` (granular execution checklist).

## Phase 2 — Developer Agent (Modular Build)
- [x] Generate extension icons (`icons/icon16.png`, `icons/icon48.png`, `icons/icon128.png`).
- [x] Create `manifest.json` (Manifest V3, `activeTab` + `downloads`, `https://secure.booking.com/*`, content script on `https://secure.booking.com/mytrips*`, strict CSP).
- [x] Implement `content.js`:
  - [x] Structural booking link discovery (`a[href*="mybooking"]`) and booking key deduplication.
  - [x] Card container isolation without obfuscated CSS classes.
  - [x] Resilient extraction of `hotel`, `date`, `isoDate`, `city`, `price`, `currency`, and `receiptUrl` (`isPrintView=1`).
  - [x] Multi-currency parser (`€`, `$`, `£`, `CHF`, ISO codes, EU/US/Swiss formatting) with `"N/A"` fallbacks.
  - [x] Session-warning / sign-in page detection heuristic.
  - [x] `chrome.runtime.onMessage` handler for `SCAN_TRIPS` + CommonJS conditional exports for QA testing.
- [x] Implement `popup.html` & `popup.css`:
  - [x] Clean English white-card UI layout with clear visual hierarchy.
  - [x] Distinct states: loading, incompatible page, empty trips, session expired/error, trips list with selection, and download progress + summary.
- [x] Implement `popup.js`:
  - [x] Active tab URL check (`https://secure.booking.com/mytrips*`) and safe `tabs.sendMessage` handshaking (including tab reload workflow when content script is not yet injected).
  - [x] Safe DOM rendering (`createElement` + `textContent` only; zero `innerHTML`).
  - [x] Trip selection controls (Select All / Deselect All / individual toggles).
  - [x] RFC 4180 CSV generator with UTF-8 BOM (`\uFEFF`) and CSV formula-injection neutralization.
  - [x] Cross-platform filename sanitizer (`sanitizeFilename`) and unique filename builder.
  - [x] Sequential receipt download queue (`fetch(receiptUrl, { credentials: 'include' })`) with 400–600ms randomized delay, live progress bar, `AbortController` timeout/cancel, session-expiry detection, and per-item failure isolation.

## Phase 3 — Reviewer Agent (Security & CWS Compliance Audit)
- [x] Audit `manifest.json` for least-privilege permissions and MV3 CSP compliance.
- [x] Audit `content.js`, `popup.js`, `popup.html`, and `popup.css` for XSS vectors (`innerHTML`, inline scripts, unsafe URLs, CSV formula injection).
- [x] Verify zero obfuscated CSS class selectors anywhere in `content.js`.
- [x] Verify rate-limiting queue guarantees sequential execution, 400–600ms delay, post-redirect origin pinning, Blob revocation, and resilient error handling.
- [x] Remediate all HIGH (4), MEDIUM (7), and LOW (5) audit findings.

## Phase 4 — QA & Tester Agent (Automated Verification & Manual Checklist)
- [x] Create `/tests/mock-mytrips.html` (anonymized realistic Booking.com `mytrips` DOM covering `€`, `$`, `£`, `CHF`, missing fields, duplicate links, special characters in hotel names, strikethrough prices, and non-booking links).
- [x] Create `/tests/run-tests.js` (zero-dependency automated test runner executing production parsing, URL normalization, filename sanitization, CSV generation/BOM/escaping, and sequential rate-limited queue behavior).
- [x] Execute automated test suite and verify 100% pass rate (`15 / 15 passed`).
- [x] Produce final QA report (`tests/qa_report.md`) with test results and Chrome manual testing checklist.
