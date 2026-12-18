/*
 * The shopper lines of the product block and the admin preview: the "order within" countdown and the delivery
 * dates. Kept apart from edd-core.js so the cart embed, which shows the dates alone, stays small.
 */
(function (E) {
  'use strict';

  /*
   * strings: delivery ('... {dates}'), countdown ('... {time}') and the time formats
   * time_hm ('{hours} h {minutes} min'), time_h and time_m. Abbreviated units keep every
   * language free of plural forms.
   */
  function message(result, strings, locale, showCountdown) {
    const lines = [];
    if (showCountdown && result.cutoffLeft !== null) {
      const hours = Math.floor(result.cutoffLeft / 60);
      const minutes = result.cutoffLeft % 60;
      const format = hours && minutes ? strings.time_hm : hours ? strings.time_h : strings.time_m;
      lines.push(E.fill(strings.countdown, { time: E.fill(format, { hours, minutes }) }));
    }
    lines.push(E.fill(strings.delivery, { dates: E.formatDates(result.from, result.to, locale) }));
    return lines;
  }

  E.message = message;
})(globalThis.TabfinchEdd);
