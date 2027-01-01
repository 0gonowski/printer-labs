// Math: finds LaTeX in Markdown, renders LaTeX to MathML (temml) and converts MathML to Word's native
// equation format (OMML). The MathML -> OMML converter is our own; it covers what chat answers use:
// fractions, scripts, roots, n-ary operators with limits, delimiters, accents, matrices, aligned and numbered rows,
// frames and strokes, arrows with a text, chemistry, text.
(() => {
  const DS = self.DocShift = self.DocShift || {};

  // ---- LaTeX inside Markdown -------------------------------------------------------------------------------
  // Formulas are swapped for private-use placeholders before the Markdown parser runs, so it cannot eat
  // underscores, asterisks or backslashes inside them. Code fences and inline code are copied untouched.
  const PH_OPEN = '', PH_CLOSE = '';

  // The rows of the tables, by where they start: where each ends, and whether it has more bars than its table columns.
  const BAR = /(?<!\\)\|/, DASHES = /^[\s>]*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
  function tableRows(md) {
    const rows = new Map(), lines = md.split('\n');
    const cells = line => line.replace(/^[\s>]*\|?/, '').replace(/(?<!\\)\|?\s*$/, '').split(new RegExp(BAR, 'g')).length;
    let columns = 0, at = 0;
    lines.forEach((line, k) => {
      const next = lines[k + 1] || '';
      if (BAR.test(next) && DASHES.test(next)) columns = cells(next); else if (!BAR.test(line)) columns = 0;
      if (columns) rows.set(at, { end: at + line.length, spare: cells(line) > columns });
      at += line.length + 1;
    });
    return rows;
  }

  // Dollars that are money or price levels, not the marks of a formula: "5$, 10$", "US$5 and 5$", "$/month",
  // "Price ($) and cost ($)", or two items of a list ("- Nobu – $$" and the next).
  function isMoney(md, from, to) {
    const text = md.slice(from, to), line = md.slice(md.lastIndexOf('\n', from - 1) + 1, from), indent = /^[ \t>]*/.exec(line)[0].length;
    const after = /^\$\d/.test(text) ? /(?:\d|(?<![\p{L}\d])[A-Z]{1,3})$/u : /\d$/;
    return (after.test(line) && !/[\\^_{]/.test(text)) || /^\$+[/,;:)]/.test(text) || /\([^()[\]]*$/.test(text)
      || (!!line.trim() && [...text.matchAll(/\n([ \t>]*)(?:[-*+]|\d+[.)])[ \t]/g)].some(([, space]) => space.length <= indent));
  }

  function protectMath(md) {
    const math = [], rows = tableRows(md);
    let row = null; // the row of a table that i is in
    let out = '';
    let i = 0;
    const n = md.length;
    // Whether what starts at i may reach as far as j. In a table everything ends with its cell; only where a row has too
    // many cells is the bar one of |x| or P(A|B).
    const fits = j => !row || (j < row.end && (row.spare || !BAR.test(md.slice(i, j))));
    const keep = (latex, display, source) => {
      // In a quote, every line of a formula starts with the mark of the quote.
      const quote = latex.includes('\n') && /^(?:[ \t]*>)+/.exec(md.slice(md.lastIndexOf('\n', i - 1) + 1, i));
      if (quote) latex = latex.replace(new RegExp(`\\n(?:[ \\t]*>){1,${quote[0].split('>').length - 1}}[ \\t]?`, 'g'), '\n');
      math.push({ latex: latex.trim(), display, source });
      return PH_OPEN + (math.length - 1) + PH_CLOSE;
    };
    while (i < n) {
      const lineStart = i === 0 || md[i - 1] === '\n';
      if (lineStart) row = rows.get(i);
      if (lineStart) {
        const fence = /^ {0,3}(`{3,}|~{3,})[^\n]*/.exec(md.slice(i, i + 400));
        if (fence) {
          const mark = fence[1];
          const close = new RegExp('\\n {0,3}' + (mark[0] === '`' ? '`' : '~') + '{' + mark.length + ',}[ \\t]*(?=\\n|$)', 'g');
          close.lastIndex = i + fence[0].length;
          const m = close.exec(md);
          const end = m ? m.index + m[0].length : n;
          out += md.slice(i, end); i = end; continue;
        }
      }
      const c = md[i];
      if (c === '`') {
        let k = i; while (md[k] === '`') k++;
        const ticks = md.slice(i, k);
        const re = new RegExp('(?<!`)' + ticks + '(?!`)', 'g');
        re.lastIndex = k;
        const m = re.exec(md);
        if (m && fits(m.index)) {
          const code = md.slice(i, m.index + ticks.length);
          out += row ? code.replace(new RegExp(BAR, 'g'), '\\|') : code;
          i += code.length;
        }
        else { out += ticks; i = k; }
        continue;
      }
      if (c === '\\') {
        const nx = md[i + 1];
        if (nx === '(' || nx === '[') {
          const closer = nx === '(' ? '\\)' : '\\]';
          const j = md.indexOf(closer, i + 2);
          if (j > i + 2 && (!row || j < row.end)) { out += keep(md.slice(i + 2, j), nx === '[', md.slice(i, j + 2)); i = j + 2; continue; }
        }
        out += md.slice(i, i + 2); i += 2; continue; // any other escape stays for the Markdown parser
      }
      if (c === '$') {
        const dollars = /^\$*/.exec(md.slice(i, i + 20))[0];
        if (dollars.length > 1) {
          const j = md.indexOf('$$', i + 2);
          // Three dollars and more are a price level.
          if (dollars.length === 2 && j > i + 2 && md[j + 2] !== '$' && fits(j) && !isMoney(md, i, j)) {
            // "$$…$$" on a line of its own (or spanning lines) is a display formula; inside a sentence the chat
            // sites draw it inline, so it stays inline here too.
            const lineEnd = md.indexOf('\n', j + 2);
            const before = md.slice(md.lastIndexOf('\n', i - 1) + 1, i);
            const after = md.slice(j + 2, lineEnd < 0 ? n : lineEnd);
            const display = md.slice(i + 2, j).includes('\n') || (/^[ \t>]*(?:[-*+]|\d+[.)])?[ \t]*$/.test(before) && !after.trim());
            out += keep(md.slice(i + 2, j), display, md.slice(i, j + 2)); i = j + 2; continue;
          }
          out += dollars; i += dollars.length; continue;
        }
        const j = findInlineDollar(md, i);
        if (j > 0 && fits(j) && !isMoney(md, i, j)) { out += keep(md.slice(i + 1, j), false, md.slice(i, j + 1)); i = j + 1; continue; }
      }
      out += c; i++;
    }
    return { text: out, math };
  }

  // A single-dollar formula: "$x$" but not "$5 and $10" (same rules as Pandoc's tex_math_dollars).
  function findInlineDollar(md, i) {
    const first = md[i + 1];
    if (!first || /\s/.test(first)) return -1;
    for (let j = i + 1; j < md.length; j++) {
      const ch = md[j];
      if (ch === '\n' && md[j + 1] === '\n') return -1;
      if (ch === '\\') { j++; continue; }
      if (ch === '$') {
        if (/\s/.test(md[j - 1]) || (/\d/.test(md[j + 1] || '') && !/\\[a-zA-Z]/.test(md.slice(i, j)))) return -1; // 5$\times$10
        return j > i + 1 ? j : -1;
      }
    }
    return -1;
  }

  // ---- HTML inside Markdown --------------------------------------------------------------------------------
  // The chats show "a List<Item>" and "put a <style> tag before </head>" as they were written. A browser would take the
  // words in brackets for elements: drop them, and with <style>, <select> or <title> everything after them as well. So a
  // tag stays a tag only where it does the work of one: two around a text, <br>, a picture, a block that starts a line.
  // The "<" of every other one gives way to a private-use sign, which restoreMath turns into "&lt;".
  const LT = '\ue1ef';
  const names = list => new Set(list.split(' '));
  const INLINE = names('a abbr acronym b bdi bdo big cite code data del dfn em font i ins kbd label mark nobr output q rb rp rt ruby s samp small span strike strong sub sup time tt u var');
  const BLOCKS = names('address article aside blockquote body caption center colgroup dd details dialog dir div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup html '
    + 'legend li main menu nav ol p picture pre search section summary table tbody td tfoot th thead tr ul');
  const OPEN_ENDED = names('caption col colgroup dd dt li p source tbody td tfoot th thead tr'); // may lack </li> and the like
  // What sanitize throws away with everything inside: only as a block of its own, never in the middle of a sentence.
  const ACTIVE = names('audio button canvas embed head iframe link math meta noscript object script select style svg template textarea video'), SINGLE = names('embed link meta');
  // Code, escaped signs, comments and addresses are passed over; of the rest every "<" that could open a tag.
  const PIECES = new RegExp([
    '^[ \\t>]*(?:(?:[-*+]|\\d+[.)])[ \\t]+)*(`{3,}|~{3,})[^\\n]*\\n[^]*?^[ \\t>]*\\1[`~]*[ \\t]*$', '(?<!`)(`+)(?!`)(?:(?!\\n[ \\t>]*\\n)[^])*?(?<!`)\\2(?!`)', '\\\\.', '(?<comment><!-{2}[^]*?-->)',
    '<(?:[a-z][a-z\\d+.-]{1,31}:|[^\\s<>@"\']+@)[^\\s<>]*>', '<(?<=\\](?:\\(|:)\\s{0,20}<)[^<>\\n]*>',
    '<(?<closes>/?)(?<name>[a-z][\\w:.-]*)(?<attributes>(?:\\s+[a-z_:@][\\w:.@-]*(?:\\s*=\\s*(?:"[^"]*"|\'[^\']*\'|[^\\s"\'=<>`]+))?)*)\\s*/?>', '(?<sign><)(?=[a-z/!?])',
  ].join('|'), 'gim');

  function showTags(md) {
    const tags = [], waiting = new Map(), shown = new Set(), unclosed = new Set();
    let led = -1; // where the last tag that starts a line or a cell ends: the next one right after it does so too
    PIECES.lastIndex = 0;
    for (let m; (m = PIECES.exec(md));) {
      const at = m.index, end = at + m[0].length, { comment, closes, name: written, attributes, sign } = m.groups;
      if (sign) shown.add(at);
      if (!comment && !written) continue;
      const leads = /(?:^|[\n|])[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)?$/.test(md.slice(Math.max(0, at - 200), at)) || (led >= 0 && !md.slice(led, at).trim());
      if (leads) led = end;
      if (comment) continue;
      const name = written.toLowerCase(), rest = md.slice(end, end + 200), alone = leads && !!attributes && /^[ \t]*(?:\n|$)/.test(rest);
      if (ACTIVE.has(name)) {
        // "<style> goes into the head" is a sentence, and so is "<style></style> holds rules".
        let last = null;
        if (leads && !closes && SINGLE.has(name)) last = attributes && { index: end, 0: '' };
        else if (leads && !closes && !unclosed.has(name) && !/^(?:[ \t]+\S|[,.;:)])/.test(rest)) {
          const close = new RegExp(`</${name}\\s*>`, 'gi');
          close.lastIndex = end;
          last = close.exec(md);
          if (!last) unclosed.add(name); else if (name !== 'svg' && !/^[ \t]*(?:[<|\n]|$)/.test(md.slice(close.lastIndex, close.lastIndex + 200))) last = null;
        }
        if (last) led = PIECES.lastIndex = last.index + last[0].length; else shown.add(at);
      } else if (INLINE.has(name) || BLOCKS.has(name) || OPEN_ENDED.has(name)) {
        const tag = { name, at, end, closes: !!closes, attributes, leads, alone };
        tags.push(tag);
        if (!waiting.has(name)) waiting.set(name, []);
        if (!closes) waiting.get(name).push(tag);
        else {
          const first = waiting.get(name).pop();
          if (first && (BLOCKS.has(name) ? !first.leads || !isMention(md, first.end, at, end) : isAround(md, first, at))) { first.last = tag; tag.first = first; }
        }
      } else if (name === 'br') { if (/\|[ \t]*$/.test(md.slice(Math.max(0, at - 20), at)) && /^[ \t]*\|/.test(rest)) shown.add(at); } // a table about tags
      else if (!(name === 'wbr' || (name === 'img' && /\ssrc\s*=/i.test(attributes)) || (name === 'hr' && leads && /^[ \t]*(?:\n|$)/.test(rest))
        || (name === 'input' && (alone || /type\s*=\s*["']?checkbox/i.test(attributes))))) shown.add(at);
    }
    let within = 0; // where the blocks taken for HTML so far end
    for (const tag of tags) {
      const { name, first, last, leads, alone } = tag;
      tag.works = tag.closes ? !!first?.works : last ? !BLOCKS.has(name) || leads || tag.at < within : alone || (OPEN_ENDED.has(name) && tag.at < within);
      if (!tag.works) shown.add(tag.at);
      else if (last && BLOCKS.has(name)) within = Math.max(within, last.end);
    }
    return shown.size ? md.replace(/</g, (sign, at) => (shown.has(at) ? LT : sign)) : md;
  }
  // "<p> and </p> hold a paragraph": a sentence about the two tags, not a paragraph.
  const isMention = (md, from, to, end) => to - from < 500 && /^ [^\n]* $/.test(md.slice(from, to)) && /^[ \t]*[^\s<|]/.test(md.slice(end, end + 200));
  // Two inline tags hold a text of one paragraph: not "<b> and </b>", and <a>, <font> or <span> do nothing without more.
  const isAround = (md, first, to) => to - first.end < 5000 && !/^\s[^]*\s$|\n[ \t>]*\n/.test(md.slice(first.end, to))
    && (!!first.attributes || (to > first.end && !/^(?:a|font|span)$/.test(first.name)));

  const escAttr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const mathSpan = (latex, display) => `<span data-latex="${escAttr(latex)}" data-display="${display ? 'block' : 'inline'}"></span>`;

  // In code, and in an address (where the marks arrive percent-encoded) or a title, a formula goes back to the way it
  // was written. The tags that showTags has set aside become text.
  function restoreMath(html, math) {
    const marks = new RegExp(`(?:${PH_OPEN}|${encodeURI(PH_OPEN)})(\\d+)(?:${PH_CLOSE}|${encodeURI(PH_CLOSE)})`, 'g');
    const put = (text, write) => text.replace(marks, (_, k) => (math[+k] ? write(math[+k]) : ''));
    const written = m => escAttr(m.source ?? (m.display ? `$$${m.latex}$$` : `$${m.latex}$`));
    return html.split(/(<code\b[^>]*>[\s\S]*?<\/code>|<[^>]*>)/).map((piece, i) => put(piece, i % 2 ? written : m => mathSpan(m.latex, m.display))).join('')
      .replaceAll(LT, '&lt;').replaceAll(encodeURI(LT), '%3C');
  }

  // Letters whose words have no space between them: Chinese, Japanese, Korean (its endings), Thai, Lao, Khmer and Burmese.
  const UNSPACED = '\\u0e00-\\u0eff\\u1000-\\u109f\\u1780-\\u17ff\\u3000-\\u31ff\\u3400-\\u9fff\\uac00-\\ud7a3\\uf900-\\ufaff\\uff01-\\uff9f\\u{20000}-\\u{3ffff}';
  const HAS_UNSPACED = new RegExp(`[${UNSPACED}]`, 'u'), SPACED = `(?:(?![${UNSPACED}])\\p{L})`;

  // Marks that would run values together: 10*20*30, a*b*c and 2**10 have no italics or bold in them (ba*na*na has), and
  // 10~20, 30~40 nothing struck out. A letter alone is a variable, but not 第 in 第**3**章.
  const VARIABLE = new RegExp(`(?<!${SPACED})${SPACED}$`, 'u'), TIMES = new RegExp(`^\\*${SPACED}(?!${SPACED}|\\*${SPACED}{2})`, 'u');
  const isProduct = (src, before) => /[\w)]$/.test(before) && /^\*[\w(]/.test(src) && (/[\d)]$/.test(before) || /^\*[\d(]/.test(src)
    || (VARIABLE.test(before) && TIMES.test(src)));
  const lastOf = (text, at = text.length, count = 4) => text.slice(Math.max(0, at - count), at);
  const BASE = new RegExp(`(?:\\d|(?<![${UNSPACED}])\\)|(?<!${SPACED})${SPACED})$`, 'u'), EXPONENT = new RegExp(`^\\*\\*(?:\\d|\\((?![${UNSPACED}]))`, 'u');
  const raises = (text, at) => BASE.test(lastOf(text, at)) && EXPONENT.test(text.slice(at, at + 5));
  // Where words have no spaces, two marks after a value may begin a bold text: 方案A**100元**, 见(2)**3.5%**。 They do when
  // the marks up to the next value leave one over to end it, and 2**10は**1024**です leaves none.
  function isPower(masked, at) {
    if (!raises(masked, at)) return false;
    const from = Math.max(masked.lastIndexOf('\n', at) + 1, at - 8), rest = masked.slice(at + 2, at + 2000).split('\n', 1)[0];
    if (!HAS_UNSPACED.test(masked.slice(from, at) + rest.slice(0, 40))) return true;
    let others = 0;
    for (const m of rest.matchAll(/(?<!\*)\*\*(?!\*)/g)) {
      if (raises(masked, at + 2 + m.index)) break;
      others++;
    }
    return others % 2 === 0;
  }
  // Nor do the stars that a note explains (***、**、*分别表示1%、5%、10%显著, ***：1%), those that hide a part of a number
  // (138****5678, 010-****-1234) and those behind two values (0.42**和0.31*均显著) mark a text.
  const LEGEND = new RegExp(`^(\\*+)\\s?(?:：(?!\\1)|[、，；,;]\\s?(?!\\1(?!\\*))\\*|p\\s?[<＜≤${LT}]\\s?[\\d.]+\\s?[、，；,;]\\s?\\*+\\s?p)`, 'i'), HIDDEN = /^\*{4,}(?!\*)(?=(-)[\d*]|\d)/;
  const VALUE = new RegExp(`[\\d%％${PH_CLOSE}]$`), BOTH = new RegExp(`^(\\*{1,3})(?:[和与與及或而跟とや와과]|및)[^*\\n]*[\\d%％${PH_CLOSE}]\\*{1,3}(?!\\*)`);
  function noMarks(src, before) {
    const [hidden, hyphen] = HIDDEN.exec(src) || [];
    return hidden && (hyphen || /[\d-]$/.test(before)) ? hidden : (VALUE.test(before) && BOTH.exec(src)?.[1]) || LEGEND.exec(src)?.[1];
  }

  // **「重點」**是: Markdown reads a bold text that ends in a sign only with a space or another sign after it, and one that
  // starts with a sign only with such a thing before it. Chinese, Japanese and Korean put no space there, and the answers
  // of AI models are full of such text, so there the marks work all the same. So they do beside a formula or a "<", which
  // are signs where they were written and letters while they are set aside, and around other marks, which the library
  // counts wrong when no space stands beside them: *注：来自**国家统计局**。*
  const LETTER = /[^\s\p{P}\p{S}]/u, SIGN = /[\p{P}\p{S}]/u, SET_ASIDE = new RegExp(`[${PH_OPEN}${PH_CLOSE}${LT}]`);
  const BOLD = /^(\*{2,3})(?![\s*])(?:[^*\n]|\*(?!\*))+(?<!\s)\1(?!\*)/, ITALIC = /^(\*)(?!\s|\*(?!\*[^\s*]))(?:[^*\n]|\*\*(?![\s*])[^*\n]+(?<!\s)\*\*(?!\*))+(?<!\s)\*(?!\*)/, STRUCK = /^(~~)(?![\s~])(?:[^~\n]|~(?!~))+(?<!\s)~~(?!~)/;
  const CLOSED = /^[\p{Ps}\p{Pi}].*[\p{Pe}\p{Pf}]$/u, IN_QUOTES = /^(?![([{（［｛])[\p{Ps}\p{Pi}].*[\p{Pe}\p{Pf}]$/u;
  // Not the marks of a text: a bracket that only opens where it would end, or only closes where it would begin (f（**a）と
  // g（**b）), a sign that only follows a word (価格**、送料**、…, \(0.4\)**. The other is \(0.3\)**), and **/*.js.
  const NO_TEXT = /[\p{Ps}\p{Pi}]$|^[\p{Pe}\p{Pf},;、。，．：；！？]|^[.:!?](?!\S)|^\/(?:.*\*|.*\/$)/u;
  const ENDS = /[)\]）］%％]/;
  // The mark left over on the rest of the line when each that is no power is paired with the next: what stands before it and
  // after it.
  function markLeft(masked, from, marks) {
    let at = -1;
    for (const m of masked.slice(from, from + 2000).split('\n', 1)[0].matchAll(/\*+/g)) {
      if (m[0] === marks && (at >= 0 || marks !== '**' || !isPower(masked, from + m.index))) at = at < 0 ? from + m.index : -1;
    }
    return at < 0 ? null : [lastOf(masked, at), masked.slice(at + marks.length, at + marks.length + 2)];
  }
  // Stars of significance or a footnote behind a value or a name, which mark nothing after them: 0.42**（0.11）、0.31**（0.09）,
  // 年齢**（.42）、性別**（.31）, and 係数は0.42**で、**有意**です, where the marks of the line would not pair up. When the one
  // left over stands behind a value itself, a whole word or quotation is marked all the same: \(p\)**值**小于0.05，系数0.42**。
  // True: they stay as they are. False: the library decides. Otherwise they may mark the text.
  const OPENS = /^[([（［]/, CLOSES = /[)\]）］]$/, NUMBERED = /^[(（][^()（）]*\d[^()（）]*[)）]([、，；,;])?(?=.)/;
  const STATISTICS = new RegExp(`^[(（][^()（）]*(?:\\.\\d|[<＜≤=${LT}${PH_CLOSE}])[^()（）]*[)）](?=.)`);
  const FRACTION = new RegExp(`(?:\\.\\d+[%％]?|${PH_CLOSE})$`), P_VALUE = new RegExp(`^p\\s?[<＜≤=${LT}]`, 'i'), PARTICLE = /^[和与與及或而跟とやはがでも와과은는이가]$/;
  function belongToValue(masked, at, marks, text, after, unspaced) {
    const before = lastOf(masked, at, 8), value = VALUE.test(before), fraction = FRACTION.test(before);
    const opens = OPENS.test(text), numbered = NUMBERED.exec(text), named = numbered && LETTER.test([...before].at(-1) || '');
    if ((fraction && STATISTICS.test(text)) || (value && opens && VALUE.test(text))) return true;
    if ((opens && OPENS.test(after) && !CLOSES.test(text)) || (named && numbered[1])) return false;
    const left = unspaced && (value || named || P_VALUE.test(text)) && markLeft(masked, at + text.length + 2 * marks.length, marks);
    if (!left) return undefined;
    const whole = !numbered && !VALUE.test(text) && (CLOSED.test(text) ? !(fraction && opens && /\d/.test(text)) : LETTER.test(text.at(-1)) && !PARTICLE.test(text));
    return whole && VALUE.test(left[0]) && !LETTER.test(left[1][0] || '') ? undefined : fraction;
  }
  function besideSigns(lexer, src, masked, previous) {
    // In the masked text the code, links and escaped signs hide their own asterisks.
    const rest = masked.slice(-src.length), [all, marks] = (src[0] === '~' ? STRUCK.exec(rest) : BOLD.exec(rest) || ITALIC.exec(rest)) || [];
    const at = masked.length - src.length, left = lastOf(masked, at), before = [...left].at(-1) || '';
    // ***p<0.01，**p<0.05，*p<0.1: the last two of three stars open nothing, nor does the last one: 0.31***（t=3.1）。*注…*
    if (!all || /(?:^|[^*\p{L}])\*$/u.test(left) || (marks === '*' && previous === '*' && left.endsWith('**'))) return false;
    const raw = src.slice(0, all.length), text = raw.slice(marks.length, -marks.length), after = [...src.slice(all.length, all.length + 2)][0] || '';
    const unspaced = HAS_UNSPACED.test(left + src.slice(0, all.length + 8));
    const stay = src[0] === '*' ? belongToValue(masked, at, marks, text, after, unspaced) : undefined;
    if (stay !== undefined) return stay && { type: 'text', raw: marks, text: marks };
    const lost = (sign, beside) => SIGN.test(sign) && (SET_ASIDE.test(beside) || (unspaced && LETTER.test(beside)));
    const begins = lost([...text.slice(0, 2)][0], before), ends = lost([...text.slice(-2)].at(-1), after);
    if (NO_TEXT.test(text) || !(begins || ends || (unspaced && text.includes('*')))) return false;
    // One star is a footnote or a product as well (A社*、B社*は, *为必填，*号后…, 単価*（1-割引）*数量), so its text has no comma at
    // its end and stands in quotes or not behind a word or a value. One that begins in bold ends its line: ***注意：**…。*
    if (marks === '*' && (/[、，；,;]$/.test(text) || (text[0] === '*' && LETTER.test(after)) || (!IN_QUOTES.test(text) && (LETTER.test(before) || ENDS.test(before)))
      || (begins && !HAS_UNSPACED.test(before)) || (ends && !HAS_UNSPACED.test(after)))) return false;
    // Two tildes behind a word are a smile (好的~~！谢谢~~！), unless a price, a quotation or a remark stands between them.
    if (marks === '~~' && LETTER.test(before) && !/^(?:[\d\p{Sc}\p{Pi}「『《]|[(（].*[)）]$)/u.test(text)) return false;
    // Three marks: italic, with the bold text inside.
    const inside = marks === '***' ? `**${text}**` : text;
    return { type: marks === '~~' ? 'del' : marks === '**' ? 'strong' : 'em', raw, text: inside, tokens: lexer.inlineTokens(inside) };
  }
  const VALUES = { tokenizer: {
    emStrong(src, masked, previous) {
      if (src[0] !== '*') return false;
      const at = masked.length - src.length, before = lastOf(masked, at), signs = isProduct(src, before) ? '*' : isPower(masked, at) ? '**' : noMarks(src, before);
      return signs ? { type: 'text', raw: signs, text: signs } : besideSigns(this.lexer, src, masked, previous);
    },
    del(src, masked) { return src.startsWith('~~') ? besideSigns(this.lexer, src, masked) : undefined; },
  } };
  let ready = false;

  // Markdown, its formulas set aside already, by all the rules above.
  function parseMarkdown(text, options) {
    if (!ready) { self.marked.use(VALUES); ready = true; }
    return self.marked.parse(showTags(text), { gfm: true, breaks: false, async: false, ...options });
  }

  // Markdown (as written by the assistant) -> semantic HTML with math spans.
  function markdownToHtml(md) {
    const { text, math } = protectMath(md);
    return restoreMath(parseMarkdown(text), math);
  }

  // ---- LaTeX -> MathML ------------------------------------------------------------------------------------
  function latexToMathml(latex, display) {
    addCommands();
    return self.temml.renderToString(prepare(latex, display), { displayMode: !!display, throwOnError: true, annotate: true });
  }

  // Commands that the chats draw, or that their answers use, and Temml does not know. \ce and \pu (chemistry) come from
  // Temml's own mhchem file in the same vendor folder.
  const SAME_AS = {
    // Temml knows \overset, but writes \overset{a}{X} as X^a, a different formula, unless X is a relation.
    overset: '\\stackrel{#1}{{#2}}',
    // KaTeX, which draws the formulas in the chats, knows the names Wikipedia uses.
    R: '\\mathbb{R}', N: '\\mathbb{N}', Z: '\\mathbb{Z}', Q: '\\mathbb{Q}', C: '\\mathbb{C}', E: '\\mathbb{E}', reals: '\\mathbb{R}', Reals: '\\mathbb{R}',
    natnums: '\\mathbb{N}', cnums: '\\mathbb{C}', Complex: '\\mathbb{C}', infin: '\\infty', isin: '\\in', exist: '\\exists', empty: '\\emptyset', plusmn: '\\pm',
    sdot: '\\cdot', bull: '\\bullet', sub: '\\subset', sube: '\\subseteq', supe: '\\supseteq', lang: '\\langle', rang: '\\rangle', alef: '\\aleph',
    larr: '\\leftarrow', rarr: '\\rightarrow', harr: '\\leftrightarrow', uarr: '\\uparrow', darr: '\\downarrow', lArr: '\\Leftarrow', rArr: '\\Rightarrow',
    hArr: '\\Leftrightarrow', Larr: '\\Leftarrow', Rarr: '\\Rightarrow', Harr: '\\Leftrightarrow', Dagger: '\\ddagger', image: '\\Im', real: '\\Re', weierp: '\\wp',
    textdegree: '°', textmu: 'µ', celsius: '°C', micro: 'µ', ohm: '\\Omega', angstrom: 'Å', mathbbm: '\\mathbb{#1}', mathds: '\\mathbb{#1}',
    abs: '\\left|#1\\right|', norm: '\\left\\|#1\\right\\|', ceil: '\\left\\lceil#1\\right\\rceil', floor: '\\left\\lfloor#1\\right\\rfloor',
    dd: '\\mathrm{d}', mbox: '\\text{#1}', nicefrac: '{#1}/{#2}', textsuperscript: '^{\\text{#1}}', textsubscript: '_{\\text{#1}}', hdots: '\\ldots', hfill: '\\quad',
    toprule: '\\hline', midrule: '\\hline', bottomrule: '\\hline', ensuremath: '#1', strut: '', noindent: '', centering: '',
  };
  const NAMES = 'Var Cov Corr tr Tr rank diag sign erf erfc lcm sech csch arccot arcsec arccsc arsinh arcosh artanh Res';
  const added = new Set();
  function addCommands() {
    if (added.size) return;
    const define = (command, meaning) => { added.add(command); self.temml.__defineMacro('\\' + command, meaning); };
    for (const command in SAME_AS) define(command, SAME_AS[command]);
    for (const command of NAMES.split(' ')) define(command, `\\operatorname{${command}}`);
    for (const command of ['cline', 'require']) define(command, context => { context.consumeArgs(1); return ''; });
    // An argument as LaTeX. Its tokens come last first, and without the space that ends a command.
    const written = tokens => tokens.map(t => t.text + (/^\\[a-zA-Z]+$/.test(t.text) ? ' ' : '')).reverse().join('');
    const option = context => { context.consumeSpaces(); return context.future().text === '[' ? written(context.consumeArgs(1, [['['], [']']])[0]) : ''; };
    const next = context => { context.consumeSpaces(); return context.future().text; };
    // Derivatives: \dv{y}{x}, \dv{x}, \dv[2]{y}{x}, and with \pdv also \pdv{f}{x}{y} and \pdv{f}{x,y}.
    const derivative = d => context => {
      const order = option(context), args = [];
      do args.push(written(context.consumeArgs(1)[0])); while (args.length < 3 && next(context) === '{' && (args.length < 2 || d !== '\\mathrm{d}'));
      const of = args.length > 1 ? args.shift() : '', by = args.join(',').split(',');
      const total = order || (by.length > 1 ? String(by.length) : ''), power = total && `^{${total}}`;
      return `\\frac{${d}${power} ${of}}{${by.map(x => `${d} ${x}`).join('\\,')}${by.length > 1 ? '' : power}}`;
    };
    define('dv', derivative('\\mathrm{d}'));
    define('pdv', derivative('\\partial'));
    // Numbers with units: \SI{9.81}{\meter\per\second\squared}, \qty{25}{m/s}, \si{…} and \unit{…} for a unit alone.
    const amount = context => {
      option(context);
      const value = number(written(context.consumeArgs(1)[0]));
      if (next(context) !== '{') throw new Error('no unit');
      const of = unit(written(context.consumeArgs(1)[0]));
      return value + (/^\\mathrm\{°\}$/.test(of) ? of : '\\,' + of);
    };
    define('SI', amount);
    define('qty', amount);
    for (const command of ['si', 'unit']) define(command, context => { option(context); return unit(written(context.consumeArgs(1)[0])); });
    define('num', context => { option(context); return number(written(context.consumeArgs(1)[0])); });
    define('ang', context => {
      option(context);
      return written(context.consumeArgs(1)[0]).split(';').map((part, i) => (part.trim() ? `${part}${['°', '\'', '\'\''][i]}` : '')).join('');
    });
  }

  // 6.02e23 -> 6.02 × 10²³
  const number = s => s.trim().replace(/^(.*?)[eE]\{?([+-]?\d+)\}?$/, (all, digits, power) => `${digits ? digits + '\\times ' : ''}10^{${power.replace('+', '')}}`).replace(/\+-/g, '\\pm ');

  const PREFIXES = { quecto: 'q', ronto: 'r', yocto: 'y', zepto: 'z', atto: 'a', femto: 'f', pico: 'p', nano: 'n', micro: 'µ', milli: 'm', centi: 'c', deci: 'd', deca: 'da',
    hecto: 'h', kilo: 'k', mega: 'M', giga: 'G', tera: 'T', peta: 'P', exa: 'E', zetta: 'Z', yotta: 'Y' };
  const UNITS = { metre: 'm', meter: 'm', gram: 'g', kilogram: 'kg', second: 's', ampere: 'A', kelvin: 'K', mole: 'mol', candela: 'cd', hertz: 'Hz', newton: 'N',
    pascal: 'Pa', joule: 'J', watt: 'W', coulomb: 'C', volt: 'V', farad: 'F', ohm: '\\Omega ', siemens: 'S', weber: 'Wb', tesla: 'T', henry: 'H', lumen: 'lm', lux: 'lx',
    becquerel: 'Bq', gray: 'Gy', sievert: 'Sv', katal: 'kat', radian: 'rad', steradian: 'sr', minute: 'min', hour: 'h', day: 'd', degree: '°', arcminute: '\'',
    arcsecond: '\'\'', celsius: '°C', degreeCelsius: '°C', litre: 'L', liter: 'L', hectare: 'ha', tonne: 't', electronvolt: 'eV', dalton: 'Da', atomicmassunit: 'u',
    angstrom: 'Å', bar: 'bar', atm: 'atm', mmHg: 'mmHg', calorie: 'cal', percent: '\\%', bit: 'bit', byte: 'B', decibel: 'dB', neper: 'Np', knot: 'kn',
    km: 'km', cm: 'cm', mm: 'mm', um: 'µm', nm: 'nm', kg: 'kg', mg: 'mg', ms: 'ms', us: 'µs', ns: 'ns', mL: 'mL', ml: 'ml', kJ: 'kJ', kPa: 'kPa', MPa: 'MPa', kHz: 'kHz', MHz: 'MHz', GHz: 'GHz',
    keV: 'keV', MeV: 'MeV', GeV: 'GeV', kW: 'kW', MW: 'MW', mV: 'mV', kV: 'kV', mA: 'mA', mol: 'mol' };
  // \kilo\meter\per\hour -> km h⁻¹, and a unit written in letters (kg.m/s^2) as it stands.
  function unit(source) {
    const parts = [];
    let prefix = '', power = '', per = false;
    const add = symbol => { parts.push({ symbol: prefix + symbol, power: power || '1', per }); prefix = power = ''; per = false; };
    for (const [piece, command, argument] of source.matchAll(/\\([a-zA-Z]+)\s*(?:\{([^{}]*)\})?|[^\\]+/g)) {
      const last = parts[parts.length - 1];
      if (!command) { if (piece.trim()) add(piece.trim().replace(/[.~]/g, '\\,').replace(/%/g, '\\%')); }
      else if (command === 'per') per = true;
      else if (command === 'square') power = '2';
      else if (command === 'cubic') power = '3';
      else if (/^(squared|cubed|tothe)$/.test(command) && last) last.power = { squared: '2', cubed: '3' }[command] || argument;
      else if (PREFIXES[command]) prefix = PREFIXES[command];
      else if (UNITS[command]) add(UNITS[command]);
      else throw new Error('unknown unit \\' + command);
    }
    return `\\mathrm{${parts.map(p => p.symbol + (p.per ? `^{-${p.power}}` : p.power !== '1' ? `^{${p.power}}` : '')).join('\\,')}}`;
  }

  // Small repairs before Temml reads a formula: environments it lacks, and slips that LaTeX would not forgive.
  function prepare(latex, display) {
    let s = latex
      // A formula may define a command of its own under a name from the list above.
      .replace(/\\(?:new|provide)command(?=\*?\s*\{?\s*\\([a-zA-Z]+))/g, (all, command) => (added.has(command) ? '\\renewcommand' : all))
      // Three columns, "a &=& b", where align has two.
      .replace(/\\begin\{eqnarray(\*?)\}([\s\S]*?)\\end\{eqnarray\1\}/g, (all, star, rows) => `\\begin{align${star}}${rows.replace(/(\\[\s\S])|&((?:[^&\\]|\\[^\\])*?)&/g, (all, kept, sign) => kept || '&' + sign)}\\end{align${star}}`)
      .replace(/\\(begin|end)\{flalign(\*?)\}/g, '\\$1{align$2}')
      // "50%" and "learning_rate" in a text: a % would hide the rest of the formula, and a bare _ is an error.
      .replace(/(\d(?:\\,|\\ |~)?)%(?!\s*\n)/g, '$1\\%')
      .replace(/\\text(?:bf|it|rm|sf|tt)?\{[^{}$\\]*\}/g, text => text.replace(/[_&#]/g, '\\$&'))
      // Without braces Temml writes the name of an operator as several elements, and what stands under it is lost.
      .replace(/(\\underset\s*\{(?:[^{}]|\{[^{}]*\})*\}\s*)\{(\\operatorname\*?\s*\{[^{}]*\})\s*\}/g, '$1{{$2}}')
      // Temml would write a power on it as the third part of a pair.
      .replace(/\\cancelto(?:\s*\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}){2}(?=\s*[\^_])/g, '{$&}');
    // Beside a formula in a line of text there is no margin for its number.
    if (!display) s = s.replace(/\\tag\*?\s*\{([^{}]*)\}/g, '\\quad\\text{($1)}');
    // Lines divided by \\ with no environment around them.
    const lines = display && ownLines(s);
    return lines ? `\\begin{${lines}}${s}\\end{${lines}}` : s;
  }

  // The environment for a formula with a \\ that no braces and no environment hold, or ''.
  function ownLines(s) {
    let depth = 0, aligned = false, divided = false;
    for (const [mark] of s.matchAll(/\\(?:begin|end|left|right)(?![a-zA-Z])|\\\\|\\[^a-zA-Z]|[{}&]/g)) {
      if (mark === '{' || mark === '\\begin' || mark === '\\left') depth++;
      else if (mark === '}' || mark === '\\end' || mark === '\\right') depth--;
      else if (depth === 0 && mark === '&') aligned = true;
      else if (depth === 0 && mark === '\\\\') divided = true;
    }
    return !divided ? '' : aligned ? 'align*' : 'gather*';
  }

  // ---- MathML -> OMML ---------------------------------------------------------------------------------------
  const NARY = new Set([...'∑∏∐∫∬∭∮∯∰∱∲∳⋀⋁⋂⋃⨀⨁⨂⨄⨆']);
  // Operators that end the body of a sum or integral, as Word does when you type one.
  const STOP = new Set([...'=<>≤≥≠≈≡∼≃≅∝→⇒⇔↔,;+−-±∓']);
  const ACCENT = {
    'ˆ': '̂', '^': '̂', '̂': '̂', '˜': '̃', '~': '̃', '̃': '̃',
    '‾': '̅', '¯': '̅', '̄': '̄', '̅': '̅', '→': '⃗', '⃗': '⃗',
    '˙': '̇', '̇': '̇', '¨': '̈', '̈': '̈', 'ˇ': '̌', '̌': '̌',
    '´': '́', '́': '́', '`': '̀', '̀': '̀', '˘': '̆', '̆': '̆', '˚': '̊',
    '←': '\u20d6', '↔': '\u20e1', '…': '\u20db',
  };
  // The invisible operators of MathML, and the mark that asks for a sign as text (Temml puts it after ⊕).
  const INVISIBLE = /[\u2061-\u2064\ufe0e]/g;
  // A letter with no width. Word draws a dotted box where a part of an equation is empty; this keeps it away.
  const NOTHING = '\u200b';
  const BRACKETS = { '(': 1, '[': 1, '{': 1, '⟨': 1, '⌊': 1, '⌈': 1, ')': -1, ']': -1, '}': -1, '⟩': -1, '⌋': -1, '⌉': -1 };
  const BARS = new Set([...'|∣‖∥']);
  // Shapes that stand before the names of points, "△ABC". Word would set them apart from it, as it does a plus sign.
  const SHAPES = new Set([...'△▽▲▼⊙◯']);
  const MATH_FONT = '<w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/>';
  // Arrows (and the long equals sign) that carry a text above or below and grow with it.
  const ARROWS = new Set([...'→←↔⇒⇐⇔⇌⇋⇄⇆↦↪↩⇀⇁↼↽↠↞=']);

  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const kids = n => [...n.children];
  const name = n => n.localName;
  const txt = n => (n.textContent || '').replace(INVISIBLE, '');
  const css = n => n.getAttribute('style') || '';
  const cls = n => n.getAttribute('class') || '';
  const isScript = n => /^(msub|msup|msubsup)$/.test(name(n));
  const unwrap = n => { while (n && name(n) === 'mrow' && n.children.length === 1) n = n.children[0]; return n; };

  // whole: the one element a display formula consists of, or null. forGoogleDocs: brackets in one part (see fence()) and
  // nothing written that is not to be seen. textSize: the size of the text around a formula inside a sentence, in half
  // points, or nothing.
  class Converter {
    constructor(whole, forGoogleDocs, textSize) { this.whole = whole; this.forGoogleDocs = forGoogleDocs; this.textSize = textSize; this.size = 0; }

    // shape: a sign written as text, in the font of the formula.
    run(text, { sty, nor, shape } = {}) {
      if (!text) return '';
      const pr = nor || shape ? '<m:nor/>' : sty ? `<m:sty m:val="${sty}"/>` : '';
      const font = shape || (this.size && !nor) ? MATH_FONT : '';
      const size = this.size ? `<w:sz w:val="${this.size}"/><w:szCs w:val="${this.size}"/>` : '';
      return `<m:r>${pr ? `<m:rPr>${pr}</m:rPr>` : ''}${font || size ? `<w:rPr>${font}${size}</w:rPr>` : ''}<m:t xml:space="preserve">${esc(text)}</m:t></m:r>`;
    }

    // Word draws the parts of a fraction inside a sentence at 11/15 of the text. \dfrac asks for the full size, as the
    // chat shows it, so its parts are written that much larger.
    fraction(n) {
      const before = this.size;
      if (this.textSize && this.inDisplayStyle(n)) this.size = Math.round(this.textSize * 15 / 11);
      const bar = /^0(\.0*)?([a-z]+)?$/.test(n.getAttribute('linethickness') || '') ? '<m:fPr><m:type m:val="noBar"/></m:fPr>' : '';
      const [top, bottom] = kids(n).map(part => this.part(this.conv(part)));
      this.size = before;
      return `<m:f>${bar}<m:num>${top}</m:num><m:den>${bottom}</m:den></m:f>`;
    }

    // \dfrac and \displaystyle leave their mark on an element around the fraction. An index, a power or the part of
    // another fraction in between ends it.
    inDisplayStyle(n) {
      for (let child = n, parent = n.parentElement; parent; child = parent, parent = parent.parentElement) {
        if (parent.hasAttribute('displaystyle')) return parent.getAttribute('displaystyle') === 'true';
        if (/^(mfrac|mroot|m(sub|sup|under|over)+|mmultiscripts)$/.test(name(parent)) && (name(parent) === 'mfrac' || parent.firstElementChild !== child)) return false;
      }
      return false;
    }

    // "…, ⊙O" is a circle, "a ⊙ b" an operation: it has a value before it.
    startsName(n) {
      let before = n.previousElementSibling;
      while (before && name(before) === 'mspace') before = before.previousElementSibling;
      return !before || name(before) === 'mtext' || (name(before) === 'mo' && before.getAttribute('form') !== 'postfix');
    }

    // A sign struck out by \not for which there is no character, "25 is not divisible by 6" with its three dots, say.
    struck(xml, text) { return this.forGoogleDocs ? this.run(text + '\u0338') : this.box(xml, '', 'BLTR'); }

    sign(t, options) {
      if (t === '⟂') t = '⊥'; // the one Word sets apart from its neighbours
      if (t === '|\u0338') t = '∤';
      const bare = t.replace('⟂', '⊥').replace(/\u0338$/, '');
      return bare && bare !== t ? this.struck(this.run(bare, options), bare) : this.run(t, options);
    }

    // A part that must not be empty: a base, a limit, a numerator.
    part(xml) { return xml || this.run(NOTHING); }

    row(nodes) {
      const out = [];
      let atom = false; // whether the last entry of out can carry an index or a power written after it
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const pair = this.sizedPair(nodes, i);
        if (pair) {
          const inner = this.delim(txt(n).trim(), pair.close, nodes.slice(i + 1, pair.end));
          out.push(isScript(nodes[pair.end]) ? this.script(nodes[pair.end], inner) : inner);
          atom = true;
          i = pair.end;
          continue;
        }
        // An index or a power with nothing before it: \ce{H2O} and {}_{2} belong to what stands on their left,
        // {}^{14}_{6}C to what follows.
        if (isScript(n) && !this.conv(kids(n)[0])) {
          const [sub, sup] = this.subSup(n);
          if (!sub && !sup) continue;
          const next = nodes[i + 1];
          if (atom) out.push(this.attach(out.pop(), sub, sup));
          else if (next && !/^(mo|mspace)$/.test(name(next)) && this.conv(next)) {
            out.push(this.before(sub, sup, this.conv(next)));
            i++;
          } else out.push(this.attach('', sub, sup));
          atom = true;
          continue;
        }
        // The bar of "x³/3 \Big|_0^1" is as tall as what stands before it.
        const bar = isScript(n) && this.sizedMark(n);
        if (bar && atom && BRACKETS[bar] !== 1) {
          out.push(this.script(n, this.fence('', bar, [out.pop()])));
          continue;
        }
        // TeX sets a function name apart from what stands before it ("v² sin x"). Temml writes that thin space
        // after a plain letter or number only, so it is added here after a power, a fraction or a closing bracket.
        if (i > 0 && this.startsFunction(n, nodes[i + 1]) && this.endsInAtom(nodes[i - 1])) out.push(this.run('\u2009'));
        const op = this.naryParts(n);
        if (!op) {
          const xml = this.conv(n);
          if (xml) { out.push(xml); atom = this.endsInAtom(n); }
          continue;
        }
        const end = this.bodyEnd(nodes, i + 1);
        out.push(this.nary(op, this.row(nodes.slice(i + 1, end))));
        atom = false;
        i = end - 1;
      }
      return out.join('');
    }

    // Where the body of a sum or integral ends: at a relation, a plus or a minus, but not inside brackets and not at
    // the body's own sign ("∫ −x dx").
    bodyEnd(nodes, start) {
      let depth = 0, begun = false;
      for (let i = start; i < nodes.length; i++) {
        const n = nodes[i];
        const bracket = BRACKETS[name(n) === 'mo' ? txt(n).trim() : this.sizedMark(n)] || 0;
        if (bracket < 0 && depth === 0) return i;
        depth += bracket;
        if (depth === 0 && this.isStop(n) && (begun || !/^[+−\-±∓]$/.test(txt(n).trim()))) return i;
        if (name(n) !== 'mspace') begun = true;
      }
      return nodes.length;
    }

    isStop(n) { return name(n) === 'mo' && STOP.has(txt(n).trim()); }

    // \big( … \Big) in all their sizes: the bracket or bar an element is, possibly with a power or an index on it.
    sizedMark(n) {
      const mark = unwrap(isScript(n) ? kids(n)[0] : n);
      const mo = mark && name(mark) === 'mrow' && kids(mark).length === 2 && !txt(kids(mark)[1]) ? kids(mark)[0] : mark;
      const t = mo && name(mo) === 'mo' && mo.hasAttribute('minsize') ? txt(mo).trim() : '';
      return BRACKETS[t] || BARS.has(t) ? t : '';
    }

    // Where the sized bracket or bar that opens at i closes, or null. Word sizes a pair of brackets by itself.
    sizedPair(nodes, i) {
      const open = isScript(nodes[i]) ? '' : this.sizedMark(nodes[i]);
      if (!open || BRACKETS[open] === -1) return null;
      for (let j = i + 1, depth = 0; j < nodes.length; j++) {
        const mark = this.sizedMark(nodes[j]);
        const bracket = BRACKETS[name(nodes[j]) === 'mo' ? txt(nodes[j]).trim() : mark] || 0;
        if (depth === 0 && mark && j > i + 1 && (BARS.has(open) ? mark === open : bracket < 0)) return { end: j, close: mark };
        depth += bracket;
        if (depth < 0) return null;
      }
      return null;
    }

    // A function name as Temml writes it: a word (possibly with a power or a limit) followed by the invisible
    // "function application" operator, either as siblings or together at the start of their own group.
    startsFunction(n, next) {
      const applies = x => !!x && name(x) === 'mo' && (x.textContent || '').includes('\u2061');
      const word = x => {
        const base = x && /^(msub|msup|msubsup|munder|mover|munderover)$/.test(name(x)) ? kids(x)[0] : x;
        return !!base && name(base) === 'mi' && [...txt(base)].length > 1;
      };
      if (word(n) && applies(next)) return true;
      const k = name(n) === 'mrow' ? kids(n) : [];
      return word(k[0]) && applies(k[1]);
    }

    // True when a node ends in a variable, a number, a power, a fraction or a closing bracket, as opposed to an
    // operator, a space or text.
    endsInAtom(n) {
      const tag = name(n);
      if (tag === 'mspace' || tag === 'mtext') return false;
      if (tag === 'mo') return n.getAttribute('fence') === 'true' && n.getAttribute('form') === 'postfix';
      if (tag === 'mrow' || tag === 'mstyle' || tag === 'mpadded') {
        const k = kids(n).filter(c => name(c) !== 'mspace' || c.hasAttribute('width')); // Temml puts an empty space after the C of \ce{C}
        return k.length > 0 && this.endsInAtom(k[k.length - 1]);
      }
      return true;
    }

    naryParts(node) {
      const n = unwrap(node);
      if (!n) return null;
      const isOp = x => !!x && name(x) === 'mo' && NARY.has(txt(x).trim());
      if (isOp(n)) return { chr: txt(n).trim(), loc: 'subSup' };
      const tag = name(n);
      if (!/^(msub|msup|msubsup|munder|mover|munderover)$/.test(tag)) return null;
      const k = kids(n);
      const base = unwrap(k[0]);
      const under = !isScript(n);
      // \underset{i=1}{\overset{n}{\sum}}: one limit around the other.
      const inner = under && base && /^(munder|mover)$/.test(name(base)) && name(base) !== tag ? this.naryParts(base) : null;
      if (inner) return { ...inner, [tag === 'munder' ? 'sub' : 'sup']: k[1] };
      if (!isOp(base)) return null;
      const p = { chr: txt(base).trim(), loc: under ? 'undOvr' : 'subSup' };
      if (tag === 'msub' || tag === 'munder') p.sub = k[1];
      else if (tag === 'msup' || tag === 'mover') p.sup = k[1];
      else { p.sub = k[1]; p.sup = k[2]; }
      return p;
    }

    nary(p, body) {
      const pr = `<m:chr m:val="${esc(p.chr)}"/><m:limLoc m:val="${p.loc}"/>` +
        (p.sub ? '' : '<m:subHide m:val="1"/>') + (p.sup ? '' : '<m:supHide m:val="1"/>');
      return `<m:nary><m:naryPr>${pr}</m:naryPr><m:sub>${p.sub ? this.part(this.conv(p.sub)) : ''}</m:sub>` +
        `<m:sup>${p.sup ? this.part(this.conv(p.sup)) : ''}</m:sup><m:e>${this.part(body)}</m:e></m:nary>`;
    }

    // \sideset{}{'}\sum: a sum with marks on its sides, and its limits under and over them all.
    markedSum(n) {
      const outer = unwrap(kids(n)[0]);
      const marked = outer && name(outer) === 'mstyle' && kids(outer).length === 1 ? unwrap(kids(outer)[0]) : outer;
      if (!marked || marked === n || !(isScript(marked) || name(marked) === 'mmultiscripts')) return '';
      const sum = this.naryParts(kids(marked)[0]);
      if (!sum) return '';
      const sign = this.nary(sum, '');
      const [sub, sup] = this.subSup(n);
      const xml = name(marked) === 'mmultiscripts' ? this.multi(marked, sign) : this.script(marked, sign);
      const low = sub ? `<m:limLow><m:e>${xml}</m:e><m:lim>${sub}</m:lim></m:limLow>` : xml;
      return sup ? `<m:limUpp><m:e>${low}</m:e><m:lim>${sup}</m:lim></m:limUpp>` : low;
    }

    // ---- indices and powers -----------------------------------------------------------------------------------------
    subSup(n) {
      const k = kids(n);
      return [name(n) === 'msup' ? '' : this.conv(k[1]), name(n) === 'msub' ? '' : this.conv(k[name(n) === 'msup' ? 1 : 2])];
    }

    attach(base, sub, sup) {
      const e = `<m:e>${this.part(base)}</m:e>`;
      if (sub && sup) return `<m:sSubSup>${e}<m:sub>${sub}</m:sub><m:sup>${sup}</m:sup></m:sSubSup>`;
      return sub ? `<m:sSub>${e}<m:sub>${sub}</m:sub></m:sSub>` : `<m:sSup>${e}<m:sup>${this.part(sup)}</m:sup></m:sSup>`;
    }

    script(n, base) { return this.attach(base, ...this.subSup(n)); }

    // An index and a power that stand before their base, as in an isotope.
    before(sub, sup, base) {
      return `<m:sPre><m:sub>${this.part(sub)}</m:sub><m:sup>${this.part(sup)}</m:sup><m:e>${this.part(base)}</m:e></m:sPre>`;
    }

    // \sideset and \prescript: a base with indices and powers on both sides.
    multi(n, base = this.conv(kids(n)[0])) {
      const k = kids(n);
      const cut = k.findIndex(c => name(c) === 'mprescripts');
      const [after, before] = cut < 0 ? [k.slice(1), []] : [k.slice(1, cut), k.slice(cut + 1)];
      let xml = base;
      for (let i = 0; i < after.length; i += 2) {
        const [sub, sup] = [this.conv(after[i]), this.conv(after[i + 1])];
        if (sub || sup) xml = this.attach(xml, sub, sup);
      }
      for (let i = 0; i < before.length; i += 2) {
        const [sub, sup] = [this.conv(before[i]), this.conv(before[i + 1])];
        if (sub || sup) xml = this.before(sub, sup, xml);
      }
      return xml;
    }

    // ---- brackets ---------------------------------------------------------------------------------------------------
    isFence(n) { return n && name(n) === 'mo' && n.getAttribute('fence') === 'true'; }

    fence(open, close, parts, separator = '|') {
      // Of brackets in several parts, such as P(A | B), Google Docs shows only the last one. There the bar is a sign
      // like any other and does not grow with the brackets.
      if (parts.length > 1 && this.forGoogleDocs) return this.fence(open, close, [parts.join(this.run(separator))]);
      return `<m:d><m:dPr><m:begChr m:val="${esc(open)}"/>${parts.length > 1 ? `<m:sepChr m:val="${esc(separator)}"/>` : ''}<m:endChr m:val="${esc(close)}"/></m:dPr>` +
        `${parts.map(xml => `<m:e>${this.part(xml)}</m:e>`).join('')}</m:d>`;
    }

    delim(open, close, inner) {
      const only = inner.length === 1 ? unwrap(inner[0]) : null;
      if (only && name(only) === 'mtable') return this.isLines(only) ? this.fence(open, close, [this.table(only)]) : this.matrix(only, open, close);
      // \middle| grows with the brackets, as Word's separator does.
      const isMiddle = n => name(n) === 'mo' && n.getAttribute('stretchy') === 'true' && n.getAttribute('form') === 'infix';
      const middles = [...new Set(inner.filter(isMiddle).map(n => txt(n).trim()))];
      if (middles.length !== 1) return this.fence(open, close, [this.row(inner)]);
      const parts = [[]];
      for (const n of inner) { if (isMiddle(n)) parts.push([]); else parts[parts.length - 1].push(n); }
      return this.fence(open, close, parts.map(nodes => this.row(nodes)), middles[0]);
    }

    // ---- tables -----------------------------------------------------------------------------------------------------
    rows(t) { return kids(t).filter(r => /^(mtr|mlabeledtr)$/.test(name(r))).map(r => kids(r).filter(c => name(c) === 'mtd')); }

    // Lines of equations (aligned, gather, split, …), as opposed to a matrix or an array with columns of its own. An
    // {rl} or {rcl} array without lines is the old way to write aligned equations.
    isLines(t) {
      if (/tml-jot/.test(cls(t)) || /width:\s*100%/.test(css(t))) return true;
      const rows = this.rows(t);
      if (rows.length === 1 && t.getAttribute('displaystyle') === 'true') return true; // equation*
      if (rows.some(r => r.some(c => /border/.test(css(c))))) return false;
      if (rows.every(r => r.length === 1)) return rows.every(r => !/tml-(left|right)/.test(cls(r[0])));
      const columns = Array.from({ length: Math.max(...rows.map(r => r.length)) }, (_, i) => this.align(rows, i)[0]).join('');
      return /^rc?l$/.test(columns);
    }

    align(rows, i) {
      const c = rows.map(r => r[i]).find(Boolean);
      return (/tml-(left|right)/.exec(c ? cls(c) : '') || [])[1] || 'center';
    }

    // The rows of equations, and beside them the cell with the \tag of each, or null. Equations that can be numbered
    // stand between two empty columns, the second of which holds the \tag.
    numbered(t) {
      const rows = this.rows(t);
      if (!rows.every(r => r.length > 2 && /(^|;)width:/.test(css(r[0])))) return [rows, rows.map(() => null)];
      return [rows.map(r => r.slice(1, -1)), rows.map(r => (txt(r[r.length - 1]).trim() ? r[r.length - 1] : null))];
    }

    // One row of equations, with the mark in front of every column but the first. LaTeX puts a gap where a
    // right-aligned column follows a left-aligned one (a &= b & c &= d), for which an em space stands in.
    line(r, mark) {
      return r.map((c, i) => {
        if (i === 0) return this.row(kids(c));
        const gap = /tml-right/.test(cls(c)) && /tml-left/.test(cls(r[i - 1])) && !/padding-left:\s*0em/.test(css(c)) ? '\u2003' : '';
        return this.run(mark + gap) + this.row(kids(c));
      }).join('');
    }

    table(t) {
      if (!this.isLines(t)) return this.matrix(t);
      const [rows, tags] = this.numbered(t);
      // Word sets what follows a "#" at the right margin, as its own equation editor does, but only where the array is
      // the whole formula. Elsewhere the number goes behind a gap.
      const margin = t === this.whole;
      const number = cell => (cell ? this.run(margin ? '#' : '\u2003\u2003') + this.conv(cell) : '');
      const isMultline = rows.length > 1 && rows.every(r => r.length === 1) && /tml-left/.test(cls(rows[0][0]));
      // Word lines up the rows of an equation array at a literal "&" in the text, as its own equation editor saves
      // them; it ignores m:aln.
      const lines = rows.map((r, i) => (isMultline ? this.run('&' + (i ? '\u2003\u2003' : '')) + this.row(kids(r[0]))
        : this.line(r, rows.length > 1 ? '&' : '')) + number(tags[i]));
      const numbered = tags.some(Boolean) && margin;
      if (lines.length === 1 && !numbered) return lines[0];
      return `<m:eqArr>${numbered ? '<m:eqArrPr><m:maxDist m:val="1"/></m:eqArrPr>' : ''}${lines.map(xml => `<m:e>${this.part(xml)}</m:e>`).join('')}</m:eqArr>`;
    }

    // A matrix, in its brackets if it has any. The vertical lines of an array ({cc|c}) become the separators of Word's
    // brackets, so what stands between them is a matrix each.
    matrix(t, open = '', close = '') {
      const rows = this.rows(t);
      const cols = Math.max(1, ...rows.map(r => r.length));
      const lineAfter = i => rows.every(r => !r[i] || /border-right/.test(css(r[i])));
      const blocks = [[]];
      for (let i = 0; i < cols; i++) {
        blocks[blocks.length - 1].push(i);
        if (i < cols - 1 && lineAfter(i)) blocks.push([]);
      }
      const cells = rows.map(r => Array.from({ length: cols }, (_, i) => (r[i] ? this.row(kids(r[i])) : '')));
      // Beside a fraction, the rows of the other blocks need its height, or they would not stand level.
      const isTall = xml => /<m:(f|m|rad|nary|eqArr|limLow|limUpp)>/.test(xml);
      const strut = blocks.length < 2 || this.forGoogleDocs ? () => '' : r => {
        const tall = cells[r].filter(isTall).join('');
        return tall && `<m:phant><m:phantPr><m:show m:val="0"/><m:zeroWid m:val="1"/></m:phantPr><m:e>${tall}</m:e></m:phant>`;
      };
      const gap = this.run('\u2005');
      const parts = blocks.map((columns, b) => (b ? gap : '') + `<m:m><m:mPr><m:plcHide m:val="1"/><m:mcs>` +
        columns.map(i => `<m:mc><m:mcPr><m:count m:val="1"/><m:mcJc m:val="${this.align(rows, i)}"/></m:mcPr></m:mc>`).join('') + '</m:mcs></m:mPr>' +
        cells.map((c, r) => `<m:mr>${columns.map((i, k) => `<m:e>${k ? '' : strut(r)}${c[i]}</m:e>`).join('')}</m:mr>`).join('') + '</m:m>' + (b < blocks.length - 1 ? gap : ''));
      const first = open || (rows.length && rows.every(r => r[0] && /border-left/.test(css(r[0]))) ? '|' : '');
      const last = close || (rows.length && lineAfter(cols - 1) ? '|' : '');
      return first || last || parts.length > 1 ? this.fence(first, last, parts) : parts[0];
    }

    // ---- marks over and under -----------------------------------------------------------------------------------------
    // The parts of a munder, mover or munderover: everything but the last ones is the base (Temml writes the name in
    // \underset{x}{\operatorname{f}} as several elements).
    split(n) {
      const k = kids(n);
      const scripts = name(n) === 'munderover' ? 2 : 1;
      return [k.slice(0, k.length - scripts), ...k.slice(-scripts)];
    }

    // An arrow with a text above, below or on both sides.
    arrow(n) {
      const [base, first, second] = this.split(n);
      const mo = base.length === 1 ? unwrap(base[0]) : null;
      if (!mo || name(mo) !== 'mo' || mo.getAttribute('stretchy') !== 'true' || !ARROWS.has(txt(mo).trim())) return '';
      // Temml hangs an empty space of the arrow's width on the text, which grows by itself in Word.
      const label = x => {
        if (!x || name(x) === 'mspace') return '';
        const inner = /^(munder|mover)$/.test(name(x)) && name(kids(x)[1]) === 'mspace' ? kids(x)[0] : x;
        const nodes = (name(inner) === 'mrow' ? kids(inner) : [inner]).filter(c => name(c) !== 'mspace');
        return this.row(nodes);
      };
      const above = label(name(n) === 'mover' ? first : second), below = label(name(n) === 'mover' ? null : first);
      const chr = txt(mo).trim();
      if (!above && !below) return this.run(chr);
      const pad = xml => this.run('\u2003') + xml + this.run('\u2003');
      const grow = (xml, top) => `<m:groupChr><m:groupChrPr><m:chr m:val="${chr}"/><m:pos m:val="${top ? 'top' : 'bot'}"/><m:vertJc m:val="${top ? 'top' : 'bot'}"/></m:groupChrPr><m:e>${pad(xml)}</m:e></m:groupChr>`;
      const drawn = !above ? grow(below, true) : below ? `<m:limLow><m:e>${grow(above)}</m:e><m:lim>${below}</m:lim></m:limLow>` : grow(above);
      return `<m:box><m:boxPr><m:opEmu m:val="1"/></m:boxPr><m:e>${drawn}</m:e></m:box>`;
    }

    over(n) {
      const [base, top] = this.split(n);
      const e = `<m:e>${this.part(this.row(base))}</m:e>`;
      if (top && name(top) === 'mspace') return this.row(base);
      const t = top && name(top) === 'mo' ? txt(top).trim() : '';
      if ('⏞︷⏜⌢'.includes(t) && t) return `<m:groupChr><m:groupChrPr><m:chr m:val="${t === '⏜' || t === '⌢' ? '⏜' : '⏞'}"/><m:pos m:val="top"/><m:vertJc m:val="bot"/></m:groupChrPr>${e}</m:groupChr>`;
      if ((t === '‾' || t === '¯') && top.getAttribute('stretchy') === 'true') return `<m:bar><m:barPr><m:pos m:val="top"/></m:barPr>${e}</m:bar>`;
      if (t && ACCENT[t]) return `<m:acc><m:accPr><m:chr m:val="${ACCENT[t]}"/></m:accPr>${e}</m:acc>`;
      return `<m:limUpp>${e}<m:lim>${this.part(this.conv(top))}</m:lim></m:limUpp>`;
    }

    under(n) {
      const [base, bot] = this.split(n);
      const e = `<m:e>${this.part(this.row(base))}</m:e>`;
      if (bot && name(bot) === 'mspace') return this.row(base);
      const t = bot && name(bot) === 'mo' ? txt(bot).trim() : '';
      if (t === '⏟' || t === '︸') return `<m:groupChr><m:groupChrPr><m:chr m:val="⏟"/><m:pos m:val="bot"/><m:vertJc m:val="top"/></m:groupChrPr>${e}</m:groupChr>`;
      if ((t === '_' || t === '‾' || t === '¯') && bot.getAttribute('stretchy') === 'true') return `<m:bar><m:barPr><m:pos m:val="bot"/></m:barPr>${e}</m:bar>`;
      return `<m:limLow>${e}<m:lim>${this.part(this.conv(bot))}</m:lim></m:limLow>`;
    }

    // A frame (\boxed) with some of its sides left out, or with strokes through what is in it (\cancel).
    box(xml, sides = 'Top Bot Left Right', strokes = '') {
      const hide = ['Top', 'Bot', 'Left', 'Right'].filter(side => !sides.includes(side)).map(side => `<m:hide${side} m:val="1"/>`).join('');
      const strike = ['H', 'V', 'BLTR', 'TLBR'].filter(way => strokes.includes(way)).map(way => `<m:strike${way} m:val="1"/>`).join('');
      return `<m:borderBox>${hide || strike ? `<m:borderBoxPr>${hide}${strike}</m:borderBoxPr>` : ''}<m:e>${this.part(xml)}</m:e></m:borderBox>`;
    }

    enclosed(n) {
      const how = n.getAttribute('notation') || '';
      const inner = this.row(kids(n));
      if (how === 'top') return `<m:bar><m:barPr><m:pos m:val="top"/></m:barPr><m:e>${this.part(inner)}</m:e></m:bar>`;
      if (how === 'bottom') return `<m:bar><m:barPr><m:pos m:val="bot"/></m:barPr><m:e>${this.part(inner)}</m:e></m:bar>`;
      if (/strike/.test(how)) return this.box(inner, '', [/updiagonal/.test(how) && 'BLTR', /downdiagonal/.test(how) && 'TLBR', /horizontal/.test(how) && 'H'].filter(Boolean).join(' '));
      if (how === 'longdiv') return this.box(inner, 'Top Left');
      if (how === 'actuarial') return this.box(inner, 'Top Right');
      if (how === 'phasorangle') return this.run('∠') + inner;
      return this.box(inner);
    }

    space(n) {
      const [, size, unit] = /^(-?[\d.]+)(em|ex|pt|px|cm|mm|in)$/.exec(n.getAttribute('width') || '') || [];
      const em = size * { em: 1, ex: 0.43, pt: 0.1, px: 0.0625, cm: 2.37, mm: 0.237, in: 6 }[unit];
      if (!(em > 0)) return '';
      return this.run(em >= 0.9 ? '\u2003'.repeat(Math.min(12, Math.round(em))) : em >= 0.25 ? '\u2005' : '\u2009');
    }

    conv(n) {
      if (!n) return '';
      const k = kids(n);
      switch (name(n)) {
        case 'math': case 'mstyle': case 'mpadded': case 'mtd': return this.row(k);
        case 'semantics': return this.conv(k[0]);
        case 'annotation': case 'annotation-xml': return '';
        case 'mphantom': {
          // Room for something not shown. Temml also uses it without any width or height, as a prop.
          const inner = this.forGoogleDocs || /^0(\.1)?px$/.test(n.parentElement.getAttribute('width') || '') || n.parentElement.getAttribute('height') === '0px' ? '' : this.row(k);
          return inner && `<m:phant><m:phantPr><m:show m:val="0"/></m:phantPr><m:e>${inner}</m:e></m:phant>`;
        }
        case 'merror': throw new Error('math error');
        case 'mrow': {
          if (k.length >= 2 && this.isFence(k[0]) && this.isFence(k[k.length - 1])) return this.delim(txt(k[0]).trim(), txt(k[k.length - 1]).trim(), k.slice(1, -1));
          if (/(^|;)border:/.test(css(n))) return this.box(this.row(k)); // \boxed
          if (k.length === 3 && txt(k[0]) === '\u0338') return this.struck(this.conv(k[2]), txt(k[2]).trim()); // \not
          // \cancelto{0}{x}: x struck through, with the 0 as its power.
          if (k.length === 2 && cls(k[0]) === 'menclose' && name(k[1]) === 'mover') return this.attach(this.box(this.conv(kids(k[0])[0]), '', 'BLTR'), '', this.conv(kids(k[1])[1]));
          return this.row(k);
        }
        case 'mi': {
          const t = txt(n);
          if (SHAPES.has(t)) return this.run(t, { shape: true });
          const plain = n.getAttribute('mathvariant') === 'normal' || [...t.replace(/\u0338$/, '')].length > 1;
          return this.sign(t, plain ? { sty: 'p' } : {});
        }
        case 'mn': return this.run(txt(n));
        case 'mo': {
          // A stroke of \not comes as a character of its own; joined with its sign it is one that Word knows.
          const t = txt(n).normalize('NFC');
          if (/^[a-z]{2,}$/i.test(t)) return this.run('\u2004') + this.run(t, { sty: 'p' }) + this.run('\u2004'); // \bmod
          if (SHAPES.has(t) && this.startsName(n)) return this.run(t, { shape: true });
          // \mid: the bar that Word sets apart from its neighbours.
          return this.sign(t === '|' && n.hasAttribute('lspace') && !n.hasAttribute('minsize') ? '∣' : t);
        }
        case 'mtext': case 'ms': return this.run(txt(n), { nor: true });
        case 'mspace': return this.space(n);
        case 'mfrac': return this.fraction(n);
        case 'msqrt': return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg></m:deg><m:e>${this.part(this.row(k))}</m:e></m:rad>`;
        case 'mroot': return `<m:rad><m:deg>${this.conv(k[1])}</m:deg><m:e>${this.part(this.conv(k[0]))}</m:e></m:rad>`;
        case 'msub': case 'msup': case 'msubsup': case 'munder': case 'mover': case 'munderover': {
          const p = this.naryParts(n);
          if (p) return this.nary(p, '');
          if (isScript(n)) return this.markedSum(n) || this.script(n, this.conv(k[0]));
          const arrow = this.arrow(n);
          if (arrow) return arrow;
          if (name(n) === 'mover') return this.over(n);
          if (name(n) === 'munder') return this.under(n);
          const [base, bot, top] = this.split(n);
          return `<m:limUpp><m:e><m:limLow><m:e>${this.part(this.row(base))}</m:e><m:lim>${this.part(this.conv(bot))}</m:lim></m:limLow></m:e><m:lim>${this.part(this.conv(top))}</m:lim></m:limUpp>`;
        }
        case 'mmultiscripts': return this.multi(n);
        case 'menclose': return this.enclosed(n);
        case 'mtable': return this.table(n);
        default: return this.row(k);
      }
    }
  }

  const parseMath = mathml => {
    const tpl = document.createElement('template');
    tpl.innerHTML = mathml;
    const math = tpl.content.querySelector('math');
    if (!math) throw new Error('no math element');
    return math;
  };
  // The one element a formula consists of (Temml adds the LaTeX source beside it), or null.
  const wholeOf = math => { let n = math; while (n && /^(math|semantics|mrow)$/.test(name(n))) { const k = kids(n).filter(c => name(c) !== 'annotation'); n = k.length === 1 ? k[0] : null; } return n; };

  // MathML string -> OMML string (<m:oMath> for inline, <m:oMathPara> for display). textSize: see Converter.
  function mathmlToOmml(mathml, display, forGoogleDocs, textSize) {
    const math = parseMath(mathml);
    const inner = new Converter(display ? wholeOf(math) : null, forGoogleDocs, forGoogleDocs ? 0 : textSize).conv(math);
    if (!inner) throw new Error('empty formula');
    const om = `<m:oMath>${inner}</m:oMath>`;
    return display ? `<m:oMathPara>${om}</m:oMathPara>` : om;
  }

  function latexToOmml(latex, display, forGoogleDocs, textSize) {
    return mathmlToOmml(latexToMathml(latex, display), display, forGoogleDocs, textSize);
  }

  // A display formula that is an array with horizontal lines, such as a truth table or a written addition. Word's
  // equations have no such lines, so it goes into a Word table: rows of cells { omml, align, lines } with the sides
  // that have a line. Null for any other formula.
  function linedArray(latex, forGoogleDocs) {
    const t = wholeOf(parseMath(latexToMathml(latex, true)));
    if (!t || name(t) !== 'mtable') return null;
    // The frame of a \boxed around the array is not in the table: for Google Docs it stays an equation, which is warned of.
    if (forGoogleDocs) for (let n = t.parentElement; n; n = n.parentElement) if (/border/.test(css(n))) return null;
    const converter = new Converter(null, forGoogleDocs), rows = converter.rows(t);
    if (!rows.some(r => r.some(c => /border-(top|bottom)/.test(css(c))))) return null;
    const cols = Math.max(...rows.map(r => r.length));
    return rows.map(r => Array.from({ length: cols }, (_, i) => {
      const xml = r[i] ? converter.row(kids(r[i])) : '';
      return { omml: xml && `<m:oMath>${xml}</m:oMath>`, align: converter.align(rows, i), lines: r[i] ? [...css(r[i]).matchAll(/border-(top|bottom|left|right)/g)].map(m => m[1]) : [] };
    }));
  }

  // The lines of a display formula, for Google Docs, which would put the lines of one equation behind each other: an
  // equation { omml, number } for each, the \tag as text. What follows the lines, such as a full stop or a \tag for all of
  // them, goes to the last one. Null for a formula of one line without a number.
  function equationLines(latex) {
    const converter = new Converter(null, true);
    // What the element holds, without the wrappers and the parts that show nothing. The frame of \boxed is no wrapper.
    const partsOf = n => kids(n).filter(c => name(c) !== 'annotation' && txt(c).trim())
      .flatMap(c => (/^(semantics|mrow)$/.test(name(c)) && !/border/.test(css(c)) ? partsOf(c) : [c]));
    const linesOf = n => {
      const [t, ...rest] = partsOf(n);
      if (!t || name(t) !== 'mtable' || !converter.isLines(t) || !rest.every(c => /^\s*[.,;:]\s*$/.test(txt(c)))) return null;
      const [rows, tags] = converter.numbered(t);
      const lines = rows.flatMap((r, i) => {
        const inner = (r.length === 1 && linesOf(r[0])) || [{ xml: converter.line(r, ''), number: '' }];
        if (tags[i]) inner[inner.length - 1].number ||= txt(tags[i]).trim();
        return inner;
      }).filter(line => line.xml);
      if (lines.length) lines[lines.length - 1].xml += rest.map(c => converter.conv(c)).join('');
      return lines;
    };
    const lines = linesOf(parseMath(latexToMathml(latex, true)));
    return lines && (lines.length > 1 || lines[0]?.number) ? lines.map(({ xml, number }) => ({ omml: `<m:oMath>${xml}</m:oMath>`, number })) : null;
  }

  DS.math = { protectMath, parseMarkdown, restoreMath, markdownToHtml, latexToMathml, mathmlToOmml, latexToOmml, linedArray, equationLines, mathSpan };
})();
