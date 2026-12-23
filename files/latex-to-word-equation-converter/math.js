// Math: finds LaTeX in Markdown, renders LaTeX to MathML (temml) and converts MathML to Word's native
// equation format (OMML). The MathML -> OMML converter is our own; it covers what chat answers use:
// fractions, scripts, roots, n-ary operators with limits, delimiters, accents, matrices, aligned rows, text.
(() => {
  const DS = self.DocShift = self.DocShift || {};

  // ---- LaTeX inside Markdown -------------------------------------------------------------------------------
  // Formulas are swapped for private-use placeholders before the Markdown parser runs, so it cannot eat
  // underscores, asterisks or backslashes inside them. Code fences and inline code are copied untouched.
  const PH_OPEN = '', PH_CLOSE = '';

  function protectMath(md) {
    const math = [];
    let out = '';
    let i = 0;
    const n = md.length;
    const keep = (latex, display) => { math.push({ latex: latex.trim(), display }); return PH_OPEN + (math.length - 1) + PH_CLOSE; };
    while (i < n) {
      const lineStart = i === 0 || md[i - 1] === '\n';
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
        if (m) { out += md.slice(i, m.index + ticks.length); i = m.index + ticks.length; }
        else { out += ticks; i = k; }
        continue;
      }
      if (c === '\\') {
        const nx = md[i + 1];
        if (nx === '(' || nx === '[') {
          const closer = nx === '(' ? '\\)' : '\\]';
          const j = md.indexOf(closer, i + 2);
          if (j > i + 2) { out += keep(md.slice(i + 2, j), nx === '['); i = j + 2; continue; }
        }
        out += md.slice(i, i + 2); i += 2; continue; // any other escape stays for the Markdown parser
      }
      if (c === '$') {
        if (md[i + 1] === '$') {
          const j = md.indexOf('$$', i + 2);
          if (j > i + 2) {
            // "$$…$$" on a line of its own (or spanning lines) is a display formula; inside a sentence the chat
            // sites draw it inline, so it stays inline here too.
            const lineEnd = md.indexOf('\n', j + 2);
            const before = md.slice(md.lastIndexOf('\n', i - 1) + 1, i);
            const after = md.slice(j + 2, lineEnd < 0 ? n : lineEnd);
            const display = md.slice(i + 2, j).includes('\n') || (/^[ \t>]*(?:[-*+]|\d+[.)])?[ \t]*$/.test(before) && !after.trim());
            out += keep(md.slice(i + 2, j), display); i = j + 2; continue;
          }
          out += '$$'; i += 2; continue;
        }
        const j = findInlineDollar(md, i);
        if (j > 0) { out += keep(md.slice(i + 1, j), false); i = j + 1; continue; }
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
        if (/\s/.test(md[j - 1]) || /\d/.test(md[j + 1] || '')) return -1;
        return j > i + 1 ? j : -1;
      }
    }
    return -1;
  }

  const escAttr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const mathSpan = (latex, display) => `<span data-latex="${escAttr(latex)}" data-display="${display ? 'block' : 'inline'}"></span>`;

  function restoreMath(html, math) {
    return html.replace(new RegExp(PH_OPEN + '(\\d+)' + PH_CLOSE, 'g'), (_, k) => {
      const m = math[+k];
      return m ? mathSpan(m.latex, m.display) : '';
    });
  }

  // Markdown (as written by the assistant) -> semantic HTML with math spans.
  function markdownToHtml(md) {
    const { text, math } = protectMath(md);
    const html = self.marked.parse(text, { gfm: true, breaks: false, async: false });
    return restoreMath(html, math);
  }

  // ---- LaTeX -> MathML ------------------------------------------------------------------------------------
  function latexToMathml(latex, display) {
    return self.temml.renderToString(latex, { displayMode: !!display, throwOnError: true, annotate: true });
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
  };
  const INVISIBLE = /[⁡-⁤]/g;

  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const kids = n => [...n.children];
  const name = n => n.localName;
  const txt = n => (n.textContent || '').replace(INVISIBLE, '');
  const unwrap = n => { while (n && name(n) === 'mrow' && n.children.length === 1) n = n.children[0]; return n; };

  class Converter {
    run(text, { sty, nor } = {}) {
      if (!text) return '';
      const pr = nor ? '<m:nor/>' : sty ? `<m:sty m:val="${sty}"/>` : '';
      return `<m:r>${pr ? `<m:rPr>${pr}</m:rPr>` : ''}<m:t xml:space="preserve">${esc(text)}</m:t></m:r>`;
    }

    row(nodes) {
      let out = '';
      for (let i = 0; i < nodes.length; i++) {
        // TeX sets a function name apart from what stands before it ("v² sin x"). Temml writes that thin space
        // after a plain letter or number only, so it is added here after a power, a fraction or a closing bracket.
        if (i > 0 && this.startsFunction(nodes[i], nodes[i + 1]) && this.endsInAtom(nodes[i - 1])) out += this.run('\u2009');
        const op = this.naryParts(nodes[i]);
        if (!op) { out += this.conv(nodes[i]); continue; }
        let j = i + 1;
        const body = [];
        while (j < nodes.length && !this.isStop(nodes[j])) body.push(nodes[j++]);
        out += this.nary(op, this.row(body));
        i = j - 1;
      }
      return out;
    }

    isStop(n) { return name(n) === 'mo' && STOP.has(txt(n).trim()); }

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
      if (tag === 'mrow' || tag === 'mstyle' || tag === 'mpadded') { const k = kids(n); return k.length > 0 && this.endsInAtom(k[k.length - 1]); }
      return true;
    }

    naryParts(node) {
      const n = unwrap(node);
      if (!n) return null;
      const isOp = x => x && name(x) === 'mo' && NARY.has(txt(x).trim());
      if (isOp(n)) return { chr: txt(n).trim(), loc: 'subSup' };
      const tag = name(n);
      if (!/^(msub|msup|msubsup|munder|mover|munderover)$/.test(tag)) return null;
      const k = kids(n);
      const base = unwrap(k[0]);
      if (!isOp(base)) return null;
      const under = tag.startsWith('mu');
      const p = { chr: txt(base).trim(), loc: under ? 'undOvr' : 'subSup' };
      if (tag === 'msub' || tag === 'munder') p.sub = k[1];
      else if (tag === 'msup' || tag === 'mover') p.sup = k[1];
      else { p.sub = k[1]; p.sup = k[2]; }
      return p;
    }

    nary(p, body) {
      const pr = `<m:chr m:val="${esc(p.chr)}"/><m:limLoc m:val="${p.loc}"/>` +
        (p.sub ? '' : '<m:subHide m:val="1"/>') + (p.sup ? '' : '<m:supHide m:val="1"/>');
      return `<m:nary><m:naryPr>${pr}</m:naryPr><m:sub>${p.sub ? this.conv(p.sub) : ''}</m:sub>` +
        `<m:sup>${p.sup ? this.conv(p.sup) : ''}</m:sup><m:e>${body}</m:e></m:nary>`;
    }

    isFence(n) { return n && name(n) === 'mo' && n.getAttribute('fence') === 'true'; }

    delim(open, close, inner) {
      const content = inner.length === 1 && name(unwrap(inner[0])) === 'mtable'
        ? this.table(unwrap(inner[0]), true) : this.row(inner);
      return `<m:d><m:dPr><m:begChr m:val="${esc(open)}"/><m:endChr m:val="${esc(close)}"/></m:dPr><m:e>${content}</m:e></m:d>`;
    }

    table(t, matrix) {
      const rows = kids(t).filter(r => /^(mtr|mlabeledtr)$/.test(name(r))).map(r => kids(r).filter(c => name(c) === 'mtd'));
      const cols = Math.max(1, ...rows.map(r => r.length));
      const aligned = rows.some(r => r.some(c => /tml-(right|left)/.test(c.getAttribute('class') || '') || c.hasAttribute('columnalign')));
      const allLeft = rows.every(r => r.every(c => /tml-left/.test(c.getAttribute('class') || '')));
      if (!matrix && (aligned || cols === 1)) {
        // Word lines up the rows of an equation array at a literal "&" in the text, as its own equation editor saves
        // them; it ignores m:aln. It leaves no gap between pairs of columns (a &= b & c &= d), so an em space stands in
        // for the one LaTeX puts where a right-aligned column follows a left-aligned one.
        const cls = c => c.getAttribute('class') || '';
        const lines = rows.map(r => `<m:e>${r.map((c, i) => {
          if (i === 0) return this.row(kids(c));
          const gap = /tml-right/.test(cls(c)) && /tml-left/.test(cls(r[i - 1])) ? ' ' : '';
          return `<m:r><m:t xml:space="preserve">&amp;${gap}</m:t></m:r>${this.row(kids(c))}`;
        }).join('')}</m:e>`);
        return `<m:eqArr>${lines.join('')}</m:eqArr>`;
      }
      const jc = allLeft ? 'left' : 'center';
      const body = rows.map(r => {
        const cells = r.map(c => `<m:e>${this.row(kids(c))}</m:e>`);
        while (cells.length < cols) cells.push('<m:e></m:e>');
        return `<m:mr>${cells.join('')}</m:mr>`;
      }).join('');
      return `<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="${cols}"/><m:mcJc m:val="${jc}"/></m:mcPr></m:mc></m:mcs></m:mPr>${body}</m:m>`;
    }

    over(n) {
      const [base, top] = kids(n);
      const t = top && name(top) === 'mo' ? txt(top).trim() : '';
      if (t === '⏞' || t === '︷') return `<m:groupChr><m:groupChrPr><m:chr m:val="⏞"/><m:pos m:val="top"/><m:vertJc m:val="bot"/></m:groupChrPr><m:e>${this.conv(base)}</m:e></m:groupChr>`;
      if ((t === '‾' || t === '¯') && top.getAttribute('stretchy') === 'true') return `<m:bar><m:barPr><m:pos m:val="top"/></m:barPr><m:e>${this.conv(base)}</m:e></m:bar>`;
      if (t && ACCENT[t]) return `<m:acc><m:accPr><m:chr m:val="${ACCENT[t]}"/></m:accPr><m:e>${this.conv(base)}</m:e></m:acc>`;
      return `<m:limUpp><m:e>${this.conv(base)}</m:e><m:lim>${this.conv(top)}</m:lim></m:limUpp>`;
    }

    under(n) {
      const [base, bot] = kids(n);
      const t = bot && name(bot) === 'mo' ? txt(bot).trim() : '';
      if (t === '⏟' || t === '︸') return `<m:groupChr><m:groupChrPr><m:chr m:val="⏟"/><m:pos m:val="bot"/><m:vertJc m:val="top"/></m:groupChrPr><m:e>${this.conv(base)}</m:e></m:groupChr>`;
      if ((t === '_' || t === '‾' || t === '¯') && bot.getAttribute('stretchy') === 'true') return `<m:bar><m:barPr><m:pos m:val="bot"/></m:barPr><m:e>${this.conv(base)}</m:e></m:bar>`;
      return `<m:limLow><m:e>${this.conv(base)}</m:e><m:lim>${this.conv(bot)}</m:lim></m:limLow>`;
    }

    space(n) {
      const w = n.getAttribute('width') || '';
      const em = /em$/.test(w) ? parseFloat(w) : /pt$/.test(w) ? parseFloat(w) / 10 : 0;
      if (!(em > 0)) return '';
      return this.run(em >= 0.9 ? ' ' : em >= 0.25 ? ' ' : ' ');
    }

    conv(n) {
      if (!n) return '';
      const k = kids(n);
      switch (name(n)) {
        case 'math': case 'mstyle': case 'mpadded': case 'mtd': return this.row(k);
        case 'semantics': return this.conv(k[0]);
        case 'annotation': case 'annotation-xml': case 'mphantom': return '';
        case 'merror': throw new Error('math error');
        case 'mrow': {
          if (k.length >= 2 && this.isFence(k[0]) && this.isFence(k[k.length - 1])) return this.delim(txt(k[0]).trim(), txt(k[k.length - 1]).trim(), k.slice(1, -1));
          return this.row(k);
        }
        case 'mi': {
          const t = txt(n);
          const plain = n.getAttribute('mathvariant') === 'normal' || [...t].length > 1;
          return this.run(t, plain ? { sty: 'p' } : {});
        }
        case 'mn': return this.run(txt(n));
        case 'mo': return this.run(txt(n));
        case 'mtext': case 'ms': return this.run(txt(n), { nor: true });
        case 'mspace': return this.space(n);
        case 'mfrac': {
          const bar = /^0(\.0*)?([a-z]+)?$/.test(n.getAttribute('linethickness') || '') ? '<m:fPr><m:type m:val="noBar"/></m:fPr>' : '';
          return `<m:f>${bar}<m:num>${this.conv(k[0])}</m:num><m:den>${this.conv(k[1])}</m:den></m:f>`;
        }
        case 'msqrt': return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg></m:deg><m:e>${this.row(k)}</m:e></m:rad>`;
        case 'mroot': return `<m:rad><m:deg>${this.conv(k[1])}</m:deg><m:e>${this.conv(k[0])}</m:e></m:rad>`;
        case 'msub': case 'msup': case 'msubsup': case 'munder': case 'mover': case 'munderover': {
          const p = this.naryParts(n);
          if (p) return this.nary(p, '');
          const tag = name(n);
          if (tag === 'msub') return `<m:sSub><m:e>${this.conv(k[0])}</m:e><m:sub>${this.conv(k[1])}</m:sub></m:sSub>`;
          if (tag === 'msup') return `<m:sSup><m:e>${this.conv(k[0])}</m:e><m:sup>${this.conv(k[1])}</m:sup></m:sSup>`;
          if (tag === 'msubsup') return `<m:sSubSup><m:e>${this.conv(k[0])}</m:e><m:sub>${this.conv(k[1])}</m:sub><m:sup>${this.conv(k[2])}</m:sup></m:sSubSup>`;
          if (tag === 'mover') return this.over(n);
          if (tag === 'munder') return this.under(n);
          return `<m:limUpp><m:e><m:limLow><m:e>${this.conv(k[0])}</m:e><m:lim>${this.conv(k[1])}</m:lim></m:limLow></m:e><m:lim>${this.conv(k[2])}</m:lim></m:limUpp>`;
        }
        case 'menclose': {
          const how = n.getAttribute('notation') || '';
          if (/\btop\b/.test(how) && !/box/.test(how)) return `<m:bar><m:barPr><m:pos m:val="top"/></m:barPr><m:e>${this.row(k)}</m:e></m:bar>`;
          if (/\bbottom\b/.test(how) && !/box/.test(how)) return `<m:bar><m:barPr><m:pos m:val="bot"/></m:barPr><m:e>${this.row(k)}</m:e></m:bar>`;
          if (/strike/.test(how)) {
            const hide = ['hideTop', 'hideBot', 'hideLeft', 'hideRight'].map(h => `<m:${h} m:val="1"/>`).join('');
            return `<m:borderBox><m:borderBoxPr>${hide}<m:strikeBLTR m:val="1"/></m:borderBoxPr><m:e>${this.row(k)}</m:e></m:borderBox>`;
          }
          return `<m:borderBox><m:e>${this.row(k)}</m:e></m:borderBox>`;
        }
        case 'mtable': return this.table(n, false);
        default: return this.row(k);
      }
    }
  }

  // MathML string -> OMML string (<m:oMath> for inline, <m:oMathPara> for display).
  function mathmlToOmml(mathml, display) {
    const tpl = document.createElement('template');
    tpl.innerHTML = mathml;
    const math = tpl.content.querySelector('math');
    if (!math) throw new Error('no math element');
    const inner = new Converter().conv(math);
    if (!inner) throw new Error('empty formula');
    const om = `<m:oMath>${inner}</m:oMath>`;
    return display ? `<m:oMathPara>${om}</m:oMathPara>` : om;
  }

  function latexToOmml(latex, display) {
    return mathmlToOmml(latexToMathml(latex, display), display);
  }

  DS.math = { protectMath, restoreMath, markdownToHtml, latexToMathml, mathmlToOmml, latexToOmml, mathSpan };
})();
