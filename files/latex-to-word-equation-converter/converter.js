/*
 * The LaTeX to Word converter (latex-to-word-equation-converter.html and its versions in other languages) and the
 * Markdown to Word converter (markdown-to-word-converter.html and its versions in other languages), where files can be
 * opened, read and printed too: open-files.js and reading-view.js, loaded before this script, do those parts. On
 * latex-to-google-docs.html, the page with the words for it, the file is made for Google Docs, and the formulas that
 * Google Docs will change are named. What is pasted or opened is read by read-answer.js, shown as it will look and
 * turned into a .docx by the engine of the DocShift extension (math.js, normalize.js, formats.js and docx-out.js, copied
 * from it by the site's build).
 * Everything happens in the page: it sends nothing and stores nothing. The words shown are in the page itself, in
 * #conv-words, so the pages in other languages share this script.
 */
(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const DS = window.DocShift, { read, fromClipboard, isBroken } = window.ReadAnswer;
  const WORDS = JSON.parse($('conv-words').textContent);
  const box = $('answer'), preview = $('preview'), status = $('conv-status'), notes = $('conv-notes'), save = $('save'), done = $('conv-done'), clear = $('clear');
  const hint = preview.firstElementChild;
  const files = window.OpenFiles || null; // only where files can be opened
  const view = window.ReadingView || null; // and read there
  const forGoogleDocs = 'lostRows' in WORDS;
  const HERE = document.currentScript.src.replace(/[^/]*$/, '');
  const VERSION = new URL(document.currentScript.src).search;
  // The preview draws the start of a very long text; the file always gets all of it. The reading view draws the rest too,
  // as far as a browser still scrolls through it with ease. (Every other block is the line end between two of them.)
  const PREVIEW_BLOCKS = 250, READING_BLOCKS = 20000;
  const say = (key, values = {}) => {
    const word = typeof WORDS[key] === 'string' ? WORDS[key] : WORDS[key][values.n === 1 ? 'one' : 'other'];
    return word.replace(/\{(\w+)\}/g, (all, name) => values[name]);
  };
  const element = (tag, text, className) => { const e = document.createElement(tag); if (text) e.textContent = text; if (className) e.className = className; return e; };
  document.head.append(element('style', DS.formats.MATH_CSS));
  // A screen reader reads these lines out whenever they are written, so they are written only when they change.
  const tell = text => { if (status.textContent !== text) status.textContent = text; };
  const pause = () => new Promise(resolve => setTimeout(resolve));

  let latest = 0;    // the number of the last change; a slower run that started before it stops
  let answer = null; // what the box holds now: { html, formulas, loose, front, kept, how, images }
  let typing = 0;
  let before = null; // what Clear or the example took out of the box, for Undo: { text }, and the opened files
  const CLEAR = clear.textContent;

  // ---- formulas -----------------------------------------------------------------------------------------------------
  // latex -> { mathml } when Word gets an equation, { problem } when the formula stays as LaTeX text. The same two steps
  // decide it in the engine when the file is made.
  const checked = new Map();
  function check({ latex, display }) {
    const key = (display ? 'd' : 'i') + latex;
    if (!checked.has(key)) {
      let result;
      try {
        const mathml = DS.math.latexToMathml(latex, display);
        DS.math.mathmlToOmml(mathml, display);
        result = { mathml };
      } catch (error) {
        result = { problem: /Unsupported function name: (\\[a-zA-Z]+)/.exec(error.message)?.[1] || '' };
      }
      checked.set(key, result);
    }
    return checked.get(key);
  }

  // What Google Docs changes in an equation without saying so, found by the elements the file gets. Rows: matrices, cases
  // and other formulas in lines end up on one line. Binomial: it gets a fraction line. Note: what stands at a brace or
  // an arrow moves. Frame: \boxed and \cancel lose their lines. Hat: a wide hat or tilde covers one letter. Seen in
  // Google Docs on 23 December 2026.
  const LOST = {
    lostRows: omml => /<\/m:mr><m:mr>|<m:eqArr>/.test(omml),
    lostBinomial: omml => /m:val="noBar"/.test(omml),
    lostNote: omml => /<m:groupChr>/.test(omml),
    lostFrame: omml => /<m:borderBox>/.test(omml),
    lostHat: omml => [...omml.matchAll(/<m:chr m:val="[\u0302\u0303\u030c]"\/><\/m:accPr><m:e>(.*?)<\/m:e><\/m:acc>/gs)].some(([, base]) => base.replace(/<[^>]*>/g, '').length > 1),
  };
  const lostBy = new Map();
  function lostIn({ latex, display }) {
    const key = (display ? 'd' : 'i') + latex;
    if (!lostBy.has(key)) {
      const parts = (display && (DS.math.linedArray(latex, true)?.flat() || DS.math.equationLines(latex))) || [{ omml: DS.math.latexToOmml(latex, display, true) }];
      lostBy.set(key, Object.keys(LOST).filter(kind => parts.some(({ omml }) => LOST[kind](omml))));
    }
    return lostBy.get(key);
  }

  // ---- what the page shows ----------------------------------------------------------------------------------------
  // Each note is [text, kind]; what stands between backticks is code.
  function showNotes(list) {
    const ul = element('ul');
    for (const [text, kind] of list) {
      const li = element('li', '', kind);
      text.split('`').forEach((part, i) => li.append(i % 2 ? element('code', part) : part));
      ul.append(li);
    }
    const next = list.length ? ul.outerHTML : '';
    if (notes.innerHTML !== next) notes.innerHTML = next;
  }

  // What the preview shows and Word does not get: colours, and the horizontal lines of an array unless the array is the
  // whole formula, which goes into a table.
  const isColoured = ({ latex }) => /\\(?:text|f)?color(?:box)?\b/.test(latex);
  const losesLines = ({ latex, display }) => /\\(?:hline|hdashline|(?:top|mid|bottom)rule)\b/.test(latex) && !(display && DS.math.linedArray(latex, forGoogleDocs));
  function counted({ html, formulas, kept, images }) {
    if (WORDS.ready) {
      const page = document.createElement('template');
      page.innerHTML = html;
      const count = selector => page.content.querySelectorAll(selector).length;
      const found = { headings: count('h1, h2, h3, h4, h5, h6'), tables: count('table'), code: count('pre'), pictures: images?.size || 0, formulas: formulas.length - kept.length };
      return [say('ready'), ...Object.keys(found).filter(key => found[key]).map(key => say(key, { n: found[key] }))].join(' · ');
    }
    const ready = formulas.length - kept.length;
    if (!formulas.length) return say('none');
    return kept.length ? say('some', { n: ready, total: formulas.length }) : say('found', { n: ready });
  }

  function showEmpty() {
    preview.replaceChildren(hint);
    tell(say('waiting'));
    showNotes([]);
  }

  const shortList = names => names.slice(0, 4).map(name => `\`${name.replace(/`/g, '')}\``).join(', ') + (names.length > 4 ? ' …' : '');

  const shortened = latex => { const line = latex.replace(/\s+/g, ' ').trim(); return line.length > 48 ? `${line.slice(0, 48).replace(/\s\S*$/, '')} …` : line; };

  // The document as Word will get it.
  let shownPictures = [];
  let drawRest = null; // draws what follows the end of the preview, where the text can be read here too
  async function draw({ html, shown = html, how, images }, run) {
    const addresses = [];
    const page = document.createElement('template');
    page.innerHTML = shown;
    DS.formats.direct(page.content);
    const blocks = [...page.content.childNodes];
    let last = performance.now();
    // The page answers in between; false once the text has changed.
    const goOn = async () => { if (performance.now() - last > 30) { await pause(); last = performance.now(); } return run === latest; };
    // Past the end of the preview, the blocks with a formula to correct in Google Docs still come.
    const isLost = block => [...(block.querySelectorAll?.('span[data-latex]') || [])].some(({ dataset }) => check({ latex: dataset.latex, display: dataset.display === 'block' }).mathml && lostIn({ latex: dataset.latex, display: dataset.display === 'block' }).length);
    const later = forGoogleDocs ? blocks.slice(PREVIEW_BLOCKS).filter(isLost) : [];
    // The blocks as the preview shows them, or null if the text has changed meanwhile.
    async function drawn(some) {
      const part = document.createDocumentFragment();
      for (const block of some) {
        if (!await goOn()) return null;
        const holder = document.createElement('div');
        holder.append(block);
        for (const span of holder.querySelectorAll('span[data-latex]')) {
          const latex = span.dataset.latex, display = span.dataset.display === 'block', result = check({ latex, display });
          if (result.mathml) {
            const t = document.createElement('template');
            t.innerHTML = result.mathml;
            if (forGoogleDocs && lostIn({ latex, display }).length) t.content.firstElementChild.classList.add('lost');
            span.replaceWith(t.content);
          }
          else span.replaceWith(element('code', latex, 'kept'));
          if (!await goOn()) return null;
        }
        for (const img of holder.querySelectorAll('img')) {
          const picture = images.get(img.getAttribute('src'));
          addresses.push(img.src = URL.createObjectURL(new Blob([picture.data], { type: picture.mime })));
          img.width = picture.width;
        }
        // A link opens beside this page, which would lose the text. One whose address was left out is only words.
        holder.querySelectorAll('a').forEach(a => { if (a.getAttribute('href')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } else a.replaceWith(...a.childNodes); });
        // A wide table scrolls inside the page instead of stretching it.
        holder.querySelectorAll('table').forEach(table => { const frame = element('div', '', 'conv-table'); table.replaceWith(frame); frame.append(table); });
        part.append(...holder.childNodes);
      }
      return part;
    }
    const start = await drawn(blocks.slice(0, PREVIEW_BLOCKS)), lost = start && await drawn(later);
    if (!lost) return;
    const ending = blocks.length > PREVIEW_BLOCKS && element('p', say(later.length ? 'moreLost' : 'more'), 'conv-more');
    if (ending) start.append(ending);
    start.append(lost);
    preview.replaceChildren(start);
    shownPictures.forEach(address => URL.revokeObjectURL(address));
    shownPictures = addresses;
    if (!view) return;
    let rest = null;
    const end = Math.min(blocks.length, READING_BLOCKS);
    drawRest = () => (rest ||= (async () => {
      if (ending) ending.textContent = say('reading');
      // Every part makes the browser lay out the whole page again, so each is twice as long as the one before.
      for (let at = PREVIEW_BLOCKS, size = 2 * PREVIEW_BLOCKS; at < end; at += size, size *= 2) {
        await pause();
        const next = await drawn(blocks.slice(at, Math.min(at + size, end)));
        if (!next) return;
        ending.before(next);
      }
      if (ending && end < blocks.length) ending.textContent = say('more'); else if (ending) ending.remove();
      view.drawn(true);
    })());
    view.drawn(false);
    if (view.isWide()) drawRest();
  }

  // The text as the engine takes it, with the pictures that were opened along with it.
  async function convert(text) {
    const how = files?.reading();
    if (view) how.inside = true;
    const next = read(text, WORDS.picture, how);
    if (!how) return next;
    const images = await files.load(how);
    const shown = next.html.replace(/<img src="(asset:\d+)"(?: alt="([^"]*)")?>/g, (all, address, name) => (images.has(address) ? all : `<em>[${name || WORDS.picture}]</em>`));
    // Links inside the text work in the reading view; Word gets their words.
    return { ...next, html: shown.replace(/<a href="https:#[^"]*">([\s\S]*?)<\/a>/g, '$1'), shown, how, images };
  }

  async function update() {
    const run = ++latest;
    answer = null;
    drawRest = null;
    done.replaceChildren();
    const text = box.value;
    view?.arrange(!!text.trim());
    // Arabic and Hebrew start on the right. Not dir="auto", with which Chrome takes seconds to show a long text.
    box.dir = DS.formats.isRightToLeft(text.slice(0, 5000)) ? 'rtl' : 'ltr';
    if (!text.trim()) { showEmpty(); return; }
    loadWriter().catch(() => {}); // fetched while the text is being read, so that the button answers at once
    let next;
    try {
      // A long file takes seconds, in which the page cannot answer.
      if (WORDS.reading && text.length > 300000) { tell(say('reading')); await pause(); if (run !== latest) return; }
      next = await convert(text);
    } catch (error) {
      console.error(error);
      if (run !== latest) return;
      view?.arrange(false);
      showEmpty();
      showNotes([[say('failed'), 'bad']]);
      return;
    }
    if (run !== latest) return;
    let last = performance.now();
    for (const formula of next.formulas) {
      check(formula);
      if (performance.now() - last > 30) { await pause(); if (run !== latest) return; last = performance.now(); }
    }
    next.kept = next.formulas.filter(formula => !check(formula).mathml);
    answer = next;

    tell(counted(next));
    const list = [];
    if (isBroken(text)) list.push([say('broken'), 'bad']);
    else if (next.loose.length && !next.formulas.length) list.push([say('unmarked', { latex: next.loose[0] }), 'bad']);
    else if (next.loose.length) list.push([say('loose', { n: next.loose.length, latex: next.loose[0] })]);
    else if (!next.formulas.length && WORDS.plain) list.push([say('plain')]);
    if (next.kept.length) {
      const commands = [...new Set(next.kept.map(formula => check(formula).problem).filter(Boolean))];
      list.push([commands.length ? say('unknown', { n: next.kept.length, commands: commands.map(c => `\`${c}\``).join(', ') }) : say('unreadable', { n: next.kept.length, latex: next.kept[0].latex.slice(0, 80) })]);
    }
    const drawn = next.formulas.filter(formula => check(formula).mathml);
    if (forGoogleDocs) {
      for (const kind of Object.keys(LOST)) {
        const lost = drawn.filter(formula => lostIn(formula).includes(kind));
        if (lost.length) list.push([say(kind, { n: lost.length, names: shortList([...new Set(lost.map(({ latex }) => shortened(latex)))]) }), 'bad']);
      }
      const lost = drawn.filter(formula => lostIn(formula).length);
      if (lost.length) list.push([say('lostFix', { n: lost.length }), 'bad']);
      if (lost.some(({ latex }) => /\\begin\s*\{(?:[dr]?cases|aligned|split|gathered)\*?\}/.test(latex))) list.push([say('lostCases'), 'bad']);
    }
    if (drawn.some(isColoured)) list.push([say('colours')]);
    if (drawn.some(losesLines)) list.push([say('lines')]);
    if (next.how?.missing.size) list.push([say('missing', { n: next.how.missing.size, names: shortList([...next.how.missing]) })]);
    if (next.how?.web) list.push([say('web', { n: next.how.web })]);
    if (next.front && WORDS.front) list.push([say('front')]);
    showNotes(list);
    await draw(next, run);
  }

  // ---- the file -------------------------------------------------------------------------------------------------------
  // The library that writes .docx files is large, so it comes only once there is something to convert.
  let writer = null;
  const script = name => new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = HERE + name + VERSION;
    s.onload = resolve;
    s.onerror = () => { s.remove(); reject(new Error(name)); };
    document.head.append(s);
  });
  function loadWriter() {
    writer ||= script('docx.iife.js').then(() => script('docx-out.js')).catch(error => { writer = null; throw error; });
    return writer;
  }

  // The file and the document are called by the first heading.
  function titleOf(html) {
    const page = document.createElement('template');
    page.innerHTML = html;
    const heading = page.content.querySelector('h1, h2, h3');
    heading?.querySelectorAll('span[data-latex]').forEach(s => s.remove());
    // A logo in the heading left its name in brackets.
    if (files) heading?.querySelectorAll('em').forEach(name => { if (/^\[.*\]$/.test(name.textContent) && heading.textContent.trim() !== name.textContent) name.remove(); });
    return (heading?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80) || say('title');
  }

  function finish(text, link) {
    done.replaceChildren(element('p', text, link ? '' : 'bad'));
    if (link) done.append($('conv-next').content.cloneNode(true));
  }

  // Makes the .docx and hands it to the browser; what it is called comes from the opened file, or from its first heading.
  async function saveWord({ html, images }, given) {
    const title = titleOf(html);
    // Letter paper for the USA, Canada and Mexico. On a page in another language a browser in American English says
    // nothing about the country: in Vietnam, for example, it is common, and the paper there is A4.
    const letter = /^(?:en|es|fr)$/.test(document.documentElement.lang) && /-(US|CA|MX)\b/.test(navigator.language);
    const { blob, equations } = await DS.docx.toDocx({ title, names: {}, messages: [{ role: 'assistant', html }] }, { pageSize: letter ? 'letter' : 'a4', images, forGoogleDocs });
    const name = given || title.replace(/[\\/:*?"<>|.¿¡]+/g, ' ').replace(/\s+/g, ' ').trim() || say('title');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name}.docx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return { name: a.download, equations };
  }

  async function download() {
    if (save.getAttribute('aria-busy')) return; // pressed twice
    if (!box.value.trim()) { finish(say('nothing')); box.focus(); return; }
    save.setAttribute('aria-busy', 'true');
    try {
      clearTimeout(typing);
      // A press right after a paste comes before the text has been read.
      if (!answer) await update();
      const converted = answer;
      if (!converted) return; // the text changed meanwhile, and its own update is running
      tell(say('making'));
      await Promise.all([loadWriter(), pause()]);
      const { name, equations } = await saveWord(converted, files?.name());
      finish(`${say('saved', { name })} ${equations ? say('equations', { n: equations }) : ''}`, true);
    } catch (error) {
      console.error(error);
      finish(say(DS.docx ? 'failed' : 'offline'));
    } finally {
      if (answer) tell(counted(answer));
      save.removeAttribute('aria-busy');
    }
  }

  // ---- the controls ---------------------------------------------------------------------------------------------------
  // On a phone the result starts below the box, so its first line and the button come into view.
  function showResult() {
    if (view?.isWide()) return; // it comes to the top by itself, once the document is drawn
    if (matchMedia('(max-width: 860px)').matches) document.querySelector('.conv-out .conv-bar').scrollIntoView({ block: 'nearest' });
  }
  // What the box holds, with the opened files, for Undo.
  const taken = () => (files ? files.take() : { text: box.value });
  function offerUndo(state) {
    before = state?.text.trim() ? state : null;
    clear.textContent = before ? say('undo') : CLEAR;
  }

  box.addEventListener('paste', event => {
    const plain = event.clipboardData.getData('text/plain');
    const markdown = fromClipboard(event.clipboardData.getData('text/html'), plain);
    setTimeout(showResult, 50);
    // An answer pasted below another one starts a paragraph of its own.
    const above = box.value.slice(0, box.selectionStart);
    if (above.trim() && box.selectionEnd === box.value.length && /\n/.test(markdown ?? plain) && !/\n\n$/.test(above)) {
      document.execCommand('insertText', false, above.endsWith('\n') ? '\n' : '\n\n');
    }
    if (markdown === null) return;
    event.preventDefault();
    // The browser's own command keeps Ctrl+Z working, but takes seconds for a text of a thousand lines.
    if (markdown.split('\n').length > 300 || !document.execCommand('insertText', false, markdown)) {
      box.setRangeText(markdown, box.selectionStart, box.selectionEnd, 'end');
      box.dispatchEvent(new Event('input'));
    }
  });
  box.addEventListener('input', event => {
    clearTimeout(typing);
    offerUndo(null);
    answer = null;
    typing = setTimeout(update, event.inputType === 'insertFromPaste' ? 0 : 250);
  });
  function showText(text, undo) {
    box.value = text;
    box.scrollTop = 0;
    offerUndo(undo);
    clearTimeout(typing);
    update();
  }
  // Another text comes in, without the files or with those of an Undo.
  function replaceAll(state, undo) {
    files?.give(state);
    showText(state.text, undo);
  }
  $('example').addEventListener('click', () => {
    const example = $('conv-example').textContent.trim();
    if (box.value !== example) replaceAll({ text: example }, taken());
    showResult();
  });
  clear.addEventListener('click', () => {
    if (before) replaceAll(before, null); else replaceAll({ text: '' }, taken());
    box.focus({ preventScroll: true });
  });
  save.addEventListener('click', download);

  for (const control of [box, save, $('example'), clear]) control.disabled = false;
  view?.start({ say, files, drawAll: async () => { if (!answer) await update(); await drawRest?.(); }, name: () => files.name() || titleOf(answer?.html || '') });
  files?.start({
    box, say, finish,
    show(text, undo) { view?.arrive(); showText(text, undo); showResult(); },
    refresh: update,
    async saveAs(text, name) { const next = await convert(text); await loadWriter(); await saveWord(next, name); },
  });
  // A browser that kept the text over a reload shows its preview again.
  update();
})();
