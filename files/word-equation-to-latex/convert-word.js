/*
 * The page of the Word to LaTeX converter (word-equation-to-latex.html and its versions in other languages) and of the
 * DOCX to Markdown converter (docx-to-markdown.html). read-docx.js opens the file, read-equation.js turns its equations
 * into LaTeX, write-latex.js and write-markdown.js write the document; this script shows the result and hands it over.
 * Everything happens in the page: it sends nothing and stores nothing. The words shown are in the page itself, in
 * #conv-words, so all these pages share this script.
 */
(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const { read: readEquation, fromHtml } = window.ReadEquation;
  const WORDS = JSON.parse($('conv-words').textContent);
  const MARKDOWN = WORDS.to === 'markdown';
  const input = $('file'), drop = $('drop'), paste = $('paste'), said = $('files-said'), status = $('conv-status'), notes = $('conv-notes'), done = $('conv-done');
  const list = $('preview'), source = $('source'), save = $('save'), copyText = $('copy-text'), copyAll = $('copy-all'), marks = $('marks');
  const hint = list?.firstElementChild, SAVE = save.textContent, COPY = copyText.textContent;
  // The page draws the first equations and the start of a very long text; the file always gets all of it.
  const SHOWN = 150, SHOWN_TEXT = 60000, LARGEST = 100 * 1024 * 1024;
  const say = (key, values = {}) => {
    const word = typeof WORDS[key] === 'string' ? WORDS[key] : WORDS[key][values.n === 1 ? 'one' : 'other'];
    return word.replace(/\{(\w+)\}/g, (all, name) => values[name]);
  };
  const element = (tag, text, className) => { const e = document.createElement(tag); if (text) e.textContent = text; if (className) e.className = className; return e; };
  const tell = text => { if (status.textContent !== text) status.textContent = text; };
  const pause = () => new Promise(resolve => setTimeout(resolve));
  document.head.append(element('style', window.DocShift.formats.MATH_CSS));

  const draw = window.DocShift.math.latexToMathml; // it throws at LaTeX it does not know
  const draws = (latex, display = true) => { try { draw(latex, display); return true; } catch { return false; } };
  // An equation as it is drawn: a numbered one stands on a line of its own.
  const drawnAs = eq => [eq.latex + (eq.tag ? ` \\tag{${eq.tag}}` : ''), eq.display || !!eq.tag];
  window.ReadEquation.draws = draws;

  let run = 0;       // the number of the last file; a slower reading that started before it stops
  let word = null;   // what was read: { file, name, equations }
  let written = null; // the document in LaTeX or Markdown: { text, pictures }
  let showAll = false;

  // ---- reading ------------------------------------------------------------------------------------------------------------
  async function open(file) {
    const mine = ++run;
    done.replaceChildren();
    said.textContent = '';
    if (!file) return;
    if (file.size > LARGEST) return refuse(say('tooLarge'));
    tell(say('reading'));
    await pause();
    try {
      const read = await window.ReadWord.open(file).catch(error => { throw Object.assign(error, { unread: true }); });
      if (mine !== run) return;
      show({ file: read, name: file.name.replace(/\.[^.]*$/, ''), equations: read.equations });
      said.textContent = say('opened', { name: file.name });
    } catch (error) {
      console.error(error);
      if (mine === run) refuse(!error.unread ? say('failed') : say(WORDS['not_' + error.kind] ? 'not_' + error.kind : 'not_other', { name: file.name }));
    }
  }
  function refuse(text) { clear(); showNotes([[text, 'bad']]); }
  function clear() {
    word = written = null;
    tell(say('waiting'));
    showNotes([]);
    list?.replaceChildren(hint);
    source.textContent = '';
    source.hidden = true;
    for (const control of [save, copyText, copyAll]) if (control) control.disabled = true;
    save.textContent = SAVE;
  }

  // What was copied in Word: equations travel in its HTML, or as text in the linear format.
  function fromClipboard(data) {
    const html = data.getData('text/html'), text = data.getData('text/plain');
    const nodes = fromHtml(html).filter(Boolean);
    if (!nodes.length && !/<html|<m:/i.test(html) || !nodes.length && /[√∑∫∏▒█■┬〖]|[\^_]/.test(text)) {
      const NS = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
      for (const line of text.split(/\r?\n/).filter(l => l.trim()).slice(0, 200)) {
        if (!/[√∑∫∏▒█■┬〖^_=/]|\\[a-z]/.test(line)) continue;
        const doc = document.implementation.createDocument(NS, 'm:oMath'), r = doc.createElementNS(NS, 'm:r'), t = doc.createElementNS(NS, 'm:t');
        t.textContent = line.trim().replace(/^\$+|\$+$/g, '');
        r.append(t);
        doc.documentElement.append(r);
        nodes.push(doc.documentElement);
      }
    }
    return nodes;
  }
  function pasted(event) {
    const data = event.clipboardData;
    if (data.files.length && !data.types.includes('text/html')) { event.preventDefault(); open(data.files[0]); return; }
    if (MARKDOWN) return;
    event.preventDefault();
    run++;
    said.textContent = '';
    done.replaceChildren();
    const nodes = fromClipboard(data), equations = [];
    for (const node of nodes) {
      const display = node.localName === 'oMathPara' || nodes.length === 1;
      try { const eq = { ...readEquation(node, display), display }; if (eq.latex) equations.push(eq); } catch (error) { console.error(error); equations.push({ lost: 'unreadable', text: node.textContent.slice(0, 200) }); }
    }
    if (!equations.length) { refuse(say('noneOnClipboard')); return; }
    show({ file: { blocks: equations.map(eq => ({ k: 'math', eq })), equations, pictures: [], lost: {}, page: { width: 11906 } }, name: say('pastedName'), equations });
  }

  // ---- what the page shows ------------------------------------------------------------------------------------------------------
  function showNotes(items) {
    if (!items.length) { notes.replaceChildren(); return; }
    const ul = element('ul');
    for (const [text, kind] of items) {
      const li = element('li', '', kind), p = element('p');
      text.split('`').forEach((part, i) => p.append(i % 2 ? element('code', part) : part));
      li.append(p);
      ul.append(li);
    }
    notes.replaceChildren(ul);
  }

  function show(next) {
    word = next;
    showAll = false;
    for (const eq of word.equations) if (!eq.lost) eq.drawn = draws(...drawnAs(eq));
    write();
    drawList();
    const { equations, file } = word, ready = equations.filter(eq => !eq.lost), count = kind => file.blocks.filter(b => b.k === kind).length;
    const found = MARKDOWN ? { headings: count('heading') + count('title'), tables: count('table'), pictures: file.pictures.length, notes: file.notes?.length || 0, equations: ready.length } : { equations: ready.length, tables: count('table'), pictures: file.pictures.length };
    tell(Object.keys(found).filter(key => found[key] || (!MARKDOWN && key === 'equations')).map(key => say(key, { n: found[key] })).join(' · ') || say('textOnly'));
    showNotes(remarks(ready));
    for (const control of [save, copyText]) if (control) control.disabled = false;
    if (copyAll) copyAll.disabled = !ready.length;
    if (matchMedia('(max-width: 860px)').matches) document.querySelector('.conv').scrollIntoView({ block: 'start' });
  }

  // What the reader should know before using the result.
  function remarks(ready) {
    const { file, equations } = word, out = [], lost = kind => equations.filter(eq => eq.lost === kind).length;
    for (const kind of ['mathtype', 'equation3', 'field', 'unreadable']) if (lost(kind)) out.push([say(kind, { n: lost(kind) }), 'bad']);
    if (!equations.length && !MARKDOWN) out.push([say('none')]);
    const some = (key, test) => { const n = ready.filter(test).length; if (n) out.push([say(key, { n })]); };
    some('linear', eq => eq.form === 'linear');
    some('typed', eq => eq.form === 'latex');
    some('notTyped', eq => eq.notes.has('typed'));
    some('undrawn', eq => !eq.drawn);
    const signs = [...new Set(ready.flatMap(eq => [...eq.unknown]))];
    if (signs.length) out.push([say('signs', { n: signs.length, signs: signs.slice(0, 12).join(' ') })]);
    some('changed', eq => ['style', 'strike', 'accent', 'integral'].some(k => eq.notes.has(k)));
    if (!MARKDOWN) { const packages = [...new Set(ready.flatMap(eq => [...eq.packages]))]; if (packages.length) out.push([say('packages', { n: packages.length, packages: packages.map(p => `\`${p}\``).join(', ') })]); }
    if (!MARKDOWN && written.beyond) out.push([say('beyond')]);
    const odd = file.pictures.filter(p => /\.(?:emf|wmf|tiff?|svg)$/i.test(p.name)).length;
    if (odd) out.push([say('oddPictures', { n: odd })]);
    if (MARKDOWN && written.spans) out.push([say('spans')]);
    const left = file.lost.chart || file.lost.smartart || file.lost.drawing || file.lost.object || file.lost.linked || file.lost.chunk;
    if (left) out.push([say('leftOut', { n: ['chart', 'smartart', 'drawing', 'object', 'linked', 'chunk'].reduce((n, k) => n + (file.lost[k] || 0), 0) })]);
    if (file.lost.changes) out.push([say('changes')]);
    if (file.lost.comments) out.push([say('comments')]);
    return out;
  }

  function write() {
    const lost = WORDS.places;
    written = MARKDOWN ? window.WriteMarkdown.write(word.file, { marks: marks.value, lost }) : window.WriteLatex.write(word.file, say('madeFrom', { name: word.name.replace(/[\x00-\x1f\x7f\u2028\u2029]/g, ' ') }), lost);
    source.textContent = written.text.length > SHOWN_TEXT ? `${written.text.slice(0, SHOWN_TEXT)}\n\n${say('more')}` : written.text;
    source.hidden = false;
    source.scrollTop = 0;
    save.textContent = written.pictures.length ? say('zip') : SAVE;
  }

  // The equation as it is copied: bare, or between the marks it has in a text.
  const asCopied = eq => (marks.value === 'marks' ? (eq.display ? window.WriteLatex.display(eq) : window.WriteLatex.inline(eq)) : eq.latex + (eq.tag ? ` \\tag{${eq.tag}}` : ''));

  function drawList() {
    if (!list) return;
    const { equations } = word, ol = element('ol', '', 'eq-list');
    if (!equations.length) { list.replaceChildren(element('p', say('noEquations'), 'conv-empty')); return; }
    for (const eq of showAll ? equations : equations.slice(0, SHOWN)) {
      const li = element('li'), shown = element('div', '', 'eq-shown');
      if (eq.lost) {
        shown.append(element('span', WORDS.places[eq.lost], 'eq-lost'));
        li.append(shown);
        if (/^(field|unreadable)$/.test(eq.lost) && eq.text) li.append(element('code', eq.text));
      } else {
        const latex = asCopied(eq);
        // The renderer writes MathML of its own from the LaTeX; a formula it cannot draw is shown only as its LaTeX.
        if (eq.drawn) shown.innerHTML = draw(...drawnAs(eq)); else shown.append(element('span', say('noPicture'), 'eq-lost'));
        const copy = element('button', say('copy'), 'mini');
        copy.type = 'button';
        copy.setAttribute('aria-label', say('copyOne', { n: equations.indexOf(eq) + 1 }));
        copy.addEventListener('click', () => put(asCopied(eq), copy, say('copy')));
        if (latex.length < 45 && !eq.tag) li.className = 'short'; // formula, LaTeX and button on one line
        li.append(shown, element('code', latex), copy);
      }
      ol.append(li);
    }
    const parts = [ol];
    if (!showAll && equations.length > SHOWN) { const all = element('button', say('showAll', { n: equations.length }), 'mini'); all.type = 'button'; all.addEventListener('click', () => { showAll = true; drawList(); }); parts.push(all); }
    list.replaceChildren(...parts);
  }

  // ---- handing over ------------------------------------------------------------------------------------------------------------------
  function put(text, button, label) {
    const give = event => { event.preventDefault(); event.clipboardData.setData('text/plain', text); };
    const selection = getSelection();
    selection.selectAllChildren(button); // Safari copies nothing without a selection
    document.addEventListener('copy', give, { once: true });
    let copied = false;
    try { copied = document.execCommand('copy'); } catch { /* the browser forbids it */ }
    document.removeEventListener('copy', give);
    selection.removeAllRanges();
    button.textContent = say(copied ? 'copied' : 'notCopied');
    setTimeout(() => { button.textContent = label; }, 2000);
  }

  const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  // A ZIP without compression: the pictures in it are compressed already.
  function zip(files) {
    const parts = [], central = [], now = new Date();
    const bytes = fields => { const view = new DataView(new ArrayBuffer(fields.reduce((n, [size]) => n + size, 0))); let at = 0; for (const [size, value] of fields) { size === 2 ? view.setUint16(at, value, true) : view.setUint32(at, value, true); at += size; } return new Uint8Array(view.buffer); };
    const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1, day = now.getFullYear() - 1980 << 9 | now.getMonth() + 1 << 5 | now.getDate();
    let at = 0;
    for (const { name, data } of files) {
      const path = new TextEncoder().encode(name);
      let crc = -1;
      for (const byte of data) crc = CRC[(crc ^ byte) & 255] ^ (crc >>> 8);
      const common = [[2, 20], [2, 0x800], [2, 0], [2, time], [2, day], [4, ~crc >>> 0], [4, data.length], [4, data.length], [2, path.length], [2, 0]];
      parts.push(bytes([[4, 0x04034b50], ...common]), path, data);
      central.push(bytes([[4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), path);
      at += 30 + path.length + data.length;
    }
    const size = central.reduce((n, part) => n + part.length, 0);
    return new Blob([...parts, ...central, bytes([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0]])], { type: 'application/zip' });
  }

  // LaTeX takes PNG and JPEG; what the browser can read besides them becomes PNG.
  async function picture(p) {
    const data = await word.file.zip.read(p.path).catch(() => null);
    if (!data || MARKDOWN || !/\.(?:gif|bmp|webp)$/i.test(p.name)) return data && { name: `images/${p.name}`, data };
    const bitmap = await createImageBitmap(new Blob([data])).catch(() => null);
    if (!bitmap) return { name: `images/${p.name}`, data };
    const canvas = element('canvas');
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    return { name: `images/${p.name.replace(/\.[^.]*$/, '.png')}`, data: new Uint8Array(await blob.arrayBuffer()) };
  }

  function finish(text, ok) { done.replaceChildren(element('p', text, ok ? '' : 'bad')); if (ok && $('conv-next')) done.append($('conv-next').content.cloneNode(true)); }
  async function download() {
    if (!word || save.getAttribute('aria-busy')) return;
    save.setAttribute('aria-busy', 'true');
    try {
      const base = word.name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 80) || 'document', end = MARKDOWN ? 'md' : 'tex';
      const text = new TextEncoder().encode(written.text);
      let name = `${base}.${end}`, blob = new Blob([text], { type: `${MARKDOWN ? 'text/markdown' : 'application/x-tex'};charset=utf-8` });
      if (written.pictures.length) {
        const files = [{ name, data: text }];
        for (const p of written.pictures) { const file = await picture(p); if (file) files.push(file); }
        name = `${base}.zip`;
        blob = zip(files);
      }
      const a = element('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      finish(say('saved', { name }), true);
    } catch (error) {
      console.error(error);
      finish(say('failed'));
    } finally { save.removeAttribute('aria-busy'); }
  }

  // ---- the controls -----------------------------------------------------------------------------------------------------------------------
  // A phone may know .docx by no type of its own and would grey the file out.
  if (matchMedia('(pointer: coarse)').matches) input.removeAttribute('accept');
  $('choose').addEventListener('click', () => input.click());
  input.addEventListener('change', () => { const [file] = input.files; input.value = ''; open(file); });
  $('example').addEventListener('click', async () => {
    try {
      const answer = await fetch(WORDS.example);
      if (!answer.ok) throw new Error(String(answer.status));
      await open(new File([await answer.arrayBuffer()], WORDS.exampleName));
    } catch (error) { console.error(error); refuse(say('failed')); }
  });
  save.addEventListener('click', download);
  copyText.addEventListener('click', () => written && put(written.text, copyText, COPY));
  copyAll?.addEventListener('click', () => word && put(word.equations.filter(eq => !eq.lost).map(asCopied).join('\n\n'), copyAll, say('copyAll')));
  marks.addEventListener('change', () => { if (!word) return; if (MARKDOWN) write(); else drawList(); });
  document.addEventListener('paste', pasted);
  paste?.addEventListener('input', () => { paste.value = ''; });

  // Files may be dropped anywhere: a miss would otherwise make the browser leave the page for the file.
  const brings = event => [...event.dataTransfer?.types || []].includes('Files');
  let over = 0;
  const mark = by => { over = Math.max(0, over + by); drop.classList.toggle('over', over > 0); };
  addEventListener('dragenter', event => { if (brings(event)) mark(1); });
  addEventListener('dragleave', event => { if (brings(event)) mark(-1); });
  addEventListener('dragover', event => { if (brings(event)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } });
  addEventListener('drop', event => { if (!brings(event)) return; event.preventDefault(); over = 0; mark(0); open(event.dataTransfer.files[0]); });

  for (const control of [$('choose'), $('example'), marks, paste]) if (control) control.disabled = false;
})();
