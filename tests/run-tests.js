'use strict';

/**
 * Zero-dependency Automated QA Test Suite for Booking.com Receipt & CSV Exporter
 * Run with: node tests/run-tests.js
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const contentModule = require(path.join(ROOT_DIR, 'content.js'));
const popupModule = require(path.join(ROOT_DIR, 'popup.js'));

// ============================================================
// Minimal Zero-Dependency HTML -> DOM Adapter for mock-mytrips.html
// Implements the structural DOM APIs used by content.js:
// nodeType, tagName, attributes, parentElement, childNodes, children,
// textContent, getAttribute, hasAttribute, contains, querySelector, querySelectorAll
// ============================================================
const VOID_ELEMENTS = new Set(['AREA', 'BASE', 'BR', 'COL', 'EMBED', 'HR', 'IMG', 'INPUT', 'LINK', 'META', 'PARAM', 'SOURCE', 'TRACK', 'WBR']);

function decodeHtmlEntities(str) {
  return str
    .replace(/&nbsp;/gi, '\u00A0')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

class MockTextNode {
  constructor(value, parent) {
    this.nodeType = 3;
    this.nodeValue = value;
    this.parentElement = parent;
    this.parentNode = parent;
  }
  get textContent() {
    return this.nodeValue;
  }
}

class MockElement {
  constructor(tagName, attrs, parent) {
    this.nodeType = 1;
    this.tagName = tagName.toUpperCase();
    this.attributes = attrs || Object.create(null);
    this.parentElement = parent || null;
    this.parentNode = parent || null;
    this.childNodes = [];
  }

  get children() {
    return this.childNodes.filter((n) => n.nodeType === 1);
  }

  get href() {
    return this.getAttribute('href') || '';
  }

  get textContent() {
    return this.childNodes.map((n) => n.textContent).join('');
  }

  getAttribute(name) {
    const key = String(name).toLowerCase();
    return Object.prototype.hasOwnProperty.call(this.attributes, key) ? this.attributes[key] : null;
  }

  hasAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attributes, String(name).toLowerCase());
  }

  contains(other) {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode || cur.parentElement;
    }
    return false;
  }

  matchesSingleSelector(sel) {
    const trimmed = sel.trim();
    // Attribute substring match: tag[attr*="val"]
    const attrContains = trimmed.match(/^([a-z0-9*]+)?\[([a-z0-9_-]+)\*="([^"]*)"\]$/i);
    if (attrContains) {
      const [, tag, attr, val] = attrContains;
      if (tag && tag !== '*' && this.tagName !== tag.toUpperCase()) return false;
      const attrVal = this.getAttribute(attr);
      return typeof attrVal === 'string' && attrVal.toLowerCase().includes(val.toLowerCase());
    }
    // Attribute exact match: tag[attr="val"]
    const attrExact = trimmed.match(/^([a-z0-9*]+)?\[([a-z0-9_-]+)="([^"]*)"\]$/i);
    if (attrExact) {
      const [, tag, attr, val] = attrExact;
      if (tag && tag !== '*' && this.tagName !== tag.toUpperCase()) return false;
      return this.getAttribute(attr) === val;
    }
    // Attribute presence: tag[attr]
    const attrPresent = trimmed.match(/^([a-z0-9*]+)?\[([a-z0-9_-]+)\]$/i);
    if (attrPresent) {
      const [, tag, attr] = attrPresent;
      if (tag && tag !== '*' && this.tagName !== tag.toUpperCase()) return false;
      return this.hasAttribute(attr);
    }
    // Plain tag selector
    if (/^[a-z0-9]+$/i.test(trimmed)) {
      return this.tagName === trimmed.toUpperCase();
    }
    throw new Error(`Unsupported selector in MockDOM (possible CSS class usage!): "${sel}"`);
  }

  querySelectorAll(selectorList) {
    const parts = selectorList.split(',').map((s) => s.trim()).filter(Boolean);
    const results = [];
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 1) {
          if (parts.some((sel) => child.matchesSingleSelector(sel))) {
            results.push(child);
          }
          walk(child);
        }
      }
    };
    walk(this);
    return results;
  }

  querySelector(selectorList) {
    return this.querySelectorAll(selectorList)[0] || null;
  }
}

function parseMockHtmlDocument(html, url = 'https://secure.booking.com/mytrips') {
  const root = new MockElement('#DOCUMENT', {}, null);
  root.nodeType = 9;
  const stack = [root];

  const stripped = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<!DOCTYPE[^>]*>/gi, '');
  const tokenRegex = /<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^<>]*?)?)\s*\/?>|([^<]+)/g;

  let match;
  while ((match = tokenRegex.exec(stripped)) !== null) {
    const [full, tagName, rawAttrs, textChunk] = match;
    const parent = stack[stack.length - 1];

    if (textChunk !== undefined) {
      const decoded = decodeHtmlEntities(textChunk);
      if (decoded.length > 0) {
        parent.childNodes.push(new MockTextNode(decoded, parent === root ? null : parent));
      }
      continue;
    }

    const isClosing = full.startsWith('</');
    const isSelfClosing = full.endsWith('/>') || VOID_ELEMENTS.has(tagName.toUpperCase());

    if (isClosing) {
      const upper = tagName.toUpperCase();
      for (let i = stack.length - 1; i >= 1; i -= 1) {
        if (stack[i].tagName === upper) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const attrs = Object.create(null);
    if (rawAttrs) {
      const attrRegex = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let am;
      while ((am = attrRegex.exec(rawAttrs)) !== null) {
        const key = am[1].toLowerCase();
        const val = am[2] !== undefined ? am[2] : am[3] !== undefined ? am[3] : am[4] !== undefined ? am[4] : '';
        attrs[key] = decodeHtmlEntities(val);
      }
    }

    const el = new MockElement(tagName, attrs, parent === root ? null : parent);
    parent.childNodes.push(el);
    if (!isSelfClosing) {
      stack.push(el);
    }
  }

  root.body = root.querySelector('body') || root;
  root.location = { href: url };
  return root;
}

// ============================================================
// Minimal Test Runner
// ============================================================
const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

// ------------------------------------------------------------
// Suite 1: Static Compliance, Manifest V3 & Security Verification
// ------------------------------------------------------------
test('1.1 manifest.json enforces MV3 least-privilege permissions, strict CSP, and valid icons', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['activeTab', 'downloads']);
  assert.deepEqual(manifest.host_permissions, ['https://secure.booking.com/*']);
  assert.equal(manifest.content_scripts.length, 1);
  assert.deepEqual(manifest.content_scripts[0].matches, ['https://secure.booking.com/mytrips*']);
  assert.deepEqual(manifest.content_scripts[0].js, ['content.js']);
  assert.equal(manifest.content_security_policy.extension_pages, "script-src 'self'; object-src 'none';");

  for (const size of ['16', '48', '128']) {
    const iconPath = path.join(ROOT_DIR, manifest.icons[size]);
    assert.ok(fs.existsSync(iconPath), `Missing icon file: ${manifest.icons[size]}`);
    const sig = fs.readFileSync(iconPath).subarray(0, 8);
    assert.deepEqual(Array.from(sig), [137, 80, 78, 71, 13, 10, 26, 10], `Invalid PNG header for ${iconPath}`);
  }
});

test('1.2 Zero forbidden XSS sinks or dynamic eval across production code', () => {
  const files = ['content.js', 'popup.js', 'popup.html'];
  const forbidden = [
    /\binnerHTML\b/,
    /\bouterHTML\b/,
    /\binsertAdjacentHTML\b/,
    /\bdocument\.write\b/,
    /\beval\s*\(/,
    /\bnew\s+Function\b/,
    /\bonclick\s*=/i,
    /\bonload\s*=/i
  ];
  for (const file of files) {
    const src = fs.readFileSync(path.join(ROOT_DIR, file), 'utf8');
    // Ignore JSDoc/comment mentions when scanning for executable sinks
    const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    for (const pattern of forbidden) {
      assert.equal(pattern.test(codeOnly), false, `Forbidden sink ${pattern} found in ${file}`);
    }
  }
});

test('1.3 content.js contains zero CSS class selectors', () => {
  const src = fs.readFileSync(path.join(ROOT_DIR, 'content.js'), 'utf8');
  const selectorCalls = src.match(/querySelector(?:All)?\s*\(\s*(['"`])([^'"`]+)\1\s*\)/g) || [];
  assert.ok(selectorCalls.length > 0, 'Expected structural querySelector calls');
  for (const call of selectorCalls) {
    assert.equal(/\.[a-z0-9_-]+/i.test(call), false, `CSS class selector forbidden: ${call}`);
    assert.equal(/class\s*\*?=/i.test(call), false, `Class attribute selector forbidden: ${call}`);
  }
});

// ------------------------------------------------------------
// Suite 2: Anonymized Mock Booking.com DOM Extraction
// ------------------------------------------------------------
test('2.1 Extracts all 7 trips accurately from mock-mytrips.html (including real archived summary card) and ignores malicious/noise links', () => {
  const html = fs.readFileSync(path.join(__dirname, 'mock-mytrips.html'), 'utf8');
  const doc = parseMockHtmlDocument(html, 'https://secure.booking.com/mytrips');
  const res = contentModule.extractTripsFromDocument(doc, 'https://secure.booking.com/mytrips');

  assert.equal(res.ok, true);
  assert.equal(res.sessionWarning, false);
  assert.equal(res.hasTripFolders, false);
  assert.equal(res.trips.length, 7, `Expected 7 trips, got ${res.trips.length}`);

  // Trip 1: EUR with space thousands, strikethrough ignored, included city tax itemized, duplicate links merged with pincode
  const t1 = res.trips[0];
  assert.equal(t1.id, 'booking-4189234567');
  assert.equal(t1.confirmationNumber, '4189234567');
  assert.equal(t1.hotel, 'Grand Hotel "Palace" / Spa: Milano');
  assert.equal(t1.date, '12 May 2026 - 15 May 2026');
  assert.equal(t1.checkIn, '2026-05-12');
  assert.equal(t1.checkOut, '2026-05-15');
  assert.equal(t1.nights, '3');
  assert.equal(t1.isoDate, '2026-05-12');
  assert.equal(t1.city, 'Milan');
  assert.equal(t1.subtotal, '1232.50');
  assert.equal(t1.taxesFees, '18.00');
  assert.equal(t1.totalAmount, '1250.50');
  assert.equal(t1.price, '1250.50');
  assert.equal(t1.currency, 'EUR');
  assert.match(t1.taxNotes, /Includes EUR 18\.00/);
  assert.equal(
    t1.receiptUrl,
    'https://secure.booking.com/mybooking.html?aid=304142&bn=4189234567&pincode=8842&isPrintView=1'
  );

  // Trip 2: USD with nested split spans, relative URL, <address> substring of hotel name
  const t2 = res.trips[1];
  assert.equal(t2.hotel, 'San Francisco Inn, Downtown');
  assert.equal(t2.date, 'May 20 - 23, 2026');
  assert.equal(t2.isoDate, '2026-05-20');
  assert.equal(t2.city, 'San Francisco');
  assert.equal(t2.price, '1480.00');
  assert.equal(t2.currency, 'USD');
  assert.equal(
    t2.receiptUrl,
    'https://secure.booking.com/mybooking.html?aid=304142&bn=5510928374&pincode=1209&isPrintView=1'
  );

  // Trip 3: GBP with <time>, <button> excluded, combined status excluded, isPrintView=0 -> 1
  const t3 = res.trips[2];
  assert.equal(t3.hotel, 'The Kensington Arms');
  assert.equal(t3.date, '4 Jul 2026 - 6 Jul 2026');
  assert.equal(t3.isoDate, '2026-07-04');
  assert.equal(t3.city, 'London');
  assert.equal(t3.price, '389.95');
  assert.equal(t3.currency, 'GBP');
  assert.equal(
    t3.receiptUrl,
    'https://secure.booking.com/mybooking.en-gb.html?bn=6620192837&isPrintView=1'
  );

  // Trip 4: CHF with Swiss apostrophe thousands & German ordinal date
  const t4 = res.trips[3];
  assert.equal(t4.hotel, 'Alpenblick Boutique Hotel');
  assert.equal(t4.date, '12. Mai 2026 - 15. Mai 2026');
  assert.equal(t4.isoDate, '2026-05-12');
  assert.equal(t4.city, 'Zürich');
  assert.equal(t4.price, '1290.50');
  assert.equal(t4.currency, 'CHF');
  assert.equal(t4.receiptUrl, 'https://secure.booking.com/mybooking.html?bn=7731049281&isPrintView=1');

  // Trip 5: Missing city & price -> safe "N/A" fallbacks, ISO date preserved cleanly
  const t5 = res.trips[4];
  assert.equal(t5.hotel, 'Airport Transit Pod');
  assert.equal(t5.date, '2026-09-10 - 2026-09-11');
  assert.equal(t5.isoDate, '2026-09-10');
  assert.equal(t5.city, 'N/A');
  assert.equal(t5.price, 'N/A');
  assert.equal(t5.currency, 'N/A');
  assert.equal(t5.receiptUrl, 'https://secure.booking.com/mybooking.html?bn=8842109384&isPrintView=1');

  // Trip 6: Cross-year French date, suffix EUR preferred over approx USD, sibling <h2> isolated
  const t6 = res.trips[5];
  assert.equal(t6.hotel, 'Hôtel de la Paix');
  assert.equal(t6.date, '30 déc. - 2 janv. 2026');
  assert.equal(t6.isoDate, '2025-12-30');
  assert.equal(t6.city, 'Paris');
  assert.equal(t6.price, '245.50');
  assert.equal(t6.currency, 'EUR');
  assert.equal(t6.receiptUrl, 'https://secure.booking.com/mybooking.html?bn=9953210495&isPrintView=1');

  // Trip 7: Real-world Booking.com archived summary card wrapped inside <a> (mybooking_archivedsummary.it.html)
  const t7 = res.trips[6];
  assert.equal(t7.bookingNumber, 'N/A');
  assert.equal(t7.hotel, 'Nordic Valley Apartments & Rooms');
  assert.equal(t7.date, '19 dic 2022 - 20 dic 2022');
  assert.equal(t7.isoDate, '2022-12-19');
  assert.equal(t7.city, 'Selfoss');
  assert.equal(t7.price, '81.00');
  assert.equal(t7.currency, 'EUR');
  assert.equal(
    t7.receiptUrl,
    'https://secure.booking.com/mybooking_archivedsummary.it.html?label=mock-label&sid=mock-sid&aid=304142&auth_key=mock-auth-key&isPrintView=1'
  );
  assert.equal(popupModule.isValidReceiptUrl(t7.receiptUrl), true);
});

test('2.2 Extracts standalone single archived booking on real ?tid=...&tab=bookings page layout (ignoring section header "Prenotazioni")', () => {
  const singleTripHtml = `
    <!DOCTYPE html>
    <html lang="it">
    <body>
      <main>
        <h1>Selfoss</h1>
        <div>
          <div>Prenotazioni</div>
          <div>
            <a href="https://secure.booking.com/mybooking_archivedsummary.it.html?label=mock-label&amp;sid=mock-sid&amp;aid=304142&amp;auth_key=mock-auth-key&amp;isPrintView=1" target="_blank">
              <div>
                <div>
                  <div>
                    <div><picture><img alt="Nordic Valley Apartments &amp; Rooms"></picture></div>
                    <div>
                      <h3>Nordic Valley Apartments &amp; Rooms</h3>
                      <div><span>19 dic 2022 - 20 dic 2022</span><span>Selfoss</span></div>
                      <div>Completata</div>
                    </div>
                    <div><div>€&nbsp;81</div></div>
                  </div>
                </div>
              </div>
            </a>
          </div>
        </div>
      </main>
    </body>
    </html>
  `;
  const pageUrl = 'https://secure.booking.com/mytrips.it.html?label=mock-label&tid=mock-tid&tab=bookings';
  const doc = parseMockHtmlDocument(singleTripHtml, pageUrl);
  const res = contentModule.extractTripsFromDocument(doc, pageUrl);

  assert.equal(res.ok, true);
  assert.equal(res.sessionWarning, false);
  assert.equal(res.hasTripFolders, false);
  assert.equal(res.trips.length, 1);
  assert.equal(res.trips[0].hotel, 'Nordic Valley Apartments & Rooms');
  assert.equal(res.trips[0].date, '19 dic 2022 - 20 dic 2022');
  assert.equal(res.trips[0].checkIn, '2022-12-19');
  assert.equal(res.trips[0].checkOut, '2022-12-20');
  assert.equal(res.trips[0].isoDate, '2022-12-19');
  assert.equal(res.trips[0].city, 'Selfoss');
  assert.equal(res.trips[0].status, 'Completed');
  assert.equal(res.trips[0].price, '81.00');
  assert.equal(res.trips[0].amount, '81.00');
  assert.equal(res.trips[0].currency, 'EUR');
  assert.equal(popupModule.isValidReceiptUrl(res.trips[0].receiptUrl), true);
});

test('2.3 Extracts ordinal date "1º giu 2022 - 2 giu 2022" and city "Sasso di Castalda" while ignoring "Prenotazioni"/"Bookings"/"Reservations" headers', () => {
  const realVariantHtml = `
    <!DOCTYPE html>
    <html lang="it">
    <body>
      <main>
        <section>
          <div>Prenotazioni</div>
          <div>Bookings</div>
          <div>Reservations</div>
          <div>
            <div>Prenotazioni</div>
            <h3>B&amp;B Il Borgo Antico</h3>
            <div><span>1º giu 2022 - 2 giu 2022</span><span>Sasso di Castalda</span></div>
            <div>Completata</div>
            <div>€&nbsp;65</div>
            <a href="https://secure.booking.com/mybooking_archivedsummary.it.html?aid=304142&amp;auth_key=mock-2&amp;isPrintView=1">Vedi prenotazione</a>
          </div>
        </section>
      </main>
    </body>
    </html>
  `;
  const pageUrl = 'https://secure.booking.com/mytrips.it.html?tid=mock-2&tab=bookings';
  const doc = parseMockHtmlDocument(realVariantHtml, pageUrl);
  const res = contentModule.extractTripsFromDocument(doc, pageUrl);

  assert.equal(res.trips.length, 1);
  assert.equal(res.trips[0].hotel, 'B&B Il Borgo Antico');
  assert.equal(res.trips[0].date, '1º giu 2022 - 2 giu 2022');
  assert.equal(res.trips[0].checkIn, '2022-06-01');
  assert.equal(res.trips[0].checkOut, '2022-06-02');
  assert.equal(res.trips[0].isoDate, '2022-06-01');
  assert.equal(res.trips[0].city, 'Sasso di Castalda');
  assert.equal(res.trips[0].status, 'Completed');
  assert.equal(res.trips[0].amount, '65.00');
  assert.equal(res.trips[0].currency, 'EUR');
});

// ------------------------------------------------------------
// Suite 3: Multi-Currency, Date, URL Pinning & Session Edge Cases
// ------------------------------------------------------------
test('3.1 Multi-currency parser handles €, $, £, CHF, US$, EU/US/Swiss formats and precedence', () => {
  assert.deepEqual(contentModule.parsePriceAndCurrency('€ 1 250,50'), { price: '1250.50', currency: 'EUR' });
  assert.deepEqual(contentModule.parsePriceAndCurrency('€ 1\u00A0250,50'), { price: '1250.50', currency: 'EUR' });
  assert.deepEqual(contentModule.parsePriceAndCurrency('1 250,50 €'), { price: '1250.50', currency: 'EUR' });
  assert.deepEqual(contentModule.parsePriceAndCurrency('1.250,50 €'), { price: '1250.50', currency: 'EUR' });
  assert.deepEqual(contentModule.parsePriceAndCurrency('$1,250.00'), { price: '1250.00', currency: 'USD' });
  assert.deepEqual(contentModule.parsePriceAndCurrency('1,250.00 US$'), { price: '1250.00', currency: 'USD' });
  assert.deepEqual(contentModule.parsePriceAndCurrency('£89.99'), { price: '89.99', currency: 'GBP' });
  assert.deepEqual(contentModule.parsePriceAndCurrency('CHF 420.-'), { price: '420.00', currency: 'CHF' });
  assert.deepEqual(contentModule.parsePriceAndCurrency("CHF 1'250.50"), { price: '1250.50', currency: 'CHF' });
  assert.deepEqual(contentModule.parsePriceAndCurrency('CHF 1 250.00'), { price: '1250.00', currency: 'CHF' });
  assert.deepEqual(contentModule.parsePriceAndCurrency('245,50 € (approx. $265)'), { price: '245.50', currency: 'EUR' });
  assert.deepEqual(contentModule.parsePriceAndCurrency('2026 250 €'), { price: '250.00', currency: 'EUR' });
  assert.equal(contentModule.parsePriceAndCurrency('No price listed'), null);
});

test('3.2 Date parser preserves ISO hyphens, handles ordinal/localized/cross-year ranges, and rejects invalid dates', () => {
  assert.equal(contentModule.matchDateText('2026-05-12'), '2026-05-12');
  assert.equal(contentModule.parseIsoStartDate('2026-05-12'), '2026-05-12');
  assert.equal(contentModule.matchDateText('2026-05-12 - 2026-05-15'), '2026-05-12 - 2026-05-15');
  assert.equal(contentModule.parseIsoStartDate('2026-05-12 - 2026-05-15'), '2026-05-12');
  assert.equal(contentModule.parseIsoStartDate('30 Dec - 2 Jan 2026'), '2025-12-30');
  assert.equal(contentModule.parseIsoStartDate('12. Januar 2026'), '2026-01-12');
  assert.equal(contentModule.parseIsoStartDate('31 Feb 2026'), 'unknown-date');

  // Ordinal suffixes: º, °, st, nd, rd, th, er
  assert.equal(contentModule.matchDateText('1º giu 2022 - 2 giu 2022'), '1º giu 2022 - 2 giu 2022');
  assert.equal(contentModule.parseIsoStartDate('1º giu 2022 - 2 giu 2022'), '2022-06-01');
  assert.equal(contentModule.matchDateText('1° giu 2022 - 2 giu 2022'), '1° giu 2022 - 2 giu 2022');
  assert.equal(contentModule.parseIsoStartDate('1° giu 2022 - 2 giu 2022'), '2022-06-01');
  assert.equal(contentModule.matchDateText('1st May 2026 - 4th May 2026'), '1st May 2026 - 4th May 2026');
  assert.equal(contentModule.parseIsoStartDate('1st May 2026 - 4th May 2026'), '2026-05-01');
  assert.equal(contentModule.matchDateText('2nd - 3rd Jun 2026'), '2nd - 3rd Jun 2026');
  assert.equal(contentModule.parseIsoStartDate('2nd - 3rd Jun 2026'), '2026-06-02');
  assert.equal(contentModule.matchDateText('May 1st - 4th, 2026'), 'May 1st - 4th, 2026');
  assert.equal(contentModule.parseIsoStartDate('May 1st - 4th, 2026'), '2026-05-01');
  assert.equal(contentModule.matchDateText('May 1st, 2026 - May 3rd, 2026'), 'May 1st, 2026 - May 3rd, 2026');
  assert.equal(contentModule.parseIsoStartDate('May 1st, 2026 - May 3rd, 2026'), '2026-05-01');
  assert.equal(contentModule.parseIsoStartDate('31st Dec - 2nd Jan 2026'), '2025-12-31');
  assert.equal(contentModule.matchDateText('1er janv. 2026 - 3 janv. 2026'), '1er janv. 2026 - 3 janv. 2026');
  assert.equal(contentModule.parseIsoStartDate('1er janv. 2026 - 3 janv. 2026'), '2026-01-01');

  // V1.1 split ISO Check_In / Check_Out ranges
  assert.deepEqual(contentModule.parseIsoDateRange('1º giu 2022 - 2 giu 2022'), { checkIn: '2022-06-01', checkOut: '2022-06-02' });
  assert.deepEqual(contentModule.parseIsoDateRange('1st May 2026 - 4th May 2026'), { checkIn: '2026-05-01', checkOut: '2026-05-04' });
  assert.deepEqual(contentModule.parseIsoDateRange('May 20 - 23, 2026'), { checkIn: '2026-05-20', checkOut: '2026-05-23' });
  assert.deepEqual(contentModule.parseIsoDateRange('30 déc. - 2 janv. 2026'), { checkIn: '2025-12-30', checkOut: '2026-01-02' });
  assert.deepEqual(contentModule.parseIsoDateRange('2026-09-10 - 2026-09-11'), { checkIn: '2026-09-10', checkOut: '2026-09-11' });
  assert.deepEqual(contentModule.parseIsoDateRange('2nd - 3rd Jun 2026'), { checkIn: '2026-06-02', checkOut: '2026-06-03' });
  assert.deepEqual(contentModule.parseIsoDateRange('12 May 2026'), { checkIn: '2026-05-12', checkOut: 'N/A' });
  assert.deepEqual(contentModule.parseIsoDateRange('31 Feb 2026'), { checkIn: 'N/A', checkOut: 'N/A' });
});

test('3.3 URL validators strictly pin to https://secure.booking.com with default port and no userinfo', () => {
  assert.equal(
    contentModule.normalizeReceiptUrl('/mybooking.html?bn=123#section'),
    'https://secure.booking.com/mybooking.html?bn=123&isPrintView=1'
  );
  assert.equal(
    contentModule.normalizeReceiptUrl(
      'https://secure.booking.com/mybooking_archivedsummary.it.html?aid=304142&auth_key=mock-key'
    ),
    'https://secure.booking.com/mybooking_archivedsummary.it.html?aid=304142&auth_key=mock-key&isPrintView=1'
  );
  assert.equal(
    popupModule.isValidReceiptUrl(
      'https://secure.booking.com/mybooking_archivedsummary.it.html?aid=304142&auth_key=mock-key&isPrintView=1'
    ),
    true
  );
  assert.equal(contentModule.normalizeReceiptUrl('http://secure.booking.com/mybooking.html?bn=123'), 'N/A');
  assert.equal(contentModule.normalizeReceiptUrl('https://secure.booking.com:8443/mybooking.html?bn=123'), 'N/A');
  assert.equal(contentModule.normalizeReceiptUrl('https://evil@secure.booking.com/mybooking.html?bn=123'), 'N/A');
  assert.equal(contentModule.normalizeReceiptUrl('https://evil.com/mybooking.html?bn=123'), 'N/A');
  assert.equal(contentModule.normalizeReceiptUrl('javascript:alert(1)'), 'N/A');
  assert.equal(contentModule.normalizeReceiptUrl('https://secure.booking.com/help/about-mybooking'), 'N/A');

  assert.equal(popupModule.isMyTripsUrl('https://secure.booking.com/mytrips'), true);
  assert.equal(popupModule.isMyTripsUrl('https://secure.booking.com/mytrips.html?lang=en-gb'), true);
  assert.equal(popupModule.isMyTripsUrl('https://secure.booking.com:8443/mytrips'), false);
  assert.equal(popupModule.isMyTripsUrl('https://www.booking.com/mytrips'), false);
  assert.equal(popupModule.isMyTripsUrl('https://google.com'), false);
});

test('3.4 Session warning triggers on logged-out DOM and folder view triggers on trip_history overview', () => {
  const loggedOutDoc = parseMockHtmlDocument(
    '<html><body><form><input type="password" name="pw"></form><p>Sign in or create an account</p></body></html>'
  );
  const res = contentModule.extractTripsFromDocument(loggedOutDoc, 'https://secure.booking.com/mytrips');
  assert.equal(res.trips.length, 0);
  assert.equal(res.sessionWarning, true);

  const folderDoc = parseMockHtmlDocument(
    '<html><body><main><a href="/mytrips.it.html?tid=mock-1&amp;tab=bookings"><h3>Selfoss</h3><span>19 dic 2022 - 20 dic 2022</span></a></main></body></html>',
    'https://secure.booking.com/mytrips.it.html?view=trip_history'
  );
  const resFolder = contentModule.extractTripsFromDocument(
    folderDoc,
    'https://secure.booking.com/mytrips.it.html?view=trip_history'
  );
  assert.equal(resFolder.trips.length, 0);
  assert.equal(resFolder.hasTripFolders, true);
  assert.equal(resFolder.tripFolders.length, 1);
  assert.equal(resFolder.tripFolders[0].label, 'Selfoss');
  assert.equal(resFolder.tripFolders[0].tid, 'mock-1');
  assert.equal(resFolder.tripFolders[0].url, 'https://secure.booking.com/mytrips.it.html?tid=mock-1&tab=bookings');
});

// ------------------------------------------------------------
// Suite 4: Filename Sanitization & Unique Naming
// ------------------------------------------------------------
test('4.1 sanitizeFilename strips all illegal chars (/ \\ : * ? " < > |), "..", BiDi RLO, and reserved OS names', () => {
  const dirty = 'Grand/Hotel\\Suite: *Best*? "VIP" <Spa>|Milano\x00\x1F';
  const clean = popupModule.sanitizeFilename(dirty);
  assert.equal(/[\/\\:*?"<>|\x00-\x1F\x7F]/.test(clean), false, `Illegal char remained: ${clean}`);
  assert.equal(clean, 'Grand-Hotel-Suite-Best-VIP-Spa-Milano');

  // Windows reserved device names (with and without extension)
  assert.equal(popupModule.sanitizeFilename('CON'), '_CON');
  assert.equal(popupModule.sanitizeFilename('CON.html'), '_CON.html');
  assert.equal(popupModule.sanitizeFilename('nul'), '_nul');
  assert.equal(popupModule.sanitizeFilename('COM1.txt'), '_COM1.txt');

  // Path traversal & BiDi RLO spoofing
  const traversal = popupModule.sanitizeFilename('../../etc/passwd');
  assert.equal(traversal.includes('..'), false);
  assert.equal(traversal.includes('/'), false);

  const bidi = popupModule.sanitizeFilename('Hotel\u202Egpj.exe');
  assert.equal(bidi.includes('\u202E'), false);

  // Surrogate pair safe truncation
  const emojiHotel = '🏨'.repeat(20);
  const truncated = popupModule.sanitizeFilename(emojiHotel, 5);
  assert.equal(Array.from(truncated).length, 5);
  assert.equal(/[\uD800-\uDFFF]/.test(truncated.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')), false);

  // Empty fallback
  assert.equal(popupModule.sanitizeFilename('***///???'), 'unknown');
});

