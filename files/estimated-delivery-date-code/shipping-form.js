/*
 * The shipping fields that the delivery date calculator and the delivery date code generator share
 * (site/_partials/shipping-fields.html): they start at the defaults of Finch Estimated Delivery Date and are read as
 * the app reads its own settings page. A page in another language brings the few words these scripts write in a JSON
 * block, <script type="application/json" id="calc-words">; without one they are in English.
 */
(() => {
  'use strict';

  const E = window.TabfinchEdd;
  const H = window.TabfinchHolidays;
  const DAY_MS = 86400000;
  const own = document.getElementById('calc-words');
  const words = Object.assign({
    noShipDay: 'Choose at least one day you ship orders.',
    noDeliveryDay: 'Choose at least one day the carrier delivers.',
    remove: 'Remove {date}'
  }, own && JSON.parse(own.textContent));
  // Dates in the page's language, as the visitor's own country writes them: British for a British visitor, else American.
  const language = document.documentElement.lang;
  const locale = new RegExp('^' + language + '-[a-z]{2}$', 'i').test(navigator.language) ? navigator.language : language;
  // The calendar the app picks for a new shop from its time zone (home.js, guessCalendar).
  const TZ_CALENDAR = {
    'Europe/Warsaw': 'PL', 'Europe/Berlin': 'DE', 'Europe/Prague': 'CZ', 'Europe/Paris': 'FR',
    'Europe/Rome': 'IT', 'Europe/Madrid': 'ES', 'Europe/Amsterdam': 'NL', 'Europe/London': 'GB'
  };

  function guessCalendar(tz) {
    if (TZ_CALENDAR[tz]) return TZ_CALENDAR[tz];
    if (/^America\/(Toronto|Montreal|Vancouver|Edmonton|Winnipeg|Regina|Halifax|Moncton|St_Johns|Whitehorse|Yellowknife|Iqaluit)$/.test(tz)) return 'CA';
    if (/^Australia\//.test(tz)) return 'AU';
    return /^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit|Boise|Indiana|Kentucky)/.test(tz) ||
      tz === 'Pacific/Honolulu' ? 'US' : '';
  }

  const pad = n => String(n).padStart(2, '0');
  const hhmm = minutes => pad(Math.floor(minutes / 60)) + ':' + pad(minutes % 60);
  const format = (day, options) => new Intl.DateTimeFormat(locale, Object.assign({ timeZone: 'UTC' }, options)).format(new Date(day * DAY_MS));
  const shortDate = day => format(day, { weekday: 'short', day: 'numeric', month: 'short' });
  const longDate = day => format(day, { weekday: 'long', day: 'numeric', month: 'long' });

  function element(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  // Starts the fields of `form` and calls `changed` whenever one of them has a new value.
  function start(form, changed) {
    const field = name => form.elements[name];
    const closedList = form.querySelector('#closed-list');
    const closed = new Set();

    function checkedDays(name) {
      return [...form.querySelectorAll('input[name="' + name + '"]:checked')].map(input => Number(input.value));
    }

    // The settings as the app saves them, counting in `tz`, with the holidays of `years` years from `firstYear`.
    function settings(tz, firstYear, years) {
      const code = field('holidays').value;
      return E.normalize({
        tz,
        cutoff: field('cutoff').value,
        processing: [field('proc-min').value, field('proc-max').value],
        shipDays: checkedDays('ship'),
        transit: [field('transit-min').value, field('transit-max').value],
        deliveryDays: checkedDays('deliver'),
        holidays: code,
        holidayDates: code ? H.holidayDates(code, firstYear, years) : [],
        closed: [...closed].sort()
      });
    }

    // What keeps the fields from giving a date, or ''.
    function problem() {
      if (!checkedDays('ship').length) return words.noShipDay;
      return checkedDays('deliver').length ? '' : words.noDeliveryDay;
    }

    // Shows the number the engine counts with once a field is left: a number past the app's limit is brought back to
    // it. A range typed backwards stays as typed (the engine counts it the right way round), because the other end may
    // be the next field the visitor changes.
    function tidyNumber(input) {
      const key = input.name.startsWith('proc') ? 'processing' : 'transit';
      input.value = String(E.normalize({ [key]: [input.value, input.value] })[key][0]);
    }

    function renderClosed() {
      closedList.replaceChildren(...[...closed].sort().map(iso => {
        const item = element('li');
        const remove = element('button', 'chip-remove');
        remove.type = 'button';
        remove.setAttribute('aria-label', words.remove.replace('{date}', longDate(E.parseIso(iso))));
        remove.dataset.iso = iso;
        item.append(element('span', '', shortDate(E.parseIso(iso))), remove);
        return item;
      }));
      closedList.hidden = !closed.size;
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
      changed();
    }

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

    form.addEventListener('input', changed);
    form.addEventListener('change', event => {
      if (/^(proc|transit)-/.test(event.target.name)) tidyNumber(event.target);
      changed();
    });
    form.addEventListener('submit', event => event.preventDefault());
    form.querySelector('#closed-add').addEventListener('click', addClosed);
    field('closed-date').addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        addClosed();
      }
    });
    closedList.addEventListener('click', event => {
      const button = event.target.closest('button[data-iso]');
      if (!button) return;
      closed.delete(button.dataset.iso);
      renderClosed();
      changed();
      field('closed-date').focus();
    });
    return { settings, problem, zone };
  }

  window.ShippingForm = { start, words, locale, format, shortDate, longDate, hhmm, pad, element };
})();
