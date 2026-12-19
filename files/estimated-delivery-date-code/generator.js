/*
 * The delivery date code generator (estimated-delivery-date-code.html). The page itself holds the whole code, working
 * with the starting settings; this script writes the visitor's settings into it, shows the result running in a frame
 * of its own and copies it. The fields are in shipping-form.js, and edd-core.js and edd-holidays.js beside this file
 * are the Finch app's own sources, so the settings are read as the app reads them. Nothing typed is sent anywhere.
 */
(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const form = $('calc');
  const template = $('code').textContent;
  const { start: startFields, locale } = window.ShippingForm;
  // Countdown, delivery line and the short units of time, as the app's product block words them (the theme
  // extension's locales); tools/tests/delivery-date-code.e2e.mjs compares the two.
  const WORDING = {
    en: ['Order within {time}', 'Estimated delivery: {dates}', 'h', 'min'],
    cs: ['Objednejte během {time}', 'Předpokládané doručení: {dates}', 'h', 'min'],
    da: ['Bestil inden for {time}', 'Forventet levering: {dates}', 't', 'min'],
    de: ['Bestellen Sie innerhalb von {time}', 'Voraussichtliche Lieferung: {dates}', 'Std.', 'Min.'],
    es: ['Haz tu pedido en las próximas {time}', 'Entrega estimada: {dates}', 'h', 'min'],
    fr: ['Commandez dans les {time}', 'Livraison estimée : {dates}', 'h', 'min'],
    it: ['Ordina entro {time}', 'Consegna stimata: {dates}', 'h', 'min'],
    nl: ['Bestel binnen {time}', 'Verwachte levering: {dates}', 'u', 'min'],
    pl: ['Zamów w ciągu {time}', 'Przewidywana dostawa: {dates}', 'godz.', 'min'],
    'pt-BR': ['Peça em até {time}', 'Entrega estimada: {dates}', 'h', 'min'],
    'pt-PT': ['Encomende nas próximas {time}', 'Entrega estimada: {dates}', 'h', 'min'],
    sv: ['Beställ inom {time}', 'Beräknad leverans: {dates}', 'tim', 'min']
  };
  // How many calendar years of holidays go into the code, this one included: as many as the app saves.
  const YEARS = 3;
  let waiting = 0;
  let copied = 0;

  // The option for the visitor's own language, with American or British dates for English.
  function ownLanguage() {
    const [language, region] = navigator.language.split('-');
    if (language === 'en') return !region || region === 'US' || region === 'CA' ? 'en-US' : 'en-GB';
    if (language === 'pt') return region === 'PT' ? 'pt-PT' : 'pt-BR';
    return WORDING[language] ? language : 'en-US';
  }

  function fillZones(own) {
    const zones = Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : [];
    const select = $('zone');
    for (const zone of new Set([own || 'UTC', ...zones, 'UTC'])) select.append(new Option(zone.replace(/_/g, ' '), zone));
    select.value = own || 'UTC';
  }

  const quote = text => "'" + text + "'";
  const list = values => '[' + values.join(', ') + ']';

  // Dates in rows of six, so that three years of holidays stay readable.
  function dateList(dates) {
    if (dates.length < 4) return list(dates.map(quote));
    const rows = [];
    for (let i = 0; i < dates.length; i += 6) rows.push('      ' + dates.slice(i, i + 6).map(quote).join(', '));
    return '[\n' + rows.join(',\n') + '\n    ]';
  }

  // The code with these settings: each "name: value" line of its settings gets the new value.
  function write(s, language, since) {
    const [countdown, delivery, hours, minutes] = WORDING[language] || WORDING.en;
    const values = {
      timeZone: quote(s.tz),
      cutoff: quote(s.cutoff),
      processing: list(s.processing),
      transit: list(s.transit),
      shipDays: list(s.shipDays),
      deliveryDays: list(s.deliveryDays),
      holidays: dateList(s.holidayDates.filter(date => date >= since)),
      closed: dateList(s.closed),
      language: quote(language),
      countdown: quote(countdown),
      delivery: quote(delivery),
      units: list([hours, minutes].map(quote))
    };
    return Object.keys(values).reduce((code, name) =>
      code.replace(new RegExp('^( {4}' + name + ': ).*?(,?)$', 'm'), (line, before, comma) => before + values[name] + comma), template);
  }

  // The code in a plain page of its own, as a theme would show it, with Liquid's values of a product in stock. That page
  // reports its height, because the text takes more lines on a phone.
  function preview(code) {
    $('preview').srcdoc = '<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:20px 24px;background:#fff;color:#1a1a1a;'
      + 'font:16px/1.5 system-ui,sans-serif}.buy{padding:10px;border-radius:6px;background:#1a1a1a;color:#fff;text-align:center}</style>'
      + '<div class="buy">Add to cart</div>' + code.replace(/data-variant="[^"]*"/, 'data-variant="1"').replace(/data-no-date="[^"]*"/, 'data-no-date=""')
      + '<script>new ResizeObserver(() => parent.postMessage(document.body.offsetHeight, "*")).observe(document.body);</script>';
  }

  function render() {
    const problem = shipping.problem();
    $('calc-error').textContent = problem;
    $('calc-error').hidden = !problem;
    $('result').hidden = !!problem;
    if (problem) return;
    const now = new Date();
    const tz = $('zone').value;
    const since = new Date(now - 86400000).toISOString().slice(0, 10); // a day back, for a zone where it is still yesterday
    const s = shipping.settings(tz, now.getFullYear(), YEARS);
    const code = write(s, $('language').value, since);
    $('code').textContent = code;
    preview(code);
    const time = new Intl.DateTimeFormat(locale, { timeZone: tz, weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
    $('preview-note').textContent = 'Now: ' + time + ' in your shop. The countdown shows only before the cutoff on a day you ship.';
    $('until').textContent = s.holidayDates.length ? 'the end of ' + (now.getFullYear() + YEARS - 1) : 'the last date in the list';
  }

  function say(text) {
    clearTimeout(copied);
    $('copied').textContent = text;
    copied = setTimeout(() => { $('copied').textContent = ''; }, 4000);
  }

  // The frame reloads with every change, so a field being typed in waits a moment.
  function soon() {
    clearTimeout(waiting);
    waiting = setTimeout(render, 120);
  }

  const shipping = startFields(form, soon);
  fillZones(shipping.zone);
  $('language').value = ownLanguage();
  $('copy').addEventListener('click', async () => {
    render();
    try {
      await navigator.clipboard.writeText($('code').textContent);
      say('Copied');
    } catch {
      // The browser keeps the clipboard closed to this page: the visitor copies the marked code by hand.
      getSelection().selectAllChildren($('code'));
      say('Marked: press Ctrl+C or ⌘C');
    }
  });
  addEventListener('message', event => {
    if (event.source === $('preview').contentWindow && event.data > 0) $('preview').style.height = event.data + 2 + 'px'; // its border
  });
  for (const element of document.querySelectorAll('[data-script]')) element.hidden = false;
  $('calc-js').hidden = true;
  render();
})();