test('4.2 buildReceiptFilename produces schema-compliant unique filenames', () => {
  const used = new Set();
  const trip = {
    isoDate: '2026-05-12',
    date: '12 May 2026 - 15 May 2026',
    hotel: 'Grand Hotel "Palace" / Spa: Milano',
    city: 'Milan'
  };
  const f1 = popupModule.buildReceiptFilename(trip, 'html', used);
  const f2 = popupModule.buildReceiptFilename(trip, 'html', used);
  const f3 = popupModule.buildReceiptFilename(trip, 'pdf', used);

  assert.equal(f1, 'Booking_Receipt_2026-05-12_Grand-Hotel-Palace-Spa-Milano_Milan.html');
  assert.equal(f2, 'Booking_Receipt_2026-05-12_Grand-Hotel-Palace-Spa-Milano_Milan_2.html');
  assert.equal(f3, 'Booking_Receipt_2026-05-12_Grand-Hotel-Palace-Spa-Milano_Milan.pdf');
  assert.equal(/[\/\\:*?"<>|]/.test(f1), false);
});

// ------------------------------------------------------------
// Suite 5: CSV Generation, BOM UTF-8, Escaping & Formula Neutralization
// ------------------------------------------------------------
test('5.1 buildCsvContent emits UTF-8 BOM, 14-column accounting ISO headers, RFC 4180 escaping, and formula neutralization', () => {
  const csv = popupModule.buildCsvContent([
    {
      confirmationNumber: '4189234567',
      checkIn: '2026-05-12',
      checkOut: '2026-05-15',
      nights: '3',
      hotel: 'Grand Hotel "Palace", Spa',
      city: 'Milan',
      country: 'IT',
      status: 'Confirmed',
      subtotal: '1232.50',
      taxesFees: '18.00',
      totalAmount: '1250.50',
      currency: 'EUR',
      taxNotes: 'Includes EUR 18.00 taxes/fees',
      receiptUrl: 'https://secure.booking.com/mybooking.html?bn=1&isPrintView=1'
    },
    {
      confirmationNumber: 'N/A',
      checkIn: '2026-06-01',
      checkOut: '2026-06-02',
      hotel: '=CMD|\' /C calc\'!A0',
      city: ' =SUM(A1:A2)',
      status: 'Completed',
      amount: 0,
      currency: 'CHF',
      receiptUrl: 'https://secure.booking.com/mybooking.html?bn=2&isPrintView=1'
    },
    {
      checkIn: null,
      checkOut: undefined,
      hotel: 'Line1\nLine2',
      city: '|pipe-inject',
      status: '',
      amount: undefined,
      currency: '',
      receiptUrl: 'N/A'
    }
  ]);

  assert.equal(csv.charCodeAt(0), 0xFEFF, 'CSV must begin with UTF-8 BOM (\\uFEFF)');
  const withoutBom = csv.slice(1);
  assert.ok(withoutBom.includes('\r\n'), 'CSV must use CRLF line endings');

  const lines = withoutBom.split('\r\n');
  assert.equal(
    lines[0],
    'Confirmation_Number,Check_In,Check_Out,Nights,Hotel,City,Country,Status,Subtotal,Taxes_Fees,Total_Amount,Currency,Tax_Notes,Receipt_URL'
  );
  assert.equal(
    lines[1],
    '4189234567,2026-05-12,2026-05-15,3,"Grand Hotel ""Palace"", Spa",Milan,IT,Confirmed,1232.50,18.00,1250.50,EUR,Includes EUR 18.00 taxes/fees,https://secure.booking.com/mybooking.html?bn=1&isPrintView=1'
  );
  // Formula injections neutralized, Nights auto-derived (1), and numeric 0 preserved
  assert.equal(
    lines[2],
    "N/A,2026-06-01,2026-06-02,1,'=CMD|' /C calc'!A0,' =SUM(A1:A2),N/A,Completed,0,0.00,0,CHF,Not itemized by Booking.com,https://secure.booking.com/mybooking.html?bn=2&isPrintView=1"
  );
  // Newline inside field properly quoted, pipe neutralized, null/undefined -> N/A
  assert.ok(withoutBom.includes('N/A,N/A,N/A,N/A,"Line1\nLine2",\'|pipe-inject,N/A,N/A,N/A,N/A,N/A,N/A,N/A,N/A'));
});

test('5.2 escapeCsvField converts null/undefined to N/A and keeps formula neutralization enabled by default', () => {
  assert.equal(popupModule.escapeCsvField(null), 'N/A');
  assert.equal(popupModule.escapeCsvField(undefined), 'N/A');
  assert.equal(popupModule.escapeCsvField('=1+1', {}), "'=1+1");
  assert.equal(popupModule.escapeCsvField('\n=1+1'), '"\'\n=1+1"');
  assert.equal(popupModule.escapeCsvField(' +2+2'), "' +2+2");
});

test('5.3 buildCsvContent supports Semicolon (;) delimiter with EU/IT comma decimals (61,00;4,00;65,00) and UTF-8 BOM', () => {
  const csv = popupModule.buildCsvContent(
    [
      {
        confirmationNumber: '9001122334',
        checkIn: '2022-06-01',
        checkOut: '2022-06-02',
        hotel: 'Hotel A; "Suite", Wing',
        city: 'Sasso di Castalda',
        country: 'IT',
        status: 'Completed',
        subtotal: '61.00',
        taxesFees: '4.00',
        totalAmount: '65.00',
        currency: 'EUR',
        taxNotes: 'Excluded taxes added (+EUR 4.00)',
        receiptUrl: 'https://secure.booking.com/mybooking_archivedsummary.it.html?aid=304142&auth_key=mock&isPrintView=1'
      }
    ],
    { delimiter: ';' }
  );

  assert.equal(csv.charCodeAt(0), 0xFEFF, 'Semicolon CSV must begin with UTF-8 BOM');
  const lines = csv.slice(1).split('\r\n');
  assert.equal(
    lines[0],
    'Confirmation_Number;Check_In;Check_Out;Nights;Hotel;City;Country;Status;Subtotal;Taxes_Fees;Total_Amount;Currency;Tax_Notes;Receipt_URL'
  );
  assert.equal(
    lines[1],
    '9001122334;2022-06-01;2022-06-02;1;"Hotel A; ""Suite"", Wing";Sasso di Castalda;IT;Completed;61,00;4,00;65,00;EUR;Excluded taxes added (+EUR 4.00);https://secure.booking.com/mybooking_archivedsummary.it.html?aid=304142&auth_key=mock&isPrintView=1'
  );
});

test('5.4 Locale auto-detection selects ";" for EU/IT locales and "," for US/UK/CH, and formatSelectionTotal computes sums', () => {
  assert.equal(popupModule.detectDefaultCsvDelimiter('it-IT'), ';');
  assert.equal(popupModule.detectDefaultCsvDelimiter('de-DE'), ';');
  assert.equal(popupModule.detectDefaultCsvDelimiter('fr-FR'), ';');
  assert.equal(popupModule.detectDefaultCsvDelimiter('en-US'), ',');
  assert.equal(popupModule.detectDefaultCsvDelimiter('en-GB'), ',');
  assert.equal(popupModule.detectDefaultCsvDelimiter('de-CH'), ',');

  assert.equal(
    popupModule.formatSelectionTotal([
      { totalAmount: '81.00', currency: 'EUR' },
      { totalAmount: '58.74', currency: 'EUR' }
    ]),
    'EUR 139.74'
  );
  assert.equal(
    popupModule.formatSelectionTotal([
      { totalAmount: '81.00', currency: 'EUR' },
      { totalAmount: '120.00', currency: 'USD' }
    ]),
    'multi-currency'
  );
});

// ------------------------------------------------------------
// Suite 6: Sequential Rate-Limited Receipt Download Queue
// ------------------------------------------------------------
test('6.1 Sequential queue enforces 400-600ms delay, credentials:include, PDF/HTML handling, and failure isolation', async () => {
  const sampleTrips = [
    {
      id: 'b1',
      isoDate: '2026-05-12',
      hotel: 'Hotel Alpha',
      city: 'Milan',
      receiptUrl: 'https://secure.booking.com/mybooking.html?bn=1&isPrintView=1'
    },
    {
      id: 'b2',
      isoDate: '2026-05-13',
      hotel: 'Hotel Invalid URL',
      city: 'Rome',
      receiptUrl: 'N/A'
    },
    {
      id: 'b3',
      isoDate: '2026-05-14',
      hotel: 'Hotel Rate Limited',
      city: 'London',
      receiptUrl: 'https://secure.booking.com/mybooking.html?bn=3&isPrintView=1'
    },
    {
      id: 'b4',
      isoDate: '2026-05-15',
      hotel: 'Hotel PDF Receipt',
      city: 'Zurich',
      receiptUrl: 'https://secure.booking.com/mybooking.html?bn=4&isPrintView=1'
    }
  ];

  const events = [];
  const recordedDelays = [];
  const savedFiles = [];
  let inFlight = 0;
  let maxConcurrent = 0;

  const mockFetch = async (url, init) => {
    assert.equal(init.credentials, 'include', 'Must pass credentials: include');
    inFlight += 1;
    maxConcurrent = Math.max(maxConcurrent, inFlight);
    events.push(`fetch:${url}`);

    await Promise.resolve();
    inFlight -= 1;

    if (url.includes('bn=3')) {
      return { ok: false, status: 429, url, headers: { get: () => 'text/html' } };
    }
    if (url.includes('bn=4')) {
      return {
        ok: true,
        status: 200,
        url,
        headers: { get: () => 'application/pdf' },
        arrayBuffer: async () => new ArrayBuffer(16)
      };
    }
    return {
      ok: true,
      status: 200,
      url,
      headers: { get: () => 'text/html; charset=utf-8' },
      text: async () => '<html><body><h1>Booking Confirmation</h1></body></html>'
    };
  };

  const mockDelay = async (ms) => {
    recordedDelays.push(ms);
    events.push(`delay:${ms}`);
  };

  const mockSave = async (_content, filename, mimeType) => {
    savedFiles.push({ filename, mimeType });
  };

  const result = await popupModule.downloadReceiptsSequentially(sampleTrips, {
    fetchImpl: mockFetch,
    saveFileImpl: mockSave,
    delayImpl: mockDelay
  });

  assert.equal(maxConcurrent, 1, 'Downloads must never run concurrently');
  // 3 network calls (b1, b3, b4) -> exactly 2 delays between them (invalid URL b2 does not trigger wasted delay)
  assert.equal(recordedDelays.length, 2, `Expected 2 delays, got ${recordedDelays.length}`);
  for (const ms of recordedDelays) {
    assert.ok(ms >= 400 && ms <= 600, `Delay ${ms}ms outside [400, 600] window`);
  }

  assert.equal(result.total, 4);
  assert.equal(result.succeeded, 2);
  assert.equal(result.failed, 2);
  assert.equal(result.sessionExpired, false);
  assert.equal(result.cancelled, false);
  assert.equal(savedFiles[0].filename, 'Booking_Receipt_2026-05-12_Hotel-Alpha_Milan.html');
  assert.equal(savedFiles[1].filename, 'Booking_Receipt_2026-05-15_Hotel-PDF-Receipt_Zurich.pdf');
});

test('6.2 Detects expired sessions (401, login HTML after 20KB <head>, and CORS opaqueredirect probe)', async () => {
  const trip = {
    id: 'b1',
    isoDate: '2026-05-12',
    hotel: 'Hotel One',
    city: 'Milan',
    receiptUrl: 'https://secure.booking.com/mybooking.html?bn=1&isPrintView=1'
  };
  const trip2 = { ...trip, id: 'b2', hotel: 'Hotel Two' };

  // Case A: Large <head> (>20KB) before login wall body
  const largeHead = '<head><style>' + 'a{color:red}'.repeat(2000) + '</style></head>';
  const loginHtml = `<!DOCTYPE html><html>${largeHead}<body><h1>Sign in or create an account</h1></body></html>`;
  let fetchesA = 0;
  const resA = await popupModule.downloadReceiptsSequentially([trip, trip2], {
    fetchImpl: async () => {
      fetchesA += 1;
      return {
        ok: true,
        status: 200,
        url: trip.receiptUrl,
        headers: { get: () => 'text/html' },
        text: async () => loginHtml
      };
    },
    saveFileImpl: async () => {
      throw new Error('Should not save login wall');
    },
    delayImpl: async () => {}
  });
  assert.equal(resA.sessionExpired, true);
  assert.equal(fetchesA, 1, 'Queue should stop once expired session is detected');

  // Case B: Cross-origin redirect TypeError -> redirect:'manual' returns opaqueredirect
  const resB = await popupModule.downloadReceiptsSequentially([trip, trip2], {
    fetchImpl: async (_url, init) => {
      if (init.redirect === 'manual') {
        return { type: 'opaqueredirect', status: 0 };
      }
      throw new TypeError('Failed to fetch');
    },
    saveFileImpl: async () => {},
    delayImpl: async () => {}
  });
  assert.equal(resB.sessionExpired, true);
  assert.equal(resB.failed, 1);

  // Case C: Off-origin 200 redirect blocked by post-redirect origin pinning
  let savedC = 0;
  const resC = await popupModule.downloadReceiptsSequentially([trip], {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      url: 'https://evil.example/fake-receipt.html',
      headers: { get: () => 'text/html' },
      text: async () => '<html><body>Fake</body></html>'
    }),
    saveFileImpl: async () => {
      savedC += 1;
    },
    delayImpl: async () => {}
  });
  assert.equal(savedC, 0);
  assert.equal(resC.failed, 1);
  assert.match(resC.errors[0].reason, /unexpected redirect/i);
});

