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
  const BLOCK = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'pre', 'blockquote', 'table', 'hr', 'li',
    'thead', 'tbody', 'tr', 'div']);
  const LIST_INDENT = 720;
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

  function listLevels(ordered, start = 1) {
    return Array.from({ length: 9 }, (_, l) => ({
      level: l,
      format: ordered ? D.LevelFormat[NUM_FORMATS[l % 3]] : D.LevelFormat.BULLET,
      text: ordered ? `%${l + 1}.` : BULLETS[l % 3],
      start: ordered ? start : 1,
      alignment: D.AlignmentType.LEFT,
      style: { paragraph: { indent: { left: LIST_INDENT * (l + 1), hanging: 360 } } },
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
    // alone: an inline formula that is the only thing in its paragraph (a table cell, say). Word would centre it
    // as a display equation, so it is written as an equation paragraph aligned left instead.
    math(latex, display, alone) {
      try {
        const comp = this.equation(DS.math.latexToOmml(latex, display, this.opts.forGoogleDocs), alone && 'left');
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
        if (n.nodeType === 3) { out.push({ t: 'text', text: n.nodeValue.replace(/\s+/g, ' '), fmt }); continue; }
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

    run(text, fmt, brk) {
      return new D.TextRun({
        text, break: brk ? 1 : 0,
        bold: fmt.bold || undefined, italics: fmt.italics || undefined, strike: fmt.strike || undefined,
        superScript: fmt.sup || undefined, subScript: fmt.sub || undefined,
        style: fmt.link ? 'Hyperlink' : fmt.code ? 'DSInlineCode' : undefined,
      });
    }

    // Segments -> one or more paragraphs (display math always gets a paragraph of its own).
    paragraphs(segs, props, out) {
      const lines = [[]];
      for (const s of segs) {
        if (s.t === 'block') lines.push(s, []);
        else lines[lines.length - 1].push(s);
      }
      let first = true;
      const paraProps = () => { const p = first ? props.first() : props.rest(); first = false; return p; };
      for (const line of lines) {
        if (!Array.isArray(line)) {
          const table = this.linedArray(line.latex);
          if (table) { this.addTable(table, out); continue; }
          const steps = this.opts.forGoogleDocs && this.equationLines(line.latex);
          if (steps) { for (const children of steps) out.push(new D.Paragraph({ ...paraProps(), alignment: D.AlignmentType.CENTER, children })); continue; }
          out.push(new D.Paragraph({ ...paraProps(), alignment: D.AlignmentType.CENTER, children: [this.math(line.latex, true)] }));
          continue;
        }
        const children = this.inlineChildren(line);
        if (children.length) out.push(new D.Paragraph({ ...paraProps(), children }));
      }
      if (first && props.keepEmpty) out.push(new D.Paragraph({ ...paraProps(), children: [] }));
    }

    inlineChildren(segs) {
      // trim whitespace at the start and end of the paragraph and around line breaks
      const s = segs.map(x => ({ ...x }));
      for (let i = 0; i < s.length; i++) {
        if (s[i].t !== 'text') continue;
        const prev = s[i - 1], next = s[i + 1];
        if (!prev || prev.t === 'br' || (prev.t === 'text' && /\s$/.test(prev.text))) s[i].text = s[i].text.replace(/^\s+/, '');
        if (!next || next.t === 'br') s[i].text = s[i].text.replace(/\s+$/, '');
      }
      const out = [];
      const maths = s.filter(x => x.t === 'math');
      if (maths.length === 1 && s.every(x => x.t === 'math' || (x.t === 'text' && !x.text))) return [this.math(maths[0].latex, false, true)];
      let brk = false;
      let link = null;
      const flushLink = () => { if (link) { out.push(new D.ExternalHyperlink({ link: link.href, children: link.runs })); link = null; } };
      for (const x of s) {
        if (x.t === 'br') { brk = true; continue; }
        if (x.t === 'math') { flushLink(); out.push(this.math(x.latex, false)); continue; }
        if (x.t === 'img') {
          flushLink();
          if (brk) { out.push(new D.TextRun({ text: '', break: 1 })); brk = false; }
          out.push(this.image(x));
          continue;
        }
        if (!x.text && !brk) continue;
        const r = this.run(x.text, x.fmt, brk);
        brk = false;
        if (x.fmt.link) {
          if (link && link.href !== x.fmt.link) flushLink();
          link = link || { href: x.fmt.link, runs: [] };
          link.runs.push(r);
        } else { flushLink(); out.push(r); }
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
    // ctx: { quote, level, bullet, align } — bullet is the numbering a list item's first paragraph still has to take,
    // align the side of a table column.
    baseProps(ctx) {
      const p = {};
      if (ctx.quote) {
        p.style = 'DSQuote';
        p.indent = { left: 567 * ctx.quote + (ctx.level >= 0 ? LIST_INDENT * (ctx.level + 1) : 0) };
        p.border = { left: { style: D.BorderStyle.SINGLE, size: 18, color: 'CBD5E1', space: 10 } };
      } else if (ctx.level >= 0) p.indent = { left: LIST_INDENT * (ctx.level + 1) };
      else if (ctx.align) p.alignment = ctx.align === 'right' ? D.AlignmentType.RIGHT : D.AlignmentType.CENTER;
      return p;
    }

    propsFor(ctx, extra = {}) {
      return {
        first: () => {
          const p = { ...this.baseProps(ctx), ...extra };
          if (ctx.bullet && !ctx.bullet.used) {
            ctx.bullet.used = true;
            delete p.indent;
            if (ctx.quote) p.indent = { left: 567 * ctx.quote + LIST_INDENT * (ctx.level + 1), hanging: 360 };
            p.numbering = { reference: ctx.bullet.reference, level: ctx.level, instance: ctx.bullet.instance };
          }
          return p;
        },
        rest: () => ({ ...this.baseProps(ctx), ...extra }),
        keepEmpty: !!(ctx.bullet && !ctx.bullet.used),
      };
    }

    blocks(container, ctx, out) {
      const outer = this.indent;
      this.indent = (ctx.quote ? 567 * ctx.quote : 0) + (ctx.level >= 0 ? LIST_INDENT * (ctx.level + 1) : 0);
      let pending = [];
      const flush = () => {
        if (!pending.length) return;
        const segs = [];
        for (const n of pending) {
          if (n.nodeType === 3) segs.push({ t: 'text', text: n.nodeValue.replace(/\s+/g, ' '), fmt: ctx.fmt || {} });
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
      if (ctx.bullet && !ctx.bullet.used && ctx.ownsBullet) this.paragraphs([], this.propsFor(ctx), out);
      this.indent = outer;
    }

    block(n, ctx, out) {
      const tag = n.localName;
      if (HEADINGS[tag]) {
        this.paragraphs(this.segments(n, ctx.fmt || {}, []), this.propsFor(ctx, { heading: D.HeadingLevel[HEADINGS[tag]] }), out);
      } else if (tag === 'p') {
        this.paragraphs(this.segments(n, ctx.fmt || {}, []), this.propsFor(ctx), out);
      } else if (tag === 'ul' || tag === 'ol') {
        this.list(n, ctx, out);
      } else if (tag === 'li') {
        this.blocks(n, ctx, out);
      } else if (tag === 'pre') {
        this.code(n, ctx, out);
      } else if (tag === 'blockquote') {
        this.blocks(n, { ...ctx, quote: (ctx.quote || 0) + 1, bullet: ctx.bullet }, out);
      } else if (tag === 'table') {
        this.addTable(this.table(n), out);
      } else if (tag === 'hr') {
        out.push(new D.Paragraph({ children: [], border: { bottom: { style: D.BorderStyle.SINGLE, size: 6, color: 'BFBFBF', space: 1 } } }));
      } else {
        this.blocks(n, ctx, out);
      }
    }

    list(n, ctx, out) {
      const ordered = n.localName === 'ol';
      const level = Math.min((ctx.level ?? -1) + 1, 8);
      const reference = ordered ? this.numRef(parseInt(n.getAttribute('start') || '1', 10) || 1) : 'ds-bullet';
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
      const p = this.propsFor(ctx).first();
      delete p.style; delete p.border;
      out.push(new D.Paragraph({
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
      const cols = Math.max(1, ...rows.map(r => [...r.children].filter(c => /^t[hd]$/.test(c.localName)).length));
      const width = Math.floor(this.contentWidth / cols);
      const border = { style: D.BorderStyle.SINGLE, size: 4, color: 'BFBFBF' };
      const borders = { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border };
      const trs = rows.map(r => {
        const header = r.parentElement.localName === 'thead' || [...r.children].every(c => c.localName === 'th');
        const cells = [...r.children].filter(c => /^t[hd]$/.test(c.localName)).map(c => {
          const out = [];
          this.cellWidth = width - 200;
          this.blocks(c, { level: -1, fmt: header ? { bold: true } : {}, align: c.getAttribute('align') }, out);
          this.cellWidth = 0;
          return new D.TableCell({
            children: out.length ? out : [new D.Paragraph({ children: [] })],
            width: { size: width, type: D.WidthType.DXA },
            shading: header ? { type: D.ShadingType.CLEAR, color: 'auto', fill: 'F2F4F7' } : undefined,
            margins: { top: 60, bottom: 60, left: 100, right: 100 },
          });
        });
        while (cells.length < cols) cells.push(new D.TableCell({ children: [new D.Paragraph({ children: [] })], width: { size: width, type: D.WidthType.DXA } }));
        return new D.TableRow({ children: cells, tableHeader: header || undefined });
      });
      return new D.Table({ rows: trs, width: { size: width * cols, type: D.WidthType.DXA }, columnWidths: Array(cols).fill(width), borders });
    }

    // ---- document -----------------------------------------------------------------------------------------------
    build(conv) {
      const o = this.opts;
      const children = [];
      if (o.includeTitle) {
        children.push(new D.Paragraph({ heading: D.HeadingLevel.TITLE, children: [new D.TextRun(conv.title)] }));
        if (conv.dateText) children.push(new D.Paragraph({ style: 'DSMeta', children: [new D.TextRun(conv.dateText)] }));
      }
      for (const m of conv.messages) {
        if (o.labels) children.push(new D.Paragraph({ style: 'DSLabel', children: [new D.TextRun(m.role === 'user' ? conv.names.user : conv.names.assistant)] }));
        else if (children.length) children.push(new D.Paragraph({ children: [], spacing: { after: 0 } }));
        this.blocks(parse(m.html), { level: -1 }, children);
      }
      // Pasted text and files, in full, on pages of their own after the conversation.
      if (conv.appendix) {
        children.push(new D.Paragraph({ children: [], pageBreakBefore: true, spacing: { after: 0 } }));
        this.blocks(parse(conv.appendix), { level: -1 }, children);
      }

      const font = o.style?.font || 'Calibri';
      const size = Math.round((o.style?.size || 11) * 2);
      const head = { font, color: '1F2937', bold: true };
      // Chinese in code: from the same font as in the text, when the caller names one for it.
      const mono = typeof font === 'object' ? { ...font, ascii: MONO, hAnsi: MONO, cs: MONO } : MONO;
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
            document: { run: { font, size }, paragraph: { spacing: { after: 120, line: 276 } } },
            title: { run: { font, size: 44, bold: true, color: '0F172A' }, paragraph: { spacing: { after: 60 } } },
            heading1: { run: { ...head, size: Math.round(size * 1.6) }, paragraph: { ...keep, spacing: { before: 320, after: 120 } } },
            heading2: { run: { ...head, size: Math.round(size * 1.4) }, paragraph: { ...keep, spacing: { before: 280, after: 100 } } },
            heading3: { run: { ...head, size: Math.round(size * 1.2) }, paragraph: { ...keep, spacing: { before: 240, after: 80 } } },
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

  DS.docx = { toDocx };
})();
