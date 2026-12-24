// ChatGPT adapter. The page markup changes often, so the conversation is not read from the page: it comes from
// the same JSON the site itself loads, requested here with the user's own session (same origin only).
// The access token is kept in memory for at most a minute (the conversation, then its pictures) and is never
// stored or logged.
(() => {
  const { getJson, fail } = self.DocShift;
  const ID = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:/|$)';
  // /c/<id>, also under a custom GPT or a project: /g/g-…/c/<id>, /g/g-p-…/c/<id>
  const CHAT = new RegExp('/c/' + ID, 'i');
  // A public link to somebody's chat: /share/<id>, in a workspace /share/e/<id>
  const SHARED = new RegExp('^/share/(?:e/)?' + ID, 'i');

  const chatId = loc => CHAT.exec(loc.pathname)?.[1] || null;
  const sharedId = loc => SHARED.exec(loc.pathname)?.[1] || null;
  const conversationId = loc => sharedId(loc) || chatId(loc);

  // A temporary chat, or one held without signing in, never gets an address of its own and is not kept in the
  // user's account, so the site has nothing to hand over. A signed-in user's new chat is at / too, but only until
  // its first answer.
  async function unsaved(loc) {
    if (conversationId(loc)) return false;
    if (new URLSearchParams(loc.search).get('temporary-chat') === 'true') return true;
    if (loc.pathname !== '/' || !document.querySelector('[data-message-author-role]')) return false;
    return accessToken().then(() => false, e => e.code === 'signed_out');
  }

  let memo = null; // { token, until }
  async function accessToken() {
    if (memo && Date.now() < memo.until) return memo.token;
    const session = await getJson('/api/auth/session');
    const token = session && session.accessToken;
    if (!token) throw fail('signed_out');
    memo = { token, until: Date.now() + 60000 };
    return token;
  }

  // The branch the user is looking at: from current_node up to the root, then reversed.
  function branch(data) {
    const map = data.mapping || {};
    const path = [];
    const seen = new Set();
    let id = data.current_node;
    while (id && map[id] && !seen.has(id)) { seen.add(id); path.push(map[id]); id = map[id].parent; }
    return path.reverse();
  }

  // ---- pictures -------------------------------------------------------------------------------------------------
  // A picture in a message is a pointer to the site's file service ("file-service://file-…" or "sediment://file_…").
  // It becomes "asset:<pointer>" in the conversation and is turned into a download address only when a file with
  // pictures is made (assetUrl below), because those addresses are signed and expire.
  const isImage = p => p && typeof p === 'object' && p.content_type === 'image_asset_pointer' && typeof p.asset_pointer === 'string';
  const imageOf = p => ({ src: 'asset:' + p.asset_pointer, alt: String(p.metadata?.dalle?.prompt || '').trim().slice(0, 300) });

  let shownId = null; // the conversation last read, whose pictures the dialog asks for; none for most shared links
  let reads = 0;
  // The routes the site uses for a file of a conversation, tried in turn; 404 means "try the next one".
  async function assetUrl(pointer) {
    const m = /^(file-service|sediment):\/\/([\w-]+)$/.exec(pointer);
    if (!m || !shownId) return '';
    const id = encodeURIComponent(m[2]);
    const cid = encodeURIComponent(shownId);
    const attachment = `/backend-api/conversation/${cid}/attachment/${id}/download`;
    const download = `/backend-api/files/download/${id}?conversation_id=${cid}&inline=false`;
    const routes = m[1] === 'sediment' ? [attachment, download] : [`/backend-api/files/${id}/download`, attachment, download];
    const headers = { Authorization: 'Bearer ' + await accessToken() };
    for (const path of routes) {
      let r;
      try { r = await fetch(path, { credentials: 'include', headers, signal: AbortSignal.timeout(30000) }); } catch { return ''; }
      if (r.status === 404 || r.status === 410) continue;
      if (!r.ok) return '';
      const j = await r.json().catch(() => null);
      const url = j && j.status !== 'error' && (j.download_url || j.url);
      if (typeof url === 'string' && url) return new URL(url, location.origin).href;
    }
    return '';
  }

  // ---- citations ------------------------------------------------------------------------------------------------
  // ChatGPT writes widgets into the text between private-use marks: U+E200 opens one, U+E202 separates its fields,
  // U+E201 closes it. message.metadata.content_references describes each one by the exact mark ("matched_text"):
  // a citation lists the pages it cites (items[].url and title), the end-of-answer list its sources[]. Each cited
  // page gets a number in the answer, shown as a linked [n] where it was cited, and the answer ends with the list.
  // An entity keeps its name and an inline link its label; carousels and other widgets are left out.
  const mdUrl = u => u.replace(/[()\s<>|]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
  const entityName = json => { try { const a = JSON.parse(json); return typeof a[1] === 'string' ? a[1] : ''; } catch { return ''; } };

  function cite(text, meta, turn) {
    let s = String(text).replace(/[]/g, '');
    const number = (url, title) => {
      if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return 0;
      if (!turn.cited.has(url)) { turn.sources.push({ url, title: String(title || '').trim() }); turn.cited.set(url, turn.sources.length); }
      return turn.cited.get(url);
    };
    const marks = list => [...new Set(list.map(x => x && number(x.url, x.title)).filter(Boolean))]
      .map(n => `[[${n}]](${mdUrl(turn.sources[n - 1].url)})`).join('');

    // Older answers: metadata.citations with character ranges ("【4†source】"). Numbered in reading order, then
    // replaced from the end so the earlier ranges stay valid; a range overlapping the one after it is skipped.
    // A string counts an emoji as two. Where the ranges count it as one, they are moved on by the emoji before them.
    const starts = []; // where each character of the text begins, needed only when some take two places
    if (/[\ud800-\udbff]/.test(s)) { let at = 0; for (const ch of s) { starts.push(at); at += ch.length; } starts.push(at); }
    const markAt = (from, to) => /^\s*[\ue200-\ue2ff【]/.test(s.slice(from, to));
    const place = c => (starts.length && c && starts[c.end_ix] !== undefined && starts[c.start_ix] !== undefined && !markAt(c.start_ix, c.end_ix)
      && markAt(starts[c.start_ix], starts[c.end_ix]) ? { ...c, start_ix: starts[c.start_ix], end_ix: starts[c.end_ix] } : c);
    const ranged = (Array.isArray(meta?.citations) ? meta.citations : []).map(place)
      .filter(c => Number.isInteger(c?.start_ix) && Number.isInteger(c?.end_ix) && c.end_ix > c.start_ix && c.end_ix <= s.length)
      .sort((a, b) => a.start_ix - b.start_ix)
      .filter((c, i, all) => !all[i + 1] || c.end_ix <= all[i + 1].start_ix);
    const rangedMarks = ranged.map(c => marks([{ url: c.metadata?.url, title: c.metadata?.title }]));
    for (let i = ranged.length - 1; i >= 0; i--) {
      s = s.slice(0, ranged[i].start_ix) + (rangedMarks[i] ? ' ' + rangedMarks[i] : '') + s.slice(ranged[i].end_ix);
    }

    // Only real marks are replaced: some references (the end-of-answer list) give a plain space as their text.
    const isMark = t => /[-]|【/.test(t);
    const refs = (Array.isArray(meta?.content_references) ? meta.content_references : [])
      .filter(r => r && typeof r.matched_text === 'string' && r.matched_text)
      .sort((a, b) => b.matched_text.length - a.matched_text.length); // a mark that contains another goes first
    // Numbers follow the order of the text, so find where each reference first appears.
    const order = refs.map(r => ({ r, at: s.indexOf(r.matched_text) })).sort((a, b) => (a.at < 0) - (b.at < 0) || a.at - b.at);
    const replacement = new Map();
    for (const { r } of order) {
      if (r.type === 'sources_footnote' || r.type === 'url') continue; // an inline link: its mark is read below
      const pages = [...(Array.isArray(r.items) ? r.items : []), ...(r.url ? [{ url: r.url, title: r.title }] : [])];
      const m = marks(pages);
      replacement.set(r, m ? ' ' + m : r.type === 'entity' ? entityName(r.matched_text.split('')[1] || '') : '');
    }
    for (const r of refs) {
      if (r.type === 'sources_footnote') (Array.isArray(r.sources) ? r.sources : []).forEach(x => number(x?.url, x?.title));
      if (r.type !== 'url' && isMark(r.matched_text)) s = s.split(r.matched_text).join(replacement.get(r) || '');
    }
    s = s.replace(/entity([^]*)/g, (_, json) => entityName(json));
    s = s.replace(/url([^]*)([^]+)/g,
      (_, label, url) => (/^https?:\/\//i.test(url) ? `[${label || url}](${mdUrl(url)})` : label));
    return s.replace(/[^]*/g, '').replace(/[-]/g, '');
  }

  // ---- messages -------------------------------------------------------------------------------------------------
  // One assistant turn collects everything between two prompts: answers (a reply split around a tool call stays one
  // turn) and generated pictures, which arrive as tool messages.
  function toMessages(data) {
    const out = [];
    let model = '';
    const turn = () => {
      const last = out[out.length - 1];
      if (last && last.role === 'assistant') return last;
      const t = { role: 'assistant', parts: [], sources: [], cited: new Map() };
      out.push(t);
      return t;
    };
    for (const node of branch(data)) {
      const m = node.message;
      const role = m?.author?.role;
      const type = m?.content?.content_type;
      if (!m || m.metadata?.is_visually_hidden_from_conversation) continue;
      const parts = Array.isArray(m.content?.parts) ? m.content.parts : [];
      if (role === 'user') {
        if (type !== 'text' && type !== 'multimodal_text') continue;
        const text = parts.filter(p => typeof p === 'string').join('\n\n').trim();
        const images = parts.filter(isImage).map(imageOf);
        const attachments = (Array.isArray(m.metadata?.attachments) ? m.metadata.attachments : [])
          .filter(a => a && typeof a.name === 'string' && !/^image\//.test(a.mime_type || '')).map(a => ({ name: a.name }));
        if (text || images.length || attachments.length) out.push({ role: 'user', text, images, attachments });
      } else if (role === 'assistant') {
        if (m.recipient && m.recipient !== 'all') continue; // a tool call, not an answer
        if (type !== 'text' && type !== 'multimodal_text') continue;
        if (m.metadata?.model_slug) model = m.metadata.model_slug;
        const t = turn();
        const md = cite(parts.filter(p => typeof p === 'string').join('\n\n'), m.metadata, t).trim();
        if (md) t.parts.push({ markdown: md });
        parts.filter(isImage).forEach(p => t.parts.push({ image: imageOf(p) }));
      } else if (role === 'tool' && type === 'multimodal_text' && parts.some(isImage)) {
        const t = turn();
        parts.filter(isImage).forEach(p => t.parts.push({ image: imageOf(p) }));
      }
    }
    const messages = out.filter(m => m.role === 'user' || m.parts.length)
      .map(m => (m.role === 'user' ? m : { role: 'assistant', parts: m.parts, sources: m.sources }));
    return { messages, model };
  }

  async function read() {
    const mine = ++reads;
    const shared = sharedId(location);
    const id = shared || chatId(location);
    if (!id) throw fail('not_conversation');
    // A shared link opens for everybody, so its chat is asked for without a token when the user is not signed in.
    const token = await accessToken().catch(e => { if (shared && e.code === 'signed_out') return ''; throw e; });
    const data = await getJson((shared ? '/backend-api/share/' : '/backend-api/conversation/') + id, token ? { Authorization: 'Bearer ' + token } : {});
    const { messages, model } = toMessages(data);
    if (!messages.length) throw fail('empty');
    // A slow answer for a chat the user has left must not take over the pictures of the one open now.
    if (mine === reads) shownId = shared ? data.backing_conversation_id || null : id;
    return {
      title: data.title || '',
      created: typeof data.create_time === 'number' ? Math.round(data.create_time * 1000) : null,
      model,
      messages,
    };
  }

  // cite is also what the site's export viewer reads the citations of an export with (site/_files/chatgpt-export-viewer/).
  self.DocShiftAdapter = { site: 'chatgpt', conversationId, unsaved, read, assetUrl, cite };
})();
