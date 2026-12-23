/*
 * What Markdown files hold beyond the common syntax, for the Markdown to Word converter (markdown-to-word-converter.html
 * and its versions in other languages): the front matter of a site generator, the callouts of GitHub, Obsidian, Notion
 * and Docusaurus, footnotes, [[links]] between notes and the marks other programs leave. Each becomes plain Markdown or
 * HTML, which read-answer.js reads next.
 */
window.ReadMarkdown = (() => {
  'use strict';

  const PICTURE = /\.(?:png|jpe?g|gif|webp|svg|bmp|avif)$/i;
  const outsideCode = (text, splitCode) => splitCode(text, true).filter((part, i) => i % 2 === 0).join('\n');

  // Before the formulas are set aside: the whole text, and whether settings were taken off its top.
  function open(text, splitCode) {
    let s = text.replace(/^(?:[ \t]*\n)+/, '');
    // An AI model asked for Markdown often puts all of it in one block of code.
    const wrapped = /^(`{3,}|~{3,})(?:markdown|md)[ \t]*\n([\s\S]*?)\n\1[ \t]*\s*$/i.exec(s);
    if (wrapped && (wrapped[2].match(/^[ \t]*(?:`{3,}|~{3,})/gm) || []).length % 2 === 0) s = wrapped[2];
    // Front matter holds settings, not text. Its title is the document's when no first-level heading gives one.
    const front = /^---[ \t]*\n(?:([\s\S]{0,20000}?)\n)??(?:---|\.\.\.)[ \t]*(?:\n|$(?![\s\S]))/.exec(s) || /^\+\+\+[ \t]*\n([\s\S]{0,20000}?)\n\+\+\+[ \t]*(?:\n|$(?![\s\S]))/.exec(s);
    const settings = front?.[1] || '';
    const isFront = !!front && settings.split('\n').every(line => !line.trim() || /^(?:[ \t#}\]]|-[ \t]|[^\s:=][^:=]*[:=])/.test(line));
    if (isFront) {
      s = s.slice(front[0].length);
      const title = /^title[ \t]*[:=][ \t]*(\S.*?)[ \t]*$/im.exec(settings)?.[1].replace(/^(["'])(.*)\1$/, '$2');
      if (title && !/^[>|]/.test(title) && !/^ {0,3}# \S|^\S.*\n=+[ \t]*$/m.test(outsideCode(s, splitCode))) s = `# ${title}\n\n${s}`;
    }
    return { text: s, front: isFront && !!settings.trim() };
  }

  // Takes the footnotes out of the parts and lists them at the end, in the order the text refers to them. Gives the
  // function that reads one part; its code and formulas have been set aside by then.
  function collect(parts) {
    const notes = new Map(); // the footnote's own name → its text
    let admonitions = 0;
    for (let i = 0; i < parts.length; i += 2) {
      if (!parts[i].includes('[^') && !parts[i].includes('^[')) continue;
      const kept = [];
      let note = null, blank = false;
      for (const line of parts[i].split('\n')) {
        const start = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*(.*)$/.exec(line);
        if (start) { notes.set(start[1], note = [start[2]]); blank = false; continue; }
        if (note && line.trim() && (!blank || /^(?: {2,}|\t)/.test(line))) { note.push(line.replace(/^(?: {1,4}|\t)/, '')); blank = false; continue; }
        if (note && !line.trim()) { note.push(''); blank = true; continue; }
        if (note) { note = null; kept.push(''); }
        kept.push(line);
      }
      // A note written in the sentence itself, as in ^[See page 4.]
      parts[i] = kept.join('\n').replace(/\^\[((?:[^[\]\n]|\[[^[\]\n]*\]){1,2000})\]/g, (all, text) => { const name = `^${notes.size}`; notes.set(name, [text]); return `[^${name}]`; });
    }
    const order = [];
    if (notes.size) {
      for (let i = 0; i < parts.length; i += 2) {
        for (const [, name] of parts[i].replace(/`[^`\n]+`/g, '').matchAll(/\[\^([^\]\s]+)\]/g)) if (notes.has(name) && !order.includes(name)) order.push(name);
      }
      for (const name of notes.keys()) if (!order.includes(name)) order.push(name);
      const last = parts.length - 1 - (parts.length - 1) % 2;
      if (last !== parts.length - 1) parts.push('');
      parts[parts.length - 1] += `\n\n---\n\n${order.map((name, n) => `${`${n + 1}.`.padEnd(5)}${notes.get(name).join('\n').trim().replace(/\n(?=[^\n])/g, '\n     ')}`).join('\n')}\n`;
    }

    return text => {
      let s = text
        .replace(/^[ \t]*(?:\[toc\]|\[\[_?toc_?\]\]|\{\{toc\}\}|\{:toc\})[ \t]*$/gim, '')
        // Comments in Obsidian, on lines of their own or within one line.
        .replace(/^%%[ \t]*\n[\s\S]*?\n%%[ \t]*$/gm, '').replace(/(^|\s)%%[^%\n]+(?<!\d)%%(?=\s|$)/gm, '$1')
        // > [!note] Title: a line of its own, in bold.
        .replace(/^((?:[ \t]*(?:[-*+] )?>)+)[ \t]*\[!([a-z][\w-]*)(?:\|[^\]\n]*)?\][+-]?[ \t]*(.*)$/gim, (all, quote, kind, title) => {
          const name = title.trim().replace(/^\*\*(.*)\*\*$/, '$1') || `${kind[0].toUpperCase()}${kind.slice(1).toLowerCase()}`;
          return `${quote} **${name}**\n${quote.replace(/[-*+] /, '  ')}`;
        })
        // :::note Title … ::: in Docusaurus, VuePress and MkDocs' relatives.
        .replace(/^([ \t]*):{3,}[ \t]*(?:([a-z][\w-]*)|\{[^}\n]*\})?[ \t]*(?:\[([^\]\n]*)\]|([^\n{]*))(?:\{[^}\n]*\})?[ \t]*$/gim, (all, indent, kind, boxed, title) => {
          if (kind && admonitions === 20) return all; // no text nests them so deep, and it would take the browser long
          if (kind) { admonitions++; return `${indent}<aside>\n\n${indent}**${(boxed || title).trim() || kind[0].toUpperCase() + kind.slice(1)}**\n`; }
          if (/\{/.test(all)) { admonitions++; return `${indent}<aside>\n`; }
          if (!admonitions || (boxed || title || '').trim()) return all;
          admonitions--;
          return `\n${indent}</aside>\n`;
        })
        // Notion writes Markdown inside its <aside>, which Markdown reads only after an empty line.
        .replace(/^([ \t]*<aside>)[ \t]*\n(?=.*\S)/gm, '$1\n\n')
        // Names for links to a heading or, in Obsidian, to a paragraph.
        .replace(/^([ \t>]*#{1,6} .*?)[ \t]*\{[#.-][^{}\n]*\}[ \t]*$/gm, '$1').replace(/[ \t]\^(?=[\w-]*[a-z])[\w-]{4,}[ \t]*$/gm, '')
        // ![[photo.png|300]], [[Note]], [[Note|shown text]]. [[1]](address) is a link of common Markdown.
        .replace(/(!?)\[\[([^[\]|\n\\]+)(?:\\?\|([^[\]\n]*))?\]\](?![([])/g, (all, embed, target, shown = '') => {
          const name = target.trim();
          if (embed && PICTURE.test(name)) {
            const size = /(?:^|\|)(\d+(?:x\d+)?)$/.exec(shown);
            return `![${(size ? shown.slice(0, size.index) : shown) || name.split('/').pop()}${size ? `|${size[1]}` : ''}](<${name}>)`;
          }
          const [page, ...places] = name.split('#').map(part => part.trim());
          const words = shown.trim() || [page.split('/').pop(), ...places.filter(place => place && place[0] !== '^')].filter(Boolean).join(' > ');
          return embed ? `*[${words}]*` : words;
        })
        // ![](photo.png =300x) in HackMD: the width, given as Obsidian gives it.
        .replace(/!\[([^\]\n]{0,300})\]\((\S{1,2000})((?:[ \t]+"[^"\n]{0,300}")?)[ \t]+=(\d*%?)x\d*%?\)/g, (all, alt, address, title, width) => `![${alt}${/^\d+$/.test(width) ? `|${width}` : ''}](${address}${title})`)
        // ==marked text==
        .replace(/(?<![=\w])==(?=[^\s=])([^=\n]*[^\s=])==(?![=\w])/g, '$1');
      if (notes.size) s = s.replace(/(?:\[\^[^\]\s]+\])+/g, all => {
        const numbers = [...all.matchAll(/\[\^([^\]\s]+)\]/g)].map(([, name]) => order.indexOf(name) + 1);
        return numbers.every(Boolean) ? `<sup>${numbers.join(', ')}</sup>` : all;
      });
      return s;
    };
  }

  const BLOCK = 'p, h1, h2, h3, h4, h5, h6, ul, ol, table, pre, blockquote, div, section, article, aside, details, figure, dl, center, hr';
  const WIDE = '[\\u3000-\\u30ff\\u3400-\\u9fff\\uf900-\\ufaff\\uff01-\\uff9f]', EAST_ASIAN = new RegExp(`${WIDE}|[\\uac00-\\ud7a3]`);
  const BETWEEN_WIDE = new RegExp(`(${WIDE})\\n(?=${WIDE})`, 'g'), WIDE_START = new RegExp(`^\\n?${WIDE}`), WIDE_END = new RegExp(`${WIDE}\\n?$`);
  // A line break inside a paragraph is a space, but Japanese and Chinese have none between their words.
  function joinLines(content) {
    const texts = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const n = texts.currentNode;
      if (!n.data.includes('\n') || n.parentElement?.closest('pre, code')) continue;
      n.data = n.data.replace(BETWEEN_WIDE, '$1');
      if (n.data[0] === '\n' && WIDE_START.test(n.data) && WIDE_END.test(n.previousSibling?.textContent || '')) n.data = n.data.slice(1);
      if (n.data.endsWith('\n') && WIDE_END.test(n.data) && WIDE_START.test(n.nextSibling?.textContent || '')) n.data = n.data.slice(0, -1);
    }
  }

  // **「重點」**是: Markdown reads a bold text that ends in a sign only with a space or another sign after it, and one that
  // starts with a sign only with such a thing before it. Chinese, Japanese and Korean put no space there, and the
  // answers of AI models are full of such text, so there the two marks make it bold all the same.
  const LETTER = /[^\s\p{P}\p{S}]/u, SIGN = /[\p{P}\p{S}]/u;
  window.marked.use({
    tokenizer: {
      emStrong(src, masked, before) {
        // In the masked text the code, links and escaped signs hide their own asterisks.
        const [all, marks] = /^(\*{2,3})(?![\s*])(?:[^*\n]|\*(?!\*))+(?<!\s)\1(?!\*)/.exec(masked.slice(-src.length)) || [];
        if (!all) return false;
        const raw = src.slice(0, all.length), text = raw.slice(marks.length, -marks.length), after = src[raw.length] || '';
        const lost = (sign, letter) => SIGN.test(sign) && LETTER.test(letter) && EAST_ASIAN.test(sign + letter);
        if (!lost(text[0], before) && !lost(text.at(-1), after)) return false; // Markdown's own rule
        // Three marks: italic, with the bold text inside.
        const inside = marks.length === 3 ? `**${text}**` : text;
        return { type: marks.length === 3 ? 'em' : 'strong', raw, text: inside, tokens: this.lexer.inlineTokens(inside) };
      },
      // 9:00~12:00、13:00~17:00: one ~ is a range in many languages, and only two strike a text out.
      del(src) { return src.startsWith('~~') ? false : undefined; },
    },
  });

  // The finished page: what the engine has no form for gets the nearest one it has.
  function finish(content) {
    joinLines(content);
    const become = (n, tag, bold) => {
      const next = document.createElement(tag), inner = bold ? next.appendChild(document.createElement('strong')) : next;
      inner.append(...n.childNodes);
      n.replaceWith(next);
    };
    content.querySelectorAll('aside').forEach(n => become(n, 'blockquote'));
    // The engine takes these apart, and the words of two neighbours would end up in one paragraph.
    content.querySelectorAll('div, section, article, header, footer, center, figure, figcaption, address, summary, dt, dd').forEach(n => {
      if (!n.querySelector(BLOCK)) become(n, 'p', /^(?:summary|dt)$/.test(n.localName));
    });
  }

  return { open, collect, finish };
})();