test('6.3 AbortController handles request timeout without blocking queue and supports immediate cancel', async () => {
  const t1 = {
    id: 'b1',
    isoDate: '2026-05-12',
    hotel: 'Slow Hotel',
    city: 'Milan',
    receiptUrl: 'https://secure.booking.com/mybooking.html?bn=1&isPrintView=1'
  };
  const t2 = {
    id: 'b2',
    isoDate: '2026-05-13',
    hotel: 'Fast Hotel',
    city: 'Rome',
    receiptUrl: 'https://secure.booking.com/mybooking.html?bn=2&isPrintView=1'
  };

  // Timeout on t1, success on t2
  const saved = [];
  const resTimeout = await popupModule.downloadReceiptsSequentially([t1, t2], {
    timeoutMs: 30,
    delayImpl: async () => {},
    saveFileImpl: async (_c, fn) => saved.push(fn),
    fetchImpl: (url, init) =>
      new Promise((resolve, reject) => {
        if (url.includes('bn=1')) {
          init.signal.addEventListener('abort', () => reject(new Error('Aborted')));
          return;
        }
        resolve({
          ok: true,
          status: 200,
          url,
          headers: { get: () => 'text/html' },
          text: async () => '<html><body>Receipt OK</body></html>'
        });
      })
  });
  assert.equal(resTimeout.failed, 1);
  assert.equal(resTimeout.succeeded, 1);
  assert.match(resTimeout.errors[0].reason, /timed out/i);
  assert.equal(saved.length, 1);

  // External cancellation aborts in-flight fetch cleanly without saving
  const controller = new AbortController();
  const savedCancel = [];
  const resCancel = await popupModule.downloadReceiptsSequentially([t1, t2], {
    signal: controller.signal,
    delayImpl: async () => {},
    saveFileImpl: async (_c, fn) => savedCancel.push(fn),
    fetchImpl: (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('Cancelled')));
        setTimeout(() => controller.abort('cancelled'), 15);
      })
  });
  assert.equal(resCancel.cancelled, true);
  assert.equal(savedCancel.length, 0);
});

