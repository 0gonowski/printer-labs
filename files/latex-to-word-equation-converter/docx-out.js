// HTML (the clean form from normalize.js) -> .docx with the vendored "docx" library.
// Equations are written as native Word equations (OMML) through ImportedXmlComponent; one that cannot be
// converted is kept as its LaTeX source in a monospace run and counted, never dropped. Pictures are embedded with
// the bytes the dialog loaded (opts.images), scaled to fit the text width and the page.
(() => {
  const DS = self.DocShift = self.DocShift || {};
  const D = self.docx;

  const MONO = 'Consolas';
  const PAGE = { a4: { width: 11906, height: 16838 }, letter: { width: 12240, height: 15840 } };
  const MM = 56.6929; // twips per millimetre
  const HEADINGS = { h1: 'HEADING_1', h2: 'HEADING_2', h3: 'HEADING_3', h4: 'HEADING_4', h5: 'HEADING_5', h6: 'HEADING_6' };
  const LARGER = { h1: 1.6, h2: 1.4, h3: 1.2 }; // headings against the text
  const CELL_SIDES = 200; // the empty room at both sides of a table cell, together
  const WIDE = /[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]/;
  const BLOCK = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'pre', 'blockquote', 'table', 'hr', 'li',
    'thead', 'tbody', 'tr', 'div']);
  const LIST_INDENT = 720, MARK = 360; // MARK: the room a list's bullet or number takes
  const QUOTE_INDENT = 260;            // from the bar of a quote to its text
  // Clean HTML (see normalize.js) parsed in an inert template.
  const parse = html => { const t = document.createElement('template'); t.innerHTML = html; return t.content; };
  const NUM_FORMATS = ['DECIMAL', 'LOWER_LETTER', 'LOWER_ROMAN'];
  const BULLETS = ['●', '○', '■'];

  // The library's XML importer drops text that is only white space, and the spaces of a formula are exactly that
  // (the gap after "sin", the thin space before "dx", a \quad between two formulas). They pass through the importer
  // as private-use characters and are put back afterwards.
  const SPACES = [' ', '\u00a0', '\u2002', '\u2003', '\u2004', '\u2005', '\u2006', '\u2009', '\u200a', '\u205f'];
  const hideSpaces = xml => xml.replace(/(<m:t[^>]*>)([^<]+)(<\/m:t>)/g, (all, open, text, close) => (text.trim() ? all
    : open + [...text].map(c => String.fromCharCode(0xe000 + Math.max(0, SPACES.indexOf(c)))).join('') + close));
  function restoreSpaces(component) {
    component.root.forEach((child, i) => {
      if (typeof child === 'string') component.root[i] = child.replace(/[\ue000-\ue00f]/g, c => SPACES[c.charCodeAt(0) - 0xe000]);
      else if (child && Array.isArray(child.root)) restoreSpaces(child);
    });
    return component;
  }

  // XML has no place for control characters (the colour codes of a terminal, say) or for half of an emoji, and Word
  // refuses a file that has one. They are left out of every text; pictures and maps pass as they are.
  const UNWRITABLE = /[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
  function writable(v) {
    if (typeof v === 'string') return v.replace(UNWRITABLE, '');
    if (Array.isArray(v)) return v.map(writable);
    if (v && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, writable(x)]));
    return v;
  }

  // The fonts to choose from have no Chinese, Japanese or Korean letters. Word would take them from whatever it finds: Chinese
  // from a Japanese font, titles without bold, two fonts in one line. So they get the font that Windows itself uses for the
  // language of the text, one with serifs if the rest has them, and Word is told the language, for its rules of breaking lines.
  const EAST_ASIAN = {
    'ja-JP': ['Yu Gothic', 'Yu Mincho'], 'ko-KR': ['Malgun Gothic', 'Batang'],
    'zh-TW': ['Microsoft JhengHei', 'PMingLiU'], 'zh-CN': ['Microsoft YaHei', 'SimSun'],
  };
  const WITH_SERIFS = /^(?:Cambria|Georgia|Times New Roman)$/;
  // Signs that Chinese and Japanese share with Latin letters but draw as wide as a letter of their own: “ ” —— …… ※ ①. Not
  // the one in "don’t".
  const WIDE_SIGNS = /((?:[·—―‘“”‥…※①-⓿■-☆]|(?<![a-z])’|’(?![a-z]))+)/i;

  // Neither letters nor Roman numbers have a 0, so a list that begins there has figures on every level.
  function listLevels(ordered, start = 1) {
    return Array.from({ length: 9 }, (_, l) => ({
      level: l,
      format: ordered ? D.LevelFormat[start ? NUM_FORMATS[l % 3] : 'DECIMAL'] : D.LevelFormat.BULLET,
      text: ordered ? `%${l + 1}.` : BULLETS[l % 3],
      start: ordered ? start : 1,
      alignment: D.AlignmentType.LEFT,
      style: { paragraph: { indent: { left: LIST_INDENT * (l + 1), hanging: MARK } } },
    }));
  }

  class Writer {
    constructor(opts) {
      this.opts = opts;
      this.equations = 0;
      this.fallbacks = 0;
      this.pictures = 0;
      this.indent = 0;      // twips taken by the current list or quote indent
      this.cellWidth = 0;   // twips of the table cell being written, 0 outside tables
      this.instance = 0;
      this.textSize = this.bodySize = Math.round((opts.style?.size || 11) * 2); // half points
      this.numbering = new Map([['ds-bullet', listLevels(false)], ['ds-num', listLevels(true)]]);
      const page = PAGE[opts.pageSize] || PAGE.a4;
      const m = opts.style?.margins;
      this.margin = m ? { top: m.top * MM, right: m.right * MM, bottom: m.bottom * MM, left: m.left * MM } : { top: 1440, right: 1440, bottom: 1440, left: 1440 };
      for (const k in this.margin) this.margin[k] = Math.round(this.margin[k]);
      this.page = page;
      this.contentWidth = page.width - this.margin.left - this.margin.right;
    }

    numRef(start) {
      if (start === 1) return 'ds-num';
      const ref = 'ds-num-' + start;
      if (!this.numbering.has(ref)) this.numbering.set(ref, listLevels(true, start));
      return ref;
    }

    // ---- equations ----------------------------------------------------------------------------------------
    // side: of an inline formula that is the only thing in its paragraph (a table cell, say) or in its line. Word would
    // centre it as a display equation, so it is written as an equation paragraph on that side instead.
    math(latex, display, side) {
      try {
        const comp = this.equation(DS.math.latexToOmml(latex, display, this.opts.forGoogleDocs, display || side ? 0 : this.textSize), side);
        this.equations++;
        return comp;
      } catch {
        this.fallbacks++;
        return new D.TextRun({ text: latex, font: MONO, size: 19 });
      }
    }

    equation(omml, align) {
      const xml = align ? `<m:oMathPara><m:oMathParaPr><m:jc m:val="${align}"/></m:oMathParaPr>${omml}</m:oMathPara>` : omml;
      return restoreSpaces(D.ImportedXmlComponent.fromXmlString(hideSpaces(xml)));
    }

    // An array with horizontal lines (a truth table, a written addition) as a table with an equation in each cell and
    // the same lines, or null for any other formula.
    linedArray(latex) {
      let rows;
      try { rows = DS.math.linedArray(latex, this.opts.forGoogleDocs); } catch { return null; }
      if (!rows) return null;
      this.equations++;
      const none = { style: D.BorderStyle.NONE, size: 0, color: 'auto' }, line = { style: D.BorderStyle.SINGLE, size: 6, color: '000000' };
      const sides = (keys, on) => Object.fromEntries(keys.map(side => [side, on.includes(side) ? line : none]));
      return new D.Table({
        alignment: D.AlignmentType.CENTER, layout: D.TableLayoutType.AUTOFIT, width: { size: 0, type: D.WidthType.AUTO },
        borders: sides(['top', 'bottom', 'left', 'right', 'insideHorizontal', 'insideVertical'], []),
        rows: rows.map(cells => new D.TableRow({
          cantSplit: true,
          children: cells.map(c => new D.TableCell({
            borders: sides(['top', 'bottom', 'left', 'right'], c.lines),
            margins: { top: 40, bottom: 40, left: 120, right: 120 },
            children: [new D.Paragraph({ spacing: { after: 0 }, children: c.omml ? [this.equation(c.omml, c.align)] : [] })],
          })),
        })),
      });
    }

    // For Google Docs: the lines of a formula as the contents of a paragraph each, a number behind its line as text, or
    // null for a formula of one line.
    equationLines(latex) {
      let lines;
      try { lines = DS.math.equationLines(latex); } catch { return null; }
      if (!lines) return null;
      this.equations++;
      return lines.map(({ omml, number }) => (number ? [this.equation(omml), new D.TextRun(`\u2003${number}`)] : [this.equation(`<m:oMathPara>${omml}</m:oMathPara>`)]));
    }

    // ---- inline content -------------------------------------------------------------------------------------
    // Collects runs as plain segments first so that whitespace can be trimmed and paragraphs split at display math.
    segments(node, fmt, out) {
      for (const n of node.childNodes) {
        if (n.nodeType === 3) { out.push({ t: 'text', text: DS.formats.oneSpace(n.nodeValue), fmt }); continue; }
        if (n.nodeType !== 1) continue;
        const tag = n.localName;
        if (tag === 'span' && n.hasAttribute('data-latex')) {
          out.push({ t: n.getAttribute('data-display') === 'block' ? 'block' : 'math', latex: n.getAttribute('data-latex') });
          continue;
        }
        if (tag === 'br') { out.push({ t: 'br' }); continue; }
        if (tag === 'img') { out.push({ t: 'img', src: n.getAttribute('src'), alt: n.getAttribute('alt') || '' }); continue; }
        const f = { ...fmt };
        if (tag === 'strong' || tag === 'th') f.bold = true;
        else if (tag === 'em') f.italics = true;
        else if (tag === 'del') f.strike = true;
        else if (tag === 'code') f.code = true;
        else if (tag === 'sup') f.sup = true;
        else if (tag === 'sub') f.sub = true;
        else if (tag === 'a' && n.getAttribute('href')) f.link = n.getAttribute('href');
        this.segments(n, f, out);
      }
      return out;
    }

    // Word asks every piece of a text which way it is written. rtl: its paragraph goes from right to left. wide: it is in
    // Chinese or Japanese, and Word asks of the signs above whether they are, too.
    runs(text, fmt, brk, rtl, wide) {
      const cut = ([piece, right]) => (wide && !right ? piece.split(WIDE_SIGNS).map((part, i) => [part, false, i % 2]).filter(([part]) => part) : [[piece, right]]);
      const pieces = fmt.code ? [[text, false]] : DS.formats.pieces(text, !!rtl).flatMap(cut);
      return pieces.map(([piece, right, sign], i) => new D.TextRun({
        text: piece, break: i ? 0 : brk || 0, rightToLeft: right || undefined, font: sign ? { hint: 'eastAsia' } : undefined,
        bold: fmt.bold || undefined, italics: fmt.italics || undefined, strike: fmt.strike || undefined,
        superScript: fmt.sup || undefined, subScript: fmt.sub || undefined,
        style: fmt.link ? 'Hyperlink' : fmt.code ? 'DSInlineCode' : undefined,
      }));
    }

    hasWideSigns(text) { return /^(?:ja|zh)/.test(this.language) && DS.formats.isEastAsian(text); }

    // Segments -> one or more paragraphs (display math always gets a paragraph of its own).
    paragraphs(segs, props, out) {
      const lines = [[]];
      for (const s of segs) {
        if (s.t === 'block') lines.push(s, []);
        else lines[lines.length - 1].push(s);
      }
      let first = true;
      const paraProps = () => {
        const p = first ? props.first() : props.rest();
        first = false;
        // A table has no space under it in Word; headings bring their own. In a cell the space goes between paragraphs.
        if (props.cell) return { ...p, spacing: { before: out.length ? 80 : 0, after: 0 } };
        return out[out.length - 1] instanceof D.Table && !p.heading ? { ...p, spacing: { before: 160 } } : p;
      };
      // Beside a formula with a line to itself Word draws the bar of a quote as if the text was not indented.
      const formulaProps = () => {
        const p = paraProps();
        const [[side, bar]] = Object.entries(p.border || { none: null });
        return { ...p, alignment: D.AlignmentType.CENTER, ...(bar && { border: { [side]: { ...bar, space: 0 } } }) };
      };
      const takeNumber = () => { if (first && props.keepEmpty) out.push(new D.Paragraph({ ...paraProps(), children: [] })); };
      for (const line of lines) {
        if (!Array.isArray(line)) {
          const table = this.linedArray(line.latex);
          if (table) { takeNumber(); this.addTable(table, out); continue; }
          const steps = this.opts.forGoogleDocs && this.equationLines(line.latex);
          if (steps) { for (const children of steps) out.push(new D.Paragraph({ ...formulaProps(), children })); continue; }
          out.push(new D.Paragraph({ ...formulaProps(), children: [this.math(line.latex, true)] }));
          continue;
        }
        const children = this.inlineChildren(line, props.side, props.rtl);
        if (children.length) out.push(new D.Paragraph({ ...paraProps(), children }));
      }
      takeNumber();
    }

    inlineChildren(segs, side, rtl) {
      // trim whitespace and line breaks at the start and end of the paragraph, and whitespace around line breaks
      let s = segs.map(x => ({ ...x }));
      const blank = x => x && (x.t === 'br' || (x.t === 'text' && !x.text.trim()));
      while (blank(s[0])) s.shift();
      while (blank(s[s.length - 1])) s.pop();
      for (let i = 0; i < s.length; i++) {
        if (s[i].t !== 'text') continue;
        const prev = s[i - 1], next = s[i + 1];
        if (!prev || prev.t === 'br' || (prev.t === 'text' && /\s$/.test(prev.text))) s[i].text = s[i].text.replace(/^[^\S\u3000]+/, '');
        if (!next || next.t === 'br') s[i].text = s[i].text.replace(/\s+$/, '');
      }
      s = s.filter(x => x.t !== 'text' || x.text);
      const out = [];
      // Word centres a formula that has a line to itself, too. Google Docs does not. In a quote (no side) a character
      // that does not show keeps such a formula a part of the text, and with it the bar of the quote in its place.
      const ends = x => !x || (x.t === 'br' && !this.opts.forGoogleDocs);
      const wide = this.hasWideSigns(s.map(x => (x.t === 'text' ? x.text : '')).join(''));
      let brk = 0;
      let link = null;
      const flushLink = () => { if (link) { out.push(new D.ExternalHyperlink({ link: link.href, children: link.runs })); link = null; } };
      for (const [i, x] of s.entries()) {
        if (x.t === 'br') { brk = Math.min(brk + 1, 2); continue; }
        if (x.t !== 'text') {
          flushLink();
          if (brk) { out.push(new D.TextRun({ text: '', break: brk })); brk = 0; }
          const alone = x.t === 'math' && ends(s[i - 1]) && ends(s[i + 1]);
          out.push(x.t === 'math' ? this.math(x.latex, false, alone && side) : this.image(x));
          if (alone && !side) out.push(new D.TextRun('\u200b'));
          continue;
        }
        const r = this.runs(x.text, x.fmt, brk, rtl, wide);
        brk = 0;
        if (x.fmt.link) {
          if (link && link.href !== x.fmt.link) flushLink();
          link = link || { href: x.fmt.link, runs: [] };
          link.runs.push(...r);
        } else { flushLink(); out.push(...r); }
      }
      flushLink();
      return out;
    }

    // ---- pictures -----------------------------------------------------------------------------------------------
    // Natural size at 96 dpi (one pixel is 15 twips), made smaller to fit the width left beside any indent and
    // 60% of the text height, so it shares its page with the turn label and text around it. A picture the dialog
    // could not load never gets here (it left a note instead).
    image(seg) {
      const rec = this.opts.images && this.opts.images.get(seg.src);
      if (!rec || !rec.data) return new D.TextRun({ text: seg.alt ? `[${seg.alt}]` : '', italics: true });
      const maxW = Math.max(60, ((this.cellWidth || this.contentWidth) - this.indent) / 15);
      const maxH = (this.page.height - this.margin.top - this.margin.bottom) / 15 * 0.6;
      const k = Math.min(1, maxW / rec.width, maxH / rec.height);
      this.pictures++;
      return new D.ImageRun({
        type: rec.type, data: rec.data,
        transformation: { width: Math.max(1, Math.floor(rec.width * k)), height: Math.max(1, Math.floor(rec.height * k)) },
        altText: { name: 'Picture ' + this.pictures, title: seg.alt || '', description: seg.alt || '' },
      });
    }

    // ---- blocks -------------------------------------------------------------------------------------------------
    // ctx: { quote, around, level, bullet, align, cell } — quote says how many quotes the block is in, around how many
    // lists the outermost of them is in, bullet is the numbering a list item's first paragraph still has to take, align
    // the side of a table column, cell that it is in a table, rtl that it is written from right to left. In such a
    // paragraph Word takes left for right in an indent and an alignment, but not in a border or beside a formula.
    // Where the text of a block starts. The lists inside a quote go in less, so that its bar can stay in place: Word
    // draws it at most 31 points from the text.
    left(ctx) {
      const lists = ctx.level >= 0 ? ctx.level + 1 : 0;
      return ctx.quote ? LIST_INDENT * ctx.around + QUOTE_INDENT * ctx.quote + MARK * (lists - ctx.around) : LIST_INDENT * lists;
    }

    // The number of a list item that begins with a quote stands left of where the bar would be: the bar then goes before it.
    bar(ctx, start) {
      const at = LIST_INDENT * ctx.around + QUOTE_INDENT * (ctx.quote - 1);
      return { [ctx.rtl ? 'right' : 'left']: { style: D.BorderStyle.SINGLE, size: 18, color: 'CBD5E1', space: Math.max(0, Math.min(31, Math.round((start - at) / 20))) } };
    }

    baseProps(ctx) {
      const p = {}, left = this.left(ctx);
      if (ctx.quote) {
        p.style = 'DSQuote';
        p.indent = { left };
        p.border = this.bar(ctx, left);
      } else if (ctx.level >= 0) p.indent = { left };
      else if (ctx.align === 'center') p.alignment = D.AlignmentType.CENTER;
      else if (ctx.align && !ctx.rtl) p.alignment = D.AlignmentType.RIGHT;
      if (ctx.rtl) p.bidirectional = true;
      return p;
    }

    propsFor(ctx, extra = {}) {
      return {
        first: () => {
          const p = { ...this.baseProps(ctx), ...extra };
          if (ctx.bullet && !ctx.bullet.used) {
            ctx.bullet.used = true;
            delete p.indent;
            if (ctx.quote) { p.indent = { left: this.left(ctx), hanging: MARK }; p.border = this.bar(ctx, this.left(ctx) - MARK); }
            p.numbering = { reference: ctx.bullet.reference, level: ctx.level, instance: ctx.bullet.instance };
          }
          return p;
        },
        rest: () => ({ ...this.baseProps(ctx), ...extra }),
        keepEmpty: !!(ctx.bullet && !ctx.bullet.used),
        side: !ctx.quote && ((!(ctx.level >= 0) && ctx.align) || (ctx.rtl ? 'right' : 'left')),
        cell: ctx.cell, rtl: ctx.rtl,
      };
    }

    blocks(container, ctx, out) {
      const outer = this.indent;
      this.indent = this.left(ctx);
      let pending = [];
      const flush = () => {
        if (!pending.length) return;
        const segs = [];
        for (const n of pending) {
          if (n.nodeType === 3) segs.push({ t: 'text', text: DS.formats.oneSpace(n.nodeValue), fmt: ctx.fmt || {} });
          else this.segments({ childNodes: [n] }, ctx.fmt || {}, segs);
        }
        pending = [];
        if (segs.some(s => s.t !== 'text' || s.text.trim())) this.paragraphs(segs, this.propsFor(ctx), out);
      };
      for (const n of container.childNodes) {
        if (n.nodeType === 1 && BLOCK.has(n.localName)) { flush(); this.block(n, ctx, out); }
        else if (n.nodeType === 1 || n.nodeType === 3) pending.push(n);
      }
      flush();
      if (ctx.ownsBullet) this.ownLine(ctx, out);
      this.indent = outer;
    }

    // The number of a list item that begins with a table, a rule or another list stands in a line of its own above it.
    ownLine(ctx, out) {
      if (ctx.bullet && !ctx.bullet.used) this.paragraphs([], this.propsFor(ctx), out);
    }

    block(n, ctx, out) {
      const tag = n.localName;
      if (n.hasAttribute('dir')) ctx = { ...ctx, rtl: n.getAttribute('dir') === 'rtl' };
      if (HEADINGS[tag]) {
        this.textSize = Math.round(this.bodySize * (LARGER[tag] || 1));
        this.paragraphs(this.segments(n, ctx.fmt || {}, []), this.propsFor(ctx, { heading: D.HeadingLevel[HEADINGS[tag]] }), out);
        this.textSize = this.bodySize;
      } else if (tag === 'p') {
        // The title of a document made in the chat stands under a rule, and neither is left behind at the foot of a page.
        const title = n.previousElementSibling?.localName === 'hr' && n.childNodes.length === 1 && n.firstChild.localName === 'strong';
        this.paragraphs(this.segments(n, ctx.fmt || {}, []), this.propsFor(ctx, title ? { keepNext: true } : {}), out);
      } else if (tag === 'ul' || tag === 'ol') {
        this.ownLine(ctx, out);
        this.list(n, ctx, out);
      } else if (tag === 'li') {
        this.blocks(n, ctx, out);
      } else if (tag === 'pre') {
        this.code(n, ctx, out);
      } else if (tag === 'blockquote') {
        this.blocks(n, { ...ctx, quote: (ctx.quote || 0) + 1, around: ctx.quote ? ctx.around : (ctx.level ?? -1) + 1 }, out);
      } else if (tag === 'table') {
        this.ownLine(ctx, out);
        this.addTable(this.table(n), out);
      } else if (tag === 'hr') {
        this.ownLine(ctx, out);
        out.push(new D.Paragraph({ children: [], keepNext: !!n.nextElementSibling || undefined, border: { bottom: { style: D.BorderStyle.SINGLE, size: 6, color: 'BFBFBF', space: 1 } } }));
      } else {
        this.blocks(n, ctx, out);
      }
    }

    list(n, ctx, out) {
      const ordered = n.localName === 'ol';
      const level = Math.min((ctx.level ?? -1) + 1, 8);
      const reference = ordered ? this.numRef(Number(n.getAttribute('start') ?? 1)) : 'ds-bullet';
      const instance = ++this.instance;
      for (const li of n.children) {
        if (li.localName !== 'li') continue;
        // A task item in a bulleted list shows only its box (☑/☐), where the text of the other items starts.
        const bullet = ordered || !li.hasAttribute('data-task') ? { reference, instance, used: false } : null;
        this.blocks(li, { ...ctx, level, bullet, ownsBullet: true }, out);
      }
    }

    code(pre, ctx, out) {
      const text = pre.textContent.replace(/\r\n?/g, '\n').replace(/\n$/, '');
      const children = [];
      text.split('\n').forEach((line, i) => {
        const parts = line.split('\t');
        const kids = [];
        parts.forEach((p, k) => { if (k) kids.push(new D.Tab()); if (p) kids.push(p); });
        children.push(new D.TextRun({ children: kids.length ? kids : [''], break: i ? 1 : 0 }));
      });
      const p = this.propsFor({ ...ctx, rtl: false }).first();
      delete p.style; delete p.border;
      // The frame and the shade go 4 points beyond the text; with this they end where the paragraphs do.
      if (!p.numbering) p.indent = { left: (p.indent?.left || 0) + 80, right: 80 };
      // Word draws one frame around two pieces of code that touch, so a line of one point goes between them.
      if (this.lastCode && out[out.length - 1] === this.lastCode) out.push(new D.Paragraph({ children: [], spacing: { before: 0, after: 0, line: 20, lineRule: D.LineRuleType.EXACT } }));
      out.push(this.lastCode = new D.Paragraph({
        ...p, style: 'DSCode', children,
        shading: { type: D.ShadingType.CLEAR, color: 'auto', fill: 'F3F4F6' },
        border: ['top', 'bottom', 'left', 'right'].reduce((b, k) => (b[k] = { style: D.BorderStyle.SINGLE, size: 4, color: 'E5E7EB', space: 4 }, b), {}),
      }));
    }

    // Word makes one table of two that touch, so a paragraph goes between them.
    addTable(table, out) {
      if (out[out.length - 1] instanceof D.Table) out.push(new D.Paragraph({ children: [], spacing: { after: 0 } }));
      out.push(table);
    }

    table(t) {
      const rows = [...t.querySelectorAll(':scope > tr, :scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr')];
      const cellsOf = r => [...r.children].filter(c => /^t[hd]$/.test(c.localName));
      const cols = Math.max(1, ...rows.map(r => cellsOf(r).length));
      const widths = this.columnWidths(rows.map(cellsOf), cols), rtl = t.getAttribute('dir') === 'rtl';
      const border = { style: D.BorderStyle.SINGLE, size: 4, color: 'BFBFBF' };
      const borders = { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border };
      const trs = rows.map(r => {
        const header = r.parentElement.localName === 'thead' || [...r.children].every(c => c.localName === 'th');
        const shading = header ? { type: D.ShadingType.CLEAR, color: 'auto', fill: 'F2F4F7' } : undefined;
        const cells = cellsOf(r).map((c, i) => {
          const out = [];
          this.cellWidth = widths[i] - CELL_SIDES;
          this.blocks(c, { level: -1, fmt: header ? { bold: true } : {}, align: c.getAttribute('align'), cell: true, rtl: rtl && c.getAttribute('dir') !== 'ltr' }, out);
          this.cellWidth = 0;
          return new D.TableCell({
            children: out.length ? out : [new D.Paragraph({ children: [], spacing: { after: 0 } })],
            width: { size: widths[i], type: D.WidthType.DXA }, shading,
            margins: { top: 80, bottom: 80, left: CELL_SIDES / 2, right: CELL_SIDES / 2 },
            verticalAlign: this.eastAsian ? D.VerticalAlignTable.CENTER : undefined, // a number's line is lower than one in these letters
          });
        });
        while (cells.length < cols) cells.push(new D.TableCell({ children: [new D.Paragraph({ children: [], spacing: { after: 0 } })], width: { size: widths[cells.length], type: D.WidthType.DXA }, shading }));
        return new D.TableRow({ children: cells, tableHeader: header || undefined, cantSplit: true });
      });
      return new D.Table({ rows: trs, width: { size: this.contentWidth, type: D.WidthType.DXA }, columnWidths: widths, borders, visuallyRightToLeft: rtl || undefined });
    }

    // The columns share the width of the page as they do in the chat: each gets the room of its longest word, and the rest
    // is divided by how much the columns hold. Measured in letters of average width; Chinese ones are twice as wide.
    columnWidths(rows, cols) {
      const letters = text => [...text].reduce((n, c) => n + (WIDE.test(c) ? 2 : 1), 0);
      const drawn = latex => latex.replace(/\\(?:left|right|big|Big|text|math[a-z]+|operatorname|[,;:! ])/g, '').replace(/\\[a-zA-Z]+/g, 'x').replace(/[\s{}^_&\\]/g, '').length + 1;
      const columns = Array.from({ length: cols }, () => ({ word: 1, longest: 0, sum: 0, count: 0 }));
      for (const cells of rows) cells.forEach((cell, i) => {
        let line = 0, longest = 0;
        for (const s of this.segments(cell, {}, [])) {
          if (s.t === 'br') { longest = Math.max(longest, line); line = 0; continue; }
          const words = s.t === 'text' ? s.text.split(/\s+/).map(w => (WIDE.test(w) ? 2 : letters(w))) : [s.t === 'img' ? 12 : drawn(s.latex)];
          columns[i].word = Math.max(columns[i].word, ...words);
          line += s.t === 'text' ? letters(s.text) : s.t === 'img' ? 40 : words[0];
        }
        longest = Math.max(longest, line);
        const c = columns[i];
        c.longest = Math.max(c.longest, longest); c.sum += longest; c.count++;
      });
      const letter = this.bodySize * 5.5; // twips: a little more than half the size of the text
      const need = columns.map(c => Math.min(c.word, 24) * letter + CELL_SIDES);
      // Between the average and the longest text, in steps, so that columns of short numbers come out alike.
      const wish = columns.map((c, i) => Math.max(need[i], Math.ceil(Math.min(60, (c.longest + c.sum / (c.count || 1)) / 2) / 6) * 6 * letter + CELL_SIDES));
      const total = list => list.reduce((a, b) => a + b, 0), all = this.contentWidth, spare = all - total(need);
      const share = spare <= 0 ? need.map(n => n * all / total(need))
        : total(wish) <= all ? wish.map(w => w * all / total(wish))
          : need.map((n, i) => n + spare * (wish[i] - n) / (total(wish) - total(need)));
      const widths = share.map(Math.floor);
      widths[cols - 1] += all - total(widths);
      return widths;
    }

    // ---- document -----------------------------------------------------------------------------------------------
    build(conv) {
      const o = this.opts;
      const { language, mainly } = o.forGoogleDocs ? {} : DS.formats.eastAsian(conv);
      this.language = language;
      this.eastAsian = mainly;
      const children = [];
      const line = (text, props, rtl = DS.formats.isRightToLeft(text)) => new D.Paragraph({ ...props, bidirectional: rtl || undefined, children: this.runs(text, {}, 0, rtl, this.hasWideSigns(text)) });
      const message = html => { const root = parse(html); return { root, rtl: DS.formats.direct(root) }; };
      if (o.includeTitle) {
        children.push(line(conv.title, { heading: D.HeadingLevel.TITLE }));
        if (conv.dateText) children.push(line(conv.dateText, { style: 'DSMeta' }, DS.formats.isRightToLeft(conv.title)));
      }
      for (const m of conv.messages) {
        const { root, rtl } = message(m.html);
        if (o.labels) children.push(line(m.role === 'user' ? conv.names.user : conv.names.assistant, { style: 'DSLabel' }, rtl));
        else if (children.length) children.push(new D.Paragraph({ children: [], spacing: { after: 0 } }));
        this.blocks(root, { level: -1, rtl }, children);
      }
      // Pasted text and files, in full, on pages of their own after the conversation.
      if (conv.appendix) {
        children.push(new D.Paragraph({ children: [], pageBreakBefore: true, spacing: { after: 0 } }));
        const { root, rtl } = message(conv.appendix);
        this.blocks(root, { level: -1, rtl }, children);
      }

      const latin = o.style?.font || 'Calibri', size = this.bodySize;
      const fonts = own => (this.language ? { ascii: own, hAnsi: own, cs: own, eastAsia: EAST_ASIAN[this.language][+WITH_SERIFS.test(latin)] } : own);
      const font = fonts(latin), mono = fonts(MONO);
      const head = { font, color: '1F2937', bold: true };
      // A heading never ends a page on its own: it stays with the paragraph after it.
      const keep = { keepNext: true, keepLines: true };
      const section = {
        properties: { page: { size: { width: this.page.width, height: this.page.height }, margin: this.margin } },
        children,
      };
      if (o.style?.header) {
        section.headers = { default: new D.Header({ children: [new D.Paragraph({ alignment: D.AlignmentType.RIGHT, children: [new D.TextRun({ text: o.style.header, color: '64748B', size: 18 })] })] }) };
      }
      if (o.style?.footer) {
        section.footers = { default: new D.Footer({ children: [new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: [
          new D.TextRun({ text: o.style.footer + '  ·  ', color: '64748B', size: 18 }),
          new D.TextRun({ children: [D.PageNumber.CURRENT], color: '64748B', size: 18 }),
        ] })] }) };
      }
      return new D.Document({
        creator: 'DocShift', title: conv.title,
        styles: {
          default: {
            // Word sets the lines of East Asian fonts far apart by itself.
            document: { run: { font, size, language: this.language ? { eastAsia: this.language } : undefined }, paragraph: { spacing: { after: 120, line: this.eastAsian ? 240 : 276 } } },
            title: { run: { font, size: 44, bold: true, color: '0F172A' }, paragraph: { spacing: { after: 60 } } },
            heading1: { run: { ...head, size: Math.round(size * LARGER.h1) }, paragraph: { ...keep, spacing: { before: 320, after: 120 } } },
            heading2: { run: { ...head, size: Math.round(size * LARGER.h2) }, paragraph: { ...keep, spacing: { before: 280, after: 100 } } },
            heading3: { run: { ...head, size: Math.round(size * LARGER.h3) }, paragraph: { ...keep, spacing: { before: 240, after: 80 } } },
            heading4: { run: { ...head, size }, paragraph: { ...keep, spacing: { before: 200, after: 60 } } },
            heading5: { run: { ...head, size }, paragraph: keep }, heading6: { run: { ...head, size, italics: true }, paragraph: keep },
          },
          paragraphStyles: [
            { id: 'DSCode', name: 'DocShift Code', basedOn: 'Normal', run: { font: mono, size: 19 }, paragraph: { spacing: { before: 120, after: 160, line: 240 } } },
            { id: 'DSQuote', name: 'DocShift Quote', basedOn: 'Normal', run: { color: '475569' } },
            { id: 'DSLabel', name: 'DocShift Turn Label', basedOn: 'Normal', next: 'Normal', run: { bold: true, color: '2563EB', size: Math.max(16, size - 2) }, paragraph: { keepNext: true, spacing: { before: 320, after: 80 } } },
            { id: 'DSMeta', name: 'DocShift Date', basedOn: 'Normal', run: { color: '64748B', size: Math.max(16, size - 2) }, paragraph: { spacing: { after: 240 } } },
          ],
          characterStyles: [
            { id: 'DSInlineCode', name: 'DocShift Inline Code', basedOn: 'DefaultParagraphFont', run: { font: mono, size: Math.max(16, size - 3), shading: { type: D.ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' } } },
          ],
        },
        numbering: { config: [...this.numbering].map(([reference, levels]) => ({ reference, levels })) },
        sections: [section],
      });
    }
  }

  // conv: { title, dateText, names: { user, assistant }, messages: [{ role, html }], appendix: html or null }
  // opts: { includeTitle, labels, pageSize: 'a4'|'letter', style: null | { font, size, margins, header, footer },
  //         images: Map(src -> { data, type, width, height }),
  //         forGoogleDocs: true writes the equations in forms Google Docs can read }
  async function toDocx(source, opts) {
    const conv = writable(source);
    const w = new Writer(writable(opts));
    const doc = w.build(conv);
    const blob = await D.Packer.toBlob(doc);
    return { blob, equations: w.equations, fallbacks: w.fallbacks, pictures: w.pictures };
  }

  // The text of an element as pieces with their formatting, for word-paste.js too.
  DS.docx = { toDocx, segments: node => Writer.prototype.segments(node, {}, []) };
})();
