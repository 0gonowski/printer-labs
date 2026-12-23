/*
 * The page of the Markdown table to Excel converter (markdown-table-to-excel-converter.html and its versions in other
 * languages). read-tables.js finds the tables in the box, xlsx-out.js decides which values are numbers and writes the
 * files; this script shows the result and hands it over. Everything happens in the page: it sends nothing and stores
 * nothing. The words shown are in the page itself, in #conv-words, so the pages in other languages share this script.
 */
(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const X = window.DocShift.xlsx, { read, fromClipboard, needsMath } = window.ReadTables;
  const WORDS = JSON.parse($('conv-words').textContent);
  const box = $('answer'), preview = $('preview'), status = $('conv-status'), notes = $('conv-notes'), save = $('save'), done = $('conv-done');
  const clear = $('clear'), numbers = $('numbers'), separator = $('separator'), input = $('file'), drop = $('drop'), said = $('files-said');
  const hint = preview.firstElementChild, CLEAR = clear.textContent;
  const SITE = document.currentScript.src.replace(/[^/]*\/[^/]*$/, ''), VERSION = new URL(document.currentScript.src).search;
  // The preview draws the start of long tables; the files always get all of it.
  const SHOWN_ROWS = 40, SHOWN_TABLES = 25, LARGEST = 5 * 1024 * 1024;
  const say = (key, values = {}) => {
    const word = typeof WORDS[key] === 'string' ? WORDS[key] : WORDS[key][values.n === 1 ? 'one' : 'other'];
    return word.replace(/\{(\w+)\}/g, (all, name) => values[name]);
  };
  const element = (tag, text, className) => { const e = document.createElement(tag); if (text) e.textContent = text; if (className) e.className = className; return e; };
  const control = (label, act) => { const b = element('button', label, 'mini'); b.type = 'button'; b.addEventListener('click', () => act(b)); return b; };
  const tell = text => { if (status.textContent !== text) status.textContent = text; };

  let tables = [], names = [], found = null;
  let typing = 0;
  let fileName = '';  // of the one opened file, for the name of the workbook
  let before = null;  // what Clear or the example took out of the box, for Undo
  let sure = false;   // the person said that 8.0 is a number here and no version

  // ---- reading the box ----------------------------------------------------------------------------------------------------
  function update() {
    clearTimeout(typing);
    typing = 0;
    done.replaceChildren();
    const text = box.value;
    tables = [];
    try {
      if (text.trim()) tables = read(text);
      names = X.sheetNames(tables, n => say('sheet', { n }));
      count();
    } catch (error) {
      console.error(error);
      tables = [];
      tell(say('waiting'));
      showNotes([[say('failed'), 'bad']]);
      preview.replaceChildren(hint);
    }
  }

  // What the values are, again after another choice of how numbers are written.
  function count() {
    if (!tables.length) {
      preview.replaceChildren(hint);
      tell(say(box.value.trim() ? 'none' : 'waiting'));
      showNotes(box.value.trim() ? [[say('noTable'), 'bad']] : []);
      return;
    }
    found = X.read(tables, numbers.value, sure);
    const rows = tables.reduce((sum, table) => sum + table.rows.length, 0);
    tell([say('tables', { n: tables.length }), say('rows', { n: rows }), say('numbers', { n: found.numbers })].join(' · '));
    const list = [], cells = tables.flatMap(table => table.rows.flat());
    const choose = value => control(numbers.querySelector(`[value="${value}"]`).dataset.short, () => { numbers.value = value; numbers.dispatchEvent(new Event('change')); numbers.focus({ preventScroll: true }); });
    if (found.either.length) list.push([say('either', { n: found.either.length, value: found.either[0] }), 'asks', choose('point'), choose('comma')]);
    if (found.doubtful.length) list.push([say('doubtful', { n: found.doubtful.length, value: found.doubtful[0] }), '', control(say('sure', { n: found.doubtful.length }), () => { sure = true; count(); numbers.focus({ preventScroll: true }); })]);
    if (found.unlike.length) list.push([say('unlike', { n: found.unlike.length, value: found.unlike[0] })]);
    if (found.settled) {
      const { text, sign } = found.settled, plain = text.replace(/[^\d.,]/g, '');
      const value = Number(sign === 'point' ? plain.replace(/,/g, '') : plain.replace(/\./g, '').replace(',', '.'));
      list.push([say(sign === 'point' ? 'settledPoint' : 'settledComma', { text, value: new Intl.NumberFormat(document.documentElement.lang, { useGrouping: false, maximumFractionDigits: 15 }).format(value) })]);
    }
    const formulas = cells.filter(cell => /^=./.test(cell.text));
    if (formulas.length) list.push([say('formula', { n: formulas.length, value: formulas[0].text.slice(0, 60) })]);
    const uneven = tables.reduce((sum, table) => sum + table.uneven, 0);
    if (uneven) list.push([say('uneven', { n: uneven })]);
    if (cells.some(cell => cell.text.length > 32767)) list.push([say('long'), 'bad']);
    showNotes(list);
    draw();
  }

  // Each note is [text, kind, buttons…]; what stands between backticks is code.
  function showNotes(list) {
    if (!list.length) { notes.replaceChildren(); return; }
    const ul = element('ul');
    for (const [text, kind, ...buttons] of list) {
      const li = element('li', '', kind), p = element('p');
      text.split('`').forEach((part, i) => p.append(i % 2 ? element('code', part) : part));
      li.append(p);
      if (buttons.length) { const row = element('div', '', 'conv-choices'); row.append(...buttons); li.append(row); }
      ul.append(li);
    }
    if (notes.firstElementChild?.outerHTML !== ul.outerHTML) notes.replaceChildren(ul);
  }

  // ---- the preview -----------------------------------------------------------------------------------------------------------
  function drawTable(table) {
    const grid = element('table'), columns = X.width(table);
    const row = (cells, tag) => {
      const tr = element('tr');
      for (let c = 0; c < columns; c++) {
        const cell = cells[c], td = element(tag, cell.text, cell.value !== undefined && tag === 'td' ? 'num' : '');
        if (tag === 'th') td.scope = 'col';
        if (cell.bold) td.classList.add('strong');
        if (table.align[c]) td.style.textAlign = table.align[c];
        td.dir = 'auto';
        tr.append(td);
      }
      return tr;
    };
    if (table.header) grid.createTHead().append(row(table.header, 'th'));
    const body = grid.createTBody();
    for (const cells of table.rows.slice(0, SHOWN_ROWS)) body.append(row(cells, 'td'));
    return grid;
  }

  function draw() {
    const shown = tables.slice(0, SHOWN_TABLES).map((table, i) => {
      const part = element('section', '', 'conv-sheet'), bar = element('div', '', 'conv-sheet-bar'), frame = element('div', '', 'conv-table');
      const grid = drawTable(table), title = element('h3', names[i]);
      const copyButton = control(say('copy'), b => copy(table, grid, b)), csvButton = control('CSV', () => saveCsv(i));
      copyButton.setAttribute('aria-label', `${say('copy')}: ${names[i]}`);
      csvButton.setAttribute('aria-label', say('csv', { name: names[i] }));
      bar.append(title, copyButton, csvButton);
      frame.append(grid);
      part.append(bar, frame);
      if (table.rows.length > SHOWN_ROWS) part.append(element('p', say('moreRows', { n: table.rows.length }), 'conv-more'));
      return part;
    });
    if (tables.length > SHOWN_TABLES) shown.push(element('p', say('moreTables', { n: tables.length }), 'conv-more'));
    preview.replaceChildren(...shown);
  }

  // ---- the files --------------------------------------------------------------------------------------------------------------
  function finish(text, link) {
    done.replaceChildren(element('p', text, link ? '' : 'bad'));
    if (link) done.append($('conv-next').content.cloneNode(true));
  }
  const asFileName = text => text.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 80) || say('file');
  function hand(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  async function saveWorkbook() {
    if (save.getAttribute('aria-busy')) return; // pressed twice
    if (typing) update();
    if (!tables.length) { finish(say(box.value.trim() ? 'noTable' : 'nothing').replaceAll('`', '')); box.focus(); return; }
    save.setAttribute('aria-busy', 'true');
    try {
      const name = `${asFileName(fileName || (tables[0].title ? names[0] : say('file')))}.xlsx`;
      hand(await X.toXlsx(tables, { fallback: n => say('sheet', { n }) }), name);
      finish(say('saved', { name }), true);
    } catch (error) {
      console.error(error);
      finish(say('failed'));
    } finally {
      save.removeAttribute('aria-busy');
    }
  }
  function saveCsv(i) {
    const name = `${asFileName(names[i])}.csv`;
    hand(new Blob([X.toCsv(tables[i], separator.value)], { type: 'text/csv;charset=utf-8' }), name);
    finish(say('savedCsv', { name }), true);
  }

  // Excel gets the cells the way it copies its own, with their formats, so that a code stays a code. A program that
  // takes only text gets a tab between the values.
  function copy(table, grid, button) {
    const put = event => {
      event.preventDefault();
      event.clipboardData.setData('text/plain', X.toTsv(table));
      event.clipboardData.setData('text/html', X.toHtml(table));
    };
    const selection = getSelection();
    selection.selectAllChildren(grid); // Safari copies nothing without a selection
    document.addEventListener('copy', put, { once: true });
    let copied = false;
    try { copied = document.execCommand('copy'); } catch { /* the browser forbids it */ }
    document.removeEventListener('copy', put);
    selection.removeAllRanges();
    const label = say('copy');
    button.textContent = say(copied ? 'copied' : 'notCopied');
    setTimeout(() => { button.textContent = label; }, 2500);
  }

  // ---- the controls --------------------------------------------------------------------------------------------------------------
  // On a phone the result starts below the box, so its first line and the button come into view.
  function showResult() {
    if (matchMedia('(max-width: 860px)').matches) document.querySelector('.conv-out .conv-bar').scrollIntoView({ block: 'nearest' });
  }
  function offerUndo(state) {
    before = state?.text.trim() ? state : null;
    clear.textContent = before ? say('undo') : CLEAR;
  }
  // Another text may write its numbers in another way, so an answer given for the last one ends with it.
  function forget() { numbers.value = 'auto'; sure = false; }
  function show(text, name, undo) {
    forget();
    box.value = text;
    box.scrollTop = 0;
    fileName = name;
    offerUndo(undo);
    update();
  }
  const taken = () => ({ text: box.value, name: fileName });

  // The browser's own command keeps Ctrl+Z working, but takes seconds for a text of a thousand lines.
  function insert(text) {
    box.focus();
    if (text.split('\n').length > 300 || !document.execCommand('insertText', false, text)) {
      box.setRangeText(text, box.selectionStart, box.selectionEnd, 'end');
      box.dispatchEvent(new Event('input'));
    }
  }
  // A formula copied with the mouse has only its MathML. The LaTeX to Word converter's scripts turn it into LaTeX.
  const MATH = ['temml.js', 'mhchem.js', 'math.js', 'normalize.js', 'formats.js', 'read-latex.js', 'read-answer.js'];
  async function loadMath() {
    if (window.ReadAnswer) return;
    for (const name of MATH) {
      await new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = `${SITE}latex-to-word-equation-converter/${name}${VERSION}`;
        s.onload = resolve;
        s.onerror = reject;
        document.head.append(s);
      });
    }
  }
  box.addEventListener('paste', event => {
    const html = event.clipboardData.getData('text/html'), text = event.clipboardData.getData('text/plain');
    setTimeout(showResult, 50);
    if (box.value.trim() && !box.value.slice(0, box.selectionStart).trim() && !box.value.slice(box.selectionEnd).trim()) forget();
    // A table pasted below another text starts a paragraph of its own.
    const above = box.value.slice(0, box.selectionStart), gap = above.trim() && box.selectionEnd === box.value.length && !/\n\n$/.test(above) ? (above.endsWith('\n') ? '\n' : '\n\n') : '';
    if (needsMath(html)) { event.preventDefault(); loadMath().catch(error => console.error(error)).then(() => insert(gap + (fromClipboard(html, text) ?? text))); return; }
    const markdown = fromClipboard(html, text);
    if (markdown === null && !gap) return;
    event.preventDefault();
    insert(gap + (markdown ?? text));
  });
  box.addEventListener('input', event => {
    clearTimeout(typing);
    offerUndo(null);
    if (!box.value.trim()) { fileName = ''; forget(); }
    typing = setTimeout(update, event.inputType === 'insertFromPaste' || !event.inputType ? 0 : 250);
  });
  $('example').addEventListener('click', () => {
    const example = $('conv-example').textContent.trim();
    if (box.value !== example) show(example, '', taken());
    showResult();
  });
  clear.addEventListener('click', () => {
    if (before) show(before.text, before.name, null); else show('', '', taken());
    box.focus({ preventScroll: true });
  });
  numbers.addEventListener('change', () => { done.replaceChildren(); count(); });
  save.addEventListener('click', saveWorkbook);

  // ---- .md files -------------------------------------------------------------------------------------------------------------------
  // The tables of all opened files go into one workbook. The name of a file stands above its text, where it names the
  // sheets of tables without a heading.
  async function open(chosen) {
    const problems = [], opened = [];
    for (const file of chosen) {
      if (file.size > LARGEST) { problems.push(say('large', { name: file.name })); continue; }
      let text = null;
      try { text = window.OpenFiles.decode(new Uint8Array(await file.arrayBuffer())); } catch { /* a folder, or a file that is gone */ }
      if (text === null) problems.push(say('notText', { name: file.name })); else opened.push([file.name.replace(/\.[^.]+$/, ''), text.replace(/^\ufeff/, '')]);
    }
    said.textContent = problems.join(' ');
    if (!opened.length) return;
    show(opened.length === 1 ? opened[0][1] : opened.map(([name, text]) => `<!-- file: ${name} -->\n\n${text.trim()}\n`).join('\n'), opened.length === 1 ? opened[0][0] : '', taken());
    showResult();
  }
  // A phone knows .md files by no type of their own and would grey them out.
  if (matchMedia('(pointer: coarse)').matches) input.removeAttribute('accept');
  $('choose').addEventListener('click', () => input.click());
  input.addEventListener('change', () => { const chosen = [...input.files]; input.value = ''; open(chosen); });
  // Files may be dropped anywhere: a miss would otherwise make the browser leave the page for the file.
  const brings = event => [...event.dataTransfer?.types || []].includes('Files');
  let over = 0;
  const mark = by => { over = Math.max(0, over + by); drop.classList.toggle('over', over > 0); };
  addEventListener('dragenter', event => { if (brings(event)) mark(1); });
  addEventListener('dragleave', event => { if (brings(event)) mark(-1); });
  addEventListener('dragover', event => { if (brings(event)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } });
  addEventListener('drop', event => {
    if (!brings(event)) return;
    event.preventDefault();
    over = 0;
    mark(0);
    open([...event.dataTransfer.files]);
  });

  // Excel expects semicolons in a CSV file where a comma stands before the decimals.
  separator.value = /,/.test((1.5).toLocaleString(navigator.language)) ? ';' : ',';
  for (const c of [box, save, clear, numbers, separator, $('example'), $('choose')]) c.disabled = false;
  // A browser that kept the text over a reload shows its tables again.
  update();
})();
