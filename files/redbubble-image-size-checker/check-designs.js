/*
 * The page of the Redbubble image size checker (redbubble-image-size-checker.html).
 * It takes the files, has design-core.js look at them one after the other in a worker, and says for each design which
 * Redbubble products it is large enough for (sizes.js) and what to repair before the upload. On request the worker makes
 * larger copies, which zip-out.js of the picture converter packs. It sends nothing and stores nothing. The words shown
 * are in the page itself, in #conv-words.
 */
(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const WORDS = JSON.parse($('conv-words').textContent), LANG = document.documentElement.lang;
  const { PRODUCTS, LIMITS, TEEPUBLIC, TARGETS, redbubble, teepublic } = ProductSizes;
  const drop = $('drop'), choose = $('choose'), input = $('file'), folder = $('folder'), folderInput = $('folder-file'), said = $('files-said');
  const panel = $('designs-panel'), list = $('designs'), status = $('conv-status'), spoken = $('spoken'), stop = $('stop'), clear = $('clear');
  const copies = $('copies'), size = $('target'), make = $('make'), done = $('conv-done');
  // What the worker runs: the script beside this one and the picture converter's, which the page itself loads too.
  const CODE = [document.querySelector('script[src*="picture-core.js"]').src, document.currentScript.src.replace('check-designs.js', 'design-core.js')];

  const plural = new Intl.PluralRules(LANG);
  const say = (key, values = {}) => {
    const word = typeof WORDS[key] === 'string' ? WORDS[key] : WORDS[key][plural.select(values.n)] ?? WORDS[key].other;
    return word.replace(/\{(\w+)\}/g, (all, name) => (typeof values[name] === 'number' ? values[name].toLocaleString(LANG) : values[name] ?? all));
  };
  const element = (tag, text, className) => { const e = document.createElement(tag); if (text) e.textContent = text; if (className) e.className = className; return e; };
  const measure = ({ width, height }) => say('size', { width, height });

  let items = [];       // { file, state: 'waiting' | 'done' | 'failed', design, error, row, copy }
  let busy = false, stopped = false, making = null;

  // ---- the worker ------------------------------------------------------------------------------------------------------------
  // Made from a blob, it keeps this page's security policy, so it too can connect to nothing.
  let worker = null, serial = 0, settle = null;
  function startWorker() {
    const address = URL.createObjectURL(new Blob([`importScripts(${CODE.map(code => JSON.stringify(code)).join(', ')});`], { type: 'text/javascript' }));
    const made = new Worker(address);
    return new Promise((resolve, reject) => {
      made.onerror = event => { event.preventDefault?.(); reject(new Error(event.message || 'worker')); };
      made.onmessage = ({ data }) => (data.able ? resolve(made) : reject(new Error('no canvas in workers')));
    }).finally(() => URL.revokeObjectURL(address)).then(ready => {
      ready.onerror = event => { event.preventDefault?.(); worker = null; ready.terminate(); settle?.({ error: { code: 'failed' } }); };
      ready.onmessage = ({ data }) => { if (data.id === serial) settle?.(data); };
      return ready;
    });
  }
  async function ask(job, file, options) {
    try { worker ||= await startWorker(); } catch (error) { console.warn(error); return { error: { code: 'old' } }; }
    return new Promise(resolve => { settle = resolve; worker.postMessage({ id: ++serial, job, file, options }); });
  }

  async function run() {
    if (busy) return;
    busy = true;
    for (let item; !stopped && (item = items.find(one => one.state === 'waiting'));) {
      showProgress();
      const { result, error } = await ask('look', item.file);
      if (!items.includes(item)) continue; // cleared meanwhile
      item.state = result ? 'done' : 'failed';
      item.design = result;
      item.error = error;
      showItem(item);
    }
    busy = false;
    showProgress();
  }

  // ---- what is said about a design ---------------------------------------------------------------------------------------------
  const refused = ({ kind }) => kind !== 'png' && kind !== 'jpg';
  const over = (item) => Math.max(item.design.width, item.design.height) > LIMITS.side || item.file.size > LIMITS.bytes;
  // Of the file's width and height, whichever the artwork fills better.
  const filled = ({ artwork, width, height }) => Math.max(artwork.width / width, artwork.height / height);

  function notes(item) {
    const { design, file } = item, all = [];
    if (refused(design)) all.push(['bad', say('format', { kind: design.kind.toUpperCase() })]);
    if (over(item)) all.push(['bad', say(file.size > LIMITS.bytes ? 'heavy' : 'huge')]);
    if (design.unseen) { all.push(['note', say('unseen')]); return all; }
    if (design.behind === 'chequered') all.push(['bad', say('chequered')]);
    else if (design.behind === 'picture') all.push(['note', say('opaque')]);
    else if (design.behind) all.push(['bad', say(design.behind === 'colour' ? 'coloured' : design.behind)]);
    if (design.haze) all.push(['bad', say('haze')]);
    if (design.spots) all.push(['bad', say('spots', { n: design.spots })]);
    if (design.clear && filled(design) < .8) all.push(['bad', say('margins', { width: Math.round(design.artwork.width / design.width * 100), height: Math.round(design.artwork.height / design.height * 100) })]);
    return all;
  }

  function site(name, verdict, good) {
    const box = element('div', '', good ? 'good' : 'not');
    box.append(element('dt', name), element('dd', verdict));
    return box;
  }

  // The products of one verdict, those of a group on one line.
  function products(title, all) {
    const box = element('div');
    box.append(element('h3', title));
    const lines = element('ul');
    for (const { name, width, height } of all) {
      const line = element('li', name);
      line.append(' ', element('span', measure({ width, height })));
      lines.append(line);
    }
    box.append(lines);
    return box;
  }

  function reason({ code, kind }) {
    if (code === 'damaged' && kind === 'heic') return say('heic');
    if (code === 'damaged') return say('damaged', { kind: kind.toUpperCase() });
    return say(WORDS[code] ? code : 'failed');
  }

  function makeRow(item) {
    item.row = element('li', '', 'waiting');
    item.shown = element('span', '', 'pic-shown');
    item.about = element('div', '', 'pic-about');
    item.about.append(element('strong', item.file.name), element('p', say('waiting')));
    item.row.append(item.shown, item.about);
    return item.row;
  }

  function showItem(item) {
    const { design, about, row, shown, file } = item;
    row.className = item.state;
    if (item.state === 'failed') {
      about.replaceChildren(element('strong', file.name), element('p', reason(item.error)));
      list.prepend(row);
      return;
    }
    const { fit, small } = redbubble(design.width, design.height), wrong = refused(design) || over(item), tee = teepublic({ ...design, artwork: design.artwork || design });
    const facts = [measure(design), !design.unseen && say(design.clear ? 'transparent' : 'solid'), design.clear && filled(design) < .995 && say('artwork', { size: measure(design.artwork) })].filter(Boolean);
    const said = notes(item), hints = element('ul', '', 'size-notes');
    for (const [kind, text] of said) hints.append(element('li', text, kind));
    about.replaceChildren(element('strong', file.name), element('p', facts.join(' · ')), ...said.length ? [hints] : []);

    const sites = element('dl', '', 'size-sites');
    sites.append(site('Redbubble', wrong ? say('refused') : say('sizes', { fit: fit.length, all: PRODUCTS.length }), !wrong && fit.length >= PRODUCTS.length * .8),
      site('TeePublic', say(`tee-${tee}`), tee === 'some' || tee === 'every'));
    row.append(sites);
    if (!wrong) {
      const more = element('details', '', 'size-more');
      more.append(element('summary', small.length ? say('tooSmall', { n: small.length }) : say('allFit')));
      const both = element('div', '', 'size-lists');
      if (small.length) both.append(products(say('smallFor'), small));
      if (fit.length) both.append(products(say('fitFor'), fit));
      more.append(both);
      row.append(more);
    }
    if (design.preview) {
      const canvas = Object.assign(document.createElement('canvas'), { width: design.preview.width, height: design.preview.height });
      canvas.getContext('2d').drawImage(design.preview, 0, 0);
      design.preview.close();
      design.preview = null;
      shown.replaceChildren(canvas);
    }
    row.classList.toggle('look', said.some(([kind]) => kind === 'bad'));
  }

  // ---- the state of the whole list ------------------------------------------------------------------------------------------------
  const ready = () => items.filter(item => item.state === 'done');
  let was = '';
  function showProgress() {
    const left = items.filter(item => item.state === 'waiting').length, good = ready(), bad = items.length - left - good.length, look = good.filter(item => item.row.classList.contains('look')).length;
    panel.hidden = !items.length;
    choose.textContent = say(items.length ? 'more' : 'choose');
    choose.classList.toggle('btn-primary', !items.length);
    const text = !items.length ? '' : left ? say(stopped ? 'stopped' : 'working', { done: items.length - left, all: items.length })
      : [say('checked', { n: good.length }), look && say('look', { n: look }), bad && say('bad', { n: bad })].filter(Boolean).join(' · ');
    status.textContent = text;
    // A screen reader hears the start and the end, not every design.
    const state = !items.length ? '' : left && !stopped ? 'working' : text;
    if (state !== was) { was = state; spoken.textContent = state === 'working' ? say('begun', { n: items.length }) : text; }
    stop.hidden = !left;
    stop.textContent = say(stopped ? 'resume' : 'stop');
    copies.hidden = !good.length || left > 0;
    make.textContent = making ? say('stop') : say(good.length > 1 ? 'makeAll' : 'makeOne');
  }

  // ---- larger copies ------------------------------------------------------------------------------------------------------------------
  const target = () => { const [width, height] = TARGETS[size.value]; return { width, height }; };
  // A PNG that is large enough already, with its artwork filling it, goes out as it came.
  const enough = ({ kind, width, height, ...design }, want) => kind === 'png' && width >= want.width && height >= want.height && (!design.clear || filled({ width, height, ...design }) >= .8);

  function hand(blob, as) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = as;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  const tell = (text, kind = '') => { const line = element('p', text, kind); done.append(line); return line; };

  async function makeCopies() {
    const own = making = {}, want = target(), files = [], soft = [], failed = [];
    const from = ready().filter(item => !item.design.unseen);
    size.disabled = true;
    showProgress();
    for (const item of from) {
      done.replaceChildren();
      tell(say('making', { done: files.length + failed.length + 1, all: from.length }));
      if (enough(item.design, want) && Math.max(item.design.width, item.design.height) <= LIMITS.side) {
        const bytes = new Uint8Array(await item.file.arrayBuffer().catch(() => new ArrayBuffer(0)));
        if (bytes.length) files.push({ item, blob: item.file, crc: PictureCore.crc32(bytes) }); else failed.push(item);
      } else {
        const { preview, ...design } = item.design, { result, error } = await ask('make', item.file, { design, target: want });
        if (result) files.push({ item, ...result }); else { console.warn(item.file.name, error); failed.push(item); }
        if (result?.scale > 2) soft.push(`${item.file.name} (${say('times', { times: Math.round(result.scale * 10) / 10 })})`);
      }
      if (making !== own) break;
    }
    const whole = making === own;
    if (whole) making = null;
    size.disabled = false;
    done.replaceChildren();
    showProgress();
    if (!whole || !files.length) { if (whole) tell(say('noCopies'), 'bad'); return; }

    ZipOut.names(files.map(({ item }) => item.file), 'png', say('file')).forEach((name, i) => { files[i].name = name; });
    let blob = files[0].blob, as = files[0].name;
    if (files.length > 1) {
      if (!ZipOut.fits(files)) { tell(say('tooMuch'), 'bad'); return; }
      blob = ZipOut.zip(files);
      as = `designs-${want.width}x${want.height}.zip`;
    }
    hand(blob, as);
    const line = tell(say('saved', { name: as, n: files.length })), again = element('button', say('again'), 'link-button');
    again.type = 'button';
    again.addEventListener('click', () => hand(blob, as));
    line.append(' ', again);
    if (soft.length) tell(say('soft', { names: soft.slice(0, 6).join(', ') + (soft.length > 6 ? '…' : '') }), 'note');
    if (failed.length) tell(say('notMade', { names: failed.map(item => item.file.name).join(', ') }), 'bad');
  }
  make.addEventListener('click', () => { if (making) { making = null; showProgress(); } else makeCopies(); });
  size.addEventListener('change', () => done.replaceChildren());

  // ---- the files that come in ---------------------------------------------------------------------------------------------------------------
  function add(files, note = '') {
    said.textContent = note;
    if (!files.length) return;
    making = null;
    done.replaceChildren();
    const fresh = files.map(file => ({ file, state: 'waiting' }));
    items.push(...fresh);
    list.append(...fresh.map(makeRow));
    stopped = false;
    showProgress();
    run();
    if (matchMedia('(max-width: 860px)').matches) panel.scrollIntoView({ block: 'nearest' });
  }

  // Of a folder only the pictures are taken, by their first bytes; a file given by itself is always shown.
  async function picturesOf(files) {
    const kinds = await Promise.all(files.map(async file => PictureCore.kind(new Uint8Array(await file.slice(0, 1024).arrayBuffer().catch(() => new ArrayBuffer(0))))));
    const pictures = files.filter((_, i) => kinds[i] && kinds[i] !== 'ico'), missed = files.filter((file, i) => !kinds[i] && !/^\.|^(?:thumbs\.db|desktop\.ini)$/i.test(file.name)).length;
    add(pictures, !pictures.length ? say('noPictures') : missed ? say('missed', { n: missed }) : '');
  }
  async function unfold(entries) {
    said.textContent = say('reading');
    const read = async entry => {
      if (!entry.isDirectory) return [await new Promise((resolve, reject) => entry.file(resolve, reject))];
      const reader = entry.createReader(), files = [];
      // A browser gives the content in parts, the last of them empty.
      for (let part; (part = await new Promise((resolve, reject) => reader.readEntries(resolve, reject))).length;) files.push(...await Promise.all(part.map(safely)));
      return files.flat();
    };
    const safely = entry => read(entry).catch(error => { console.warn(error); return []; });
    picturesOf((await Promise.all(entries.map(safely))).flat());
  }

  choose.addEventListener('click', () => input.click());
  folder.addEventListener('click', () => folderInput.click());
  input.addEventListener('change', () => { const chosen = [...input.files]; input.value = ''; add(chosen); });
  folderInput.addEventListener('change', () => { const chosen = [...folderInput.files]; folderInput.value = ''; picturesOf(chosen); });

  // Files may be dropped anywhere: a miss would otherwise make the browser leave the page for the file.
  const brings = event => [...event.dataTransfer?.types || []].includes('Files');
  let above = 0;
  const mark = by => { above = Math.max(0, above + by); drop.classList.toggle('over', above > 0); };
  addEventListener('dragenter', event => { if (brings(event)) mark(1); });
  addEventListener('dragleave', event => { if (brings(event)) mark(-1); });
  addEventListener('dragover', event => { if (brings(event)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } });
  addEventListener('drop', event => {
    if (!brings(event)) return;
    event.preventDefault();
    above = 0;
    mark(0);
    const entries = [...event.dataTransfer.items || []].filter(item => item.kind === 'file').map(item => item.webkitGetAsEntry?.());
    if (entries.some(entry => entry?.isDirectory) && entries.every(Boolean)) unfold(entries);
    else add([...event.dataTransfer.files]);
  });
  addEventListener('paste', event => {
    const files = [...event.clipboardData?.files || []];
    if (files.length) { event.preventDefault(); add(files); }
  });

  stop.addEventListener('click', () => { stopped = !stopped; showProgress(); run(); });
  clear.addEventListener('click', () => {
    items = [];
    making = null;
    list.replaceChildren();
    done.replaceChildren();
    said.textContent = '';
    stopped = false;
    showProgress();
    choose.focus({ preventScroll: true });
  });

  TARGETS.forEach(([width, height], i) => {
    const every = width >= TEEPUBLIC.every[0] && height >= TEEPUBLIC.every[1], fit = redbubble(width, height).fit.length;
    size.append(new Option(say(every ? 'targetEvery' : 'target', { size: measure({ width, height }), fit, all: PRODUCTS.length }), i, i === 1, i === 1));
  });
  for (const control of [choose, folder, size, make]) control.disabled = false;
})();
