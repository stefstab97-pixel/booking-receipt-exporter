'use strict';

/**
 * Booking.com Receipt & CSV Exporter — Popup Controller, Deep Scanner & Export Engine (V1.1)
 *
 * Security & Compliance guarantees:
 * - Zero innerHTML/outerHTML/insertAdjacentHTML usage (strictly createElement + textContent).
 * - Strict URL origin pinning (https://secure.booking.com, default port, no userinfo)
 *   before authenticated fetches AND post-redirect verification.
 * - Inert DOMParser parsing for Deep Scan folder HTML (no script execution, never mounted in DOM).
 * - Expense-report CSV with UTF-8 BOM (\uFEFF), ISO Check_In/Check_Out, selectable ',' or ';' delimiter,
 *   RFC 4180 escaping, and hardened CSV formula-injection neutralization.
 * - Cross-platform filename sanitization removing / \ : * ? " < > |, BiDi/control chars, "..", and reserved OS names.
 * - Sequential rate-limited queues (400-600ms delay) with AbortController timeout/cancel and failure isolation.
 */
(function initBookingPopup() {
  const MYTRIPS_URL = 'https://secure.booking.com/mytrips';
  const ALLOWED_ORIGIN = 'https://secure.booking.com';
  const ALLOWED_HOST = 'secure.booking.com';
  const MYBOOKING_PATH_REGEX = /\/mybooking(?:[._\-/]|$)/i;
  const MYTRIPS_PATH_REGEX = /^\/mytrips(?:[._\-/]|$)/i;
  const CSV_BOM = '\uFEFF';
  const CSV_HEADERS = Object.freeze([
    'Confirmation_Number',
    'Check_In',
    'Check_Out',
    'Nights',
    'Hotel',
    'City',
    'Country',
    'Status',
    'Subtotal',
    'Taxes_Fees',
    'Total_Amount',
    'Currency',
    'Tax_Notes',
    'Receipt_URL'
  ]);
  const MIN_DELAY_MS = 400;
  const MAX_DELAY_MS = 600;
  const DEFAULT_FETCH_TIMEOUT_MS = 25000;
  const WINDOWS_RESERVED_NAME = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;
  const FORMULA_PREFIX_REGEX = /^[\t\r\n]|^\s*[=+\-@|]/;
  const ILLEGAL_FILENAME_CHARS = /[\/\\:*?"<>|\x00-\x1F\x7F]/g;
  const INVISIBLE_OR_BIDI_CHARS = /[\u0080-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

  /**
   * Verify strict secure.booking.com origin with default HTTPS port and no embedded userinfo.
   * @param {URL} parsed
   * @returns {boolean}
   */
  function isStrictBookingOrigin(parsed) {
    return (
      parsed.protocol === 'https:' &&
      parsed.origin === ALLOWED_ORIGIN &&
      parsed.hostname.toLowerCase() === ALLOWED_HOST &&
      parsed.port === '' &&
      parsed.username === '' &&
      parsed.password === ''
    );
  }

  /**
   * Check whether a URL is a compatible Booking.com My Trips page.
   * @param {string} rawUrl
   * @returns {boolean}
   */
  function isMyTripsUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl) return false;
    try {
      const parsed = new URL(rawUrl);
      return isStrictBookingOrigin(parsed) && parsed.pathname.toLowerCase().startsWith('/mytrips');
    } catch (_err) {
      return false;
    }
  }

  /**
   * Defense-in-depth validation for receipt URLs before performing credentialed fetches.
   * @param {string} rawUrl
   * @returns {boolean}
   */
  function isValidReceiptUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl || rawUrl === 'N/A') return false;
    try {
      const parsed = new URL(rawUrl);
      return (
        isStrictBookingOrigin(parsed) &&
        MYBOOKING_PATH_REGEX.test(parsed.pathname) &&
        parsed.searchParams.get('isPrintView') === '1'
      );
    } catch (_err) {
      return false;
    }
  }

  /**
   * Defense-in-depth validation for Booking.com trip folder URLs before Deep Scan fetches.
   * @param {string} rawUrl
   * @returns {boolean}
   */
  function isValidTripFolderUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl || rawUrl === 'N/A') return false;
    try {
      const parsed = new URL(rawUrl);
      if (!isStrictBookingOrigin(parsed) || !MYTRIPS_PATH_REGEX.test(parsed.pathname)) {
        return false;
      }
      const tid = (parsed.searchParams.get('tid') || parsed.searchParams.get('trip_id') || '').trim();
      return Boolean(tid);
    } catch (_err) {
      return false;
    }
  }

  /**
   * Verify that the final response URL after redirects remains pinned to https://secure.booking.com.
   * @param {string} responseUrl
   * @returns {boolean}
   */
  function isAllowedResponseOrigin(responseUrl) {
    if (typeof responseUrl !== 'string' || !responseUrl) return true;
    try {
      return isStrictBookingOrigin(new URL(responseUrl));
    } catch (_err) {
      return false;
    }
  }

  /**
   * Sanitize a string for safe cross-platform filenames (Windows/macOS/Linux).
   * Removes illegal characters: / \ : * ? " < > |, control/BiDi chars, path traversal "..", and reserved OS names.
   * @param {string} input
   * @param {number} [maxLength=80]
   * @returns {string}
   */
  function sanitizeFilename(input, maxLength = 80) {
    if (typeof input !== 'string') return 'unknown';

    let clean = input.normalize ? input.normalize('NFC') : input;
    clean = clean.replace(INVISIBLE_OR_BIDI_CHARS, '');
    clean = clean.replace(ILLEGAL_FILENAME_CHARS, ' ');
    clean = clean.replace(/\.{2,}/g, '-');
    clean = clean.replace(/[\s\u00A0\u202F]+/g, '-');
    clean = clean.replace(/-{2,}/g, '-').replace(/_{2,}/g, '_');
    clean = clean.replace(/^[._-]+|[._-]+$/g, '');

    if (maxLength > 0) {
      const codePoints = Array.from(clean);
      if (codePoints.length > maxLength) {
        clean = codePoints.slice(0, maxLength).join('').replace(/[._-]+$/g, '');
      }
    }

    if (!clean) {
      return 'unknown';
    }

    if (WINDOWS_RESERVED_NAME.test(clean)) {
      clean = `_${clean}`;
    }

    return clean;
  }

  /**
   * Build a unique sanitized receipt filename following project_schema.md.
   * @param {object} trip
   * @param {string} [extension='html']
   * @param {Set<string>} [usedNames]
   * @returns {string}
   */
  function buildReceiptFilename(trip, extension = 'html', usedNames) {
    const ext = extension === 'pdf' ? 'pdf' : 'html';
    const rawDate =
      trip && trip.checkIn && trip.checkIn !== 'N/A'
        ? trip.checkIn
        : trip && trip.isoDate && trip.isoDate !== 'unknown-date'
          ? trip.isoDate
          : trip && trip.date && trip.date !== 'N/A'
            ? trip.date
            : 'unknown-date';
    const rawHotel = trip && trip.hotel && trip.hotel !== 'N/A' ? trip.hotel : 'Unknown-Hotel';
    const rawCity = trip && trip.city && trip.city !== 'N/A' ? trip.city : 'Unknown-City';

    const datePart = sanitizeFilename(rawDate, 24);
    const hotelPart = sanitizeFilename(rawHotel, 60);
    const cityPart = sanitizeFilename(rawCity, 30);

    const baseName = sanitizeFilename(`Booking_Receipt_${datePart}_${hotelPart}_${cityPart}`, 130);
    let candidate = `${baseName}.${ext}`;

    if (usedNames instanceof Set) {
      let counter = 2;
      while (usedNames.has(candidate.toLowerCase())) {
        candidate = `${baseName}_${counter}.${ext}`;
        counter += 1;
      }
      usedNames.add(candidate.toLowerCase());
    }

    return candidate;
  }

  /**
   * Build the CSV export filename using current local date (YYYY-MM-DD).
   * @param {Date} [now=new Date()]
   * @returns {string}
   */
  function buildCsvFilename(now = new Date()) {
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `Booking_Trips_Export_${year}-${month}-${day}.csv`;
  }

  /**
   * Normalize CSV delimiter to either "," (US/Global) or ";" (EU/IT Excel).
   * @param {unknown} delimiter
   * @returns {',' | ';'}
   */
  function normalizeCsvDelimiter(delimiter) {
    return delimiter === ';' ? ';' : ',';
  }

  /**
   * Detect the preferred Excel CSV delimiter from a BCP-47 browser locale (e.g. "it-IT", "de-DE", "en-US").
   * Comma-decimal European locales default to ";" so Excel opens numeric amounts cleanly without corruption.
   * @param {string} [locale]
   * @returns {',' | ';'}
   */
  function detectDefaultCsvDelimiter(locale) {
    const lang = typeof locale === 'string' ? locale.trim().toLowerCase() : '';
    if (!lang) return ',';
    const primary = lang.split(/[-_]/)[0];
    const semicolonLocales = new Set([
      'it', 'de', 'fr', 'es', 'pt', 'nl', 'pl', 'sv', 'da', 'fi', 'no', 'nb', 'nn',
      'cs', 'hu', 'ro', 'el', 'sk', 'sl', 'hr', 'bg', 'et', 'lv', 'lt', 'tr', 'ru', 'uk'
    ]);
    // Swiss German/French/Italian (de-CH, fr-CH, it-CH) typically use dot decimals
    if (/-ch$/.test(lang)) return ',';
    return semicolonLocales.has(primary) ? ';' : ',';
  }

  /**
   * Format numeric CSV amount cells for regional Excel compatibility:
   * - Comma (',') US/Global mode keeps dot decimals ("58.74", "0.00")
   * - Semicolon (';') EU/IT mode uses comma decimals ("58,74", "0,00") so Excel parses real numbers instead of dates/thousands.
   * @param {unknown} value
   * @param {',' | ';'} delimiter
   * @returns {string|number}
   */
  function formatCsvNumericAmount(value, delimiter) {
    if (value === null || value === undefined || value === '' || value === 'N/A') {
      return 'N/A';
    }
    const str = String(value).trim();
    if (delimiter === ';' && /^-?\d+\.\d+$/.test(str)) {
      return str.replace('.', ',');
    }
    return str;
  }

  /**
   * Escape a single CSV cell per RFC 4180 with Excel formula-injection neutralization.
   * Supports selectable delimiter (',' or ';') and converts null/undefined to "N/A".
   * @param {unknown} value
   * @param {{ neutralizeFormula?: boolean, delimiter?: ',' | ';' }} [options]
   * @returns {string}
   */
  function escapeCsvField(value, options) {
    let str = value === null || value === undefined ? 'N/A' : String(value);
    const neutralize = !options || options.neutralizeFormula !== false;
    const delimiter = normalizeCsvDelimiter(options && options.delimiter);
    if (neutralize && FORMULA_PREFIX_REGEX.test(str)) {
      str = `'${str}`;
    }
    if (str.includes(delimiter) || /["\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  /**
   * Read a trip field cleanly while preserving falsy valid values like 0.
   * @param {object} trip
   * @param {string} key
   * @returns {string|number}
   */
  function readTripCell(trip, key) {
    if (!trip || trip[key] === null || trip[key] === undefined || trip[key] === '') {
      return 'N/A';
    }
    return trip[key];
  }

  /**
   * Compute nights count between two ISO YYYY-MM-DD dates when not already attached on trip.
   * @param {unknown} checkIn
   * @param {unknown} checkOut
   * @returns {string}
   */
  function computeNightsFallback(checkIn, checkOut) {
    if (typeof checkIn !== 'string' || typeof checkOut !== 'string') return 'N/A';
    const m1 = checkIn.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const m2 = checkOut.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m1 || !m2) return 'N/A';
    const diff = Math.round(
      (Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3])) -
        Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]))) /
        86400000
    );
    return diff >= 1 && diff <= 366 ? String(diff) : 'N/A';
  }

  /**
   * Generate Excel-ready UTF-8 BOM CSV string with accounting/tax-deduction columns:
   * Confirmation_Number,Check_In,Check_Out,Nights,Hotel,City,Country,Status,Subtotal,Taxes_Fees,Total_Amount,Currency,Tax_Notes,Receipt_URL
   * Guarantees Subtotal + Taxes_Fees = Total_Amount whenever numeric pricing is present.
   * @param {Array<object>} trips
   * @param {{ delimiter?: ',' | ';' }} [options]
   * @returns {string}
   */
  function buildCsvContent(trips, options = {}) {
    const delimiter = normalizeCsvDelimiter(options && options.delimiter);
    const cellOpts = { neutralizeFormula: true, delimiter };
    const rows = [CSV_HEADERS.join(delimiter)];
    const safeTrips = Array.isArray(trips) ? trips : [];

    for (const trip of safeTrips) {
      const rawConfirmation = readTripCell(trip, 'confirmationNumber');
      const confirmationNumber =
        rawConfirmation !== 'N/A' ? rawConfirmation : readTripCell(trip, 'bookingNumber');

      const rawCheckIn = readTripCell(trip, 'checkIn');
      const checkIn =
        rawCheckIn !== 'N/A'
          ? rawCheckIn
          : trip && typeof trip.isoDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(trip.isoDate)
            ? trip.isoDate
            : 'N/A';
      const checkOut = readTripCell(trip, 'checkOut');
      const rawNights = readTripCell(trip, 'nights');
      const nights = rawNights !== 'N/A' ? rawNights : computeNightsFallback(checkIn, checkOut);

      const rawTotal = readTripCell(trip, 'totalAmount');
      const rawAmount = readTripCell(trip, 'amount');
      const totalAmount =
        rawTotal !== 'N/A' ? rawTotal : rawAmount !== 'N/A' ? rawAmount : readTripCell(trip, 'price');

      const rawSubtotal = readTripCell(trip, 'subtotal');
      const subtotal = rawSubtotal !== 'N/A' ? rawSubtotal : totalAmount;

      const rawTaxes = readTripCell(trip, 'taxesFees');
      const taxesFees = rawTaxes !== 'N/A' ? rawTaxes : totalAmount !== 'N/A' ? '0.00' : 'N/A';

      const rawTaxNotes = readTripCell(trip, 'taxNotes');
      const taxNotes =
        rawTaxNotes !== 'N/A' ? rawTaxNotes : totalAmount !== 'N/A' ? 'Not itemized by Booking.com' : 'N/A';

      const cells = [
        escapeCsvField(confirmationNumber, cellOpts),
        escapeCsvField(checkIn, cellOpts),
        escapeCsvField(checkOut, cellOpts),
        escapeCsvField(nights, cellOpts),
        escapeCsvField(readTripCell(trip, 'hotel'), cellOpts),
        escapeCsvField(readTripCell(trip, 'city'), cellOpts),
        escapeCsvField(readTripCell(trip, 'country'), cellOpts),
        escapeCsvField(readTripCell(trip, 'status'), cellOpts),
        escapeCsvField(formatCsvNumericAmount(subtotal, delimiter), cellOpts),
        escapeCsvField(formatCsvNumericAmount(taxesFees, delimiter), cellOpts),
        escapeCsvField(formatCsvNumericAmount(totalAmount, delimiter), cellOpts),
        escapeCsvField(readTripCell(trip, 'currency'), cellOpts),
        escapeCsvField(taxNotes, cellOpts),
        escapeCsvField(readTripCell(trip, 'receiptUrl'), cellOpts)
      ];
      rows.push(cells.join(delimiter));
    }

    return `${CSV_BOM}${rows.join('\r\n')}\r\n`;
  }

  /**
   * Compute a randomized delay strictly within [minMs, maxMs] (default 400-600ms).
   * @param {number} [minMs=400]
   * @param {number} [maxMs=600]
   * @param {() => number} [randomFn=Math.random]
   * @returns {number}
   */
  function computeRateLimitDelay(minMs = MIN_DELAY_MS, maxMs = MAX_DELAY_MS, randomFn = Math.random) {
    const low = Math.max(0, Math.floor(minMs));
    const high = Math.max(low, Math.floor(maxMs));
    const rand = typeof randomFn === 'function' ? randomFn() : Math.random();
    const clamped = Math.min(0.999999, Math.max(0, Number.isFinite(rand) ? rand : 0));
    return low + Math.floor(clamped * (high - low + 1));
  }

  /**
   * Detect whether a redirected response URL points to a Booking.com sign-in page.
   * @param {string} responseUrl
   * @returns {boolean}
   */
  function isSignInUrl(responseUrl) {
    if (typeof responseUrl !== 'string' || !responseUrl) return false;
    try {
      const parsed = new URL(responseUrl);
      const host = parsed.hostname.toLowerCase();
      const path = parsed.pathname.toLowerCase();
      return (
        host.startsWith('account.') ||
        host.startsWith('login.') ||
        path.includes('/sign-in') ||
        path.includes('/signin') ||
        path.includes('/login') ||
        path.includes('/authenticate')
      );
    } catch (_err) {
      return false;
    }
  }

  /**
   * Escape HTML special characters for safe embedding inside locally saved offline .html receipt files.
   * @param {unknown} value
   * @returns {string}
   */
  function escapeHtml(value) {
    const str = value === null || value === undefined ? '' : String(value);
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Parse accounting metadata & tax details from a downloaded Booking.com receipt HTML
   * (reads Apollo SSR cache data-capla-store-data="apollo" and fallback DOM confirmation/price fields).
   * Returns a new enriched trip object without mutating or fabricating tax amounts.
   * @param {string} htmlText
   * @param {object} trip
   * @returns {object}
   */
  function extractReceiptAccountingDetails(htmlText, trip) {
    const base = trip ? { ...trip } : {};
    if (typeof htmlText !== 'string' || !htmlText) return base;

    const parser = typeof globalThis !== 'undefined' && globalThis.BookingParser ? globalThis.BookingParser : null;

    // 1. Parse Apollo SSR cache if present (used on modern & archived Booking.com confirmation pages)
    const apolloMatch = htmlText.match(/<script\b[^>]*data-capla-store-data=["']apollo["'][^>]*>([\s\S]*?)<\/script>/i);
    if (apolloMatch) {
      try {
        const store = JSON.parse(apolloMatch[1]);
        const keys = Object.keys(store);
        const resKey = keys.find((k) => k.startsWith('PostBookingReservation:'));
        const propKey = keys.find((k) => k.startsWith('Property:'));
        const postPropKey = keys.find((k) => k.startsWith('PostBookingProperty:'));

        const resObj = resKey ? store[resKey] : null;
        const propObj = propKey ? store[propKey] : null;
        const postPropObj = postPropKey ? store[postPropKey] : null;

        if (resObj && resObj.identity && resObj.identity.reservationId) {
          const confId = String(resObj.identity.reservationId).trim();
          if (confId) {
            base.confirmationNumber = confId;
            if (!base.bookingNumber || base.bookingNumber === 'N/A') {
              base.bookingNumber = confId;
            }
          }
        }

        if (postPropObj && postPropObj.hotelCity && postPropObj.hotelCity.rawValue) {
          const officialCity = String(postPropObj.hotelCity.rawValue).replace(/\s+/g, ' ').trim();
          if (officialCity && officialCity.length >= 2 && officialCity.length <= 45) {
            if (!base.city || base.city === 'N/A' || base.city.length > 45 || /booking\.com/i.test(base.city)) {
              base.city = officialCity;
            }
          }
        }

        if (propObj && propObj.location && propObj.location.countryCode) {
          const cc = String(propObj.location.countryCode).trim().toUpperCase();
          if (/^[A-Z]{2}$/.test(cc)) {
            base.country = cc;
          }
        }

        if (resObj && resObj.payment && typeof resObj.payment.isPayByBooking === 'boolean') {
          base.paymentMethod = resObj.payment.isPayByBooking ? 'Booking.com' : 'Property';
        }

        // Extract price/charges breakdown if Booking.com populated ppdPriceBreakdown (non-archived receipts)
        const breakdown =
          resObj &&
          resObj.price &&
          resObj.price.ppdPriceBreakdown &&
          resObj.price.ppdPriceBreakdown.defaultBreakdown;
        if (breakdown && breakdown.totalPrice) {
          const tp = breakdown.totalPrice;
          const rawTotalVal =
            typeof tp.amount === 'number'
              ? tp.amount
              : typeof tp.rawAmount === 'number'
                ? tp.rawAmount
                : null;
          const totalCurr =
            typeof tp.currency === 'string'
              ? tp.currency.toUpperCase()
              : typeof tp.currencyCode === 'string'
                ? tp.currencyCode.toUpperCase()
                : base.currency;

          if (rawTotalVal !== null && Number.isFinite(rawTotalVal) && rawTotalVal >= 0 && totalCurr && totalCurr !== 'N/A') {
            const totalNum = rawTotalVal;
            let excludedTaxNum = 0;
            let includedTaxNum = 0;

            const chargesText = [
              typeof breakdown.chargesInfo === 'string' ? breakdown.chargesInfo : '',
              typeof breakdown.additionalPriceInformation === 'string' ? breakdown.additionalPriceInformation : ''
            ]
              .filter(Boolean)
              .join(' | ');

            if (chargesText && parser && typeof parser.parsePriceAndCurrency === 'function') {
              const parsedCharge = parser.parsePriceAndCurrency(chargesText);
              if (parsedCharge && parsedCharge.currency === totalCurr) {
                const chargeAmt = Number.parseFloat(parsedCharge.price);
                if (/(exclud|not\s+included|esclus|payable\s+at|additional|\+)/i.test(chargesText)) {
                  excludedTaxNum = chargeAmt;
                } else {
                  includedTaxNum = Math.min(chargeAmt, totalNum);
                }
              }
            }

            const finalTotal = totalNum + excludedTaxNum;
            const totalTaxes = includedTaxNum + excludedTaxNum;
            const subtotal = Math.max(0, totalNum - includedTaxNum);

            base.currency = totalCurr;
            base.subtotal = subtotal.toFixed(2);
            base.taxesFees = totalTaxes.toFixed(2);
            base.totalAmount = finalTotal.toFixed(2);
            base.amount = base.totalAmount;
            base.price = base.totalAmount;

            if (excludedTaxNum > 0) {
              base.taxNotes = `Excluded taxes added (+${totalCurr} ${excludedTaxNum.toFixed(2)})`;
            } else if (includedTaxNum > 0) {
              base.taxNotes = `Includes ${totalCurr} ${includedTaxNum.toFixed(2)} taxes/fees`;
            } else if (chargesText) {
              base.taxNotes = chargesText.replace(/\s+/g, ' ').trim().slice(0, 120);
            }
          }
        }
      } catch (_jsonErr) {
        // Malformed JSON ignored safely
      }
    }

    // 2. Fallback confirmation number from visible HTML text when not found in URL or Apollo
    if (!base.confirmationNumber || base.confirmationNumber === 'N/A') {
      const cleaned = htmlText
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ');
      const confMatch = cleaned.match(
        /(?:confirmation\s+number|numero\s+di\s+conferma|buchungsnummer|num[eé]ro\s+de\s+confirmation)\s*[:#]?\s*([0-9][0-9.\-]{5,18})/i
      );
      if (confMatch) {
        base.confirmationNumber = confMatch[1].replace(/[.\-]/g, '');
      }
    }

    if (!base.nights || base.nights === 'N/A') {
      base.nights = computeNightsFallback(base.checkIn, base.checkOut);
    }

    base._receiptEnriched = true;
    return base;
  }

  /**
   * Enrich an offline Booking.com receipt HTML file with a print-ready Accounting & Tax Summary
   * when Booking.com's print view omits price totals ("totalPrice": null / empty summary__big-num)
   * OR when excluded taxes were added to compute the tax-inclusive total.
   * Strictly non-destructive on already-complete native receipts; every value is HTML-escaped.
   * @param {string} htmlText
   * @param {object} trip
   * @returns {string}
   */
  function enrichOfflineReceiptHtml(htmlText, trip) {
    if (typeof htmlText !== 'string' || !htmlText || !trip) return htmlText;

    const enrichedTrip = extractReceiptAccountingDetails(htmlText, trip);

    const rawTotal =
      enrichedTrip.totalAmount && enrichedTrip.totalAmount !== 'N/A'
        ? String(enrichedTrip.totalAmount)
        : enrichedTrip.amount !== undefined &&
            enrichedTrip.amount !== null &&
            enrichedTrip.amount !== '' &&
            enrichedTrip.amount !== 'N/A'
          ? String(enrichedTrip.amount)
          : enrichedTrip.price && enrichedTrip.price !== 'N/A'
            ? String(enrichedTrip.price)
            : '';
    const rawCurrency = enrichedTrip.currency && enrichedTrip.currency !== 'N/A' ? String(enrichedTrip.currency) : '';

    if (!rawTotal || !rawCurrency) return htmlText;

    const hasEmptyBigNum = /<div\b[^>]*class=["'][^"']*summary__big-num[^"']*["'][^>]*>\s*<\/div>/i.test(htmlText);
    const hasNullTotalPrice = /"totalPrice"\s*:\s*null/i.test(htmlText);
    const hasEmptyCaplaPrice =
      /data-capla-component=["'][^"']*PriceSummaryConfirmationDetails[^"']*["']/i.test(htmlText) && hasNullTotalPrice;
    const hasAddedExcludedTaxes =
      typeof enrichedTrip.taxNotes === 'string' && /excluded taxes added/i.test(enrichedTrip.taxNotes);

    if (!hasEmptyBigNum && !hasEmptyCaplaPrice && !hasAddedExcludedTaxes) {
      return htmlText;
    }

    const rawSubtotal =
      enrichedTrip.subtotal && enrichedTrip.subtotal !== 'N/A' ? String(enrichedTrip.subtotal) : rawTotal;
    const rawTaxes =
      enrichedTrip.taxesFees && enrichedTrip.taxesFees !== 'N/A' ? String(enrichedTrip.taxesFees) : '0.00';
    const taxesUndisclosed =
      Number.parseFloat(rawTaxes) === 0 &&
      (!enrichedTrip.taxNotes ||
        enrichedTrip.taxNotes === 'N/A' ||
        /not itemized/i.test(String(enrichedTrip.taxNotes)));

    const formattedTotal = `${escapeHtml(rawCurrency)} ${escapeHtml(rawTotal)}`;
    const formattedSubtotal = `${escapeHtml(rawCurrency)} ${escapeHtml(rawSubtotal)}`;
    const formattedTaxes = taxesUndisclosed ? 'Not itemized' : `${escapeHtml(rawCurrency)} ${escapeHtml(rawTaxes)}`;
    const safeConfirmation = escapeHtml(
      enrichedTrip.confirmationNumber && enrichedTrip.confirmationNumber !== 'N/A'
        ? `#${enrichedTrip.confirmationNumber}`
        : enrichedTrip.bookingNumber && enrichedTrip.bookingNumber !== 'N/A'
          ? `#${enrichedTrip.bookingNumber}`
          : 'N/A'
    );
    const safeHotel = escapeHtml(enrichedTrip.hotel && enrichedTrip.hotel !== 'N/A' ? enrichedTrip.hotel : 'N/A');
    const safeCity = escapeHtml(enrichedTrip.city && enrichedTrip.city !== 'N/A' ? enrichedTrip.city : 'N/A');
    const safeCountry =
      enrichedTrip.country && enrichedTrip.country !== 'N/A' ? ` (${escapeHtml(enrichedTrip.country)})` : '';
    const safeCheckIn = escapeHtml(
      enrichedTrip.checkIn && enrichedTrip.checkIn !== 'N/A'
        ? enrichedTrip.checkIn
        : enrichedTrip.isoDate && enrichedTrip.isoDate !== 'unknown-date'
          ? enrichedTrip.isoDate
          : 'N/A'
    );
    const safeCheckOut = escapeHtml(
      enrichedTrip.checkOut && enrichedTrip.checkOut !== 'N/A' ? enrichedTrip.checkOut : 'N/A'
    );
    const safeNights =
      enrichedTrip.nights && enrichedTrip.nights !== 'N/A'
        ? ` (${escapeHtml(enrichedTrip.nights)} ${String(enrichedTrip.nights) === '1' ? 'night' : 'nights'})`
        : '';
    const safeStatus = escapeHtml(enrichedTrip.status && enrichedTrip.status !== 'N/A' ? enrichedTrip.status : 'N/A');
    const safePayment = escapeHtml(
      enrichedTrip.paymentMethod && enrichedTrip.paymentMethod !== 'N/A' ? enrichedTrip.paymentMethod : 'N/A'
    );
    const safeTaxNotes = escapeHtml(
      enrichedTrip.taxNotes && enrichedTrip.taxNotes !== 'N/A'
        ? enrichedTrip.taxNotes
        : 'Not itemized by Booking.com'
    );

    const summaryCardHtml =
      '<div data-booking-exporter-summary="1" style="margin:12px 0 16px;padding:14px 16px;border:1px solid #bfdbfe;border-radius:8px;background:#f8fbff;font-family:Arial,Helvetica,sans-serif;color:#0f172a;page-break-inside:avoid;">' +
      '<div style="font-size:14px;font-weight:700;color:#003580;margin-bottom:8px;">Expense &amp; Tax Summary (Booking.com Accounting Attachment)</div>' +
      '<table style="width:100%;border-collapse:collapse;font-size:13px;">' +
      `<tr><td style="padding:4px 0;color:#475569;">Confirmation Number</td><td style="padding:4px 0;text-align:right;font-weight:600;">${safeConfirmation}</td></tr>` +
      `<tr><td style="padding:4px 0;color:#475569;">Property</td><td style="padding:4px 0;text-align:right;font-weight:600;">${safeHotel} &mdash; ${safeCity}${safeCountry}</td></tr>` +
      `<tr><td style="padding:4px 0;color:#475569;">Stay Dates</td><td style="padding:4px 0;text-align:right;font-weight:600;">${safeCheckIn} &rarr; ${safeCheckOut}${safeNights}</td></tr>` +
      `<tr><td style="padding:4px 0;color:#475569;">Status / Payment</td><td style="padding:4px 0;text-align:right;font-weight:600;">${safeStatus} &middot; ${safePayment}</td></tr>` +
      `<tr style="border-top:1px solid #e2e8f0;"><td style="padding:6px 0 3px;color:#475569;">Accommodation Subtotal</td><td style="padding:6px 0 3px;text-align:right;font-weight:600;">${formattedSubtotal}</td></tr>` +
      `<tr><td style="padding:3px 0;color:#475569;">Taxes &amp; Fees (VAT / City Tax)</td><td style="padding:3px 0;text-align:right;font-weight:600;">${formattedTaxes}</td></tr>` +
      `<tr><td style="padding:2px 0 6px;color:#64748b;font-size:11.5px;">Tax Breakdown Note</td><td style="padding:2px 0 6px;text-align:right;color:#64748b;font-size:11.5px;">${safeTaxNotes}</td></tr>` +
      `<tr style="border-top:2px solid #93c5fd;"><td style="padding:8px 0 2px;font-weight:700;color:#003580;">Total Paid (Tax-Inclusive)</td><td style="padding:8px 0 2px;text-align:right;font-size:16px;font-weight:700;color:#003580;">${formattedTotal}</td></tr>` +
      '</table>' +
      '<div style="margin-top:8px;font-size:11px;color:#64748b;">Note: Booking.com confirmation serves as supporting travel expense proof. For a formal VAT invoice (fattura fiscale), contact the accommodation property directly.</div>' +
      '<div class="bke-no-print" style="margin-top:4px;font-size:11px;color:#006ce4;">Tip: Press Ctrl+P (or Cmd+P) and choose &ldquo;Save as PDF&rdquo; to attach this receipt to your expense report.</div>' +
      '</div>';

    let enriched = htmlText;

    const injectedStyle =
      '<style data-booking-exporter-style="1">' +
      (hasEmptyCaplaPrice ? '[data-capla-component*="PriceSummaryConfirmationDetails"]{display:none !important;}' : '') +
      '@media print{.bke-no-print{display:none !important;}}</style>';

    if (/<\/head>/i.test(enriched)) {
      enriched = enriched.replace(/<\/head>/i, `${injectedStyle}</head>`);
    } else {
      enriched = `${injectedStyle}${enriched}`;
    }

    if (hasEmptyBigNum) {
      enriched = enriched.replace(
        /(<div\b[^>]*class=["'][^"']*summary__big-num[^"']*["'][^>]*>)\s*(<\/div>)/i,
        `$1${formattedTotal}$2${summaryCardHtml}`
      );
    } else if (hasEmptyCaplaPrice) {
      enriched = enriched.replace(
        /(<div\b[^>]*data-capla-component=["'][^"']*PriceSummaryConfirmationDetails[^"']*["'][^>]*>)/i,
        `${summaryCardHtml}$1`
      );
    } else if (hasAddedExcludedTaxes) {
      if (/<body[^>]*>/i.test(enriched)) {
        enriched = enriched.replace(/(<body[^>]*>)/i, `$1${summaryCardHtml}`);
      } else {
        enriched = `${summaryCardHtml}${enriched}`;
      }
    }

    return enriched;
  }

  /**
   * Detect whether an HTML response body is actually a Booking.com login wall instead of content.
   * Strips <script>/<style> blocks across the document (up to 2MB) BEFORE checking, and explicitly
   * avoids false positives on logged-in Booking.com pages (which contain an account.booking.com/sso/logout form).
   * @param {string} htmlText
   * @returns {boolean}
   */
  function looksLikeLoginPage(htmlText) {
    if (typeof htmlText !== 'string' || !htmlText) return false;
    const bounded = htmlText.slice(0, 2000000);
    const cleaned = bounded
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script\b[\s\S]*$/gi, ' ')
      .replace(/<style\b[\s\S]*$/gi, ' ');

    // Logged-in Booking.com navbar includes a POST sign-out form to account.booking.com/sso/logout
    const hasLogoutForm =
      /<form\b[^>]*action=["'][^"']*(?:logout|sign-?out)[^"']*["']/i.test(cleaned) ||
      /<form\b[^>]*data-ga=["']Sign out["']/i.test(cleaned);
    const hasPasswordInput = /<input[^>]+type=["']?password["']?/i.test(cleaned);

    if (hasLogoutForm && !hasPasswordInput) {
      return false;
    }

    if (hasPasswordInput) {
      return true;
    }

    // Match login/sign-in form actions only (explicitly excluding /logout and /sign-out)
    if (
      /<form[^>]+action=["'][^"']*(?:\/sign-?in|\/login|account\.booking\.com(?:&#47;|\/)+(?:sign-?in|login|register|authenticate))/i.test(
        cleaned
      )
    ) {
      return true;
    }

    if (/<title[^>]*>[^<]*(?:sign\s*in|log\s*in|accedi|anmelden|connexion|iniciar\s+sesi[oó]n)/i.test(cleaned)) {
      return true;
    }

    const lowerVisible = cleaned.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').toLowerCase();
    return (
      lowerVisible.includes('sign in or create an account') ||
      lowerVisible.includes('enter your email address to sign in') ||
      lowerVisible.includes('your session has expired') ||
      lowerVisible.includes('accedi o crea un account') ||
      lowerVisible.includes('se connecter ou créer un compte') ||
      lowerVisible.includes('anmelden oder konto erstellen')
    );
  }

  /**
   * Sleep helper returning a Promise that resolves early if an AbortSignal fires.
   * @param {number} ms
   * @param {AbortSignal} [signal]
   * @returns {Promise<void>}
   */
  function sleep(ms, signal) {
    return new Promise((resolve) => {
      if (signal && signal.aborted) {
        resolve();
        return;
      }
      const onAbort = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }
    });
  }

  /**
   * Compute a canonical deduplication key for a trip across multi-folder aggregation.
   * @param {object} trip
   * @returns {string}
   */
  function getTripDedupeKey(trip) {
    if (trip && trip.bookingNumber && trip.bookingNumber !== 'N/A') {
      return `bn:${trip.bookingNumber}`;
    }
    if (trip && trip.receiptUrl && trip.receiptUrl !== 'N/A') {
      return `url:${trip.receiptUrl}`;
    }
    return `fallback:${(trip && trip.hotel) || ''}|${(trip && trip.checkIn) || ''}|${(trip && trip.city) || ''}`;
  }

  /**
   * Sequentially fetch and parse Booking.com trip folders with a 400-600ms delay between requests.
   * Aggregates and deduplicates all extracted reservations into a single unified list.
   * Cleanly detects client-side JS-only empty HTML shells, expired sessions, timeouts, and cancellation.
   *
   * @param {Array<{ id: string, tid: string, label: string, url: string }>} folders
   * @param {object} [options]
   * @returns {Promise<{ totalFolders: number, scannedFolders: number, failedFolders: number, clientRenderedFolders: number, emptyShellFolders: string[], cancelled: boolean, sessionExpired: boolean, trips: Array<object>, errors: Array<{ id: string, label: string, reason: string }> }>}
   */
  async function deepScanTripFolders(folders, options = {}) {
    const queue = Array.isArray(folders) ? folders : [];
    const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    const parseHtmlImpl =
      options.parseHtmlImpl ||
      ((htmlText) => {
        if (typeof DOMParser === 'undefined') {
          throw new Error('DOMParser is unavailable in this environment.');
        }
        return new DOMParser().parseFromString(htmlText, 'text/html');
      });
    const extractTripsImpl =
      options.extractTripsImpl ||
      (typeof globalThis !== 'undefined' && globalThis.BookingParser
        ? globalThis.BookingParser.extractTripsFromDocument
        : null);
    const delayImpl = options.delayImpl || sleep;
    const randomFn = options.randomFn || Math.random;
    const minDelayMs = typeof options.minDelayMs === 'number' ? options.minDelayMs : MIN_DELAY_MS;
    const maxDelayMs = typeof options.maxDelayMs === 'number' ? options.maxDelayMs : MAX_DELAY_MS;
    const timeoutMs = typeof options.timeoutMs === 'number' ? options.timeoutMs : DEFAULT_FETCH_TIMEOUT_MS;
    const externalSignal = options.signal || null;
    const isCancelled = () =>
      Boolean((typeof options.isCancelled === 'function' && options.isCancelled()) || (externalSignal && externalSignal.aborted));
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};

    const mergedTrips = [];
    const seenKeys = new Set();
    let syntheticSeq = 0;

    const appendTripUnique = (trip, fallbackCity) => {
      if (!trip) return;
      const key = getTripDedupeKey(trip);
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      syntheticSeq += 1;
      const enrichedCity =
        trip.city && trip.city !== 'N/A'
          ? trip.city
          : fallbackCity && !/^Trip Folder \d+$/i.test(fallbackCity)
            ? fallbackCity
            : 'N/A';
      const stableId =
        trip.bookingNumber && trip.bookingNumber !== 'N/A'
          ? `booking-${trip.bookingNumber}`
          : `trip-${syntheticSeq}`;
      mergedTrips.push({
        ...trip,
        id: stableId,
        city: enrichedCity
      });
    };

    for (const existing of Array.isArray(options.existingTrips) ? options.existingTrips : []) {
      appendTripUnique(existing, '');
    }

    const result = {
      totalFolders: queue.length,
      scannedFolders: 0,
      failedFolders: 0,
      clientRenderedFolders: 0,
      emptyShellFolders: [],
      cancelled: false,
      sessionExpired: false,
      trips: mergedTrips,
      errors: []
    };

    if (queue.length === 0) {
      return result;
    }

    let hasMadeNetworkRequest = false;

    for (let i = 0; i < queue.length; i += 1) {
      if (isCancelled()) {
        result.cancelled = true;
        break;
      }

      const folder = queue[i];
      const folderLabel = (folder && folder.label) || `Folder ${i + 1}`;
      const folderId = (folder && folder.id) || `folder-${i + 1}`;

      if (!isValidTripFolderUrl(folder && folder.url)) {
        result.failedFolders += 1;
        result.errors.push({
          id: folderId,
          label: folderLabel,
          reason: 'Invalid or off-origin Booking.com trip folder URL.'
        });
        continue;
      }

      if (!fetchImpl || typeof extractTripsImpl !== 'function') {
        result.failedFolders += 1;
        result.errors.push({
          id: folderId,
          label: folderLabel,
          reason: 'Deep Scan runtime or parser unavailable.'
        });
        continue;
      }

      if (hasMadeNetworkRequest) {
        const waitMs = computeRateLimitDelay(minDelayMs, maxDelayMs, randomFn);
        onProgress({
          current: i,
          total: queue.length,
          folder,
          phase: 'waiting',
          delayMs: waitMs,
          tripsFound: mergedTrips.length
        });
        await delayImpl(waitMs, externalSignal);
        if (isCancelled()) {
          result.cancelled = true;
          break;
        }
      }

      onProgress({
        current: i + 1,
        total: queue.length,
        folder,
        phase: 'scanning',
        tripsFound: mergedTrips.length
      });

      hasMadeNetworkRequest = true;

      const itemController = typeof AbortController !== 'undefined' ? new AbortController() : null;
      let timedOut = false;
      let timeoutHandle = null;
      const onExternalAbort = () => {
        if (itemController && !itemController.signal.aborted) {
          itemController.abort('cancelled');
        }
      };

      if (itemController && externalSignal) {
        if (externalSignal.aborted) {
          result.cancelled = true;
          break;
        }
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
      if (itemController && timeoutMs > 0) {
        timeoutHandle = setTimeout(() => {
          timedOut = true;
          itemController.abort('timeout');
        }, timeoutMs);
      }

      try {
        const fetchOptions = {
          method: 'GET',
          credentials: 'include',
          redirect: 'follow'
        };
        if (itemController) {
          fetchOptions.signal = itemController.signal;
        }

        const response = await fetchImpl(folder.url, fetchOptions);

        if (isCancelled()) {
          result.cancelled = true;
          break;
        }

        if (response.status === 401 || response.status === 403 || isSignInUrl(response.url)) {
          result.sessionExpired = true;
          result.failedFolders += 1;
          result.errors.push({
            id: folderId,
            label: folderLabel,
            reason: 'Booking.com session expired. Please sign in again.'
          });
          break;
        }

        if (response.url && !isAllowedResponseOrigin(response.url)) {
          result.failedFolders += 1;
          result.errors.push({
            id: folderId,
            label: folderLabel,
            reason: 'Blocked unexpected redirect outside secure.booking.com.'
          });
          continue;
        }

        if (!response.ok) {
          const reason =
            response.status === 429
              ? 'HTTP 429: Rate limited by Booking.com.'
              : `HTTP ${response.status}: Failed to load trip folder.`;
          result.failedFolders += 1;
          result.errors.push({ id: folderId, label: folderLabel, reason });
          continue;
        }

        const htmlText = await response.text();
        if (isCancelled()) {
          result.cancelled = true;
          break;
        }

        const parsedDoc = parseHtmlImpl(htmlText, response.url || folder.url);
        const extracted = extractTripsImpl(parsedDoc, response.url || folder.url);
        const foundTrips = extracted && Array.isArray(extracted.trips) ? extracted.trips : [];

        // Check login wall ONLY when no bookings were extracted (prevents false positives on logged-in pages)
        if (foundTrips.length === 0 && looksLikeLoginPage(htmlText)) {
          result.sessionExpired = true;
          result.failedFolders += 1;
          result.errors.push({
            id: folderId,
            label: folderLabel,
            reason: 'Booking.com returned a sign-in page (session expired).'
          });
          break;
        }

        result.scannedFolders += 1;
        if (foundTrips.length === 0) {
          // Folder returned HTTP 200 non-login HTML with 0 static bookings -> likely client-side JS shell
          result.clientRenderedFolders += 1;
          result.emptyShellFolders.push(folderLabel);
        } else {
          for (const trip of foundTrips) {
            appendTripUnique(trip, folderLabel);
          }
        }
      } catch (err) {
        if (isCancelled()) {
          result.cancelled = true;
          break;
        }
        if (timedOut) {
          result.failedFolders += 1;
          result.errors.push({
            id: folderId,
            label: folderLabel,
            reason: `Request timed out after ${Math.round(timeoutMs / 1000)}s.`
          });
          continue;
        }

        if (err instanceof TypeError) {
          let detectedAuthRedirect = false;
          try {
            const probe = await fetchImpl(folder.url, {
              method: 'GET',
              credentials: 'include',
              redirect: 'manual',
              signal: itemController ? itemController.signal : undefined
            });
            if (probe && (probe.type === 'opaqueredirect' || (probe.status >= 300 && probe.status < 400))) {
              detectedAuthRedirect = true;
            }
          } catch (_probeErr) {
            // Network truly unavailable
          }

          if (detectedAuthRedirect) {
            result.sessionExpired = true;
            result.failedFolders += 1;
            result.errors.push({
              id: folderId,
              label: folderLabel,
              reason: 'Booking.com redirected to sign-in (session expired).'
            });
            break;
          }
        }

        result.failedFolders += 1;
        result.errors.push({
          id: folderId,
          label: folderLabel,
          reason: err instanceof Error ? err.message : 'Network error while scanning folder.'
        });
      } finally {
        if (timeoutHandle) clearTimeout(timeoutHandle);
        if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }

    onProgress({
      current: result.scannedFolders + result.failedFolders,
      total: queue.length,
      folder: null,
      phase: 'done',
      tripsFound: mergedTrips.length
    });

    return result;
  }

  /**
   * Check whether a trip still lacks receipt-level accounting metadata (Confirmation_Number or Country)
   * and has a valid Booking.com receipt URL that can be fetched for enrichment.
   * @param {object} trip
   * @returns {boolean}
   */
  function needsReceiptEnrichment(trip) {
    if (!trip || trip._receiptEnriched) return false;
    if (!isValidReceiptUrl(trip.receiptUrl)) return false;
    const missingConf = !trip.confirmationNumber || trip.confirmationNumber === 'N/A';
    const missingCountry = !trip.country || trip.country === 'N/A';
    const missingCity = !trip.city || trip.city === 'N/A';
    return missingConf || missingCountry || missingCity;
  }

  /**
   * Sequentially fetch Booking.com receipt pages (400-600ms rate limit) to enrich selected trips
   * with Confirmation_Number, Country, official City, Payment_Method, and receipt-level tax breakdown
   * before CSV export — without downloading files to disk.
   *
   * @param {Array<object>} trips
   * @param {object} [options]
   * @returns {Promise<{ total: number, enriched: number, skipped: number, failed: number, cancelled: boolean, sessionExpired: boolean, trips: Array<object>, errors: Array<{ id: string, hotel: string, reason: string }> }>}
   */
  async function enrichTripsFromReceipts(trips, options = {}) {
    const queue = Array.isArray(trips) ? trips.map((t) => ({ ...t })) : [];
    const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    const delayImpl = options.delayImpl || sleep;
    const randomFn = options.randomFn || Math.random;
    const minDelayMs = typeof options.minDelayMs === 'number' ? options.minDelayMs : MIN_DELAY_MS;
    const maxDelayMs = typeof options.maxDelayMs === 'number' ? options.maxDelayMs : MAX_DELAY_MS;
    const timeoutMs = typeof options.timeoutMs === 'number' ? options.timeoutMs : DEFAULT_FETCH_TIMEOUT_MS;
    const externalSignal = options.signal || null;
    const isCancelled = () =>
      Boolean((typeof options.isCancelled === 'function' && options.isCancelled()) || (externalSignal && externalSignal.aborted));
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
    const onTripEnriched = typeof options.onTripEnriched === 'function' ? options.onTripEnriched : () => {};

    const toFetchIndices = [];
    for (let i = 0; i < queue.length; i += 1) {
      if (needsReceiptEnrichment(queue[i])) {
        toFetchIndices.push(i);
      }
    }

    const result = {
      total: toFetchIndices.length,
      enriched: 0,
      skipped: queue.length - toFetchIndices.length,
      failed: 0,
      cancelled: false,
      sessionExpired: false,
      trips: queue,
      errors: []
    };

    if (toFetchIndices.length === 0 || !fetchImpl) {
      return result;
    }

    let hasMadeNetworkRequest = false;

    for (let step = 0; step < toFetchIndices.length; step += 1) {
      if (isCancelled()) {
        result.cancelled = true;
        break;
      }

      const idx = toFetchIndices[step];
      const trip = queue[idx];
      const hotelLabel = (trip && trip.hotel) || 'Unknown Hotel';
      const tripId = (trip && trip.id) || `trip-${idx + 1}`;

      if (hasMadeNetworkRequest) {
        const waitMs = computeRateLimitDelay(minDelayMs, maxDelayMs, randomFn);
        onProgress({
          current: step,
          total: toFetchIndices.length,
          trip,
          phase: 'waiting',
          delayMs: waitMs
        });
        await delayImpl(waitMs, externalSignal);
        if (isCancelled()) {
          result.cancelled = true;
          break;
        }
      }

      onProgress({
        current: step + 1,
        total: toFetchIndices.length,
        trip,
        phase: 'enriching'
      });

      hasMadeNetworkRequest = true;

      const itemController = typeof AbortController !== 'undefined' ? new AbortController() : null;
      let timedOut = false;
      let timeoutHandle = null;
      const onExternalAbort = () => {
        if (itemController && !itemController.signal.aborted) {
          itemController.abort('cancelled');
        }
      };

      if (itemController && externalSignal) {
        if (externalSignal.aborted) {
          result.cancelled = true;
          break;
        }
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
      if (itemController && timeoutMs > 0) {
        timeoutHandle = setTimeout(() => {
          timedOut = true;
          itemController.abort('timeout');
        }, timeoutMs);
      }

      try {
        const fetchOptions = {
          method: 'GET',
          credentials: 'include',
          redirect: 'follow'
        };
        if (itemController) {
          fetchOptions.signal = itemController.signal;
        }

        const response = await fetchImpl(trip.receiptUrl, fetchOptions);
        if (isCancelled()) {
          result.cancelled = true;
          break;
        }

        if (response.status === 401 || response.status === 403 || isSignInUrl(response.url)) {
          result.sessionExpired = true;
          result.failed += 1;
          result.errors.push({ id: tripId, hotel: hotelLabel, reason: 'Booking.com session expired.' });
          break;
        }

        if (response.url && !isAllowedResponseOrigin(response.url)) {
          result.failed += 1;
          result.errors.push({ id: tripId, hotel: hotelLabel, reason: 'Blocked unexpected redirect.' });
          continue;
        }

        if (!response.ok) {
          result.failed += 1;
          result.errors.push({
            id: tripId,
            hotel: hotelLabel,
            reason: response.status === 429 ? 'HTTP 429: Rate limited.' : `HTTP ${response.status}`
          });
          continue;
        }

        const htmlText = await response.text();
        if (isCancelled()) {
          result.cancelled = true;
          break;
        }

        if (looksLikeLoginPage(htmlText)) {
          result.sessionExpired = true;
          result.failed += 1;
          result.errors.push({ id: tripId, hotel: hotelLabel, reason: 'Session expired (sign-in page).' });
          break;
        }

        const enrichedTrip = extractReceiptAccountingDetails(htmlText, trip);
        queue[idx] = enrichedTrip;
        onTripEnriched(enrichedTrip);
        result.enriched += 1;
      } catch (err) {
        if (isCancelled()) {
          result.cancelled = true;
          break;
        }
        result.failed += 1;
        result.errors.push({
          id: tripId,
          hotel: hotelLabel,
          reason: timedOut ? 'Request timed out.' : err instanceof Error ? err.message : 'Network error.'
        });
      } finally {
        if (timeoutHandle) clearTimeout(timeoutHandle);
        if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }

    onProgress({
      current: result.enriched + result.failed,
      total: toFetchIndices.length,
      trip: null,
      phase: 'done'
    });

    return result;
  }

  /**
   * Sequentially fetch and download receipts with a 400-600ms delay between consecutive HTTP requests.
   * Supports AbortController timeouts and immediate user cancellation, enforces post-redirect origin
   * pinning, detects expired sessions (including cross-origin CORS redirects), and isolates per-item errors.
   *
   * @param {Array<object>} trips
   * @param {object} [options]
   * @returns {Promise<{ total: number, succeeded: number, failed: number, cancelled: boolean, sessionExpired: boolean, errors: Array<{ id: string, hotel: string, reason: string }> }>}
   */
  async function downloadReceiptsSequentially(trips, options = {}) {
    const queue = Array.isArray(trips) ? trips : [];
    const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    const saveFileImpl = options.saveFileImpl;
    const delayImpl = options.delayImpl || sleep;
    const randomFn = options.randomFn || Math.random;
    const minDelayMs = typeof options.minDelayMs === 'number' ? options.minDelayMs : MIN_DELAY_MS;
    const maxDelayMs = typeof options.maxDelayMs === 'number' ? options.maxDelayMs : MAX_DELAY_MS;
    const timeoutMs = typeof options.timeoutMs === 'number' ? options.timeoutMs : DEFAULT_FETCH_TIMEOUT_MS;
    const externalSignal = options.signal || null;
    const isCancelled = () =>
      Boolean((typeof options.isCancelled === 'function' && options.isCancelled()) || (externalSignal && externalSignal.aborted));
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};

    const result = {
      total: queue.length,
      succeeded: 0,
      failed: 0,
      cancelled: false,
      sessionExpired: false,
      errors: []
    };

    if (queue.length === 0) {
      return result;
    }

    const usedNames = new Set();
    let hasMadeNetworkRequest = false;

    for (let i = 0; i < queue.length; i += 1) {
      if (isCancelled()) {
        result.cancelled = true;
        break;
      }

      const trip = queue[i];
      const hotelLabel = (trip && trip.hotel) || 'Unknown Hotel';
      const tripId = (trip && trip.id) || `trip-${i + 1}`;

      if (!isValidReceiptUrl(trip && trip.receiptUrl)) {
        result.failed += 1;
        result.errors.push({
          id: tripId,
          hotel: hotelLabel,
          reason: 'Invalid or missing Booking.com receipt URL.'
        });
        continue;
      }

      if (!fetchImpl || typeof saveFileImpl !== 'function') {
        result.failed += 1;
        result.errors.push({
          id: tripId,
          hotel: hotelLabel,
          reason: 'Download runtime unavailable.'
        });
        continue;
      }

      if (hasMadeNetworkRequest) {
        const waitMs = computeRateLimitDelay(minDelayMs, maxDelayMs, randomFn);
        onProgress({
          current: i,
          total: queue.length,
          trip,
          phase: 'waiting',
          delayMs: waitMs,
          succeeded: result.succeeded,
          failed: result.failed
        });
        await delayImpl(waitMs, externalSignal);
        if (isCancelled()) {
          result.cancelled = true;
          break;
        }
      }

      onProgress({
        current: i + 1,
        total: queue.length,
        trip,
        phase: 'downloading',
        succeeded: result.succeeded,
        failed: result.failed
      });

      hasMadeNetworkRequest = true;

      const itemController = typeof AbortController !== 'undefined' ? new AbortController() : null;
      let timedOut = false;
      let timeoutHandle = null;
      const onExternalAbort = () => {
        if (itemController && !itemController.signal.aborted) {
          itemController.abort('cancelled');
        }
      };

      if (itemController && externalSignal) {
        if (externalSignal.aborted) {
          result.cancelled = true;
          break;
        }
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
      if (itemController && timeoutMs > 0) {
        timeoutHandle = setTimeout(() => {
          timedOut = true;
          itemController.abort('timeout');
        }, timeoutMs);
      }

      try {
        const fetchOptions = {
          method: 'GET',
          credentials: 'include',
          redirect: 'follow'
        };
        if (itemController) {
          fetchOptions.signal = itemController.signal;
        }

        const response = await fetchImpl(trip.receiptUrl, fetchOptions);

        if (isCancelled()) {
          result.cancelled = true;
          break;
        }

        if (response.status === 401 || response.status === 403 || isSignInUrl(response.url)) {
          result.sessionExpired = true;
          result.failed += 1;
          result.errors.push({
            id: tripId,
            hotel: hotelLabel,
            reason: 'Booking.com session expired. Please sign in again.'
          });
          break;
        }

        if (response.url && !isAllowedResponseOrigin(response.url)) {
          result.failed += 1;
          result.errors.push({
            id: tripId,
            hotel: hotelLabel,
            reason: 'Blocked unexpected redirect outside secure.booking.com.'
          });
          continue;
        }

        if (!response.ok) {
          const reason =
            response.status === 429
              ? 'HTTP 429: Rate limited by Booking.com.'
              : `HTTP ${response.status}: Failed to fetch receipt.`;
          result.failed += 1;
          result.errors.push({ id: tripId, hotel: hotelLabel, reason });
          continue;
        }

        const contentType =
          response.headers && typeof response.headers.get === 'function'
            ? (response.headers.get('content-type') || '').toLowerCase()
            : 'text/html';

        if (contentType.includes('application/pdf')) {
          const buffer = await response.arrayBuffer();
          if (isCancelled()) {
            result.cancelled = true;
            break;
          }
          const filename = buildReceiptFilename(trip, 'pdf', usedNames);
          await saveFileImpl(buffer, filename, 'application/pdf');
          result.succeeded += 1;
        } else {
          const htmlText = await response.text();
          if (isCancelled()) {
            result.cancelled = true;
            break;
          }
          if (looksLikeLoginPage(htmlText)) {
            result.sessionExpired = true;
            result.failed += 1;
            result.errors.push({
              id: tripId,
              hotel: hotelLabel,
              reason: 'Booking.com returned a sign-in page (session expired).'
            });
            break;
          }
          const enrichedTrip = extractReceiptAccountingDetails(htmlText, trip);
          if (typeof options.onTripEnriched === 'function') {
            options.onTripEnriched(enrichedTrip);
          }
          const filename = buildReceiptFilename(enrichedTrip, 'html', usedNames);
          const finalHtml = enrichOfflineReceiptHtml(htmlText, enrichedTrip);
          await saveFileImpl(finalHtml, filename, 'text/html;charset=utf-8');
          result.succeeded += 1;
        }
      } catch (err) {
        if (isCancelled()) {
          result.cancelled = true;
          break;
        }
        if (timedOut) {
          result.failed += 1;
          result.errors.push({
            id: tripId,
            hotel: hotelLabel,
            reason: `Request timed out after ${Math.round(timeoutMs / 1000)}s.`
          });
          continue;
        }

        if (err instanceof TypeError) {
          let detectedAuthRedirect = false;
          try {
            const probe = await fetchImpl(trip.receiptUrl, {
              method: 'GET',
              credentials: 'include',
              redirect: 'manual',
              signal: itemController ? itemController.signal : undefined
            });
            if (probe && (probe.type === 'opaqueredirect' || (probe.status >= 300 && probe.status < 400))) {
              detectedAuthRedirect = true;
            }
          } catch (_probeErr) {
            // Network truly unavailable
          }

          if (detectedAuthRedirect) {
            result.sessionExpired = true;
            result.failed += 1;
            result.errors.push({
              id: tripId,
              hotel: hotelLabel,
              reason: 'Booking.com redirected to sign-in (session expired).'
            });
            break;
          }
        }

        result.failed += 1;
        result.errors.push({
          id: tripId,
          hotel: hotelLabel,
          reason: err instanceof Error ? err.message : 'Network error during download.'
        });
      } finally {
        if (timeoutHandle) clearTimeout(timeoutHandle);
        if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }

    onProgress({
      current: result.succeeded + result.failed,
      total: queue.length,
      trip: null,
      phase: 'done',
      succeeded: result.succeeded,
      failed: result.failed
    });

    return result;
  }

  /**
   * Save a Blob via chrome.downloads.download and revoke its Object URL safely
   * without leaking listeners or fallback timers.
   * @param {string|ArrayBuffer} content
   * @param {string} filename
   * @param {string} mimeType
   * @returns {Promise<number>}
   */
  function triggerChromeDownload(content, filename, mimeType) {
    return new Promise((resolve, reject) => {
      const blob = new Blob([content], { type: mimeType });
      const objectUrl = URL.createObjectURL(blob);

      const scheduleRevoke = (downloadId) => {
        let revoked = false;
        let fallbackTimer = null;
        let listener = null;

        const revokeOnce = () => {
          if (revoked) return;
          revoked = true;
          if (fallbackTimer !== null) {
            clearTimeout(fallbackTimer);
            fallbackTimer = null;
          }
          if (listener && chrome.downloads && chrome.downloads.onChanged) {
            chrome.downloads.onChanged.removeListener(listener);
            listener = null;
          }
          URL.revokeObjectURL(objectUrl);
        };

        if (chrome.downloads && chrome.downloads.onChanged) {
          listener = (delta) => {
            if (
              delta.id === downloadId &&
              delta.state &&
              (delta.state.current === 'complete' || delta.state.current === 'interrupted')
            ) {
              revokeOnce();
            }
          };
          chrome.downloads.onChanged.addListener(listener);
        }

        fallbackTimer = setTimeout(revokeOnce, 60000);
      };

      try {
        chrome.downloads.download(
          {
            url: objectUrl,
            filename,
            saveAs: false
          },
          (downloadId) => {
            if (chrome.runtime.lastError || typeof downloadId !== 'number') {
              URL.revokeObjectURL(objectUrl);
              reject(
                new Error((chrome.runtime.lastError && chrome.runtime.lastError.message) || 'Chrome download failed.')
              );
              return;
            }
            scheduleRevoke(downloadId);
            resolve(downloadId);
          }
        );
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    });
  }

  /**
   * Format price + currency cleanly for UI display.
   * @param {object} trip
   * @returns {string}
   */
  function formatDisplayPrice(trip) {
    const amt =
      trip && trip.amount !== undefined && trip.amount !== null && trip.amount !== '' && trip.amount !== 'N/A'
        ? trip.amount
        : trip && trip.price;
    if (!amt || amt === 'N/A') return 'Price N/A';
    if (!trip.currency || trip.currency === 'N/A') return String(amt);
    return `${trip.currency} ${amt}`;
  }

  /**
   * Format Check_In / Check_Out cleanly for popup trip card display.
   * @param {object} trip
   * @returns {string}
   */
  function formatDisplayDates(trip) {
    if (!trip) return 'N/A';
    if (trip.checkIn && trip.checkIn !== 'N/A') {
      return trip.checkOut && trip.checkOut !== 'N/A'
        ? `${trip.checkIn} -> ${trip.checkOut}`
        : trip.checkIn;
    }
    return trip.date || 'N/A';
  }

  /**
   * Compute a concise selection total summary when all priced selected trips share one currency.
   * @param {Array<object>} selectedTrips
   * @returns {string}
   */
  function formatSelectionTotal(selectedTrips) {
    if (!Array.isArray(selectedTrips) || selectedTrips.length === 0) return '';
    const currencies = new Set();
    let sum = 0;
    let countPriced = 0;

    for (const t of selectedTrips) {
      const raw =
        t && t.totalAmount && t.totalAmount !== 'N/A'
          ? t.totalAmount
          : t && t.amount && t.amount !== 'N/A'
            ? t.amount
            : t && t.price;
      const num = Number.parseFloat(raw);
      if (Number.isFinite(num) && t && t.currency && t.currency !== 'N/A') {
        currencies.add(t.currency);
        sum += num;
        countPriced += 1;
      }
    }

    if (countPriced === 0) return '';
    if (currencies.size === 1) {
      const [curr] = Array.from(currencies);
      return `${curr} ${sum.toFixed(2)}`;
    }
    return 'multi-currency';
  }

  // =========================
  // Browser Popup UI Controller
  // =========================
  function initBrowserUi() {
    const dom = {
      helpBtn: document.getElementById('help-btn'),
      helpCard: document.getElementById('help-card'),
      closeHelpBtn: document.getElementById('close-help-btn'),
      rescanBtn: document.getElementById('rescan-btn'),
      alertBanner: document.getElementById('alert-banner'),
      alertTitle: document.getElementById('alert-title'),
      alertMessage: document.getElementById('alert-message'),
      stateLoading: document.getElementById('state-loading'),
      stateIncompatible: document.getElementById('state-incompatible'),
      stateEmpty: document.getElementById('state-empty'),
      stateReady: document.getElementById('state-ready'),
      emptyBadge: document.getElementById('empty-badge'),
      emptyHeading: document.getElementById('empty-heading'),
      emptyText: document.getElementById('empty-text'),
      openMyTripsBtn: document.getElementById('open-mytrips-btn'),
      deepScanBtn: document.getElementById('deep-scan-btn'),
      readyDeepScanBtn: document.getElementById('ready-deep-scan-btn'),
      emptyRescanBtn: document.getElementById('empty-rescan-btn'),
      reloadTabBtn: document.getElementById('reload-tab-btn'),
      selectAllCheckbox: document.getElementById('select-all-checkbox'),
      selectionSummary: document.getElementById('selection-summary'),
      totalBadge: document.getElementById('total-badge'),
      progressCard: document.getElementById('progress-card'),
      progressLabel: document.getElementById('progress-label'),
      progressCounter: document.getElementById('progress-counter'),
      progressBarTrack: document.getElementById('progress-bar-track'),
      progressBarFill: document.getElementById('progress-bar-fill'),
      progressDetail: document.getElementById('progress-detail'),
      cancelQueueBtn: document.getElementById('cancel-queue-btn'),
      summaryCard: document.getElementById('summary-card'),
      summaryText: document.getElementById('summary-text'),
      summaryErrors: document.getElementById('summary-errors'),
      tripsList: document.getElementById('trips-list'),
      csvDelimiterSelect: document.getElementById('csv-delimiter-select'),
      exportCsvBtn: document.getElementById('export-csv-btn'),
      downloadReceiptsBtn: document.getElementById('download-receipts-btn')
    };

    let currentTabId = null;
    let trips = [];
    let tripFolders = [];
    let selectedIds = new Set();
    let isBusy = false;
    let activeAbortController = null;
    let scanGeneration = 0;

    function clearChildren(el) {
      while (el.firstChild) {
        el.removeChild(el.firstChild);
      }
    }

    function showAlert(title, message, variant = 'error') {
      dom.alertTitle.textContent = title;
      dom.alertMessage.textContent = message;
      dom.alertBanner.classList.remove('hidden', 'alert-warn');
      if (variant === 'warn') {
        dom.alertBanner.classList.add('alert-warn');
      }
    }

    function hideAlert() {
      dom.alertBanner.classList.add('hidden');
      dom.alertTitle.textContent = '';
      dom.alertMessage.textContent = '';
    }

    function setViewState(viewName) {
      dom.stateLoading.classList.toggle('hidden', viewName !== 'loading');
      dom.stateIncompatible.classList.toggle('hidden', viewName !== 'incompatible');
      dom.stateEmpty.classList.toggle('hidden', viewName !== 'empty');
      dom.stateReady.classList.toggle('hidden', viewName !== 'ready');
    }

    function getSelectedTrips() {
      return trips.filter((t) => selectedIds.has(t.id));
    }

    function updateSelectionControls() {
      const selected = getSelectedTrips();
      const selectedCount = selected.length;
      const totalCount = trips.length;
      const totalStr = formatSelectionTotal(selected);

      dom.selectionSummary.textContent = totalStr
        ? `${selectedCount}/${totalCount} selected · ${totalStr}`
        : `${selectedCount} of ${totalCount} selected`;
      dom.totalBadge.textContent = `${totalCount} ${totalCount === 1 ? 'trip' : 'trips'}`;
      dom.selectAllCheckbox.checked = totalCount > 0 && selectedCount === totalCount;
      dom.selectAllCheckbox.indeterminate = selectedCount > 0 && selectedCount < totalCount;

      if (tripFolders.length > 0) {
        dom.readyDeepScanBtn.textContent = `Scan +${tripFolders.length} ${tripFolders.length === 1 ? 'folder' : 'folders'}`;
        dom.readyDeepScanBtn.classList.remove('hidden');
        dom.readyDeepScanBtn.disabled = isBusy;
      } else {
        dom.readyDeepScanBtn.classList.add('hidden');
      }

      dom.exportCsvBtn.disabled = isBusy || selectedCount === 0;
      dom.downloadReceiptsBtn.disabled = isBusy || selectedCount === 0;
      dom.downloadReceiptsBtn.textContent =
        selectedCount > 0 ? `Download Receipts (${selectedCount})` : 'Download Receipts';
      dom.csvDelimiterSelect.disabled = isBusy;
      dom.rescanBtn.disabled = isBusy;
      dom.deepScanBtn.disabled = isBusy;
      dom.emptyRescanBtn.disabled = isBusy;
    }

    function renderTripsList() {
      clearChildren(dom.tripsList);

      for (const trip of trips) {
        const li = document.createElement('li');
        li.className = 'trip-card';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'trip-checkbox';
        checkbox.checked = selectedIds.has(trip.id);
        checkbox.disabled = isBusy;
        checkbox.setAttribute('aria-label', `Select ${trip.hotel}`);
        checkbox.addEventListener('change', () => {
          if (checkbox.checked) {
            selectedIds.add(trip.id);
          } else {
            selectedIds.delete(trip.id);
          }
          updateSelectionControls();
        });

        const body = document.createElement('div');
        body.className = 'trip-body';

        const topRow = document.createElement('div');
        topRow.className = 'trip-top-row';

        const hotelEl = document.createElement('h3');
        hotelEl.className = 'trip-hotel';
        hotelEl.textContent = trip.hotel;
        hotelEl.title = trip.hotel;

        const priceEl = document.createElement('span');
        priceEl.className = 'trip-price';
        priceEl.textContent = formatDisplayPrice(trip);

        topRow.appendChild(hotelEl);
        topRow.appendChild(priceEl);

        const metaRow = document.createElement('div');
        metaRow.className = 'trip-meta-row';

        const dateEl = document.createElement('span');
        dateEl.className = 'trip-date';
        dateEl.textContent = formatDisplayDates(trip);
        dateEl.title = trip.date || formatDisplayDates(trip);

        const cityEl = document.createElement('span');
        cityEl.className = 'trip-city';
        cityEl.textContent = trip.city;
        cityEl.title = trip.city;

        metaRow.appendChild(dateEl);
        metaRow.appendChild(cityEl);

        body.appendChild(topRow);
        body.appendChild(metaRow);

        const hasStatus = trip.status && trip.status !== 'N/A';
        const hasTaxes =
          trip.taxesFees &&
          trip.taxesFees !== 'N/A' &&
          Number.parseFloat(trip.taxesFees) > 0 &&
          trip.currency &&
          trip.currency !== 'N/A';
        const hasConf = trip.confirmationNumber && trip.confirmationNumber !== 'N/A';
        const missingReceipt = !isValidReceiptUrl(trip.receiptUrl);
        if (hasStatus || hasTaxes || hasConf || missingReceipt) {
          const subRow = document.createElement('div');
          subRow.className = 'trip-sub-row';

          if (hasStatus) {
            const statusPill = document.createElement('span');
            statusPill.className = 'trip-status-pill';
            statusPill.textContent = trip.status;
            subRow.appendChild(statusPill);
          }

          if (hasTaxes) {
            const taxPill = document.createElement('span');
            taxPill.className = 'trip-tax-pill';
            taxPill.textContent = `Tax: ${trip.currency} ${trip.taxesFees}`;
            taxPill.title = trip.taxNotes || '';
            subRow.appendChild(taxPill);
          }

          if (hasConf) {
            const confPill = document.createElement('span');
            confPill.className = 'trip-conf-pill';
            confPill.textContent = `#${trip.confirmationNumber}`;
            subRow.appendChild(confPill);
          }

          if (missingReceipt) {
            const noteEl = document.createElement('span');
            noteEl.className = 'trip-status-note';
            noteEl.textContent = 'Receipt link unavailable';
            subRow.appendChild(noteEl);
          }

          body.appendChild(subRow);
        }

        li.appendChild(checkbox);
        li.appendChild(body);
        dom.tripsList.appendChild(li);
      }

      updateSelectionControls();
    }

    function renderSummary(text, variant = 'success', errorItems = []) {
      dom.summaryCard.classList.remove('hidden', 'summary-partial', 'summary-error');
      if (variant === 'partial') dom.summaryCard.classList.add('summary-partial');
      if (variant === 'error') dom.summaryCard.classList.add('summary-error');

      dom.summaryText.textContent = text;
      clearChildren(dom.summaryErrors);
      if (errorItems.length > 0) {
        for (const msg of errorItems) {
          const li = document.createElement('li');
          li.textContent = msg;
          dom.summaryErrors.appendChild(li);
        }
        dom.summaryErrors.classList.remove('hidden');
      } else {
        dom.summaryErrors.classList.add('hidden');
      }
    }

    function renderDownloadSummary(result) {
      const errorLines = result.errors.map((err) => `${err.hotel}: ${err.reason}`);
      if (result.sessionExpired) {
        renderSummary(
          `Session expired after ${result.succeeded} of ${result.total} receipt(s). Please sign in to Booking.com and retry.`,
          'error',
          errorLines
        );
      } else if (result.cancelled) {
        renderSummary(
          `Download cancelled. Saved ${result.succeeded} of ${result.total} receipt(s).`,
          'partial',
          errorLines
        );
      } else if (result.failed > 0 && result.succeeded > 0) {
        renderSummary(
          `Completed with partial failures: ${result.succeeded} saved, ${result.failed} failed.`,
          'partial',
          errorLines
        );
      } else if (result.failed > 0 && result.succeeded === 0) {
        renderSummary(`All ${result.failed} receipt download(s) failed.`, 'error', errorLines);
      } else {
        renderSummary(
          `Successfully downloaded ${result.succeeded} receipt${result.succeeded === 1 ? '' : 's'}.`,
          'success',
          []
        );
      }
    }

    function queryActiveTab() {
      return new Promise((resolve, reject) => {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          resolve(tabs && tabs.length > 0 ? tabs[0] : null);
        });
      });
    }

    function sendScanMessage(tabId) {
      return new Promise((resolve, reject) => {
        chrome.tabs.sendMessage(tabId, { type: 'SCAN_TRIPS' }, (response) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          resolve(response);
        });
      });
    }

    async function scanActiveTab() {
      if (isBusy) return;
      const generation = ++scanGeneration;

      hideAlert();
      dom.summaryCard.classList.add('hidden');
      dom.progressCard.classList.add('hidden');
      dom.reloadTabBtn.classList.add('hidden');
      dom.deepScanBtn.classList.add('hidden');
      dom.emptyBadge.className = 'state-badge state-badge-muted';
      dom.emptyBadge.textContent = '0';
      setViewState('loading');

      try {
        const tab = await queryActiveTab();
        if (generation !== scanGeneration) return;

        if (!tab || !isMyTripsUrl(tab.url || '')) {
          currentTabId = null;
          setViewState('incompatible');
          return;
        }

        currentTabId = tab.id;
        let response;
        try {
          response = await sendScanMessage(tab.id);
        } catch (_connErr) {
          if (generation !== scanGeneration) return;
          dom.emptyHeading.textContent = 'Tab Reload Required';
          dom.emptyText.textContent =
            'This Booking.com tab was opened before the extension was loaded. Reload the tab to enable scanning.';
          dom.reloadTabBtn.classList.remove('hidden');
          setViewState('empty');
          return;
        }

        if (generation !== scanGeneration) return;

        if (!response || !response.ok) {
          showAlert('Scan Failed', (response && response.error) || 'Could not read reservations from this page.');
          dom.emptyHeading.textContent = 'Unable to Read Trips';
          dom.emptyText.textContent = 'Try reloading your Booking.com My Trips page and scanning again.';
          dom.reloadTabBtn.classList.remove('hidden');
          setViewState('empty');
          return;
        }

        trips = Array.isArray(response.trips) ? response.trips : [];
        tripFolders = Array.isArray(response.tripFolders) ? response.tripFolders : [];
        selectedIds = new Set(trips.map((t) => t.id));

        if (response.sessionWarning) {
          showAlert(
            'Session Expired',
            'You appear to be signed out of Booking.com. Please sign in to load your reservations.',
            'warn'
          );
        }

        if (trips.length === 0) {
          if (response.sessionWarning) {
            dom.emptyHeading.textContent = 'Sign In Required';
            dom.emptyText.textContent =
              'Please sign in to your Booking.com account on this tab, then click Rescan Page.';
          } else if (tripFolders.length > 0) {
            dom.emptyBadge.className = 'state-badge state-badge-info';
            dom.emptyBadge.textContent = String(tripFolders.length);
            dom.emptyHeading.textContent = 'Trip Folders Detected';
            dom.emptyText.textContent =
              `Found ${tripFolders.length} destination trip ${tripFolders.length === 1 ? 'folder' : 'folders'} on this page. Run a Deep Scan to collect all reservations into one selectable list.`;
            dom.deepScanBtn.textContent = `Scan All Trips (${tripFolders.length} ${tripFolders.length === 1 ? 'folder' : 'folders'})`;
            dom.deepScanBtn.classList.remove('hidden');
          } else if (response.hasTripFolders) {
            dom.emptyHeading.textContent = 'Open a Trip Folder First';
            dom.emptyText.textContent =
              'Booking.com is showing trip folders by destination. Click a destination card to view its reservations, then click Rescan Page.';
          } else {
            dom.emptyHeading.textContent = 'No Bookings Found';
            dom.emptyText.textContent =
              'No reservations were detected on this page. Scroll down to load trips if needed, then rescan.';
          }
          setViewState('empty');
          return;
        }

        renderTripsList();
        setViewState('ready');
      } catch (err) {
        if (generation !== scanGeneration) return;
        showAlert('Unexpected Error', err instanceof Error ? err.message : 'Unable to inspect the active tab.');
        setViewState('empty');
      }
    }

    async function handleDeepScan() {
      if (isBusy || tripFolders.length === 0) return;

      hideAlert();
      dom.summaryCard.classList.add('hidden');
      dom.progressCard.classList.remove('hidden');
      dom.progressBarFill.style.width = '0%';
      dom.progressBarTrack.setAttribute('aria-valuenow', '0');

      isBusy = true;
      activeAbortController = typeof AbortController !== 'undefined' ? new AbortController() : null;
      updateSelectionControls();

      const updateDeepScanProgress = (info) => {
        const pct = info.total > 0 ? Math.round((info.current / info.total) * 100) : 0;
        dom.progressBarFill.style.width = `${pct}%`;
        dom.progressBarTrack.setAttribute('aria-valuenow', String(pct));
        dom.progressCounter.textContent = `${info.current} / ${info.total}`;

        if (info.phase === 'waiting') {
          dom.progressLabel.textContent = 'Pausing to prevent rate limiting...';
          dom.progressDetail.textContent = `Waiting ${info.delayMs}ms before next folder (${info.tripsFound} trips found)`;
        } else if (info.phase === 'scanning' && info.folder) {
          dom.progressLabel.textContent = `Scanning folder: ${info.folder.label}`;
          dom.progressDetail.textContent = `Keep this popup open (${info.tripsFound} trips found so far)`;
        } else if (info.phase === 'done') {
          dom.progressLabel.textContent = 'Deep Scan complete';
          dom.progressDetail.textContent = `Aggregated ${info.tripsFound} reservations`;
        }
      };

      try {
        const result = await deepScanTripFolders(tripFolders, {
          existingTrips: trips,
          fetchImpl: fetch.bind(globalThis),
          signal: activeAbortController ? activeAbortController.signal : null,
          onProgress: updateDeepScanProgress
        });

        if (result.sessionExpired) {
          showAlert(
            'Session Expired',
            'Your Booking.com session has expired. Please sign in again and retry Deep Scan.',
            'warn'
          );
        }

        trips = result.trips;
        selectedIds = new Set(trips.map((t) => t.id));
        if (!result.cancelled && !result.sessionExpired) {
          tripFolders = [];
        }

        if (trips.length > 0) {
          renderTripsList();
          setViewState('ready');

          const errorLines = result.errors.map((e) => `${e.label}: ${e.reason}`);
          if (result.clientRenderedFolders > 0) {
            errorLines.push(
              `${result.clientRenderedFolders} folder(s) returned dynamic client-rendered shells without static booking HTML (${result.emptyShellFolders.join(', ')}).`
            );
          }

          if (result.cancelled) {
            renderSummary(
              `Deep Scan cancelled. Collected ${trips.length} trip${trips.length === 1 ? '' : 's'} from ${result.scannedFolders} of ${result.totalFolders} folders.`,
              'partial',
              errorLines
            );
          } else if (errorLines.length > 0) {
            renderSummary(
              `Deep Scan found ${trips.length} trip${trips.length === 1 ? '' : 's'} across ${result.scannedFolders} folders (with notices).`,
              'partial',
              errorLines
            );
          } else {
            renderSummary(
              `Deep Scan complete: found ${trips.length} trip${trips.length === 1 ? '' : 's'} across ${result.scannedFolders} destination folders.`,
              'success',
              []
            );
          }
        } else if (result.clientRenderedFolders > 0 && !result.sessionExpired && !result.cancelled) {
          showAlert(
            'Dynamic Folder Content Detected',
            'Booking.com rendered these trip folders client-side via JavaScript, so background fetch returned empty HTML shells. Open a destination folder directly in this tab and click Rescan.',
            'warn'
          );
          dom.emptyHeading.textContent = 'Open a Trip Folder Directly';
          dom.emptyText.textContent =
            'These trip folders require browser JavaScript rendering. Click a destination card on Booking.com, then reopen this popup.';
          dom.deepScanBtn.classList.add('hidden');
          setViewState('empty');
        } else if (result.errors.length > 0) {
          renderSummary(
            `Deep Scan could not load ${result.failedFolders} folder(s).`,
            'error',
            result.errors.map((e) => `${e.label}: ${e.reason}`)
          );
          setViewState('empty');
        }
      } catch (err) {
        showAlert('Deep Scan Failed', err instanceof Error ? err.message : 'Unable to scan trip folders.');
      } finally {
        isBusy = false;
        activeAbortController = null;
        dom.progressCard.classList.add('hidden');
        if (trips.length > 0) {
          renderTripsList();
        } else {
          updateSelectionControls();
        }
      }
    }

    function reloadAndRescanCurrentTab() {
      if (typeof currentTabId !== 'number') return;
      const targetTabId = currentTabId;
      setViewState('loading');

      let settled = false;
      let fallbackTimer = null;

      const finishReload = () => {
        if (settled) return;
        settled = true;
        if (fallbackTimer !== null) {
          clearTimeout(fallbackTimer);
          fallbackTimer = null;
        }
        if (chrome.tabs && chrome.tabs.onUpdated) {
          chrome.tabs.onUpdated.removeListener(onTabUpdated);
        }
        scanActiveTab();
      };

      const onTabUpdated = (tabId, changeInfo) => {
        if (tabId === targetTabId && changeInfo && changeInfo.status === 'complete') {
          finishReload();
        }
      };

      if (chrome.tabs && chrome.tabs.onUpdated) {
        chrome.tabs.onUpdated.addListener(onTabUpdated);
      }
      fallbackTimer = setTimeout(finishReload, 10000);

      chrome.tabs.reload(targetTabId, {}, () => {
        if (chrome.runtime.lastError) {
          finishReload();
        }
      });
    }

    async function handleExportCsv() {
      const selected = getSelectedTrips();
      if (selected.length === 0 || isBusy) return;

      hideAlert();
      const delimiter = normalizeCsvDelimiter(dom.csvDelimiterSelect.value);
      let exportTrips = selected;
      let enrichNoticeLines = [];

      // Automatically enrich missing Confirmation_Number / Country / receipt tax details before generating CSV
      const pendingEnrichCount = selected.filter(needsReceiptEnrichment).length;
      if (pendingEnrichCount > 0) {
        dom.summaryCard.classList.add('hidden');
        dom.progressCard.classList.remove('hidden');
        dom.progressBarFill.style.width = '0%';
        dom.progressBarTrack.setAttribute('aria-valuenow', '0');

        isBusy = true;
        activeAbortController = typeof AbortController !== 'undefined' ? new AbortController() : null;
        renderTripsList();

        try {
          const enrichResult = await enrichTripsFromReceipts(selected, {
            fetchImpl: fetch.bind(globalThis),
            signal: activeAbortController ? activeAbortController.signal : null,
            onTripEnriched: (enrichedTrip) => {
              const idx = trips.findIndex((t) => t.id === enrichedTrip.id);
              if (idx !== -1) {
                trips[idx] = enrichedTrip;
              }
            },
            onProgress: (info) => {
              const pct = info.total > 0 ? Math.round((info.current / info.total) * 100) : 0;
              dom.progressBarFill.style.width = `${pct}%`;
              dom.progressBarTrack.setAttribute('aria-valuenow', String(pct));
              dom.progressCounter.textContent = `${info.current} / ${info.total}`;

              if (info.phase === 'waiting') {
                dom.progressLabel.textContent = 'Pausing before next receipt check...';
                dom.progressDetail.textContent = `Waiting ${info.delayMs}ms (rate-limit protection)`;
              } else if (info.phase === 'enriching' && info.trip) {
                dom.progressLabel.textContent = `Reading confirmation & tax details: ${info.trip.hotel}`;
                dom.progressDetail.textContent = 'Fetching Confirmation #, Country & Tax data for CSV...';
              } else if (info.phase === 'done') {
                dom.progressLabel.textContent = 'Generating CSV...';
                dom.progressDetail.textContent = 'Preparing Excel-ready file';
              }
            }
          });

          if (enrichResult.cancelled) {
            renderSummary('CSV export cancelled during accounting detail enrichment.', 'partial', []);
            return;
          }
          if (enrichResult.sessionExpired) {
            showAlert(
              'Session Expired',
              'Session expired while reading receipt metadata. CSV was still exported with visible trip data.',
              'warn'
            );
          }
          if (enrichResult.errors.length > 0) {
            enrichNoticeLines = enrichResult.errors.map((e) => `${e.hotel}: ${e.reason}`);
          }
          exportTrips = enrichResult.trips;
        } finally {
          isBusy = false;
          activeAbortController = null;
          dom.progressCard.classList.add('hidden');
          renderTripsList();
        }
      }

      try {
        const csvContent = buildCsvContent(exportTrips, { delimiter });
        const filename = buildCsvFilename(new Date());
        await triggerChromeDownload(csvContent, filename, 'text/csv;charset=utf-8');
        const delimLabel = delimiter === ';' ? 'semicolon (;)' : 'comma (,)';
        renderSummary(
          `Exported ${exportTrips.length} trip${exportTrips.length === 1 ? '' : 's'} to ${filename} (${delimLabel}).`,
          enrichNoticeLines.length > 0 ? 'partial' : 'success',
          enrichNoticeLines
        );
      } catch (err) {
        showAlert('CSV Export Failed', err instanceof Error ? err.message : 'Could not save CSV file.');
      }
    }

    async function handleDownloadReceipts() {
      const selected = getSelectedTrips();
      if (selected.length === 0 || isBusy) return;

      hideAlert();
      dom.summaryCard.classList.add('hidden');
      dom.progressCard.classList.remove('hidden');
      dom.progressBarFill.style.width = '0%';
      dom.progressBarTrack.setAttribute('aria-valuenow', '0');

      isBusy = true;
      activeAbortController = typeof AbortController !== 'undefined' ? new AbortController() : null;
      renderTripsList();

      const updateProgressUi = (info) => {
        const pct = info.total > 0 ? Math.round((info.current / info.total) * 100) : 0;
        dom.progressBarFill.style.width = `${pct}%`;
        dom.progressBarTrack.setAttribute('aria-valuenow', String(pct));
        dom.progressCounter.textContent = `${info.current} / ${info.total}`;

        if (info.phase === 'waiting') {
          dom.progressLabel.textContent = 'Pausing to prevent rate limiting...';
          dom.progressDetail.textContent = `Waiting ${info.delayMs}ms before next receipt`;
        } else if (info.phase === 'downloading' && info.trip) {
          dom.progressLabel.textContent = `Downloading: ${info.trip.hotel}`;
          dom.progressDetail.textContent = 'Keep this popup open until downloads finish.';
        } else if (info.phase === 'done') {
          dom.progressLabel.textContent = 'Queue finished';
          dom.progressDetail.textContent = `${info.succeeded} saved, ${info.failed} failed`;
        }
      };

      try {
        const result = await downloadReceiptsSequentially(selected, {
          fetchImpl: fetch.bind(globalThis),
          saveFileImpl: triggerChromeDownload,
          signal: activeAbortController ? activeAbortController.signal : null,
          onProgress: updateProgressUi,
          onTripEnriched: (enrichedTrip) => {
            const idx = trips.findIndex((t) => t.id === enrichedTrip.id);
            if (idx !== -1) {
              trips[idx] = enrichedTrip;
            }
          }
        });

        if (result.sessionExpired) {
          showAlert(
            'Session Expired',
            'Your Booking.com session has expired. Sign in on Booking.com and retry downloading receipts.',
            'warn'
          );
        }
        renderDownloadSummary(result);
      } catch (err) {
        showAlert('Download Error', err instanceof Error ? err.message : 'Receipt queue failed unexpectedly.');
      } finally {
        isBusy = false;
        activeAbortController = null;
        dom.progressCard.classList.add('hidden');
        renderTripsList();
      }
    }

    function setHelpVisible(visible) {
      dom.helpCard.classList.toggle('hidden', !visible);
      dom.helpBtn.classList.toggle('active', visible);
      dom.helpBtn.setAttribute('aria-expanded', visible ? 'true' : 'false');
    }

    // Auto-select regional Excel format based on browser locale (e.g. EU/IT -> ";" + comma decimals)
    const defaultDelimiter = detectDefaultCsvDelimiter(
      typeof navigator !== 'undefined' ? navigator.language || '' : ''
    );
    dom.csvDelimiterSelect.value = defaultDelimiter;

    // Event bindings
    dom.helpBtn.addEventListener('click', () => {
      setHelpVisible(dom.helpCard.classList.contains('hidden'));
    });
    dom.closeHelpBtn.addEventListener('click', () => setHelpVisible(false));
    dom.rescanBtn.addEventListener('click', scanActiveTab);
    dom.emptyRescanBtn.addEventListener('click', scanActiveTab);
    dom.deepScanBtn.addEventListener('click', handleDeepScan);
    dom.readyDeepScanBtn.addEventListener('click', handleDeepScan);
    dom.openMyTripsBtn.addEventListener('click', () => {
      chrome.tabs.create({ url: MYTRIPS_URL });
    });
    dom.reloadTabBtn.addEventListener('click', reloadAndRescanCurrentTab);
    dom.selectAllCheckbox.addEventListener('change', () => {
      if (dom.selectAllCheckbox.checked) {
        selectedIds = new Set(trips.map((t) => t.id));
      } else {
        selectedIds.clear();
      }
      renderTripsList();
    });
    dom.exportCsvBtn.addEventListener('click', handleExportCsv);
    dom.downloadReceiptsBtn.addEventListener('click', handleDownloadReceipts);
    dom.cancelQueueBtn.addEventListener('click', () => {
      if (activeAbortController && !activeAbortController.signal.aborted) {
        activeAbortController.abort('cancelled');
      }
      dom.progressLabel.textContent = 'Cancelling...';
    });

    scanActiveTab();
  }

  if (typeof document !== 'undefined' && typeof chrome !== 'undefined' && chrome.tabs) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initBrowserUi);
    } else {
      initBrowserUi();
    }
  }

  // Conditional CommonJS export for zero-dependency automated QA testing in Node.js
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      CSV_BOM,
      CSV_HEADERS,
      MIN_DELAY_MS,
      MAX_DELAY_MS,
      DEFAULT_FETCH_TIMEOUT_MS,
      isMyTripsUrl,
      isValidReceiptUrl,
      isValidTripFolderUrl,
      isAllowedResponseOrigin,
      sanitizeFilename,
      buildReceiptFilename,
      buildCsvFilename,
      normalizeCsvDelimiter,
      detectDefaultCsvDelimiter,
      formatCsvNumericAmount,
      escapeCsvField,
      buildCsvContent,
      computeRateLimitDelay,
      escapeHtml,
      extractReceiptAccountingDetails,
      enrichOfflineReceiptHtml,
      isSignInUrl,
      looksLikeLoginPage,
      deepScanTripFolders,
      needsReceiptEnrichment,
      enrichTripsFromReceipts,
      downloadReceiptsSequentially,
      formatDisplayPrice,
      formatDisplayDates,
      formatSelectionTotal
    };
  }
})();
