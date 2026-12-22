'use strict';

/**
 * Booking.com Receipt & CSV Exporter — Content Script (DOM Parser)
 *
 * Resilient structural parser for https://secure.booking.com/mytrips*.
 * Strictly avoids obfuscated CSS classes; relies only on structural HTML tags,
 * anchor URL patterns (a[href*="mybooking"]), text nodes, and currency/date regexes.
 */
(function initBookingContentScript() {
  const ALLOWED_ORIGIN = 'https://secure.booking.com';
  const ALLOWED_HOST = 'secure.booking.com';
  const DEFAULT_BASE_URL = 'https://secure.booking.com/mytrips';
  const FALLBACK_VALUE = 'N/A';

  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'PATH', 'IFRAME']);
  const DELETED_TAGS = new Set(['DEL', 'S', 'STRIKE']);
  const HEADING_TAGS = new Set(['H2', 'H3', 'H4']);
  const INLINE_TAGS = new Set(['SPAN', 'STRONG', 'B', 'EM', 'I', 'SMALL', 'TIME', 'SUP', 'SUB', 'ABBR', 'MARK']);
  const HARD_BOUNDARY_TAGS = new Set(['BODY', 'HTML', 'MAIN', 'HEADER', 'FOOTER', 'NAV']);
  const SECTION_LIST_TAGS = new Set(['SECTION', 'UL', 'OL', 'TABLE', 'TBODY', 'THEAD']);
  const CARD_SEMANTIC_TAGS = new Set(['ARTICLE', 'LI', 'TR']);
  const MYBOOKING_PATH_REGEX = /\/mybooking(?:[._\-/]|$)/i;
  const MYTRIPS_PATH_REGEX = /^\/mytrips(?:[._\-/]|$)/i;

  const STATUS_PATTERNS = [
    { label: 'Completed', regex: /^(completed|completat[aoie]|termin[eé]e?|abgeschlossen|completada|you\s+stayed\s+here)$/i },
    { label: 'Confirmed', regex: /^(confirmed|confermat[aoie]|confirm[eé]e?|best[aä]tigt|confirmada)$/i },
    { label: 'Cancelled', regex: /^(cancell?ed|cancellat[aoie]|annullat[aoie]|annul[eé]e?|storniert|cancelada)$/i },
    { label: 'Upcoming', regex: /^(upcoming|in\s+programma|[àa]\s+venir|bevorstehend|pr[oó]xima)$/i },
    { label: 'Past', regex: /^(past|passat[aoie]|pass[eé]e?|vergangen|pasada)$/i }
  ];

  const CURRENCY_MAP = Object.freeze({
    '€': 'EUR',
    'EUR': 'EUR',
    '$': 'USD',
    'US$': 'USD',
    'USD': 'USD',
    '£': 'GBP',
    'GBP': 'GBP',
    'CHF': 'CHF'
  });

  const MONTH_MAP = Object.freeze({
    jan: 1, january: 1, januar: 1, janner: 1, gen: 1, gennaio: 1, janv: 1, janvier: 1, ene: 1, enero: 1,
    feb: 2, february: 2, februar: 2, febb: 2, febbraio: 2, fev: 2, fevr: 2, fevrier: 2, febbr: 2,
    mar: 3, march: 3, marzo: 3, mars: 3, maerz: 3, marz: 3,
    apr: 4, april: 4, aprile: 4, avr: 4, avril: 4, abr: 4, abril: 4,
    may: 5, mag: 5, maggio: 5, mai: 5, mayo: 5,
    jun: 6, june: 6, giu: 6, giugno: 6, juin: 6, juni: 6,
    jul: 7, july: 7, lug: 7, luglio: 7, juil: 7, juillet: 7, juli: 7,
    aug: 8, august: 8, ago: 8, agosto: 8, aout: 8,
    sep: 9, sept: 9, september: 9, set: 9, settembre: 9, septembre: 9, septiembre: 9,
    oct: 10, october: 10, ott: 10, ottobre: 10, octobre: 10, okt: 10, oktober: 10, octubre: 10,
    nov: 11, november: 11, novembre: 11, noviembre: 11,
    dec: 12, december: 12, dic: 12, dicembre: 12, decembre: 12, dez: 12, dezember: 12, diciembre: 12
  });

  const MONTH_NAMES_ALT =
    'Jan(?:uary|uar)?|J[aä]n(?:ner)?|Feb(?:ruary|ruar)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?|' +
    'Gen(?:naio)?|Febb?(?:raio)?|Marzo|Aprile|Mag(?:gio)?|Giu(?:gno)?|Lug(?:lio)?|Ago(?:sto)?|Set(?:tembre)?|Ott(?:obre)?|Dic(?:embre)?|' +
    'Janv(?:ier)?|F[eé]vr?(?:ier)?|Mars|Avr(?:il)?|Mai|Juin|Juil(?:let)?|Ao[uû]t|Septembre|Octobre|Novembre|D[eé]c(?:embre)?|' +
    'M[aä]rz|Juni|Juli|Okt(?:ober)?|Dez(?:ember)?|Ene(?:ro)?|Abr(?:il)?|Mayo';

  const WEEKDAY_PREFIX = '(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|Lun|Mar|Mer|Gio|Ven|Sab|Dom|Mo|Di|Mi|Do|Fr|Sa|So)[a-z]*[.,]?\\s+)?';
  // Supports Italian/Spanish (1º, 1°, 1ª), English (1st, 2nd, 3rd, 4th), French (1er, 1ère), and German (12.) ordinals
  const DAY_ORDINAL = '(?:\\.|[\\u00BA\\u00B0\\u00AA]|st|nd|rd|th|er|[e\\u00E8]re)?';
  const DAY_TOKEN = `\\d{1,2}${DAY_ORDINAL}`;

  // Ordered from most specific date ranges to single dates
  const DATE_PATTERNS = [
    // e.g. "12 May 2026 - 15 May 2026", "1º giu 2022 - 2 giu 2022", "1st May 2026 - 4th May 2026", "12. Mai 2026 – 15. Mai 2026"
    new RegExp(
      `${WEEKDAY_PREFIX}\\b${DAY_TOKEN}\\s+(?:${MONTH_NAMES_ALT})\\.?\\s+\\d{4}\\s*[–—\\-]\\s*${WEEKDAY_PREFIX}${DAY_TOKEN}\\s+(?:${MONTH_NAMES_ALT})\\.?\\s+\\d{4}\\b`,
      'i'
    ),
    // e.g. "May 12, 2026 - May 15, 2026" or "May 1st, 2026 - May 3rd, 2026"
    new RegExp(
      `${WEEKDAY_PREFIX}\\b(?:${MONTH_NAMES_ALT})\\.?\\s+${DAY_TOKEN},?\\s+\\d{4}\\s*[–—\\-]\\s*${WEEKDAY_PREFIX}(?:${MONTH_NAMES_ALT})\\.?\\s+${DAY_TOKEN},?\\s+\\d{4}\\b`,
      'i'
    ),
    // e.g. "12 May - 15 Jun 2026", "30 déc. - 2 janv. 2026", "31st Dec - 2nd Jan 2026"
    new RegExp(
      `${WEEKDAY_PREFIX}\\b${DAY_TOKEN}\\s+(?:${MONTH_NAMES_ALT})\\.?\\s*[–—\\-]\\s*${WEEKDAY_PREFIX}${DAY_TOKEN}\\s+(?:${MONTH_NAMES_ALT})\\.?\\s+\\d{4}\\b`,
      'i'
    ),
    // e.g. "12 - 15 May 2026", "1st - 4th May 2026", "1º - 3 giu 2022", "12.–15. Mai 2026"
    new RegExp(
      `${WEEKDAY_PREFIX}\\b${DAY_TOKEN}\\s*[–—\\-]\\s*${DAY_TOKEN}\\s+(?:${MONTH_NAMES_ALT})\\.?\\s+\\d{4}\\b`,
      'i'
    ),
    // e.g. "May 12 - 15, 2026" or "May 1st - 4th, 2026"
    new RegExp(
      `${WEEKDAY_PREFIX}\\b(?:${MONTH_NAMES_ALT})\\.?\\s+${DAY_TOKEN}\\s*[–—\\-]\\s*(?:(?:${MONTH_NAMES_ALT})\\.?\\s+)?${DAY_TOKEN},?\\s+\\d{4}\\b`,
      'i'
    ),
    // ISO range: "2026-05-12 - 2026-05-15"
    /\b\d{4}-\d{2}-\d{2}\s*[–—\-]\s*\d{4}-\d{2}-\d{2}\b/,
    // Slash/dot range: "12/05/2026 - 15/05/2026" or "12.05.2026 - 15.05.2026"
    /\b\d{1,2}[./]\d{1,2}[./]\d{4}\s*[–—\-]\s*\d{1,2}[./]\d{1,2}[./]\d{4}\b/,
    // Single date: "12 May 2026", "1º giu 2022", "1st May 2026", "12. Mai 2026"
    new RegExp(`${WEEKDAY_PREFIX}\\b${DAY_TOKEN}\\s+(?:${MONTH_NAMES_ALT})\\.?\\s+\\d{4}\\b`, 'i'),
    // Single date: "May 12, 2026" or "May 1st, 2026"
    new RegExp(`${WEEKDAY_PREFIX}\\b(?:${MONTH_NAMES_ALT})\\.?\\s+${DAY_TOKEN},?\\s+\\d{4}\\b`, 'i'),
    // Single ISO date: "2026-05-12"
    /\b\d{4}-\d{2}-\d{2}\b/,
    // Single slash/dot date: "12/05/2026"
    /\b\d{1,2}[./]\d{1,2}[./]\d{4}\b/
  ];

  // Unambiguous thousands-separator branches supporting EU dots, US commas, spaces/NBSP/apostrophes, and plain numbers
  const AMOUNT_CORE =
    '(?:\\d{1,3}(?:\\.\\d{3})+(?:,(?:\\d{1,2}|-))?|' +
    '\\d{1,3}(?:,\\d{3})+(?:\\.(?:\\d{1,2}|-))?|' +
    '\\d{1,3}(?:[ \'\\u2019\\u00A0\\u202F]\\d{3})+(?:[.,](?:\\d{1,2}|-))?|' +
    '\\d+(?:[.,](?:\\d{1,2}|-))?)';

  const PREFIX_PRICE_REGEX = new RegExp(
    `(?:^|[^0-9A-Za-z])(US\\$|EUR|USD|GBP|CHF|€|\\$|£)\\s*(${AMOUNT_CORE})(?=$|[^0-9A-Za-z])`,
    'i'
  );

  const SUFFIX_PRICE_REGEX = new RegExp(
    `(?:^|[^0-9A-Za-z])(${AMOUNT_CORE})\\s*(US\\$|EUR|USD|GBP|CHF|€|\\$|£)(?=$|[^0-9A-Za-z])`,
    'i'
  );

  const SECONDARY_PRICE_QUALIFIER = /\b(tax|taxes|vat|iva|tass[ae]|impost[ae]|soggiorno|fee|fees|charge|charges|costi|steuern|impuestos|frais|kurtaxe|discount|save|saved|savings|deposit|approx|approximately|cashback|credit)\b/i;
  const TAX_LINE_REGEX = /\b(tax|taxes|vat|iva|tass[ae]|impost[ae]|soggiorno|fee|fees|charge|charges|costi|steuern|impuestos|frais|kurtaxe)\b/i;
  const EXCLUDED_TAX_REGEX = /(^\s*\+|exclud|not\s+included|esclus|non\s+inclus|additional|extra|payable\s+at|pay\s+at|da\s+pagare\s+in\s+struttura|vor\s+ort|sur\s+place|en\s+el\s+alojamiento)/i;
  const INCLUDED_TAX_REGEX = /(includ|inclus|comprend|enth[aä]lt|incluye)/i;
  const NON_TAX_DISCOUNT_REGEX = /\b(discount|save|saved|savings|approx|approximately|cashback|credit|deposit)\b/i;

  const GENERIC_CTA_OR_STATUS = [
    /^view\s+(booking|confirmation|details|receipt|reservation)$/i,
    /^manage\s+(booking|reservation)$/i,
    /^see\s+(booking|confirmation|details)$/i,
    /^print\s+(confirmation|receipt)$/i,
    /^download\s+(confirmation|receipt|invoice)$/i,
    /^book\s+again$/i,
    /^rebook$/i,
    /^review\s+your\s+stay$/i,
    /^leave\s+a\s+review$/i,
    /^message\s+(the\s+)?property$/i,
    /^contact\s+(the\s+)?property$/i,
    /^cancel\s+(booking|reservation)$/i,
    /^room\s+details$/i,
    /^get\s+receipt$/i,
    /^confirmed$/i,
    /^completed$/i,
    /^cancelled$/i,
    /^canceled$/i,
    /^upcoming$/i,
    /^upcoming\s+trips?$/i,
    /^past$/i,
    /^past\s+trips?$/i,
    /^cancelled\s+trips?$/i,
    /^canceled\s+trips?$/i,
    /^(completat[aoie]|confermat[aoie]|cancellat[aoie]|annullat[aoie]|passat[aoie]|in\s+programma)$/i,
    /^(confirm[eé]e?|termin[eé]e?|annul[eé]e?|[àa]\s+venir|pass[eé]e?)$/i,
    /^(best[aä]tigt|abgeschlossen|storniert|bevorstehend|vergangen)$/i,
    /^(confirmada|completada|cancelada|pr[oó]xima|pasada)$/i,
    /^(vedi|gestisci)\s+prenotazione$/i,
    /^prenota\s+di\s+nuovo$/i,
    /^(scrivi|contatta)\s+(alla\s+)?struttura$/i,
    /^(cancellazione\s+gratuita|nessun\s+pagamento\s+anticipato|paga\s+in\s+struttura)/i,
    /^\d+\s*(nott[ei]|prenotazion[ei]|ospit[ei]|adult[oi]|camer[ae])\b/i,
    /^(prenotazioni|bookings?|reservations?|alloggi|alloggio|stays?|accommodations?|riepilogo|dettagli|details|overview|itinerary|itinerario|viaggi|trips?|gestisci|manage|my\s+bookings?)$/i,
    /^(r[eé]servations?|buchungen|reservas|unterk[uü]nfte|alojamientos)$/i,
    /booking\.com/i,
    /\b(iscriviti|risparmia|fino\s+al|sign\s+up|save\s+up\s+to|for\s+business|per\s+aziende|get\s+started|learn\s+more|scopri\s+di\s+pi[uù]|offerta|sconto|promo|cashback|rewards?)\b/i,
    /^paid$/i,
    /^unpaid$/i,
    /^non[\s-]?refundable$/i,
    /^breakfast\s+included$/i,
    /^genius(\s+level\s*\d+)?$/i,
    /^free\s+cancellation/i,
    /^no\s+prepayment/i,
    /^pay\s+at\s+the\s+property/i,
    /^you\s+stayed\s+here/i,
    /^includes?\s+taxes/i,
    /^taxes?\s+(and\s+charges\s+)?included/i,
    /^confirmation(\s+number)?[:\s#]*[\d.\-\s]*$/i,
    /^booking(\s+number|\s+id)?[:\s#]*[\d.\-\s]*$/i,
    /^pin(\s+code)?[:\s#]*[\d\s]*$/i,
    /^\d+\s*(night|nights|guest|guests|adult|adults|room|rooms|child|children)\b/i,
    /^check[\s-]?in\b/i,
    /^check[\s-]?out\b/i,
    /^total(\s+price)?[:\s]*$/i,
    /^price[:\s]*$/i,
    /^my\s+trips$/i,
    /^bookings?\s*&\s*trips$/i,
    /^[\d.,\s\-/#]+$/
  ];

  const GENERIC_IMG_ALT = /^(hotel|property|room|booking\.com|thumbnail|photo|image|logo)$/i;

  /**
   * Collapse whitespace (including NBSP and narrow NBSP) and trim a string safely.
   * @param {unknown} value
   * @returns {string}
   */
  function normalizeWhitespace(value) {
    if (typeof value !== 'string') return '';
    return value.replace(/[\s\u00A0\u202F]+/g, ' ').trim();
  }

  /**
   * Remove diacritics for locale-insensitive month lookup.
   * @param {string} value
   * @returns {string}
   */
  function stripDiacritics(value) {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  /**
   * Validate and normalize a Booking.com mybooking URL into a printable receipt URL (isPrintView=1).
   * Strictly enforces https:, default port, no userinfo, and hostname secure.booking.com.
   * @param {string} rawHref
   * @param {string} [baseUrl]
   * @returns {string}
   */
  function normalizeReceiptUrl(rawHref, baseUrl = DEFAULT_BASE_URL) {
    if (typeof rawHref !== 'string' || !rawHref.trim()) {
      return FALLBACK_VALUE;
    }
    try {
      const parsed = new URL(rawHref.trim(), baseUrl);
      if (
        parsed.protocol !== 'https:' ||
        parsed.origin !== ALLOWED_ORIGIN ||
        parsed.hostname.toLowerCase() !== ALLOWED_HOST ||
        parsed.port !== '' ||
        parsed.username !== '' ||
        parsed.password !== ''
      ) {
        return FALLBACK_VALUE;
      }
      if (!MYBOOKING_PATH_REGEX.test(parsed.pathname)) {
        return FALLBACK_VALUE;
      }
      parsed.hash = '';
      parsed.searchParams.set('isPrintView', '1');
      return parsed.toString();
    } catch (_err) {
      return FALLBACK_VALUE;
    }
  }

  /**
   * Extract a stable deduplication key and optional booking number from a mybooking anchor href.
   * @param {string} rawHref
   * @param {string} [baseUrl]
   * @returns {{ key: string, bookingNumber: string, receiptUrl: string } | null}
   */
  function parseBookingLink(rawHref, baseUrl = DEFAULT_BASE_URL) {
    const receiptUrl = normalizeReceiptUrl(rawHref, baseUrl);
    if (receiptUrl === FALLBACK_VALUE) {
      return null;
    }
    const parsed = new URL(receiptUrl);
    const bn = normalizeWhitespace(parsed.searchParams.get('bn') || '');
    if (bn) {
      return {
        key: `booking-${bn}`,
        bookingNumber: bn,
        receiptUrl
      };
    }

    const canonical = new URL(receiptUrl);
    canonical.searchParams.delete('isPrintView');
    const sortedParams = Array.from(canonical.searchParams.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join('&');
    return {
      key: `url-${canonical.pathname}?${sortedParams}`,
      bookingNumber: FALLBACK_VALUE,
      receiptUrl
    };
  }

  /**
   * Normalize a numeric amount string from US, EU, or Swiss formats into canonical "1234.56".
   * @param {string} rawAmount
   * @returns {string | null}
   */
  function normalizeAmount(rawAmount) {
    if (typeof rawAmount !== 'string') return null;
    let cleaned = rawAmount.replace(/[\s\u00A0\u202F'\u2019]/g, '');
    if (!cleaned) return null;

    // Handle Swiss/EU zero-cents notation such as "420.-" or "420,-"
    cleaned = cleaned.replace(/[.,]-$/, '.00');

    const hasComma = cleaned.includes(',');
    const hasDot = cleaned.includes('.');

    if (hasComma && hasDot) {
      if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
        // EU format: 1.250,50
        cleaned = cleaned.replace(/\./g, '').replace(',', '.');
      } else {
        // US format: 1,250.50
        cleaned = cleaned.replace(/,/g, '');
      }
    } else if (hasComma) {
      const parts = cleaned.split(',');
      if (parts.length === 2 && parts[1].length <= 2) {
        // Decimal comma: 245,50 or 245,5
        cleaned = `${parts[0]}.${parts[1]}`;
      } else if (parts.slice(1).every((p) => p.length === 3)) {
        // Thousands comma: 1,250 or 1,250,000
        cleaned = parts.join('');
      } else {
        cleaned = cleaned.replace(/,/g, '');
      }
    } else if (hasDot) {
      const parts = cleaned.split('.');
      if (parts.length > 2) {
        // Multiple dots: thousands separators
        cleaned = parts.join('');
      } else if (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3) {
        // Single dot with 3 trailing digits (e.g., EU 1.250) -> thousands separator
        cleaned = parts.join('');
      }
    }

    if (!/^\d+(?:\.\d+)?$/.test(cleaned)) {
      return null;
    }
    const numeric = Number.parseFloat(cleaned);
    if (!Number.isFinite(numeric) || numeric < 0) {
      return null;
    }
    return numeric.toFixed(2);
  }

  /**
   * Parse price and ISO currency code from a text string.
   * Supports €, $, £, CHF, EUR, USD, GBP, US$ in prefix or suffix position.
   * When both forms appear in one string, selects whichever occurs earliest.
   * @param {string} text
   * @returns {{ price: string, currency: string } | null}
   */
  function parsePriceAndCurrency(text) {
    const normalized = normalizeWhitespace(text);
    if (!normalized) return null;

    const prefixMatch = normalized.match(PREFIX_PRICE_REGEX);
    const suffixMatch = normalized.match(SUFFIX_PRICE_REGEX);

    let rawCurrency = null;
    let rawAmount = null;

    if (prefixMatch && suffixMatch) {
      if ((prefixMatch.index || 0) <= (suffixMatch.index || 0)) {
        rawCurrency = prefixMatch[1];
        rawAmount = prefixMatch[2];
      } else {
        rawAmount = suffixMatch[1];
        rawCurrency = suffixMatch[2];
      }
    } else if (prefixMatch) {
      rawCurrency = prefixMatch[1];
      rawAmount = prefixMatch[2];
    } else if (suffixMatch) {
      rawAmount = suffixMatch[1];
      rawCurrency = suffixMatch[2];
    }

    if (!rawCurrency || !rawAmount) {
      return null;
    }

    const currencyKey = rawCurrency.toUpperCase();
    const currency = CURRENCY_MAP[currencyKey] || CURRENCY_MAP[rawCurrency];
    const price = normalizeAmount(rawAmount);

    if (!currency || !price) {
      return null;
    }
    return { price, currency };
  }

  /**
   * Extract a date or date range string from a candidate text without corrupting ISO hyphens.
   * @param {string} text
   * @returns {string | null}
   */
  function matchDateText(text) {
    const normalized = normalizeWhitespace(text);
    if (!normalized) return null;
    for (const pattern of DATE_PATTERNS) {
      const match = normalized.match(pattern);
      if (match) {
        const raw = match[0];
        // Preserve internal YYYY-MM-DD hyphens for ISO single dates and ISO ranges
        if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
          return normalizeWhitespace(
            raw.replace(/^(\d{4}-\d{2}-\d{2})\s*[–—\-]\s*(\d{4}-\d{2}-\d{2})$/, '$1 - $2')
          );
        }
        return normalizeWhitespace(raw.replace(/\s*[–—\-]\s*/g, ' - '));
      }
    }
    return null;
  }

  /**
   * Validate a calendar date and format as YYYY-MM-DD (rejects impossible dates like 31 Feb).
   * @param {number|string} year
   * @param {number|string} month
   * @param {number|string} day
   * @returns {string}
   */
  function formatValidatedIsoDate(year, month, day) {
    const y = Number(year);
    const m = Number(month);
    const d = Number(day);
    if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) {
      return 'unknown-date';
    }
    if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) {
      return 'unknown-date';
    }
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
      return 'unknown-date';
    }
    return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  /**
   * Parse the start date of a human-readable date string into ISO YYYY-MM-DD for filenames.
   * Handles cross-year ranges (e.g. "30 Dec - 2 Jan 2026" -> "2025-12-30").
   * @param {string} dateText
   * @param {string} [datetimeAttr]
   * @returns {string}
   */
  function parseIsoStartDate(dateText, datetimeAttr) {
    if (typeof datetimeAttr === 'string') {
      const isoAttr = datetimeAttr.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
      if (isoAttr) {
        const validated = formatValidatedIsoDate(isoAttr[1], isoAttr[2], isoAttr[3]);
        if (validated !== 'unknown-date') return validated;
      }
    }

    const normalized = normalizeWhitespace(dateText);
    if (!normalized || normalized === FALLBACK_VALUE) {
      return 'unknown-date';
    }

    // 1. ISO YYYY-MM-DD
    const isoMatch = normalized.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if (isoMatch) {
      return formatValidatedIsoDate(isoMatch[1], isoMatch[2], isoMatch[3]);
    }

    // Extract any 4-digit year in the date string
    const yearMatch = normalized.match(/\b(20\d{2}|19\d{2})\b/);
    const fallbackYear = yearMatch ? Number(yearMatch[1]) : null;

    // 2. Cross-month day-first range without explicit start year: "30 Dec - 2 Jan 2026", "31st Dec - 2nd Jan 2026"
    const crossMonthDayFirst = normalized.match(
      new RegExp(
        `\\b(\\d{1,2})${DAY_ORDINAL}\\s+(${MONTH_NAMES_ALT})\\.?\\s*[–—\\-]\\s*(?:${WEEKDAY_PREFIX})?\\d{1,2}${DAY_ORDINAL}\\s+(${MONTH_NAMES_ALT})\\.?\\s+(\\d{4})\\b`,
        'i'
      )
    );
    if (crossMonthDayFirst) {
      const startDay = Number(crossMonthDayFirst[1]);
      const startMonth = MONTH_MAP[stripDiacritics(crossMonthDayFirst[2]).replace(/\.$/, '')];
      const endMonth = MONTH_MAP[stripDiacritics(crossMonthDayFirst[3]).replace(/\.$/, '')];
      let startYear = Number(crossMonthDayFirst[4]);
      if (startMonth && endMonth && startMonth > endMonth) {
        startYear -= 1;
      }
      if (startMonth) {
        return formatValidatedIsoDate(startYear, startMonth, startDay);
      }
    }

    // 3. Cross-month month-first range without explicit start year: "Dec 30 - Jan 2, 2026"
    const crossMonthMonthFirst = normalized.match(
      new RegExp(
        `\\b(${MONTH_NAMES_ALT})\\.?\\s+(\\d{1,2})${DAY_ORDINAL}\\s*[–—\\-]\\s*(?:${WEEKDAY_PREFIX})?(${MONTH_NAMES_ALT})\\.?\\s+\\d{1,2}${DAY_ORDINAL},?\\s+(\\d{4})\\b`,
        'i'
      )
    );
    if (crossMonthMonthFirst) {
      const startMonth = MONTH_MAP[stripDiacritics(crossMonthMonthFirst[1]).replace(/\.$/, '')];
      const startDay = Number(crossMonthMonthFirst[2]);
      const endMonth = MONTH_MAP[stripDiacritics(crossMonthMonthFirst[3]).replace(/\.$/, '')];
      let startYear = Number(crossMonthMonthFirst[4]);
      if (startMonth && endMonth && startMonth > endMonth) {
        startYear -= 1;
      }
      if (startMonth) {
        return formatValidatedIsoDate(startYear, startMonth, startDay);
      }
    }

    // 4. Day + Month (+ Year): e.g. "12 May 2026", "1º giu 2022", "1st - 4th May 2026", "12. Mai 2026"
    const dayRangeMonth = normalized.match(
      new RegExp(`\\b(\\d{1,2})${DAY_ORDINAL}\\s*(?:[–—\\-]\\s*\\d{1,2}${DAY_ORDINAL}\\s+)?(${MONTH_NAMES_ALT})\\.?(?:\\s+(\\d{4}))?\\b`, 'i')
    );
    if (dayRangeMonth) {
      const day = Number(dayRangeMonth[1]);
      const monthKey = stripDiacritics(dayRangeMonth[2]).replace(/\.$/, '');
      const month = MONTH_MAP[monthKey];
      const year = dayRangeMonth[3] ? Number(dayRangeMonth[3]) : fallbackYear;
      if (month && year) {
        return formatValidatedIsoDate(year, month, day);
      }
    }

    // 5. Month + Day (+ Year): e.g. "May 12 - 15, 2026", "May 1st - 4th, 2026", "May 1st, 2026"
    const monthDay = normalized.match(
      new RegExp(`\\b(${MONTH_NAMES_ALT})\\.?\\s+(\\d{1,2})${DAY_ORDINAL}(?:,?\\s+(\\d{4}))?\\b`, 'i')
    );
    if (monthDay) {
      const monthKey = stripDiacritics(monthDay[1]).replace(/\.$/, '');
      const month = MONTH_MAP[monthKey];
      const day = Number(monthDay[2]);
      const year = monthDay[3] ? Number(monthDay[3]) : fallbackYear;
      if (month && year) {
        return formatValidatedIsoDate(year, month, day);
      }
    }

    // 6. DD/MM/YYYY or DD.MM.YYYY
    const dmyMatch = normalized.match(/\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/);
    if (dmyMatch) {
      const first = Number(dmyMatch[1]);
      const second = Number(dmyMatch[2]);
      const year = Number(dmyMatch[3]);
      if (second > 12 && first <= 12) {
        return formatValidatedIsoDate(year, first, second);
      }
      return formatValidatedIsoDate(year, second, first);
    }

    return 'unknown-date';
  }

  /**
   * Parse both start (checkIn) and end (checkOut) dates of a date string into ISO YYYY-MM-DD.
   * Handles full ranges, cross-year ranges, same-month ranges, ordinal suffixes, and single dates.
   * @param {string} dateText
   * @param {string} [datetimeAttr]
   * @returns {{ checkIn: string, checkOut: string }}
   */
  function parseIsoDateRange(dateText, datetimeAttr) {
    const lookupMonth = (token) => {
      if (!token) return null;
      return MONTH_MAP[stripDiacritics(token).replace(/\.$/, '')] || null;
    };
    const toDateOrNA = (iso) => (iso && iso !== 'unknown-date' ? iso : FALLBACK_VALUE);

    const normalized = normalizeWhitespace(dateText);
    if (!normalized || normalized === FALLBACK_VALUE) {
      const attrIso = parseIsoStartDate('', datetimeAttr);
      return { checkIn: toDateOrNA(attrIso), checkOut: FALLBACK_VALUE };
    }

    // 1. ISO range: "2026-09-10 - 2026-09-11"
    const isoRange = normalized.match(/\b(\d{4})-(\d{2})-(\d{2})\s*[–—\-]\s*(\d{4})-(\d{2})-(\d{2})\b/);
    if (isoRange) {
      return {
        checkIn: toDateOrNA(formatValidatedIsoDate(isoRange[1], isoRange[2], isoRange[3])),
        checkOut: toDateOrNA(formatValidatedIsoDate(isoRange[4], isoRange[5], isoRange[6]))
      };
    }

    // 2. Full day-first range with both years: "19 dic 2022 - 20 dic 2022", "1º giu 2022 - 2 giu 2022"
    const fullDayFirst = normalized.match(
      new RegExp(
        `${WEEKDAY_PREFIX}\\b(\\d{1,2})${DAY_ORDINAL}\\s+(${MONTH_NAMES_ALT})\\.?\\s+(\\d{4})\\s*[–—\\-]\\s*${WEEKDAY_PREFIX}(\\d{1,2})${DAY_ORDINAL}\\s+(${MONTH_NAMES_ALT})\\.?\\s+(\\d{4})\\b`,
        'i'
      )
    );
    if (fullDayFirst) {
      const m1 = lookupMonth(fullDayFirst[2]);
      const m2 = lookupMonth(fullDayFirst[5]);
      return {
        checkIn: m1 ? toDateOrNA(formatValidatedIsoDate(fullDayFirst[3], m1, fullDayFirst[1])) : FALLBACK_VALUE,
        checkOut: m2 ? toDateOrNA(formatValidatedIsoDate(fullDayFirst[6], m2, fullDayFirst[4])) : FALLBACK_VALUE
      };
    }

    // 3. Full month-first range with both years: "May 1st, 2026 - May 3rd, 2026"
    const fullMonthFirst = normalized.match(
      new RegExp(
        `${WEEKDAY_PREFIX}\\b(${MONTH_NAMES_ALT})\\.?\\s+(\\d{1,2})${DAY_ORDINAL},?\\s+(\\d{4})\\s*[–—\\-]\\s*${WEEKDAY_PREFIX}(${MONTH_NAMES_ALT})\\.?\\s+(\\d{1,2})${DAY_ORDINAL},?\\s+(\\d{4})\\b`,
        'i'
      )
    );
    if (fullMonthFirst) {
      const m1 = lookupMonth(fullMonthFirst[1]);
      const m2 = lookupMonth(fullMonthFirst[4]);
      return {
        checkIn: m1 ? toDateOrNA(formatValidatedIsoDate(fullMonthFirst[3], m1, fullMonthFirst[2])) : FALLBACK_VALUE,
        checkOut: m2 ? toDateOrNA(formatValidatedIsoDate(fullMonthFirst[6], m2, fullMonthFirst[5])) : FALLBACK_VALUE
      };
    }

    // 4. Cross-month day-first range with shared trailing year: "30 déc. - 2 janv. 2026", "31st Dec - 2nd Jan 2026"
    const crossMonthDay = normalized.match(
      new RegExp(
        `${WEEKDAY_PREFIX}\\b(\\d{1,2})${DAY_ORDINAL}\\s+(${MONTH_NAMES_ALT})\\.?\\s*[–—\\-]\\s*${WEEKDAY_PREFIX}(\\d{1,2})${DAY_ORDINAL}\\s+(${MONTH_NAMES_ALT})\\.?\\s+(\\d{4})\\b`,
        'i'
      )
    );
    if (crossMonthDay) {
      const m1 = lookupMonth(crossMonthDay[2]);
      const m2 = lookupMonth(crossMonthDay[4]);
      const y2 = Number(crossMonthDay[5]);
      const y1 = m1 && m2 && m1 > m2 ? y2 - 1 : y2;
      return {
        checkIn: m1 ? toDateOrNA(formatValidatedIsoDate(y1, m1, crossMonthDay[1])) : FALLBACK_VALUE,
        checkOut: m2 ? toDateOrNA(formatValidatedIsoDate(y2, m2, crossMonthDay[3])) : FALLBACK_VALUE
      };
    }

    // 5. Same-month day-first range: "12 - 15 May 2026", "2nd - 3rd Jun 2026", "1º - 3 giu 2022"
    const sameMonthDay = normalized.match(
      new RegExp(
        `${WEEKDAY_PREFIX}\\b(\\d{1,2})${DAY_ORDINAL}\\s*[–—\\-]\\s*(\\d{1,2})${DAY_ORDINAL}\\s+(${MONTH_NAMES_ALT})\\.?\\s+(\\d{4})\\b`,
        'i'
      )
    );
    if (sameMonthDay) {
      const m = lookupMonth(sameMonthDay[3]);
      const y = Number(sameMonthDay[4]);
      return {
        checkIn: m ? toDateOrNA(formatValidatedIsoDate(y, m, sameMonthDay[1])) : FALLBACK_VALUE,
        checkOut: m ? toDateOrNA(formatValidatedIsoDate(y, m, sameMonthDay[2])) : FALLBACK_VALUE
      };
    }

    // 6. Month-first shared-year range: "May 20 - 23, 2026", "May 1st - 4th, 2026", "Dec 30 - Jan 2, 2026"
    const monthFirstRange = normalized.match(
      new RegExp(
        `${WEEKDAY_PREFIX}\\b(${MONTH_NAMES_ALT})\\.?\\s+(\\d{1,2})${DAY_ORDINAL}\\s*[–—\\-]\\s*(?:${WEEKDAY_PREFIX})?(?:(${MONTH_NAMES_ALT})\\.?\\s+)?(\\d{1,2})${DAY_ORDINAL},?\\s+(\\d{4})\\b`,
        'i'
      )
    );
    if (monthFirstRange) {
      const m1 = lookupMonth(monthFirstRange[1]);
      const m2 = monthFirstRange[3] ? lookupMonth(monthFirstRange[3]) : m1;
      const y2 = Number(monthFirstRange[5]);
      const y1 = m1 && m2 && m1 > m2 ? y2 - 1 : y2;
      return {
        checkIn: m1 ? toDateOrNA(formatValidatedIsoDate(y1, m1, monthFirstRange[2])) : FALLBACK_VALUE,
        checkOut: m2 ? toDateOrNA(formatValidatedIsoDate(y2, m2, monthFirstRange[4])) : FALLBACK_VALUE
      };
    }

    // 7. Slash/dot numeric range: "12/05/2026 - 15/05/2026"
    const slashRange = normalized.match(
      /\b(\d{1,2})[./](\d{1,2})[./](\d{4})\s*[–—\-]\s*(\d{1,2})[./](\d{1,2})[./](\d{4})\b/
    );
    if (slashRange) {
      const a1 = Number(slashRange[1]);
      const b1 = Number(slashRange[2]);
      const y1 = Number(slashRange[3]);
      const a2 = Number(slashRange[4]);
      const b2 = Number(slashRange[5]);
      const y2 = Number(slashRange[6]);
      const isMdy = (b1 > 12 && a1 <= 12) || (b2 > 12 && a2 <= 12);
      return {
        checkIn: toDateOrNA(isMdy ? formatValidatedIsoDate(y1, a1, b1) : formatValidatedIsoDate(y1, b1, a1)),
        checkOut: toDateOrNA(isMdy ? formatValidatedIsoDate(y2, a2, b2) : formatValidatedIsoDate(y2, b2, a2))
      };
    }

    // 8. Single date fallback
    const singleStart = parseIsoStartDate(normalized, datetimeAttr);
    return {
      checkIn: toDateOrNA(singleStart),
      checkOut: FALLBACK_VALUE
    };
  }

  /**
   * Check whether text looks like generic UI chrome, status badge, or CTA rather than a hotel/city.
   * @param {string} text
   * @returns {boolean}
   */
  function isGenericText(text) {
    const normalized = normalizeWhitespace(text);
    if (!normalized || normalized.length < 2) return true;
    return GENERIC_CTA_OR_STATUS.some((regex) => regex.test(normalized));
  }

  /**
   * Check whether node `ancestor` contains `descendant`.
   * @param {Element} ancestor
   * @param {Node} descendant
   * @returns {boolean}
   */
  function elementContains(ancestor, descendant) {
    if (!ancestor || !descendant) return false;
    if (typeof ancestor.contains === 'function') {
      return ancestor.contains(descendant);
    }
    let current = descendant;
    while (current) {
      if (current === ancestor) return true;
      current = current.parentElement || current.parentNode;
    }
    return false;
  }

  /**
   * Find the lowest common ancestor element for a non-empty array of elements.
   * @param {Element[]} elements
   * @returns {Element}
   */
  function findLowestCommonAncestor(elements) {
    let current = elements[0];
    while (current && current.parentElement) {
      if (elements.every((el) => elementContains(current, el))) {
        return current;
      }
      current = current.parentElement;
    }
    return elements[0];
  }

  /**
   * Score how rich a candidate card element is in booking cues (heading, date, price).
   * @param {Element} el
   * @returns {number}
   */
  function scoreCardCandidate(el) {
    if (!el) return 0;
    let score = 0;
    if (el.querySelector && el.querySelector('h3, h2, h4')) score += 2;
    const text = normalizeWhitespace(el.textContent || '');
    if (matchDateText(text)) score += 2;
    if (parsePriceAndCurrency(text)) score += 2;
    if (el.querySelector && el.querySelector('address')) score += 1;
    return score;
  }

  /**
   * Climb from a single starting element to isolate the card container without touching other bookings
   * or leaking into page/group wrappers with h1/h2 headings.
   * @param {Element} startEl
   * @param {(el: Element) => boolean} containsOtherBooking
   * @param {boolean} isSingleBookingPage
   * @returns {Element}
   */
  function climbToCardBoundary(startEl, containsOtherBooking, isSingleBookingPage) {
    let candidate = startEl;
    let current = startEl;

    while (current && current.parentElement) {
      const parent = current.parentElement;
      const parentTag = (parent.tagName || '').toUpperCase();

      if (HARD_BOUNDARY_TAGS.has(parentTag)) {
        break;
      }
      if (containsOtherBooking(parent)) {
        break;
      }

      const currentTag = (current.tagName || '').toUpperCase();
      const currentHasHeading = Boolean(current.querySelector && current.querySelector('h2, h3, h4'));
      const currentText = normalizeWhitespace(current.textContent || '');
      const currentHasDate = Boolean(matchDateText(currentText));
      const currentHasPrice = Boolean(parsePriceAndCurrency(currentText));

      // Stop before climbing out of a complete semantic card (article/li/tr) or self-contained card-wrapping <a>
      if (
        (CARD_SEMANTIC_TAGS.has(currentTag) && (currentHasHeading || currentHasDate || currentHasPrice)) ||
        (currentTag === 'A' && currentHasHeading && (currentHasDate || currentHasPrice))
      ) {
        candidate = current;
        break;
      }

      // Stop before climbing into a section/list wrapper once card cues exist
      if (SECTION_LIST_TAGS.has(parentTag) && (currentHasHeading || currentHasDate || currentHasPrice)) {
        candidate = current;
        break;
      }

      // On ALL pages (multi-booking <div> groups AND single-booking pages), never climb into wrappers introducing h1 or a sibling h2 section header
      if (parent.querySelector && parent.querySelector('h1')) {
        break;
      }
      if (currentHasHeading && (currentHasDate || currentHasPrice)) {
        const parentH2 = parent.querySelector ? parent.querySelector('h2') : null;
        if (parentH2 && !elementContains(current, parentH2)) {
          break;
        }
        // Stop before climbing out of a complete card wrapper that already has heading + date + price
        if (currentHasDate && currentHasPrice) {
          candidate = current;
          break;
        }
      }

      candidate = parent;
      current = parent;
    }

    return candidate;
  }

  /**
   * Walk up the DOM structurally from booking anchor(s) to isolate the single trip card
   * without using any CSS class selectors.
   * @param {Element[]} ownAnchors
   * @param {Array<{ anchor: Element, key: string }>} allAnchorEntries
   * @param {string} ownKey
   * @returns {Element}
   */
  function findBookingCard(ownAnchors, allAnchorEntries, ownKey) {
    const otherAnchors = allAnchorEntries
      .filter((entry) => entry.key !== ownKey)
      .map((entry) => entry.anchor);

    const containsOtherBooking = (el) => otherAnchors.some((other) => elementContains(el, other));
    const isSingleBookingPage = otherAnchors.length === 0;

    const lca = findLowestCommonAncestor(ownAnchors);
    // If duplicate links to the same booking live in separate page regions (e.g. hero banner + list),
    // their LCA could contain other bookings; fall back to the richest isolated individual anchor card.
    if (!containsOtherBooking(lca)) {
      return climbToCardBoundary(lca, containsOtherBooking, isSingleBookingPage);
    }

    let bestCard = ownAnchors[0];
    let bestScore = -1;
    for (const anchor of ownAnchors) {
      const card = climbToCardBoundary(anchor, containsOtherBooking, isSingleBookingPage);
      const score = scoreCardCandidate(card);
      if (score > bestScore) {
        bestScore = score;
        bestCard = card;
      }
    }
    return bestCard;
  }

  /**
   * Detect whether an <a> element acts as a full card wrapper (contains headings or block structure)
   * rather than an inline CTA link like "View booking".
   * @param {Element} el
   * @returns {boolean}
   */
  function isCardWrapperLink(el) {
    if (!el || (el.tagName || '').toUpperCase() !== 'A') return false;
    if (el.querySelector && el.querySelector('h2, h3, h4')) return true;
    return (el.children || []).length > 0 && Boolean(el.querySelector && el.querySelector('div, p, article, section'));
  }

  /**
   * Recursively check whether an element contains only inline descendants and no deleted/skipped tags.
   * @param {Element} el
   * @returns {boolean}
   */
  function isInlineOnlySubtree(el) {
    const children = el.children || [];
    if (children.length === 0) return true;
    for (let i = 0; i < children.length; i += 1) {
      const child = children[i];
      const tag = (child.tagName || '').toUpperCase();
      if (SKIP_TAGS.has(tag) || DELETED_TAGS.has(tag) || tag === 'BUTTON' || tag === 'A') {
        return false;
      }
      if (!INLINE_TAGS.has(tag)) {
        return false;
      }
      if (!isInlineOnlySubtree(child)) {
        return false;
      }
    }
    return true;
  }

  /**
   * Concatenate text across an inline-only subtree while preventing digits/words in adjacent
   * spans from fusing together (e.g. <span>2022</span><span>Selfoss</span> -> "2022 Selfoss")
   * without breaking currency/decimal splits (e.g. <span>$</span><span>1,480.00</span>).
   * @param {Element} el
   * @returns {string}
   */
  function collectInlineSubtreeText(el) {
    const chunks = [];
    const gather = (node) => {
      if (!node) return;
      if (node.nodeType === 3) {
        const val = node.nodeValue || node.textContent || '';
        if (val) chunks.push(val);
        return;
      }
      if (node.nodeType !== 1) return;
      const children = node.childNodes || [];
      for (let i = 0; i < children.length; i += 1) {
        gather(children[i]);
      }
    };
    gather(el);

    let out = '';
    for (const chunk of chunks) {
      if (out && /[\p{L}\d]$/u.test(out) && /^\p{L}/u.test(chunk)) {
        out += ' ';
      }
      out += chunk;
    }
    return out;
  }

  /**
   * Collect visible text entries from a card element while preserving structural metadata
   * and grouping nested inline leaf spans (e.g. <div><span><span>€</span></span><span>245.50</span></div>).
   * @param {Element} cardEl
   * @returns {Array<{ text: string, tag: string, inHeading: boolean, inLink: boolean, inButton: boolean, inDeleted: boolean, isCombined: boolean, datetime: string }>}
   */
  function collectCardTextEntries(cardEl) {
    const entries = [];
    const seenTexts = new Set();

    const addEntry = (text, meta) => {
      const normalized = normalizeWhitespace(text);
      if (!normalized) return;
      const dedupeKey = `${meta.tag}|${meta.inDeleted ? '1' : '0'}|${meta.isCombined ? '1' : '0'}|${normalized}`;
      if (seenTexts.has(dedupeKey)) return;
      seenTexts.add(dedupeKey);
      entries.push({
        text: normalized,
        tag: meta.tag,
        inHeading: meta.inHeading,
        inLink: meta.inLink,
        inButton: meta.inButton,
        inDeleted: meta.inDeleted,
        isCombined: Boolean(meta.isCombined),
        datetime: meta.datetime || '',
        ownerEl: meta.ownerEl || null
      });
    };

    const walk = (node, ctx) => {
      if (!node) return;
      const nodeType = node.nodeType;

      if (nodeType === 3) {
        addEntry(node.nodeValue || node.textContent || '', { ...ctx, isCombined: false });
        return;
      }

      if (nodeType !== 1) return;

      const tag = (node.tagName || '').toUpperCase();
      if (SKIP_TAGS.has(tag)) return;

      if (
        (typeof node.hasAttribute === 'function' && node.hasAttribute('hidden')) ||
        (typeof node.getAttribute === 'function' && node.getAttribute('aria-hidden') === 'true')
      ) {
        return;
      }

      const isInlineAnchor = tag === 'A' && node !== cardEl && !isCardWrapperLink(node);

      const nextCtx = {
        tag,
        inHeading: ctx.inHeading || HEADING_TAGS.has(tag),
        inLink: ctx.inLink || isInlineAnchor,
        inButton: ctx.inButton || tag === 'BUTTON',
        inDeleted: ctx.inDeleted || DELETED_TAGS.has(tag),
        datetime:
          tag === 'TIME' && typeof node.getAttribute === 'function'
            ? node.getAttribute('datetime') || ''
            : ctx.datetime,
        ownerEl: node
      };

      // Capture combined text of inline-only subtrees (handles nested split currency/date spans)
      if (!nextCtx.inDeleted && !nextCtx.inButton && (node.children || []).length > 0 && isInlineOnlySubtree(node)) {
        addEntry(collectInlineSubtreeText(node), { ...nextCtx, isCombined: true, ownerEl: node });
      }

      const childNodes = node.childNodes || [];
      for (let i = 0; i < childNodes.length; i += 1) {
        walk(childNodes[i], nextCtx);
      }
    };

    walk(cardEl, {
      tag: (cardEl.tagName || 'DIV').toUpperCase(),
      inHeading: false,
      inLink: false,
      inButton: false,
      inDeleted: false,
      datetime: '',
      ownerEl: cardEl
    });

    return entries;
  }

  /**
   * Extract hotel name structurally from a card.
   * @param {Element} cardEl
   * @param {Element[]} ownAnchors
   * @returns {string}
   */
  function extractHotelName(cardEl, ownAnchors) {
    const headingOrder = ['h3', 'h2', 'h4'];
    for (const tag of headingOrder) {
      const headings = cardEl.querySelectorAll ? Array.from(cardEl.querySelectorAll(tag)) : [];
      for (const heading of headings) {
        const text = normalizeWhitespace(heading.textContent || '');
        if (text && !isGenericText(text) && !parsePriceAndCurrency(text) && !matchDateText(text)) {
          return text;
        }
      }
    }

    for (const anchor of ownAnchors) {
      const text = normalizeWhitespace(anchor.textContent || '');
      if (text && !isGenericText(text) && !parsePriceAndCurrency(text) && !matchDateText(text)) {
        return text;
      }
    }

    const images = cardEl.querySelectorAll ? Array.from(cardEl.querySelectorAll('img[alt]')) : [];
    for (const img of images) {
      const alt = normalizeWhitespace(img.getAttribute ? img.getAttribute('alt') || '' : '');
      if (alt && !GENERIC_IMG_ALT.test(alt) && !isGenericText(alt)) {
        return alt;
      }
    }

    return FALLBACK_VALUE;
  }

  /**
   * Collect sibling leaf texts from the exact inline row container holding the matched date
   * (e.g. <div><span>19 dic 2022 - 20 dic 2022</span><span>Selfoss</span></div> -> ["Selfoss"]).
   * @param {object} dateEntry
   * @param {Array<object>} allEntries
   * @param {string} matchedDate
   * @returns {string[]}
   */
  function collectDateRowCompanions(dateEntry, allEntries, matchedDate) {
    if (!dateEntry || !dateEntry.ownerEl) return [];
    let rowEl = null;
    if (dateEntry.isCombined) {
      rowEl = dateEntry.ownerEl;
    } else if (INLINE_TAGS.has(dateEntry.tag) && dateEntry.ownerEl.parentElement && isInlineOnlySubtree(dateEntry.ownerEl.parentElement)) {
      rowEl = dateEntry.ownerEl.parentElement;
    }
    if (!rowEl) return [];

    const companions = [];
    for (const candidate of allEntries) {
      if (candidate.isCombined || candidate.inDeleted || candidate.inHeading || candidate.inButton) continue;
      if (!candidate.ownerEl || !elementContains(rowEl, candidate.ownerEl)) continue;
      const parts = candidate.text.split(/\s*[·•|]\s*/).map(normalizeWhitespace).filter(Boolean);
      for (const part of parts) {
        if (part === matchedDate || matchDateText(part)) continue;
        companions.push(part);
      }
    }
    return companions;
  }

  /**
   * Extract date string and ISO start date from collected card entries.
   * Also returns sibling segments found alongside the date (both bullet-separated and adjacent inline spans).
   * @param {Array<object>} entries
   * @returns {{ date: string, isoDate: string, companionSegments: string[] }}
   */
  function extractDateInfo(entries) {
    const companionSegments = [];

    const ordered = [
      ...entries.filter((e) => !e.inDeleted && !e.inButton && e.tag === 'TIME'),
      ...entries.filter((e) => !e.inDeleted && !e.inButton && !e.inHeading && e.tag !== 'TIME')
    ];

    for (const entry of ordered) {
      const segments = entry.text.split(/\s*[·•|]\s*/).map(normalizeWhitespace).filter(Boolean);
      for (let i = 0; i < segments.length; i += 1) {
        const matched = matchDateText(segments[i]);
        if (matched) {
          for (let j = 0; j < segments.length; j += 1) {
            if (j !== i) companionSegments.push(segments[j]);
          }
          for (const sibling of collectDateRowCompanions(entry, entries, matched)) {
            if (!companionSegments.includes(sibling)) companionSegments.push(sibling);
          }
          const range = parseIsoDateRange(matched, entry.datetime);
          return {
            date: matched,
            checkIn: range.checkIn,
            checkOut: range.checkOut,
            isoDate: range.checkIn !== FALLBACK_VALUE ? range.checkIn : 'unknown-date',
            companionSegments
          };
        }
      }

      const fullMatch = matchDateText(entry.text);
      if (fullMatch) {
        for (const sibling of collectDateRowCompanions(entry, entries, fullMatch)) {
          if (!companionSegments.includes(sibling)) companionSegments.push(sibling);
        }
        const range = parseIsoDateRange(fullMatch, entry.datetime);
        return {
          date: fullMatch,
          checkIn: range.checkIn,
          checkOut: range.checkOut,
          isoDate: range.checkIn !== FALLBACK_VALUE ? range.checkIn : 'unknown-date',
          companionSegments
        };
      }

      if (entry.tag === 'TIME' && entry.datetime) {
        const isoFromAttr = parseIsoStartDate('', entry.datetime);
        if (isoFromAttr !== 'unknown-date') {
          return {
            date: entry.text || isoFromAttr,
            checkIn: isoFromAttr,
            checkOut: FALLBACK_VALUE,
            isoDate: isoFromAttr,
            companionSegments
          };
        }
      }
    }

    return {
      date: FALLBACK_VALUE,
      checkIn: FALLBACK_VALUE,
      checkOut: FALLBACK_VALUE,
      isoDate: 'unknown-date',
      companionSegments
    };
  }

  /**
   * Extract normalized English reservation status ("Completed", "Confirmed", "Cancelled", "Upcoming", "Past")
   * from localized Booking.com card labels.
   * @param {Array<object>} entries
   * @returns {string}
   */
  function extractStatusFromCard(entries) {
    const candidates = entries.filter((e) => !e.isCombined && !e.inDeleted && !e.inHeading && !e.inButton);
    for (const entry of candidates) {
      const segments = entry.text.split(/\s*[·•|]\s*/).map(normalizeWhitespace).filter(Boolean);
      for (const seg of segments) {
        for (const item of STATUS_PATTERNS) {
          if (item.regex.test(seg)) {
            return item.label;
          }
        }
      }
    }
    return FALLBACK_VALUE;
  }

  /**
   * Compute the number of nights between two ISO YYYY-MM-DD dates.
   * @param {string} checkIn
   * @param {string} checkOut
   * @returns {string}
   */
  function calculateNights(checkIn, checkOut) {
    if (typeof checkIn !== 'string' || typeof checkOut !== 'string') return FALLBACK_VALUE;
    const m1 = checkIn.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const m2 = checkOut.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m1 || !m2) return FALLBACK_VALUE;
    const t1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
    const t2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
    const diff = Math.round((t2 - t1) / 86400000);
    return diff >= 1 && diff <= 366 ? String(diff) : FALLBACK_VALUE;
  }

  /**
   * Extract primary price, taxes & fees breakdown (both included and excluded), and final tax-inclusive total.
   * Maintains the exact accounting identity: Subtotal + Taxes_Fees = Total_Amount (never double-counts included taxes,
   * never sums mismatched currencies, and ignores strikethrough <del>/<s> prices).
   * @param {Array<object>} entries
   * @returns {{ price: string, subtotal: string, taxesFees: string, totalAmount: string, currency: string, taxNotes: string }}
   */
  function extractPriceInfo(entries) {
    const candidates = entries.filter((e) => !e.inDeleted && !e.inHeading && !e.inButton);
    let primary = null;
    let secondaryFallback = null;
    const taxItems = [];
    const seenTaxKeys = new Set();

    for (const entry of candidates) {
      const parsed = parsePriceAndCurrency(entry.text);
      if (!parsed) continue;

      const trimmed = entry.text.trim();
      const isTaxLine = TAX_LINE_REGEX.test(trimmed) && !NON_TAX_DISCOUNT_REGEX.test(trimmed);
      const isExplicitExcluded = EXCLUDED_TAX_REGEX.test(trimmed) && !NON_TAX_DISCOUNT_REGEX.test(trimmed);

      if (isTaxLine || (trimmed.startsWith('+') && isExplicitExcluded)) {
        const mode = isExplicitExcluded && !INCLUDED_TAX_REGEX.test(trimmed) ? 'excluded' : 'included';
        const dedupeKey = `${mode}|${parsed.currency}|${parsed.price}`;
        if (!seenTaxKeys.has(dedupeKey)) {
          seenTaxKeys.add(dedupeKey);
          taxItems.push({
            mode,
            amount: Number.parseFloat(parsed.price),
            currency: parsed.currency
          });
        }
        if (!secondaryFallback) secondaryFallback = parsed;
        continue;
      }

      const looksSecondary = SECONDARY_PRICE_QUALIFIER.test(trimmed) || trimmed.startsWith('-');
      if (!looksSecondary && !primary) {
        primary = parsed;
      } else if (!secondaryFallback) {
        secondaryFallback = parsed;
      }
    }

    const chosen = primary || secondaryFallback;
    if (!chosen) {
      return {
        price: FALLBACK_VALUE,
        subtotal: FALLBACK_VALUE,
        taxesFees: FALLBACK_VALUE,
        totalAmount: FALLBACK_VALUE,
        currency: FALLBACK_VALUE,
        taxNotes: FALLBACK_VALUE
      };
    }

    const baseNum = Number.parseFloat(chosen.price);
    const currency = chosen.currency;

    let includedSameCurrency = 0;
    let excludedSameCurrency = 0;
    const foreignTaxNotes = [];

    for (const tax of taxItems) {
      if (tax.currency !== currency) {
        const prefix = tax.mode === 'excluded' ? '+' : 'incl. ';
        foreignTaxNotes.push(`${prefix}${tax.currency} ${tax.amount.toFixed(2)}`);
      } else if (tax.mode === 'excluded') {
        excludedSameCurrency += tax.amount;
      } else {
        includedSameCurrency += tax.amount;
      }
    }

    // Clamp included taxes to baseNum so subtotal never turns negative on malformed labels
    const safeIncluded = Math.min(includedSameCurrency, baseNum);
    const subtotalNum = Math.max(0, baseNum - safeIncluded);
    const totalTaxesNum = safeIncluded + excludedSameCurrency;
    const totalAmountNum = baseNum + excludedSameCurrency;

    const noteParts = [];
    if (excludedSameCurrency > 0) {
      noteParts.push(`Excluded taxes added (+${currency} ${excludedSameCurrency.toFixed(2)})`);
    }
    if (safeIncluded > 0) {
      noteParts.push(`Includes ${currency} ${safeIncluded.toFixed(2)} taxes/fees`);
    }
    if (foreignTaxNotes.length > 0) {
      noteParts.push(`Other currency taxes: ${foreignTaxNotes.join(', ')}`);
    }
    if (noteParts.length === 0) {
      noteParts.push('Not itemized by Booking.com');
    }

    const totalStr = totalAmountNum.toFixed(2);
    return {
      price: totalStr,
      subtotal: subtotalNum.toFixed(2),
      taxesFees: totalTaxesNum.toFixed(2),
      totalAmount: totalStr,
      currency,
      taxNotes: noteParts.join('; ')
    };
  }

  /**
   * Extract city name structurally from <address>, date companion segments, or clean leaf card text nodes.
   * @param {Element} cardEl
   * @param {Array<object>} entries
   * @param {{ hotel: string, date: string, companionSegments: string[] }} context
   * @returns {string}
   */
  function extractCityName(cardEl, entries, context) {
    const isValidCityCandidate = (raw, { allowHotelSubstring = false } = {}) => {
      const text = normalizeWhitespace(raw);
      if (!text || text.length < 2 || text.length > 45) return false;
      if (text.split(/\s+/).length > 5) return false;
      if (!/\p{L}/u.test(text)) return false;
      if (/[%\d]/.test(text)) return false;
      if (text.toLowerCase() === (context.hotel || '').toLowerCase()) return false;
      if (
        !allowHotelSubstring &&
        context.hotel !== FALLBACK_VALUE &&
        context.hotel.toLowerCase().includes(text.toLowerCase()) &&
        text.length > 4 &&
        text.length >= context.hotel.length * 0.7
      ) {
        return false;
      }
      if (isGenericText(text)) return false;
      if (parsePriceAndCurrency(text)) return false;
      if (matchDateText(text)) return false;
      if (/^https?:\/\//i.test(text)) return false;
      return true;
    };

    // 1. Semantic <address> element (trusted location cue; allows e.g. "Saint-Tropez" inside "Saint-Tropez Bay")
    const addresses = cardEl.querySelectorAll ? Array.from(cardEl.querySelectorAll('address')) : [];
    for (const addr of addresses) {
      const text = normalizeWhitespace(addr.textContent || '');
      if (isValidCityCandidate(text, { allowHotelSubstring: true })) {
        return text;
      }
    }

    // 2. Companion segment next to date (e.g., "12 May 2026 - 15 May 2026 · Milan")
    for (const seg of context.companionSegments || []) {
      if (isValidCityCandidate(seg, { allowHotelSubstring: true })) {
        return seg;
      }
    }

    // 3. Clean leaf text nodes (excluding combined inline spans, headings, links, buttons, deleted text)
    const leafCandidates = entries.filter(
      (e) => !e.inDeleted && !e.inHeading && !e.inLink && !e.inButton && !e.isCombined
    );
    for (const entry of leafCandidates) {
      const segments = entry.text.split(/\s*[·•|]\s*/).map(normalizeWhitespace).filter(Boolean);
      for (const seg of segments) {
        if (isValidCityCandidate(seg, { allowHotelSubstring: false })) {
          return seg;
        }
      }
    }

    return FALLBACK_VALUE;
  }

  /**
   * Heuristically detect if the user appears to be logged out or shown a sign-in wall.
   * @param {Document} doc
   * @param {string} pageUrl
   * @param {number} tripsCount
   * @returns {boolean}
   */
  function detectSessionWarning(doc, pageUrl, tripsCount) {
    if (tripsCount > 0) return false;
    const lowerUrl = (pageUrl || '').toLowerCase();
    if (lowerUrl.includes('sign-in') || lowerUrl.includes('signin') || lowerUrl.includes('login')) {
      return true;
    }
    if (!doc || typeof doc.querySelector !== 'function') return false;
    if (doc.querySelector('input[type="password"]')) {
      return true;
    }
    const bodyText = normalizeWhitespace((doc.body && doc.body.textContent) || '').toLowerCase();
    return (
      bodyText.includes('sign in or create an account') ||
      bodyText.includes('enter your email address to sign in') ||
      bodyText.includes('your session has expired')
    );
  }

  /**
   * Check whether a URL has a non-empty query parameter value.
   * @param {string} urlStr
   * @param {string} paramName
   * @returns {boolean}
   */
  function hasNonEmptyParam(urlStr, paramName) {
    try {
      const val = new URL(urlStr).searchParams.get(paramName);
      return Boolean(val && val.trim());
    } catch (_err) {
      return false;
    }
  }

  /**
   * Validate and normalize a Booking.com trip folder URL (e.g. /mytrips.it.html?tid=...).
   * Strictly enforces https://secure.booking.com origin, default port, no userinfo, and /mytrips path.
   * @param {string} rawHref
   * @param {string} [baseUrl]
   * @returns {{ tid: string, url: string } | null}
   */
  function normalizeTripFolderUrl(rawHref, baseUrl = DEFAULT_BASE_URL) {
    if (typeof rawHref !== 'string' || !rawHref.trim()) return null;
    try {
      const parsed = new URL(rawHref.trim(), baseUrl);
      if (
        parsed.protocol !== 'https:' ||
        parsed.origin !== ALLOWED_ORIGIN ||
        parsed.hostname.toLowerCase() !== ALLOWED_HOST ||
        parsed.port !== '' ||
        parsed.username !== '' ||
        parsed.password !== ''
      ) {
        return null;
      }
      if (!MYTRIPS_PATH_REGEX.test(parsed.pathname)) {
        return null;
      }
      const tid = normalizeWhitespace(parsed.searchParams.get('tid') || parsed.searchParams.get('trip_id') || '');
      if (!tid) return null;
      parsed.hash = '';
      return { tid, url: parsed.toString() };
    } catch (_err) {
      return null;
    }
  }

  /**
   * Extract unique destination trip folder links (tid=...) from a Booking.com My Trips overview document.
   * Uses strictly structural selectors (zero CSS class names).
   * @param {Document} doc
   * @param {string} [baseUrl]
   * @returns {Array<{ id: string, tid: string, label: string, dateHint: string, url: string }>}
   */
  function extractTripFoldersFromDocument(doc, baseUrl = DEFAULT_BASE_URL) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return [];

    let currentPageTid = '';
    try {
      const baseParsed = new URL(baseUrl);
      currentPageTid = normalizeWhitespace(
        baseParsed.searchParams.get('tid') || baseParsed.searchParams.get('trip_id') || ''
      );
    } catch (_err) {
      currentPageTid = '';
    }

    const anchors = Array.from(doc.querySelectorAll('a[href*="tid="], a[href*="trip_id="]'));
    const byTid = new Map();
    let idx = 0;

    for (const anchor of anchors) {
      const rawHref = typeof anchor.getAttribute === 'function' ? anchor.getAttribute('href') : anchor.href;
      const normalized = normalizeTripFolderUrl(rawHref || '', baseUrl);
      if (!normalized) continue;
      if (currentPageTid && normalized.tid === currentPageTid) continue;

      if (byTid.has(normalized.tid)) {
        // Prefer URL explicitly pointing to tab=bookings if available
        const existing = byTid.get(normalized.tid);
        if (!existing.url.includes('tab=bookings') && normalized.url.includes('tab=bookings')) {
          existing.url = normalized.url;
        }
        continue;
      }

      idx += 1;
      const entries = collectCardTextEntries(anchor);
      const dateInfo = extractDateInfo(entries);

      // Extract destination label from heading inside anchor or clean leaf text
      let label = '';
      for (const hTag of ['h3', 'h2', 'h4']) {
        const heading = anchor.querySelector ? anchor.querySelector(hTag) : null;
        const hText = heading ? normalizeWhitespace(heading.textContent || '') : '';
        if (hText && !isGenericText(hText) && !matchDateText(hText) && !parsePriceAndCurrency(hText)) {
          label = hText;
          break;
        }
      }
      if (!label) {
        const leafCandidates = entries.filter((e) => !e.isCombined && !e.inDeleted && !e.inButton);
        for (const entry of leafCandidates) {
          const parts = entry.text.split(/\s*[·•|]\s*/).map(normalizeWhitespace).filter(Boolean);
          for (const part of parts) {
            if (
              part.length >= 2 &&
              part.length <= 45 &&
              part.split(/\s+/).length <= 5 &&
              !/[%\d]/.test(part) &&
              /\p{L}/u.test(part) &&
              !isGenericText(part) &&
              !matchDateText(part) &&
              !parsePriceAndCurrency(part)
            ) {
              label = part;
              break;
            }
          }
          if (label) break;
        }
      }

      byTid.set(normalized.tid, {
        id: `folder-${idx}`,
        tid: normalized.tid,
        label: label || `Trip Folder ${idx}`,
        dateHint: dateInfo.date || FALLBACK_VALUE,
        url: normalized.url
      });
    }

    return Array.from(byTid.values());
  }

  /**
   * Detect whether Booking.com is currently showing destination trip folders (e.g. ?view=trip_history)
   * rather than expanded individual booking cards.
   * @param {Document} doc
   * @param {string} pageUrl
   * @param {number} tripsCount
   * @param {number} [foldersCount=0]
   * @returns {boolean}
   */
  function detectTripFoldersView(doc, pageUrl, tripsCount, foldersCount = 0) {
    if (tripsCount > 0) return false;
    if (foldersCount > 0) return true;
    const lowerUrl = (pageUrl || '').toLowerCase();
    if (lowerUrl.includes('view=trip_history') && !lowerUrl.includes('tid=')) {
      return true;
    }
    if (!doc || typeof doc.querySelector !== 'function') return false;
    return Boolean(doc.querySelector('a[href*="tid="], a[href*="trip_id="]'));
  }

  /**
   * Parse all Booking.com trips (and overview trip folders if present) from a Document object
   * using purely structural selectors.
   * @param {Document} doc
   * @param {string} [baseUrl]
   * @returns {{ ok: boolean, pageUrl: string, scannedAt: string, sessionWarning: boolean, hasTripFolders: boolean, tripFolders: Array<object>, trips: Array<object> }}
   */
  function extractTripsFromDocument(doc, baseUrl) {
    const resolvedBaseUrl =
      baseUrl ||
      (doc && doc.location && doc.location.href) ||
      (typeof window !== 'undefined' && window.location && window.location.href) ||
      DEFAULT_BASE_URL;

    if (!doc || typeof doc.querySelectorAll !== 'function') {
      return {
        ok: true,
        pageUrl: resolvedBaseUrl,
        scannedAt: new Date().toISOString(),
        sessionWarning: false,
        hasTripFolders: false,
        tripFolders: [],
        trips: []
      };
    }

    const rawAnchors = Array.from(doc.querySelectorAll('a[href*="mybooking"]'));
    const validAnchorEntries = [];
    const groupedByKey = new Map();

    for (const anchor of rawAnchors) {
      const rawHref = typeof anchor.getAttribute === 'function' ? anchor.getAttribute('href') : anchor.href;
      const parsedLink = parseBookingLink(rawHref || '', resolvedBaseUrl);
      if (!parsedLink) continue;

      validAnchorEntries.push({ anchor, key: parsedLink.key });

      if (!groupedByKey.has(parsedLink.key)) {
        groupedByKey.set(parsedLink.key, {
          key: parsedLink.key,
          bookingNumber: parsedLink.bookingNumber,
          receiptUrl: parsedLink.receiptUrl,
          anchors: [anchor]
        });
      } else {
        const existing = groupedByKey.get(parsedLink.key);
        existing.anchors.push(anchor);
        if (!hasNonEmptyParam(existing.receiptUrl, 'pincode') && hasNonEmptyParam(parsedLink.receiptUrl, 'pincode')) {
          existing.receiptUrl = parsedLink.receiptUrl;
        }
      }
    }

    const trips = [];
    let index = 0;

    for (const group of groupedByKey.values()) {
      index += 1;
      const cardEl = findBookingCard(group.anchors, validAnchorEntries, group.key);
      const entries = collectCardTextEntries(cardEl);

      const hotel = extractHotelName(cardEl, group.anchors);
      const dateInfo = extractDateInfo(entries);
      const priceInfo = extractPriceInfo(entries);
      const status = extractStatusFromCard(entries);
      const city = extractCityName(cardEl, entries, {
        hotel,
        date: dateInfo.date,
        companionSegments: dateInfo.companionSegments
      });

      const nights = calculateNights(dateInfo.checkIn, dateInfo.checkOut);

      trips.push({
        id: group.bookingNumber !== FALLBACK_VALUE ? `booking-${group.bookingNumber}` : `trip-${index}`,
        bookingNumber: group.bookingNumber,
        confirmationNumber: group.bookingNumber,
        date: dateInfo.date || FALLBACK_VALUE,
        checkIn: dateInfo.checkIn || FALLBACK_VALUE,
        checkOut: dateInfo.checkOut || FALLBACK_VALUE,
        nights,
        isoDate: dateInfo.isoDate || 'unknown-date',
        hotel: hotel || FALLBACK_VALUE,
        city: city || FALLBACK_VALUE,
        country: FALLBACK_VALUE,
        status: status || FALLBACK_VALUE,
        paymentMethod: FALLBACK_VALUE,
        price: priceInfo.totalAmount || FALLBACK_VALUE,
        amount: priceInfo.totalAmount || FALLBACK_VALUE,
        subtotal: priceInfo.subtotal || FALLBACK_VALUE,
        taxesFees: priceInfo.taxesFees || FALLBACK_VALUE,
        totalAmount: priceInfo.totalAmount || FALLBACK_VALUE,
        currency: priceInfo.currency || FALLBACK_VALUE,
        taxNotes: priceInfo.taxNotes || FALLBACK_VALUE,
        receiptUrl: group.receiptUrl || FALLBACK_VALUE
      });
    }

    const tripFolders = extractTripFoldersFromDocument(doc, resolvedBaseUrl);

    return {
      ok: true,
      pageUrl: resolvedBaseUrl,
      scannedAt: new Date().toISOString(),
      sessionWarning: detectSessionWarning(doc, resolvedBaseUrl, trips.length),
      hasTripFolders: detectTripFoldersView(doc, resolvedBaseUrl, trips.length, tripFolders.length),
      tripFolders,
      trips
    };
  }

  const parserApi = Object.freeze({
    normalizeReceiptUrl,
    normalizeTripFolderUrl,
    parseBookingLink,
    normalizeAmount,
    parsePriceAndCurrency,
    matchDateText,
    parseIsoStartDate,
    parseIsoDateRange,
    calculateNights,
    extractStatusFromCard,
    extractPriceInfo,
    extractTripFoldersFromDocument,
    extractTripsFromDocument,
    detectSessionWarning
  });

  // Expose frozen parser API to popup.js when content.js is loaded inside popup.html for Deep Scan
  if (typeof globalThis !== 'undefined') {
    globalThis.BookingParser = parserApi;
  }

  // Register Chrome runtime message listener ONLY when running as a content script on secure.booking.com
  const isBookingContentContext =
    typeof window !== 'undefined' &&
    window.location &&
    window.location.origin === ALLOWED_ORIGIN;

  if (isBookingContentContext && typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (sender && sender.id && chrome.runtime.id && sender.id !== chrome.runtime.id) {
        return false;
      }
      if (!message || message.type !== 'SCAN_TRIPS') {
        return false;
      }
      try {
        const result = extractTripsFromDocument(document, window.location.href);
        sendResponse(result);
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to parse Booking.com trips page.',
          tripFolders: [],
          trips: []
        });
      }
      return false;
    });
  }

  // Conditional CommonJS export for zero-dependency automated QA testing in Node.js
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = parserApi;
  }
})();
