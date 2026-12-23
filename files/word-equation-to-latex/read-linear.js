/*
 * Equations somebody typed in Word's linear format (UnicodeMath) and never turned into the two-dimensional form, such as
 * x=(-b±√(b^2-4ac))/2a. They become the m: elements Word itself would build from them, and read-equation.js goes on
 * from there. The rules follow Murray Sargent's "UnicodeMath, a nearly plain-text encoding of mathematics" and what
 * Word 16 builds; tools/tests/word-to-latex-online.e2e.mjs compares the two.
 */
(() => {
  'use strict';

  const S = window.WordSigns;
  const NS = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
  const doc = document.implementation.createDocument(NS, 'm:oMath');
  const el = (name, children = [], properties) => {
    const n = doc.createElementNS(NS, 'm:' + name);
    if (properties) n.append(el(name + 'Pr', Object.entries(properties).map(([key, value]) => { const p = doc.createElementNS(NS, 'm:' + key); p.setAttributeNS(NS, 'm:val', value); return p; })));
    n.append(...children.map(c => (c.parentNode ? c.cloneNode(true) : c)));
    return n;
  };
  const OPEN = new Set('([{⟨⌊⌈⟦├'), CLOSE = new Set(')]}⟩⌋⌉⟧┤');
  const FRACTIONS = { '/': 'bar', '∕': 'lin', '⁄': 'skw', '¦': 'noBar' };
  const NAMES = new Set([...S.FUNCTIONS, 'argmin', 'argmax', 'esssup', 'essinf']);
  const NARY = new Set([...S.OPERATORS.keys(), '∰']);
  const ARROWS = new Set('→←↔⇒⇐⇔⇌⇋⇄⇆↦↪↩⟶⟵⟷⟹⟸⟺');
  const isAccent = c => S.ACCENTS.has(c) && !/[_^]/.test(c);
  const isLetter = c => /^[A-Za-z]$/.test(c || '');
  const isBar = c => c === '|' || c === '‖';

  class Reader {
    // One entry for each character { c, p } (p is the run it stood in) and each element { node }.
    constructor(parts) {
      this.at = 0;
      this.bar = ''; // the bar that is open, | or ‖
      this.begun = new Set(); // where bars opened
      this.held = 0; // how many brackets are
      this.list = parts.flatMap(p => (p.node ? [{ node: p.node }] : p.text === undefined ? [] : p.nor || p.lit ? [{ node: this.run(p.text, p), kept: true }] : [...p.text].map(c => ({ c, p }))));
    }
    run(text, { scr, sty, nor } = {}) {
      const r = el('r');
      if (scr || sty || nor) r.append(el('rPr', [...(nor ? [el('nor')] : []), ...[['scr', scr], ['sty', sty]].filter(([, v]) => v).map(([k, v]) => { const p = el(k); p.setAttributeNS(NS, 'm:val', v); return p; })]));
      const t = el('t');
      t.textContent = text;
      r.append(t);
      return r;
    }
    peek(ahead = 0) { return this.list[this.at + ahead]?.c; }
    get ended() { return this.at >= this.list.length; }
    take(c) { if (this.peek() !== c) return false; this.at++; return true; }
    // A space that only ends a power, a fraction or a root is not part of the formula.
    endOf() { if (this.peek() === ' ') this.at++; }

    // Everything up to one of the given characters.
    row(stop = '') {
      const out = [];
      while (!this.ended) {
        const c = this.peek();
        if (c && stop.includes(c) && !(isBar(c) && this.opens(this.at))) break;
        if (c && CLOSE.has(c) && stop) break;
        const before = this.at;
        const part = this.operand();
        if (part.length) { out.push(...this.fraction(part)); continue; }
        if (this.at === before) { const t = this.list[this.at++]; out.push(...this.sign(t)); }
      }
      return out;
    }
    // An operator, on its own or with something above or below it.
    sign(t) {
      const next = this.peek();
      if (t.c === '|' && this.held && this.at > 1 && !this.ended) return [this.run('∣', t.p)]; // P(A|B)
      if (next === '┴' || next === '┬') { this.at++; const limit = this.argument(); return [this.around(this.run(t.c, t.p), next, limit, t.c)]; }
      return [this.run(t.c, t.p)];
    }
    around(base, mark, limit, sign) {
      if (ARROWS.has(sign)) return el('box', [el('e', [el('groupChr', [el('e', limit)], mark === '┴' ? { chr: sign, vertJc: 'bot' } : { chr: sign, pos: 'top' })])]);
      return el(mark === '┴' ? 'limUpp' : 'limLow', [el('e', [base]), el('lim', limit)]);
    }

    fraction(top) {
      let part = top;
      while (this.peek() in FRACTIONS) {
        const type = FRACTIONS[this.peek()];
        this.at++;
        const below = this.argument();
        part = [el('f', [el('num', this.bare(part)), el('den', below)], { type })];
      }
      return part;
    }
    // Brackets around a whole argument only hold it together.
    bare(nodes) {
      const d = nodes.length === 1 && nodes[0].localName === 'd' && !nodes[0].firstChild.localName.endsWith('Pr') ? nodes[0] : null;
      return d && d.childNodes.length === 1 ? [...d.firstChild.childNodes] : nodes;
    }
    argument(without) {
      const c = this.peek();
      if (/[+\-−±∓]/.test(c || '')) { const t = this.list[this.at++]; const rest = this.operand(without); return [this.run(t.c, t.p), ...this.bare(rest)]; }
      const part = this.operand(without, true);
      if (part.length || this.ended || CLOSE.has(c) || c === ' ') { const inner = this.bare(part); this.endOf(); return inner; }
      const t = this.list[this.at++];
      this.endOf();
      return [this.run(t.c, t.p)];
    }

    // Letters, numbers, brackets and structures side by side, up to an operator or a space. What a sum adds begins a new
    // operand: in ∑_(k=1)^n k/2 only the k is divided.
    operand(without = '', whole = false) {
      const out = [];
      while (!this.ended) {
        this.parted = false;
        const atom = this.atom();
        if (!atom) break;
        const parted = this.parted && atom[0].localName === 'nary';
        out.push(...this.scripts(atom, without));
        if (parted && !whole) break;
        if (!without && this.take('\u2061')) out.push(this.run('\u2061', { sty: 'p' }));
      }
      return out;
    }

    scripts(atom, without) {
      let nodes = atom;
      for (;;) {
        const c = this.peek(), last = nodes[nodes.length - 1];
        if (c && isAccent(c)) { this.at++; nodes = [el('acc', [el('e', this.bare(nodes))], { chr: c })]; continue; }
        if (/\s/.test(c || '') && isAccent(this.peek(1) || '')) { this.at++; continue; } // Word puts a space between a letter and its accent
        if (c === '┬' || c === '┴') { this.at++; const base = this.bare(nodes); nodes = [this.around(base.length > 1 ? el('box', [el('e', base)]) : base[0], c, this.argument('┬'), '')]; this.endOf(); continue; }
        if ((c !== '_' && c !== '^') || without === c) break;
        const brace = last?.localName === 'groupChr';
        const parts = {};
        for (let mark = this.peek(); (mark === '_' || mark === '^') && !(mark in parts) && mark !== without; mark = this.peek()) { this.at++; parts[mark] = this.argument(mark === '_' ? '^' : '_'); }
        const [sub, sup] = [parts._ && el('sub', parts._), parts['^'] && el('sup', parts['^'])], e = el('e', nodes);
        if (brace) nodes = [el(sup ? 'limUpp' : 'limLow', [e, el('lim', parts._ || parts['^'])])];
        else nodes = [sub && sup ? el('sSubSup', [e, sub, sup]) : sub ? el('sSub', [e, sub]) : el('sSup', [e, sup])];
      }
      return nodes;
    }

    // One letter, number, name, bracket or structure as nodes, or null at an operator.
    atom() {
      const t = this.list[this.at];
      if (t.node) { this.at++; return [t.node]; }
      const { c, p } = t;
      if (/\s/.test(c)) return null;
      if (/[0-9]/.test(c)) { let s = ''; while (/[0-9]/.test(this.peek() || '') || (this.peek() === '.' && /[0-9]/.test(this.peek(1) || ''))) s += this.list[this.at++].c; return [this.run(s, p)]; }
      if (isLetter(c)) return [this.word(p)];
      if (c === '"') {
        const end = this.list.findIndex((x, i) => i > this.at && x.c === '"');
        if (end > 0) { const s = this.list.slice(this.at + 1, end).map(x => x.c || '').join(''); this.at = end + 1; return [this.run(s, { nor: true })]; }
      }
      if (c === '\\' && this.peek(1)) { this.at += 2; return [this.run(this.list[this.at - 1].c, p)]; }
      if (NARY.has(c)) return this.nary();
      if ('√∛∜'.includes(c)) return [this.root()];
      if ('■█'.includes(c) && this.peek(1) === '(') return [this.array()];
      const wrapped = { '¯': ['bar', { pos: 'top' }], '‾': ['bar', { pos: 'top' }], '▁': ['bar', { pos: 'bot' }], '▭': ['borderBox'], '□': ['box'], '⟡': ['phant', { show: '0' }], '⇳': ['phant', { show: '0', zeroWid: '1' }],
        '⬌': ['phant', { zeroWid: '1' }], '⬄': ['phant', { show: '0', zeroAsc: '1', zeroDesc: '1' }], '⏞': ['groupChr', { chr: '⏞', pos: 'top', vertJc: 'bot' }], '⏟': ['groupChr', { chr: '⏟' }] }[c];
      if (wrapped && this.peek(1)) { this.at++; const a = /[⏞⏟]/.test(c) ? this.atom() : this.operand(); return a?.length ? [el(wrapped[0], [el('e', this.bare(a))], wrapped[1])] : [this.run(c, p)]; }
      if (c === '〖') { this.at++; const inside = this.row('〗'); this.take('〗'); return [el('box', [el('e', inside)])]; }
      if (OPEN.has(c)) return this.brackets();
      if (isBar(c) && this.opens(this.at)) { const before = this.bar; this.bar = c; this.begun.add(this.at++); const e = this.row(c); this.at++; this.bar = before; return [el('d', [el('e', this.bare(e))], { begChr: c, endChr: c })]; }
      if (isBar(c) && this.bar !== c && /[_^]/.test(this.peek(1) || '')) { this.at++; return [this.run(c, p)]; } // f|_(x=0)
      if (/[!'′″‴%°]/.test(c)) { this.at++; return [this.run(c, p)]; }
      if (S.RELATIONS.has(c) || S.BINARY.has(c) || CLOSE.has(c) || /[,;&@#^_/|∣│‖▒┬┴〗∕⁄¦\u2061]/.test(c) || isAccent(c)) return null;
      this.at++;
      return [this.run(c, p)];
    }

    // The name of a function, or one letter.
    word(p) {
      let end = this.at;
      while (isLetter(this.peek(end - this.at))) end++;
      const s = this.list.slice(this.at, end).map(x => x.c).join(''), after = this.list[end]?.c;
      // In xsin⁡y the letters before the name are a factor of their own.
      const known = NAMES.has(s) || ![...S.FUNCTIONS].some(f => f.length > 1 && s.endsWith(f));
      if (s.length > 1 && known && (after === '\u2061' || after === '┬' || NAMES.has(s))) { this.at = end; return this.run(s, { ...p, sty: 'p' }); }
      const c = this.list[this.at++].c;
      return this.run(c, p);
    }

    nary() {
      const chr = this.list[this.at++].c, parts = {};
      let loc;
      for (let mark = this.peek(); '_^┬┴'.includes(mark || '-') && !(({ '┬': '_', '┴': '^' }[mark] || mark) in parts); mark = this.peek()) {
        const side = { '┬': '_', '┴': '^' }[mark] || mark;
        if (side !== mark) loc = 'undOvr';
        this.at++;
        parts[side] = this.argument(side === '_' ? '^' : '_');
      }
      this.parted = this.take('▒') || this.peek() === ' ' || this.list[this.at - 1].c === ' ';
      this.endOf();
      return [el('nary', [el('sub', parts._), el('sup', parts['^']), el('e')], { chr, ...(loc && { limLoc: loc }), ...(!parts._ && { subHide: '1' }), ...(!parts['^'] && { supHide: '1' }) })];
    }

    root() {
      const c = this.list[this.at++].c;
      let degree = { '∛': '3', '∜': '4' }[c] || '', body;
      const end = this.closing(this.at);
      let depth = 0;
      if (c === '√' && this.peek() === '(' && this.list.slice(this.at + 1, Math.max(this.at + 1, end)).some(x => { if (OPEN.has(x.c)) depth++; if (CLOSE.has(x.c)) depth--; return x.c === '&' && !depth; })) {
        this.at++;
        degree = this.row('&)');
        this.at++;
        body = this.row(')');
        this.take(')');
      } else body = this.bare(this.operand()); // √2π is the root of 2π, as in Word
      this.endOf();
      return degree ? el('rad', [el('deg', typeof degree === 'string' ? [this.run(degree)] : degree), el('e', body)]) : el('rad', [el('deg'), el('e', body)], { degHide: '1' });
    }

    array() {
      const matrix = this.list[this.at].c === '■', rows = [[]], bar = this.bar;
      this.bar = '';
      this.at += 2;
      while (!this.ended) {
        const cell = this.row(matrix ? '&@)' : '@)');
        rows[rows.length - 1].push(cell);
        if (this.take('&')) continue;
        if (this.take('@')) { rows.push([]); continue; }
        break;
      }
      this.take(')');
      this.bar = bar;
      const width = Math.max(...rows.map(r => r.length));
      if (!matrix) return el('eqArr', rows.map(r => el('e', r.flat())));
      const m = el('m', [], {});
      const count = el('count'), jc = el('mcJc');
      count.setAttributeNS(NS, 'm:val', width);
      jc.setAttributeNS(NS, 'm:val', 'center');
      m.firstChild.append(el('mcs', [el('mc', [el('mcPr', [count, jc])])]));
      m.append(...rows.map(r => el('mr', r.map(c => el('e', c)))));
      return m;
    }

    // Where the bracket at i closes, or -1.
    closing(i) {
      for (let depth = 0, j = i; j < this.list.length; j++) {
        const c = this.list[j].c;
        if (OPEN.has(c)) depth++; else if (CLOSE.has(c) && --depth === 0) return j;
      }
      return -1;
    }
    // Whether the bar at i opens |x|. While one is open the next closes it, unless it follows an operator: |a+|b||. A bar
    // that nothing closes, as in P(A|B), stands alone.
    opens(i) {
      const bar = this.list[i].c;
      if (this.bar === bar && !this.follows(i)) return false;
      const opened = new Set([i]);
      for (let depth = 0, j = i + 1; j < this.list.length; j++) {
        const c = this.list[j].c;
        if (OPEN.has(c)) depth++; else if (CLOSE.has(c)) { if (--depth < 0) return false; } else if (c === bar && !depth) {
          if (this.follows(j) || opened.has(j - 1)) opened.add(j); else { opened.delete([...opened].pop()); if (!opened.size) return true; }
        }
      }
      return false;
    }
    // Whether the character at i comes after an operator, an opening bracket or nothing.
    follows(i) {
      let j = i - 1;
      while (this.list[j] && /^\s$/.test(this.list[j].c || '')) j--;
      if (j < 0) return true;
      const c = this.list[j].c;
      return c !== undefined && (OPEN.has(c) || S.RELATIONS.has(c) || S.BINARY.has(c) || /[,;&@/_^▒√∛∜〖∕⁄¦\u2061]/.test(c) || this.begun.has(j));
    }

    brackets() {
      const start = this.at;
      if (this.closing(start) < 0) { const t = this.list[this.at++]; return [this.run(t.c, t.p)]; }
      const bar = this.bar;
      this.bar = '';
      this.held++;
      const back = nodes => { this.bar = bar; this.held--; return nodes; };
      let open = this.list[this.at++].c;
      if (open === '├') { const c = this.peek(); if (c === ' ') { open = ''; this.at++; } else if (/[([{⟨⌊⌈⟦\])}⟩⌋⌉⟧|‖]/.test(c || '')) { open = c; this.at++; } else open = ''; }
      // (_6^14)C: an index and a power before their letter.
      if (open === '(' && /[_^]/.test(this.peek() || '')) {
        const parts = {};
        for (let mark = this.peek(); /[_^]/.test(mark || '') && !(mark in parts); mark = this.peek()) { this.at++; parts[mark] = this.argument(mark === '_' ? '^' : '_'); }
        this.take(')');
        return back([el('sPre', [el('sub', parts._), el('sup', parts['^']), el('e', this.atom() || [])])]);
      }
      const cells = [];
      let sep = '';
      do { cells.push(this.row(sep || '│∣')); if (!sep && /[│∣]/.test(this.peek() || '')) sep = this.peek(); } while (sep && this.take(sep));
      let close = this.list[this.at++]?.c || '';
      if (close === '┤') { const c = this.peek(); if (/[([{⟨⌊⌈⟦\])}⟩⌋⌉⟧|‖]/.test(c || '')) { close = c; this.at++; } else close = ''; }
      const how = open === '(' && close === ')' ? undefined : { begChr: open, endChr: close };
      return back([el('d', cells.map(c => el('e', c)), how)]);
    }
  }

  // The parts of a row (see Equation.parts) as the elements they stand for, or null when they are too many to be typed.
  window.ReadLinear = parts => {
    const reader = new Reader(parts.filter(p => p.line === undefined && !p.align));
    if (reader.list.length > 4000 || parts.some(p => p.line !== undefined || p.align)) return null;
    return reader.row();
  };
})();