// ------------------------------------------------------------
// Suite 7: Deep Scan from Overview Page (mytrips trip folders)
// ------------------------------------------------------------
test('7.1 Deep Scan extracts folders, fetches sequentially with 400-600ms delay, merges/deduplicates, and enriches city', async () => {
  const overviewHtml = `
    <!DOCTYPE html>
    <html lang="it">
    <body>
      <main>
        <a href="/mytrips.it.html?tid=folder-selfoss&amp;tab=bookings">
          <div><h3>Selfoss</h3><span>19 dic 2022 - 20 dic 2022 · 1 prenotazione</span></div>
        </a>
        <a href="/mytrips.it.html?tid=folder-sasso&amp;tab=bookings">
          <div><h3>Sasso di Castalda</h3><span>1º giu 2022 - 2 giu 2022 · 1 prenotazione</span></div>
        </a>
        <a href="/mytrips.it.html?tid=folder-napoli&amp;tab=bookings">
          <div><h3>Napoli</h3><span>3 gen 2020 - 4 gen 2020 · 1 prenotazione</span></div>
        </a>
        <!-- Duplicate tid and malicious off-origin tid MUST be ignored -->
        <a href="/mytrips.it.html?tid=folder-selfoss">Selfoss duplicate</a>
        <a href="https://evil.example/mytrips.it.html?tid=evil-1">Phishing folder</a>
      </main>
    </body>
    </html>
  `;

  const overviewDoc = parseMockHtmlDocument(overviewHtml, 'https://secure.booking.com/mytrips.it.html?view=trip_history');
  const overviewScan = contentModule.extractTripsFromDocument(
    overviewDoc,
    'https://secure.booking.com/mytrips.it.html?view=trip_history'
  );

  assert.equal(overviewScan.trips.length, 0);
  assert.equal(overviewScan.hasTripFolders, true);
  assert.equal(overviewScan.tripFolders.length, 3);
  assert.deepEqual(
    overviewScan.tripFolders.map((f) => f.label),
    ['Selfoss', 'Sasso di Castalda', 'Napoli']
  );

  const folderPages = {
    'folder-selfoss': `
      <html><body><main>
        <div>Prenotazioni</div>
        <a href="https://secure.booking.com/mybooking_archivedsummary.it.html?aid=304142&amp;auth_key=k1&amp;isPrintView=1">
          <div><h3>Nordic Valley Apartments &amp; Rooms</h3><div><span>19 dic 2022 - 20 dic 2022</span><span>Selfoss</span></div><div>Completata</div><div>€&nbsp;81</div></div>
        </a>
      </main></body></html>
    `,
    'folder-sasso': `
      <html><body><main>
        <div>Prenotazioni</div>
        <a href="https://secure.booking.com/mybooking_archivedsummary.it.html?aid=304142&amp;auth_key=k2&amp;isPrintView=1">
          <div><h3>B&amp;B Il Borgo Antico</h3><div><span>1º giu 2022 - 2 giu 2022</span><span>Sasso di Castalda</span></div><div>Completata</div><div>€&nbsp;65</div></div>
        </a>
      </main></body></html>
    `,
    'folder-napoli': `
      <html><body><main>
        <!-- Card intentionally omits city -> Deep Scan should enrich from folder label "Napoli" -->
        <a href="https://secure.booking.com/mybooking_archivedsummary.it.html?aid=304142&amp;auth_key=k3&amp;isPrintView=1">
          <div><h3>Vesuvio Central Room</h3><div><span>3 gen 2020 - 4 gen 2020</span></div><div>Completata</div><div>€&nbsp;92</div></div>
        </a>
      </main></body></html>
    `
  };

  const delays = [];
  let inFlight = 0;
  let maxConcurrent = 0;

  const deepResult = await popupModule.deepScanTripFolders(overviewScan.tripFolders, {
    parseHtmlImpl: (html, url) => parseMockHtmlDocument(html, url),
    extractTripsImpl: contentModule.extractTripsFromDocument,
    delayImpl: async (ms) => delays.push(ms),
    fetchImpl: async (url, init) => {
      assert.equal(init.credentials, 'include');
      inFlight += 1;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
      await Promise.resolve();
      inFlight -= 1;

      const tid = new URL(url).searchParams.get('tid');
      return {
        ok: true,
        status: 200,
        url,
        text: async () => folderPages[tid]
      };
    }
  });

  assert.equal(maxConcurrent, 1, 'Deep Scan must run strictly sequentially');
  assert.equal(delays.length, 2, 'Expected 2 delays between 3 folder fetches');
  for (const ms of delays) {
    assert.ok(ms >= 400 && ms <= 600, `Deep Scan delay ${ms}ms outside [400, 600]`);
  }

  assert.equal(deepResult.scannedFolders, 3);
  assert.equal(deepResult.failedFolders, 0);
  assert.equal(deepResult.clientRenderedFolders, 0);
  assert.equal(deepResult.trips.length, 3);

  // Verify unique IDs across folders (even without bn params)
  const uniqueIds = new Set(deepResult.trips.map((t) => t.id));
  assert.equal(uniqueIds.size, 3);

  assert.equal(deepResult.trips[0].city, 'Selfoss');
  assert.equal(deepResult.trips[0].checkIn, '2022-12-19');
  assert.equal(deepResult.trips[0].checkOut, '2022-12-20');
  assert.equal(deepResult.trips[1].city, 'Sasso di Castalda');
  assert.equal(deepResult.trips[1].checkIn, '2022-06-01');
  assert.equal(deepResult.trips[1].checkOut, '2022-06-02');
  assert.equal(deepResult.trips[2].city, 'Napoli'); // Enriched cleanly from folder label
  assert.equal(deepResult.trips[2].checkIn, '2020-01-03');
  assert.equal(deepResult.trips[2].checkOut, '2020-01-04');
});

