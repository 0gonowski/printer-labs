// What ChatGPT puts into its messages beside plain Markdown, read into parts of a document: cited pages, reports of Deep
// Research, interactive answers, charts, drafts, Canvas documents, the passage a prompt answers. Only functions over the
// site's own JSON, without requests and without a page: adapter-chatgpt.js reads the open chat with them, and the site's
// export viewer the chats of an export (site/_files/chatgpt-export-viewer/). OpenAI describes none of these forms, so a
// field that is missing or of another kind is passed over.
(() => {
  const object = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const list = v => (Array.isArray(v) ? v : []);
  const string = v => (typeof v === 'string' ? v : '');
  // Some fields hold an object, others the same object written as JSON.
  const parsed = v => { if (typeof v !== 'string') return object(v); try { return object(JSON.parse(v)); } catch { return {}; } };
  // A fenced or an inline piece of code in Markdown: the first group is the fence, the second the ticks.
  const CODE = '^ {0,3}(`{3,}|~{3,})[^\\n]*(?:\\n[\\s\\S]*?)??(?:\\n {0,3}\\1[`~]*[ \\t]*(?=\\n|$(?![\\s\\S]))|$(?![\\s\\S]))|(?<!`)(`+)(?!`)[^\\n]*?(?<!`)\\2(?!`)';

  // ---- cited pages ------------------------------------------------------------------------------------------------
  // A web address as it was before the site added its own mark to it, or ''.
  function address(value) {
    const url = string(value).trim();
    if (!/^https?:\/\//i.test(url)) return '';
    return url.replace(/([?&])utm_source=chatgpt\.com(?:(&)|(?=#)|$)/i, (_, before, more) => (more ? before : ''));
  }
  const inMarkdown = url => url.replace(/[()\s<>|]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));

  // The pages behind the ids of an answer ("turn1search3"). Interactive answers name their pages only so, and the pages
  // themselves stand in the results of the searches: in the same message or in an earlier one, so the adapter shows this
  // every message of the chat in order. pages: Map from an id to { title, url }.
  function learnPages(meta, pages) {
    const keep = (ref, page) => {
      const id = string(ref) || (object(ref).ref_type ? `turn${ref.turn_index}${ref.ref_type}${ref.ref_index}` : '');
      if (id && address(page.url)) pages.set(id, { title: string(page.title) || string(page.source_label), url: page.url });
    };
    for (const group of list(meta.search_result_groups)) for (const entry of list(group?.entries)) keep(entry?.ref_id, object(entry));
    for (const drawn of Object.values(object(object(object(interactive(meta).appData).opGenui).componentResults))) {
      for (const item of list(object(object(drawn).state).items)) for (const ref of [item?.ref_id, ...list(item?.refs)]) keep(ref, object(item));
    }
  }

  // The site writes its marks into the text between private-use characters: U+E200 opens one, U+E202 separates its
  // fields, U+E201 closes it. metadata.content_references describes each one by its exact text ("matched_text"); in an
  // interactive answer nothing does, and the ids in the mark have to be looked up in pages. Older answers have marks like
  // 【4†source】 or 【4†L12-L30】, described by their place in the text (metadata.citations) or as above; one that is not
  // described cites the page of another mark with the same number.
  // Every cited page gets a number in the answer, shown as a linked [n] where it was cited, and is added to
  // turn.sources; turn.cited (a Map) belongs to this function. turn.sourcesUnread is set when a mark names web pages that
  // the chat does not hold. An entity keeps its name and a link its label. Carousels, maps and other widgets are left out,
  // except a chart, which becomes a table.
  function cite(text, meta, turn, pages = new Map()) {
    const s = string(text).replace(/[\ue203\ue204]/g, ''), info = object(meta);
    const number = page => {
      const url = address(page.url).replace(/#?:~:.*$/, ''); // the same page is often cited at several places of its text
      const title = string(page.title).replace(/\s+/g, ' ').trim(), key = url || title;
      if (!key) return 0;
      if (!turn.cited.has(key)) { turn.sources.push({ url, title }); turn.cited.set(key, turn.sources.length); }
      return turn.cited.get(key);
    };
    const marks = cited => [...new Map(cited.map(page => [number(page), address(page.url)]))].filter(([n]) => n)
      .map(([n, url]) => (url ? `[[${n}]](${inMarkdown(url)})` : `[${n}]`)).join('');

    // Everything to be replaced, as { from, to, say }. A place belongs to the first one that takes it.
    const places = [];
    const free = (from, to) => places.every(p => to <= p.from || from >= p.to);
    const isMark = t => /[\ue200-\ue20f]|【/.test(t);
    const begins = (from, to) => /^\s?[\ue200-\ue20f【]/.test(s.slice(from, to));
    const last = []; // pages that are named only in the list at the end
    const older = new Map(); // the number in an older mark -> its page
    const learn = (mark, page) => { const n = /^\s?【(\d+)/.exec(mark)?.[1]; if (n && address(page.url)) older.set(n, page); };

    // By place. A string counts an emoji as two characters; where the places count it as one, they are moved on.
    let starts = null;
    for (const c of list(info.citations)) {
      let from = c?.start_ix, to = c?.end_ix;
      const about = object(c?.metadata), page = { title: string(about.title) || string(about.name), url: about.url };
      if (!Number.isInteger(from) || !Number.isInteger(to)) continue;
      if (!begins(from, to)) {
        if (!starts) { starts = [0]; for (const sign of s) starts.push(starts.at(-1) + sign.length); }
        [from, to] = [starts[from], starts[to]];
      }
      if (!(from < to && begins(from, to) && free(from, to))) { last.push(page); continue; }
      places.push({ from, to, say: () => marks([page]) });
      learn(s.slice(from, to), page);
    }

    // By text. A mark that contains another goes first.
    const references = list(info.content_references).filter(r => string(r?.matched_text)).map(r => ({ r, mark: r.matched_text.replace(/[\ue203\ue204]/g, '') }));
    for (const { r, mark } of references.sort((a, b) => b.mark.length - a.mark.length)) {
      if (r.type === 'sources_footnote') { last.push(...list(r.sources)); continue; }
      if (!isMark(mark) || r.type === 'url') continue; // plain text; a link says everything itself, see below
      learn(mark, r);
      const say = saying(r, mark, marks);
      if (say) for (let from = s.indexOf(mark); from >= 0; from = s.indexOf(mark, from + mark.length)) if (free(from, from + mark.length)) places.push({ from, to: from + mark.length, say });
    }

    for (const { 0: mark, 1: n, index: from } of s.matchAll(/【(\d+)(?::\d+)?†(?:L\d+(?:-L?\d+)?|source|embed_image)】/g)) {
      const say = () => (older.has(n) && !/embed_image/.test(mark) ? marks([older.get(n)]) : '');
      if (free(from, from + mark.length)) places.push({ from, to: from + mark.length, say });
    }

    // The marks nothing describes. One that a stopped answer left open ends with its line.
    for (const { 0: mark, 1: inside, index: from } of s.matchAll(/\ue200(?:([^\ue200\ue201]*)\ue201|[^\ue200\ue201\n]*$)/g)) {
      const [kind, ...fields] = string(inside).split('\ue202');
      const say = () => {
        if (kind === 'cite') {
          const known = fields.map(id => pages.get(id)).filter(Boolean);
          if (!known.length && fields.some(id => /(?:search|news|view|fetch|open)\d+$/.test(id))) turn.sourcesUnread = true;
          return marks(known);
        }
        if (kind !== 'url') return nameIn(kind, fields);
        const url = address(fields[1]) || address(pages.get(fields[1])?.url);
        return url ? `[${fields[0] || url}](${inMarkdown(url)})` : fields[0];
      };
      if (free(from, from + mark.length)) places.push({ from, to: from + mark.length, say });
    }

    // From the start to the end, so that the numbers follow the text.
    let out = '', at = 0;
    for (const { from, to, say } of places.sort((a, b) => a.from - b.from)) {
      out += s.slice(at, from);
      const said = say();
      out += (/^\[\[?\d+\]/.test(said) && /[^\s(]$/.test(out) ? ' ' : '') + said;
      at = to;
    }
    last.forEach(page => number(object(page)));
    return (out + s.slice(at)).replace(/[\ue200-\ue20f]/g, '');
  }

  // entity and its like: ["person","Ada Lovelace"].
  function nameIn(kind, fields) {
    if (!/entity$/.test(kind)) return '';
    try { return string(JSON.parse(fields.join('\ue202'))[1]); } catch { return ''; }
  }

  // What stands in the text for a described mark: a function, or null when the text itself says it already (a piece of
  // code or a draft that the site only draws in another way).
  function saying(r, mark, marks) {
    if (r.type === 'client_defined_widget') {
      const kind = string(object(r.data).widget_type) || string(r.category);
      return /^charts?_/.test(kind) ? () => chart(object(r.data).content) : /^\ue200/.test(mark) && !mark.includes('\n') ? () => '' : null;
    }
    const items = list(r.items).flatMap(item => [item, ...list(item?.supporting_websites)]).map(object);
    const cited = [items, list(r.fallback_items).map(object), [{ url: r.url || r.cloud_doc_url, title: r.type === 'file' ? r.name : r.title }], list(r.safe_urls).map(url => ({ url }))]
      .find(all => all.some(page => address(page.url) || (r.type === 'file' && page.title))) || [];
    const [kind, ...fields] = mark.replace(/[\ue200\ue201]/g, '').split('\ue202');
    return () => (/entity$/.test(string(r.type)) && (string(r.name) || nameIn(kind, fields))) || marks(cited.map(page => ({ url: page.url, title: string(page.title) || string(page.attribution) })));
  }

  // A chart: its description and a table of its numbers, with the units the site shows them with.
  function chart(content) {
    const { meta, xKey, series, data, formattedData } = parsed(content);
    const lines = list(series).filter(line => string(line?.dataKey));
    if (!string(xKey) || !lines.length || !list(data).length) return '';
    const row = cells => `| ${cells.map(cell => String(cell ?? '').replace(/\s+/g, ' ').replaceAll('|', '\\|')).join(' | ')} |`;
    const number = (point, i, { dataKey, valueSuffix }) => object(list(formattedData)[i])[dataKey] ?? (point[dataKey] == null ? '' : point[dataKey] + string(valueSuffix));
    return ['\n', string(object(meta).description).trim(), '', row([xKey, ...lines.map(line => string(line.label) || line.dataKey)]), row([xKey, ...lines].map(() => '---')),
      ...data.map(object).map((point, i) => row([point[xKey], ...lines.map(line => number(point, i, line))])), '\n'].join('\n');
  }

  // ---- interactive answers ----------------------------------------------------------------------------------------
  const interactive = meta => object(Object.entries(object(meta)).find(([key, v]) => /^model_dil/.test(key) && string(v?.fallbackMarkdown).trim())?.[1]);

  // An interactive answer is written in tags of its own (<row>, <box>, <Cite refs={…}/>). The same answer in Markdown
  // stands beside it, for places that cannot draw those tags; that one is read, and every other text as it is.
  // There "\(" and "\[" are mostly brackets of the sentence. They begin a formula only in an answer that has formulas.
  function markdownOf(text, meta) {
    const instead = string(interactive(meta).fallbackMarkdown), formulas = /\\[([]/.test(text);
    if (!instead) return text;
    const sign = c => `&#${c.charCodeAt(0)};`;
    return instead.replace(new RegExp(`${CODE}|\\\\([()[\\]])|<escape>([\\s\\S]*?)</escape>`, 'gm'), (all, fence, ticks, bracket, plain) => {
      if (fence || ticks) return all.replace(/<escape>([\s\S]*?)<\/escape>/g, '$1');
      if (bracket) return formulas ? all : sign(bracket);
      return plain.replace(/[&<>*_`[\]\\]/g, sign);
    });
  }

  // ---- drafts -----------------------------------------------------------------------------------------------------
  // An e-mail or a post ChatGPT wrote for the user, shown as a card: ":::writing{variant="email" subject="…"} … :::", or
  // <WritingBlock subject="…">…</WritingBlock>. The end is missing in an answer that was stopped. What the user changed in
  // the card stands beside the text. Returns the text in pieces, { markdown } and { draft: { title, content } }; a line of a
  // draft stays a line.
  function drafts(markdown, meta) {
    const out = [], start = /^:::writing\{([^\n]*)\}[ \t]*(?:\n|$(?![\s\S]))|<WritingBlock\b((?:"[^"]*"|\{[^}]*\}|[^>"{])*)>/gm;
    const lines = new RegExp(`${CODE}|([^\\n])\\n(?=[^\\n])`, 'gm');
    let at = 0;
    for (let open; (open = start.exec(markdown));) {
      const tag = open[2] !== undefined, from = start.lastIndex, close = tag ? /<\/WritingBlock>|$/g : /\n:::[ \t]*(?=\n|$)|$/g;
      close.lastIndex = tag ? from : from - 1;
      const end = tag && /\/\s*$/.test(open[2]) ? { index: from, 0: '' } : close.exec(markdown);
      const of = name => new RegExp(`\\b${name}=\\{?"([^"]*)"`).exec(open[1] ?? open[2])?.[1] || '';
      const own = string(object(object(object(meta).writing_blocks)[of('id')]).content).replace(/\ue200[^\ue200\ue201]*\ue201|[\ue200-\ue20f]/g, '');
      const content = (own || markdown.slice(from, Math.max(from, end.index))).trim().replace(lines, (all, fence, ticks, before) => (before === undefined ? all : `${before}  \n`));
      out.push({ markdown: markdown.slice(at, open.index) }, { draft: { title: of('subject') || of('title'), content } });
      at = start.lastIndex = Math.max(from, end.index + end[0].length);
    }
    out.push({ markdown: markdown.slice(at) });
    return out.filter(part => (part.draft ? part.draft.content : part.markdown).trim());
  }

  // ---- Deep Research ----------------------------------------------------------------------------------------------
  // A report is not a message of its own: it is kept in the state of the widget that shows it, inside the message of a
  // tool, in one of these places. Returns { id, text, meta } of a finished report, or null.
  function statesIn(meta) {
    const info = object(meta), sdk = parsed(info.chatgpt_sdk);
    return [sdk.widget_state, sdk.tool_response_metadata, info, info.tool_response_metadata].map(parsed).flatMap(holder => [holder, parsed(holder.venus_widget_state)]);
  }
  function report(meta) {
    for (const state of statesIn(meta)) {
      const message = object(state.report_message), text = list(object(message.content).parts).filter(string).join('\n\n');
      if (text.trim()) return { id: string(message.id) || text, text, meta: object(message.metadata) };
    }
    return null;
  }
  // Whether such a widget says that its report is ready. Without a text in the places above, the report is lost.
  const reportReady = meta => statesIn(meta).some(state => state.status === 'completed' && Object.entries(state).some(([key, value]) => /report/.test(key) && value));

  // ---- prompts ----------------------------------------------------------------------------------------------------
  // What the user typed, as the chat shows it: { quotes, text }. The passages of an answer they selected come before it,
  // sent as one text with fixed headings, and a tool they picked ("Deep research") is a link into the site: its name.
  function promptOf(written) {
    const m = /^# Selected text:\s*\n([\s\S]*?)\n## My request:[ \t]*\n?([\s\S]*)$/.exec(written);
    const quotes = m ? m[1].split(/^## Selection \d+[ \t]*$/m).map(q => q.trim()).filter(Boolean) : [];
    const text = (quotes.length ? m[2] : written).replace(/(\S)?\[\$([^\]\n]+)\]\((?!https?:)[a-z][\w+.-]*:\/\/[^)\s]*\)/gi, (_, before, name) => (before ? `${before} ${name}` : name));
    return { quotes, text: text.trim() };
  }

  // ---- pictures ---------------------------------------------------------------------------------------------------
  // The pictures in the message of a tool that were made for the user, as { pointer, alt }. Pages of an uploaded file, which
  // ChatGPT looks at while it reads the file, come from its file search or stand beside the text read from them.
  const POINTER = /^(?:file-service|sediment):\/\/[\w-]/;
  function madeFor(message) {
    const meta = object(message.metadata), content = object(message.content), parts = list(content.parts);
    if (content.content_type === 'execution_output') { // an older chart by Python
      return list(object(meta.aggregate_result).messages).filter(m => m?.message_type === 'image' && POINTER.test(m.image_url)).map(m => ({ pointer: m.image_url, alt: '' }));
    }
    if (meta.command === 'context_stuff' || /^(?:file_search|myfiles_browser)/.test(string(object(message.author).name))) return [];
    const pictures = parts.filter(p => p?.content_type === 'image_asset_pointer' && POINTER.test(p.asset_pointer)), made = pictures.filter(p => p.metadata?.dalle || p.metadata?.generation);
    return (made.length || parts.some(p => string(p).trim()) ? made : pictures).map(p => ({ pointer: p.asset_pointer, alt: altOf(p) }));
  }
  const altOf = picture => { const { dalle, generation } = object(picture.metadata); return (string(object(dalle).prompt) || string(object(generation).prompt)).replace(/\s+/g, ' ').trim().slice(0, 300); };

  // ---- Canvas -----------------------------------------------------------------------------------------------------
  // Documents beside the chat, made with their whole text and then changed by patterns: a call of ChatGPT, then the reply
  // of the tool, which names the document or says that the call failed. read(message) returns the document that a message
  // finishes a change of, as { id, title, kind, language, content, sure }, or null. sure: false after a change that cannot
  // be repeated with certainty; the pattern of a chat is never run, because it could stop the page.
  const WHOLE = /^(?:\(\?s\))?\^?(?:\.|\[\\s\\S\])[*+]\$?$/;
  // A pattern without repetition, choice or group is a row of characters, null standing for "." (any one); else null.
  function signs(pattern) {
    const out = [];
    for (const [, escaped, sign] of pattern.matchAll(/\\([\s\S])|([\s\S])/g)) {
      if (escaped ? /[^\Wnt]/.test(escaped) : /[*+?^${}()|[\]\\]/.test(sign)) return null;
      out.push(escaped ? { n: '\n', t: '\t' }[escaped] || escaped : sign === '.' ? null : sign);
    }
    return out.length ? out : null;
  }
  // text with the first place these characters stand at (or every one) replaced, or null when there is none.
  function put(text, row, by, all) {
    let out = '', at = 0;
    for (let i = 0; i <= text.length - row.length; i++) {
      if (!row.every((sign, k) => (sign === null ? text[i + k] !== '\n' : text[i + k] === sign))) continue;
      out += text.slice(at, i) + by;
      at = i + row.length;
      if (!all) break;
      i = at - 1;
    }
    return at ? out + text.slice(at) : null;
  }
  function canvases() {
    const docs = new Map();
    let call = null, open = ''; // open: the document last touched
    const shape = type => (/^code\//.test(type) ? { kind: 'code', language: type.slice(5) } : { kind: 'markdown', language: '' });
    function finish({ make, data }, reply) {
      if (reply.is_failure === true || reply.error_type) return null;
      const id = string(reply.textdoc_id) || (make ? `canvas ${docs.size}` : open);
      let doc = docs.get(id);
      if (make) doc = { id, title: string(data.name), ...shape(string(data.type)), content: string(data.content), sure: true };
      if (!doc) return null;
      for (const change of make ? [] : list(data.updates).map(object)) {
        const pattern = string(change.pattern), by = string(change.replacement), whole = WHOLE.test(pattern), row = whole ? null : signs(pattern);
        const content = whole ? by : pattern === '$' ? doc.content + by : row && put(doc.content, row, by, change.multiple === true); // "$": added at the end
        doc = content === null ? { ...doc, sure: false } : { ...doc, content, sure: whole || doc.sure };
      }
      if (string(reply.title)) doc = { ...doc, title: reply.title };
      docs.set(id, doc);
      open = id;
      return doc;
    }
    return {
      read(message) {
        const author = object(message.author), to = string(message.recipient), waiting = call;
        call = null;
        if (author.role === 'tool' && /^(?:canmore|\w*canvas\w*)\./.test(string(author.name))) return waiting && finish(waiting, object(object(message.metadata).canvas));
        const done = waiting && finish(waiting, {}); // a call whose reply is not in the chat
        const does = author.role === 'assistant' && /^(?:canmore|\w*canvas\w*)\.(create|update|rewrite)_\w+$/.exec(to)?.[1];
        if (does) {
          const content = object(message.content), data = parsed(string(content.text) || list(content.parts).filter(string).join(''));
          if (does === 'rewrite' && string(data.content)) data.updates = [{ pattern: '.*', replacement: data.content }];
          call = { make: does === 'create', data };
        }
        return done;
      },
    };
  }

  self.DocShiftChatGPT = { cite, learnPages, markdownOf, drafts, report, reportReady, promptOf, madeFor, altOf, canvases };
})();
