/*
 * Tables -> an Excel workbook (.xlsx), CSV text, or cells to paste into Excel. DocShift's Excel export, also used by the
 * site's Markdown table to Excel converter (site/markdown-table-to-excel-converter.html and its other languages).
 *
 * A table is { title, header: [cell] or null, rows: [[cell]], align: ['', 'left', 'center', 'right'] }, and a cell is
 * { text, link, bold, code, mixed }. read() decides which cells are numbers and gives those a value and a number format; every
 * other cell reaches Excel as text, letter for letter: 00418, 2-4, 1:3 and =A1 are no numbers, no dates and no formulas.
 *
 * A cell becomes a number only when it can be read in one way. 1,234 is one thousand in some countries and little more
 * than one in others: the other numbers of the tables settle it, or else the person does; until then it stays text.
 */
(() => {
  'use strict';

  const DS = self.DocShift = self.DocShift || {};

  // ---- numbers -------------------------------------------------------------------------------------------------------
  const MONEY = '(?:(?:US|CA|AU|NZ|HK|NT|MX|A|C|R|S)?\\$|[\\p{Sc}]|zł|Kč|kr\\.?|Ft|Fr\\.|lei|лв\\.?|TL|Rp\\.?|Rs\\.?|đ|円|元|원|AED|AUD|BRL|CAD|CHF|CNY|CZK|DKK|EUR|GBP|HKD|HUF|IDR|ILS|INR|JPY|KRW|MXN|NOK|NZD|PLN|RON|SEK|SGD|TRY|UAH|USD|ZAR)';
  const SPACE = '[ \\u00a0\\u2009\\u202f]?';
  const NUMBER = new RegExp(`^([+−–-]?)(?:(${MONEY})(${SPACE}))?([+−–-]?)(\\d(?:[\\d.,'’ \\u00a0\\u2009\\u202f]*\\d)?)(?:(${SPACE})(%|${MONEY}))?$`, 'u');
  // Money written so has a comma between the thousands wherever it is used: $1,234 is no dollar and 23.4 cents.
  const COMMA_MONEY = /^(?:(?:US|CA|AU|NZ|HK|NT|A|C|S)?\$|[£₹¥￥₩円元원])$/;

  // Marks in Arabic and Hebrew texts that show nothing and only turn the direction of the writing.
  const DIRECTION = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

  // How the digits were written: { int, frac, grouped, sign }. sign says what stands before the decimals: 'point',
  // 'comma', '' when nothing shows it, or 'either' when 1,234 or 1.234 could be both.
  function digits(s) {
    let m = /^\d+$/.exec(s);
    if (m) return { int: s, frac: '', grouped: false, sign: '' };
    // 1 234 567,89 and 1'234.50
    m = /^(\d{1,3}(?:([ \u00a0\u2009\u202f'’])\d{3})(?:\2\d{3})*)(?:([.,])(\d+))?$/.exec(s);
    if (m) return { int: m[1].replace(/\D/g, ''), frac: m[4] || '', grouped: true, sign: m[3] ? (m[3] === ',' ? 'comma' : 'point') : '', phone: m[2] === ' ' && !m[3] && /^\d{3}(?: \d{3}){2,}$/.test(s) };
    // 1,234,567.89, 1.234.567,89 and the Indian 12,34,567
    m = /^(\d{1,3}(?:([.,])\d{3})+)(?:(?!\2)[.,](\d+))?$/.exec(s) || /^(\d{1,2}(?:(,)\d{2})+,\d{3})(?:\.(\d+))?$/.exec(s);
    if (m) {
      const int = m[1].replace(/\D/g, ''), sign = m[2] === ',' ? 'point' : 'comma';
      if (m[3] || m[1].split(m[2]).length > 2) return { int, frac: m[3] || '', grouped: true, sign };
      if (!/^0/.test(int)) return { either: m[1].split(m[2]), group: m[2], sign: 'either' };
    }
    m = /^(\d+)([.,])(\d+)$/.exec(s);
    return m && { int: m[1], frac: m[3], grouped: false, sign: m[2] === ',' ? 'comma' : 'point' };
  }

  // What a cell says, or null when it is no number at all.
  function parse(cell) {
    if (!cell || cell.code || cell.mixed) return null;
    const written = cell.text.replace(DIRECTION, '');
    // Accountants write -480,000 as (480,000).
    const inside = /^\(\s*([^()+−–-]+?)\s*\)$/.exec(written)?.[1];
    const m = NUMBER.exec(inside ?? written);
    if (!m || (m[1] && m[4]) || (m[2] && m[7])) return null;
    const [, first, before = '', gap = '', second, body, space = '', after = ''] = m;
    const found = digits(body);
    if (!found) return null;
    const brackets = inside !== undefined, minus = brackets || /[−–-]/.test(first + second), plus = (first + second) === '+';
    const value = { ...found, minus, plus, brackets, before: before && before + gap, after: after === '%' ? '' : after && space + after, percent: after === '%' && `${space}%` };
    if (value.sign === 'either' && value.group === ',' && COMMA_MONEY.test(before || after)) return settle(value, 'point');
    if (value.before || value.after || value.percent) value.phone = false;
    // +48123456789 is a phone number.
    else if (plus && (value.phone || (value.int || '').length > 7)) return null;
    return value;
  }

  // 1,234 once it is known what stands before the decimals.
  function settle(value, sign) {
    if (value.sign !== 'either') return value;
    const thousands = (value.group === ',') === (sign === 'point');
    return { ...value, int: thousands ? value.either.join('') : value.either[0], frac: thousands ? '' : value.either[1], grouped: thousands, sign };
  }

  const isMarked = v => !!(v.before || v.after || v.percent);
  const isBare = v => !v.grouped && !isMarked(v) && v.sign !== 'either';
  // Excel keeps 15 digits, and 0418 is no number: a code. A long decimal such as 3.141592653589793 is one as long as it
  // comes back with every digit.
  const isCode = v => v.sign !== 'either' && (/^0\d/.test(v.int) || (!v.frac && v.int.length > 15));
  const isRounded = v => !!v.frac && v.int.length + v.frac.length > 15 && String(Number(`${v.int}.${v.frac}`)) !== `${v.int}.${v.frac.replace(/0+$/, '')}`;

  // A column of codes or versions stays text as a whole, so that it can be sorted and searched: the bare numbers of
  // 00418, 10023 or of 3.9, 3.10. 8.0 and 9.0 look like versions too; 8.0 next to 7.5, or under "Weight (kg)", is a
  // measurement. Under "Date" 24.12 is a day, and under "Time" 14.30 a time of day.
  const VERSION = /version|versión|versão|release|wersja|バージョン|版本|버전/i, UNIT = /[([]\s*[\p{L}%°\p{Sc}]|[%\p{Sc}]/u;
  const MOMENT = /^(?:(date|datum|fecha|data|dato|päivä|tarih|tanggal|ngày|дата|日付|日期|날짜|التاريخ|תאריך|तारीख)|time|uhrzeit|zeit|hora|ora|heure|godzina|czas|tijd|tid|aika|saat|jam|waktu|giờ|время|час|時間|時刻|时间|시간|الوقت|שעה|समय)$/i;
  function columnKind(cells, heading = '') {
    const values = cells.map(c => c && parse(c)).filter(Boolean).filter(isBare);
    if (values.some(isCode)) return 'code';
    if (cells.some(c => c && /^v?\d+(?:\.\d+){2,}$/.test(c.text) && !/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(c.text) && !parse(c))) return 'version';
    // Where one cell says 1,2,3, the 1,2 of another is a list too and not a little more than one.
    if (cells.some(c => c && /^\d{1,3}(?:,\d{1,3}){2,}$/.test(c.text) && !parse(c))) return 'code';
    const decimals = values.filter(v => v.frac && v.sign === 'point');
    const moment = MOMENT.exec(heading);
    if (moment && decimals.length && decimals.every(v => v.int < 32 && (moment[1] ? v.frac < 32 : /^[0-5]\d$/.test(v.frac)))) return 'code';
    if (VERSION.test(heading) && decimals.length) return 'version';
    if (!decimals.length || UNIT.test(heading) || values.some(v => v.minus || v.plus || v.int === '0')) return '';
    const shortest = Math.min(...decimals.map(v => v.frac.length));
    return decimals.every(v => v.frac === '0') || decimals.some(v => /0$/.test(v.frac) && v.frac.length > shortest) ? 'version' : '';
  }

  const quote = s => (s ? `"${s}"` : '');
  function format(v) {
    const whole = v.grouped ? '#,##0' : '0';
    const number = whole + (v.frac ? `.${'0'.repeat(v.frac.length)}` : '');
    if (number === '0' && !v.before && !v.after && !v.percent && !v.plus) return v.int.length > 11 ? '0' : '';
    const full = `${quote(v.before)}${number}${v.percent ? v.percent.replace(/^\s/, '" "') : quote(v.after)}`;
    if (v.brackets) return `${full};(${full})`;
    return v.plus ? `+${full};-${full};${full}` : full;
  }
  const number = v => Number(`${v.minus ? '-' : ''}${v.int}.${v.frac || 0}${v.percent ? 'e-2' : ''}`);

  // Reads the values of all tables together, because one text writes its numbers in one way. notation: 'auto', 'point'
  // (1,234.56), 'comma' (1.234,56) or 'text'. Sets value and format on the cells that are numbers. The result says how
  // many there are and which cells stay text although they look like numbers: either (1,234), doubtful (a version such
  // as 8.0, or 600 700 800, which may be a phone number; sure = true makes numbers of them) and unlike (12,5 where a
  // point stands before the decimals).
  function read(tables, notation = 'auto', sure = false) {
    const result = { numbers: 0, either: [], doubtful: [], unlike: [], settled: null };
    const found = [];
    for (const table of tables) {
      const list = [];
      for (const row of table.rows) for (const cell of row) if (cell) { delete cell.value; delete cell.format; }
      if (notation !== 'text') {
        for (let c = 0; c < width(table); c++) {
          const cells = table.rows.map(row => row[c]), kind = columnKind(cells, table.header?.[c]?.text);
          const values = cells.map(cell => cell && parse(cell));
          // 331 900 000 is no phone number next to 83 200 000, and (500) no remark in a column of numbers.
          const amounts = values.some(v => v?.grouped && !v.phone), others = values.filter((v, r) => cells[r]?.text && !v?.brackets);
          const remarks = !others.length || others.includes(null);
          cells.forEach((cell, r) => {
            const value = values[r];
            if (!value || (value.brackets && isBare(value) && !value.frac && remarks) || isRounded(value)) return;
            const doubtful = ((kind === 'version' && isBare(value) && value.sign !== 'comma') || (value.phone && !amounts));
            value.sure = doubtful && sure;
            if (doubtful && !sure && (value.frac || value.phone)) result.doubtful.push(cell.text);
            if ((!doubtful || sure) && !isCode(value) && !(kind === 'code' && isBare(value))) list.push([cell, value, c]);
          });
        }
      }
      found.push(list);
    }
    // What stands before the decimals, as far as these values show it. An amount such as 1.299,00 or 12,50 € shows it
    // better than a bare 14.30, which may be a time or a day.
    const signs = values => new Set(values.map(v => v.sign).filter(s => s && s !== 'either'));
    const only = set => (set.size === 1 ? [...set][0] : '');
    const amount = v => v.grouped || isMarked(v);
    const all = found.flat().map(([, v]) => v);
    for (const list of found) {
      const own = list.map(([, v]) => v), values = signs(own).size ? own : all;
      const strong = only(signs(values.filter(amount))), sign = notation === 'auto' ? strong || only(signs(values)) : notation;
      // 1,234 is read like the other numbers of its column, or else of the table. To be little more than one it needs a
      // neighbour with three decimals: beside a careless 3.5% in a German text, 1.200 € are still 1200.
      const near = {};
      for (const [, v, c] of list) if (v.sign && v.sign !== 'either') { near[c] ||= { signs: new Set(), fine: false }; near[c].signs.add(v.sign); near[c].fine ||= v.frac.length > 2; }
      for (const [cell, given, c] of list) {
        if (given.sign && given.sign !== 'either' && given.sign !== sign && (notation !== 'auto' || (strong && !amount(given) && !given.sure))) { result.unlike.push(cell.text); continue; }
        const way = notation === 'auto' && near[c] ? only(near[c].signs) : sign, small = (given.group === ',') !== (way === 'point');
        if (given.sign === 'either' && (!way || (small && notation === 'auto' && !near[c]?.fine))) { result.either.push(cell.text); continue; }
        const v = settle(given, way);
        if (isCode(v)) continue;
        if (given.sign === 'either' && notation === 'auto') result.settled ||= { text: cell.text, sign: way };
        cell.value = number(v);
        cell.format = format(v);
        result.numbers++;
      }
    }
    return result;
  }

  // ---- tables in HTML ------------------------------------------------------------------------------------------------------
  const RAISED = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '−': '⁻', '(': '⁽', ')': '⁾', n: 'ⁿ' };
  const LOWERED = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '(': '₍', ')': '₎' };
  // 10<sup>6</sup> is not 106.
  const moved = (text, map, sign) => ([...text].every(c => map[c]) ? [...text].map(c => map[c]).join('') : text && sign + text);
  // The [2] behind a value that leads to a note below the table would make 13,515,271 another number.
  const dropNotes = root => root.querySelectorAll('sup').forEach(n => { if (n.querySelector('a[href*="#"]') && /^\s*(?:\[[^\]]*\]\s*)+$|^\s*\d{1,3}\s*$/.test(n.textContent)) n.remove(); });
  // A cell from its HTML. Links that make up the whole cell can be clicked in Excel; of several, each address is written
  // behind its text, because Excel has room for one link in a cell.
  function cellOf(root, collapse) {
    const links = new Set();
    let mixed = false; // more than one value: 249 struck out before 199, or digits of two elements side by side
    const text = node => {
      if (node.nodeType === 3) return collapse ? node.data.replace(/[ \t\r\n]+/g, ' ') : node.data;
      if (node.nodeType !== 1 && node.nodeType !== 11) return '';
      if (node.localName === 'br') return '\n';
      if (node.localName === 'img') return node.getAttribute('alt') || (node.getAttribute('src') || '').split(/[?#]/)[0].split('/').pop();
      if (node.localName === 'input') return node.type === 'checkbox' ? (node.hasAttribute('checked') ? '☑' : '☐') : '';
      if (node.dataset?.latex) return node.dataset.latex;
      const inner = [...node.childNodes].map(text).reduce((before, part) => { mixed ||= /\d$/.test(before) && /^\d/.test(part); return before + part; }, '');
      if (/^(?:del|s|strike)$/.test(node.localName)) mixed = true;
      if (node.localName === 'sup') return moved(inner, RAISED, '^');
      if (node.localName === 'sub') return moved(inner, LOWERED, '_');
      if (node.localName === 'li') return `\n• ${inner.trim()}\n`;
      if (/^(?:p|div|ul|ol|pre|h[1-6]|details|summary)$/.test(node.localName)) return `\n${inner}\n`;
      if (node.localName === 'a' && /^(?:https?:|mailto:)/i.test(node.getAttribute('href') || '') && inner.trim()) links.add(node);
      return inner;
    };
    let result = text(root);
    if (links.size > 1) {
      for (const a of links) if (!a.textContent.includes(a.getAttribute('href').replace(/^mailto:/, ''))) a.append(` (${a.getAttribute('href')})`);
      result = text(root);
    }
    result = result.replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n{2,}/g, '\n').replace(/^[\s\u00a0]+|[\s\u00a0]+$/g, '').replace(/[\u200b\u2060\ufeff]/g, '');
    const covers = selector => { const whole = [...root.querySelectorAll(selector)].map(n => n.textContent).join('').trim(); return !!whole && whole === root.textContent.trim(); };
    return { text: result, link: links.size === 1 ? [...links][0].getAttribute('href') : '', bold: covers('b, strong'), code: covers('code'), mixed };
  }

  const plain = text => ({ text: text.trim(), link: '', bold: false, code: false });
  const isEmpty = cell => !cell || !cell.text;
  // The first row of a table without a marked heading is one unless it holds values. 2024 may well be a heading.
  const looksLikeData = row => row.some((cell, i) => (i || row.length === 1) && /^[+−-]?[^\p{L}\d]?\d[\d.,\s]*%?$/u.test(cell.text) && !/^(?:19|20)\d\d$/.test(cell.text)) || row.every(isEmpty);
  function table(title, header, rows, align = []) {
    let columns = Math.max(header?.length || 0, ...rows.map(row => row.length));
    // A last column without a single value comes from a mark too many at the end of the lines.
    while (columns > 1 && [header || [], ...rows].every(row => isEmpty(row[columns - 1]))) columns--;
    const expected = Math.min(columns, header?.length ?? columns);
    const fit = row => Array.from({ length: columns }, (_, i) => row[i] || plain(''));
    const uneven = rows.filter(row => row.length < expected || row.slice(expected).some(cell => !isEmpty(cell))).length;
    // | | | above the line of dashes is how a table without headings is written.
    return { title, header: header && !header.every(isEmpty) ? fit(header) : null, rows: rows.map(fit), align, uneven };
  }
  const guessed = (title, rows) => (looksLikeData(rows[0]) ? table(title, null, rows) : table(title, rows[0], rows.slice(1)));

  // A table element, with merged cells at their first place.
  function fromElement(element, title) {
    const rows = [], taken = [];
    let header = null;
    const all = [...element.rows].filter(row => row.cells.length);
    all.forEach((row, r) => {
      const cells = [];
      let c = 0;
      for (const td of row.cells) {
        while (taken[c] > r) c++;
        while (cells.length < c) cells.push(plain(''));
        const cell = cellOf(td, true);
        if (td.localName === 'th') cell.bold = false;
        cells.push(cell);
        const down = Math.min(td.rowSpan || 1, 1000);
        for (let k = 0; k < Math.min(td.colSpan || 1, 1000); k++, c++) taken[c] = r + (td.rowSpan === 0 ? all.length : down);
      }
      if (!r && (row.parentElement.localName === 'thead' || [...row.cells].every(td => td.localName === 'th'))) header = cells; else rows.push(cells);
    });
    const name = element.caption?.textContent.replace(/\s+/g, ' ').trim() || title;
    const side = td => /^(?:center|right)$/.exec(td?.style.textAlign || td?.getAttribute('align') || '')?.[0] || '';
    const align = Array.from(all[0].cells, (td, i) => side(all[1]?.cells[i]) || side(td));
    if ([header || [], ...rows].flat().every(isEmpty)) return null; // a table that only places pictures
    return header ? table(name, header, rows, all.some(row => [...row.cells].some(td => td.colSpan > 1)) ? [] : align) : guessed(name, rows);
  }

  // ---- tables in a chat ------------------------------------------------------------------------------------------------------
  const HEADINGS = 'h1, h2, h3, h4, h5, h6';
  // A source mark such as [2] leads to the page an answer cites. It would turn 4.2 into text, and the list it counts in
  // is not in the workbook, so the mark goes and the cell itself becomes the link to its (first) source. In a column of
  // nothing but marks they stay.
  function linkSources(td) {
    const marks = [...td.querySelectorAll('a[href]')].filter(a => /^\[\d{1,3}\]$/.test(a.textContent.trim()));
    if (!marks.length || marks.reduce((left, a) => left.replace(a.textContent, ''), td.textContent).trim() === '') return;
    const address = marks[0].getAttribute('href');
    marks.forEach(a => a.remove());
    if (td.querySelector('a[href]')) return;
    const link = document.createElement('a');
    link.setAttribute('href', address);
    link.append(...td.childNodes);
    td.append(link);
  }

  // The tables of messages in the clean form of normalize.js, in reading order. A table is named after the line in bold
  // right above it, or else the last heading of its message.
  function fromMessages(htmls) {
    const tables = [];
    for (const html of htmls) {
      const t = document.createElement('template');
      t.innerHTML = html;
      let heading = '', above = '';
      for (const n of t.content.querySelectorAll(`${HEADINGS}, p, li, pre, table`)) {
        if (n.parentElement?.closest('table') && n.localName !== 'table') continue;
        const name = () => { const cell = cellOf(n, true); return { ...cell, text: cell.text.replace(/\s+/g, ' ').replace(/[:：]$/, '') }; };
        if (n.localName === 'table') {
          if (n.querySelector('table')) continue;
          n.querySelectorAll('td, th').forEach(linkSources);
          const table = n.rows.length ? fromElement(n, above || heading) : null;
          if (table) tables.push(table);
          above = '';
        } else if (n.matches(HEADINGS)) { heading = name().text; above = ''; } else if (n.localName === 'p') { const line = name(); above = line.bold ? line.text : ''; } else above = '';
      }
    }
    return tables;
  }

  // ---- shared by all outputs --------------------------------------------------------------------------------------------
  const width = table => Math.max(table.header?.length || 0, ...table.rows.map(row => row.length));
  const allRows = table => (table.header ? [table.header, ...table.rows] : table.rows);
  // Text a spreadsheet would run as a formula; a lone "-" is none. Japanese Excel takes the wide signs too.
  const RUNS = /^\s*[=+\-@＝＋－＠][-+=@\s]*[^-+=@\s]/;
  const isNumber = cell => cell.value !== undefined;
  const escape = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // Sheet names as Excel allows them: up to 31 characters, none of [ ] : * ? / \, no apostrophe at either end, not
  // "History", and each only once whatever its capitals.
  function sheetNames(tables, fallback = n => `Table ${n}`) {
    const used = new Set();
    const cut = (s, n) => s.slice(0, n).replace(/[\ud800-\udbff]$/, '').trim();
    return tables.map((table, i) => {
      const clean = (table.title || '').replace(/[[\]:*?/\\\u0000-\u001f\u007f\ufffe\uffff]/g, ' ').replace(/\s+/g, ' ').replace(/^['\s]+|['\s]+$/g, '');
      const base = cut(clean, 31).replace(/'+$/, '') || fallback(i + 1);
      let name = base;
      for (let n = 2; used.has(name.toLowerCase()) || name.toLowerCase() === 'history'; n++) name = `${cut(base, 30 - String(n).length)} ${n}`;
      used.add(name.toLowerCase());
      return name;
    });
  }

  // ---- .xlsx -------------------------------------------------------------------------------------------------------------
  // Characters XML cannot hold go; _x0041_ would be read as the letter it stands for.
  const xml = s => escape(s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').replace(/\r\n?/g, '\n')
    .replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_'));
  const LONGEST = 32767; // characters in one cell
  const WIDEST = 60;
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', RELATIONS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
  const TEXT = '@'; // Excel's format "Text": a cell keeps what it holds, even after somebody has edited it

  function columnName(i) {
    let s = '';
    for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s;
  }

  // Chinese, Japanese and Korean characters and emoji take the room of two letters.
  const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Emoji_Presentation}/gu;
  const room = text => Math.max(...text.split('\n').map(line => line.length + (line.match(WIDE) || []).length));

  // The looks of cells, each kept once.
  function makeStyles() {
    const formats = [], looks = ['0|0|0|'];
    const style = (code, { bold = false, link = false, head = false, align = '', wrap = false } = {}) => {
      let id = { '': 0, [TEXT]: 49 }[code];
      if (id === undefined) id = 164 + (formats.includes(code) ? formats.indexOf(code) : formats.push(code) - 1);
      const alignment = (align ? ` horizontal="${align}"` : '') + (wrap ? ' wrapText="1"' : '');
      const look = `${id}|${(bold ? 1 : 0) + (link ? 2 : 0)}|${head ? 2 : 0}|${alignment}`;
      if (!looks.includes(look)) looks.push(look);
      return looks.indexOf(look);
    };
    const font = inner => `<font>${inner}<name val="Calibri"/><family val="2"/></font>`, blue = '<color rgb="FF0563C1"/>';
    const file = () => `${HEAD}<styleSheet xmlns="${MAIN}">`
      + (formats.length ? `<numFmts count="${formats.length}">${formats.map((code, i) => `<numFmt numFmtId="${164 + i}" formatCode="${escape(code)}"/>`).join('')}</numFmts>` : '')
      + `<fonts count="4">${font('<sz val="11"/>')}${font('<b/><sz val="11"/>')}${font(`<u/><sz val="11"/>${blue}`)}${font(`<b/><u/><sz val="11"/>${blue}`)}</fonts>`
      + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEDEDED"/><bgColor indexed="64"/></patternFill></fill></fills>'
      + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + `<cellXfs count="${looks.length}">${looks.map(look => {
        const [id, fontId, fillId, alignment] = look.split('|');
        return `<xf numFmtId="${id}" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top"${alignment}/></xf>`;
      }).join('')}</cellXfs>`
      + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    return { style, file };
  }

  // Arabic and Hebrew tables start on the right.
  function isRightToLeft(table) {
    const text = allRows(table).flat().map(cell => cell?.text || '').join('');
    const theirs = (text.match(/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/g) || []).length;
    return theirs > (text.match(/\p{L}/gu) || []).length / 2;
  }

  // Only addresses that lead somewhere from a workbook, in the form Excel takes. One server name with a sign such as " or
  // * in it (https://*.example.com, or what follows an address in JSON) and Excel refuses to open the whole workbook.
  function address(link) {
    if (!/^(?:https?:\/\/|mailto:)/i.test(link || '')) return '';
    try { const { href, host } = new URL(link); return href.length < 2000 && /^[\w.:[\]-]*$/.test(host) ? href : ''; } catch { return ''; }
  }

  function sheet(table, { style }, first) {
    const columns = Math.max(1, width(table)), widths = Array(columns).fill(8), links = [];
    const rows = allRows(table).map((row, r) => {
      const head = r === 0 && !!table.header;
      const cells = Array.from({ length: head ? columns : row.length }, (_, c) => {
        const cell = row[c] || { text: '' }, ref = columnName(c) + (r + 1), text = cell.text.slice(0, LONGEST);
        if (!text && !head) return '';
        const link = address(cell.link), size = room(text) + 2;
        widths[c] = Math.min(WIDEST, Math.max(widths[c], size));
        if (link) links.push([ref, link]);
        const look = { head, bold: head || cell.bold, link: !!link, align: table.align?.[c], wrap: text.includes('\n') || size > WIDEST };
        if (!head && isNumber(cell)) return `<c r="${ref}" s="${style(cell.format, look)}"><v>${cell.value}</v></c>`;
        return `<c r="${ref}" s="${style(text.length > 255 ? '' : TEXT, look)}" t="inlineStr"><is><t xml:space="preserve">${xml(text)}</t></is></c>`;
      }).join('');
      return `<row r="${r + 1}">${cells}</row>`;
    });
    const area = `A1:${columnName(columns - 1)}${Math.max(1, rows.length)}`;
    const view = `<sheetView${isRightToLeft(table) ? ' rightToLeft="1"' : ''}${first ? ' tabSelected="1"' : ''} workbookViewId="0">`
      + `${table.header && table.rows.length ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/>' : ''}</sheetView>`;
    return {
      sheet: `${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${RELATIONS}"><dimension ref="${area}"/><sheetViews>${view}</sheetViews><sheetFormatPr defaultRowHeight="15"/>`
        + `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
        + `<sheetData>${rows.join('')}</sheetData>`
        + (links.length ? `<hyperlinks>${links.map(([ref], i) => `<hyperlink ref="${ref}" r:id="rId${i + 1}"/>`).join('')}</hyperlinks>` : '')
        // Without this, Excel puts a green corner on every code that looks like a number.
        + `<ignoredErrors><ignoredError sqref="${area}" numberStoredAsText="1"/></ignoredErrors></worksheet>`,
      links: links.length ? `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${links.map(([, link], i) => `<Relationship Id="rId${i + 1}" Type="${RELATIONS}/hyperlink" Target="${xml(link)}" TargetMode="External"/>`).join('')}</Relationships>` : '',
    };
  }

  // One workbook with a sheet per table, as a Blob. The tables must have gone through read().
  async function toXlsx(tables, { fallback } = {}) {
    const names = sheetNames(tables, fallback), styles = makeStyles();
    const type = kind => `application/vnd.openxmlformats-officedocument.spreadsheetml.${kind}+xml`;
    const sheets = tables.map((table, i) => sheet(table, styles, i === 0));
    const files = [
      ['[Content_Types].xml', `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
        + `<Override PartName="/xl/workbook.xml" ContentType="${type('sheet.main')}"/><Override PartName="/xl/styles.xml" ContentType="${type('styles')}"/>`
        + `${tables.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type('worksheet')}"/>`).join('')}</Types>`],
      ['_rels/.rels', `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELATIONS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${RELATIONS}"><bookViews><workbookView/></bookViews>`
        + `<sheets>${names.map((name, i) => `<sheet name="${xml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${tables.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${RELATIONS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}`
        + `<Relationship Id="rId${tables.length + 1}" Type="${RELATIONS}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', styles.file()],
      ...sheets.flatMap((s, i) => [[`xl/worksheets/sheet${i + 1}.xml`, s.sheet], ...(s.links ? [[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, s.links]] : [])]),
    ];
    return new Blob(await zip(files), { type: type('sheet').replace(/\+xml$/, '') });
  }

  // ---- ZIP: a workbook is a ZIP of XML files -------------------------------------------------------------------------------
  const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  const crc32 = bytes => { let c = -1; for (const byte of bytes) c = CRC[(c ^ byte) & 255] ^ (c >>> 8); return ~c >>> 0; };
  async function deflate(bytes) {
    try { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); } catch { return null; }
  }
  async function zip(files) {
    const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const day = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const parts = [], list = [];
    let offset = 0;
    // Both kinds of ZIP header, their fields of 2 and 4 bytes given as [size, value].
    const fields = (...all) => {
      const bytes = new DataView(new ArrayBuffer(all.reduce((sum, [size]) => sum + size, 0)));
      let at = 0;
      for (const [size, value] of all) { if (size === 2) bytes.setUint16(at, value, true); else bytes.setUint32(at, value, true); at += size; }
      return new Uint8Array(bytes.buffer);
    };
    for (const [path, text] of files) {
      const name = new TextEncoder().encode(path), bytes = new TextEncoder().encode(text);
      const packed = await deflate(bytes), data = packed || bytes; // an older browser stores the file as it is
      const common = [[2, 20], [2, 0x800], [2, packed ? 8 : 0], [2, time], [2, day], [4, crc32(bytes)], [4, data.length], [4, bytes.length], [2, name.length], [2, 0]];
      const local = fields([4, 0x04034b50], ...common);
      parts.push(local, name, data);
      list.push(fields([4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]), name);
      offset += local.length + name.length + data.length;
    }
    const size = list.reduce((sum, part) => sum + part.length, 0);
    return [...parts, ...list, fields([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0])];
  }

  // ---- CSV and the clipboard ------------------------------------------------------------------------------------------------
  // An apostrophe in front keeps a spreadsheet from running the text as a formula. Excel takes -12 °C and -5 to 10 for
  // text by itself.
  const AMOUNT = /^[+-]\p{Sc}?\d[\d.,]*(?:\s?[\p{L}°%][\p{L}\d°%.\s]*)?$/u;
  const harmless = cell => (cell && !isNumber(cell) && RUNS.test(cell.text) && !NUMBER.test(cell.text) && !AMOUNT.test(cell.text) ? `'${cell.text}` : cell?.text || '');
  const lines = (table, separator, quoted) => allRows(table).map(row => Array.from({ length: width(table) }, (_, c) => {
    const text = harmless(row[c]).replace(/\r\n?/g, '\n');
    return quoted(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }).join(separator)).join('\r\n') + '\r\n';
  // Every value as it was written. The mark at the start tells Excel that the file is UTF-8.
  const toCsv = (table, separator = ',') => '\ufeff' + lines(table, separator, text => text.includes(separator) || /["\n]|^\s|\s$/.test(text));
  const toTsv = table => lines(table, '\t', text => /["\n\t]/.test(text));

  // The same cells in the HTML Excel itself puts on the clipboard: it carries the value and the format of each cell.
  function toHtml(table) {
    const code = format => (format === '' ? 'General' : `'${format.replace(/[^\w"]/g, '\\$&').replace(/"/g, '\\0022')}'`);
    const rows = allRows(table).map((row, r) => `<tr>${Array.from({ length: width(table) }, (_, c) => {
      const cell = row[c] || { text: '' }, head = r === 0 && !!table.header, link = address(cell.link);
      const text = escape(cell.text).replace(/\n/g, '<br style="mso-data-placement:same-cell">').replace(/ {2}/g, ' \u00a0');
      const look = `mso-number-format:${code(!head && isNumber(cell) ? cell.format : TEXT)}${head || cell.bold ? ';font-weight:bold' : ''}${table.align?.[c] ? `;text-align:${table.align[c]}` : ''}`;
      return `<td${!head && isNumber(cell) ? ` x:num="${cell.value}"` : ''} style="${look}">${link ? `<a href="${escape(link)}">${text}</a>` : text}</td>`;
    }).join('')}</tr>`).join('');
    return `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8"></head><body><table>${rows}</table></body></html>`;
  }

  DS.xlsx = { read, toXlsx, toCsv, toTsv, toHtml, sheetNames, width, fromMessages, cellOf, dropNotes, fromElement, guessed, isEmpty, plain, table };
})();
