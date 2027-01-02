/*
 * Reads what people paste into the LaTeX to Word converter (latex-to-word-equation-converter.html) or open in the
 * Markdown to Word one (markdown-to-word-converter.html), and gives
 * DocShift's engine (math.js, normalize.js, formats.js and docx-out.js beside this file, copied from the extension) the
 * Markdown it understands. Two jobs:
 *  - fromClipboard: an answer copied in a chat brings formatted text (HTML) along with the plain text. The HTML still
 *    holds each formula, as LaTeX or as MathML, when the plain text has lost its marks or its fractions.
 *  - read: Markdown whose formulas miss their marks, such as a bare \frac{a}{b} on its own line, an align block, or
 *    \[ … \] that some other program turned into [ … ].
 */
(() => {
  'use strict';

  const DS = window.DocShift;
  // Parsed in a template, which loads and runs nothing. A picture leaves only its name, so that the site it lies on does
  // not learn that somebody converts the answer; one without a name (a site's small icon) leaves the given word. A page
  // that takes pictures too says with own(img) what stands in the picture's place.
  function parse(html, picture, own) {
    const t = document.createElement('template');
    t.innerHTML = html;
    t.content.querySelectorAll('img').forEach(img => {
      const instead = own?.(img);
      if (instead) { if (instead !== img) img.replaceWith(instead); return; }
      const name = document.createElement('em');
      // Wikipedia shows a formula as a picture beside its MathML. Where only the picture was copied, its text is the LaTeX.
      if (/mwe-math-fallback-image/.test(img.className)) {
        name.dataset.math = img.alt;
        if (img.parentElement?.querySelector('math')) img.remove(); else img.replaceWith(name);
        return;
      }
      name.textContent = `[${img.alt || picture}]`;
      if (img.alt || picture) img.replaceWith(name); else img.remove();
    });
    return t;
  }

  // ---- MathML -> LaTeX ----------------------------------------------------------------------------------------------
  // For the MathML that KaTeX draws in ChatGPT, Gemini, Claude and DeepSeek. A selection made with the mouse brings it
  // without the LaTeX it was made from, because browsers leave out what they do not show.
  const FUNCTIONS = new Set(('arccos arcsin arctan arg cos cosh cot coth csc deg det dim exp gcd hom inf ker lg lim ln '
    + 'log max min Pr sec sin sinh sup tan tanh').split(' '));
  const SYMBOLS = { '{': '\\{', '}': '\\}', '%': '\\%', '#': '\\#', '&': '\\&', _: '\\_', $: '\\$', '\\': '\\backslash ', '−': '-', '′': '\\prime ',
    '∣': '|', '∥': '\\|', '~': '\\sim ', '∑': '\\sum ', '∏': '\\prod ', '∐': '\\coprod ', '∫': '\\int ', '∬': '\\iint ', '∭': '\\iiint ', '∮': '\\oint ',
    '⋃': '\\bigcup ', '⋂': '\\bigcap ', '⋁': '\\bigvee ', '⋀': '\\bigwedge ', '⨁': '\\bigoplus ', '⨂': '\\bigotimes ' };
  const VARIANTS = { normal: 'mathrm', bold: 'mathbf', italic: 'mathit', 'bold-italic': 'boldsymbol', 'double-struck': 'mathbb', script: 'mathcal',
    'bold-script': 'mathcal', fraktur: 'mathfrak', 'sans-serif': 'mathsf', monospace: 'mathtt' };
  const ACCENTS = { '^': ['hat', 'widehat'], 'ˆ': ['hat', 'widehat'], '~': ['tilde', 'widetilde'], '˜': ['tilde', 'widetilde'], 'ˉ': ['bar', 'overline'],
    '¯': ['bar', 'overline'], '‾': ['overline', 'overline'], '⃗': ['vec', 'overrightarrow'], '→': ['overrightarrow', 'overrightarrow'],
    '←': ['overleftarrow', 'overleftarrow'], '˙': ['dot', 'dot'], '¨': ['ddot', 'ddot'], 'ˇ': ['check', 'check'], '˘': ['breve', 'breve'],
    'ˊ': ['acute', 'acute'], 'ˋ': ['grave', 'grave'], '⏞': ['overbrace', 'overbrace'], '⏟': ['underbrace', 'underbrace'] };
  const kids = n => [...n.children].filter(c => !/^annotation/.test(c.localName));
  const visible = n => n.textContent.replace(/[\u2061-\u2064\u200b]/g, '');
  const alone = n => { while (n && /^(mrow|mstyle|mpadded)$/.test(n.localName) && kids(n).length === 1) n = kids(n)[0]; return n; };
  const isOperator = n => !!n && n.localName === 'mo';
  const isFence = n => isOperator(n) && n.getAttribute('fence') === 'true';
  const isStretchy = n => isOperator(n) && n.getAttribute('stretchy') === 'true';
  // The NFC form joins a stroke that follows its symbol (\not\in) into one character.
  const symbols = text => [...text.normalize('NFC')].map(c => SYMBOLS[c] || c).join('');
  const fence = n => { const t = visible(n).trim(); return ({ '{': '\\{', '}': '\\}', '∣': '|', '∥': '\\|' })[t] || t || '.'; };

  function identifier(n) {
    const t = visible(n).replace(/\s+/g, ' ').trim();
    if (/^[a-z ]{2,}$/i.test(t)) {
      if (FUNCTIONS.has(t)) return `\\${t} `;
      if (t === 'lim sup' || t === 'lim inf') return `\\${t.replace(' ', '')} `;
      return `\\operatorname{${t.replace(/ /g, '\\,')}}`;
    }
    const variant = VARIANTS[n.getAttribute('mathvariant')];
    return variant && /^[a-z0-9α-ω]+$/i.test(t) ? `\\${variant}{${t}}` : symbols(t);
  }

  function space(n) {
    const em = parseFloat(n.getAttribute('width')) || 0;
    return em >= 1.9 ? '\\qquad ' : em >= 0.9 ? '\\quad ' : em >= 0.25 ? '\\;' : em > 0 ? '\\,' : '';
  }

  function words(n) {
    const t = visible(n);
    if (!t.trim()) return t === '\u2009' ? '\\,' : '\\ ';
    return `\\text{${t.replace(/\u00a0/g, ' ').replace(/([{}%#&_$])/g, '\\$1')}}`;
  }

  // Brackets that grow with their content come as a row that starts and ends with a fence; one side may be missing.
  function row(n) {
    const k = kids(n);
    const open = isFence(k[0]), close = k.length > 1 && isFence(k[k.length - 1]);
    if (n.localName !== 'mrow' || (!open && !close) || k.length < 2) return k.map(latex).join('');
    const inner = k.slice(open ? 1 : 0, close ? -1 : undefined).map(c => (isFence(c) ? `\\middle${fence(c)} ` : latex(c))).join('');
    return `\\left${open ? fence(k[0]) : '.'} ${inner}\\right${close ? fence(k[k.length - 1]) : '.'} `;
  }

  function table(n) {
    const columns = (n.getAttribute('columnalign') || 'center').trim().split(/\s+/).map(a => a[0]);
    let numbered = false;
    const rows = kids(n).map(kids).map(cells => {
      // Equations that can carry numbers have an empty cell on both sides and the number after them.
      const framed = cells.length === columns.length + 3 || n.getAttribute('width') === '100%';
      const number = framed ? visible(cells[cells.length - 1]).trim().replace(/^\(|\)$/g, '') : '';
      numbered ||= !!number;
      return (framed ? cells.slice(1, -2) : cells).map(row).join(' & ') + (number ? `\\tag{${number}}` : '');
    });
    const body = rows.join(' \\\\ ');
    if (numbered && rows.length === 1) return body;
    if (/^(rl)+r?$/.test(columns.join(''))) return numbered ? `\\begin{align} ${body} \\end{align}` : `\\begin{aligned} ${body} \\end{aligned}`;
    return columns.every(c => c === 'l') ? `\\begin{array}{${columns.join('')}} ${body} \\end{array}` : `\\begin{matrix} ${body} \\end{matrix}`;
  }

  function overUnder(n) {
    const [base, first, second] = kids(n);
    const over = n.localName === 'mover' ? first : second, under = n.localName === 'mover' ? null : first;
    const inner = alone(base);
    const mark = over && !under ? alone(over) : under && !over ? alone(under) : null;
    if (isStretchy(inner) && /^[→←]$/.test(visible(inner))) {
      return `\\x${visible(inner) === '→' ? 'right' : 'left'}arrow${under ? `[${latex(under)}]` : ''}{${over ? latex(over) : ''}}`;
    }
    if (isOperator(mark) && ACCENTS[visible(mark)]) {
      const name = under && /[‾¯ˉ]/.test(visible(mark)) ? 'underline' : ACCENTS[visible(mark)][isStretchy(mark) ? 1 : 0];
      return `\\${name}{${latex(base)}}`;
    }
    const written = latex(base);
    // Limits stay under and over a sum, "lim" or a brace; anything else is one thing set over another.
    if (/^\\(operatorname\{|(over|under)brace\{|[a-z]+ $)/i.test(written)) {
      const name = written.replace(/^\\operatorname\{/, '\\operatorname*{');
      return `${name}${under ? `_{${latex(under)}}` : ''}${over ? `^{${latex(over)}}` : ''}`;
    }
    const lower = under ? `\\underset{${latex(under)}}{${written}}` : written;
    return over ? `\\overset{${latex(over)}}{${lower}}` : lower;
  }

  function latex(n) {
    const k = kids(n);
    // The base of a power or an index: braces unless it is one letter, one number or an operator such as a sum.
    const base = x => { const t = latex(x); return /^(.|\d+|\\[a-z]+ )$/i.test(t) ? t : `{${t}}`; };
    switch (n.localName) {
      // KaTeX puts an operator with something set over or under it inside another <mo> or <mi>.
      case 'mi': return k.length ? k.map(latex).join('') : identifier(n);
      case 'mn': return n.getAttribute('mathvariant') === 'bold' ? `\\mathbf{${visible(n)}}` : visible(n);
      case 'mo': return k.length ? k.map(latex).join('') : symbols(visible(n).trim());
      case 'mtext': case 'ms': return words(n);
      case 'mspace': return space(n);
      case 'mfrac': return /^0/.test(n.getAttribute('linethickness') || '') ? `{${latex(k[0])} \\atop ${latex(k[1])}}` : `\\frac{${latex(k[0])}}{${latex(k[1])}}`;
      case 'msqrt': return `\\sqrt{${k.map(latex).join('')}}`;
      case 'mroot': return `\\sqrt[${latex(k[1])}]{${latex(k[0])}}`;
      case 'msub': return `${base(k[0])}_{${latex(k[1])}}`;
      case 'msup': return `${base(k[0])}^{${latex(k[1])}}`;
      case 'msubsup': return `${base(k[0])}_{${latex(k[1])}}^{${latex(k[2])}}`;
      case 'munder': case 'mover': case 'munderover': return overUnder(n);
      case 'mtable': return table(n);
      case 'mfenced': return `\\left${n.getAttribute('open') || '('} ${k.map(latex).join((n.getAttribute('separators') ?? ',').trim().slice(0, 1))}\\right${n.getAttribute('close') || ')'} `;
      case 'mmultiscripts': {
        const cut = k.findIndex(c => c.localName === 'mprescripts'), after = k.slice(1, cut < 0 ? undefined : cut), before = cut < 0 ? [] : k.slice(cut + 1);
        const scripts = list => list.map((c, i) => (visible(c).trim() ? `${i % 2 ? '^' : '_'}{${latex(c)}}` : '')).join('');
        return `${before.length ? `{}${scripts(before)}` : ''}${base(k[0])}${scripts(after)}`;
      }
      case 'mphantom': return `\\phantom{${k.map(latex).join('')}}`;
      case 'menclose': {
        const how = n.getAttribute('notation') || '';
        const up = /\bupdiagonal/.test(how), down = /\bdowndiagonal/.test(how);
        const name = up && down ? 'xcancel' : up ? 'cancel' : down ? 'bcancel' : /box/.test(how) ? 'boxed' : '';
        return name ? `\\${name}{${k.map(latex).join('')}}` : k.map(latex).join('');
      }
      case 'semantics': return k[0] ? latex(k[0]) : '';
      default: return row(n).replace(/(\\mathrm\{[a-z0-9]+)\}(?=\\mathrm\{)/gi, '$1').replace(/(\\mathrm\{[a-z0-9]+)((?:\\mathrm\{[a-z0-9]+)+)\}/gi, (all, first, rest) => first + rest.replace(/\\mathrm\{/g, '') + '}');
    }
  }

  // ---- the clipboard ------------------------------------------------------------------------------------------------
  // Characters a line-by-line reading trips over: old line ends, and the mark a PDF viewer puts where a word was divided.
  const clean = text => text.replace(/^\ufeff/, '').replace(/\r\n?|[\u2028\u2029]/g, '\n').replace(/[\ufffe\uffff]/g, '');
  const formulasIn = markdown => DS.math.protectMath(markdown).math.length;
  const isMarkdown = text => /^#{1,6} |^```|\*\*\S|^\s*\|.*\|.*\|/m.test(text) || formulasIn(text) > 0;

  const BRACKETS = ['\uE1F0', '\uE1F1'];
  // Markdown for a paste, or null when the plain text is as good as it gets: Markdown from a copy button, or text with
  // nothing the formatted version could add.
  function fromClipboard(html, text) {
    if (!html) return null;
    const page = parse(clean(html).replace(/<!--[\s\S]*?-->/g, '')), root = page.content;
    root.querySelectorAll('style, script, button, .katex-html').forEach(n => n.remove());
    // Google Docs wraps everything it copies in a <b> that is not bold.
    root.querySelectorAll('b[id^="docs-internal-guid"]').forEach(n => n.replaceWith(...n.childNodes));
    const maths = [...root.querySelectorAll('[data-math], math')].filter(n => !n.parentElement?.closest('[data-math]'));
    if (maths.length ? formulasIn(text) >= maths.length / 2 : !root.querySelector('h1, h2, h3, h4, table, ul, ol, pre') || isMarkdown(text)) return null;
    for (const n of maths) {
      const source = n.getAttribute('data-math') || n.querySelector('annotation[encoding="application/x-tex"]')?.textContent || n.getAttribute('alttext') || latex(n);
      const span = document.createElement('span');
      span.dataset.latex = source;
      const display = n.getAttribute('display') === 'block' || n.classList.contains('math-block') || n.closest('.katex-display');
      span.dataset.display = display ? 'block' : 'inline';
      n.replaceWith(span);
    }
    // A code block's own bar (language, copy button) is not part of the code.
    root.querySelectorAll('pre').forEach(pre => { const code = pre.querySelector('code'); if (code) pre.replaceChildren(code); });
    // The engine writes a bracket of the text as \[, which would read as the start of a formula, so brackets travel as
    // two characters of their own.
    for (const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); walk.nextNode();) {
      walk.currentNode.data = walk.currentNode.data.replace(/\[/g, BRACKETS[0]).replace(/\]/g, BRACKETS[1]);
    }
    const message = { role: 'assistant', html: DS.normalize.sanitize(page.innerHTML) };
    return DS.formats.toMarkdown({ messages: [message], names: {} }, { labels: false, includeTitle: false }).trim()
      .replaceAll(BRACKETS[0], '[').replaceAll(BRACKETS[1], ']');
  }

  // ---- Markdown with formulas that miss their marks -----------------------------------------------------------------
  const ALIGNED = 'equation|align|alignat|gather|multline|split|eqnarray|flalign', INNER = 'aligned|gathered|alignedat|cases|rcases|array|smallmatrix|[bpvBV]?matrix';
  const DISPLAY_ONLY = new RegExp(`^\\s*\\\\begin\\{(?:${ALIGNED})\\*?\\}`);
  const BLOCK = new RegExp(`\\\\begin\\{((?:${ALIGNED}|${INNER})\\*?)\\}[\\s\\S]{0,20000}?\\\\end\\{\\1\\}`, 'g');
  // The same inside a longer formula: from the start of the line it opens on to the end of the line it closes on.
  const LINES = new RegExp(`^([ \\t]*(?:[-*+] |\\d+[.)] )?)([^\\n]*\\\\begin\\{((?:${INNER})\\*?)\\}[\\s\\S]{0,20000}?\\\\end\\{\\3\\}[^\\n]*)$`, 'gm');
  const COMMAND = /\\[a-zA-Z]+/;
  // Without the texts a formula may hold, its commands and the functions' names, does s still have a word in it?
  const hasWords = s => /[A-Za-zÀ-ž]{3,}/.test(s.replace(/\\(?:text|textbf|textrm|mathrm|operatorname\*?|begin|end|mbox|tag|label|color|textcolor)\s*\{[^{}]*\}/g, ' ')
    .replace(/\\[a-zA-Z]+/g, ' ').replace(/\b(?:sin|cos|tan|cot|log|exp|lim|max|min|det|mod|dim|arg|gcd)\b/g, ' '));
  const known = latex => { try { DS.math.latexToMathml(latex, true); return true; } catch { return false; } };
  // True for a line that is a formula and nothing else, such as \frac{a}{b} or x^2 + y^2 = r^2.
  const isFormula = s => (COMMAND.test(s) || (/[\^_]/.test(s) && /[=<>≤≥≈+]/.test(s))) && !/\*\*|__|^\s*\||\|.*\|.*\|/.test(s) && !hasWords(s) && known(s);
  // The same for what stood between \( \) or \[ \]: there x = 3 is a formula too.
  const wasMarked = s => /[\\^_=+<>≤≥≈]|^[A-Za-z]$/.test(s) && !hasWords(s) && known(s);

  // Indented lines are code in Markdown. Here they are more often an indented e-mail or a LaTeX source, so they are
  // code only when no formula stands in them.
  const [OPEN, CLOSE] = DS.math.protectMath('$x$').text.split('0'); // the engine's marks around the number of a formula it has set aside
  window.marked.use({ tokenizer: { code(src) { return /^(?:(?: {4}|\t).*(?:\n|$))+/.exec(src)?.[0].includes(OPEN) ? undefined : false; } } });
  const SPAN = ['\ue1f4', '\ue1f5'];

  // The engine takes \[ … \], \( … \) and $ … $ for a formula wherever they stand. In Markdown a backslash also escapes a
  // bracket, as in \[draft\] or \[1\], and a dollar may start a variable: $HOME/bin:$PATH. Those signs are hidden, and the
  // text is read again, until every formula left looks like one.
  const HIDDEN = { '\ue1f6': '$', '\ue1f7': '\\[', '\ue1f8': '\\(' };
  const [DOLLAR, SQUARE, ROUND] = Object.keys(HIDDEN);
  const reveal = text => text.replace(/[\ue1f6-\ue1f8]/g, sign => HIDDEN[sign]);
  const MARK = new RegExp(`${OPEN}(\\d+)${CLOSE}`, 'g');
  function isProse({ source, latex }, before, after) {
    if (/`|\]\(|:\/\/|\n[ \t]*(?:[-*+>#|]|\d+[.)])[ \t]/.test(latex) && !COMMAND.test(latex)) return true;
    if (source.startsWith('$$')) return false;
    if (source[0] === '$') return (/^(?:\{|[A-Za-z_]{3})/.test(latex) && /^[A-Za-z_{(]/.test(after)) || (/^\d/.test(latex) && !/[\\^_=]/.test(latex) && hasWords(latex));
    const bare = latex.replace(/\\[^a-zA-Z]/g, ' ');
    if (/\\[a-zA-Z]|[\^_=+<>≤≥≈·×]/.test(bare)) return false;
    if (source[1] === '(') return hasWords(bare.replace(/\b[A-Z]{3,4}\b/g, ' '));
    return hasWords(bare) || /[^\s>]/.test(before) || /^[^\n]*\S/.test(after);
  }
  function setAside(source) {
    let from = source, found = DS.math.protectMath(from);
    for (let round = 0; round < 10; round++) {
      let hidden = 0;
      const { text, math } = found;
      from = text.replace(MARK, (all, n, at) => {
        const formula = math[n].source;
        if (!isProse(math[n], text.slice(text.lastIndexOf('\n', at - 1) + 1, at), text.slice(at + all.length, at + all.length + 200))) return formula;
        hidden++;
        return formula[0] === '$' ? DOLLAR + formula.slice(1) : (formula[1] === '[' ? SQUARE : ROUND) + formula.slice(2);
      });
      if (!hidden) break;
      found = DS.math.protectMath(from);
    }
    return { text: found.text, math: found.math.map(m => ({ ...m, latex: reveal(m.latex), source: reveal(m.source) })) };
  }

  // The text cut at its blocks of code, which stay as they are: [text, code, text, …]. A block has a fence, which may
  // stand in a list or a quote, or, in a text that is Markdown for certain, an indent of four outside a list or footnote.
  function splitCode(text, indents) {
    const parts = [''];
    let fence = null, code = false, list = false, blank = true;
    const next = line => { parts.push(line); };
    for (const line of text.split(/(?<=\n)/)) {
      if (fence && fence.quoted && !/^[ \t]*>/.test(line)) { fence = null; next(''); }
      if (fence) {
        parts[parts.length - 1] += line;
        const end = /^[ \t>]*(`{3,}|~{3,})[ \t]*\n?$/.exec(line);
        if (end && end[1][0] === fence.mark[0] && end[1].length >= fence.mark.length) { fence = null; next(''); }
        continue;
      }
      const empty = !line.trim(), indented = /^(?: {4}| {0,3}\t)/.test(line);
      if (code && !empty && !indented) { code = false; next(''); }
      if (!code && !empty) {
        const start = /^(?:[ \t>]|[-*+][ \t]|\d{1,9}[.)][ \t])*(`{3,}(?=[^`\n]*\n?$)|~{3,})/.exec(line);
        if (start) { fence = { mark: start[1], quoted: start[0].includes('>') }; next(line); blank = false; continue; }
        if (!indented) list = /^ {0,3}(?:[-*+]|\d{1,9}[.)]|\[\^[^\]\n]+\]:)[ \t]/.test(line) || (list && !blank && !/^ {0,3}#/.test(line));
        else if (indents && blank && !list) { code = true; next(line); blank = false; continue; }
      }
      parts[parts.length - 1] += line;
      blank = empty;
    }
    return parts;
  }

  // Markdown joins neighbouring lines to one. In a text somebody pastes they mostly are lines: the answers A to D of a
  // question, the steps of a solution, an address. To be joined again is only a text that was cut to a width, and there no
  // line is much shorter than the longest one, unless the next word had no room in it. Returns what marked calls for
  // every piece of the text. text: with marks where the formulas of math stand.
  const LISTED = /^(?:\*\*|__)?(?:\(?(?:[A-Za-z]|\d{1,2})[).]|[•◦▪‣●○■□►▶➤→⇒✓✔✗✅❌☐☑–—])(?:\*\*|__|\s|$)/u;
  const SENTENCE_END = /[.!?…:;。！？：；](?:["'»”’)\]]|\*\*|__)*$/u;
  function lineKeeper(text, math, indents) {
    const length = line => line.replace(MARK, (all, n) => math[n].source || `$${math[n].latex}$`).length;
    const prose = splitCode(text, indents).filter((part, i) => i % 2 === 0).join('\n').split('\n').map(line => line.trim());
    const width = Math.max(0, ...prose.filter(line => /\s/.test(line) && line[0] !== '|').map(length));
    const wasCut = width >= 45 && width <= 130;
    const areLines = paragraph => {
      const lines = paragraph.trim().split('\n').map(line => line.trim()), before = lines.slice(0, -1);
      return !wasCut || lines.slice(1).some(line => LISTED.test(line)) || before.filter(line => SENTENCE_END.test(line)).length * 2 > before.length
        || before.some((line, i) => length(line) + 1 + length(lines[i + 1].split(/\s/)[0]) < width * 0.72);
    };
    // A display formula has a line of its own as it is.
    const isDisplay = n => n !== undefined && math[n].display;
    const beside = (before, after) => isDisplay(before.split(OPEN).pop().match(/^(\d+)\S\s*$/)?.[1]) || (after.trimStart().startsWith(OPEN) && isDisplay(after.match(/\d+/)[0]));
    const broken = tokens => tokens.flatMap(token => {
      if (token.tokens) return [{ ...token, tokens: broken(token.tokens) }];
      if (token.type !== 'text' || !token.text.includes('\n')) return [token];
      const lines = token.text.split('\n').map((line, i) => (i ? line.replace(/^[ \t]+/, '') : line));
      return lines.flatMap((line, i) => [...(i ? [beside(lines[i - 1], line) ? { ...token, raw: '\n', text: '\n' } : { type: 'br', raw: '\n' }] : []), { ...token, raw: line, text: line }]);
    });
    return token => {
      if (/^(?:paragraph|text)$/.test(token.type) && token.tokens && token.raw.trim().includes('\n') && areLines(token.raw)) token.tokens = broken(token.tokens);
    };
  }

  // Markdown -> { html, formulas: [{ latex, display }], loose: LaTeX left in the text, front: settings above the text were
  // left out }. how: { breaks: every line break is kept, or none is; without it lineKeeper decides, image(img): see
  // parse, inside: see finish in read-markdown.js }. A page that loads read-markdown.js reads the Markdown of notes and
  // READMEs too.
  function read(markdown, picture, how = {}) {
    const latexText = window.ReadLatex.is(markdown), notes = latexText ? null : window.ReadMarkdown;
    const { text: source, front } = notes ? notes.open(clean(markdown), splitCode) : { text: clean(markdown) };
    const { text, math } = setAside(latexText ? window.ReadLatex.open(source) : source);
    const add = (latex, display) => { math.push({ latex: latex.trim(), display }); return OPEN + (math.length - 1) + CLOSE; };
    for (const m of math) if (DISPLAY_ONLY.test(m.latex)) m.display = true;
    // Text that lost the backslashes of \( \) and \[ \] on its way still has the spaces inside the brackets.
    const stripped = /(?:^|\s)\( [^()\n]*\\[a-zA-Z]|^[ \t]*\[(?:[ \t]*$| .*\\[a-zA-Z])/m.test(text);
    const loose = [];
    const parts = splitCode(text, !!notes);
    const inNotes = notes?.collect(parts);
    const out = parts.map((part, i) => {
      if (i % 2) return reveal(part); // a block of code
      const code = [];
      let s = part.replaceAll(DOLLAR, '$').replaceAll(SQUARE, BRACKETS[0]).replaceAll(ROUND, '&#40;').replace(/(?<![\\`])(`{1,3})(?!`)[^`\n]+\1(?!`)/g, span => SPAN[0] + (code.push(span) - 1) + SPAN[1]);
      s = s.replace(LINES, (all, lead, body) => (!body.includes(OPEN) && (body.match(/\\begin\{/g).length === body.match(/\\end\{/g).length) && !hasWords(body) && known(body) ? lead + add(body, true) : all))
        .replace(BLOCK, block => add(block, true));
      if (notes) s = inNotes(s);
      s = latexText ? window.ReadLatex.close(s) : window.ReadLatex.styles(s);
      if (stripped) {
        s = s.replace(/^([ \t]*)\[[ \t]*\n([^\n][\s\S]{0,2000}?)\n[ \t]*\][ \t]*$/gm, (all, indent, body) => (!/\n\s*\n/.test(body) && wasMarked(body) ? indent + add(body, true) : all))
          .replace(/^([ \t]*)\[ (.+) \][ \t]*$/gm, (all, indent, body) => (wasMarked(body) ? indent + add(body, true) : all))
          .replace(/\( ((?:[^()\n]|\([^()\n]*\)){1,300}?) \)/g, (all, body) => (!body.includes(OPEN) && wasMarked(body) ? add(body, false) : all));
      }
      s = s.split('\n').map(line => {
        if (!/[\\^_]/.test(line)) return line;
        const [, lead, body] = /^((?:[ \t>]|[-*+] |\d+[.)] )*)(.*)$/.exec(line);
        if (body.trim() && !body.includes(OPEN) && isFormula(body)) return lead + add(body, true);
        // A formula in brackets inside a sentence, as in f(\theta): the brackets are part of it.
        return line.replace(/\((?:[^()\n]|\([^()\n]*\)){1,300}?\)/g, all => (COMMAND.test(all) && !all.includes(OPEN) && !hasWords(all) && known(all) ? add(all, false) : all));
      }).join('\n');
      for (const line of s.split('\n')) {
        // A path such as C:\Users is no LaTeX: a command has braces after it, or the engine knows it.
        const found = [...line.matchAll(/\\[a-zA-Z]{2,}(?:\{[^{}\n]*\})*/g)].find(([word]) => word.includes('{') || known(word) || /^\\(?:frac|sqrt|begin|end)$/.test(word));
        if (found) loose.push(found[0].replace(new RegExp(`${OPEN}(\\d+)${CLOSE}`, 'g'), (all, n) => math[n].source || math[n].latex));
      }
      return s.replace(new RegExp(`${SPAN[0]}(\\d+)${SPAN[1]}`, 'g'), (all, n) => code[n]);
    }).join('');

    const walkTokens = how.breaks === undefined && !latexText ? lineKeeper(out, math, !!notes) : null;
    const page = parse(DS.math.parseMarkdown(out, { breaks: !!how.breaks, walkTokens }), picture, how.image);
    notes?.finish(page.content, how.inside);
    page.content.querySelectorAll('p').forEach(p => {
      for (const n of p.childNodes) if (n.nodeType === 3) n.data = n.data.replace(n.previousSibling ? /(\n)[ \t]+/g : /(^|\n)[ \t]+/g, '$1');
    });
    const html = DS.normalize.sanitize(DS.math.restoreMath(page.innerHTML, math)).replaceAll(BRACKETS[0], '[');
    // Counted in the finished text, so the number shown is the number Word gets.
    const formulas = [...parse(html, picture).content.querySelectorAll('span[data-latex]')].map(n => ({ latex: n.dataset.latex, display: n.dataset.display === 'block' }));
    return { html, formulas, loose, front };
  }

  // A selection made with the mouse that reached the box as plain text: KaTeX's zero-width spaces and formulas fallen
  // apart into lines of one or two characters.
  const isBroken = text => /(?:^[^\S\n]*[^\s#>*|`-]{1,2}[^\S\n]*\n){4}/m.test(text.replace(/\r/g, '')) && (/[\u200b\u2061]/.test(text) || !formulasIn(text));

  window.ReadAnswer = { fromClipboard, read, isBroken, mathmlToLatex: latex };
})();
