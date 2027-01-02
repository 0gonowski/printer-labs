/*
 * The files of the Markdown to Word converter (markdown-to-word-converter.html and its versions in other languages):
 * opens .md and .txt files that were chosen or dropped, reads their encoding, keeps one text per file while the page is
 * open, and puts the pictures that were opened with them into the document. A picture on the web is never fetched. The
 * files are read by the browser and stay in the page. converter.js, loaded after this file, calls start().
 */
window.OpenFiles = (() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const DS = window.DocShift;
  const LARGEST = 5 * 1024 * 1024;
  const PICTURE = /\.(?:png|jpe?g|gif|webp|svg|bmp|avif)$/i;
  const PICTURE_SIZE = { maxSide: 2400, maxBytes: 3 * 1024 * 1024 };
  const list = $('files'), input = $('file'), drop = $('drop'), all = $('all'), breaks = $('breaks'), said = $('files-said');

  let page = null;             // what converter.js gives start(): { box, say, show, refresh, saveAs, finish }
  let files = [], current = -1; // [{ name, text }]; the text of the current one is in the box
  let pictures = new Map();    // the file name of a picture, as key() writes it → File
  // Small letters, and é, ế or が as one character: in names from a Mac the accents are often characters of their own.
  const key = name => name.normalize('NFC').toLowerCase();

  // ---- reading a file ----------------------------------------------------------------------------------------------
  // The encoding of a text without a mark at its start: UTF-8, or else what older programs write in the page's language.
  const OLDER = { ja: 'shift_jis', ko: 'euc-kr', 'zh-TW': 'big5' };
  // null for a file that is no text, such as a .docx.
  function decode(bytes) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
    if (/^(?:PK\x03\x04|%PDF|\{\\rtf|\xd0\xcf\x11\xe0)/.test(String.fromCharCode(...bytes.subarray(0, 5)))) return null;
    const zeros = [0, 0];
    bytes.subarray(0, 4000).forEach((byte, i) => { if (!byte) zeros[i % 2]++; });
    if (zeros[0] || zeros[1]) return zeros[0] && zeros[1] ? null : new TextDecoder(zeros[1] ? 'utf-16le' : 'utf-16be').decode(bytes);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return new TextDecoder(OLDER[document.documentElement.lang] || 'windows-1252').decode(bytes);
    }
  }

  const keep = () => { if (files[current]) files[current].text = page.box.value; };
  // Notion adds 32 characters of its own to the name of every page it exports.
  const nameOf = file => file.name.replace(/\.[^.]+$/, '').replace(/ [0-9a-f]{32}$/, '');

  async function add(chosen) {
    const problems = [], opened = [];
    let found = false;
    for (const file of chosen) {
      if (/^image\//.test(file.type) || PICTURE.test(file.name)) { pictures.set(key(file.name), file); found = true; continue; }
      if (file.size > LARGEST) { problems.push(page.say('large', { name: file.name })); continue; }
      let text = null;
      try { text = decode(new Uint8Array(await file.arrayBuffer())); } catch { /* a folder, or a file that is gone */ }
      if (text === null) problems.push(page.say('notText', { name: file.name }));
      else opened.push({ name: file.name, text });
    }
    said.textContent = problems.join(' ');
    if (opened.length) {
      const before = take();
      // A file opened again takes the place of its older self.
      for (const file of opened) {
        const at = files.findIndex(f => f.name === file.name);
        if (at < 0) files.push(file); else files[at] = file;
      }
      current = files.indexOf(opened[0]);
      page.show(files[current].text, before.files.length ? null : before);
    } else if (found) page.refresh();
    draw();
  }

  // ---- the row of files --------------------------------------------------------------------------------------------
  function draw() {
    list.replaceChildren(...files.map((file, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'mini';
      button.textContent = file.name;
      button.setAttribute('aria-pressed', String(i === current));
      button.addEventListener('click', () => {
        if (i === current) return;
        keep();
        current = i;
        page.show(files[i].text, null);
        draw();
        list.children[i].focus();
      });
      return button;
    }));
    list.hidden = !files.length;
    all.hidden = files.length < 2;
    all.textContent = page.say('all', { n: files.length });
  }

  // One Word file after another. A browser asks once whether the page may save several files.
  async function saveAll() {
    if (all.getAttribute('aria-busy')) return;
    all.setAttribute('aria-busy', 'true');
    keep();
    const failed = [], batch = [...files];
    try {
      for (const [i, file] of batch.entries()) {
        all.textContent = page.say('makingAll', { i: i + 1, n: batch.length });
        try { await page.saveAs(file.text, nameOf(file)); } catch (error) { console.error(error); failed.push(file.name); }
        await new Promise(resolve => setTimeout(resolve, 250));
      }
    } finally {
      all.removeAttribute('aria-busy');
      draw();
    }
    const saved = batch.length - failed.length;
    page.finish([saved && page.say('savedAll', { n: saved }), failed.length && page.say('notSaved', { names: failed.join(', ') })].filter(Boolean).join(' '), saved > 0);
  }

  // ---- pictures ------------------------------------------------------------------------------------------------------
  const lastPart = address => { let s = address.split(/[?#]/)[0]; try { s = decodeURIComponent(s); } catch { /* not encoded */ } return s.split(/[\\/]/).pop(); };
  // How one text is to be read. used: the pictures it shows, each with an address of its own, which the engine looks up
  // in the result of load(); missing: names of pictures that were not opened; web: how many lie on the web.
  function reading() {
    const how = { breaks: breaks.checked, used: [], missing: new Set(), web: 0 };
    how.image = img => {
      const src = (img.getAttribute('src') || '').trim(), doc = img.ownerDocument;
      // Obsidian writes the width behind the picture's name: ![boat|300](boat.png)
      const [, alt, size] = /^(.*?)(?:\|(\d+)(?:x\d+)?)?$/s.exec(img.getAttribute('alt') || '');
      if (size) img.setAttribute('alt', alt);
      const width = parseInt(img.getAttribute('width') || size, 10) || 0;
      if (/^(?:https?:)?\/\//i.test(src)) {
        how.web++;
        if (img.closest('a[href]')) return null;
        const link = doc.createElement('a'), name = link.appendChild(doc.createElement('em'));
        link.href = src.replace(/^\/\//, 'https://');
        name.textContent = `[${alt || lastPart(src) || page.say('picture')}]`;
        return link;
      }
      // The small icon of a Notion callout.
      if (/^\/icons\/[\w-]+\.svg/.test(src)) return doc.createTextNode('');
      const data = /^data:image\/[\w+.-]+;base64,/i.test(src), name = lastPart(src), file = !data && pictures.get(key(name));
      if (!data && !file) {
        if (name && !/^[a-z]+:/i.test(src)) {
          how.missing.add(name);
          if (!alt) img.setAttribute('alt', name);
        }
        return null;
      }
      const address = `asset:${how.used.push({ from: data ? src : file, width, alt })}`;
      for (const { name } of [...img.attributes]) img.removeAttribute(name);
      img.setAttribute('src', address);
      if (alt) img.setAttribute('alt', alt);
      return img;
    };
    return how;
  }

  const ready = new Map(); // File or data: address → the picture as the engine takes it
  async function load(how) {
    const images = new Map();
    for (const [i, { from, width }] of how.used.entries()) {
      if (!ready.has(from)) {
        let picture = { error: 'not_image' };
        try {
          const bytes = typeof from === 'string' ? DS.images.dataUrlBytes(from.replace(/\s+/g, '')) : new Uint8Array(await from.arrayBuffer());
          picture = await DS.images.prepare(bytes, PICTURE_SIZE);
        } catch { /* it keeps its name in the document */ }
        ready.set(from, picture);
      }
      const picture = ready.get(from);
      if (!picture.data) continue;
      images.set(`asset:${i + 1}`, width ? { ...picture, width, height: Math.max(1, Math.round(picture.height * width / picture.width)) } : picture);
    }
    return images;
  }

  // ---- the start -------------------------------------------------------------------------------------------------------
  // What Clear takes away and Undo gives back.
  function take() { keep(); return { text: page.box.value, files: files.map(file => ({ ...file })), current, pictures }; }
  function give(state) {
    files = state.files || [];
    current = files.length ? state.current : -1;
    pictures = state.pictures || new Map();
    said.textContent = '';
    draw();
  }

  function start(given) {
    page = given;
    // A phone knows .md files by no type of their own and would grey them out.
    if (matchMedia('(pointer: coarse)').matches) input.removeAttribute('accept');
    $('choose').addEventListener('click', () => input.click());
    input.addEventListener('change', () => { const chosen = [...input.files]; input.value = ''; add(chosen); });
    breaks.addEventListener('change', page.refresh);
    all.addEventListener('click', saveAll);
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
      add([...event.dataTransfer.files]);
    });
    for (const control of [$('choose'), breaks, all]) control.disabled = false;
    draw();
  }

  // decode is used by the converter of Markdown tables to Excel too.
  return { start, reading, load, take, give, decode, count: () => files.length, name: () => (files[current] ? nameOf(files[current]) : '') };
})();
