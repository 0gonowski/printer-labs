// The other export formats, made from the same clean HTML: Markdown, plain text and a standalone HTML file.
// Markdown keeps math as $…$ and $$…$$ (display math on lines of its own), the form Obsidian and most Markdown
// editors render, and starts with front matter (title, date, address of the chat, model) for note apps.
(() => {
  const DS = self.DocShift = self.DocShift || {};
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const parse = html => { const t = document.createElement('template'); t.innerHTML = html; return t.content; };
  // White space counts as one space, but not the wide one with which Chinese and Japanese paragraphs begin.
  const oneSpace = s => s.replace(/[^\S\u3000]+/g, ' ');
  const isBlockMath = n => n.nodeType === 1 && n.localName === 'span' && n.getAttribute('data-display') === 'block';

  // ---- Markdown ---------------------------------------------------------------------------------------------
  // A number in brackets, such as a cited file ("[3]"), stays as it is: see the citations in mdInline.
  const mdEscape = s => s.replace(/\[\d{1,3}\](?![(:])|[\\`*_$[\]<>~]/g, m => (m.length > 1 ? m : '\\' + m));
  const mdUrl = u => u.replace(/[()\s]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));

  // Markdown reads ** and * as marks only right next to the text and within one paragraph: spaces at the ends stay
  // outside, and a blank piece or one with display math in it goes without marks. Nor does it read them between a
  // letter and a sign ("**Note:**text"), so there a sign at the end goes outside too, and what still cannot be marked
  // (a formula or code at the end) gets an HTML tag, which Markdown allows.
  const LETTER = /[\p{L}\p{N}]/u;
  function mdMark(n, mark, s) {
    const t = s.trim();
    if (!t || s.includes('\n\n')) return s;
    const before = s.startsWith(t) ? beside(n, 'previousSibling') : ' ', after = s.endsWith(t) ? beside(n, 'nextSibling') : ' ';
    const lead = LETTER.test(before) && !LETTER.test(t[0]) ? (/^[("'“‘„«¿¡]+/.exec(t) || [''])[0] : '';
    const rest = t.slice(lead.length);
    let tail = LETTER.test(after) && !LETTER.test(rest.at(-1)) ? (/[)"'”’»:;,.!?…]+$/.exec(rest) || [''])[0] : '';
    if (/\]\([^()\s]*$/.test(rest.slice(0, rest.length - tail.length))) tail = tail.slice(1); // the bracket that closes a link's address
    const core = rest.slice(0, rest.length - tail.length);
    if (!core) return s;
    const reads = (lead || !LETTER.test(before) || LETTER.test(core[0])) && (tail || !LETTER.test(after) || LETTER.test(core.at(-1)));
    return s.replace(t, () => lead + (reads ? mark + core + mark : `<${n.localName}>${core}</${n.localName}>`) + tail);
  }

  // The character next to a piece of text, or '' at the edge of its paragraph and beside a link, code or a formula,
  // whose own signs come first.
  function beside(n, side) {
    while (n && !n[side] && /^(strong|em|del|a|span|sub|sup)$/.test(n.parentNode?.localName || '')) n = n.parentNode;
    const next = n && n[side];
    if (!next || (next.nodeType === 1 && (!/^(strong|em|del|span|sub|sup)$/.test(next.localName) || next.hasAttribute('data-latex')))) return '';
    return (side === 'nextSibling' ? next.textContent.at(0) : next.textContent.at(-1)) || '';
  }

  // Two bold texts that touch, or one inside another, are one bold text: "**a****b**" would show its stars.
  function joinMarks(root) {
    for (const n of root.querySelectorAll('strong, em, del')) {
      if (n.parentElement?.closest(n.localName)) { n.replaceWith(...n.childNodes); continue; }
      while (n.nextSibling?.localName === n.localName) { n.append(...n.nextSibling.childNodes); n.nextSibling.remove(); }
    }
    return root;
  }

  function mdInline(node, plain) {
    let s = '';
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { s += plain ? oneSpace(n.nodeValue) : mdEscape(oneSpace(n.nodeValue)); continue; }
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
      else if (tag === 'strong') s += mdMark(n, '**', inner());
      else if (tag === 'em') s += mdMark(n, '*', inner());
      else if (tag === 'del') s += mdMark(n, '~~', inner());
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
    let k = Number(list.getAttribute('start') ?? 1);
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

  // A row of a Markdown table is one line, so the paragraphs, list items and lines of a cell are divided by <br>.
  const BREAK = '\ue1f2';
  function mdCell(c, plain) {
    c.querySelectorAll('br').forEach(n => n.replaceWith(BREAK));
    c.querySelectorAll('p, li, ul, ol, pre, blockquote, h1, h2, h3, h4, h5, h6').forEach(n => { if (n.previousElementSibling || n.previousSibling?.nodeValue.trim()) n.before(BREAK); });
    // A bar ends a cell, also inside a formula, and \| would become a bar there. A bar among the columns of an array has
    // no other name, so it is written \| like one in the text.
    if (!plain) c.querySelectorAll('span[data-latex]').forEach(n => n.setAttribute('data-latex', n.getAttribute('data-latex').replace(/(\\\\)|\\\|/g, (all, row) => row || '\\Vert ')
      .replace(/(\{array\}\s*(?:\[\w\]\s*)?\{[^{}]*\}|\\text\w*\s*\{[^{}]*\})|\|/g, (all, kept) => kept || '\\vert ')));
    const s = oneSpace(mdInline(c, plain)).replace(new RegExp(`(?:\\s*${BREAK})+\\s*`, 'g'), BREAK);
    return s.replace(new RegExp(`^${BREAK}|${BREAK}$`, 'g'), '').trim().replaceAll(BREAK, plain ? ' ' : '<br>');
  }

  function mdTable(t, plain) {
    const rows = [...t.querySelectorAll('tr')].map(r => [...r.children].map(c => mdCell(c, plain)));
    if (!rows.length) return '';
    if (plain) return rows.map(r => r.join('\t')).join('\n');
    for (const r of rows) r.forEach((s, i) => { r[i] = s.replace(/\|/g, '\\|'); });
    const cols = Math.max(...rows.map(r => r.length));
    const line = r => '| ' + Array.from({ length: cols }, (_, i) => r[i] || '').join(' | ') + ' |';
    const first = t.querySelector('tr').children;
    const rule = Array.from({ length: cols }, (_, i) => ({ center: ':---:', right: '---:' }[first[i]?.getAttribute('align')] || '---'));
    return [line(rows[0]), line(rule), ...rows.slice(1).map(line)].join('\n');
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
      parts.push(mdBlocks(joinMarks(parse(m.html)), plain));
      if (!opts.labels) parts.push(plain ? '—' : '---');
    }
    if (!opts.labels) parts.pop();
    if (conv.appendix) parts.push(plain ? '———' : '---', mdBlocks(joinMarks(parse(conv.appendix)), plain));
    return parts.filter(Boolean).join('\n\n').replace(/\n{3,}/g, '\n\n') + '\n';
  }

  const toMarkdown = (conv, opts) => compose(conv, opts, false);
  const toText = (conv, opts) => compose(conv, opts, true);

  // ---- Arabic, Hebrew, Persian, Urdu: writing from right to left ----------------------------------------------
  const THEIRS = '\\u0590-\\u08ff\\ufb1d-\\ufdff\\ufe70-\\ufefc', OURS = `(?![${THEIRS}])\\p{L}`;
  const LETTERS = /\p{L}/gu, THEIR_LETTERS = new RegExp(`(?=\\p{L})[${THEIRS}]`, 'gu');
  const count = (text, pattern) => (text.match(pattern) || []).length;
  const share = text => count(text, THEIR_LETTERS) / count(text, LETTERS); // NaN for a text without letters
  const isRightToLeft = text => share(text) > 0.3;

  // ---- Chinese, Japanese and Korean ---------------------------------------------------------------------------------
  // They share signs but draw them differently, so a file says which of them its text is in. Without that Word and the
  // browser take some signs from a font for another language, often in the middle of a word.
  // Common signs that only one way of writing Chinese has, and Japanese hardly ever. About every tenth sign of a Chinese text.
  const TRADITIONAL = /[們這對會來說國發關應實體學點數變當兩單證邊從經與樣麼總圖嗎沒讓譯讀寫聽賣區處據參權觀轉帶專傳價團廣斷氣滿狀獨稱續聲號覺輕顯驗灣臺錢擇擔擴檢歡歷歲營爭產盡稅舊裝豐醫險隱靜餘齊齡]/g;
  const SIMPLIFIED = /[们这个时对说发为过还进动关应开实现变设计题长两无则义单线类证结论边么吗让给请译语习读问间见样从经规标转专传价组统维编网记词试该调质资输运选错难项预验务场处头导总换构检测环电码确]/g;
  const EAST_ASIAN = '\\u3041-\\u30ff\\u3400-\\u9fff\\uac00-\\ud7a3', EAST_ASIAN_LETTERS = new RegExp(`[${EAST_ASIAN}]`, 'g');
  // Words in other letters. Thai, Lao, Khmer and Burmese have no spaces between them: there four signs count as one.
  const OTHER_WORDS = new RegExp(`[\\u0e00-\\u0eff\\u1000-\\u109f\\u1780-\\u17ff]{1,4}|(?:(?![${EAST_ASIAN}])[\\p{L}\\p{M}])+`, 'gu');
  function eastAsianLanguage(text) {
    const kana = count(text, /[\u3041-\u30ff]/g), hangul = count(text, /[\uac00-\ud7a3]/g), han = count(text, /[\u3400-\u9fff]/g);
    if (!kana && !hangul && !han) return '';
    if (hangul > kana + han) return 'ko-KR';
    const traditional = text.match(TRADITIONAL) || [], simplified = text.match(SIMPLIFIED) || [], chinese = [...traditional, ...simplified, ...(text.match(/[你您很吧呢哪她它吃找怎跟另啊]/g) || [])];
    // Chinese may quote more Japanese than it has text of its own, and Japanese names keep some old signs (國學院). What
    // can be either follows the browser, which knows what its owner reads.
    const own = String(navigator.language).slice(0, 2), few = kana > 10 * chinese.length;
    const japanese = own === 'zh' ? few && kana * 2 > han : few || (kana * 7 > han && (new Set(chinese).size < 4 || (own === 'ja' && kana > 3 * chinese.length)));
    if (japanese || (!chinese.length && own === 'ja')) return 'ja-JP';
    return traditional.length > simplified.length || (traditional.length === simplified.length && /^zh-(?:TW|HK|MO|Hant)/.test(navigator.language)) ? 'zh-TW' : 'zh-CN';
  }
  // Whether a text is mainly in these letters, each of which is a word or a good part of one.
  const isEastAsian = text => count(text, EAST_ASIAN_LETTERS) > count(text, OTHER_WORDS);
  // The language of these letters in a conversation, '' when it has none, and whether it is mainly written in them, its
  // code and addresses aside.
  function eastAsian(conv) {
    const text = [conv.title, conv.dateText, ...Object.values(conv.names || {}), ...conv.messages.map(m => m.html), conv.appendix].join('\n');
    const language = eastAsianLanguage(text), words = text.replace(/<(pre|code)\b[^>]*>[^]*?<\/\1>|<[^>]*>|https?:\/\/[!-~]+|&\w+;/g, ' ');
    return { language, mainly: !!language && isEastAsian(words) };
  }

  // The words of a block without its code and its addresses, which are written from left to right in every language.
  function wordsOf(node) {
    const copy = node.cloneNode(true);
    copy.querySelectorAll('pre, code').forEach(n => n.remove());
    return copy.textContent.replace(/https?:\/\/\S+/g, ' ');
  }

  // A number with a sign, and what is written close after it: -4, −2.5%, +12 °C. In a text from right to left its sign
  // would stand behind it. Not the end of a range (5-10) or of a Hebrew "at" (ב-4).
  const SIGNED = '(?<![\\p{L}\\p{N}])(?<!\\p{N}\\s)[-−+±][$€£¥₪]?\\d+(?:[.,]\\d+)*(?:\\s?[%‰$€£¥₪]|\\s?°[CFK]?)?';
  const SIGNED_NUMBERS = new RegExp(SIGNED, 'gu');
  function directNumbers(block) {
    const texts = document.createTreeWalker(block, NodeFilter.SHOW_TEXT), found = [];
    while (texts.nextNode()) if (texts.currentNode.nodeValue.search(SIGNED_NUMBERS) >= 0 && !texts.currentNode.parentElement.closest('pre, code, [data-latex], [dir="ltr"]')) found.push(texts.currentNode);
    for (const node of found) {
      let at = 0;
      const text = node.nodeValue, parts = [];
      for (const { 0: number, index } of text.matchAll(SIGNED_NUMBERS)) {
        const span = Object.assign(document.createElement('span'), { dir: 'ltr', textContent: number });
        parts.push(text.slice(at, index), span);
        at = index + number.length;
      }
      node.replaceWith(...parts, text.slice(at));
    }
  }

  // Gives dir="rtl" to the blocks of a message written that way, a list or a table as a whole, and dir="ltr" to what in
  // it is not: code, an address, a number with its sign, and a whole sentence in Latin letters, but not a name or a number
  // alone. The HTML and the PDF need no more; the Word file gets marks of its own. Returns whether the message as a whole
  // is written from right to left.
  function direct(root) {
    if (!count(root.textContent, THEIR_LETTERS)) return false; // most texts, and long ones are read while somebody types
    const whole = isRightToLeft(wordsOf(root));
    const isLatinSentence = text => !count(text, THEIR_LETTERS) && text.trim().split(/\s+/).length > 3;
    for (const n of root.children) {
      const text = wordsOf(n), part = share(text);
      const rtl = n.localName !== 'pre' && (whole ? !(part < 0.15) || (!part && !isLatinSentence(text)) : part > 0.5);
      if (rtl || whole) n.setAttribute('dir', rtl ? 'rtl' : 'ltr');
      if (!rtl) continue;
      n.querySelectorAll('pre, code, a').forEach(c => { if (c.localName !== 'a' || /^\s*https?:\/\/\S+\s*$/.test(c.textContent)) c.setAttribute('dir', 'ltr'); });
      n.querySelectorAll('td, th').forEach(c => {
        if (!isLatinSentence(wordsOf(c))) return;
        c.setAttribute('dir', 'ltr');
        if (!c.hasAttribute('align')) c.setAttribute('align', 'right');
      });
      directNumbers(n);
    }
    return whole;
  }

  // A text cut where the direction changes: [[piece, is it written from right to left], …]. rtl: the paragraph is.
  // What stands between two words of one kind goes with them, and what stands between two kinds with the paragraph. The
  // point after a whole sentence in Latin letters belongs to the sentence, but not the point after some Latin words at
  // the end of somebody else's. Signs that end an address, and a bracket that closes one opened in Latin letters, are theirs.
  const LATIN = new RegExp(`(?:${SIGNED}\\s?[*·×/]?\\s?)?${OURS}(?:[^${THEIRS}]*(?![${THEIRS}])[\\p{L}\\p{N}])?[+#%/]*|${SIGNED}`, 'gu');
  const ARABIC = new RegExp(`[${THEIRS}](?:(?:(?!${OURS})[^])*[${THEIRS}])?`, 'gu');
  const OPENING = { ')': '(', ']': '[', '}': '{' };
  function endOfLatin(text, start, end) {
    if (/:\/\/\S*$/.test(text.slice(start, end))) end += /^[-=&_~]*/.exec(text.slice(end))[0].length;
    for (let sign; (sign = OPENING[text[end]]) && text.slice(start, end).split(sign).length > text.slice(start, end).split(text[end]).length;) end++;
    const alone = /(?:^|[.!?…؟]\s+)[^\p{L}\p{N}]*$/u.test(text.slice(0, start)) && /\s\S+\s/.test(text.slice(start, end));
    return alone ? end + (/^[.!?…]*(?=\s|$)/.exec(text.slice(end))?.[0].length || 0) : end;
  }
  function pieces(text, rtl) {
    const list = [];
    let at = 0;
    for (const found of text.matchAll(rtl ? LATIN : ARABIC)) {
      let end = found.index + found[0].length;
      if (rtl) end = endOfLatin(text, found.index, end);
      if (found.index > at) list.push([text.slice(at, found.index), rtl]);
      list.push([text.slice(found.index, end), !rtl]);
      at = end;
    }
    if (at < text.length || !list.length) list.push([text.slice(at), rtl]);
    return list;
  }

  // ---- HTML with MathML -------------------------------------------------------------------------------------
  // Replaces math spans with MathML from temml. Returns the HTML, how many formulas fell back to LaTeX text, and whether
  // the message is written from right to left.
  const dirOf = rtl => (rtl ? ' dir="rtl"' : '');
  function withMathml(html) {
    const frag = parse(html), rtl = direct(frag);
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
    const box = frag.ownerDocument.createElement('div'); // still the inert document: no picture loads here
    box.append(frag);
    return { html: box.innerHTML, fallbacks, rtl };
  }

  // What browsers that draw plain MathML Core leave out of Temml's formulas: the strokes of \cancel, the frame of \fbox,
  // the lines of \overline, \underline and \longdiv, the width of a long hat and the place of a \tag at the margin. From
  // Temml's own style sheet (dist/Temml-Local.css of the npm package); Firefox and Safari draw most of these themselves.
  const MATH_CSS = `
    math.tml-display > semantics { display: block math; } mtd:has(> .tml-tag) { text-align: right; text-align: -webkit-right; } .tml-tag { padding-left: 1em; }
    .menclose { display: inline-block; position: relative; padding: .5ex 0; }
    .tml-cancelto { position: absolute; inset: 0; background: linear-gradient(to bottom right, transparent calc(50% - .04em), currentColor calc(50% - .03em), currentColor calc(50% + .03em), transparent calc(50% + .04em)); }
    menclose, .tml-cancel, .tml-cancelto { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    @supports (not (-webkit-backdrop-filter: blur(1px))) and (not (-moz-appearance: none)) {
      menclose { position: relative; padding: .5ex 0; }
      .tml-overline { padding: .1em 0 0; border-top: .065em solid; } .tml-underline { padding: 0 0 .1em; border-bottom: .065em solid; }
      .tml-cancel { display: inline-block; position: absolute; left: .5px; bottom: 0; width: 100%; height: 100%; background-color: currentColor; }
      .upstrike { clip-path: polygon(.05em 100%, 0 calc(100% - .05em), calc(100% - .05em) 0, 100% .05em); }
      .downstrike { clip-path: polygon(0 .05em, .05em 0, 100% calc(100% - .05em), calc(100% - .05em) 100%); }
      .sout { clip-path: polygon(0 calc(55% + .033em), 0 calc(55% - .033em), 100% calc(55% - .033em), 100% calc(55% + .033em)); }
      .tml-xcancel { clip-path: polygon(.05em 0, 0 .05em, calc(50% - .05em) 50%, 0 calc(100% - .05em), .05em 100%, 50% calc(50% + .05em), calc(100% - .05em) 100%, 100% calc(100% - .05em), calc(50% + .05em) 50%, 100% .05em, calc(100% - .05em) 0, 50% calc(50% - .05em)); }
      .tml-fbox { padding: 3pt; border: 1px solid; } .actuarial { padding: .04em .04em 0; border: solid; border-width: .08em .08em 0 0; }
      .longdiv-top { border-top: .067em solid; padding: .1em .2em .2em .433em; }
      .longdiv-arc { position: absolute; top: 0; bottom: .1em; left: -.4em; width: .7em; border: .067em solid; transform: translateY(-.067em); border-radius: 70%; clip-path: inset(0 0 0 .4em); box-sizing: border-box; }
      .tml-tilde-2 { transform: scale(2, 1.1); } .tml-tilde-3 { transform: scale(3, 1.1); } .tml-tilde-4 { transform: scale(4, 1.1); }
      .tml-hat-1 { transform: scaleX(1.9); } .tml-hat-2 { transform: scaleX(3.9); } .tml-hat-3 { transform: scaleX(5.8); } .tml-hat-4 { transform: scaleX(7.8); }
    }`;

  const DOC_CSS = MATH_CSS + `
    body { font: 16px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #0f172a; max-width: 820px; margin: 40px auto; padding: 0 20px; }
    h1.title { font-size: 30px; margin: 0 0 4px; } .meta { color: #64748b; margin: 0 0 28px; }
    .label { font-weight: 700; color: #2563eb; margin: 28px 0 6px; font-size: 14px; }
    .turn.user { background: #f8fafc; border-inline-start: 3px solid #cbd5e1; padding: 2px 14px; }
    pre { background: #f3f4f6; border: 1px solid #e5e7eb; padding: 12px; overflow: auto; border-radius: 6px; }
    code { font-family: Consolas, "Cascadia Mono", Menlo, monospace; font-size: .92em; }
    :not(pre) > code { background: #f1f5f9; padding: 1px 4px; border-radius: 4px; }
    table { border-collapse: collapse; margin: 12px 0; } th, td { border: 1px solid #bfbfbf; padding: 6px 10px; text-align: start; } th { background: #f2f4f7; }
    [align="center"] { text-align: center; } [align="right"] { text-align: right; }
    blockquote { margin: 12px 0; padding: 2px 14px; border-inline-start: 3px solid #cbd5e1; color: #475569; }
    mtd.tml-right { text-align: right; text-align: -webkit-right; } mtd.tml-left { text-align: left; text-align: -webkit-left; } ul > li[data-task] { list-style: none; }
    math[display="block"] { margin: 12px 0; } hr { border: 0; border-top: 1px solid #d0d4da; margin: 24px 0; }
    img { max-width: 100%; height: auto; } .appendix { margin-top: 48px; border-top: 1px solid #d0d4da; }`;

  function toHtml(conv, opts, lang) {
    let fallbacks = 0;
    const body = [];
    if (opts.includeTitle) {
      const side = dirOf(isRightToLeft(conv.title)); // the date stays with the title
      body.push(`<h1 class="title"${side}>${esc(conv.title)}</h1>`);
      if (conv.dateText) body.push(`<p class="meta"${side}>${esc(conv.dateText)}</p>`);
    }
    conv.messages.forEach((m, i) => {
      const r = withMathml(m.html);
      fallbacks += r.fallbacks;
      if (opts.labels) body.push(`<p class="label"${dirOf(r.rtl)}>${esc(m.role === 'user' ? conv.names.user : conv.names.assistant)}</p>`);
      else if (i) body.push('<hr>');
      body.push(`<section class="turn ${m.role}"${dirOf(r.rtl)}>${r.html}</section>`);
    });
    if (conv.appendix) {
      const r = withMathml(conv.appendix);
      fallbacks += r.fallbacks;
      body.push(`<section class="appendix"${dirOf(r.rtl)}>${r.html}</section>`);
    }
    const { language, mainly } = eastAsian(conv);
    const html = `<!doctype html>\n<html lang="${esc((mainly && language) || lang || 'en')}">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
      `<title>${esc(conv.title)}</title>\n<style>${DOC_CSS}</style>\n</head>\n<body>\n${body.join('\n')}\n</body>\n</html>\n`;
    return { html, fallbacks };
  }

  DS.formats = { toMarkdown, toText, toHtml, withMathml, oneSpace, isRightToLeft, isEastAsian, eastAsian, direct, dirOf, pieces, DOC_CSS, MATH_CSS };
})();
