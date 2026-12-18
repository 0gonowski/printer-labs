/*
 * The estimated delivery date calculator (estimated-delivery-date-calculator.html). It counts with the date rules of
 * Finch Estimated Delivery Date: edd-core.js, edd-message.js and edd-holidays.js beside this file are the app's own
 * sources, copied by tools/site.mjs, so the page cannot count differently from the app. Everything happens in this
 * page: nothing typed is sent anywhere or kept after the page closes.
 */
(() => {
  'use strict';

  const E = window.TabfinchEdd;
  const H = window.TabfinchHolidays;
  const DAY_MS = 86400000;
  const $ = id => document.getElementById(id);
  const form = $('calc');
  const field = name => form.elements[name];
  // The product block's English shopper lines (the theme extension's en locale), so the preview reads as the block does.
  const STRINGS = { delivery: 'Estimated delivery: {dates}', countdown: 'Order within {time}', time_hm: '{hours} h {minutes} min', time_h: '{hours} h', time_m: '{minutes} min' };
  // Dates in the visitor's English, else American English: the page itself is in English.
  const locale = /^en-[a-z]{2}$/i.test(navigator.language) ? navigator.language : 'en';
  // The calendar the app picks for a new shop from its time zone (home.js, guessCalendar).
  const TZ_CALENDAR = {
    'Europe/Warsaw': 'PL', 'Europe/Berlin': 'DE', 'Europe/Prague': 'CZ', 'Europe/Paris': 'FR',
    'Europe/Rome': 'IT', 'Europe/Madrid': 'ES', 'Europe/Amsterdam': 'NL', 'Europe/London': 'GB'
  };
  const closed = new Set();

  function guessCalendar(tz) {
    if (TZ_CALENDAR[tz]) return TZ_CALENDAR[tz];
    if (/^America\/(Toronto|Montreal|Vancouver|Edmonton|Winnipeg|Regina|Halifax|Moncton|St_Johns|Whitehorse|Yellowknife|Iqaluit)$/.test(tz)) return 'CA';
    if (/^Australia\//.test(tz)) return 'AU';
    return /^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit|Boise|Indiana|Kentucky)/.test(tz) ||
      tz === 'Pacific/Honolulu' ? 'US' : '';
  }

  const pad = n => String(n).padStart(2, '0');
  const hhmm = minutes => pad(Math.floor(minutes / 60)) + ':' + pad(minutes % 60);
  const yearOf = day => new Date(day * DAY_MS).getUTCFullYear();
  const format = (day, options) => new Intl.DateTimeFormat(locale, Object.assign({ timeZone: 'UTC' }, options)).format(new Date(day * DAY_MS));
  const shortDate = day => format(day, { weekday: 'short', day: 'numeric', month: 'short' });
  const longDate = day => format(day, { weekday: 'long', day: 'numeric', month: 'long' });
  const dates = (from, to) => E.formatDates(from, to, locale);
  // The settings count in UTC, so an order typed as a day and a time in the shop's own zone is that moment in UTC.
  const moment = (day, minutes) => new Date(day * DAY_MS + minutes * 60000);

  function checkedDays(name) {
    return [...form.querySelectorAll('input[name="' + name + '"]:checked')].map(input => Number(input.value));
  }

  // The settings as the app saves them, with the holidays of every year the counting may touch.
  function settings(days) {
    const years = days.map(yearOf);
    const first = Math.min(...years) - 1;
    const code = field('holidays').value;
    return E.normalize({
      tz: 'UTC',
      cutoff: field('cutoff').value,
      processing: [field('proc-min').value, field('proc-max').value],
      shipDays: checkedDays('ship'),
      transit: [field('transit-min').value, field('transit-max').value],
      deliveryDays: checkedDays('deliver'),
      holidays: code,
      holidayDates: code ? H.holidayDates(code, first, Math.max(...years) - first + 2) : [],
      closed: [...closed]
    });
  }

  function order() {
    const day = E.parseIso(field('order-date').value);
    const time = /^(\d{2}):(\d{2})/.exec(field('order-time').value);
    return day === null || !time ? null : { day, minutes: Number(time[1]) * 60 + Number(time[2]) };
  }

  // What each day is to the shop and to the carrier, for the calendar; the dates themselves come from the engine.
  function kinds(s) {
    const holidays = new Set(s.holidayDates.map(E.parseIso));
    const shut = new Set(s.closed.map(E.parseIso));
    return {
      holiday: d => holidays.has(d),
      closed: d => shut.has(d),
      ships: d => s.shipDays.indexOf(E.weekday(d)) !== -1 && !holidays.has(d) && !shut.has(d),
      delivers: d => s.deliveryDays.indexOf(E.weekday(d)) !== -1 && !holidays.has(d)
    };
  }

  function element(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  // Monday to Sunday rows from the order's week to the delivery's: each day of the order says what happens on it.
  function renderCalendar(s, o, r, cutoff) {
    const k = kinds(s);
    const monday = d => d - ((E.weekday(d) + 6) % 7);
    const first = monday(o.day);
    const last = monday(r.to) + 6;
    const list = $('cal-days');
    list.replaceChildren();
    $('cal').hidden = last - first > 62;
    if ($('cal').hidden) return;
    const off = (d, step) => (k.holiday(d) ? 'Public holiday' : step === 'ship' && k.closed(d) ? 'Shop closed'
      : step === 'ship' ? 'No dispatch' : 'No deliveries');
    for (let d = first; d <= last; d++) {
      const item = element('li');
      const inOrder = d >= o.day && d <= r.to;
      const what = [];
      const kind = new Set();
      if (inOrder) {
        const shipping = d >= r.shipFrom && d <= r.shipTo && k.ships(d);
        const arriving = d >= r.from && d <= r.to && k.delivers(d);
        if (d === o.day) {
          kind.add('order');
          what.push('Ordered ' + hhmm(o.minutes) + (k.ships(d) && o.minutes >= cutoff ? ', after the cutoff' : ''));
          if (!k.ships(d)) what.push(off(d, 'ship'));
        }
        if (shipping) { kind.add('ship'); what.push('Ships'); }
        if (arriving) { kind.add('arrive'); what.push('Can arrive'); }
        if (!what.length) {
          const step = d < r.shipTo ? 'ship' : 'deliver';
          const working = step === 'ship' ? k.ships(d) : k.delivers(d);
          kind.add(working ? 'work' : 'off');
          what.push(working ? (step === 'ship' ? 'Packing' : 'In transit') : off(d, step));
        }
      } else {
        kind.add('outside');
        item.setAttribute('aria-hidden', 'true');
      }
      item.className = [...kind].join(' ');
      const date = element('span', 'cal-date');
      const mark = d === first || d === o.day || format(d, { day: 'numeric' }) === '1';
      date.append(element('span', 'cal-num', format(d, mark ? { day: 'numeric', month: 'short' } : { day: 'numeric' })),
        element('span', 'cal-long', shortDate(d)));
      if (inOrder) date.prepend(element('span', 'vh', longDate(d) + ': '));
      item.append(date);
      if (inOrder) item.append(element('span', 'cal-what', what.join(', ')));
      list.append(item);
    }
  }

  // The last moment to order for delivery by `by` at the latest: going back from that day, first the end of each day
  // (an order after the cutoff, or on a day without dispatch), then the minute before its cutoff.
  function lastOrder(s, by, cutoff) {
    for (let d = by; d > by - 200; d--) {
      const late = E.estimate(s, moment(d, 23 * 60 + 59), {});
      if (late.to <= by) return { day: d, minutes: null, result: late };
      if (cutoff > 0) {
        const early = E.estimate(s, moment(d, cutoff - 1), {});
        if (early.to <= by && early.cutoffLeft !== null) return { day: d, minutes: cutoff, result: early };
      }
    }
    return null;
  }

  function showError(text) {
    $('calc-error').textContent = text;
    $('calc-error').hidden = !text;
    $('result').hidden = !!text;
  }

  function render() {
    const o = order();
    if (!o) return showError('Enter the day and time of the order.');
    if (!checkedDays('ship').length) return showError('Choose at least one day you ship orders.');
    if (!checkedDays('deliver').length) return showError('Choose at least one day the carrier delivers.');
    showError('');
    const byDay = E.parseIso(field('by-date').value);
    const s = settings(byDay === null ? [o.day] : [o.day, byDay]);
    const cutoff = Number(s.cutoff.slice(0, 2)) * 60 + Number(s.cutoff.slice(3));
    const r = E.estimate(s, moment(o.day, o.minutes), {});

    $('out-ships').textContent = dates(r.shipFrom, r.shipTo);
    $('out-arrives').textContent = dates(r.from, r.to);
    const lines = E.message(r, STRINGS, locale, true);
    $('out-countdown').textContent = lines.length > 1 ? lines[0] : '';
    $('out-countdown').hidden = lines.length < 2;
    $('out-delivery').textContent = lines[lines.length - 1];
    renderCalendar(s, o, r, cutoff);

    // What the cutoff is worth on the order's day: the same day's order on the other side of it.
    const k = kinds(s);
    let other = '';
    if (k.ships(o.day) && cutoff > 0) {
      const before = o.minutes < cutoff;
      const alt = E.estimate(s, moment(o.day, before ? cutoff : cutoff - 1), {});
      if (alt.from !== r.from || alt.to !== r.to) {
        other = (before ? 'An order at ' + s.cutoff + ' or later that day ships ' : 'The same order before ' + s.cutoff + ' would have shipped ')
          + dates(alt.shipFrom, alt.shipTo) + ' and ' + (before ? 'arrives ' : 'arrived ') + dates(alt.from, alt.to) + '.';
      }
    } else if (!k.ships(o.day)) {
      other = shortDate(o.day) + ' is not a dispatch day, so the order waits for the next one, whatever the time.';
    }
    $('out-other').textContent = other;
    $('out-other').hidden = !other;

    const by = byDay === null ? null : lastOrder(s, byDay, cutoff);
    const answer = $('out-by');
    if (byDay === null) answer.textContent = '';
    else if (!by) answer.textContent = 'With these settings, no order in the 200 days before ' + shortDate(byDay) + ' arrives by then.';
    else {
      answer.textContent = (by.minutes === null ? 'Order by the end of ' + longDate(by.day) : 'Order before ' + hhmm(by.minutes) + ' on ' + longDate(by.day))
        + '. It ships ' + dates(by.result.shipFrom, by.result.shipTo) + ' and arrives by ' + longDate(by.result.to) + ' at the latest.';
    }
  }

  // Shows the number the engine counts with once a field is left: a number past the app's limit is brought back to
  // it. A range typed backwards stays as typed (the engine counts it the right way round), because the other end may
  // be the next field the visitor changes.
  function tidyNumber(input) {
    const key = input.name.startsWith('proc') ? 'processing' : 'transit';
    input.value = String(E.normalize({ [key]: [input.value, input.value] })[key][0]);
  }

  function renderClosed() {
    const list = $('closed-list');
    list.replaceChildren(...[...closed].sort().map(iso => {
      const item = element('li');
      const remove = element('button', 'chip-remove');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Remove ' + longDate(E.parseIso(iso)));
      remove.dataset.iso = iso;
      item.append(element('span', '', shortDate(E.parseIso(iso))), remove);
      return item;
    }));
    list.hidden = !closed.size;
  }

  function addClosed() {
    const input = field('closed-date');
    if (E.parseIso(input.value) === null) {
      input.focus();
      return;
    }
    closed.add(input.value);
    input.value = '';
    renderClosed();
    render();
  }

  function setNow() {
    const now = new Date();
    field('order-date').value = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
    field('order-time').value = hhmm(now.getHours() * 60 + now.getMinutes());
  }

  function start() {
    for (let minutes = 0; minutes < 24 * 60; minutes += 30) field('cutoff').append(new Option(hhmm(minutes), hhmm(minutes)));
    field('cutoff').value = E.DEFAULTS.cutoff;
    field('proc-min').value = String(E.DEFAULTS.processing[0]);
    field('proc-max').value = String(E.DEFAULTS.processing[1]);
    field('transit-min').value = String(E.DEFAULTS.transit[0]);
    field('transit-max').value = String(E.DEFAULTS.transit[1]);
    form.querySelectorAll('input[name="ship"]').forEach(input => { input.checked = E.DEFAULTS.shipDays.indexOf(Number(input.value)) !== -1; });
    form.querySelectorAll('input[name="deliver"]').forEach(input => { input.checked = E.DEFAULTS.deliveryDays.indexOf(Number(input.value)) !== -1; });
    let zone = '';
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
      zone = '';
    }
    field('holidays').value = guessCalendar(zone);
    setNow();

    form.addEventListener('input', render);
    form.addEventListener('change', event => {
      if (/^(proc|transit)-/.test(event.target.name)) tidyNumber(event.target);
      render();
    });
    form.addEventListener('submit', event => event.preventDefault());
    $('order-now').addEventListener('click', () => {
      setNow();
      render();
    });
    $('closed-add').addEventListener('click', addClosed);
    field('closed-date').addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        addClosed();
      }
    });
    $('closed-list').addEventListener('click', event => {
      const button = event.target.closest('button[data-iso]');
      if (!button) return;
      closed.delete(button.dataset.iso);
      renderClosed();
      render();
      field('closed-date').focus();
    });
    $('calc-js').hidden = true;
    $('calc-wrap').hidden = false;
    render();
  }

  start();
})();
