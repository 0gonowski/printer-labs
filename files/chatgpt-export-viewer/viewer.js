/*
 * The ChatGPT export viewer (chatgpt-export-viewer.html and its versions in other languages): the list of chats, the chat
 * that is open, and saving. The files are read by core.js in a worker; a chat is shown and turned into a Word file by the
 * engine of the DocShift extension, as in the site's converters. What stands in a chat is a stranger's text: it goes through
 * the engine's allowlist, HTML in it is shown as text, and nothing in it is loaded or run. The words shown are in the page
 * itself, in #conv-words.
 */
(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const WORDS = JSON.parse($('conv-words').textContent), LANG = document.documentElement.lang;
  const say = (key, values = {}) => {
    const word = typeof WORDS[key] === 'string' ? WORDS[key] : WORDS[key][values.n === 1 ? 'one' : 'other'];
    return word.replace(/\{(\w+)\}/g, (all, name) => (typeof values[name] === 'number' ? values[name].toLocaleString(LANG) : values[name] ?? all));
  };
  const element = (tag, text, className) => { const e = document.createElement(tag); if (text) e.textContent = text; if (className) e.className = className; return e; };
  const pause = () => new Promise(resolve => setTimeout(resolve));
  const HERE = document.currentScript.src.replace(/[^/]*$/, ''), VERSION = new URL(document.currentScript.src).search;
  const ENGINE = new URL('../latex-to-word-equation-converter/', HERE).href;
  window.XP = { t: (key, instead) => WORDS.engine[key] || instead }; // the engine asks the extension's word list
  const DS = window.DocShift, esc = DS.normalize.escHtml;
  const date = (ms, style = 'medium') => (ms ? new Date(ms).toLocaleDateString(LANG, { dateStyle: style }) : '');
  document.head.append(element('style', DS.formats.MATH_CSS));

  // HTML in an answer is shown as it was written, as ChatGPT does, except for a few plain tags.
  window.marked.use({ renderer: { html({ text, block }) {
    const shown = text.split(/(<\/?(?:br|sup|sub|b|strong|i|em|u|s|del|kbd|mark)\s*\/?>)/i).map((piece, i) => (i % 2 ? piece : esc(piece))).join('');
    return block ? `<p>${shown.trim().replace(/\n/g, '<br>')}</p>` : shown;
  } } });

  // ---- the worker -----------------------------------------------------------------------------------------------------
  // It starts from a script made here, not from its own address: only so it takes over this page's security policy, which
  // forbids every connection. If it does not start, the same scripts run in the page.
  const CORE = [`${ENGINE}math.js`, ...['adapter-chatgpt.js', 'zip.js', 'read-export.js', 'write-markdown.js', 'core.js'].map(name => HERE + name)].map(url => url + VERSION);
  let core = null, asked = 0;
  const waiting = new Map();
  const load = url => new Promise((resolve, reject) => { const s = element('script'); s.src = url; s.onload = resolve; s.onerror = () => { s.remove(); reject(new Error(url)); }; document.head.append(s); });
  function start() {
    core ||= new Promise((resolve, reject) => {
      const instead = async () => {
        try { for (const url of CORE.slice(1)) await load(url); resolve((job, data, report) => window.ExportCore.handle(job, data, report)); } catch (error) { core = null; reject(Object.assign(error, { code: 'offline' })); }
      };
      let worker;
      try { worker = new Worker(URL.createObjectURL(new Blob([`importScripts(${CORE.map(url => JSON.stringify(url)).join(',')})`], { type: 'text/javascript' }))); } catch { instead(); return; }
      let ready = false;
      worker.onerror = event => { event.preventDefault(); if (!ready) { ready = true; worker.terminate(); instead(); } };
      worker.onmessage = ({ data }) => {
        if (data.ready) {
          ready = true;
          resolve((job, given, report) => new Promise((done, failed) => { waiting.set(++asked, { done, failed, report }); worker.postMessage({ id: asked, job, data: given }); }));
          return;
        }
        const call = waiting.get(data.id);
        if (data.progress) { call.report?.(data.progress); return; }
        waiting.delete(data.id);
        if (data.error) { if (data.error !== 'closed') console.error(data.detail); call.failed(Object.assign(new Error(data.error), { code: data.error })); } else call.done(data.result);
      };
    });
    return core;
  }
  const call = async (job, data, report) => (await start())(job, data, report);

  // ---- opening --------------------------------------------------------------------------------------------------------
  const drop = $('drop'), said = $('files-said'), bar = $('progress');
  let chats = [], open = null, busy = false, queue = [];

  const line = (text, className) => { const p = element('p', '', className); text.split('`').forEach((part, i) => p.append(i % 2 ? element('code', part) : part)); return p; };
  const short = names => names.slice(0, 4).map(name => `\`${name}\``).join(', ') + (names.length > 4 ? ' …' : '');
  const noteOf = ({ code, name, names, by, n }) => say(WORDS[`note_${code}`] ? `note_${code}` : 'note_damaged', { name: name ? `\`${name.replace(/`/g, '')}\`` : '', names: names && short(names), by, n });

  async function openFiles(given) {
    if (!given.length) return;
    if (busy) { queue.push(given); return; } // opened after the ones that are being read
    busy = true;
    drop.setAttribute('aria-busy', 'true');
    said.replaceChildren(line(say('reading')));
    bar.hidden = false; bar.removeAttribute('value');
    try {
      const result = await call('open', { files: given, words: WORDS.file }, ({ done, total, chats: n }) => {
        if (total) { bar.max = total; bar.value = done; }
        said.replaceChildren(line(say('readingChats', { n })));
      });
      chats = result.chats;
      const lines = [];
      if (chats.length) lines.push(line(say('opened', { n: chats.length })));
      if (result.empty) lines.push(line(say('empty', { n: result.empty })));
      lines.push(...result.notes.map(note => line(noteOf(note), /^(?:unread|broken|missing)$/.test(note.code) ? 'note' : 'bad')));
      if (!lines.length) lines.push(line(say('note_noChats', { name: `\`${given[0].file.name}\`` }), 'bad'));
      said.replaceChildren(...lines);
      const first = $('viewer').hidden;
      showAll();
      if (find.value.trim()) search();
      if (first && chats.length) drop.scrollIntoView({ block: 'start' });
    } catch (error) {
      if (error.code === 'closed') said.replaceChildren();
      else { console.error(error); said.replaceChildren(line(noteOf({ code: error.code || 'damaged', name: given[0].file.name }), 'bad')); }
    } finally { busy = false; bar.hidden = true; drop.removeAttribute('aria-busy'); }
    if (queue.length) await openFiles(queue.shift());
  }

  // The files of a dropped folder, however deep. Safari on a Mac unpacks a ZIP by itself, so many people have a folder.
  async function inside(entry) {
    if (entry.isFile) return [{ file: await new Promise((resolve, reject) => entry.file(resolve, reject)), path: entry.fullPath.replace(/^\//, '') }];
    const reader = entry.createReader(), found = [];
    for (;;) {
      const some = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      if (!some.length) return found;
      for (const child of some) found.push(...await inside(child));
    }
  }
  async function dropped(data) {
    const entries = [...data.items].filter(item => item.kind === 'file').map(item => item.webkitGetAsEntry?.()), plain = [...data.files].map(file => ({ file }));
    if (!entries.some(entry => entry?.isDirectory)) return plain;
    return (await Promise.all(entries.filter(Boolean).map(async entry => (entry.isDirectory ? inside(entry) : (await inside(entry)).map(({ file }) => ({ file })))))).flat();
  }

  // ---- the list ---------------------------------------------------------------------------------------------------------
  const list = $('list'), find = $('find'), group = $('group'), sort = $('sort'), every = $('every'), saveMany = $('save-many');
  const STEP = 100;
  let view = [], places = new Map(), found = null, chosen = new Set(), drawn = 0;

  const year = chat => (chat.created ? String(new Date(chat.created).getFullYear()) : '');
  const titleOf = chat => chat.title || say('untitled');
  // Years, projects and the archive. An export has only a project's id, so a project is named by its newest chat.
  function groups() {
    const count = of => { const all = new Map(); for (const chat of chats) { const key = of(chat); if (key) all.set(key, [...all.get(key) || [], chat]); } return all; };
    const options = [new Option(say('groupAll', { n: chats.length }), '')];
    for (const [key, all] of [...count(year)].sort().reverse()) options.push(new Option(`${key} (${all.length.toLocaleString(LANG)})`, `year:${key}`));
    for (const [key, all] of count(chat => chat.project)) options.push(new Option(say('groupProject', { n: all.length, title: titleOf(all.reduce((a, b) => (b.updated > a.updated ? b : a))).slice(0, 40) }), `project:${key}`));
    const archived = chats.filter(chat => chat.archived).length;
    if (archived) options.push(new Option(say('groupArchived', { n: archived }), 'archived:'));
    const before = group.value;
    group.replaceChildren(...options);
    if (options.some(option => option.value === before)) group.value = before;
  }

  function showAll() {
    const some = chats.length > 0;
    $('viewer').hidden = !some; $('close').hidden = !some;
    drop.classList.toggle('small', some);
    if (some && document.activeElement === $('example')) $('choose').focus();
    $('example').hidden = some;
    if (!some) return;
    chosen = new Set([...chosen].filter(key => chats.some(chat => chat.key === key)));
    groups();
    const sum = key => chats.reduce((n, chat) => n + chat[key], 0);
    for (const key of ['others', 'steps']) $(`${key}-row`).hidden = !sum(key);
    $('options').hidden = !sum('others') && !sum('steps');
    $('things-row').hidden = !sum('kept');
    showList();
    show((chats.find(chat => chat.key === open?.key) || view[0])?.key);
  }

  const ORDER = { newest: (a, b) => b.updated - a.updated || b.created - a.created, oldest: (a, b) => a.created - b.created, title: (a, b) => titleOf(a).localeCompare(titleOf(b), LANG, { numeric: true }), longest: (a, b) => b.count - a.count };
  function showList() {
    const [kind, value] = group.value.split(/:(.*)/);
    view = chats.filter(chat => (!found || found.has(chat.key)) && (!kind || (kind === 'archived' ? chat.archived : (kind === 'year' ? year(chat) : chat.project) === value))).sort(ORDER[sort.value]);
    drawn = 0;
    list.replaceChildren();
    list.scrollTop = 0;
    more();
    $('none').hidden = view.length > 0;
    $('found').textContent = found ? say('found', { n: view.length }) : '';
    count();
  }
  function more() {
    for (const chat of view.slice(drawn, drawn + STEP)) {
      const item = element('li'), box = element('input'), button = element('button', '', 'chat'), place = found?.get(chat.key);
      box.type = 'checkbox'; box.checked = chosen.has(chat.key); box.setAttribute('aria-label', say('choose', { title: titleOf(chat) }));
      box.addEventListener('change', () => { if (box.checked) chosen.add(chat.key); else chosen.delete(chat.key); count(); });
      button.type = 'button'; button.dataset.key = chat.key;
      if (chat.key === open?.key) button.setAttribute('aria-current', 'true');
      button.dir = 'auto';
      button.append(element('strong', titleOf(chat)), element('span', [date(chat.created), say('messages', { n: chat.count })].filter(Boolean).join(' · ')));
      if (place) { const span = element('span', '', 'place'); span.append(place.text[0], element('mark', place.text[1]), place.text[2]); button.append(span); }
      button.addEventListener('click', () => { show(chat.key); if (matchMedia('(max-width: 860px)').matches) $('chat').scrollIntoView({ block: 'start' }); });
      item.append(box, button);
      list.append(item);
    }
    drawn = Math.min(view.length, drawn + STEP);
  }
  list.addEventListener('scroll', () => { if (drawn < view.length && list.scrollTop + list.clientHeight > list.scrollHeight - 600) more(); });

  // Which chats the button under the list saves: the ticked ones, or else all that the list shows.
  const picked = () => (chosen.size ? chats.filter(chat => chosen.has(chat.key)) : view);
  function count() {
    const ticked = view.filter(chat => chosen.has(chat.key)).length;
    every.checked = ticked > 0 && ticked === view.length; every.indeterminate = ticked > 0 && ticked < view.length;
    $('every-label').textContent = chosen.size ? say('chosen', { n: chosen.size }) : say('chooseAll', { n: view.length });
    saveMany.textContent = say(chosen.size ? 'saveChosen' : view.length === chats.length ? 'saveAll' : 'saveShown', { n: picked().length });
    saveMany.disabled = !picked().length;
  }
  every.addEventListener('change', () => { for (const chat of view) if (every.checked) chosen.add(chat.key); else chosen.delete(chat.key); list.querySelectorAll('input').forEach(box => { box.checked = every.checked; }); count(); });
  group.addEventListener('change', showList);
  sort.addEventListener('change', showList);

  let typing = 0;
  async function search() {
    const text = find.value.trim();
    if (!text) { found = null; showList(); return; }
    const result = await call('search', { text, steps: $('steps').checked });
    if (!result || find.value.trim() !== text) return; // another search has started
    found = new Map(result.map(({ key, place }) => [key, place]));
    showList();
  }
  find.addEventListener('input', () => { clearTimeout(typing); $('found').textContent = ''; typing = setTimeout(search, 250); });

  // ---- a chat -------------------------------------------------------------------------------------------------------------
  const preview = $('preview'), options = () => ({ steps: $('steps').checked, others: $('others').checked, things: $('things').checked });
  const note = text => `<p><em>[${esc(text)}]</em></p>`;

  // A message of the reader as the engine takes it. A picture gets the address "asset:<id>", which is filled in later.
  function forEngine({ role, parts, sources }, { steps }, kept) {
    const out = [];
    for (const part of parts) {
      if (part.step) {
        if (!steps) continue;
        const label = `<p><em>${esc(WORDS.file.kinds[part.kind])}${part.name ? ` (${esc(part.name)})` : ''}</em></p>`;
        out.push({ html: `<blockquote>${label}${part.code === undefined ? DS.math.markdownToHtml(part.markdown) : `<pre><code class="language-${esc(part.language)}">${esc(part.code)}</code></pre>`}</blockquote>` });
      } else if (part.code !== undefined) out.push({ artifact: { kind: 'code', language: part.language, content: part.code } });
      else if (part.canvas) out.push({ artifact: { ...part.canvas, title: [part.canvas.title, part.canvas.change && WORDS.file[part.canvas.change]].filter(Boolean).join(', ') } });
      else if (part.picture || part.file || part.voice) {
        const { id, name, alt } = part.picture || part.file || part.voice, called = kept[id] || name || alt;
        if (part.picture && id in kept) out.push({ image: { src: `asset:${id}`, alt: called } });
        else out.push({ html: note(part.voice ? WORDS.file.voice : `${WORDS.file[part.picture ? 'picture' : 'file']}${called ? `: ${called}` : ''}`) });
      } else out.push(part);
    }
    return out.length ? DS.normalize.toMessage({ role, parts: out, sources }) : null;
  }

  // Pictures on the web are not fetched: each becomes a link.
  function withoutWeb(html) {
    if (!html.includes('<img')) return html;
    const page = document.createElement('template');
    page.innerHTML = html;
    page.content.querySelectorAll('img').forEach(img => {
      const src = img.getAttribute('src');
      if (/^(?:asset|data):/.test(src)) return;
      const link = page.content.ownerDocument.createElement('a');
      if (/^https?:/.test(src)) link.setAttribute('href', src);
      link.textContent = `[${img.alt || WORDS.file.picture}]`;
      img.replaceWith(link);
    });
    return page.innerHTML;
  }

  // The messages of a chat, and the other versions if they are wanted, as clean HTML: [{ role, html, heading }].
  function pages(chat, wanted) {
    const make = message => {
      let made;
      // A text the Markdown reader cannot take, such as one nested thousands of levels deep, is shown as it stands.
      try { made = forEngine(message, wanted, chat.kept); } catch { made = forEngine({ ...message, parts: message.parts.map(({ markdown, ...part }) => (markdown === undefined ? part : { ...part, code: markdown, language: '' })) }, wanted, chat.kept); }
      return made && { role: made.role, html: withoutWeb(made.html) };
    };
    const main = chat.messages.map((message, n) => () => ({ ...make(message), n })), others = [];
    let n = chat.messages.length;
    const label = ({ of, to }) => WORDS.file.versions[of && to ? of : 'loose'].replace('{text}', () => to);
    if (wanted.others) for (const other of chat.others) other.messages.forEach((message, i) => { const own = n++; others.push(() => ({ ...make(message), n: own, label: i ? '' : label(other) })); });
    return { main, others };
  }

  let run = 0, addresses = [];
  const pictures = new Map(); // id -> { address } or null, for the chat that is open
  async function show(key) {
    const mine = ++run;
    if (!key) return;
    const chat = await call('chat', { key });
    if (mine !== run || !chat) return;
    open = chat;
    list.querySelectorAll('.chat').forEach(button => { if (button.dataset.key === key) button.setAttribute('aria-current', 'true'); else button.removeAttribute('aria-current'); });
    $('chat-title').textContent = titleOf(chat);
    const told = [];
    if (chat.created) told.push(date(chat.created, 'long'));
    if (chat.model) told.push(chat.model);
    if (chat.gpt) told.push(say('withGpt'));
    if (chat.project) told.push(say('inProject'));
    if (chat.archived) told.push(say('archived'));
    $('chat-meta').textContent = told.join(' · ');
    $('conv-done').replaceChildren();
    await draw(chat);
  }

  async function picture(id) {
    if (pictures.has(id)) return pictures.get(id);
    const file = await call('file', { id }), bytes = file?.blob && new Uint8Array(await file.blob.arrayBuffer());
    const type = bytes && DS.images.sniff(bytes), result = type ? { address: URL.createObjectURL(new Blob([bytes], { type })), bytes } : null;
    if (result) addresses.push(result.address);
    pictures.set(id, result);
    return result;
  }

  const observer = new IntersectionObserver(entries => entries.forEach(async ({ isIntersecting, target }) => {
    if (!isIntersecting) return;
    observer.unobserve(target);
    const got = await picture(target.dataset.id);
    if (got) target.src = got.address; else target.replaceWith(element('em', `[${say('lostPicture')}]`));
  }), { root: preview, rootMargin: '800px' });

  // A chat can have thousands of messages, so only some are drawn: from the start, or around the place a search found, and
  // more on the way down and up.
  const BATCH = 20;
  let all = [], first = 0, next = 0;
  async function draw(chat) {
    const mine = ++run, wanted = options(), { main, others } = pages(chat, wanted); // a number of its own stops what still draws the chat before
    addresses.forEach(address => URL.revokeObjectURL(address));
    addresses = []; pictures.clear();
    preview.replaceChildren();
    preview.scrollTop = 0;
    const info = [], versions = chat.others.flatMap(other => other.messages);
    const left = (key, n) => { if (n) info.push(say(key, { n })); };
    if (!wanted.others) left('leftOthers', versions.filter(m => m.parts.some(p => !p.step)).length);
    if (!wanted.steps) left('leftSteps', [...chat.messages, ...(wanted.others ? versions : [])].flatMap(m => m.parts).filter(p => p.step).length);
    const place = found?.get(chat.key), hidden = place?.older && !wanted.others;
    if (hidden) info.push(say('foundOlder'));
    left('leftThings', [...chat.messages, ...versions].flatMap(m => m.parts).map(p => p.picture || p.file).filter(thing => thing && !(thing.id in chat.kept)).length);
    $('conv-notes').replaceChildren(...(info.length ? [element('p', info.join(' '))] : []));
    all = [...main, ...(others.length ? [() => ({ heading: say('others') })] : []), ...others];
    const at = place && !hidden ? place.message + (place.older ? 1 : 0) : 0; // the heading of the older versions counts too
    first = next = Math.max(0, at - 3);
    await batch(mine);
    if (place && !hidden && mine === run) goTo(place);
  }

  let filling = false; // one batch at a time, or two would draw the same messages
  async function batch(mine, up) {
    filling = true;
    const drawn = document.createDocumentFragment(), from = up ? Math.max(0, first - BATCH) : next, to = up ? first : Math.min(all.length, next + BATCH);
    let last = performance.now();
    for (let i = from; i < to; i++) {
      const page = all[i]();
      if (page.role || page.heading) drawn.append(turnOf(page));
      if (performance.now() - last > 40) { await pause(); last = performance.now(); if (mine !== run) return; } // the chat drawn since then has set filling itself
    }
    filling = false;
    if (up) first = from; else next = to;
    preview.querySelectorAll(':scope > .conv-more').forEach(button => button.remove());
    const images = [...drawn.querySelectorAll('img[data-id]')], height = preview.scrollHeight, top = preview.scrollTop;
    if (up) preview.prepend(drawn); else preview.append(drawn);
    images.forEach(img => observer.observe(img));
    if (first > 0) preview.prepend(further('earlier', first, true));
    if (next < all.length) preview.append(further('further', all.length - next, false));
    if (up) preview.scrollTop = top + preview.scrollHeight - height;
  }
  function further(key, n, up) {
    const button = element('button', say(key, { n }), 'conv-more mini');
    button.type = 'button';
    button.addEventListener('click', () => { if (!filling) { preview.focus({ preventScroll: true }); batch(run, up); } }); // the button goes, the focus stays
    return button;
  }
  preview.addEventListener('scroll', () => {
    const down = next < all.length && preview.scrollTop + preview.clientHeight > preview.scrollHeight - 1200, up = first > 0 && preview.scrollTop < 600;
    if (!filling && (down || up)) batch(run, !down);
  });

  const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
  function turnOf({ role, html, heading, label, n }) {
    const turn = element('section', '', `turn ${role || ''}`);
    if (n !== undefined) turn.dataset.n = n;
    if (heading) turn.append(element('h2', heading));
    else {
      if (label) turn.append(element('p', label, 'after'));
      turn.append(element('p', WORDS.file[role], 'who'));
      const holder = element('div'), page = document.createElement('template');
      let shown = html;
      try { shown = DS.formats.withMathml(html).html; } catch (error) { console.warn(error); } // then the formulas stay LaTeX
      page.innerHTML = shown;
      // Nothing has loaded so far: the addresses are set while the page still lies in the template.
      page.content.querySelectorAll('img').forEach(img => { const id = /^asset:(.+)/.exec(img.getAttribute('src'))?.[1]; if (id) { img.removeAttribute('src'); img.dataset.id = id; } });
      page.content.querySelectorAll('a[href]').forEach(a => { a.target = '_blank'; a.rel = 'noopener noreferrer'; });
      page.content.querySelectorAll('table').forEach(table => { const frame = element('div', '', 'conv-table'); table.replaceWith(frame); frame.append(table); });
      if (RIGHT_TO_LEFT.test(html)) page.content.querySelectorAll('p, li, ul, ol, h1, h2, h3, h4, h5, h6, blockquote, table, td, th').forEach(e => { e.dir = 'auto'; });
      holder.append(page.content);
      turn.append(holder);
    }
    return turn;
  }

  // Scrolls to the message the search found and marks the word in it.
  function goTo({ text, message }) {
    const turn = preview.querySelector(`[data-n="${message}"]`);
    if (!turn) return;
    const walker = document.createTreeWalker(turn.lastElementChild, NodeFilter.SHOW_TEXT), word = text[1].toLowerCase();
    let to = turn;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.nodeValue.toLowerCase().indexOf(word);
      if (at < 0 || at + word.length > node.nodeValue.length) continue;
      to = new Range();
      to.setStart(node, at); to.setEnd(node, at + word.length);
      if (window.Highlight) CSS.highlights.set('found', new Highlight(to));
      break;
    }
    preview.scrollTop += to.getBoundingClientRect().top - preview.getBoundingClientRect().top - preview.clientHeight / 3;
  }

  // ---- saving ---------------------------------------------------------------------------------------------------------------
  function finish(text, good) {
    const done = $('conv-done');
    done.replaceChildren(element('p', text, good ? '' : 'bad'));
    if (good) done.append($('conv-next').content.cloneNode(true));
  }
  function hand(blob, name) {
    const a = element('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  const dayOf = ms => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 10);

  // One press at a time; the button that was pressed says what happens.
  async function working(button, work, tell = text => finish(text)) {
    if (button.getAttribute('aria-busy')) return;
    button.setAttribute('aria-busy', 'true');
    const label = button.textContent;
    try { await work(text => { button.textContent = text; }); } catch (error) {
      if (error.code === 'closed') return;
      console.error(error);
      tell(say(/^(?:tooMuch|tooMany|offline)$/.test(error.code) ? error.code : 'failed'));
    } finally { button.removeAttribute('aria-busy'); button.textContent = label; if (button === saveMany) count(); }
  }

  let writer = null;
  async function wordFile(chat, wanted, tell) {
    writer ||= load(`${ENGINE}docx.iife.js${VERSION}`).then(() => load(`${ENGINE}docx-out.js${VERSION}`)).catch(error => { writer = null; throw Object.assign(error, { code: 'offline' }); });
    const { main, others } = pages(chat, wanted), images = new Map(), messages = [];
    const made = [];
    for (const [i, make] of [...main, ...others].entries()) {
      const page = make();
      if (page.role) made.push({ ...page, other: i >= main.length });
      if (i % 20 === 19) await pause();
    }
    const appendix = [];
    for (const { role, html, other, label } of made) {
      for (const [, src] of html.matchAll(/<img src="((?:asset|data):[^"]*)"/g)) {
        if (images.has(src)) continue;
        tell(say('makingPictures', { n: images.size + 1 }));
        const bytes = src.startsWith('data:') ? DS.images.dataUrlBytes(src) : (await picture(src.slice(6)))?.bytes;
        const record = bytes && await DS.images.prepare(bytes, { maxSide: 2400, maxBytes: 3 * 1024 * 1024 });
        images.set(src, record?.data ? record : null);
      }
      if (!other) messages.push({ role, html });
      else appendix.push(`${label ? `<p><em>${esc(label)}</em></p>` : ''}<p><strong>${esc(WORDS.file[role])}</strong></p>${html}`);
    }
    await writer;
    tell(say('making'));
    await pause();
    const letter = /^(?:en|es|fr)$/.test(LANG) && /-(US|CA|MX)\b/.test(navigator.language);
    return DS.docx.toDocx({
      title: titleOf(chat), dateText: date(chat.created, 'long'), names: { user: WORDS.file.user, assistant: WORDS.file.assistant }, messages,
      appendix: appendix.length ? `<h2>${esc(say('others'))}</h2>${appendix.join('')}` : null,
    }, { includeTitle: true, labels: true, pageSize: letter ? 'letter' : 'a4', images });
  }

  $('word').addEventListener('click', () => open && working($('word'), async tell => {
    const chat = open, { blob, equations } = await wordFile(chat, options(), tell);
    hand(blob, `${chat.name}.docx`);
    finish(`${say('saved', { name: `${chat.name}.docx` })}${equations ? ` ${say('equations', { n: equations })}` : ''}`, true);
  }));
  $('markdown').addEventListener('click', () => open && working($('markdown'), async () => {
    const chat = open, text = await call('one', { key: chat.key, options: options() });
    hand(new Blob([text], { type: 'text/markdown' }), `${chat.name}.md`);
    finish(say('saved', { name: `${chat.name}.md` }), true);
  }));
  saveMany.addEventListener('click', () => working(saveMany, async tell => {
    const keys = picked().map(chat => chat.key);
    tell(say('making'));
    const together = $('single').checked;
    const { blob, chats: n, things, lost } = await call(together ? 'single' : 'zip', { keys, options: options() }, ({ done, total }) => tell(say('makingMany', { i: done, n: total })));
    hand(blob, `ChatGPT ${dayOf(Date.now())}.${together ? 'md' : 'zip'}`);
    $('many-done').replaceChildren(element('p', [say(together ? 'savedSingle' : 'savedMany', { n }), things && say('savedThings', { n: things }), lost && say('lostThings', { n: lost })].filter(Boolean).join(' ')));
  }, text => $('many-done').replaceChildren(element('p', text, 'bad'))));

  // ---- the controls ------------------------------------------------------------------------------------------------------------
  const readable = [$('choose'), $('choose-folder'), $('example'), $('close')];
  $('choose').addEventListener('click', () => $('file').click());
  $('choose-folder').addEventListener('click', () => $('folder').click());
  $('file').addEventListener('change', () => { openFiles([...$('file').files].map(file => ({ file }))); $('file').value = ''; });
  $('folder').addEventListener('change', () => { openFiles([...$('folder').files].map(file => ({ file, path: file.webkitRelativePath }))); $('folder').value = ''; });
  $('example').addEventListener('click', () => openFiles([{ file: new File([$('conv-example').textContent.trim()], 'conversations.json') }]));
  $('close').addEventListener('click', async () => {
    run++; open = null; found = null; chats = []; queue = []; all = []; first = next = 0; filling = false; chosen.clear(); find.value = ''; $('found').textContent = ''; group.value = '';
    await call('close');
    said.replaceChildren(); $('many-done').replaceChildren(); $('conv-done').replaceChildren(); preview.replaceChildren();
    showAll();
    $('choose').focus();
  });
  $('single').addEventListener('change', () => { $('things').disabled = $('single').checked; if ($('single').checked) $('things').checked = false; });
  for (const key of ['steps', 'others']) $(key).addEventListener('change', async () => {
    if (found) await search(); // the steps are searched only while they are shown
    if (open) draw(open);
  });

  const carries = event => [...event.dataTransfer?.types || []].includes('Files');
  let over = 0;
  document.addEventListener('dragenter', event => { if (carries(event)) { over++; drop.classList.add('over'); } });
  document.addEventListener('dragleave', event => { if (carries(event) && --over <= 0) { over = 0; drop.classList.remove('over'); } });
  document.addEventListener('dragover', event => { if (carries(event)) event.preventDefault(); });
  document.addEventListener('drop', async event => {
    over = 0; drop.classList.remove('over');
    if (!carries(event)) return;
    event.preventDefault();
    openFiles(await dropped(event.dataTransfer));
  });

  if (!('webkitdirectory' in $('folder'))) $('choose-folder').hidden = true;
  if (typeof DecompressionStream === 'undefined') { said.replaceChildren(line(say('oldBrowser'), 'bad')); return; }
  for (const control of readable) control.disabled = false;
  document.documentElement.dataset.viewer = 'ready';
})();