test('7.2 Deep Scan gracefully detects client-side JS empty HTML shells, expired sessions, and off-origin redirects', async () => {
  const folders = [
    { id: 'f1', tid: 't1', label: 'Stoccolma', url: 'https://secure.booking.com/mytrips.it.html?tid=t1&tab=bookings' },
    { id: 'f2', tid: 't2', label: 'Aquila', url: 'https://secure.booking.com/mytrips.it.html?tid=t2&tab=bookings' }
  ];

  // Case A: Client-side SPA shell (HTTP 200 non-login HTML with empty <div id="root"></div>)
  const spaResult = await popupModule.deepScanTripFolders(folders, {
    parseHtmlImpl: (html, url) => parseMockHtmlDocument(html, url),
    extractTripsImpl: contentModule.extractTripsFromDocument,
    delayImpl: async () => {},
    fetchImpl: async (url) => ({
      ok: true,
      status: 200,
      url,
      text: async () => '<!DOCTYPE html><html><body><div id="root"></div><script src="/bundle.js"></script></body></html>'
    })
  });
  assert.equal(spaResult.trips.length, 0);
  assert.equal(spaResult.scannedFolders, 2);
  assert.equal(spaResult.clientRenderedFolders, 2);
  assert.deepEqual(spaResult.emptyShellFolders, ['Stoccolma', 'Aquila']);
  assert.equal(spaResult.sessionExpired, false);

  // Case B: Expired session stops queue cleanly
  let fetchCount = 0;
  const expiredResult = await popupModule.deepScanTripFolders(folders, {
    parseHtmlImpl: (html, url) => parseMockHtmlDocument(html, url),
    extractTripsImpl: contentModule.extractTripsFromDocument,
    delayImpl: async () => {},
    fetchImpl: async () => {
      fetchCount += 1;
      return {
        ok: false,
        status: 401,
        url: 'https://secure.booking.com/mytrips.it.html?tid=t1',
        text: async () => ''
      };
    }
  });
  assert.equal(expiredResult.sessionExpired, true);
  assert.equal(fetchCount, 1);

  // Case C: Off-origin folder URL rejected locally without fetch
  let evilFetches = 0;
  const evilResult = await popupModule.deepScanTripFolders(
    [{ id: 'f-evil', tid: 'x', label: 'Evil', url: 'https://evil.example/mytrips.it.html?tid=x' }],
    {
      parseHtmlImpl: (html, url) => parseMockHtmlDocument(html, url),
      extractTripsImpl: contentModule.extractTripsFromDocument,
      delayImpl: async () => {},
      fetchImpl: async () => {
        evilFetches += 1;
      }
    }
  );
  assert.equal(evilFetches, 0);
  assert.equal(evilResult.failedFolders, 1);
});

