/*
 * The estimated delivery date calculator (estimated-delivery-date-calculator.html). It counts with the date rules of
 * Finch Estimated Delivery Date: edd-core.js, edd-message.js and edd-holidays.js beside this file are the app's own
 * sources, copied by tools/site.mjs, so the page cannot count differently from the app. The shipping fields are in
 * shipping-form.js. Everything happens in this page: nothing typed is sent anywhere or kept after the page closes.
 */
(() => {
  'use strict';

  const E = window.TabfinchEdd;
  const DAY_MS = 86400000;
  const $ = id => document.getElementById(id);
  const form = $('calc');
  const field = name => form.elements[name];
  // The product block's English shopper lines (the theme extension's en locale), so the preview reads as the block does.
  const STRINGS = { delivery: 'Estimated delivery: {dates}', countdown: 'Order within {time}', time_hm: '{hours} h {minutes} min', time_h: '{hours} h', time_m: '{minutes} min' };
  const { start: startFields, locale, format, shortDate, longDate, hhmm, pad, element } = window.ShippingForm;

  const yearOf = day => new Date(day * DAY_MS).getUTCFullYear();
  const dates = (from, to) => E.formatDates(from, to, locale);
  // The settings count in UTC, so an order typed as a day and a time in the shop's own zone is that moment in UTC.
  const moment = (day, minutes) => new Date(day * DAY_MS + minutes * 60000);

  // The shop's settings, with the holidays of every year the counting may touch.
  function settings(days) {
    const years = days.map(yearOf);
    const first = Math.min(...years) - 1;
    return shipping.settings('UTC', first, Math.max(...years) - first + 2);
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
    if (shipping.problem()) return showError(shipping.problem());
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

  function setNow() {
    const now = new Date();
    field('order-date').value = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
    field('order-time').value = hhmm(now.getHours() * 60 + now.getMinutes());
  }

  const shipping = startFields(form, render);
  setNow();
  $('order-now').addEventListener('click', () => {
    setNow();
    render();
  });
  $('calc-js').hidden = true;
  $('calc-wrap').hidden = false;
  render();
})();
