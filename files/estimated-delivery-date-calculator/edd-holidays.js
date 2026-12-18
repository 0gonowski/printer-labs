/*
 * Public holiday calendars for the delivery-date app. Only the admin page loads this file: it turns
 * the merchant's chosen calendar into plain dates saved with the settings, so the storefront script
 * stays small (Shopify allows 10 KB per app block script).
 */
(function (root) {
  'use strict';

  const E = root.TabfinchEdd;
  const { dayNumber, weekday } = E;
  const CALENDARS = ['PL', 'DE', 'CZ', 'FR', 'IT', 'ES', 'NL', 'GB', 'US', 'CA', 'AU'];

  // A day number as an ISO date, the form the settings save. It lives here, not in edd-core.js, because the
  // storefront scripts never write dates.
  function isoOf(day) {
    return new Date(day * 86400000).toISOString().slice(0, 10);
  }

  // Gregorian Easter Sunday (Meeus/Jones/Butcher).
  function easter(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100;
    const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return dayNumber(y, month, day);
  }

  // The n-th given weekday of a month; n = -1 means the last one.
  function nthWeekday(y, m, wd, n) {
    if (n > 0) {
      const first = dayNumber(y, m, 1);
      return first + ((wd - weekday(first) + 7) % 7) + (n - 1) * 7;
    }
    const last = dayNumber(y, m + 1, 0);
    return last - ((weekday(last) - wd + 7) % 7);
  }

  function isWeekend(day) {
    const w = weekday(day);
    return w === 0 || w === 6;
  }

  function nextFreeWeekday(day, taken) {
    let d = day;
    while (isWeekend(d) || taken.indexOf(d) !== -1) d++;
    return d;
  }

  // Fixed-date holidays that, on a weekend, are also taken on the next weekday not already a holiday (Christmas on a
  // Saturday: Monday; Boxing Day on the Sunday after it: Tuesday). The date itself stays in, for shops and carriers
  // that work weekends.
  function withWeekdaySubstitutes(y, dates, out) {
    dates.forEach(s => {
      const [m, d] = s.split('-').map(Number);
      const day = dayNumber(y, m, d);
      out.push(day);
      if (isWeekend(day) || out.indexOf(day) !== out.length - 1) out.push(nextFreeWeekday(day, out));
    });
  }

  // National public holidays on which shops and carriers stop. Regional holidays are left out.
  function holidaysFor(code, y) {
    const e = easter(y);
    const out = [];
    const fixed = list => list.forEach(s => {
      const [m, d] = s.split('-').map(Number);
      out.push(dayNumber(y, m, d));
    });
    switch (code) {
      case 'PL':
        fixed(['1-1', '1-6', '5-1', '5-3', '8-15', '11-1', '11-11', '12-25', '12-26']);
        if (y >= 2025) fixed(['12-24']); // Christmas Eve became a public holiday in 2025
        out.push(e, e + 1, e + 49, e + 60);
        break;
      case 'DE':
        fixed(['1-1', '5-1', '10-3', '12-25', '12-26']);
        out.push(e - 2, e + 1, e + 39, e + 50);
        break;
      case 'CZ':
        fixed(['1-1', '5-1', '5-8', '7-5', '7-6', '9-28', '10-28', '11-17', '12-24', '12-25', '12-26']);
        out.push(e - 2, e + 1);
        break;
      case 'FR':
        fixed(['1-1', '5-1', '5-8', '7-14', '8-15', '11-1', '11-11', '12-25']);
        out.push(e + 1, e + 39, e + 50);
        break;
      case 'IT':
        fixed(['1-1', '1-6', '4-25', '5-1', '6-2', '8-15', '11-1', '12-8', '12-25', '12-26']);
        out.push(e + 1);
        break;
      case 'ES':
        fixed(['1-1', '1-6', '5-1', '8-15', '10-12', '11-1', '12-6', '12-8', '12-25']);
        out.push(e - 2);
        break;
      case 'NL': {
        fixed(['1-1', '12-25', '12-26']);
        const kingsDay = dayNumber(y, 4, 27);
        out.push(weekday(kingsDay) === 0 ? kingsDay - 1 : kingsDay);
        out.push(e + 1, e + 39, e + 50);
        break;
      }
      case 'GB': { // England and Wales; weekend holidays move to the next free weekday
        const newYear = dayNumber(y, 1, 1);
        out.push(isWeekend(newYear) ? nextFreeWeekday(newYear, out) : newYear);
        out.push(e - 2, e + 1, nthWeekday(y, 5, 1, 1), nthWeekday(y, 5, 1, -1), nthWeekday(y, 8, 1, -1));
        const christmas = dayNumber(y, 12, 25);
        const xmas = isWeekend(christmas) ? nextFreeWeekday(christmas, out) : christmas;
        out.push(xmas);
        const boxing = dayNumber(y, 12, 26);
        out.push(isWeekend(boxing) || boxing === xmas ? nextFreeWeekday(boxing, out) : boxing);
        break;
      }
      case 'US': { // federal holidays; Saturday ones are observed on Friday, Sunday ones on Monday
        ['1-1', '6-19', '7-4', '11-11', '12-25'].forEach(s => {
          const [m, d] = s.split('-').map(Number);
          const day = dayNumber(y, m, d);
          const w = weekday(day);
          out.push(day, w === 6 ? day - 1 : w === 0 ? day + 1 : day);
        });
        out.push(nthWeekday(y, 1, 1, 3), nthWeekday(y, 2, 1, 3), nthWeekday(y, 5, 1, -1),
          nthWeekday(y, 9, 1, 1), nthWeekday(y, 10, 1, 2), nthWeekday(y, 11, 4, 4));
        break;
      }
      case 'CA': { // the federal general holidays of the Canada Labour Code; provincial ones such as Family Day are left out
        const may24 = dayNumber(y, 5, 24);
        // Good Friday, Victoria Day (the last Monday before 25 May), Labour Day, Thanksgiving (second Monday of October)
        out.push(e - 2, may24 - ((weekday(may24) + 6) % 7), nthWeekday(y, 9, 1, 1), nthWeekday(y, 10, 1, 2));
        withWeekdaySubstitutes(y, ['1-1', '7-1', '9-30', '11-11', '12-25', '12-26'], out);
        break;
      }
      case 'AU': // holidays of every state and territory; the King's Birthday and Labour Day differ by state, so they are left out
        out.push(e - 2, e + 1, dayNumber(y, 4, 25)); // Anzac Day has no weekday substitute in most states
        withWeekdaySubstitutes(y, ['1-1', '1-26', '12-25', '12-26'], out);
        break;
    }
    return out;
  }

  // Sorted ISO dates of a calendar's holidays from `fromYear` through `years` years.
  function holidayDates(code, fromYear, years) {
    if (CALENDARS.indexOf(code) === -1) return [];
    const all = new Set();
    for (let y = fromYear; y < fromYear + years; y++) holidaysFor(code, y).forEach(d => all.add(d));
    return [...all].sort((a, b) => a - b).map(isoOf);
  }

  root.TabfinchHolidays = { CALENDARS, easter, holidaysFor, holidayDates, isoOf };
})(globalThis);