test('7.3 looksLikeLoginPage does not false-positive on logged-in Booking.com logout form or >250KB inline scripts', () => {
  const hugeScript = '<script>' + 'var msg="accedi o crea un account";'.repeat(8000) + '</script>';
  const loggedInPage =
    '<!DOCTYPE html><html><head>' +
    hugeScript +
    '</head><body><header><form data-ga="Sign out" action="https:&#47;&#47;account.booking.com&#47;sso&#47;logout&#47;v3" method="POST"><button>Esci</button></form></header><main><h1>Selfoss</h1></main></body></html>';

  assert.equal(popupModule.looksLikeLoginPage(loggedInPage), false);

  const realLoginForm =
    '<!DOCTYPE html><html><body><form action="https://account.booking.com/sign-in" method="POST"><input type="email"></form></body></html>';
  assert.equal(popupModule.looksLikeLoginPage(realLoginForm), true);
});

test('7.4 enrichOfflineReceiptHtml fills empty archived Booking.com price summary with strict HTML escaping and leaves populated receipts untouched', () => {
  const archivedEmptyHtml =
    '<!DOCTYPE html><html><head><title>Receipt</title></head><body>' +
    '<div class="summary__title">PREZZO</div><div class="summary__big-num"></div>' +
    '<div data-capla-component="b-post-booking-web-mfe/PriceSummaryConfirmationDetails"><div>Riepilogo dei costi</div><span></span></div>' +
    '<script data-capla-store-data="apollo" type="application/json">{"totalPrice":null}</script></body></html>';

  const trip = {
    checkIn: '2022-12-19',
    checkOut: '2022-12-20',
    hotel: 'Nordic <script>alert(1)</script> & Rooms',
    city: 'Selfoss',
    status: 'Completed',
    amount: '81.00',
    currency: 'EUR'
  };

  const enriched = popupModule.enrichOfflineReceiptHtml(archivedEmptyHtml, trip);
  assert.ok(enriched.includes('<div class="summary__big-num">EUR 81.00</div>'));
  assert.ok(enriched.includes('data-booking-exporter-summary="1"'));
  assert.ok(enriched.includes('EUR 81.00'));
  assert.ok(enriched.includes('>Not itemized<'));
  assert.ok(enriched.includes('2022-12-19 &rarr; 2022-12-20'));
  assert.ok(enriched.includes('Nordic &lt;script&gt;alert(1)&lt;/script&gt; &amp; Rooms'));
  assert.equal(enriched.includes('Nordic <script>alert(1)</script>'), false, 'Must escape HTML in hotel name');
  assert.ok(enriched.includes('PriceSummaryConfirmationDetails"]{display:none !important;}'));

  // Non-archived receipt with populated price MUST remain completely untouched
  const populatedHtml =
    '<!DOCTYPE html><html><body><div class="summary__big-num">€ 245.50</div><script type="application/json">{"totalPrice":{"amount":245.5}}</script></body></html>';
  assert.equal(popupModule.enrichOfflineReceiptHtml(populatedHtml, trip), populatedHtml);
});

