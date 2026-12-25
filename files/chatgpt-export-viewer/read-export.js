/*
 * What stands in OpenAI's data export, turned into chats the page can show and save. OpenAI does not describe the format,
 * so everything here is optional: a field that is missing or of another kind is passed over, and text in a form this
 * script does not know is kept as plain text instead of being dropped.
 *
 * A chat: { id, title, created, updated, model, gpt, project, archived, messages, others }
 *   messages: [{ role: 'user'|'assistant', parts, sources }], the branch ChatGPT shows;
 *   others: [{ of, to, messages }], older versions: of is 'prompt' or 'answer' and to the prompt it belongs to;
 *   a part is one of { text } { quote } { markdown } { picture } { file } { voice } { canvas } { code }, and { step: true }
 *   marks what ChatGPT itself keeps folded or hidden: reasoning, code it ran, search queries, hidden instructions.
 * Marks of citations, drafts and reports are read by the code DocShift reads chatgpt.com with (chatgpt-answers.js).
 */
(() => {
  'use strict';

  const { cite, learnPages, markdownOf, drafts, report, promptOf, madeFor, altOf, canvases } = self.DocShiftChatGPT;
  const object = value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
  const list = value => (Array.isArray(value) ? value : []);
  const string = value => (typeof value === 'string' ? value : '');

  // Seconds, milliseconds or a written date -> milliseconds, 0 when there is none.
  function time(value) {
    const number = typeof value === 'string' && !/^[\d.]+$/.test(value) ? Date.parse(value) : Number(value) * (Number(value) > 1e11 ? 1 : 1000);
    return Number.isFinite(number) && number > 0 && number < 4e12 ? Math.round(number) : 0;
  }

  // ---- the file, one chat at a time --------------------------------------------------------------------------------
  // conversations.json can be larger than the longest text a browser can hold, so its bytes are cut at the ends of the
  // chats and each chat is parsed on its own. Calls take(value) for each; returns { broken, cut } when some could not be
  // read or the file ends in the middle. All marks of JSON are single bytes in UTF-8. Besides the usual list, a file may
  // hold one object: { "conversations": [...] }, a single chat, or a chat on each line.
  const QUOTE = 34, BACKSLASH = 92, OPEN_LIST = 91, CLOSE_LIST = 93, OPEN = 123, CLOSE = 125;
  const LARGEST = 400e6;
  async function eachChat(stream, take, tick) {
    const reader = stream.getReader(), decoder = new TextDecoder();
    let depth = 0, inString = false, escaped = false, pieces = [], size = 0, broken = 0, whole = false, started = false, ended = false, over = false;
    const parse = () => {
      const bytes = new Uint8Array(size);
      let at = 0;
      for (const piece of pieces) { bytes.set(piece, at); at += piece.length; }
      pieces = []; size = 0;
      try {
        const value = JSON.parse(decoder.decode(bytes));
        for (const chat of whole ? [Array.isArray(value.conversations) ? value.conversations : value].flat() : [value]) take(chat);
      } catch { broken++; }
    };
    try {
      for (;;) {
        const { value: bytes, done } = await reader.read();
        if (done) break;
        let from = depth > (whole ? 0 : 1) ? 0 : -1;
        for (let i = 0; i < bytes.length; i++) {
          const b = bytes[i];
          if (inString) {
            if (escaped) escaped = false; else if (b === BACKSLASH) escaped = true; else if (b === QUOTE) inString = false;
          } else if (ended && b !== OPEN) { if (b > 32) { over = true; break; } } else if (b === QUOTE) inString = true;
          else if (b === OPEN || b === OPEN_LIST) {
            if (!started) { started = true; whole = b === OPEN; }
            if (depth === (whole ? 0 : 1)) from = i;
            ended = false;
            depth++;
          } else if (b === CLOSE || b === CLOSE_LIST) {
            depth--;
            if (depth === (whole ? 0 : 1) && from >= 0) {
              pieces.push(bytes.subarray(from, i + 1)); size += i + 1 - from; from = -1;
              parse();
            }
            if (depth <= 0) { ended = true; if (!whole) { over = true; break; } }
          }
        }
        if (over) break;
        if (from >= 0) { pieces.push(bytes.slice(from)); size += bytes.length - from; }
        if (size > LARGEST) throw self.Zip.fail('large');
        await tick(bytes.length);
      }
    } finally { reader.cancel().catch(() => {}); }
    return { broken, cut: started && !ended, empty: !started };
  }

  // The older chat.html holds the same list inside a script: "var jsonData = [...]". Returns the rest of the stream from
  // that list on, or null.
  async function insideHtml(blob) {
    const mark = new TextEncoder().encode('jsonData'), reader = blob.stream().getReader();
    let at = 0, kept = new Uint8Array(0);
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return null;
      const bytes = new Uint8Array(kept.length + value.length);
      bytes.set(kept); bytes.set(value, kept.length);
      for (let i = bytes.indexOf(mark[0]); i >= 0 && i + 64 < bytes.length; i = bytes.indexOf(mark[0], i + 1)) {
        if (!mark.every((b, k) => bytes[i + k] === b)) continue;
        const open = /^jsonData\s*=\s*(?=[[{])/.exec(new TextDecoder('latin1').decode(bytes.subarray(i, i + 64)));
        if (open) { reader.cancel().catch(() => {}); return blob.slice(at - kept.length + i + open[0].length); }
      }
      at += value.length;
      kept = bytes.slice(-64);
    }
  }

  // Whose export a list of chats is: 'chatgpt', or the name of another chat, or '' when it is none.
  function maker(chat) {
    if (Array.isArray(chat?.chat_messages)) return 'Claude';
    const nodes = chat?.mapping;
    if (!nodes || typeof nodes !== 'object') return '';
    return chat.inserted_at && !chat.create_time && Object.values(nodes).some(node => node?.message?.fragments) ? 'DeepSeek' : 'chatgpt';
  }

  // ---- one chat -----------------------------------------------------------------------------------------------------
  // "file-service://file-AbC…", "sediment://file_0000…" and "file_0000….dat" -> the id.
  const fileId = value => /file[-_][A-Za-z0-9]+/.exec(string(value).replace(/^.*:\/\//, ''))?.[0] || '';

  // The nodes of a chat as a tree. Newer exports name only a node's parent, the oldest ones its children too.
  function tree(raw) {
    const map = object(raw.mapping), nodes = new Map();
    for (const [id, value] of Object.entries(map)) if (value && typeof value === 'object') nodes.set(id, { id, parent: string(value.parent), message: object(value.message), children: [] });
    for (const [id, value] of Object.entries(map)) for (const child of list(object(value).children)) { const node = nodes.get(child); if (node && !node.parent) node.parent = id; }
    for (const node of nodes.values()) nodes.get(node.parent)?.children.push(node);
    return nodes;
  }
  const written = node => time(node.message.create_time);
  const isPrompt = node => object(node.message.author).role === 'user' && !object(node.message.metadata).is_visually_hidden_from_conversation;
  const begins = node => { const text = list(object(node.message.content).parts).filter(string).join(' ').slice(0, 400).replace(/\s+/g, ' ').trim(), cut = [...text]; return cut.length > 70 ? `${cut.slice(0, 70).join('').trim()}…` : text; };

  function path(nodes, leaf, stop = () => false) {
    const found = [], seen = new Set();
    for (let node = leaf; node && !seen.has(node) && !stop(node); node = nodes.get(node.parent)) { seen.add(node); found.push(node); }
    return found.reverse();
  }

  function chat(raw) {
    const nodes = tree(raw), all = [...nodes.values()];
    // The leaf ChatGPT showed last; without it, the newest one.
    const newest = () => all.filter(node => !node.children.length).reduce((best, node) => (!best || written(node) >= written(best) ? node : best), null);
    const shown = path(nodes, nodes.get(raw.current_node) || newest());
    const found = { model: '' }, messages = read(shown, found);

    // What is not on the shown path hangs from it in branches. Every node is used once, so a prompt edited twice does not
    // repeat the answers its versions share.
    const used = new Set(shown), others = [];
    for (const leaf of all.filter(node => !node.children.length).sort((a, b) => written(a) - written(b))) {
      if (used.has(leaf)) continue;
      const branch = path(nodes, leaf, node => used.has(node)), before = nodes.get(branch[0].parent), typed = isPrompt(branch[0]);
      // An edited prompt is named by the one that took its place, an answer by the prompt it answers.
      const to = typed ? before?.children.find(node => used.has(node) && isPrompt(node)) : path(nodes, before).findLast(isPrompt);
      branch.forEach(node => used.add(node));
      const versions = read(branch, {}, path(nodes, before));
      if (versions.length) others.push({ of: typed ? 'prompt' : 'answer', to: to ? begins(to) : '', messages: versions });
    }
    // Nodes that name each other as parents hang from nothing; their text is kept all the same.
    const loose = read(all.filter(node => !used.has(node)), {});
    if (loose.length) others.push({ of: '', to: '', messages: loose });

    const gizmo = string(raw.gizmo_id) || string(raw.conversation_template_id), times = all.map(written).filter(Boolean).sort((a, b) => a - b);
    return {
      id: string(raw.conversation_id) || string(raw.id),
      title: string(raw.title).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim(),
      created: time(raw.create_time) || times[0] || 0,
      updated: time(raw.update_time) || times.at(-1) || 0,
      model: found.model || string(raw.default_model_slug),
      gpt: gizmo.startsWith('g-p-') ? '' : gizmo, project: gizmo.startsWith('g-p-') ? gizmo : '',
      archived: raw.is_archived === true,
      messages, others,
    };
  }

  // ---- messages -----------------------------------------------------------------------------------------------------
  const SHOWN_CODE = /^(?:python|container\.exec|jupyter|code_interpreter)/;

  // Nodes in reading order -> messages. As on the ChatGPT page, everything between two prompts is one answer, except that
  // each run of a scheduled task is an answer of its own. before: the nodes a branch hangs from, whose searches its answers
  // may cite.
  function read(nodes, found, before = []) {
    const out = [], pages = new Map(), reports = new Set(), canvas = canvases();
    let changed = null; // the parts a call has put in for a canvas document, until the reply to it says what became of them
    for (const node of before) learnPages(object(node.message.metadata), pages);
    const turn = (role, task = '') => {
      const last = out.at(-1);
      if (role === 'assistant' && last?.role === role && (!task || last.task === task || !last.task)) { last.task ||= task; return last; }
      const next = { role, task, parts: [], sources: [], cited: new Map(), ids: [], documents: new Map() };
      out.push(next);
      return next;
    };
    for (const node of nodes) {
      const { message } = node, content = typeof message.content === 'string' ? { parts: [message.content] } : object(message.content), meta = object(message.metadata);
      const role = object(message.author).role || (message.content ? 'assistant' : '');
      learnPages(meta, pages);
      settle(changed, canvas.read(message), object(meta.canvas));
      changed = null;
      const parts = role ? partsOf(role, message, content, meta, turn, found, pages) : [], research = report(meta);
      if (research && !reports.has(research.id)) { reports.add(research.id); parts.push(...answered(research.text, research.meta, turn('assistant'), pages)); }
      if (parts.length) {
        const own = role === 'user' && parts.some(part => !part.step);
        const to = turn(own ? 'user' : 'assistant', own ? '' : string(meta.automation_id));
        to.parts.push(...parts);
        to.ids.push(node.id, string(message.id));
        if (/^canmore\./.test(string(message.recipient))) changed = { parts, documents: to.documents };
      }
    }
    settle(changed, canvas.read({}), {});
    for (const message of out) message.parts = message.parts.filter(part => !part.gone);
    return out.filter(message => message.parts.length).map(({ role, parts, sources, ids }) => ({ role, parts, sources, ids }));
  }

  // The text of an answer: its drafts as documents, its widgets as steps.
  const answered = (text, meta, answer, pages) => heavy(text) || [
    ...drafts(cite(...cited(text, meta), answer, pages), meta).map(({ draft, markdown }) => (draft ? { canvas: { kind: 'markdown', ...draft } } : { markdown })),
    ...widgets(text, meta),
  ];

  // What a call put in for a canvas document, once the reply is known: the whole document, where an answer first touched it
  // and as it was at the end of the answer. The pieces that were put in stay when the document cannot be made with
  // certainty, and a change that failed is only a step.
  function settle(changed, doc, reply) {
    if (!changed) return;
    const pieces = changed.parts.filter(part => part.canvas);
    for (const part of pieces) if (doc && part.canvas.change) Object.assign(part.canvas, { title: doc.title, kind: doc.kind, language: doc.language });
    if (reply.is_failure === true || reply.error_type) {
      for (const part of pieces) { Object.assign(part, { step: true, kind: 'call', code: part.canvas.content, language: part.canvas.language }); delete part.canvas; }
    } else if (doc?.sure) {
      const { id, title, kind, language, content } = doc, first = changed.documents.get(id) || pieces[0] || changed.parts[0];
      for (const part of changed.parts) if (part !== first) part.gone = true;
      for (const key of Object.keys(first)) delete first[key];
      first.canvas = { title, kind, language, content };
      changed.documents.set(id, first);
    }
  }

  function partsOf(role, message, content, meta, turn, found, pages) {
    const type = string(content.content_type) || 'text', to = string(message.recipient) || 'all', name = string(object(message.author).name);
    const step = (kind, text, language) => (text.trim() ? [{ step: true, kind, ...(language === undefined ? { markdown: text.trim() } : { code: text, language }) }] : []);
    if (type === 'user_editable_context' || type === 'model_editable_context' || role === 'system' || (meta.is_visually_hidden_from_conversation && !meta.is_async_task_result_message)) {
      return step('hidden', strings(content).join('\n\n'), '');
    }
    if (type === 'thoughts') {
      const thoughts = list(content.thoughts).map(t => (typeof t?.content === 'string' ? [string(t.summary) && `**${t.summary.trim()}**`, t.content.trim()] : strings(t)).filter(Boolean).join('\n\n'));
      return step('reasoning', (thoughts.length ? thoughts : strings(content.thoughts)).join('\n\n'));
    }
    if (type === 'reasoning_recap') return step('reasoning', strings(content).join('\n\n'));

    if (role === 'user') {
      const parts = pieces(content, all => { const { quotes, text } = promptOf(all); return [...quotes.map(quote => ({ quote })), ...(text ? [{ text }] : [])]; });
      if (!parts.length) parts.push(...unknown(content));
      const shown = new Set(parts.map(part => part.picture?.id || part.voice?.id).filter(Boolean));
      const files = list(meta.attachments).map(a => ({ id: fileId(a?.id), name: string(a?.name).trim(), type: string(a?.mime_type) })).filter(a => a.id || a.name);
      for (const part of parts) if (part.picture) part.picture.name ||= files.find(file => file.id && file.id === part.picture.id)?.name || '';
      return [...parts, ...files.filter(file => !shown.has(file.id)).map(file => (/^image\//.test(file.type) ? { picture: file } : { file }))];
    }

    if (role === 'assistant' && to !== 'all') {
      const said = string(content.text) || strings({ parts: content.parts }).join('\n\n');
      if (to.startsWith('canmore.')) return pieceOf(to, said) || step('call', said, 'json');
      return SHOWN_CODE.test(to) ? step('ran', said, string(content.language).replace('unknown', '') || 'python') : step('call', said, '');
    }

    if (role === 'tool') {
      const pictures = [...pieces(content, () => []).filter(part => part.voice), ...madeFor(message).map(({ pointer, alt }) => ({ picture: { id: fileId(pointer), name: '', alt } }))];
      const said = strings({ ...content, parts: list(content.parts).filter(part => !/asset_pointer$/.test(object(part).content_type)) }).join('\n\n');
      return [...step(type === 'execution_output' ? 'output' : 'tool', said, ''), ...pictures].map(part => (part.step && name ? { ...part, name } : part));
    }

    // An answer.
    if (string(meta.model_slug)) found.model = meta.model_slug;
    if (type === 'code') return string(content.text).trim() ? [{ code: content.text, language: string(content.language).replace('unknown', '') }] : [];
    if (type === 'execution_output') return step('output', string(content.text), '');
    const answer = turn('assistant', string(meta.automation_id));
    // An interactive answer has one text, and the same in Markdown beside it.
    const instead = markdownOf('', meta) && markdownOf(list(content.parts).filter(string).join('\n\n'), meta);
    const parts = instead ? answered(instead, meta, answer, pages) : pieces(content, text => answered(text, meta, answer, pages));
    if (parts.length && meta.is_thinking_preamble_message === true) return parts.flatMap(part => (part.markdown ? step('reasoning', part.markdown) : [part]));
    return parts.length ? parts : unknown(content);
  }

  // A kind of message that did not exist when this was written.
  const unknown = content => strings(content).map(text => ({ text }));

  // Markdown with thousands of loose signs in one paragraph would keep the page busy for minutes, so it stays plain text.
  function heavy(text) {
    if (text.length < 8000) return null;
    const count = (part, sign) => (part.match(sign) || []).length;
    const loose = [[/\\\(/g, /\\\)/g], [/\\\[/g, /\\\]/g]].some(([open, close]) => count(text, open) - count(text, close) > 2000);
    return loose || text.split(/\n(?=[ \t]*(?:\n|\||[-*+] |\d+[.)] ))/).some(part => part.length > 8000 && count(part, /[*_~]+/g) > 3000) ? [{ code: text, language: '' }] : null;
  }

  // The places of citations as the adapter reads them. Older answers give each as a range of the text, counted by some in
  // whole characters and not in halves of an emoji; a range that holds no mark in either count is left alone, and so is a
  // mark that names a file and no page.
  function cited(text, meta) {
    const web = c => /^https?:/i.test(string(object(c?.metadata).url)), mark = part => /^\s?[【\ue200]/.test(part);
    const lost = [];
    let places = null;
    const citations = list(meta.citations).filter(web).map(c => {
      if (!Number.isInteger(c.start_ix) || !Number.isInteger(c.end_ix) || mark(text.slice(c.start_ix, c.end_ix))) return c;
      if (!places) { places = [0]; for (const sign of text) places.push(places.at(-1) + sign.length); }
      const start_ix = places[c.start_ix], end_ix = places[c.end_ix];
      if (mark(text.slice(start_ix, end_ix))) return { ...c, start_ix, end_ix };
      lost.push(c.metadata); // its page still goes into the list of sources
      return null;
    }).filter(Boolean);
    let shown = text;
    const references = list(meta.content_references).filter(r => {
      const place = string(r?.matched_text), name = string(r?.name) || string(r?.title);
      if (!mark(place) || !name || string(r.url) || list(r.items).length || /^\ue200(?!filecite)/.test(place)) return true;
      if (place.startsWith('\ue200')) shown = shown.split(place).reduce((before, after) => `${before}${/\s$|^$/.test(before) ? '' : ' '}[${name}]${after}`);
      return false;
    });
    if (lost.length) references.push({ type: 'sources_footnote', matched_text: ' ', sources: lost });
    return [shown, { ...meta, citations, content_references: references }];
  }

  // Every text in a value whose form is not known, except names of kinds and addresses of files.
  function strings(value, key = '') {
    if (typeof value === 'string') return value.trim() && !/^(?:content_type|language|response_format_name|asset_pointer|id|type|status)$/.test(key) ? [value] : [];
    if (Array.isArray(value)) return value.flatMap(item => strings(item, key));
    return value && typeof value === 'object' ? Object.entries(value).flatMap(([name, item]) => strings(item, name)) : [];
  }

  // The parts of a message: texts through own(text), pictures, recordings.
  function pieces(content, own) {
    const out = [];
    let text = [];
    const flush = () => { const all = text.join('\n\n'); text = []; if (all.trim()) out.push(...own(all)); };
    const given = typeof content.parts === 'string' ? [content.parts] : list(content.parts);
    if (!given.some(part => string(part).trim() || object(part).content_type) && string(content.text)) text.push(content.text);
    for (const part of given) {
      if (typeof part === 'string') { text.push(part); continue; }
      const type = string(object(part).content_type);
      if (type === 'image_asset_pointer') {
        flush();
        out.push({ picture: { id: fileId(part.asset_pointer), name: '', alt: altOf(part) } });
      } else if (/asset_pointer$/.test(type)) {
        // Speech: the words stand beside the recording as an "audio_transcription".
        flush();
        out.push({ voice: { id: fileId(part.asset_pointer) || fileId(object(part.audio_asset_pointer).asset_pointer) } });
      } else text.push(...(type === 'text' || type === 'audio_transcription' ? [string(part.text)] : strings(part)));
    }
    flush();
    return out;
  }

  // Shopping lists, maps, charts and the like stand in the text as marks (see the adapter), which leave no text behind.
  // What they hold, in the mark or in the list beside the text, is kept with the steps.
  const widgets = (text, meta) => [...text.matchAll(/\ue200(\w+)\ue202([^\ue201]*)\ue201/g)].filter(([, kind]) => !/^(?:cite|filecite|entity|url)$/.test(kind)).map(([mark, kind, data]) => {
    const { matched_text: own, start_idx: start, end_idx: end, type, ...more } = object(list(meta.content_references).find(r => r?.matched_text === mark));
    const beside = Object.values(more).some(value => value && (typeof value !== 'object' || Object.keys(value).length)) ? JSON.stringify(more, null, 2) : '';
    return { step: true, kind: 'widget', name: kind, code: [data.replaceAll('\ue202', '\n'), beside].filter(part => part.trim()).join('\n'), language: '' };
  }).filter(part => part.code);

  // What a call says about a canvas document: its text, or the pieces that a change puts in (see settle).
  function pieceOf(tool, said) {
    let data;
    try { data = object(JSON.parse(said)); } catch { return null; }
    if (tool === 'canmore.create_textdoc' && typeof data.content === 'string') {
      const code = /^code\/(.*)/.exec(string(data.type))?.[1];
      return [{ canvas: { title: string(data.name), kind: code === undefined ? 'markdown' : 'code', language: code || '', content: data.content } }];
    }
    if (tool === 'canmore.update_textdoc' && Array.isArray(data.updates)) {
      return data.updates.map(u => (string(u?.replacement).trim() ? { canvas: { title: '', kind: 'markdown', language: '', content: u.replacement, change: /^\(?\.\*\)?$/.test(string(u.pattern)) ? 'new' : 'piece' } }
        : { step: true, kind: 'call', code: JSON.stringify(u), language: 'json' })); // a passage was taken out
    }
    return null;
  }

  self.ReadExport = { eachChat, insideHtml, maker, chat, fileId, time };
})();
