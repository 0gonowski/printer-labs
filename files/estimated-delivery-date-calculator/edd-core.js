/*
 * Estimated delivery date: the date arithmetic shared by the storefront block and the admin preview.
 *
 * Days are whole numbers counted from 1970-01-01, so a shopper's time zone can never move a date.
 * Only "now" is read in the shop's time zone; everything after that is calendar arithmetic.
 * Holidays arrive as plain dates that the admin page computes (edd-holidays.js) and saves.
 * Comments sit on lines of their own: the build drops those but keeps one after code, and every storefront asset
 * must stay under Shopify's 10 KB.
 */
(function (root) {
  'use strict';

  const DAY_MS = 86400000;

  // The shipping times a new shop starts with. Every other setting starts empty, as normalize() fills it in.
  const DEFAULTS = {
    cutoff: '14:00',
    processing: [0, 1],
    shipDays: [1, 2, 3, 4, 5],
    transit: [2, 4],
    deliveryDays: [1, 2, 3, 4, 5]
  };
  const RULE_TYPES = ['tag', 'collection', 'vendor', 'sku'];
  // How many delivery zones and product rules the Free plan uses in all: the zones first, then the rules. Pro uses
  // every one.
  const FREE = 3;

  function dayNumber(y, m, d) {
    return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
  }

  function weekday(day) {
    // 1970-01-01 was a Thursday
    return (((day + 4) % 7) + 7) % 7;
  }

  function parseIso(text) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text).trim());
    return m ? dayNumber(+m[1], +m[2], +m[3]) : null;
  }

  function clampInt(value, min, max, fallback) {
    const n = Math.round(Number(value));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  }

  function range(pair, max, fallback) {
    const a = clampInt(pair && pair[0], 0, max, fallback[0]);
    const b = clampInt(pair && pair[1], 0, max, fallback[1]);
    return [Math.min(a, b), Math.max(a, b)];
  }

  function days(list, fallback) {
    // 0 = Sunday
    const clean = Array.isArray(list) ? [0, 1, 2, 3, 4, 5, 6].filter(d => list.indexOf(d) !== -1) : [];
    return clean.length ? clean : fallback.slice();
  }

  function dates(list) {
    return Array.isArray(list) ? list.filter(d => parseIso(d) !== null) : [];
  }

  // A postal code, or a zone's prefix of one, as codes are compared: in capitals, without spaces and hyphens. A
  // prefix may end in * ("90*"), which means the same as without it.
  function postalCode(text) {
    return String(text || '').toUpperCase().replace(/[\s-]+|\*+$/g, '');
  }

  // Pro: the postal code the shopper entered in the product block for this country. It is kept in this browser only
  // (the block's Pro script saves it under the same name) and never sent anywhere.
  function savedPostal(country) {
    try {
      return localStorage.getItem('tf-edd-postal-' + country) || '';
    } catch {
      // No storage, or the browser blocks it for this site.
      return '';
    }
  }

  // Product rules: extra processing days by tag, collection handle, vendor or variant SKU. Settings saved before
  // collection and vendor rules existed keep their tag rules in `tagRules`.
  function rules(s) {
    const list = Array.isArray(s.rules) ? s.rules : Array.isArray(s.tagRules) ? s.tagRules.map(r => r && { type: 'tag', value: r.tag, extra: r.extra }) : [];
    return list
      .filter(r => r && RULE_TYPES.indexOf(r.type) !== -1 && String(r.value || '').trim())
      .map(r => ({ type: r.type, value: String(r.value).trim(), extra: clampInt(r.extra, 0, 60, 0) }));
  }

  // Saved settings may be old, partial or hand-edited, so every field is checked here.
  function normalize(input) {
    const s = input && typeof input === 'object' ? input : {};
    return {
      v: 1,
      tz: typeof s.tz === 'string' ? s.tz : '',
      cutoff: /^([01]\d|2[0-3]):[0-5]\d$/.test(s.cutoff) ? s.cutoff : DEFAULTS.cutoff,
      processing: range(s.processing, 60, DEFAULTS.processing),
      shipDays: days(s.shipDays, DEFAULTS.shipDays),
      transit: range(s.transit, 90, DEFAULTS.transit),
      deliveryDays: days(s.deliveryDays, DEFAULTS.deliveryDays),
      holidays: typeof s.holidays === 'string' ? s.holidays : '',
      holidayDates: dates(s.holidayDates),
      closed: dates(s.closed),
      zones: Array.isArray(s.zones) ? s.zones
        .filter(z => z && Array.isArray(z.countries))
        .map(z => ({
          countries: z.countries.map(c => String(c).trim().toUpperCase()).filter(c => /^[A-Z]{2}$/.test(c)),
          transit: range(z.transit, 90, DEFAULTS.transit),
          // A zone with a calendar of its own (code, or '' for none) has its own holidays for delivery; without one
          // it keeps the shop's.
          holidays: z.holidays,
          holidayDates: typeof z.holidays === 'string' ? dates(z.holidayDates) : null,
          // Pro: postal code prefixes that narrow the zone to part of its countries; without them it covers them whole.
          postal: Array.isArray(z.postal) ? z.postal.map(postalCode).filter(Boolean) : []
        }))
        .filter(z => z.countries.length) : [],
      rules: rules(s),
      preorder: clampInt(s.preorder, 0, 90, 0),
      // Pro: the product block also puts the date it shows into the cart line, so it stays with the order.
      orderDate: s.orderDate === true
    };
  }

  // Today's date and the minutes past midnight in the shop's time zone.
  function shopNow(now, tz) {
    let parts;
    try {
      parts = new Intl.DateTimeFormat('en-US', {
        timeZone: tz || undefined, year: 'numeric', month: 'numeric', day: 'numeric',
        hour: 'numeric', minute: 'numeric', hourCycle: 'h23'
      }).formatToParts(now);
    } catch {
      // Unknown zone name: fall back to the browser's own zone.
      return shopNow(now, '');
    }
    const get = type => Number(parts.find(p => p.type === type).value);
    return { day: dayNumber(get('year'), get('month'), get('day')), minutes: get('hour') * 60 + get('minute') };
  }

  /*
   * An item's extra processing days, from normalized settings: the largest over its matching product rules (on Free
   * only the first ones, as many as the zones leave of FREE), plus on Pro the pre-order days of a variant sold while
   * out of stock. A SKU rule ending in * matches every SKU that starts with the rest.
   */
  function extraDays(s, ctx) {
    const has = { tag: ctx.tags, collection: ctx.collections, vendor: ctx.vendor, sku: ctx.sku };
    let extra = 0;
    s.rules.filter((r, i) => ctx.pro || i < FREE - s.zones.length).forEach(r => {
      const value = r.value.toLowerCase();
      const prefix = r.type === 'sku' && value.endsWith('*');
      const match = fact => {
        const x = String(fact || '').trim().toLowerCase();
        return prefix ? x.startsWith(value.slice(0, -1)) : x === value;
      };
      if ([].concat(has[r.type]).some(match)) extra = Math.max(extra, r.extra);
    });
    return ctx.pro && ctx.backorder ? extra + s.preorder : extra;
  }

  // Moves forward `count` days that pass `ok`; the cap stops a loop if no day ever passes.
  function advance(d, left, ok) {
    for (let guard = 0; left > 0 && guard < 1000; guard++) {
      d++;
      if (ok(d)) left--;
    }
    return d;
  }

  /*
   * context: { pro, country, postal, tags, collections, vendor, sku, backorder }, postal being the shopper's postal
   * code. On Free the first FREE zones and product rules count, the zones first; Pro uses every one. Returns calendar
   * days: the shop's today, when the order ships (shipFrom..shipTo) and arrives (from..to), plus the minutes left
   * before today's cutoff: null when today's dispatch is already missed, and when extra days (a product rule or
   * pre-order days) apply, since such an item does not ship on the cutoff anyway.
   */
  function estimate(input, now, context) {
    const s = normalize(input);
    const ctx = context || {};
    const today = shopNow(now || new Date(), s.tz);
    const holidays = new Set(s.holidayDates.map(parseIso));
    const closed = new Set(s.closed.map(parseIso));

    const canShip = d => s.shipDays.indexOf(weekday(d)) !== -1 && !holidays.has(d) && !closed.has(d);

    const [hh, mm] = s.cutoff.split(':').map(Number);
    const cutoff = hh * 60 + mm;
    const beforeCutoff = canShip(today.day) && today.minutes < cutoff;
    // Otherwise the next day the shop ships on.
    const start = beforeCutoff ? today.day : advance(today.day, 1, canShip);

    const extra = extraDays(s, ctx);
    // The shopper's zone. A zone with postal codes covers the codes that start with one of them and wins over a zone
    // for the whole country; between two such zones the longer matching prefix wins, then the zone listed first.
    // Postal codes are Pro: on Free a zone with them never applies, and only the first FREE zones count.
    const code = ctx.pro ? postalCode(ctx.postal) : '';
    const fit = z => (z.postal.length ? Math.max(...z.postal.map(p => (code.startsWith(p) ? p.length : -1))) : 0);
    const zone = s.zones
      .filter((z, i) => (ctx.pro || i < FREE) && z.countries.indexOf(String(ctx.country || '').toUpperCase()) !== -1 && fit(z) >= 0)
      .sort((a, b) => fit(b) - fit(a))[0];
    const transit = zone ? zone.transit : s.transit;
    // The shopper's zone may have holidays of its own for delivery; dispatch keeps the shop's.
    const off = zone && zone.holidayDates ? new Set(zone.holidayDates.map(parseIso)) : holidays;
    const canDeliver = d => s.deliveryDays.indexOf(weekday(d)) !== -1 && !off.has(d);

    const shipFrom = advance(start, s.processing[0] + extra, canShip);
    const shipTo = advance(start, s.processing[1] + extra, canShip);
    return {
      today: today.day,
      shipFrom,
      shipTo,
      from: advance(shipFrom, transit[0], canDeliver),
      to: advance(shipTo, transit[1], canDeliver),
      cutoffLeft: beforeCutoff && !extra ? cutoff - today.minutes : null
    };
  }

  // A date never breaks across lines on a narrow product column: its spaces become no-break spaces.
  function keepTogether(text) {
    return text.replace(/\s/g, ' ');
  }

  // Dates are formatted in UTC because day numbers are UTC midnights. A range may break only at the separator
  // between its two dates: the shared part just before the end date's first part. Brief dates, under the steps of
  // the timeline style, leave the weekday out ("Dec 16 – 17").
  function formatDates(from, to, locale, brief) {
    const long = { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' };
    const short = { weekday: brief ? undefined : 'short', day: 'numeric', month: 'short', timeZone: 'UTC' };
    const first = new Date(from * DAY_MS);
    const last = new Date(to * DAY_MS);
    try {
      new Intl.DateTimeFormat(locale);
    } catch {
      locale = 'en';
    }
    if (from === to) return keepTogether(new Intl.DateTimeFormat(locale, brief ? short : long).format(first));
    const fmt = new Intl.DateTimeFormat(locale, short);
    // Across New Year Intl's range would name both years, so such a range is written as its two dates, like every
    // range in a browser without formatRangeToParts.
    if (!fmt.formatRangeToParts || first.getUTCFullYear() !== last.getUTCFullYear()) {
      return keepTogether(fmt.format(first)) + ' – ' + keepTogether(fmt.format(last));
    }
    const parts = fmt.formatRangeToParts(first, last);
    const end = parts.findIndex(part => part.source === 'endRange');
    return parts.map((part, i) => (i === end - 1 && part.source === 'shared' ? part.value : keepTogether(part.value))).join('');
  }

  function fill(template, values) {
    return String(template).replace(/\{(\w+)\}/g, (all, key) => (key in values ? values[key] : all));
  }

  root.TabfinchEdd = { DEFAULTS, RULE_TYPES, FREE, normalize, extraDays, estimate, formatDates, fill, dayNumber, parseIso, weekday, postalCode, savedPostal };
})(globalThis);