test('7.5 Tax calculation handles excluded taxes (+added to total), included taxes (itemized), and cross-currency taxes safely', () => {
  // Excluded city tax (+ € 12.00) -> added to base € 100.00 = € 112.00 total
  const excludedRes = contentModule.extractPriceInfo([
    { text: '€ 100.00', inDeleted: false, inHeading: false, inButton: false },
    { text: '+ € 12.00 taxes and charges', inDeleted: false, inHeading: false, inButton: false }
  ]);
  assert.equal(excludedRes.subtotal, '100.00');
  assert.equal(excludedRes.taxesFees, '12.00');
  assert.equal(excludedRes.totalAmount, '112.00');
  assert.equal(excludedRes.currency, 'EUR');
  assert.match(excludedRes.taxNotes, /Excluded taxes added \(\+EUR 12\.00\)/);

  // Included VAT (€ 15.00) + Excluded city tax (+ € 4.00) on € 100.00 base -> Subtotal 85.00 + Taxes 19.00 = Total 104.00
  const mixedRes = contentModule.extractPriceInfo([
    { text: '€ 100.00', inDeleted: false, inHeading: false, inButton: false },
    { text: 'Includes € 15.00 VAT', inDeleted: false, inHeading: false, inButton: false },
    { text: '+ € 4.00 tassa di soggiorno', inDeleted: false, inHeading: false, inButton: false }
  ]);
  assert.equal(mixedRes.subtotal, '85.00');
  assert.equal(mixedRes.taxesFees, '19.00');
  assert.equal(mixedRes.totalAmount, '104.00');

  // Cross-currency city tax MUST NOT be numerically added to EUR total
  const crossCurrRes = contentModule.extractPriceInfo([
    { text: '€ 100.00', inDeleted: false, inHeading: false, inButton: false },
    { text: '+ CHF 8.00 city tax', inDeleted: false, inHeading: false, inButton: false }
  ]);
  assert.equal(crossCurrRes.subtotal, '100.00');
  assert.equal(crossCurrRes.taxesFees, '0.00');
  assert.equal(crossCurrRes.totalAmount, '100.00');
  assert.match(crossCurrRes.taxNotes, /Other currency taxes: \+CHF 8\.00/);
});

