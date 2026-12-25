/*
 * The part of the ChatGPT export viewer that reads the files, keeps the chats, searches them and writes Markdown. It runs
 * in a worker, so a file of several hundred megabytes does not freeze the page; the worker is started from the page's own
 * script (viewer.js) and so keeps to the page's Content-Security-Policy, which lets nothing leave. Where a browser starts no
 * such worker, the page loads the same scripts itself and calls handle() directly.
 */
(() => {
  'use strict';

  const { eachChat, insideHtml, maker, chat: readChat, fileId } = self.ReadExport;
  const { markdown, safe, namer, day } = self.WriteMarkdown;
  const pause = () => new Promise(resolve => setTimeout(resolve));

  let chats = new Map(); // key -> chat
  let files = new Map(); // id of a picture or an uploaded file -> { source, name }, where it lies and what it is called
  let numbered = new Set(); // which of the files conversations-000.json, -001.json and so on have been opened
  let searching = 0, session = 0; // "Close all chats" starts a new session, and what still runs for the old one ends
  const over = mine => { if (mine !== session) throw self.Zip.fail('closed'); };

  const fileName = path => path.replace(/^.*\//, '');
  // A name of a file with chats, also as a browser or a person renames copies: "conversations (1).json".
  const CHATS = /^conversations(?:[-_ ]?\d+)?(?: ?\(\d+\)| copy)?\.json$/i;
  // Files of the export that hold no chats, for people who open everything they find in the unpacked folder.
  const SIDE = /^(?:user|user_settings|message_feedback|shared_conversations|sectioned_conversations|group_chats|ads|export_manifest|library[-_]files|conversation_asset_file_names)\b.*\.json$/i;
  // A picture or an upload, by its name: "file-Ab3…" or "file_0000…". An upload may be a ZIP or a Word file itself.
  const isThing = path => /^file[-_][A-Za-z0-9]{16,}/.test(fileName(path));
  const visible = message => message.parts.some(part => !part.step);

  // ---- opening ------------------------------------------------------------------------------------------------------
  // given: [{ file, path }]. Every ZIP, folder and file ends up as one list of sources: { name, size, stream() }.
  async function sources(given, notes) {
    const found = [];
    const fromZip = async (blob, name, deep) => {
      const entries = await self.Zip.open(blob);
      const list = entries.map(entry => ({ name: entry.name, size: entry.size, source: entry, stream: () => self.Zip.stream(entry) }));
      if (entries.length && entries.every(entry => entry.locked)) throw self.Zip.fail('locked');
      const has = pattern => list.some(item => pattern.test(fileName(item.name)));
      // OpenAI's Privacy Portal wraps the ZIP with the chats in another one.
      const inner = list.filter(item => /\.zip$/i.test(item.name) && !isThing(item.name));
      if (inner.length && !has(CHATS) && !deep) {
        for (const item of inner) {
          try { list.push(...await fromZip(await self.Zip.whole(item.source), item.name, true)); } catch (error) { notes.push({ code: error.code || 'damaged', name: fileName(item.name) }); }
        }
      }
      return list;
    };
    for (const { file, path } of given) {
      const name = path || file.name, head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
      const begins = new TextDecoder().decode(head).replace(/^\ufeff/, '').trimStart();
      const alone = { name, size: file.size, source: file, stream: async () => file.stream(), given: true };
      if (path && !/\.(?:json|html|zip)$/i.test(name) || isThing(name)) found.push(alone); // from a folder: pictures and other files
      else if (head[0] === 0x50 && head[1] === 0x4b) {
        try { found.push({ zip: name, list: await fromZip(file, name) }); } catch (error) { notes.push({ code: error.code || 'damaged', name: fileName(name) }); }
      } else if (/^[[{]/.test(begins) || /^</.test(begins)) found.push({ ...alone, begins: begins[0] });
      else if (!path) notes.push({ code: file.size ? 'other' : 'nothing', name: fileName(name) });
    }
    return found;
  }

  const json = async item => { try { return JSON.parse((await new Response(self.Zip.atMost(await item.stream(), 200e6)).text()).replace(/^\ufeff/, '')); } catch { return null; } };

  async function open({ files: given, words }, report) {
    const mine = session, notes = [], groups = await sources(given, notes);
    over(mine);
    const items = groups.flatMap(item => (item.list ? item.list.map(entry => ({ ...entry, zip: item.zip })) : [item]));
    const named = name => items.filter(item => fileName(item.name).toLowerCase() === name);

    // Which files hold the chats. A JSON file somebody picked by hand may be called anything.
    let holding = items.filter(item => CHATS.test(fileName(item.name)) || (item.given && item.begins && item.begins !== '<' && !item.name.includes('/') && !SIDE.test(item.name)));
    const pages = items.filter(item => /\.html?$/i.test(item.name));
    if (!holding.length) holding = pages.filter(item => /^chat\b.*\.html?$/i.test(fileName(item.name))).map(item => ({ ...item, html: true }));
    if (!holding.length) for (const item of pages.filter(item => item.given && !item.name.includes('/'))) notes.push({ code: /^index\b/i.test(item.name) ? 'viewer' : 'other', name: item.name });

    // Pictures and uploaded files, by the id at the start of their name; the export keeps their own names in a list.
    const called = Object.assign({}, ...await Promise.all(named('conversation_asset_file_names.json').map(json)));
    for (const item of items) {
      const id = fileId(fileName(item.name));
      if (!id || !fileName(item.name).startsWith(id) || (files.has(id) && item.name.includes('/'))) continue;
      const kept = typeof called[fileName(item.name)] === 'string' ? fileName(called[fileName(item.name)]) : '';
      files.set(id, { source: item.source, stream: item.stream, size: item.size, name: /[a-z]/i.test(kept) && /\.\w+$/.test(kept) && !/^[\da-f-]{30,}\./i.test(kept) ? kept : '' });
    }
    // Since August 2026 a generated picture often stands only in the list of the person's library, under the chat it came from.
    const library = new Map();
    for (const file of (await Promise.all(['library_files.json', 'library-files.json'].flatMap(named).map(json))).flat()) {
      const id = fileId(file?.file_id), thread = file?.origination_thread_id;
      if (!id || typeof thread !== 'string' || file.trashed_at || file.deleted_at) continue;
      const name = typeof file.file_name === 'string' ? file.file_name : '';
      if (files.has(id)) files.get(id).name ||= name;
      library.set(thread, [...library.get(thread) || [], { id, name, picture: /^image\//.test(file.mime_type || '') || !!file.image_gen_generation_id, message: file.origination_message_id }]);
    }

    over(mine);
    const total = holding.reduce((sum, item) => sum + item.size, 0), foreign = new Map();
    let done = 0, last = 0, read = 0, empty = 0, unknown = 0;
    const tick = async bytes => {
      done += bytes;
      if (performance.now() - last < 100) return;
      last = performance.now();
      report({ done, total, chats: read });
      await pause();
      over(mine);
    };
    const take = raw => {
      const by = maker(raw);
      if (by && by !== 'chatgpt') { foreign.set(by, (foreign.get(by) || 0) + 1); return; }
      if (!by) { if (Object.keys(raw || {}).length) unknown++; return; }
      const chat = readChat(raw);
      complete(chat, library.get(chat.id) || []);
      if (![chat.messages, ...chat.others.map(other => other.messages)].some(all => all.some(visible))) { empty++; return; }
      read++;
      // The same chat out of two exports: the later state stays.
      const key = chat.id || `${chat.created}-${chat.title}-${chats.size}`, before = chats.get(key);
      if (!before || before.updated <= chat.updated) chats.set(key, chat);
    };
    for (const item of holding) {
      const name = fileName(item.name);
      try {
        let stream = await item.stream();
        if (item.html) {
          const inside = await insideHtml(await new Response(self.Zip.atMost(stream, 1e9)).blob());
          if (!inside) { notes.push({ code: 'other', name }); continue; }
          stream = inside.stream();
        }
        const count = () => read + empty + foreign.size, before = count();
        unknown = 0;
        const { broken, cut, empty: none } = await eachChat(stream, take, tick), some = count() > before;
        if (cut) notes.push({ code: some ? 'jsonCut' : 'damaged', name });
        else if (none) notes.push({ code: item.size ? 'other' : 'nothing', name });
        else if (!some && !broken) notes.push({ code: 'without', name });
        if (unknown && some) notes.push({ code: 'unknown', name, n: unknown });
        if (broken) notes.push({ code: 'broken', name, n: broken });
      } catch (error) {
        if (error.code === 'closed') throw error;
        notes.push({ code: error.code || 'damaged', name });
      }
    }

    // Large exports are cut into conversations-000.json, -001.json and so on. The manifest names them all.
    const numbers = holding.map(item => /-(\d{3,})(?: ?\(\d+\))?\.json$/i.exec(item.name)?.[1]).filter(Boolean);
    for (const number of numbers) numbered.add(Number(number));
    const listed = (await Promise.all(named('export_manifest.json').map(json))).flatMap(m => [m?.logical_files?.['conversations.json']?.files, m?.export_files].flat()).map(f => fileName(String(f?.path ?? f ?? '')));
    const last3 = Math.max(-1, ...numbered, ...listed.map(name => Number(/^conversations-(\d+)\.json$/i.exec(name)?.[1] ?? -1)));
    const missing = numbers.length ? Array.from({ length: last3 + 1 }, (_, n) => n).filter(n => !numbered.has(n)).map(n => `conversations-${String(n).padStart(3, '0')}.json`) : [];
    if (missing.length && missing.length < 1000) notes.push({ code: 'missing', n: missing.length, names: missing });

    if (foreign.size) for (const [by, n] of foreign) notes.push({ code: 'foreign', by, n });
    else if (!holding.length && groups.length) {
      const zips = groups.filter(group => group.list);
      if (zips.length) for (const { zip, list } of zips) notes.push({ code: list.some(item => fileId(fileName(item.name))) ? 'part' : 'noChats', name: fileName(zip) });
      else if (groups.some(item => item.name.includes('/'))) notes.push({ code: 'noChats', name: groups[0].name.split('/')[0] });
    }
    for (const item of items) if (/(?:group_chats|sectioned_conversations)\.json$/i.test(item.name) && item.size > 4) notes.push({ code: 'unread', name: fileName(item.name) });
    if (words) labels = words;
    return { chats: overview(), read, empty, notes };
  }
  let labels = null;

  // Files of the library that no message of their chat shows go to the message they came from, or to the end.
  function complete(chat, extra) {
    const all = [...chat.messages, ...chat.others.flatMap(other => other.messages)];
    const shown = new Set(all.flatMap(message => message.parts.map(part => (part.picture || part.file)?.id)).filter(Boolean));
    for (const { id, name, picture, message } of extra) {
      if (shown.has(id)) continue;
      const part = picture ? { picture: { id, name, alt: '' } } : { file: { id, name } };
      let to = all.find(m => m.ids.includes(message)) || chat.messages.findLast(m => m.role === 'assistant');
      if (!to) chat.messages.push(to = { role: 'assistant', parts: [], sources: [], ids: [] });
      to.parts.push(part);
    }
    for (const message of all) delete message.ids;
    for (const message of chat.messages) delete message.ids;
  }

  // What the list on the page needs to know of each chat.
  function overview() {
    return [...chats].map(([key, chat]) => {
      const versions = chat.others.flatMap(other => other.messages), all = [...chat.messages, ...versions];
      const parts = all.flatMap(message => message.parts);
      return {
        key, title: chat.title, created: chat.created, updated: chat.updated, project: chat.project, gpt: chat.gpt, archived: chat.archived,
        count: chat.messages.filter(visible).length, others: versions.filter(visible).length, steps: parts.filter(part => part.step).length,
        things: parts.filter(part => part.picture || part.file || part.voice).length, kept: parts.filter(part => files.has((part.picture || part.file || part.voice)?.id)).length,
      };
    });
  }

  // ---- searching ----------------------------------------------------------------------------------------------------
  const wordsOf = part => part.text ?? part.quote ?? part.markdown ?? part.code ?? (part.canvas ? `${part.canvas.title}\n${part.canvas.content}` : (part.picture || part.file)?.name) ?? '';

  // Chats that have every word of the search in their title or messages. Each comes with the message that has the most of
  // the words: its number (the older versions count on after the chat itself) and the text around the first word in it.
  // Steps are searched when the page shows them.
  async function search({ text, steps }) {
    const mine = ++searching, wanted = text.toLowerCase().match(/"[^"]+"|\S+/g)?.map(word => word.replace(/^"(.+)"$/, '$1')) || [], found = [];
    let last = performance.now();
    for (const [key, chat] of chats) {
      const missing = new Set(wanted), title = chat.title.toLowerCase();
      for (const word of wanted) if (title.includes(word)) missing.delete(word);
      let place = null, most = 0;
      for (const [i, message] of [...chat.messages, ...chat.others.flatMap(other => other.messages)].entries()) {
        if (!missing.size && most === wanted.length) break;
        const here = new Set();
        let first = null;
        for (const part of message.parts) {
          if (part.step && !steps) continue;
          const own = wordsOf(part), low = own.toLowerCase();
          for (const word of wanted) {
            const at = low.indexOf(word);
            if (at < 0) continue;
            missing.delete(word);
            here.add(word);
            if (!first && low.length === own.length) first = [own.slice(Math.max(0, at - 40), at), own.slice(at, at + word.length), own.slice(at + word.length, at + word.length + 90)].map(s => s.replace(/\s+/g, ' '));
          }
        }
        if (first && here.size > most) { most = here.size; place = { text: first, message: i, older: i >= chat.messages.length }; }
      }
      if (!missing.size) found.push({ key, place });
      if (performance.now() - last > 60) { await pause(); if (mine !== searching) return null; last = performance.now(); }
    }
    return found;
  }

  // ---- pictures and files -------------------------------------------------------------------------------------------
  async function file({ id }) {
    const kept = files.get(id);
    if (!kept) return null;
    if (kept.size > 100e6) return { name: kept.name, large: true };
    try { return { name: kept.name, blob: await new Response(await kept.stream()).blob() }; } catch { return null; }
  }

  const SIGNS = [['png', '89504e47'], ['jpg', 'ffd8ff'], ['gif', '47494638'], ['pdf', '25504446'], ['webp', '52494646........57454250'], ['wav', '52494646........57415645'], ['mp3', '494433'], ['zip', '504b0304'], ['mp4', '........66747970']];
  // The ending of a file the export calls ".dat", from its own name or its first bytes.
  async function ending(kept, name) {
    const own = /\.([a-z0-9]{1,8})$/i.exec(name || kept.name)?.[1];
    if (own && own.toLowerCase() !== 'dat') return own.toLowerCase();
    const reader = (await kept.stream()).getReader(), { value = [] } = await reader.read();
    reader.cancel().catch(() => {});
    const head = [...value.slice(0, 12)].map(b => b.toString(16).padStart(2, '0')).join('');
    return SIGNS.find(([, sign]) => new RegExp(`^${sign}`).test(head))?.[0] || 'dat';
  }

  // ---- saving -------------------------------------------------------------------------------------------------------
  const nameOf = chat => safe([chat.created ? day(chat.created) : '', chat.title || labels.untitled].filter(Boolean).join(' ')) || labels.untitled;
  const one = ({ key, options }) => markdown(chats.get(key), labels, options);

  // The chosen chats in one Markdown file, for programs that take a file or two.
  async function single({ keys, options }) {
    const texts = [], mine = session;
    for (const [i, key] of keys.entries()) { texts.push(markdown(chats.get(key), labels, { ...options, single: true })); if (i % 50 === 49) { await pause(); over(mine); } }
    return { blob: new Blob([texts.join('\n---\n\n')], { type: 'text/markdown' }), chats: keys.length };
  }

  // The chosen chats as one ZIP, each a file called by its date and title, with the pictures beside them when asked for.
  async function zip({ keys, options }, report) {
    const entries = [], free = namer(), freeThing = namer(), paths = new Map(), lost = new Set();
    const mine = session;
    let last = performance.now();
    for (const [i, key] of keys.entries()) {
      over(mine);
      const chat = chats.get(key), things = [chat.messages, ...(options.others ? chat.others.map(other => other.messages) : [])].flat().flatMap(message => message.parts)
        .map(part => part.picture || part.file || part.voice).filter(thing => thing?.id);
      if (options.things) for (const thing of things) {
        const kept = files.get(thing.id);
        if (!kept) { lost.add(thing.id); continue; }
        if (paths.has(thing.id)) continue;
        try {
          const name = thing.name || kept.name, base = safe(name.replace(/\.[a-z0-9]{1,8}$/i, '')) || thing.id;
          const path = `files/${freeThing(base, `.${await ending(kept, name)}`)}`;
          entries.push(await self.Zip.copy(path, kept.source));
          paths.set(thing.id, path);
        } catch (error) { if (error.code === 'tooMuch') throw error; lost.add(thing.id); }
      }
      entries.push(await self.Zip.text(free(nameOf(chat), '.md'), markdown(chat, labels, options, id => paths.get(id) || '')));
      if (performance.now() - last > 100) { last = performance.now(); report({ done: i + 1, total: keys.length }); await pause(); }
    }
    return { blob: self.Zip.write(entries), chats: keys.length, things: paths.size, lost: options.things ? lost.size : 0 };
  }

  const JOBS = {
    open, search, file, one, single, zip,
    chat: ({ key }) => chats.get(key) && { ...chats.get(key), key, name: nameOf(chats.get(key)), kept: Object.fromEntries([...chats.get(key).messages, ...chats.get(key).others.flatMap(other => other.messages)].flatMap(m => m.parts)
      .map(part => (part.picture || part.file || part.voice)?.id).filter(id => files.has(id)).map(id => [id, files.get(id).name])) },
    close() { chats = new Map(); files = new Map(); numbered = new Set(); searching++; session++; },
  };
  const handle = async (job, data, report) => JOBS[job](data || {}, report);

  if (typeof document === 'undefined') {
    self.onmessage = async ({ data: { id, job, data } }) => {
      try { self.postMessage({ id, result: await handle(job, data, progress => self.postMessage({ id, progress })) }); } catch (error) {
        self.postMessage({ id, error: error.code || 'failed', detail: `${error.message}\n${error.stack}` });
      }
    };
    self.postMessage({ ready: true });
  } else self.ExportCore = { handle };
})();
