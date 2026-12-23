/*
 * An equation of Word (Office Math Markup, the m: elements of a .docx) as LaTeX for amsmath and amssymb. What was typed
 * in Word's linear format and never built up, x=(-b±√(b^2-4ac))/2a, is first read by read-linear.js; LaTeX typed into
 * an equation passes through. An equation stands in the file as data, so nothing of it is ever put into a page here.
 */
(() => {
  'use strict';

  const S = window.WordSigns;
  // Strict Open XML files have other namespaces, so elements are told apart by the end of the namespace and the name.
  const isMath = n => /\/math$/.test(n.namespaceURI || '');
  const elements = n => [...n.childNodes].filter(c => c.nodeType === 1);
  const child = (n, name) => elements(n).find(c => isMath(c) && c.localName === name) || null;
  const attribute = (n, name) => { for (const a of n?.attributes || []) if (a.localName === name) return a.value; return null; };
  // A property such as chr, pos or show: its value, '' without one, or null when it is not there.
  const property = (n, name) => { const pr = child(n, n.localName + 'Pr'), p = pr && child(pr, name); return p ? attribute(p, 'val') ?? '' : null; };
  const isOn = value => value !== null && !/^(0|off|false)$/.test(value);

  const LATEX_TYPED = /\\(?:[a-zA-Z]{2,}|[,;:!{}|\\])/;
  const LINEAR = /[\^_√∛∜■█▒┬┴├┤〖〗▭⟡¦▁¯⏞⏟│∕⁄]|"[^"]*"|\)[\u0302-\u030c\u20d7]|\s[\u0300-\u036f\u20d0-\u20ef]/;
  const FORBIDDEN = /\\(?:input|include|write|open|read|close|immediate|special|catcode|csname|expandafter|def|edef|gdef|xdef|let|futurelet|global|newcommand|renewcommand|providecommand|require|href|url|html|class|style|document|usepackage|begin\s*\{\s*document|end\s*\{\s*document)|\^\^/;
  const COMMAND_END = /\\[a-zA-Z]+$/;
  // Commands typed as LaTeX that need a package beside amsmath and amssymb.
  const PACKAGES = { mhchem: /\\(?:ce|pu)(?![a-zA-Z])/, mathrsfs: /\\mathscr(?![a-zA-Z])/, bm: /\\bm(?![a-zA-Z])/, braket: /\\(?:[Bb]ra|[Kk]et|[Bb]raket|[Ss]et)(?![a-zA-Z])/, xcolor: /\\(?:color|textcolor|colorbox|fcolorbox)(?![a-zA-Z])/,
    mathtools: /\\(?:coloneqq|Coloneqq|eqqcolon|coloneq|eqcolon|dblcolon|vcentcolon|ordinarycolon|underbracket|overbracket|mathclap|mathllap|mathrlap|prescript|xleftrightarrow|xRightarrow|xLeftarrow|xLeftrightarrow|xmapsto|xhookrightarrow|xhookleftarrow|xrightleftharpoons|adjustlimits)(?![a-zA-Z])|\\begin\{(?:[dr]?cases\*|[dr]cases|[bBpvV]?matrix\*|multlined)\}/,
    physics: /\\(?:dv|pdv|dd|grad|curl|laplacian|abs|norm|eval|order|comm|acomm|expval|mel|vb|va|vu|qty)(?![a-zA-Z])/, siunitx: /\\(?:SI|si|num|unit|ang)(?![a-zA-Z])/, bbm: /\\mathbbm(?![a-zA-Z])/, dsfont: /\\mathds(?![a-zA-Z])/, esint: /\\(?:oiint|oiiint|varointclockwise|ointctrclockwise)(?![a-zA-Z])/, cancel: /\\(?:[bx]?cancel|cancelto)(?![a-zA-Z])/ };
  // Environments that are a whole display of their own, and what they become inside a sentence.
  const OWN = /^\\begin\{(align|gather|equation|multline|alignat|flalign|eqnarray)(\*?)\}[\s\S]*\\end\{\1\2\}$/;
  const beside = tag => ` \\quad ${tag[0] === '$' ? `(${tag.slice(1, -1)})` : `\\text{(${tag})}`}`; // the number of an equation in a sentence
  const inText = latex => latex.replace(/ ?\\tag\*?\{([^{}]*)\}/g, (all, tag) => beside(tag)).replace(/\\(?:label|nonumber|notag)(?:\{[^{}]*\})?(?![a-zA-Z])/g, '').replace(/\\(?:begin|end)\{equation\*?\}/g, '').replace(/\\(begin|end)\{(?:align|flalign)\*?\}/g, '\\$1{aligned}').replace(/\\(begin|end)\{alignat\*?\}/g, '\\$1{alignedat}')
    .replace(/\\(begin|end)\{(?:gather|multline)\*?\}/g, '\\$1{gathered}').replace(/\\begin\{eqnarray\*?\}/g, '\\begin{array}{rcl}').replace(/\\end\{eqnarray\*?\}/g, '\\end{array}').trim();
  const TALL = /\\(?:[dt]?frac|binom|genfrac|begin|left|sum|prod|coprod|i{0,4}int|oi?i?nt|big[a-z]+|sqrt|under(?:set|brace)|over(?:set|brace)|substack|limits)(?![a-zA-Z])/;

  // Two pieces of LaTeX side by side: the space that ends a command is written where a letter follows.
  const glue = (a, b) => a + (COMMAND_END.test(a) && /^[a-zA-Z]/.test(b) ? ' ' : '') + b;

  // ---- text ------------------------------------------------------------------------------------------------------------
  const SPECIAL = { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', $: '\\$', '&': '\\&', '#': '\\#', '%': '\\%', _: '\\_', '^': '\\textasciicircum{}', '~': '\\textasciitilde{}',
    '\u00a0': '~', '\u202f': '\\,', '\u2009': '\\,', '\u2002': '\\enspace{}', '\u2003': '\\quad{}', '\u200b': '', '\u200c': '', '\u200d': '', '\u2060': '', '\ufeff': '', '\u00ad': '\\-',
    '\u2011': '-', '\u2010': '-', '–': '--', '—': '---', '‘': '`', '’': '\'', '“': '``', '”': '\'\'', '…': '\\ldots{}' };
  // Signs LaTeX sets in a text only as a formula. A single Greek letter counts as one; a word in Greek stays a word.
  const sign = c => S.RELATIONS.get(c) || S.BINARY.get(c) || S.SIGNS.get(c) || S.OPERATORS.get(c) || S.LETTERS.get(c);
  // The run of raised or lowered characters that begins at i, as plain ones: ⁻³ as -3.
  const shifted = (letters, i, table) => { let s = ''; while (letters[i] in table) s += table[letters[i++]]; return s; };
  function escapeText(text) {
    let out = '', formula = false; // whether out ends in a formula, which the next sign continues
    const letters = [...text.normalize('NFC')], words = /\p{Script=Greek}{3}/u.test(text);
    const math = tex => { const before = out.slice(0, -1); out = formula ? `${before}${COMMAND_END.test(before) && /^[a-zA-Z]/.test(tex) ? ' ' : ''}${tex}$` : `${out}$${tex}$`; formula = true; };
    for (let i = 0; i < letters.length; i++) {
      const c = letters[i], code = c.codePointAt(0);
      const greek = words && /\p{Script=Greek}/u.test(c) && [letters[i - 1], letters[i + 1]].some(d => d && /\p{Script=Greek}/u.test(d));
      if (c === '°') { math('^\\circ'); continue; }
      const table = c in S.RAISED ? S.RAISED : c in S.LOWERED ? S.LOWERED : null;
      if (table) { const s = shifted(letters, i, table); math(`${table === S.RAISED ? '^' : '_'}${s.length > 1 ? `{${s}}` : s}`); i += s.length - 1; continue; }
      const alone = !/\p{L}/u.test((letters[i - 1] || '') + (letters[i + 1] || ''));
      if (!(c in SPECIAL) && !greek && code > 126 && (!/[\u00a1-\u024f]/.test(c) || /[¬±·×÷µ½¼¾]/.test(c) || (c === 'ħ' && alone)) && sign(c)) { math(sign(c)); continue; }
      formula = false;
      if (c in SPECIAL) out += SPECIAL[c];
      else if (code < 32) out += c === '\n' || c === '\t' ? ' ' : '';
      else out += c === '-' && letters[i + 1] === '-' ? '-{}' : c; // two hyphens would become a dash
    }
    return out;
  }

  // Commands that are one sign, so that x_\alpha needs no braces; x_\max and x_\neq do.
  const ONE_SIGN = new Set([...S.LETTERS.values(), '\\infty', '\\prime', '\\circ', '\\ast', '\\dagger', '\\star', '\\bullet', '\\perp', '\\ell', '\\pm', '\\mp', '\\times', '\\emptyset'].filter(tex => /^\\[a-zA-Z]+$/.test(tex)));

  // ---- pieces of a formula --------------------------------------------------------------------------------------------------
  // A piece is { s, k }: its LaTeX and its kind, on which the spaces around it depend: ord (a letter, a number, a closed
  // structure), op (\sum, \sin), rel, bin, open, close, punct, space. sup and sub say that it already carries one.
  const piece = (s, k = 'ord', more) => ({ s, k, ...more });

  const WIDEST = 10; // the columns a matrix of amsmath may have

  class Equation {
    constructor() { this.packages = new Set(); this.notes = new Set(); this.unknown = new Set(); this.form = 'built'; this.tags = []; this.close = 0; this.typedOpen = 0; }

    // Pieces as one string. In an index the text stands close together.
    write(pieces, close) {
      let out = '', last = null;
      const list = pieces.filter((p, i) => p.s && !(p.k === 'space' && (p.weak ? this.needless(pieces, i) : p.s === '\\,' && (pieces[i - 1]?.fn || pieces[i + 1]?.fn)))); // \sin has its own thin space
      list.forEach((p, i) => {
        const before = last?.k, sign = p.k === 'bin' && (!last || /^(bin|rel|open|punct|op)$/.test(before) || (before === 'space' && !list[i - 2]));
        let gap = '';
        if (last && !p.weak && !last.weak) {
          if (p.k === 'rel' || before === 'rel' || (p.k === 'bin' && !sign) || (before === 'bin' && !last.sign)) gap = close && !/\\[a-zA-Z]/.test(p.s.slice(0, 2)) && !/^\\[a-zA-Z]/.test(last.s) ? '' : ' ';
          else if (before === 'punct') gap = close ? '' : ' ';
          else if (before === 'op' && !(last.fn && (p.k === 'open' || p.fence) && !/^\\left/.test(p.s)) || p.k === 'op' && before !== 'open') gap = ' ';
          else if (/[_^][A-Za-z0-9]$|[_^]\{[^{}]*\}$/.test(last.s) && /^[A-Za-z\\]/.test(p.s)) gap = ' ';
          else if (before === 'space' || p.k === 'space') gap = ' ';
        }
        out = gap ? out + gap + p.s : glue(out, p.s);
        last = { ...p, sign };
      });
      return out.trim();
    }
    // An ordinary space shows only between two letters or numbers: LaTeX spaces signs by itself.
    needless(pieces, i) {
      const beside = step => { let j = i + step; while (pieces[j] && !pieces[j].s) j += step; return pieces[j]; };
      const [a, b] = [beside(-1), beside(1)];
      return !a || !b || a.k !== 'ord' || b.k !== 'ord' || a.text || b.text || /^\\text\{/.test(a.s) || /^\\text\{/.test(b.s);
    }

    // The content of an element as LaTeX.
    inner(n, close) {
      if (!n) return '';
      this.close += close ? 1 : 0;
      const pieces = this.row(elements(n));
      this.close -= close ? 1 : 0;
      return this.write(pieces, close);
    }
    // What follows ^ or _: braces unless it is one sign.
    script(tex) { return /^[a-zA-Z0-9*+\-/]$/.test(tex) || ONE_SIGN.has(tex) ? tex : `{${tex}}`; }

    // ---- a row of elements ------------------------------------------------------------------------------------------------------
    row(nodes, top) {
      const parts = this.parts(nodes);
      const typed = parts.filter(p => p.text !== undefined && !p.nor && !p.lit).map(p => p.text).join('');
      if (LATEX_TYPED.test(typed)) return this.typedLatex(parts);
      if (LINEAR.test(typed) && window.ReadLinear) {
        // Lines divided with Shift+Enter are read one by one.
        const lines = [[]];
        for (const p of parts) if (p.line !== undefined || p.align) lines.push([p], []); else lines[lines.length - 1].push(p);
        const built = lines.map(l => (l.length === 1 && (l[0].line !== undefined || l[0].align) ? { parts: l } : window.ReadLinear(l)));
        if (built.every(Boolean)) {
          this.form = 'linear';
          this.alone ||= !!top && this.display && built.length === 1 && built[0].length === 1 && built[0][0].localName === 'eqArr';
          return built.flatMap(b => this.join(b.parts || this.parts(b)));
        }
      }
      return this.join(parts);
    }

    // The elements of a row, neighbouring runs of the same style as one: { text, scr, sty, nor } or { node }.
    parts(nodes) {
      const out = [];
      const take = list => {
        for (const n of list) {
          const name = n.localName;
          if (/^(ins|del|moveFrom|moveTo)$/.test(name) && !isMath(n)) this.notes.add('changes');
          if (isMath(n) ? /Pr$/.test(name) : /^(del|moveFrom|rPr|bookmarkStart|bookmarkEnd|proofErr|commentRangeStart|commentRangeEnd|commentReference|permStart|permEnd)$/.test(name)) continue;
          if (name === 'r') this.run(n, out);
          else if (isMath(n) && name !== 'oMath') { if (this.removed(n)) for (const c of elements(n)) take(elements(c)); else out.push({ node: n }); }
          else take(elements(n)); // w:ins, w:hyperlink, w:sdtContent and an equation inside an equation
        }
      };
      take(nodes);
      return out;
    }

    // A structure whose removal is tracked: Word marks its own sign, the bar of a fraction, and the content for itself.
    removed(n) {
      const ctrl = child(n, n.localName + 'Pr') && child(child(n, n.localName + 'Pr'), 'ctrlPr');
      const gone = !!ctrl && [...ctrl.getElementsByTagName('*')].some(e => e.localName === 'del' && !isMath(e));
      if (gone) this.notes.add('changes');
      return gone;
    }

    run(n, out) {
      const pr = isMath(n) ? child(n, 'rPr') : null, get = name => { const p = pr && child(pr, name); return p ? attribute(p, 'val') ?? '' : null; };
      const nor = !isMath(n) || isOn(get('nor'));
      const how = { scr: (get('scr') || '').replace('roman', ''), sty: nor ? '' : get('sty') || '', nor, lit: isOn(get('lit')) };
      if (pr && child(pr, 'brk')) out.push({ line: Number(attribute(child(pr, 'brk'), 'alnAt')) || 0 });
      if (pr && child(pr, 'aln') && isOn(get('aln'))) out.push({ align: true });
      const add = text => {
        const last = out[out.length - 1];
        if (last?.text !== undefined && ['scr', 'sty', 'nor', 'lit'].every(k => last[k] === how[k])) last.text += text;
        else out.push({ text, ...how });
      };
      for (const c of n.childNodes) {
        if (c.nodeType === 3) { if (n.localName === 'r' && !elements(n).some(e => e.localName === 't') && (c.nodeValue.trim() || !n.textContent.trim())) add(c.nodeValue.replace(/\s+/g, ' ')); continue; } // Word's HTML
        if (c.nodeType !== 1) continue;
        if (c.localName === 't') add(c.textContent);
        else if (c.localName === 'br' || c.localName === 'cr') out.push({ line: 0 });
        else if (c.localName === 'tab') add('\u2003');
        else if (c.localName === 'noBreakHyphen') add('-');
        else if (c.localName === 'sym') add(window.WordSymbolFont?.(attribute(c, 'font'), attribute(c, 'char')) || '');
      }
    }

    join(parts) {
      const out = [], open = this.typedOpen;
      this.typedOpen = 0;
      for (const p of parts) {
        if (p.line !== undefined) out.push(piece('', 'line', { at: p.line }));
        else if (p.align) out.push(piece('', 'align'));
        else if (p.node) this.add(out, this.element(p.node));
        else this.text(p, out);
      }
      this.typedOpen = open;
      return out;
    }
    // Adds pieces, keeping apart a power and a prime that would be two powers of one letter.
    add(out, pieces) { out.push(...pieces); }

    // A power (or an index) written after a piece: x²  90°  f′.
    raise(out, tex, how = 'sup') {
      const last = out[out.length - 1], mark = tex === '\'' ? '\'' : (how === 'sup' ? '^' : '_') + this.script(tex);
      if (!last || !/^(ord|close|op)$/.test(last.k) || !last.s) { out.push(piece(`{}${mark}`, 'ord', { [how]: true, primed: tex === '\'' })); return; }
      const twice = last[how] && !(tex === '\'' && last.primed);
      out[out.length - 1] = { ...last, k: last.k === 'close' ? 'ord' : last.k, s: (twice ? `{${last.s}}` : last.s) + mark, [how]: true, primed: tex === '\'' };
    }

    // A run of text: letters, numbers and signs in one style.
    text(p, out) {
      if (p.nor) { if (p.text) out.push(piece(this.textPiece(p.text), 'ord', { text: true })); return; }
      // Upright words with spaces between them are a text.
      if (p.sty === 'p' && !p.scr && /^\s*[A-Za-z]{2,}(?: [A-Za-z]+)+\s*$/.test(p.text)) { out.push(piece(this.textPiece(p.text), 'ord', { text: true })); return; }
      const letters = [...p.text.normalize('NFC').replace(/[\uff01-\uff5e]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[\u2061-\u2064\u200b\ufe0e\ufe0f\u2060]/g, c => (c === '\u2061' ? c : ''))];
      for (let i = 0; i < letters.length; i++) {
        let c = letters[i];
        // Letters with accents of their own: x̂ and é.
        if (/[\u00c0-\u024f\u1e00-\u1eff]/.test(c)) {
          const [base, ...marks] = c.normalize('NFD');
          if (marks.length === 1 && S.ACCENTS.has(marks[0])) { letters.splice(i, 1, base, ...marks); c = base; }
        }
        const marks = [];
        while (S.ACCENTS.has(letters[i + 1]) || letters[i + 1] === '\u0338') marks.push(letters[++i]);
        if (marks.length) {
          let s = (/[A-Za-z0-9]/.test(c) || S.alphabet(c) ? this.letters(c, p)?.s : sign(c)) ?? c;
          for (const m of marks) s = m === '\u0338' ? `\\not${s}` : `${S.ACCENTS.get(m)[0]}{${s}}`;
          out.push(piece(s, S.RELATIONS.has(c) ? 'rel' : 'ord'));
          continue;
        }
        if (/[A-Za-z0-9]/.test(c) || S.alphabet(c)) {
          // A word or a number; a number keeps its point: 3.14.
          let j = i + 1;
          // 1,234.56 and, outside brackets and indices, 3,14: a comma of a number, not of a list such as 1,2,…,n. Braces keep it close.
          const number = /[0-9]/.test(c) && !/[0-9][.,]?$/.test(letters.slice(Math.max(0, i - 2), i).join('')) && (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\d,])/.exec(letters.slice(i, i + 40).join('')) || (!this.close && !this.typedOpen && !/,\s*$/.test(letters.slice(0, i).join('')) && /^\d+,\d+(?!\d|\s*,)/.exec(letters.slice(i, i + 40).join(''))));
          if (number && !p.scr && !/^b/.test(p.sty)) { i += number[0].length - 1; out.push(piece(number[0].replace(/,/g, '{,}'))); continue; }
          const same = /[0-9]/.test(c) ? /[0-9]/ : /[A-Za-z]/;
          if (/[A-Za-z0-9]/.test(c)) while (same.test(letters[j] || '') || (same.source === '[0-9]' && /[.,]/.test(letters[j] || '') && /[0-9]/.test(letters[j + 1] || '') && letters[j] === '.')) j++;
          const word = letters.slice(i, j).join('');
          i = j - 1;
          if (S.FUNCTIONS.has(word) && !p.scr && p.sty !== 'b' && p.sty !== 'bi') out.push(piece('\\' + word, 'op', { fn: word }));
          else out.push(this.letters(word, p));
          continue;
        }
        const table = c in S.RAISED ? S.RAISED : c in S.LOWERED ? S.LOWERED : null;
        if (table) { const s = shifted(letters, i, table); this.raise(out, s, table === S.RAISED ? 'sup' : 'sub'); i += s.length - 1; continue; }
        this.one(c, p, out);
      }
    }

    one(c, p, out) {
      if (/[([{]/.test(c)) this.typedOpen++; else if (/[)\]}]/.test(c)) this.typedOpen = Math.max(0, this.typedOpen - 1);
      const bold = /^b/.test(p.sty), dress = s => (bold ? `\\boldsymbol{${s}}` : s);
      if (c === '\u2061') { const last = out[out.length - 1]; if (last && /^\\(?:mathrm|text)\{([A-Za-z ]+)\}$/.test(last.s)) out[out.length - 1] = this.named(RegExp.$1); return; }
      if (/\s/.test(c)) { const s = { '\u2009': '\\,', '\u200a': '', '\u202f': '\\,', '\u2006': '\\,', '\u205f': '\\:', '\u2005': '\\:', '\u2004': '\\;', '\u2002': '\\enspace', '\u2003': '\\quad', '\u00a0': '~' }[c]; out.push(s === undefined ? piece('\\ ', 'space', { weak: true }) : piece(s, 'space')); return; }
      if (/['′’]/.test(c)) return void this.raise(out, '\'');
      if (/["″”]/.test(c)) { this.raise(out, '\''); return void this.raise(out, '\''); }
      if (c === '‴') { for (let k = 0; k < 3; k++) this.raise(out, '\''); return; }
      if (c === '°') return void this.raise(out, '\\circ');
      if (c === '℃' || c === '℉') { this.raise(out, '\\circ'); out.push(piece(`\\mathrm{${c === '℃' ? 'C' : 'F'}}`)); return; }
      if (S.LETTERS.has(c)) { out.push(piece(dress(S.LETTERS.get(c)))); return; }
      if (S.RELATIONS.has(c)) { out.push(piece(S.RELATIONS.get(c), 'rel')); return; }
      if (S.BINARY.has(c)) { out.push(piece(S.BINARY.get(c), 'bin')); return; }
      if (S.OPERATORS.has(c)) { out.push(piece(this.operator(c), 'op')); return; }
      if (S.OPENING.has(c)) { out.push(piece(S.OPENING.get(c), 'open')); return; }
      if (S.CLOSING.has(c)) { out.push(piece(S.CLOSING.get(c), 'close')); return; }
      if (/[,;]/.test(c)) { out.push(piece(c, 'punct')); return; }
      if (/[|│ǀ]/.test(c)) { out.push(piece('|')); return; }
      if (c === '‖') { out.push(piece('\\|')); return; }
      if (S.SIGNS.has(c)) { out.push(piece(dress(S.SIGNS.get(c)))); return; }
      if (c === '^') { out.push(piece('\\text{\\textasciicircum}')); return; }
      if (c === '`') { out.push(piece('\\text{\\textasciigrave}')); return; }
      // A sign of another alphabet, or one LaTeX has no name for, stays as it is.
      if (/[\ue000-\uf8ff\ufffd]/.test(c) || !/[\p{L}\p{M}€©§¶‰]/u.test(c)) this.unknown.add(c);
      const last = out[out.length - 1];
      if (last?.kept) out[out.length - 1] = { ...last, s: last.s.slice(0, -1) + c + '}' }; else out.push(piece(`\\text{${c}}`, 'ord', { kept: true }));
    }

    // Letters or digits in the style of their run.
    letters(word, { scr, sty }) {
      const own = S.alphabet(word);
      if (own) { word = own.letter; scr = own.scr || scr; sty = own.sty || sty; }
      if (S.LETTERS.has(word)) return piece(/^b/.test(sty) ? `\\boldsymbol{${S.LETTERS.get(word)}}` : S.LETTERS.get(word));
      if (word === '∂' || word === '∇') return piece(/^b/.test(sty) ? `\\boldsymbol{${S.SIGNS.get(word)}}` : S.SIGNS.get(word));
      const wrap = (command, inner = word) => piece(/^b/.test(sty) && scr && scr !== 'roman' ? `\\boldsymbol{\\${command}{${inner}}}` : `\\${command}{${inner}}`);
      if (scr === 'double-struck') { if (/^[A-Z]+$/.test(word)) return wrap('mathbb'); if (word === 'k') return piece('\\Bbbk'); this.notes.add('style'); return piece(`\\mathbf{${word}}`); }
      if (scr === 'script') { if (/^[A-Z]+$/.test(word)) return wrap('mathcal'); if (word === 'l') return piece('\\ell'); this.notes.add('style'); return piece(`\\mathit{${word}}`); }
      if (scr === 'fraktur') return wrap('mathfrak');
      if (scr === 'sans-serif') return wrap('mathsf');
      if (scr === 'monospace') return wrap('mathtt');
      if (sty === 'b') return piece(`\\mathbf{${word}}`);
      if (sty === 'bi') return piece(`\\boldsymbol{${word}}`);
      if (sty === 'p' && /[A-Za-z]/.test(word)) return piece(`\\mathrm{${word}}`);
      return piece(word);
    }

    // Signs in a text stand beside \\text, as a $ within a formula between $ signs would end it.
    textPiece(text) { return (escapeText(text).match(/\$[^$]*\$|(?:\\[\s\S]|[^\\$])+/g) || []).map(s => (s[0] === '$' ? s.slice(1, -1) : `\\text{${s}}`)).reduce(glue, ''); }
    operator(c) { const tex = S.OPERATORS.get(c); if (S.ESINT.test(tex)) this.packages.add('esint'); return tex; }

    // A function by its name: \sin, \lim, or \operatorname for one LaTeX does not have. With a limit below, \operatorname*.
    named(name, below) {
      const plain = name.replace(/[\s\u2009\u00a0]+/g, ' ').trim(), short = plain.replace(/ /g, '');
      if (S.FUNCTIONS.has(short) && (short === plain || /^lim (?:inf|sup)$/.test(plain))) return piece('\\' + short, 'op', { fn: short });
      return piece(`\\operatorname${below ? '*' : ''}{${plain.replace(/ /g, '\\,')}}`, 'op', { fn: plain, starred: below });
    }
    // The name in an element that holds nothing else, or ''.
    nameIn(n) {
      const parts = this.parts(elements(n));
      return parts.length === 1 && /^[A-Za-z]{2,}(?:[ \u2009\u00a0][A-Za-z]+)*[\u2061\u2009 ]*$/.test(parts[0].text || '') && !parts[0].scr ? parts[0].text.replace(/[\u2061\u2009 ]+$/, '') : '';
    }

    // ---- LaTeX typed as text ---------------------------------------------------------------------------------------------------------
    typedLatex(parts) {
      let s = '', ours = false; // the last thing written is a command of ours, which ends where a letter follows
      const add = (tex, made) => { s = ours || made ? glue(s, tex) : s + tex; ours = made; };
      for (const p of parts) {
        if (p.node) add(this.write(this.element(p.node)), true);
        else if (p.line !== undefined) add(' ', false);
        else if (p.text !== undefined) for (const c of p.text) if (/[\x20-\x7e]/.test(c)) add(c, false); else add(sign(c) || (S.OPENING.get(c) ?? S.CLOSING.get(c) ?? (/\s/.test(c) ? ' ' : c)), true);
      }
      s = s.trim().replace(/\\[\s\S]|%/g, m => (m === '%' ? '\\%' : m)).replace(/^(\${1,2})([^$]*)\1$/, '$2').trim();
      // Only what the page can draw as a formula goes through: a file may hold commands that do more than that.
      if (FORBIDDEN.test(s) || !window.ReadEquation.draws(s)) { this.notes.add('typed'); return parts.flatMap(p => (p.node ? this.element(p.node) : p.text === undefined ? [] : [piece(this.textPiece(p.text), 'ord', { text: true })])); }
      this.form = 'latex';
      for (const [name, commands] of Object.entries(PACKAGES)) if (commands.test(s)) this.packages.add(name);
      return [piece(s, 'ord', { raw: true })];
    }

    // ---- structures ---------------------------------------------------------------------------------------------------------------------
    // The base of a power or an index: in braces when it is more than one sign.
    base(n, how) {
      const pieces = n ? this.row(elements(n)).filter(p => p.s) : [];
      const only = pieces.length === 1 ? pieces[0] : null;
      if (only && (only.k === 'op' || (!only[how] && (/^(?:[A-Za-z]|[0-9.]+|\\[a-zA-Z]+|\\[a-zA-Z]+\{[^{}]*\}|\\[{}|]|\|)$/.test(only.s) || only.whole)))) return only;
      const s = this.write(pieces);
      return piece(s ? `{${s}}` : '{}');
    }

    scripts(n, base, sub, sup) {
      let s = base.s, primes = '';
      const above = sup && this.row(elements(sup)).filter(p => p.s);
      // f′: primes are written after the letter, not as a power.
      if (above?.length === 1 && /^\{\}'+$/.test(above[0].s)) { primes = above[0].s.slice(2); }
      const trim = tex => tex.replace(/^(?:\\[,:;] )+|(?: \\[,:;])+$/g, '');
      const low = sub ? trim(this.inner(sub, true)) : '', high = above && !primes ? trim(this.write(above, true)).replace(/^\{\}('+)/, (all, marks) => '\\prime'.repeat(marks.length) + ' ').trim() : '';
      s += primes + (low ? `_${this.script(low)}` : '') + (high ? `^${this.script(high)}` : '');
      return piece(s, base.k === 'op' ? 'op' : 'ord', { sup: !!(high || primes) || base.sup, sub: !!low || base.sub, primed: !!primes && !low, fn: base.fn });
    }

    // A fraction written in one line needs the brackets the eye would not see.
    flat(n) {
      const pieces = this.row(elements(n)).filter(p => p.s && p.k !== 'space'), s = this.write(pieces);
      return pieces.some(p => /^(bin|rel)$/.test(p.k)) ? `(${s})` : s;
    }

    element(n) {
      const at = name => child(n, name), get = name => property(n, name);
      switch (n.localName) {
        case 'f': {
          const type = get('type'), [num, den] = [at('num'), at('den')];
          if (type === 'lin' || type === 'skw') return [piece(`${this.flat(num)}/${this.flat(den)}`, 'ord')];
          if (type === 'noBar') return [piece(`\\genfrac{}{}{0pt}{}{${this.inner(num)}}{${this.inner(den)}}`, 'ord', { whole: true })];
          return [piece(`\\frac{${this.inner(num)}}{${this.inner(den)}}`)];
        }
        case 'rad': {
          const degree = isOn(get('degHide')) ? '' : this.inner(at('deg'), true), body = this.inner(at('e'));
          return [piece(`\\sqrt${degree ? `[${/[[\]]/.test(degree) ? `{${degree}}` : degree}]` : ''}{${body}}`)];
        }
        case 'sSup': return [this.scripts(n, this.base(at('e'), 'sup'), null, at('sup'))];
        case 'sSub': return [this.scripts(n, this.base(at('e'), 'sub'), at('sub'), null)];
        case 'sSubSup': { const e = this.base(at('e'), 'sup'); return [this.scripts(n, e.sub ? piece(`{${e.s}}`) : e, at('sub'), at('sup'))]; }
        case 'sPre': {
          const low = this.inner(at('sub'), true), high = this.inner(at('sup'), true);
          return [piece('{}' + (low ? `_${this.script(low)}` : '') + (high ? `^${this.script(high)}` : '')), ...this.row(at('e') ? elements(at('e')) : [])];
        }
        case 'nary': return this.nary(n);
        case 'd': return [this.brackets(n)];
        case 'm': return [piece(this.matrix(n), 'ord', { whole: true })];
        case 'eqArr': return this.lines(n);
        case 'func': return this.func(n);
        case 'limLow': case 'limUpp': return [this.limit(n)];
        case 'acc': return [this.accent(n)];
        case 'bar': return [piece(`\\${get('pos') === 'top' ? 'over' : 'under'}line{${this.inner(at('e'))}}`, 'ord', { whole: true })];
        case 'groupChr': return [this.grouped(n)];
        case 'borderBox': return [this.frame(n)];
        case 'box': return this.row(at('e') ? elements(at('e')) : []);
        case 'phant': return this.phantom(n);
        case 'oMathPara': return elements(n).filter(c => c.localName === 'oMath').flatMap(c => this.row(elements(c)));
        default: return this.row(elements(n));
      }
    }

    nary(n) {
      const chr = property(n, 'chr') ?? '∫', loc = property(n, 'limLoc');
      const hidden = name => isOn(property(n, name + 'Hide'));
      let s = S.OPERATORS.has(chr) ? this.operator(chr) : chr ? `\\mathop{${this.write(this.join([{ text: chr, scr: '', sty: '' }]))}}` : '\\int';
      if (chr === '∰') { s = '\\iiint'; this.notes.add('integral'); }
      const low = hidden('sub') ? '' : this.inner(child(n, 'sub'), true), high = hidden('sup') ? '' : this.inner(child(n, 'sup'), true);
      const integral = /int(?![a-z]*\{)/.test(s);
      if ((low || high) && this.display) { if (loc === 'undOvr' && integral) s += '\\limits'; else if (loc === 'subSup' && !integral) s += '\\nolimits'; }
      s += (low ? `_${this.script(low)}` : '') + (high ? `^${this.script(high)}` : '');
      return [piece(s, 'op'), ...this.row(child(n, 'e') ? elements(child(n, 'e')) : [])];
    }

    func(n) {
      const name = child(n, 'fName'), arg = child(n, 'e') ? this.row(elements(child(n, 'e'))) : [];
      const word = name && this.nameIn(name);
      if (word) return [this.named(word), ...arg];
      const pieces = name ? this.row(elements(name)).filter(p => p.s) : [];
      if (pieces.length === 1) pieces[0] = { ...pieces[0], k: 'op' };
      return [...pieces, ...arg];
    }

    // Something under or over: the limit of an operator, the label of a brace or an arrow, or \underset.
    limit(n) {
      const low = n.localName === 'limLow', e = child(n, 'e'), tex = this.inner(child(n, 'lim'), true), mark = low ? '_' : '^';
      if (!e) return piece(tex);
      const word = this.nameIn(e);
      if (word) { const f = this.named(word, true); return { ...f, s: `${f.s}${S.WITH_LIMITS.has(f.fn) || f.starred ? '' : '\\limits'}${mark}${this.script(tex)}`, whole: true }; }
      const inside = this.parts(elements(e)), only = inside.length === 1 ? inside[0] : null;
      if (only?.text && S.OPERATORS.has(only.text.trim())) return piece(`${this.operator(only.text.trim())}\\limits${mark}${this.script(tex)}`, 'op', { limits: true });
      const base = this.row(elements(e)).filter(p => p.s);
      if (base.length === 1 && base[0].limits) return { ...base[0], s: base[0].s + mark + this.script(tex) };
      if (base.length === 1 && base[0].brace === (low ? 'under' : 'over')) return piece(`${base[0].s}${mark}${this.script(tex)}`, 'ord', { whole: true });
      if (base.length === 1 && base[0].arrow && low && !base[0].arrow.below) return this.arrow({ ...base[0].arrow, below: tex });
      if (base.length === 1 && base[0].arrow && !low && !base[0].arrow.above) return this.arrow({ ...base[0].arrow, above: tex });
      if (base.length === 1 && base[0].k === 'op' && base[0].starred) return { ...base[0], s: `${base[0].s}${mark}${this.script(tex)}` };
      return piece(`\\${low ? 'under' : 'over'}set{${tex}}{${this.write(base)}}`, base.length === 1 ? base[0].k : 'ord', { whole: true });
    }

    accent(n) {
      let chr = property(n, 'chr') ?? '\u0302';
      chr = S.LOOSE_ACCENTS[chr] || chr;
      const body = this.inner(child(n, 'e')), wide = !/^(?:[A-Za-z]|\\[a-zA-Z]+|\\math[a-z]+\{[A-Za-z]\}|\\boldsymbol\{(?:[A-Za-z]|\\[a-zA-Z]+)\})$/.test(body);
      const names = S.ACCENTS.get(chr);
      if (names) return piece(`${wide && names[1] ? names[1] : names[0]}{${body}}`, 'ord', { whole: true });
      if (chr === '\u033f') return piece(`\\overline{\\overline{${body}}}`, 'ord', { whole: true });
      if (chr === '\u20d1' || chr === '\u20d0') return piece(`\\overset{\\${chr === '\u20d1' ? 'right' : 'left'}harpoonup}{${body}}`, 'ord', { whole: true });
      if (chr) this.notes.add('accent');
      return piece(body ? `{${body}}` : '');
    }

    // A sign that grows over or under a formula: a brace, a bar, an arrow. On the arrow's own line, the formula is its label.
    grouped(n) {
      const chr = property(n, 'chr') ?? '⏟', top = property(n, 'pos') === 'top', up = property(n, 'vertJc');
      const body = this.inner(child(n, 'e'));
      if (chr === '⏟' || chr === '⏞' || chr === '︸' || chr === '︷') return piece(`\\${top ? 'over' : 'under'}brace{${body}}`, 'ord', { brace: top ? 'over' : 'under' });
      if (/[←→↔⇐⇒⇔⇌⇋⇄⇆↦↪↩⇀⇁↼↽↠↞⟶⟵⟷⟹⟸⟺=]/.test(chr) && !(top && up === 'bot') && !(!top && up === 'top')) {
        const label = body.replace(/^(?:\\(?:quad|:|,|;) ?)+|(?: ?\\(?:quad|:|,|;))+$/g, '');
        return this.arrow({ chr, above: top ? '' : label, below: top ? label : '' });
      }
      const over = { '→': 'overrightarrow', '←': 'overleftarrow', '↔': 'overleftrightarrow', '¯': 'overline', '‾': 'overline', '̅': 'overline' }, under = { '→': 'underrightarrow', '←': 'underleftarrow', '↔': 'underleftrightarrow', _: 'underline', '̲': 'underline', '¯': 'underline', '‾': 'underline' };
      const name = (top ? over : under)[chr];
      if (name) return piece(`\\${name}{${body}}`, 'ord', { whole: true });
      const plain = { '⏜': '\\frown', '⌢': '\\frown', '⏝': '\\smile', '⌣': '\\smile' }[chr] || sign(chr);
      if (!plain) { this.notes.add('accent'); return piece(`{${body}}`); }
      return piece(`\\${top ? 'over' : 'under'}set{${plain}}{${body}}`, 'ord', { whole: true });
    }
    arrow({ chr, above, below }) {
      const known = { '→': 'xrightarrow', '⟶': 'xrightarrow', '←': 'xleftarrow', '⟵': 'xleftarrow' }[chr];
      let s = known ? `\\${known}${below ? `[${/[[\]]/.test(below) ? `{${below}}` : below}]` : ''}{${above}}` : sign(chr);
      if (!known) { if (below) s = `\\underset{${below}}{${s}}`; if (above) s = `\\overset{${above}}{${s}}`; }
      return piece(s, 'rel', { arrow: { chr, above, below } });
    }

    frame(n) {
      const body = this.inner(child(n, 'e')), on = name => isOn(property(n, name));
      const strokes = ['strikeBLTR', 'strikeTLBR', 'strikeH', 'strikeV'].filter(on);
      let s = body;
      if (strokes.length) {
        this.packages.add('cancel');
        if (strokes.includes('strikeH') || strokes.includes('strikeV')) this.notes.add('strike');
        s = `\\${strokes.includes('strikeBLTR') && strokes.includes('strikeTLBR') ? 'x' : strokes.includes('strikeTLBR') ? 'b' : ''}cancel{${s}}`;
      }
      const [top, bottom, left, right] = ['hideTop', 'hideBot', 'hideLeft', 'hideRight'].map(side => !on(side));
      if (top && bottom && left && right) return piece(strokes.length ? `\\boxed{${s}}` : `\\boxed{${body}}`, 'ord', { whole: true });
      if (bottom) s = `\\underline{${s}}`;
      if (top) s = `\\overline{${s}}`;
      if (left || right) s = `\\left${left ? '|' : '.'} ${s} \\right${right ? '|' : '.'}`;
      return piece(s, 'ord', { whole: true });
    }

    phantom(n) {
      const pieces = child(n, 'e') ? this.row(elements(child(n, 'e'))) : [], get = name => property(n, name);
      if (get('show') === null || isOn(get('show'))) return pieces;
      const flat = isOn(get('zeroAsc')) && isOn(get('zeroDesc'));
      return [piece(`\\${isOn(get('zeroWid')) ? 'v' : flat ? 'h' : ''}phantom{${this.write(pieces)}}`, 'ord', { whole: true })];
    }

    // ---- brackets, matrices, lines -----------------------------------------------------------------------------------------------------------
    brackets(n) {
      const plainSign = c => c.replace(/[\uff01-\uff5e]/g, x => String.fromCharCode(x.charCodeAt(0) - 0xfee0)); // the wide brackets of Chinese and Japanese
      const open = plainSign(property(n, 'begChr') ?? '('), close = plainSign(property(n, 'endChr') ?? ')'), between = property(n, 'sepChr') ?? '|';
      const parts = elements(n).filter(c => isMath(c) && c.localName === 'e');
      const wrap = { '()': 'p', '[]': 'b', '{}': 'B', '||': 'v', '∣∣': 'v', '‖‖': 'V', '∥∥': 'V' }[open + close];
      let ready = null; // what stands in the brackets, where it was read to look at it: reading it twice at each level would never end
      if (parts.length === 1) {
        const inside = this.parts(elements(parts[0])).filter(p => p.node || (p.text || '').trim()), only = inside.length === 1 ? inside[0].node : null;
        if (only?.localName === 'm') {
          const cells = this.cells(only), columns = this.columns(only);
          if (open === '{' && !close) { const cases = this.cases(cells); if (cases) return piece(cases, 'ord', { whole: true }); }
          if (wrap && columns.length <= WIDEST && columns.every(c => c === 'c')) return piece(this.matrix(only, wrap + 'matrix', cells), 'ord', { whole: true });
          ready = this.matrix(only, '', cells);
        }
        const rows = only?.localName === 'eqArr' ? this.equations(only) : null;
        if (rows && open === '{' && !close) { const cases = this.cases(rows.map(r => r.cells)); if (cases) return piece(cases, 'ord', { whole: true }); }
        // Rows in brackets with nothing to line them up: a column vector.
        if (rows && wrap) { if (rows.length > 1 && rows.every(r => r.cells.length === 1 && r.tag === null)) return piece(`\\begin{${wrap}matrix} ${this.rowsOf(rows.map(r => r.cells))} \\end{${wrap}matrix}`, 'ord', { whole: true }); }
        if (rows) ready = this.write(this.lines(only, rows));
        if (only?.localName === 'f' && property(only, 'type') === 'noBar' && open === '(' && close === ')') return piece(`\\binom{${this.inner(child(only, 'num'))}}{${this.inner(child(only, 'den'))}}`, 'ord', { whole: true });
      }
      const augmented = parts.length > 1 && /^[|│∣]$/.test(between) && this.augmented(parts);
      this.close++;
      const bodies = augmented ? [augmented] : ready !== null ? [ready] : parts.map(e => this.inner(e));
      this.close--;
      const l = this.fence(open), r = this.fence(close);
      const bars = [open, close].some(c => /^[|∣│ǀ‖∥/\\<>]$/.test(c)), odd = !S.OPENING.has(open) || !S.CLOSING.has(close);
      const tall = bodies.some(s => TALL.test(s)) || bars || !open || !close || (odd && !/^[[\]]$/.test(open + close) && !/^[()[\]]{2}$/.test(open + close));
      const line = /^[|│∣ǀ]$/.test(between), sep = this.fence(between);
      const room = s => (/^\\[a-z]/.test(s) ? ' ' : ''), plain = s => piece(l + room(l) + s + room(r) + r, 'ord', { whole: true, fence: true });
      if (bodies.length === 1) {
        if (/^[⟦⟧]$/.test(open) || close === '⟧') return piece(`\\left[\\!\\left[ ${bodies[0]} \\right]\\!\\right]`, 'ord', { whole: true });
        return tall ? piece(`\\left${l} ${bodies[0]} \\right${r}`, 'ord', { whole: true, fence: true }) : plain(bodies[0]);
      }
      if (/^[,;]$/.test(between)) { const s = bodies.join(between + ' '); return tall ? piece(`\\left${l} ${s} \\right${r}`, 'ord', { whole: true, fence: true }) : plain(s); }
      if (line && !tall && open !== '⟨') return plain(bodies.join(' \\mid '));
      return piece(`\\left${l} ${bodies.join(` \\middle${sep} `)} \\right${r}`, 'ord', { whole: true, fence: true });
    }
    fence(c) { if (!c) return '.'; const tex = S.FENCES.get(c); if (tex) return tex; if (!/[⟦⟧]/.test(c)) this.unknown.add(c); return '.'; }

    cells(m) { return elements(m).filter(r => r.localName === 'mr').map(r => elements(r).filter(c => c.localName === 'e').map(e => this.row(elements(e)))); }
    columns(m) {
      const out = [], pr = child(m, 'mPr'), mcs = pr && child(pr, 'mcs');
      for (const mc of mcs ? elements(mcs) : []) {
        const p = child(mc, 'mcPr'), count = p && child(p, 'count'), jc = p && child(p, 'mcJc');
        for (let i = Math.min(200, Number(attribute(count, 'val')) || 1); i > 0; i--) out.push({ left: 'l', right: 'r' }[attribute(jc, 'val')] || 'c');
      }
      const width = Math.max(1, ...elements(m).filter(r => r.localName === 'mr').map(r => elements(r).filter(c => c.localName === 'e').length));
      while (out.length < width) out.push('c');
      return out.slice(0, width);
    }
    rowsOf(cells) { return cells.map(row => this.start(this.cellsOf(row))).join(' \\\\ '); }
    // a &= b, as it is usually written.
    cellsOf(row) { return row.map((c, i) => (i ? (c.find(p => p.s && p.k !== 'space')?.k === 'rel' ? ' &' : ' & ') : '') + this.write(c)).join('').trim(); }
    // After \\, LaTeX takes a [ for the height of the row and a * for a page break.
    start(row) { return /^[[*]/.test(row) ? `{${row[0]}}${row.slice(1)}` : row; }
    matrix(m, environment, cells = this.cells(m)) {
      const columns = this.columns(m), body = this.rowsOf(cells);
      if (environment || columns.length <= WIDEST && columns.every(c => c === 'c')) return `\\begin{${environment || 'matrix'}} ${body} \\end{${environment || 'matrix'}}`;
      return `\\begin{array}{${columns.join('')}} ${body} \\end{array}`;
    }
    // Matrices side by side with lines between them, [A|b], are one array with a vertical line.
    augmented(parts) {
      const matrices = parts.map(e => { const nodes = this.parts(elements(e)).filter(p => p.node || (p.text || '').trim()); return nodes.length === 1 && nodes[0].node?.localName === 'm' ? nodes[0].node : null; });
      if (matrices.some(m => !m)) return '';
      if (new Set(matrices.map(m => elements(m).filter(r => r.localName === 'mr').length)).size > 1) return '';
      const cells = matrices.map(m => this.cells(m));
      const rows = cells[0].map((row, i) => cells.flatMap(c => c[i].map(pieces => pieces.filter(p => !/^\\vphantom/.test(p.s)))));
      return `\\begin{array}{${matrices.map(m => this.columns(m).join('')).join('|')}} ${this.rowsOf(rows)} \\end{array}`;
    }
    // { with rows of one or two parts, or '' when the parts are the two sides of equations, which line up at their sign.
    cases(rows) {
      if (rows.some(r => r.length > 2) || rows.some(r => r.length === 2 && r[1].find(p => p.s && p.k !== 'space')?.k === 'rel')) return '';
      const clean = pieces => { const list = pieces.filter((p, i, all) => p.s && !(p.k === 'space' && all.slice(i).every(q => q.k === 'space'))); while (list[0]?.k === 'space') list.shift(); return list; };
      return `\\begin{cases} ${this.rowsOf(rows.map(r => r.map(clean)))} \\end{cases}`;
    }

    // The rows of an equation array: { cells, tag }. Word lines them up at an "&" in the text; "#" is followed by the number.
    equations(n) {
      return elements(n).filter(e => e.localName === 'e').map(e => {
        const cells = [[]];
        let tag = null;
        const parts = this.parts(elements(e));
        const typed = parts.filter(p => p.text !== undefined && !p.nor && !p.lit).map(p => p.text).join('');
        if (LINEAR.test(typed.replace(/&/g, '')) || LATEX_TYPED.test(typed)) return { cells: this.split(this.row(elements(e))), tag };
        for (const p of parts) {
          if (tag !== null) { tag.push(p); continue; }
          if (p.text === undefined || p.nor || p.lit) { this.add(cells[cells.length - 1], this.join([p])); continue; }
          const [body, ...rest] = p.text.split('#');
          body.split('&').forEach((text, i) => { if (i) cells.push([]); if (text) this.text({ ...p, text }, cells[cells.length - 1]); });
          if (rest.length) { tag = []; if (rest.join('#')) tag.push({ ...p, text: rest.join('#') }); }
        }
        return { cells, tag: tag && this.number(tag) };
      });
    }
    split(pieces) { const cells = [[]]; for (const p of pieces) if (p.s === '\\&') cells.push([]); else cells[cells.length - 1].push(p); return cells; }
    // (2.1) as \tag takes it: without its brackets, which it writes itself.
    number(parts) {
      const flat = n => (n.localName === 'd' && (property(n, 'begChr') ?? '(') === '(' ? `(${n.textContent})` : null);
      const typed = parts.map(p => (p.node ? flat(p.node) : p.text ?? '')), plain = typed.includes(null) ? '' : typed.join('').replace(/∗/g, '*').replace(/′/g, '\'').trim().replace(/^\((.*)\)$/, '$1').trim();
      if (/^[\w.\-–,'* ]+$/.test(plain)) return plain.replace(/_/g, '\\_');
      return `$${this.write(this.join(parts)).replace(/^\((.*)\)$/, '$1')}$`;
    }

    lines(n, rows = this.equations(n)) {
      const tagged = rows.some(r => r.tag !== null);
      if (rows.length === 1) { if (tagged) this.tags.push(rows[0].tag); return rows[0].cells.flat(); }
      if (this.depth === 1 && tagged && this.alone) {
        this.tags.push(...rows.map(r => r.tag).filter(t => t !== null));
        const star = rows.some(r => r.cells.length > 1) ? 'align*' : 'gather*';
        return [piece(`\\begin{${star}} ${rows.map(r => this.cellsOf(r.cells) + (r.tag !== null ? ` \\tag{${r.tag}}` : '')).join(' \\\\ ')} \\end{${star}}`, 'ord', { own: true })];
      }
      const cells = rows.map(r => (r.tag !== null ? [...r.cells.slice(0, -1), [...r.cells[r.cells.length - 1], piece('\\qquad', 'space'), piece(`(${r.tag})`)]] : r.cells));
      if (/^(sub|sup|lim|deg)$/.test(n.parentNode?.localName)) return [piece(`\\substack{${cells.map(r => this.write(r.flat(), true)).join(' \\\\ ')}}`)];
      // a &=& b: the second & only lets space in.
      if (cells.every(r => r.length < 4 && (r.length < 2 || (r[1].some(p => p.k === 'rel') && r[1].every(p => !p.s || /^(rel|space)$/.test(p.k)))))) for (const r of cells) if (r.length === 3) r.push([...r.splice(1, 2).flat()]);
      const name = cells.some(r => r.length > 1) ? 'aligned' : 'gathered';
      return [piece(`\\begin{${name}} ${this.rowsOf(cells)} \\end{${name}}`, 'ord', { whole: true })];
    }

    // ---- a whole equation -----------------------------------------------------------------------------------------------------------------------
    // Broken into lines by hand (Shift+Enter), or by "break here": lines that line up where Word was told to, or one below the other.
    top(maths) {
      // Several numbered equations in one paragraph.
      if (maths.length > 1 && this.display) {
        const rows = maths.filter(m => m.textContent.trim()).map(m => { this.tags = []; const s = this.top([m]); return s + (this.tags.length ? ` \\tag{${this.tags[0]}}` : ''); }), tagged = rows.some(r => /\\tag\{/.test(r));
        this.tags = [];
        if (tagged) return `\\begin{gather*} ${rows.map(r => this.start(r)).join(' \\\\ ')} \\end{gather*}`;
      }
      let pieces = [];
      maths.forEach((m, i) => { if (i) pieces.push(piece('', 'line', { at: 0 })); this.add(pieces, this.row(elements(m), maths.length === 1)); });
      const number = this.trailingNumber(pieces);
      if (number) { pieces = number.rest; this.tags.push(number.tag); }
      const lines = [[]];
      for (const p of pieces) { if (p.k === 'line') { if (lines[lines.length - 1].some(q => q.s)) lines.push([]); if (p.at) lines[lines.length - 1].push(piece('', 'align', { at: p.at })); } else lines[lines.length - 1].push(p); }
      if (lines.length > 1 && !lines[lines.length - 1].some(q => q.s)) lines.pop();
      if (lines.length === 1) return this.write(lines[0].filter(p => p.k !== 'align'));
      const at = lines.flat().find(p => p.k === 'align' && p.at)?.at;
      if (at && !lines[0].some(p => p.k === 'align')) {
        let seen = 0;
        const i = lines[0].findIndex(p => /^(rel|bin)$/.test(p.k) && ++seen === at);
        if (i >= 0) lines[0].splice(i, 0, piece('', 'align')); else lines[0].push(piece('', 'align'));
      }
      const aligned = lines.some(l => l.some(p => p.k === 'align'));
      const written = lines.map(l => { const i = l.findIndex(p => p.k === 'align'); return aligned ? (i < 0 ? `& ${this.write(l)}` : this.cellsOf([l.slice(0, i), l.slice(i).filter(p => p.k !== 'align')])) : this.write(l); });
      const name = aligned ? 'aligned' : 'gathered';
      return `\\begin{${name}} ${written.join(' \\\\ ')} \\end{${name}}`;
    }
    // "#(1)" at the end of an equation that was not built up.
    trailingNumber(pieces) {
      const i = pieces.findIndex(p => p.s === '\\#');
      if (i < 1 || i === pieces.length - 1) return null;
      const rest = this.write(pieces.slice(i + 1));
      return /^\([\w.\-]{1,8}\)$/.test(rest) ? { rest: pieces.slice(0, i), tag: rest.slice(1, -1) } : null;
    }
  }

  // node: an m:oMath, or an m:oMathPara with one or more of them. Gives { latex, tag, tags, form, own, packages, notes,
  // unknown }: own is set for LaTeX that is an environment of its own (align*) and takes no \[ \] around it.
  function read(node, display) {
    const maths = node.localName === 'oMathPara' ? elements(node).filter(c => c.localName === 'oMath') : [node];
    const e = new Equation();
    e.display = display;
    // Numbered rows can only stand in an array that is the whole equation.
    const only = maths.length === 1 ? e.parts(elements(maths[0])).filter(p => p.node || (p.text || '').trim()) : [];
    e.alone = display && only.length === 1 && only[0].node?.localName === 'eqArr';
    e.depth = 1;
    // \text{ }\text{m/s} is one text.
    const latex = e.top(maths).replace(/(\\text\{[^{}\\$]*)\}\\text\{(?=[^{}\\$]*\})/g, '$1');
    const own = display && OWN.test(latex);
    const tag = !own && e.tags.length === 1 ? e.tags[0] : null;
    if (/\\(?:x|b)?cancel\{/.test(latex)) e.packages.add('cancel');
    return { latex: display ? latex : inText(latex), tag, own, form: e.form, packages: e.packages, notes: e.notes, unknown: e.unknown };
  }

  // ---- an equation as Word puts it on the clipboard ---------------------------------------------------------------------------------------------
  // Word's HTML holds the m: elements in comments for Word alone, with HTML tags between them and values without quotes.
  // Only the m: elements are kept, as XML.
  const NAMESPACE = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
  function fromHtml(html) {
    const found = [];
    for (const [whole] of html.matchAll(/<m:oMathPara\b[\s\S]*?<\/m:oMathPara>|<m:oMath\b[\s\S]*?<\/m:oMath>/g)) {
      const plain = document.createElement('textarea'), text = s => { plain.innerHTML = s.replace(/</g, '&lt;'); return plain.value.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ''); };
      let xml = '', from = 0;
      const tags = /<(\/?)([a-zA-Z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|<![^>]*>|<\?[^>]*>/g;
      for (const m of whole.matchAll(tags)) {
        xml += text(whole.slice(from, m.index));
        from = m.index + m[0].length;
        const name = /^m:([A-Za-z]+)$/.exec(m[2] || '')?.[1];
        if (!name) { if (/^br$/i.test(m[2] || '') && !/<m:r>[^<]*$/.test(xml)) xml += '<m:r><m:br/></m:r>'; continue; }
        const value = /\bm:val\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>/]+))/.exec(m[3]);
        const at = /\bm:alnAt\s*=\s*"?(\d+)/.exec(m[3]);
        xml += m[1] ? `</m:${name}>` : `<m:${name}${value ? ` m:val="${text(value[1] ?? value[2] ?? value[3]).replace(/"/g, '&quot;')}"` : ''}${at ? ` m:alnAt="${at[1]}"` : ''}${/\/\s*$/.test(m[3]) ? '/' : ''}>`;
      }
      const parsed = new DOMParser().parseFromString(`<x xmlns:m="${NAMESPACE}">${xml}</x>`, 'application/xml');
      const node = parsed.querySelector('parsererror') ? null : parsed.documentElement.firstElementChild;
      found.push(node);
    }
    return found;
  }

  // draws(latex) is set by the page to its renderer.
  window.ReadEquation = { draws: () => true, read, inText, beside, fromHtml, escapeText, elements, attribute, sign };
})();
