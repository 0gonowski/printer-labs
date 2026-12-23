/*
 * Finds the tables in what people paste into the Markdown table to Excel converter (markdown-table-to-excel-converter.html
 * and its versions in other languages) and gives them to xlsx-out.js as { title, header, rows, align, uneven }.
 *
 *  - read: Markdown tables, also in a block of code, a list or a quote; HTML tables; lines with tabs between the values,
 *    as from ChatGPT's "Copy table" or a spreadsheet; blocks of CSV; the tables that psql, MySQL or Claude Code draw with
 *    lines of dashes. The title is the heading above the table.
 *  - fromClipboard: a table copied from a web page or a chat arrives as HTML. It is written as Markdown, which the person
 *    can look through and change before it is converted.
 */
window.ReadTables = (() => {
  'use strict';

  // ---- the text of one cell --------------------------------------------------------------------------------------------
  // marked.js reads the Markdown inside a cell. Three rules keep a value whole: 5*3*2 has no italics, ~45%–~50% is not
  // struck out, and List<Item> has no HTML tag in it.
  const TAGS = /^<\/?(?:a|abbr|b|big|br|center|cite|code|del|details|div|em|font|i|img|ins|kbd|li|mark|ol|p|q|s|samp|small|span|strike|strong|sub|summary|sup|time|tt|u|ul|var|wbr|!--)\b/i;
  const inline = new window.marked.Marked({
    gfm: true,
    tokenizer: {
      emStrong: (src, masked, before) => (/\d/.test(before) && /^\*\d/.test(src) ? undefined : false),
      del: src => (src.startsWith('~~') ? false : undefined),
    },
    renderer: { html: ({ text }) => (TAGS.test(text) || text.startsWith('<!--') ? text : text.replace(/</g, '&lt;')) },
  });
  // LaTeX stays as it is; \( would lose its backslash.
  const FORMULA = /\\\((.+?)\\\)|\\\[(.+?)\\\]|\$\$(.+?)\$\$|\$(?=[^\s$])([^$]*?(?:\\[a-zA-Z]|[\^_{])[^$]*?)(?<=\S)\$(?!\d)/g;
  const RAISED = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '−': '⁻', '(': '⁽', ')': '⁾', n: 'ⁿ' };
  const LOWERED = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '(': '₍', ')': '₎' };
  // 10<sup>6</sup> is not 106.
  const moved = (text, map, sign) => ([...text].every(c => map[c]) ? [...text].map(c => map[c]).join('') : text && sign + text);
  const DROPPED = 'style, script, template, button, svg, [data-testid*="citation"], .katex-html, .sr-only';

  // A cell from its HTML. Links that make up the whole cell can be clicked in Excel; of several, each address is written
  // behind its text, because Excel has room for one link in a cell.
  function cellOf(root, collapse) {
    const links = new Set();
    const text = node => {
      if (node.nodeType === 3) return collapse ? node.data.replace(/[ \t\r\n]+/g, ' ') : node.data;
      if (node.nodeType !== 1 && node.nodeType !== 11) return '';
      if (node.localName === 'br') return '\n';
      if (node.localName === 'img') return node.getAttribute('alt') || (node.getAttribute('src') || '').split(/[?#]/)[0].split('/').pop();
      if (node.localName === 'input') return node.type === 'checkbox' ? (node.hasAttribute('checked') ? '☑' : '☐') : '';
      if (node.dataset?.latex) return node.dataset.latex;
      const inner = [...node.childNodes].map(text).join('');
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
    return { text: result, link: links.size === 1 ? [...links][0].getAttribute('href') : '', bold: covers('b, strong'), code: covers('code') };
  }

  const PLAIN = /^[^\\`*_[\]<>&~!$@]*$/;
  // [text][1] and [text] find their addresses in lines such as "[1]: https://…" anywhere in the text.
  let addresses = new Map();
  const REFERENCE = /(!?\[((?:[^[\]\\]|\\.|!?\[[^[\]]*\](?:\[[^[\]]*\]|\([^()]*\))?)+)\])(?:\[([^[\]]*)\]|(?![[(:]))/g;
  const collect = text => { addresses = new Map([...text.matchAll(/^ {0,3}\[([^\]^][^\]]*)\]:[ \t]*<?([^\s>]+)>?/gm)].map(([, name, address]) => [name.toLowerCase(), address])); };
  const resolve = source => (addresses.size && source.includes(']') ? source.replace(REFERENCE, (all, link, words, name) => {
    const address = addresses.get((name || words).toLowerCase());
    return address ? `${link.replace(words, () => resolve(words))}(<${address}>)` : all;
  }) : source);

  function cellFrom(markdown) {
    const source = markdown.trim();
    if (PLAIN.test(source) && !/https?:|www\./i.test(source)) return { text: source, link: '', bold: false, code: false };
    const aside = []; // code and doubled backslashes until the rest is read, formulas until the end
    const html = inline.parseInline(resolve(source.replace(/(`+)[\s\S]*?\1|\\\\(?!\()/g, all => `\ue000${aside.push(all) - 1}\ue001`))
      .replace(FORMULA, (all, a, b, c, d) => `\ue002${aside.push(a ?? b ?? c ?? d) - 1}\ue003`)
      .replace(/\ue000(\d+)\ue001/g, (all, n) => aside[n]));
    const t = document.createElement('template');
    t.innerHTML = html;
    dropNotes(t.content);
    const cell = cellOf(t.content, false);
    cell.text = cell.text.replace(/\ue002(\d+)\ue003/g, (all, n) => aside[n].trim());
    return cell;
  }
  const plain = text => ({ text: text.trim(), link: '', bold: false, code: false });

  // ---- tables ----------------------------------------------------------------------------------------------------------------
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

  // | a | b | cut at its bars. \| belongs to the value, and so does a bar inside `code` when the row has too many cells.
  function cut(line, columns) {
    const split = (text, skipCode) => {
      const cells = [''];
      let code = '';
      for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '\\' && text[i + 1] === '|') { cells[cells.length - 1] += '|'; i++; continue; }
        if (c === '\\' && text[i + 1] === '\\') { cells[cells.length - 1] += '\\\\'; i++; continue; }
        if (c === '`' && skipCode) {
          const ticks = /^`+/.exec(text.slice(i))[0];
          if (!code && text.indexOf(ticks, i + ticks.length) > 0) code = ticks; else if (code === ticks) code = '';
          cells[cells.length - 1] += ticks; i += ticks.length - 1;
          continue;
        }
        if (c === '|' && !code) cells.push(''); else cells[cells.length - 1] += c;
      }
      if (!cells[0].trim()) cells.shift();
      if (cells.length > 1 && !cells[cells.length - 1].trim()) cells.pop();
      return cells;
    };
    const cells = split(line);
    if (cells.length > columns && line.includes('`')) { const whole = split(line, true); if (whole.length === columns) return whole; }
    return cells;
  }

  const INDENT = /^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+(?=\|))?/;
  const DASHES = /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
  const isDashes = line => line.includes('|') && DASHES.test(line);
  const hasBar = line => /(?:^|[^\\])\|/.test(line);
  // Lines drawn around a table by psql, MySQL, pandoc or Claude Code.
  const RULE = /^(?:[+├└┌╞╘╒┼┠┏┗╔╚╠╟|][-+=:─━═┼┴┬┤┐┘╪╧╤╡╛╕╬╩╦╣╝╗┿┷┯┨┓┛╢╫┃│║ ]*[-=─━═][-+=:─━═┼┴┬┤┐┘╪╧╤╡╛╕╬╩╦╣╝╗┿┷┯┨┓┛╢╫┃│║|]*|-{2,}[-+]*\+[-+]*-{2,})$/;
  const drawn = line => (/^[│┃║]/.test(line) ? line.replace(/\|/g, '\\|').replace(/[│┃║]/g, '|') : line);

  // The values of CSV or of lines with tabs. A value in quotes may hold the separator and line breaks; one that has no
  // need of its quotes keeps them.
  function cutLines(text, separator, unquote) {
    const rows = [[]];
    const value = new RegExp(`"((?:[^"]|"")*)"(?=${separator}|\\n|$)|[^${separator}\\n]*`, 'y');
    for (let at = 0; at <= text.length;) {
      value.lastIndex = at;
      const m = value.exec(text), inner = m[1];
      rows[rows.length - 1].push(plain(inner !== undefined && (unquote || /["\n\t]/.test(inner)) ? inner.replace(/""/g, '"') : m[0]));
      at = value.lastIndex;
      if (text[at] === '\n') rows.push([]);
      at++;
    }
    return rows.filter(row => row.length > 1 || row[0]?.text);
  }

  // A text that is CSV from the first line to the last: as many values in every line, a full first line,
  // and neither sentences with commas nor program code.
  function asCsv(text) {
    for (const separator of [';', ',']) {
      const rows = text.includes(separator) ? cutLines(text, separator, true) : [];
      const columns = rows[0]?.length, spaced = text.split(`${separator} `).length - 1;
      if (columns > 1 && rows.length > (columns > 2 ? 1 : 2) && rows.every(row => row.length === columns) && spaced < rows.length
        && rows[0].every(cell => cell.text && !/[(){}=<>;]/.test(cell.text))) return rows;
    }
    return null;
  }

  // The [2] behind a value that leads to a note below the table would make 13,515,271 another number.
  const dropNotes = root => root.querySelectorAll('sup').forEach(n => { if (n.querySelector('a[href*="#"]') && /^\s*(?:\[[^\]]*\]\s*)+$|^\s*\d{1,3}\s*$/.test(n.textContent)) n.remove(); });
  const parsePage = html => { const t = document.createElement('template'); t.innerHTML = html; t.content.querySelectorAll(DROPPED).forEach(n => n.remove()); dropNotes(t.content); return t.content; };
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
  const innermost = root => [...root.querySelectorAll('table')].filter(t => !t.querySelector('table') && t.querySelectorAll('td, th').length > 1);

  const clean = text => text.replace(/^\ufeff/, '').replace(/\r\n?|[\u2028\u2029]/g, '\n');
  const titleFrom = markdown => cellFrom(markdown.replace(/[ \t]+#+[ \t]*$/, '').replace(/[ \t]*\{[#.][^{}]*\}[ \t]*$/, '')).text.replace(/\s+/g, ' ').replace(/[:：]$/, '');

  function read(text, inCode = false) {
    const lines = clean(text).split('\n'), tables = [];
    if (!inCode) collect(text);
    let heading = '', above = ''; // the last heading, and the last line with words
    // A line in bold right above the table names it better than the heading further up.
    const title = () => { const own = /^\*\*(.+?)\*\*:?$|^__(.+?)__:?$/.exec(above); return own ? titleFrom(own[1] || own[2]) : heading; };
    for (let i = 0; i < lines.length; i++) {
      // A comment is not shown anywhere, and neither are the tables in it.
      if (!inCode && /^[ \t]*<!--(?!.*-->)/.test(lines[i])) { while (i < lines.length && !lines[i].includes('-->')) i++; continue; }
      const line = lines[i], bare = drawn(line.replace(INDENT, '')).trimEnd();

      const fence = !inCode && /^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?(`{3,}|~{3,})[ \t]*([\w+-]*)[^`]*$/.exec(line);
      if (fence) {
        const inside = [];
        for (i++; i < lines.length && !new RegExp(`^[ \\t>]*${fence[1][0]}{${fence[1].length},}[ \\t]*$`).test(lines[i]); i++) inside.push(lines[i]);
        const language = fence[2].toLowerCase(), name = title();
        if (/^(?:csv|tsv)$/.test(language)) {
          const separator = language === 'tsv' ? '\t' : [',', ';', '\t'].map(s => [inside[0]?.split(s).length, s]).sort((a, b) => b[0] - a[0])[0][1];
          const rows = cutLines(inside.join('\n').trimEnd(), separator, true);
          if (rows.length && rows[0].length > 1) tables.push(guessed(name, rows));
        } else if (/^(?:md|markdown|text|txt|plaintext|plain|table|html|sql|console|)$/.test(language)) {
          tables.push(...read(inside.join('\n'), true).map(t => ({ ...t, title: t.title || name })));
        }
        above = '';
        continue;
      }

      if (/<table\b/i.test(line)) {
        const part = [];
        let open = 0;
        do {
          part.push(lines[i]);
          open += (lines[i].match(/<table\b/gi) || []).length - (lines[i].match(/<\/table>/gi) || []).length;
        } while (open > 0 && ++i < lines.length);
        for (const element of innermost(parsePage(part.join('\n')))) { const t = fromElement(element, title()); if (t) tables.push(t); }
        above = '';
        continue;
      }

      // | a | b | above |---|---|
      const next = i + 1 < lines.length ? lines[i + 1].replace(INDENT, '').trimEnd() : '';
      if (hasBar(bare) && isDashes(next) && !isDashes(bare)) {
        const marks = cut(next), header = cut(bare, marks.length).map(cellFrom), rows = [];
        const align = marks.map(mark => { const m = mark.trim(); return m.endsWith(':') ? (m.startsWith(':') ? 'center' : 'right') : m.startsWith(':') ? 'left' : ''; });
        for (i += 2; i < lines.length; i++) {
          const row = lines[i].replace(INDENT, '').trimEnd();
          if (!hasBar(row) || /^(?:#{1,6} |`{3}|~{3})/.test(row)) break;
          // | - | - | is a row without values, |---|---| only a line drawn once more.
          if (!/^[|:\s]*-{3}/.test(row) || !isDashes(row)) rows.push(cut(row, header.length).map(cellFrom));
        }
        i--;
        tables.push(table(title(), header, rows, align));
        above = '';
        continue;
      }

      // Bars without that line, or a table drawn with lines of dashes.
      if (/^\|.*\|$/.test(bare) || RULE.test(bare) || (hasBar(bare) && RULE.test(next) && next.includes('+'))) {
        const groups = [[]];
        let rules = 0, end = i;
        for (; end < lines.length; end++) {
          const row = drawn(lines[end].replace(INDENT, '')).trim();
          if (RULE.test(row)) { rules++; if (groups[groups.length - 1].length) groups.push([]); continue; }
          if (!hasBar(row)) break;
          groups[groups.length - 1].push(cut(row).map(cell => cell.trim()));
        }
        const filled = groups.filter(group => group.length), read = row => row.map(cellFrom);
        // A line under every row: the lines between two of them are one row, its longer texts broken by hand. In a table
        // with a line only above its total, those lines are rows of their own, with all their values.
        const isBroken = group => group.slice(1).every(row => row.some(cell => !cell)) && !group[0].some((_, c) => group.filter(row => /^[^\p{L}]*\d[^\p{L}]*$/u.test(row[c] || '')).length > 1);
        const framed = filled.length > 2 && filled.slice(1).every(isBroken);
        const all = filled.flat(), rows = (framed ? filled.map(group => group.reduce((sum, row) => sum.map((cell, c) => `${cell} ${row[c] || ''}`.trim()))) : all).map(read);
        // A diagram made of the same signs has rows of different length, or arrows and frames where the values would be.
        if (rows.length > 1 && all[0].length > 1 && all.every(row => row.length === all[0].length && !row.some(cell => /^[-+=<>]{3,}$|\+-{2,}/.test(cell)))) {
          tables.push(rules > 1 || (rules && filled.length > 1) ? table(title(), rows[0], rows.slice(1)) : guessed(title(), rows));
          i = end - 1;
          above = '';
          continue;
        }
      }

      // a, tab, b. An empty first heading leaves a tab at the start of the first line.
      const tabbed = l => /\S[^\n]*\t|^\t+[^\t\n]*\S[^\n]*\t/.test(l || '');
      const isItem = l => /^[ \t]*(?:[-*+•]|\d{1,3}[.)])\t[^\t]*$/.test(l || '');
      if (!inCode && !isItem(line) && (tabbed(line) || (/^\t\S[^\t]*$/.test(line) && /^\S[^\t]*\t[^\t]*$/.test(lines[i + 1] || '')))) {
        let end = i + 1;
        const quotes = l => ((l.match(/(?:^|\t)"/g) || []).length > (l.match(/"(?=\t|$)/g) || []).length);
        let open = quotes(line);
        for (; end < lines.length && (open || lines[end].includes('\t')); end++) if (/"/.test(lines[end])) open = open ? !/"(?:\t|$)/.test(lines[end]) : quotes(lines[end]);
        const rows = cutLines(lines.slice(i, end).join('\n'), '\t', false);
        // A total set apart by an empty line belongs to the table; two lines or more are the next table.
        const tabs = l => (l || '').split('\t').length;
        if (rows.length > 1 && !lines[end]?.trim() && tabs(lines[end + 1]) === rows[0].length && !tabbed(lines[end + 2])) {
          rows.push(...cutLines(lines[end + 1], '\t', false));
          end += 2;
        }
        if (rows.length > 1 || lines.filter(l => l.trim()).length === 1) {
          tables.push(guessed(title(), rows));
          i = end - 1;
          above = '';
          continue;
        }
      }

      const mark = /^ {0,3}#{1,6}[ \t]+(\S.*)$/.exec(line.replace(/^[ \t>]*(?=#)/, '')) || /<h[1-6][^>]*>(.*?)<\/h[1-6]>/i.exec(line) || /^<!-- file: (.*) -->$/.exec(line);
      if (mark) { heading = titleFrom(mark[1]); above = ''; } else if (line.trim()) {
        if (/^(?:={2,}|-{2,})[ \t]*$/.test(next) && !hasBar(bare)) { heading = titleFrom(bare); above = ''; i++; } else above = bare.trim();
      }
    }
    if (!tables.length) { const rows = asCsv(clean(text).trim()); if (rows) tables.push(guessed('', rows)); }
    return tables;
  }

  // ---- the clipboard -----------------------------------------------------------------------------------------------------------
  // The formulas of a copied chat that come without their LaTeX.
  const MATH = '[data-math], math';
  const latexOf = n => n.getAttribute('data-math') || n.querySelector('annotation[encoding="application/x-tex"]')?.textContent || n.getAttribute('alttext') || '';
  const hasTable = html => /<table\b/i.test(html || '');
  // True when a formula has only its MathML, which read-answer.js can turn into LaTeX.
  const needsMath = html => hasTable(html) && [...parsePage(html).querySelectorAll('table math')].some(n => !latexOf(n) && !n.closest('[data-math]'));

  // A value in Markdown that reads back as exactly this text; marks are escaped only where they would count.
  function toMarkdown({ text, link, bold }, whole) {
    const same = s => { const back = cellFrom(s); return back.text === text && !back.link && !back.bold && !back.code; };
    let s = text.replace(/\|/g, '\\|').replace(/\n/g, '<br>');
    if (text && !same(s)) s = text.replace(/[\\`*_[\]<>&~$!]/g, '\\$&').replace(/\|/g, '\\|').replace(/\n/g, '<br>');
    if (link && whole) s = `[${s}](<${link.replace(/[<>\n]/g, encodeURIComponent)}>)`;
    return bold && text ? `**${s}**` : s;
  }

  // Markdown for a copied table, or null when the plain text serves as well: it is Markdown already, or there is no table.
  function fromClipboard(html, text) {
    if (!hasTable(html)) return null;
    const root = parsePage(clean(html).replace(/<!--(?:Start|End)Fragment-->/gi, ''));
    root.querySelectorAll(MATH).forEach(n => {
      if (n.parentElement?.closest(MATH)) return;
      const span = document.createElement('span');
      span.dataset.latex = latexOf(n) || window.ReadAnswer?.mathmlToLatex(n).trim() || n.textContent;
      n.replaceWith(span);
    });
    const elements = innermost(root);
    if (!elements.length || /^[ \t>]*\|?[ \t]*:?-{2,}:?[ \t]*\|/m.test(text || '')) return null;
    const out = [];
    for (const n of root.querySelectorAll('h1, h2, h3, h4, h5, h6, table')) {
      if (n.localName !== 'table') { if (!n.closest('table') && n.textContent.trim()) out.push(`## ${n.textContent.replace(/\s+/g, ' ').trim()}`); continue; }
      const t = elements.includes(n) && fromElement(n, '');
      if (!t) continue;
      const columns = Math.max(t.header?.length || 0, ...t.rows.map(row => row.length));
      const row = cells => `| ${cells.map(cell => toMarkdown(cell, true)).join(' | ')} |`;
      if (n.caption?.textContent.trim()) out.push(`**${n.caption.textContent.replace(/\s+/g, ' ').trim()}**`);
      const marks = Array.from({ length: columns }, (_, c) => ({ center: ':-:', right: '--:' })[t.align[c]] || '---');
      out.push([row(t.header || Array(columns).fill(plain(''))), `| ${marks.join(' | ')} |`, ...t.rows.map(row)].join('\n'));
    }
    return `${out.join('\n\n')}\n`;
  }

  return { read, fromClipboard, needsMath };
})();
