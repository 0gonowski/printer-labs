/*
 * The page of the AVIF to JPG converter (avif-to-jpg-converter.html), of the JFIF to JPG converter
 * (jfif-to-jpg-converter.html) and of their versions in other languages.
 * picture-core.js converts one picture, zip-out.js packs the finished ones; this script takes the files, sends them to
 * the converter one at a time, so that a hundred large photos never sit in memory together, and shows the results, each
 * picture large too when its small one is clicked.
 * It sends nothing and stores nothing. The words shown are in the page itself, in #conv-words.
 */
(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const WORDS = JSON.parse($('conv-words').textContent), LANG = document.documentElement.lang;
  const drop = $('drop'), choose = $('choose'), input = $('file'), said = $('files-said'), panel = $('pics');
  const format = $('format'), quality = $('quality'), background = $('background');
  const status = $('conv-status'), spoken = $('spoken'), list = $('pictures'), stop = $('stop'), clear = $('clear'), save = $('save'), done = $('conv-done');
  const KEEP = panel.dataset.jpeg === 'keep'; // the JFIF page: a JPEG asked for as JPG only gets another name
  const CODE = document.currentScript.src.replace('convert-pictures.js', 'picture-core.js');

  const plural = new Intl.PluralRules(LANG);
  const say = (key, values = {}) => {
    const word = typeof WORDS[key] === 'string' ? WORDS[key] : WORDS[key][plural.select(values.n)] ?? WORDS[key].other;
    return word.replace(/\{(\w+)\}/g, (all, name) => (typeof values[name] === 'number' ? values[name].toLocaleString(LANG) : values[name]));
  };
  const element = (tag, text, className) => { const e = document.createElement(tag); if (text) e.textContent = text; if (className) e.className = className; return e; };
  const unit = (n, name, digits) => new Intl.NumberFormat(LANG, { style: 'unit', unit: name, maximumFractionDigits: digits }).format(n);
  const size = bytes => (bytes < 1000 * 1024 ? unit(Math.max(1, Math.round(bytes / 1024)), 'kilobyte', 0) : unit(bytes / 1024 / 1024, 'megabyte', 1));

  const JPEG_NAME = /\.(?:p?jpe?g|jfif|jpe|pjp)$/i;

  let items = [];       // { file, state: 'waiting' | 'done' | 'failed', name, result, row, … }
  let current = null;   // the item being converted
  let stopped = false;

  // ---- the converter: a worker, or this page where a browser has no canvas in workers -----------------------------------
  let worker = null, ableWorker = typeof Worker === 'function' && typeof OffscreenCanvas === 'function', serial = 0, settle = null;

  // A worker made from a blob keeps this page's security policy, so the converter too can connect to nothing.
  function startWorker() {
    const address = URL.createObjectURL(new Blob([`importScripts(${JSON.stringify(CODE)});`], { type: 'text/javascript' }));
    const made = new Worker(address);
    return new Promise((resolve, reject) => {
      made.onerror = event => { event.preventDefault?.(); reject(new Error(event.message || 'worker')); };
      made.onmessage = ({ data }) => (data.able ? resolve(made) : reject(new Error('no canvas in workers')));
    }).finally(() => URL.revokeObjectURL(address)).then(ready => {
      ready.onerror = event => { event.preventDefault?.(); worker = null; ready.terminate(); settle?.({ error: { code: 'failed', said: event.message } }); };
      ready.onmessage = ({ data }) => { if (data.id === serial) settle?.(data); };
      return ready;
    });
  }

  const inPage = {
    async decode(file) {
      const picture = new Image(), address = URL.createObjectURL(file);
      try { picture.src = address; await picture.decode(); return picture; } finally { URL.revokeObjectURL(address); }
    },
    canvas: (width, height) => Object.assign(document.createElement('canvas'), { width, height }),
    encode: (canvas, type, amount) => new Promise(resolve => canvas.toBlob(resolve, type, amount)),
  };
  const convertHere = (file, options) => PictureCore.convert(file, options, inPage).then(result => ({ result }), error => ({ error }));

  async function convert(file, options) {
    if (ableWorker && !worker) {
      try { worker = await startWorker(); } catch (error) { console.warn(error); ableWorker = false; }
    }
    if (!worker) return convertHere(file, options);
    const answer = await new Promise(resolve => { settle = resolve; worker.postMessage({ id: ++serial, file, options }); });
    // Safari reads more formats than others, but perhaps not in a worker, so the page tries those once more. Not the
    // usual ones: here a browser would draw the half of a damaged AVIF it has, and nobody would hear that the rest is lost.
    return answer.error?.code === 'unread' && /heic|tiff|jxl/.test(answer.error.kind) ? convertHere(file, options) : answer;
  }

  // ---- one after the other ------------------------------------------------------------------------------------------------
  const options = () => ({ format: format.value, quality: Number(quality.value), background: background.value, keep: KEEP });

  async function run() {
    if (current || stopped) return;
    while ((current = stopped ? null : items.find(item => item.state === 'waiting'))) {
      const item = current, asked = item.asked = options();
      showProgress();
      const { result, error } = await convert(item.file, asked);
      // Cleared, or asked for in another format, while it was being converted.
      if (!items.includes(item) || item.asked !== asked) continue;
      item.state = result ? 'done' : 'failed';
      item.result = result;
      item.error = error;
      if (result) item.kind = result.kind; // stays while the file waits to be converted again
      showItem(item);
      showTurns();
    }
    name();
    showFields();
    showProgress();
  }

  let soon = 0;
  function again() {
    clearTimeout(soon);
    done.replaceChildren();
    for (const item of items) { item.state = 'waiting'; item.asked = item.result = item.error = null; showItem(item); }
    stopped = false;
    run();
  }

  // Every file gets its name once it is known which ones are there: two called photo cannot both be photo.jpg.
  const ready = () => items.filter(item => item.state === 'done');
  function name() {
    const finished = ready();
    ZipOut.names(finished.map(item => item.file), format.value, say('file')).forEach((text, i) => { finished[i].name = text; });
  }

  // ---- what the page shows -------------------------------------------------------------------------------------------------
  function reason({ code, kind, width, height }) {
    if (code === 'large' || code === 'webp') return say(code, { width, height });
    if (code === 'empty' || code === 'gone' || code === 'blocked') return say(code);
    if (code !== 'unread') return say('failed');
    if (kind === 'heic') return say('heic');
    if (/tiff|jxl|psd|svg/.test(kind)) return say('format', { kind: { jxl: 'JPEG XL' }[kind] || kind.toUpperCase() });
    return kind ? say('damaged', { kind: kind.toUpperCase() }) : say('noPicture');
  }

  function makeRow(item) {
    const row = element('li'), about = element('div', '', 'pic-about'), button = element('button', say('download'), 'mini');
    item.row = row;
    item.shown = element('button', '', 'pic-shown');
    item.shown.type = 'button';
    item.shown.setAttribute('aria-label', say('see', { name: item.file.name }));
    item.shown.addEventListener('click', () => see(item));
    item.facts = element('p');
    button.type = 'button';
    button.setAttribute('aria-label', say('downloadOne', { name: item.file.name }));
    button.addEventListener('click', () => { if (item.result) { name(); hand(item.result.blob, item.name); finish(say('saved', { name: item.name })); } });
    item.button = button;
    about.append(element('strong', item.file.name), item.facts);
    row.append(item.shown, about, button);
    showItem(item);
    return row;
  }

  function showItem(item) {
    const { state, result, facts, row, button } = item;
    row.className = state;
    button.hidden = state === 'failed';
    button.disabled = state !== 'done';
    item.shown.disabled = !seeable(item);
    if (state === 'waiting') facts.textContent = say('waiting', { size: size(item.file.size) });
    if (state === 'failed') { facts.textContent = reason(item.error); item.shown.replaceChildren(); list.prepend(row); }
    if (state !== 'done') return;
    facts.textContent = say(result.unseen ? 'unseen' : result.kept ? 'same' : 'facts', { width: String(result.width), height: String(result.height), before: size(item.file.size), after: size(result.blob.size) });
    if (KEEP && item.asked.format === 'jpg' && result.kind && result.kind !== 'jpg' && JPEG_NAME.test(item.file.name)) facts.append(element('span', say('inside', { kind: result.kind.toUpperCase() })));
    if (result.moves) facts.append(element('span', say('moves')));
    let preview = result.preview;
    if (!preview) { item.shown.replaceChildren(); return; }
    if (!(preview instanceof HTMLCanvasElement)) {
      const canvas = Object.assign(document.createElement('canvas'), { width: preview.width, height: preview.height });
      canvas.getContext('2d').drawImage(preview, 0, 0);
      preview.close();
      preview = canvas;
    }
    item.shown.replaceChildren(preview);
    result.preview = null;
  }

  // ---- one picture large ---------------------------------------------------------------------------------------------------
  // The file itself is shown, not what it became, so that an animated one plays. A photo that only the page's other way of
  // reading opens (HEIC in Safari, perhaps) is shown as it became.
  const large = element('dialog', '', 'pic-large'), view = element('div', '', 'pic-view'), sight = new Image();
  const title = element('strong'), measure = element('span');
  let seen = null, address = '', made = false;
  const seeable = item => item.state === 'done' && !item.result.unseen;
  const action = (word, look, act) => {
    const button = element('button', word === 'actual' ? '1:1' : '', `mini ${look}`);
    button.type = 'button';
    button.title = say(word);
    button.setAttribute('aria-label', say(word));
    button.addEventListener('click', act);
    return button;
  };
  const turns = [action('previous', 'pic-back', () => turn(-1)), action('next', 'pic-on', () => turn(1))];
  const actual = action('actual', 'pic-actual', () => zoom(!large.classList.contains('actual'))), shut = action('close', 'pic-close', () => large.close());

  function load(blob) {
    URL.revokeObjectURL(address);
    sight.src = address = URL.createObjectURL(blob);
  }
  function see(item) {
    seen = item;
    made = false;
    zoom(false);
    actual.hidden = true; // until its size is known
    title.textContent = sight.alt = item.file.name;
    measure.textContent = `${item.result.width} × ${item.result.height}`;
    load(item.file);
    showTurns();
    if (!large.open) large.showModal();
  }
  function showTurns() { for (const button of turns) button.hidden = items.filter(seeable).length < 2; }
  function turn(by) {
    const all = items.filter(seeable);
    if (all.length > 1) see(all[(all.indexOf(seen) + by + all.length) % all.length]);
  }
  // A picture larger than the window is made to fit; a click on it, or 1:1, shows it pixel for pixel around that point.
  function zoom(on, x = .5, y = .5) {
    large.classList.toggle('actual', on);
    actual.setAttribute('aria-pressed', String(on));
    view.scrollTo(x * sight.offsetWidth - view.clientWidth / 2, y * sight.offsetHeight - view.clientHeight / 2);
  }
  function compare() {
    if (!large.classList.contains('actual')) actual.hidden = sight.naturalWidth <= view.clientWidth && sight.naturalHeight <= view.clientHeight;
    view.classList.toggle('more', !actual.hidden);
  }

  sight.draggable = false;
  sight.addEventListener('load', compare);
  addEventListener('resize', () => { if (large.open) compare(); });
  sight.addEventListener('error', () => { if (address && !made && seen?.result) { made = true; load(seen.result.blob); } });
  sight.addEventListener('click', event => { if (!actual.hidden) zoom(!large.classList.contains('actual'), event.offsetX / sight.offsetWidth, event.offsetY / sight.offsetHeight); });
  view.addEventListener('click', event => { if (event.target === view) large.close(); });
  large.addEventListener('keydown', event => {
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!way || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (large.classList.contains('actual')) view.scrollBy(way[0] * 120, way[1] * 120);
    else if (way[0]) turn(way[0]);
  });
  // Back in the list, the picture seen last has the focus.
  large.addEventListener('close', () => {
    URL.revokeObjectURL(address);
    address = '';
    sight.removeAttribute('src');
    if (items.includes(seen)) seen.shown.focus();
    seen = null;
  });
  shut.autofocus = true;
  const bar = element('div', '', 'pic-bar'), about = element('p');
  about.append(title, measure);
  bar.append(about, ...turns, actual, shut);
  view.append(sight);
  large.append(bar, view);
  document.body.append(large);

  let was = '';
  function showProgress() {
    const left = items.filter(item => item.state === 'waiting').length, bad = items.filter(item => item.state === 'failed').length, good = ready().length;
    const working = left > 0 && !stopped;
    panel.hidden = !items.length;
    choose.textContent = say(items.length ? 'more' : 'choose');
    choose.classList.toggle('btn-primary', !items.length);
    const text = !left ? [good || !bad ? say('ready', { n: good }) : '', bad ? say('bad', { n: bad }) : ''].filter(Boolean).join(' · ')
      : say(stopped ? 'stopped' : 'working', { done: good + bad + (stopped ? 0 : 1), all: items.length });
    status.textContent = items.length ? text : '';
    // A screen reader hears the start and the end, not every picture.
    const state = !items.length ? '' : working ? 'working' : text;
    if (state !== was) { was = state; spoken.textContent = working ? say('begun', { n: items.length }) : status.textContent; }
    if (!left && document.activeElement === stop) save.focus({ preventScroll: true });
    stop.hidden = !left;
    stop.textContent = say(stopped ? 'resume' : 'stop');
    save.textContent = items.length > 1 ? say('all') : say('download');
    save.setAttribute('aria-disabled', String(working || !good));
  }

  function finish(text, bad) { done.replaceChildren(element('p', text, bad ? 'bad' : '')); }

  // ---- the files that go out ---------------------------------------------------------------------------------------------------
  function hand(blob, as) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = as;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  save.addEventListener('click', () => {
    if (save.getAttribute('aria-disabled') === 'true') return;
    name();
    const files = ready().map(item => ({ name: item.name, blob: item.result.blob, crc: item.result.crc }));
    if (items.length === 1) { hand(files[0].blob, files[0].name); finish(say('saved', { name: files[0].name })); return; }
    if (!ZipOut.fits(files)) { finish(say('tooMuch'), true); return; }
    const as = `${say('file')}-${format.value}.zip`;
    hand(ZipOut.zip(files), as);
    finish(say('savedAll', { name: as, n: files.length }));
  });

  // ---- the files that come in ---------------------------------------------------------------------------------------------------
  function add(files, note = '') {
    said.textContent = note;
    if (!files.length) return;
    done.replaceChildren();
    const fresh = files.map(file => ({ file, state: 'waiting' }));
    items.push(...fresh);
    const rows = document.createDocumentFragment();
    for (const item of fresh) rows.append(makeRow(item));
    list.append(rows);
    stopped = false;
    showProgress();
    run();
    if (matchMedia('(max-width: 860px)').matches) panel.scrollIntoView({ block: 'nearest' });
  }

  // Everything in a dropped folder, with what lies in its own folders. Only pictures are taken from it, by their first
  // bytes; a file dropped by itself is always shown, with the reason if it is none.
  async function unfold(entries) {
    let missed = 0;
    said.textContent = say('reading');
    const read = async (entry, inside) => {
      if (entry.isDirectory) {
        const reader = entry.createReader(), files = [];
        // A browser gives the content in parts, the last of them empty.
        for (let part; (part = await new Promise((resolve, reject) => reader.readEntries(resolve, reject))).length;) files.push(...await Promise.all(part.map(one => safely(one, true))));
        return files.flat();
      }
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
      if (!inside || PictureCore.kind(new Uint8Array(await file.slice(0, 1024).arrayBuffer()))) return [file];
      if (!/^\.|^(?:thumbs\.db|desktop\.ini)$/i.test(file.name)) missed++;
      return [];
    };
    const safely = (entry, inside) => read(entry, inside).catch(error => { console.warn(error); missed++; return []; });
    const files = (await Promise.all(entries.map(entry => safely(entry, false)))).flat();
    add(files, !files.length ? say('noPictures') : missed ? say('missed', { n: missed }) : '');
  }

  choose.addEventListener('click', () => input.click());
  input.addEventListener('change', () => { const chosen = [...input.files]; input.value = ''; add(chosen); });

  // Files may be dropped anywhere: a miss would otherwise make the browser leave the page for the file.
  const brings = event => [...event.dataTransfer?.types || []].some(type => type === 'Files' || type === 'text/uri-list');
  let over = 0;
  const mark = by => { over = Math.max(0, over + by); drop.classList.toggle('over', over > 0); };
  addEventListener('dragenter', event => { if (brings(event)) mark(1); });
  addEventListener('dragleave', event => { if (brings(event)) mark(-1); });
  addEventListener('dragover', event => { if (brings(event)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } });
  addEventListener('drop', event => {
    if (!brings(event)) return;
    event.preventDefault();
    large.close();
    over = 0;
    mark(0);
    const { files } = event.dataTransfer;
    const entries = [...event.dataTransfer.items || []].filter(item => item.kind === 'file').map(item => item.webkitGetAsEntry?.());
    if (!files.length && !entries.length) said.textContent = say('link');
    else if (entries.some(entry => entry?.isDirectory) && entries.every(Boolean)) unfold(entries);
    else add([...files]);
  });
  addEventListener('paste', event => {
    const files = [...event.clipboardData?.files || []];
    large.close();
    if (files.length) { event.preventDefault(); add(files); } else said.textContent = say('noPaste');
  });

  // ---- the controls ----------------------------------------------------------------------------------------------------------------
  function showFields() {
    // On the JFIF page a JPEG keeps its quality, so the choice is shown only for other files.
    const saves = !KEEP || format.value !== 'jpg' || items.some(item => item.kind && item.kind !== 'jpg');
    $('quality-field').hidden = format.value === 'png' || !saves;
    $('background-field').hidden = format.value !== 'jpg' || !saves;
    $('quality-shown').textContent = quality.value;
  }
  format.addEventListener('change', () => { showFields(); again(); });
  quality.addEventListener('input', showFields);
  // An arrow key on the slider is a change too: the pictures wait until the last one.
  for (const control of [quality, background]) control.addEventListener('change', () => { clearTimeout(soon); soon = setTimeout(again, 400); });
  stop.addEventListener('click', () => { stopped = !stopped; showProgress(); run(); });
  clear.addEventListener('click', () => {
    items = [];
    list.replaceChildren();
    done.replaceChildren();
    said.textContent = '';
    stopped = false;
    showFields();
    showProgress();
    choose.focus({ preventScroll: true });
  });

  // Safari reads WebP but cannot write it.
  const probe = Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
  if (!probe.toDataURL('image/webp').startsWith('data:image/webp')) format.querySelector('[value="webp"]').remove();
  for (const control of [choose, format, quality, background]) control.disabled = false;
  showFields(); // a browser may keep the choices over a reload
})();
