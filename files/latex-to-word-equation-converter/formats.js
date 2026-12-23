// The other export formats, made from the same clean HTML: Markdown, plain text and a standalone HTML file.
// Markdown keeps math as $…$ and $$…$$ (display math on lines of its own), the form Obsidian and most Markdown
// editors render, and starts with front matter (title, date, address of the chat, model) for note apps.
(() => {
  const DS = self.DocShift = self.DocShift || {};
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const parse = html => { const t = document.createElement('template'); t.innerHTML = html; return t.content; };
  const isBlockMath = n => n.nodeType === 1 && n.localName === 'span' && n.getAttribute('data-display') === 'block';

  // ---- Markdown ---------------------------------------------------------------------------------------------
  const mdEscape = s => s.replace(/([\\`*_$[\]<>~])/g, '\\$1');
  const mdUrl = u => u.replace(/[()\s]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));

  // Markdown reads ** and * as marks only right next to the text and within one paragraph: spaces at the ends stay
  // outside, and a blank piece or one with display math in it goes without marks.
  const mdMark = (mark, s) => { const t = s.trim(); return !t || s.includes('\n\n') ? s : s.replace(t, () => mark + t + mark); };

  function mdInline(node, plain) {
    let s = '';
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { s += plain ? n.nodeValue.replace(/\s+/g, ' ') : mdEscape(n.nodeValue.replace(/\s+/g, ' ')); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.localName;
      if (tag === 'span' && n.hasAttribute('data-latex')) {
        // Inline math must not start or end with a space, nor break a line, or note apps show it as text.
        const l = n.getAttribute('data-latex').trim();
        s += isBlockMath(n) ? `\n\n$$\n${l}\n$$\n\n` : `$${l.replace(/\s*\n\s*/g, ' ')}$`;
        continue;
      }
      const inner = () => mdInline(n, plain);
      if (tag === 'img') {
        // The dialog has already given every picture a web address for Markdown, or replaced it with a note.
        const src = n.getAttribute('src') || '';
        const alt = n.getAttribute('alt') || '';
        if (plain) s += alt ? `[${alt}]` : '';
        else if (/^https?:\/\//i.test(src)) s += `![${alt.replace(/[[\]\\]/g, '\\$&')}](${mdUrl(src)})`;
        continue;
      }
      if (tag === 'br') s += plain ? '\n' : '  \n';
      else if (plain) s += inner();
      else if (tag === 'strong') s += mdMark('**', inner());
      else if (tag === 'em') s += mdMark('*', inner());
      else if (tag === 'del') s += mdMark('~~', inner());
      else if (tag === 'code') {
        const t = n.textContent;
        const ticks = '`'.repeat(Math.max(0, ...(t.match(/`+/g) || []).map(x => x.length)) + 1);
        s += ticks + (/^`|`$/.test(t) ? ' ' + t + ' ' : t) + ticks;
      } else if (tag === 'a' && n.getAttribute('href')) {
        // A citation ("[1]" linking its source) keeps its brackets outside the link: escaped brackets, \[1\], would
        // read as \[ … \] display math in Markdown apps that render LaTeX.
        const cited = /^\[(\d{1,3})\]$/.exec(n.textContent);
        s += cited && !plain ? `[[${cited[1]}](${mdUrl(n.getAttribute('href'))})]` : `[${inner()}](${mdUrl(n.getAttribute('href'))})`;
      }
      else s += inner();
    }
    return s;
  }

  function mdBlocks(node, plain) {
    const out = [];
    let inline = '';
    const flush = () => { const t = inline.trim(); if (t) out.push(t); inline = ''; };
    for (const n of node.childNodes) {
      const tag = n.nodeType === 1 ? n.localName : '';
      if (/^h[1-6]$/.test(tag)) { flush(); out.push((plain ? '' : '#'.repeat(+tag[1]) + ' ') + mdInline(n, plain).trim()); }
      else if (tag === 'p') { flush(); out.push(mdInline(n, plain).trim()); }
      else if (tag === 'ul' || tag === 'ol') { flush(); out.push(mdList(n, plain)); }
      else if (tag === 'pre') {
        flush();
        const code = n.textContent.replace(/\n$/, '');
        const lang = (/language-([\w+#.-]+)/.exec(n.querySelector('code')?.getAttribute('class') || '') || [])[1] || '';
        const fence = '`'.repeat(Math.max(3, ...(code.match(/^`{3,}/gm) || []).map(x => x.length + 1)));
        out.push(plain ? code : `${fence}${lang}\n${code}\n${fence}`);
      } else if (tag === 'blockquote') { flush(); out.push(mdBlocks(n, plain).split('\n').map(l => (l ? '> ' + l : '>')).join('\n')); }
      else if (tag === 'table') { flush(); out.push(mdTable(n, plain)); }
      else if (tag === 'hr') { flush(); out.push(plain ? '———' : '---'); }
      else if (isBlockMath(n)) { flush(); const l = n.getAttribute('data-latex').trim(); out.push(`$$\n${l}\n$$`); }
      else if (tag === 'div' || tag === 'li') { flush(); out.push(mdBlocks(n, plain)); }
      else if (n.nodeType === 3) inline += plain ? n.nodeValue : mdEscape(n.nodeValue);
      else if (n.nodeType === 1) inline += mdInline({ childNodes: [n] }, plain);
    }
    flush();
    return out.filter(Boolean).join('\n\n');
  }

  function mdList(list, plain) {
    const ordered = list.localName === 'ol';
    let k = parseInt(list.getAttribute('start') || '1', 10) || 1;
    const items = [];
    for (const li of list.children) {
      if (li.localName !== 'li') continue;
      const marker = ordered ? `${k++}. ` : '- ';
      const pad = ' '.repeat(marker.length);
      let body = mdBlocks(li, plain).replace(/\n\n(?=\s*(?:[-*]|\d+\.) )/g, '\n');
      // A task item goes back to Markdown's own "[x]" / "[ ]", which note apps show as a checkbox.
      if (!plain && li.hasAttribute('data-task')) body = body.replace(/^([☑☐]) /, (_, b) => (b === '☑' ? '[x] ' : '[ ] '));
      items.push(marker + body.split('\n').map((l, i) => (i && l ? pad + l : l)).join('\n'));
    }
    return items.join('\n');
  }

  function mdTable(t, plain) {
    const rows = [...t.querySelectorAll('tr')].map(r => [...r.children].map(c => mdInline(c, plain).trim().replace(/\|/g, '\\|').replace(/\n+/g, ' ')));
    if (!rows.length) return '';
    if (plain) return rows.map(r => r.join('\t')).join('\n');
    const cols = Math.max(...rows.map(r => r.length));
    const line = r => '| ' + Array.from({ length: cols }, (_, i) => r[i] || '').join(' | ') + ' |';
    return [line(rows[0]), '|' + ' --- |'.repeat(cols), ...rows.slice(1).map(line)].join('\n');
  }

  // Front matter for note apps. Values are written as JSON strings, which YAML reads as quoted strings.
  function frontMatter(meta) {
    const lines = Object.entries(meta).filter(([, v]) => v).map(([k, v]) => `${k}: ${k === 'date' ? v : JSON.stringify(String(v))}`);
    return lines.length ? ['---', ...lines, '---'].join('\n') : '';
  }

  // conv: { title, dateText, names, messages: [{ role, html }], appendix: html or null,
  //         meta: { title, date (YYYY-MM-DD), source, model } for Markdown's front matter }
  // opts: { includeTitle, labels }
  function compose(conv, opts, plain) {
    const parts = [];
    if (!plain && conv.meta) parts.push(frontMatter(conv.meta));
    if (opts.includeTitle) {
      parts.push(plain ? conv.title : '# ' + mdEscape(conv.title));
      if (conv.dateText) parts.push(plain ? conv.dateText : '*' + mdEscape(conv.dateText) + '*');
    }
    for (const m of conv.messages) {
      if (opts.labels) parts.push(plain ? `[${m.role === 'user' ? conv.names.user : conv.names.assistant}]` : `**${mdEscape(m.role === 'user' ? conv.names.user : conv.names.assistant)}**`);
      parts.push(mdBlocks(parse(m.html), plain));
      if (!opts.labels) parts.push(plain ? '—' : '---');
    }
    if (!opts.labels) parts.pop();
    if (conv.appendix) parts.push(plain ? '———' : '---', mdBlocks(parse(conv.appendix), plain));
    return parts.filter(Boolean).join('\n\n').replace(/\n{3,}/g, '\n\n') + '\n';
  }

  const toMarkdown = (conv, opts) => compose(conv, opts, false);
  const toText = (conv, opts) => compose(conv, opts, true);

  // ---- HTML with MathML -------------------------------------------------------------------------------------
  // Replaces math spans with MathML from temml. Returns the HTML and how many formulas fell back to LaTeX text.
  function withMathml(html) {
    const frag = parse(html);
    let fallbacks = 0;
    frag.querySelectorAll('span[data-latex]').forEach(s => {
      const latex = s.getAttribute('data-latex');
      const block = s.getAttribute('data-display') === 'block';
      try {
        const t = document.createElement('template');
        t.innerHTML = DS.math.latexToMathml(latex, block);
        s.replaceWith(t.content);
      } catch {
        fallbacks++;
        const c = document.createElement('code');
        c.className = 'tex-fallback';
        c.textContent = latex;
        s.replaceWith(c);
      }
    });
    const box = document.createElement('div');
    box.append(frag);
    return { html: box.innerHTML, fallbacks };
  }

  const DOC_CSS = `
    body { font: 16px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #0f172a; max-width: 820px; margin: 40px auto; padding: 0 20px; }
    h1.title { font-size: 30px; margin: 0 0 4px; } .meta { color: #64748b; margin: 0 0 28px; }
    .label { font-weight: 700; color: #2563eb; margin: 28px 0 6px; font-size: 14px; }
    .turn.user { background: #f8fafc; border-left: 3px solid #cbd5e1; padding: 2px 14px; }
    pre { background: #f3f4f6; border: 1px solid #e5e7eb; padding: 12px; overflow: auto; border-radius: 6px; }
    code { font-family: Consolas, "Cascadia Mono", Menlo, monospace; font-size: .92em; }
    :not(pre) > code { background: #f1f5f9; padding: 1px 4px; border-radius: 4px; }
    table { border-collapse: collapse; margin: 12px 0; } th, td { border: 1px solid #bfbfbf; padding: 6px 10px; text-align: left; } th { background: #f2f4f7; }
    blockquote { margin: 12px 0; padding: 2px 14px; border-left: 3px solid #cbd5e1; color: #475569; }
    mtd.tml-right { text-align: right; text-align: -webkit-right; } mtd.tml-left { text-align: left; text-align: -webkit-left; } ul > li[data-task] { list-style: none; }
    math[display="block"] { margin: 12px 0; } hr { border: 0; border-top: 1px solid #d0d4da; margin: 24px 0; }
    img { max-width: 100%; height: auto; } .appendix { margin-top: 48px; border-top: 1px solid #d0d4da; }`;

  function toHtml(conv, opts, lang) {
    let fallbacks = 0;
    const body = [];
    if (opts.includeTitle) {
      body.push(`<h1 class="title">${esc(conv.title)}</h1>`);
      if (conv.dateText) body.push(`<p class="meta">${esc(conv.dateText)}</p>`);
    }
    conv.messages.forEach((m, i) => {
      const r = withMathml(m.html);
      fallbacks += r.fallbacks;
      if (opts.labels) body.push(`<p class="label">${esc(m.role === 'user' ? conv.names.user : conv.names.assistant)}</p>`);
      else if (i) body.push('<hr>');
      body.push(`<section class="turn ${m.role}">${r.html}</section>`);
    });
    if (conv.appendix) {
      const r = withMathml(conv.appendix);
      fallbacks += r.fallbacks;
      body.push(`<section class="appendix">${r.html}</section>`);
    }
    const html = `<!doctype html>\n<html lang="${esc(lang || 'en')}">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
      `<title>${esc(conv.title)}</title>\n<style>${DOC_CSS}</style>\n</head>\n<body>\n${body.join('\n')}\n</body>\n</html>\n`;
    return { html, fallbacks };
  }

  DS.formats = { toMarkdown, toText, toHtml, withMathml, DOC_CSS };
})();