test('7.6 extractReceiptAccountingDetails parses Apollo confirmation number, country code, payment channel, and non-null receipt tax breakdown', () => {
  const mockReceiptWithApollo =
    '<!DOCTYPE html><html><head></head><body>' +
    '<div class="summary__big-num"></div>' +
    '<script data-capla-store-data="apollo" type="application/json">' +
    JSON.stringify({
      'Property:{"id":1}': { location: { countryCode: 'is' } },
      'PostBookingReservation:{"orderId":"mock-1"}': {
        identity: { reservationId: '9001122334' },
        payment: { isPayByBooking: true },
        price: {
          ppdPriceBreakdown: {
            defaultBreakdown: {
              totalPrice: { amount: 120, currency: 'EUR' },
              chargesInfo: '+ € 8.50 city tax excluded'
            }
          }
        }
      }
    }) +
    '</script></body></html>';

  const enriched = popupModule.extractReceiptAccountingDetails(mockReceiptWithApollo, {
    id: 'trip-1',
    checkIn: '2022-12-19',
    checkOut: '2022-12-20',
    hotel: 'Nordic Valley Apartments & Rooms',
    city: 'Selfoss',
    status: 'Completed',
    currency: 'EUR'
  });

  assert.equal(enriched.confirmationNumber, '9001122334');
  assert.equal(enriched.country, 'IS');
  assert.equal(enriched.paymentMethod, 'Booking.com');
  assert.equal(enriched.nights, '1');
  assert.equal(enriched.subtotal, '120.00');
  assert.equal(enriched.taxesFees, '8.50');
  assert.equal(enriched.totalAmount, '128.50');
  assert.match(enriched.taxNotes, /Excluded taxes added \(\+EUR 8\.50\)/);
  assert.equal(enriched._receiptEnriched, true);
});

test('7.7 Rejects Booking.com promotional banners ("Iscriviti a Booking.com for Business...") in City and falls back to folder label / Apollo city', async () => {
  const folderWithPromoHtml = `
    <!DOCTYPE html>
    <html lang="it">
    <body>
      <main>
        <div>
          <a href="https://secure.booking.com/mybooking_archivedsummary.it.html?aid=304142&amp;auth_key=mock-promo&amp;isPrintView=1">
            <div>
              <h3>B&amp;B Stella del Sud</h3>
              <div>Iscriviti a Booking.com for Business e risparmia fino al 20%</div>
              <div><span>1º giu 2022 - 2 giu 2022</span></div>
              <div>Completata</div>
              <div>€&nbsp;58,74</div>
            </div>
          </a>
        </div>
      </main>
    </body>
    </html>
  `;

  // Direct card extraction rejects promo banner -> returns N/A instead of promo text
  const doc = parseMockHtmlDocument(folderWithPromoHtml, 'https://secure.booking.com/mytrips.it.html?tid=f-sasso&tab=bookings');
  const direct = contentModule.extractTripsFromDocument(doc, 'https://secure.booking.com/mytrips.it.html?tid=f-sasso&tab=bookings');
  assert.equal(direct.trips.length, 1);
  assert.equal(direct.trips[0].city, 'N/A', 'Promo banner must never be extracted as city');

  // Deep Scan automatically fills clean city from destination folder label ("Sasso di Castalda")
  const deep = await popupModule.deepScanTripFolders(
    [{ id: 'f1', tid: 'f-sasso', label: 'Sasso di Castalda', url: 'https://secure.booking.com/mytrips.it.html?tid=f-sasso&tab=bookings' }],
    {
      parseHtmlImpl: (html, url) => parseMockHtmlDocument(html, url),
      extractTripsImpl: contentModule.extractTripsFromDocument,
      delayImpl: async () => {},
      fetchImpl: async (url) => ({ ok: true, status: 200, url, text: async () => folderWithPromoHtml })
    }
  );
  assert.equal(deep.trips[0].city, 'Sasso di Castalda');
});

test('7.8 enrichTripsFromReceipts sequentially enriches Confirmation_Number, Country, and official City before CSV export with 400-600ms rate limit and caching', async () => {
  const inputTrips = [
    {
      id: 'trip-1',
      confirmationNumber: 'N/A',
      checkIn: '2022-06-01',
      checkOut: '2022-06-02',
      hotel: 'B&B Stella del Sud',
      city: 'N/A',
      country: 'N/A',
      status: 'Completed',
      subtotal: '58.74',
      taxesFees: '0.00',
      totalAmount: '58.74',
      currency: 'EUR',
      receiptUrl: 'https://secure.booking.com/mybooking_archivedsummary.it.html?aid=304142&auth_key=k1&isPrintView=1'
    },
    {
      id: 'trip-2',
      confirmationNumber: 'N/A',
      checkIn: '2020-01-03',
      checkOut: '2020-01-04',
      hotel: 'Harbor View Hotel',
      city: 'N/A',
      country: 'N/A',
      status: 'Completed',
      subtotal: '36.00',
      taxesFees: '0.00',
      totalAmount: '36.00',
      currency: 'EUR',
      receiptUrl: 'https://secure.booking.com/mybooking_archivedsummary.it.html?aid=304142&auth_key=k2&isPrintView=1'
    }
  ];

  const receiptHtmlByKey = {
    k1: '<script data-capla-store-data="apollo" type="application/json">' +
      JSON.stringify({
        'PostBookingProperty:{"hotelId":1}': { hotelCity: { rawValue: 'Sasso di Castalda' } },
        'Property:{"id":1}': { location: { countryCode: 'it' } },
        'PostBookingReservation:{"orderId":"o1"}': { identity: { reservationId: '3100112233' }, payment: { isPayByBooking: true } }
      }) + '</script>',
    k2: '<script data-capla-store-data="apollo" type="application/json">' +
      JSON.stringify({
        'PostBookingProperty:{"hotelId":2}': { hotelCity: { rawValue: 'Napoli' } },
        'Property:{"id":2}': { location: { countryCode: 'it' } },
        'PostBookingReservation:{"orderId":"o2"}': { identity: { reservationId: '4100445566' }, payment: { isPayByBooking: false } }
      }) + '</script>'
  };

  const delays = [];
  let fetchCalls = 0;

  const res = await popupModule.enrichTripsFromReceipts(inputTrips, {
    delayImpl: async (ms) => delays.push(ms),
    fetchImpl: async (url) => {
      fetchCalls += 1;
      const key = new URL(url).searchParams.get('auth_key');
      return { ok: true, status: 200, url, text: async () => receiptHtmlByKey[key] };
    }
  });

  assert.equal(fetchCalls, 2);
  assert.equal(delays.length, 1);
  assert.ok(delays[0] >= 400 && delays[0] <= 600);
  assert.equal(res.enriched, 2);
  assert.equal(res.trips[0].confirmationNumber, '3100112233');
  assert.equal(res.trips[0].city, 'Sasso di Castalda');
  assert.equal(res.trips[0].country, 'IT');
  assert.equal(res.trips[1].confirmationNumber, '4100445566');
  assert.equal(res.trips[1].city, 'Napoli');
  assert.equal(res.trips[1].country, 'IT');

  // Re-running on already enriched trips should skip all network fetches (cached)
  let secondPassCalls = 0;
  const res2 = await popupModule.enrichTripsFromReceipts(res.trips, {
    delayImpl: async () => {},
    fetchImpl: async () => {
      secondPassCalls += 1;
    }
  });
  assert.equal(secondPassCalls, 0);
  assert.equal(res2.skipped, 2);
});

// ============================================================
// Execute All Tests
// ============================================================
(async function run() {
  let passed = 0;
  let failed = 0;

  console.log('Running Booking.com Receipt & CSV Exporter QA Suite...\n');

  for (const t of tests) {
    try {
      await t.fn();
      passed += 1;
      console.log(`  [PASS] ${t.name}`);
    } catch (err) {
      failed += 1;
      console.error(`  [FAIL] ${t.name}`);
      console.error(`         ${err && err.stack ? err.stack : err}`);
    }
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed, ${tests.length} total.`);
  process.exitCode = failed > 0 ? 1 : 0;
})();
