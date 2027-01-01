// Turns whatever a platform adapter produced into one clean, safe form: semantic HTML with math marked as
// <span data-latex="…" data-display="inline|block"> and pictures as <img src alt>. Only the tags below survive;
// anything else is unwrapped (its text kept) or, for page chrome and active content, dropped. The result is what
// every format is made from.
(() => {
  const DS = self.DocShift = self.DocShift || {};

  const KEEP = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'strong', 'em', 'del', 'a', 'br', 'hr', 'sup', 'sub']);
  const RENAME = { b: 'strong', i: 'em', s: 'del', strike: 'del' };
  const DROP = new Set(['script', 'style', 'template', 'button', 'svg', 'video', 'audio', 'iframe',
    'canvas', 'noscript', 'select', 'textarea', 'object', 'embed', 'math', 'annotation', 'mat-icon', 'link', 'meta', 'head']);
  // A picture's address: the web, a picture already in memory (data:, or blob: from the chat page), or "asset:"
  // followed by an id the chat site's adapter turns into an address when the file is made (ChatGPT's files).
  // An <img> with any other address is dropped. Nothing is loaded here: the template below is inert.
  const IMG_SRC = /^(?:https?:\/\/[^\s"]+|blob:https:\/\/[^\s"]+|data:image\/(?:png|jpeg|gif|webp|bmp|avif|svg\+xml);base64,[A-Za-z0-9+/=]+|asset:[\w:/.-]{1,1200})$/i;

  function cleanNode(src, doc) {
    const out = doc.createDocumentFragment();
    // A checkbox becomes "☑ " or "☐ " below; the space that follows it in the page is dropped, or there would be two.
    let box = false;
    for (const n of src.childNodes) {
      const afterBox = box;
      box = false;
      if (n.nodeType === 3) { out.append(doc.createTextNode(afterBox ? n.nodeValue.replace(/^\s+/, '') : n.nodeValue)); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.localName;
      if (tag === 'span' && n.hasAttribute('data-latex')) {
        if (n.closest('code')) { out.append(doc.createTextNode(source(n))); continue; }
        const s = doc.createElement('span');
        s.setAttribute('data-latex', n.getAttribute('data-latex'));
        s.setAttribute('data-display', n.getAttribute('data-display') === 'block' ? 'block' : 'inline');
        out.append(s); continue;
      }
      if (tag === 'img') { const img = cleanImg(n, doc); if (img) out.append(img); continue; }
      if (tag === 'input') {
        if (n.getAttribute('type') === 'checkbox') { out.append(doc.createTextNode(n.hasAttribute('checked') ? '☑ ' : '☐ ')); box = true; }
        continue;
      }
      if (DROP.has(tag) || n.getAttribute('aria-hidden') === 'true' || n.getAttribute('role') === 'button') continue;
      const name = RENAME[tag] || tag;
      if (!KEEP.has(name)) { out.append(cleanNode(n, doc)); continue; }
      const el = doc.createElement(name);
      if (name === 'a') {
        const href = n.getAttribute('href') || '';
        if (/^(https?:|mailto:)/i.test(href)) el.setAttribute('href', href);
      }
      if (name === 'ol' && /^\d{1,9}$/.test(n.getAttribute('start') || '')) el.setAttribute('start', n.getAttribute('start'));
      if (name === 'li' && startsWithBox(n)) el.setAttribute('data-task', '');
      // The side a table column is set to (|---:| in Markdown). Without one, a cell stands on the left.
      if (name === 'th' || name === 'td') {
        const side = /^(?:center|right)$/i.exec(n.style?.textAlign || n.getAttribute('align') || '');
        if (side) el.setAttribute('align', side[0].toLowerCase());
      }
      if (name === 'code') {
        const lang = /(?:^|\s)language-([\w+#.-]+)/.exec(n.getAttribute('class') || '');
        if (lang) el.setAttribute('class', 'language-' + lang[1]);
        if (src.localName === 'pre' || n.closest?.('pre')) { el.textContent = codeText(n); out.append(el); continue; }
      }
      if (name === 'pre' && !n.querySelector('code')) { const c = doc.createElement('code'); c.textContent = codeText(n); el.append(c); out.append(el); continue; }
      el.append(cleanNode(n, doc));
      out.append(el);
    }
    return out;
  }

  // Code shows a formula as its LaTeX, in the marks it had or would have had.
  const source = n => (n.getAttribute('data-display') === 'block' ? `$$${n.getAttribute('data-latex')}$$` : `$${n.getAttribute('data-latex')}$`);
  function codeText(n) {
    if (n.nodeType === 1 && n.hasAttribute('data-latex')) return source(n);
    return n.firstChild ? [...n.childNodes].map(codeText).join('') : n.nodeType === 3 ? n.nodeValue : '';
  }

  // A task list item ("- [x] …") opens with its checkbox, on its own or at the start of its first paragraph.
  // Formats show such an item with the box alone, without a bullet before it.
  function startsWithBox(li) {
    for (let n = li.firstChild; n;) {
      if (n.nodeType === 3 && !n.nodeValue.trim()) { n = n.nextSibling; continue; }
      if (n.nodeType !== 1) return false;
      if (n.localName === 'input') return n.getAttribute('type') === 'checkbox';
      if (n.localName !== 'p') return false;
      n = n.firstChild;
    }
    return false;
  }

  function cleanImg(n, doc) {
    const src = (n.getAttribute('src') || '').trim();
    if (!IMG_SRC.test(src)) return null;
    const img = doc.createElement('img');
    img.setAttribute('src', src);
    const alt = (n.getAttribute('alt') || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (alt) img.setAttribute('alt', alt);
    return img;
  }

  // What stands in a list between its items belongs to the item before it, under which browsers show it.
  function intoItems(root) {
    for (const list of root.querySelectorAll('ul, ol')) {
      for (const n of [...list.childNodes]) {
        if (n.localName === 'li' || (n.nodeType === 3 && !n.data.trim())) continue;
        const before = n.previousElementSibling;
        if (n.localName === 'br') n.remove();
        else (before || list.insertBefore(root.ownerDocument.createElement('li'), n)).append(n);
      }
    }
  }

  // HTML string -> cleaned HTML string. All of it happens in the inert document of a template, so nothing runs or loads.
  function sanitize(html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const doc = tpl.content.ownerDocument;
    const box = doc.createElement('div');
    box.append(cleanNode(tpl.content, doc));
    intoItems(box);
    return box.innerHTML;
  }

  const escHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const escAttr = s => escHtml(s).replace(/"/g, '&quot;');

  // A prompt the user typed is plain text: keep its lines and paragraphs.
  function textToHtml(text) {
    return String(text).replace(/\r\n?/g, '\n').trim().split(/\n{2,}/)
      .map(p => '<p>' + escHtml(p).replace(/\n/g, '<br>') + '</p>').join('');
  }

  const imgHtml = im => im && im.src ? `<p><img src="${escAttr(im.src)}"${im.alt ? ` alt="${escAttr(im.alt)}"` : ''}></p>` : '';

  // A document made in the chat (a Claude artifact, a file the assistant wrote, ChatGPT's Canvas or draft) shown where it
  // was made, between two rules: its title, then the document itself (its headings two levels down, under the answer's
  // own), the code, or the picture.
  const lowerHeadings = html => html.replace(/<(\/?)h([1-6])\b/g, (_, slash, n) => `<${slash}h${Math.min(6, +n + 2)}`);
  // Changes that the chat does not hold, or not in a way that could be repeated with certainty. url: where Claude has the
  // document as it is now; null for a document of another site.
  const laterHtml = url => {
    const now = escHtml(XP.t('docCurrent', 'Current version in Claude'));
    const where = url === null ? '' : ` ${/^https:\/\//.test(url || '') ? `<a href="${escAttr(url)}">${now}</a>` : now}`;
    return `<p><em>${escHtml(XP.t('docLater', 'This document has later changes that are not shown here.'))}${where}</em></p>`;
  };
  // What no adapter could read, or this code could not convert, says so in its place instead of vanishing.
  const unreadHtml = doc => `<p><em>${escHtml(doc ? XP.t('docUnread', 'The text of this document could not be read.') : XP.t('partUnread', 'This part of the chat could not be read.'))}</em></p>`;
  const wordsIn = html => { const box = document.createElement('template'); box.innerHTML = html; return box.content.textContent.replace(/\s+/g, ' ').trim().toLowerCase(); };
  // A document that reads as text, as HTML; null for code and pictures.
  function documentHtml(a, unread) {
    if (a.kind === 'page') return DS.claudeWidgets.pageHtml(a.content || '', unread) || null;
    if (a.kind === 'html') return a.content || '';
    return a.kind === 'markdown' ? DS.math.markdownToHtml(a.content || '') : null;
  }
  function artifactHtml(a, unread) {
    if (a.kind === 'doc') return `<hr>${lowerHeadings(DS.claudeDocs.html(a, laterHtml))}<hr>`;
    const title = a.title ? `<p><strong>${escHtml(a.title)}</strong></p>` : '', note = a.later ? laterHtml(a.url) : '';
    if (a.unread) return `<hr>${title}${unread(true)}<hr>`;
    let body;
    const written = documentHtml(a, unread);
    if (written != null) {
      body = lowerHeadings(written);
      // A document usually opens with its name as a heading; then the name is not printed twice.
      const opening = /^\s*<(h[1-6])\b[^>]*>[\s\S]*?<\/\1>/.exec(body)?.[0];
      if (opening && a.title && wordsIn(opening) === wordsIn(title)) return `<hr>${opening}${note}${body.slice(opening.length)}<hr>`;
    }
    else if (a.kind === 'image') body = imgHtml({ src: a.src, alt: a.title });
    else if (!a.content) body = '';
    else body = `<pre><code${a.language ? ` class="language-${escAttr(a.language)}"` : ''}>${escHtml(a.content || '')}</code></pre>`;
    return `<hr>${title}${note}${body}<hr>`;
  }

  // unread(document): the line that stands for what could not be read.
  function partHtml(p, unread) {
    if (p.missing) return (p.title ? `<p><strong>${escHtml(p.title)}</strong></p>` : '') + unread();
    if (p.text != null) return textToHtml(p.text);
    if (p.quote != null) return `<blockquote>${textToHtml(p.quote)}</blockquote>`;
    if (p.markdown != null) return DS.math.markdownToHtml(p.markdown);
    if (p.html != null) return p.html;
    if (p.image) return imgHtml(p.image);
    if (p.artifact) return artifactHtml(p.artifact, unread);
    if (p.chart) return DS.claudeWidgets.chartHtml(p.chart, unread);
    if (p.widget) return lowerHeadings(DS.claudeWidgets.widgetHtml(p.widget, unread));
    return '';
  }
  // A part that cannot be converted leaves the others alone: its words come as they are, or a line stands for it.
  function partOrLine(p, unread) {
    try { return partHtml(p, unread); } catch {
      const words = p?.markdown ?? p?.artifact?.content;
      if (typeof words === 'string' && words.trim()) return textToHtml(words);
      return p?.artifact ? artifactHtml({ title: p.artifact.title, unread: true }, unread) : unread();
    }
  }

  // The numbered sources cited in an answer, in the order of the [n] marks the adapter put in the text.
  const sourcesHead = () => `<p><strong>${escHtml(XP.t('srcHeading', 'Sources'))}</strong></p>`;
  function sourcesHtml(sources) {
    const items = sources.filter(Boolean).map(s => {
      const url = /^https?:\/\//i.test(s.url || '') ? s.url : '';
      const title = String(s.title || '').trim();
      if (!url) return `<li>${escHtml(title || '—')}</li>`;
      return `<li>${title && title !== url ? escHtml(title) + ' ' : ''}<a href="${escAttr(url)}">${escHtml(url)}</a></li>`;
    });
    return `${sourcesHead()}<ol>${items.join('')}</ol>`;
  }

  // One message from an adapter -> { role, html, reasoning, attachments, unread, unreadDocs }.
  //   parts: [{ text } | { quote } | { markdown } | { html } | { image: { src, alt } } | { artifact: { title, kind, language, content, src, later, url } }
  //           | { chart } | { widget } | { missing: true, title }]
  //          (quote: the passage a prompt answers; an artifact of kind "html" is a piece of the page; one of kind "page" is
  //          HTML, shown as a document when it reads as one, see claude-widgets.js, also for chart and widget; one of kind
  //          "doc" holds the calls that made it instead, see claude-docs.js; "missing" is something of the chat that the
  //          adapter could not read, and an artifact with "unread" a document it has only the name of)
  //          in reading order (when an adapter has them); otherwise text (a prompt), markdown or html (an answer);
  //   images: pictures attached to a prompt, shown after its text;
  //   sources: [{ title, url }] cited in an answer as [1], [2]…; sourcesUnread: true when it has some that are not known;
  //   attachments: [{ name, text }] pasted text and files, printed in full at the end of the document;
  //   reasoning: the model's reasoning (Markdown), left out unless the user asks for it.
  // unread: how many lines of the message say that something could not be read; unreadDocs: how many of them stand for a
  // whole document.
  function toMessage(m) {
    const role = m.role === 'user' ? 'user' : 'assistant';
    let lost = 0, lostDocs = 0;
    const unread = doc => { lost++; if (doc) lostDocs++; return unreadHtml(doc); };
    const parts = Array.isArray(m.parts) ? m.parts : [m.html ? { html: m.html } : role === 'user' ? { text: m.text || '' } : { markdown: m.markdown || '' }];
    const images = (Array.isArray(m.images) ? m.images : []).map(image => ({ image }));
    let raw = [...parts, ...images].map(p => partOrLine(p, unread)).join('');
    if (Array.isArray(m.sources) && m.sources.length) raw += sourcesHtml(m.sources);
    else if (m.sourcesUnread) raw += sourcesHead() + unread();
    const out = { role, html: sanitize(raw) };
    if (lost) Object.assign(out, { unread: lost, unreadDocs: lostDocs });
    if (typeof m.reasoning === 'string' && m.reasoning.trim()) out.reasoning = sanitize(partOrLine({ markdown: m.reasoning }, unread));
    const attachments = (Array.isArray(m.attachments) ? m.attachments : [])
      .map(a => ({ name: String(a && a.name || '').trim().slice(0, 200), text: typeof a?.text === 'string' ? a.text : '' }))
      .filter(a => a.name || a.text);
    if (attachments.length) out.attachments = attachments;
    return out;
  }

  // Short plain preview for the message list in the dialog.
  function preview(html, max = 110) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    tpl.content.querySelectorAll('span[data-latex]').forEach(s => s.replaceWith(' ' + s.getAttribute('data-latex') + ' '));
    tpl.content.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, pre, tr, br').forEach(b => b.append(' '));
    const t = tpl.content.textContent.replace(/\s+/g, ' ').trim();
    return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
  }

  DS.normalize = { sanitize, textToHtml, toMessage, preview, escHtml };
})();
