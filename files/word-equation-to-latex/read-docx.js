/*
 * Reads a Word file (.docx) in the browser: opens the ZIP, parses the XML in an inert document and gives the text as
 * plain blocks (headings, paragraphs, list items, tables, code, equations) for write-latex.js and write-markdown.js.
 * Nothing in the file runs or loads: a picture is only bytes handed on, a linked one is left out. What cannot be read,
 * such as a MathType object, gets a place of its own in the text and is counted.
 */
(() => {
  'use strict';

  const { read: readEquation, elements, attribute } = window.ReadEquation;
  const LARGEST = 200 * 1024 * 1024; // of one part once unpacked: a small ZIP can unpack to gigabytes

  // ---- the ZIP ------------------------------------------------------------------------------------------------------------
  class Zip {
    constructor(buffer) {
      this.bytes = new Uint8Array(buffer);
      const view = this.view = new DataView(buffer);
      this.files = new Map();
      let end = this.bytes.length - 22;
      while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
      if (end < 0) throw new Error('not a zip');
      const count = view.getUint16(end + 10, true);
      for (let i = 0, p = view.getUint32(end + 16, true); i < count && view.getUint32(p, true) === 0x02014b50; i++) {
        const length = view.getUint16(p + 28, true), name = new TextDecoder().decode(this.bytes.subarray(p + 46, p + 46 + length)).replace(/\\/g, '/').replace(/^\//, '');
        this.files.set(name.toLowerCase(), { name, method: view.getUint16(p + 10, true), size: view.getUint32(p + 20, true), at: view.getUint32(p + 42, true), locked: view.getUint16(p + 8, true) & 1 });
        p += 46 + length + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
      }
    }
    has(name) { return this.files.has(name.toLowerCase()); }
    async read(name) {
      const file = this.files.get(name.toLowerCase());
      if (!file || file.locked) return null;
      const start = file.at + 30 + this.view.getUint16(file.at + 26, true) + this.view.getUint16(file.at + 28, true);
      const packed = this.bytes.subarray(start, start + file.size);
      if (file.method === 0) return packed;
      if (file.method !== 8) throw new Error('unknown compression');
      const chunks = [];
      let size = 0;
      const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > LARGEST) { reader.cancel(); throw new Error('too large'); }
        chunks.push(value);
      }
      const out = new Uint8Array(size);
      let at = 0;
      for (const chunk of chunks) { out.set(chunk, at); at += chunk.length; }
      return out;
    }
    async xml(name) {
      const bytes = await this.read(name);
      if (!bytes) return null;
      const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
      const text = new TextDecoder(wide).decode(bytes);
      if (/<!DOCTYPE/i.test(text)) throw new Error('unexpected doctype'); // no Word file has one, and it could define endless text
      const parsed = new DOMParser().parseFromString(text, 'application/xml');
      if (parsed.getElementsByTagName('parsererror').length) throw new Error('broken xml');
      return parsed.documentElement;
    }
  }

  // ---- small helpers ---------------------------------------------------------------------------------------------------------
  const child = (n, name) => (n ? elements(n).find(c => c.localName === name) : null) || null;
  const val = (n, name) => { const c = child(n, name); return c ? attribute(c, 'val') ?? '' : null; };
  const flag = (n, name) => { const v = val(n, name); return v === null ? undefined : !/^(0|false|off|none)$/.test(v); };
  const all = (n, name) => [...n.getElementsByTagNameNS('*', name)];
  const MONO = /^(?:consolas|courier(?: new)?|cascadia (?:code|mono)|menlo|monaco|lucida console|source code pro|fira (?:code|mono)|jetbrains mono|dejavu sans mono|liberation mono|roboto mono|ubuntu mono|sf ?mono|andale mono|inconsolata|noto (?:sans )?mono|ibm plex mono)$/i;

  // The fonts Symbol and Wingdings hold signs at the places of other letters.
  const SYMBOL = {};
  [...'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ'].forEach((c, i) => { SYMBOL[0x41 + i] = c; });
  [...'αβχδεφγηιϕκλμνοπθρστυϖωξψζ'].forEach((c, i) => { SYMBOL[0x61 + i] = c; });
  [...'€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…│─↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊⟨®©™∑'].forEach((c, i) => { SYMBOL[0xa0 + i] = c; });
  Object.assign(SYMBOL, { 0x22: '∀', 0x24: '∃', 0x27: '∋', 0x2a: '∗', 0x2d: '−', 0x40: '≅', 0x5c: '∴', 0x5e: '⊥', 0x7e: '∼', 0xf1: '⟩', 0xf2: '∫' });
  const WINGDINGS = { 0xe0: '→', 0xdf: '←', 0xe1: '↑', 0xe2: '↓', 0xe8: '→', 0xf0: '⇒', 0xf3: '⇔', 0xfc: '✓', 0xfb: '✗', 0xfe: '☑', 0xa8: '☐', 0x6f: '☐', 0x6c: '●', 0x6e: '■', 0xa7: '▪', 0x4a: '☺' };
  const symbolLetter = (font, code) => {
    const low = code & 0xff, dings = /wingdings/i.test(font || '');
    return (dings ? WINGDINGS[low] : SYMBOL[low]) || (!dings && low >= 0x20 && low < 0x7f ? String.fromCharCode(low) : '');
  };
  window.WordSymbolFont = (font, hex) => { const code = parseInt(hex, 16); return code >= 0xf000 || /symbol|wingdings/i.test(font || '') ? symbolLetter(font, code) : code ? String.fromCodePoint(code) : ''; };

  const roman = n => { let out = ''; for (const [v, s] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (n >= v) { out += s; n -= v; } return out; };
  const letter = n => String.fromCharCode(97 + (n - 1) % 26).repeat(Math.ceil(n / 26));
  const FORMATS = { decimal: String, lowerLetter: letter, upperLetter: n => letter(n).toUpperCase(), lowerRoman: roman, upperRoman: n => roman(n).toUpperCase(), decimalZero: n => String(n).padStart(2, '0') };

  // ---- the document ------------------------------------------------------------------------------------------------------------
  class WordFile {
    constructor(zip) {
      this.zip = zip;
      this.equations = []; // in the order of the text; { lost } where there is an equation this page cannot read
      this.pictures = [];  // { path, name, alt }
      this.notes = [];     // footnotes and endnotes, as blocks
      this.lost = {};      // what was left out, counted by its kind
      this.fields = [];    // the fields that are open where the reader stands
    }
    lose(kind) { this.lost[kind] = (this.lost[kind] || 0) + 1; }

    async open() {
      const rels = await this.zip.xml('_rels/.rels').catch(() => null);
      const main = rels && elements(rels).find(r => /\/officeDocument$/.test(attribute(r, 'Type') || ''));
      this.path = (main ? attribute(main, 'Target') : 'word/document.xml').replace(/^\//, '');
      this.folder = this.path.replace(/[^/]*$/, '');
      const root = await this.zip.xml(this.path);
      if (!root || !/^(document|glossaryDocument)$/.test(root.localName)) throw new Error('no document');
      this.links = await this.relations(this.path);
      const part = kind => { const target = [...this.links.values()].find(l => l.type === kind)?.target; return target ? this.zip.xml(target).catch(() => null) : null; };
      this.readStyles(await part('styles'));
      this.readNumbering(await part('numbering'));
      const [foot, end] = [await part('footnotes'), await part('endnotes')];
      this.noteRoots = { footnote: foot, endnote: end };
      this.noteLinks = { footnote: foot && await this.relations(this.folder + 'footnotes.xml'), endnote: end && await this.relations(this.folder + 'endnotes.xml') };
      const comments = await part('comments');
      if (comments && child(comments, 'comment')) this.lost.comments = 1;
      const body = child(root, 'body');
      if (!body) throw new Error('no body');
      const size = all(body, 'pgSz').pop(), margins = all(body, 'pgMar').pop();
      const twips = (n, name, otherwise) => { const v = Number(attribute(n, name)); return n && v > 0 ? v : otherwise; };
      this.page = { width: twips(size, 'w', 11906), height: twips(size, 'h', 16838) };
      this.page.text = Math.max(1000, this.page.width - twips(margins, 'left', 1440) - twips(margins, 'right', 1440));
      const core = await this.zip.xml('docProps/core.xml').catch(() => null);
      this.title = (core && val(core, 'title') !== null && child(core, 'title').textContent.trim()) || '';
      this.blocks = this.tidy(this.read(body));
      return this;
    }

    async relations(path) {
      const map = new Map(), folder = path.replace(/[^/]*$/, '');
      const xml = await this.zip.xml(`${folder}_rels/${path.slice(folder.length)}.rels`).catch(() => null);
      for (const r of xml ? elements(xml) : []) {
        const outside = /^external$/i.test(attribute(r, 'TargetMode') || ''), target = attribute(r, 'Target') || '';
        const resolved = outside ? target : (target.startsWith('/') ? target.slice(1) : folder + target).split('/').reduce((a, s) => (s === '..' ? a.slice(0, -1) : s === '.' ? a : [...a, s]), []).join('/');
        map.set(attribute(r, 'Id'), { type: (attribute(r, 'Type') || '').split('/').pop(), target: resolved, outside });
      }
      return map;
    }

    // ---- styles and lists ----
    readStyles(xml) {
      this.styles = new Map();
      for (const s of xml ? elements(xml).filter(e => e.localName === 'style') : []) this.styles.set(attribute(s, 'styleId'), { name: (val(s, 'name') || '').toLowerCase(), based: val(s, 'basedOn'), ppr: child(s, 'pPr'), rpr: child(s, 'rPr'), type: attribute(s, 'type'), byDefault: attribute(s, 'default') === '1' });
      this.normal = [...this.styles].find(([, s]) => s.type === 'paragraph' && s.byDefault)?.[0];
      // Where the whole text is set in a typewriter font, the font does not mean code.
      const usual = [...this.chain(this.normal).map(s => s.rpr), child(child(child(xml, 'docDefaults'), 'rPrDefault'), 'rPr')].map(r => child(r, 'rFonts')).find(Boolean);
      this.typewriter = MONO.test(attribute(usual, 'ascii') || '');
      // How much text there is in each language Word checks the spelling in; the usual one is not written at every run.
      this.usualTongue = [...this.chain(this.normal).map(s => s.rpr), child(child(child(xml, 'docDefaults'), 'rPrDefault'), 'rPr')].map(r => val(r, 'lang')).find(Boolean) || '';
      this.tongues = {};
    }
    // A style and those it is based on, nearest first.
    chain(id) { const out = []; for (let s = this.styles.get(id); s && !out.includes(s); s = this.styles.get(s.based)) out.push(s); return out; }

    readNumbering(xml) {
      this.lists = new Map();
      const levels = n => new Map(elements(n).filter(l => l.localName === 'lvl').map(l => [Number(attribute(l, 'ilvl')), {
        format: val(l, 'numFmt') || 'decimal', start: Number(val(l, 'start') ?? 1), text: val(l, 'lvlText') ?? '', left: Number(attribute(child(child(l, 'pPr'), 'ind'), 'left') ?? attribute(child(child(l, 'pPr'), 'ind'), 'start')) || 0 }]));
      const abstract = new Map();
      for (const a of xml ? elements(xml).filter(e => e.localName === 'abstractNum') : []) abstract.set(attribute(a, 'abstractNumId'), { id: attribute(a, 'abstractNumId'), levels: levels(a), link: val(a, 'numStyleLink'), counts: [] });
      const nums = xml ? elements(xml).filter(e => e.localName === 'num') : [];
      for (const n of nums) {
        const starts = new Map(), own = new Map();
        for (const o of elements(n).filter(e => e.localName === 'lvlOverride')) {
          const level = Number(attribute(o, 'ilvl')), start = val(o, 'startOverride');
          if (start !== null) starts.set(level, Number(start));
          for (const [k, v] of levels(o)) own.set(k, v);
        }
        this.lists.set(attribute(n, 'numId'), { base: abstract.get(val(n, 'abstractNumId')), starts, own });
      }
      // A list that takes its levels from a list style.
      for (const list of this.lists.values()) {
        const style = list.base?.link && this.styles.get(list.base.link), id = style && val(child(style.ppr, 'numPr'), 'numId');
        if (id && this.lists.get(id)?.base && this.lists.get(id) !== list) list.base = this.lists.get(id).base;
      }
    }
    // The next number of a list at a level: { ordered, format, n, label, left }, or null where the list shows none.
    count(numId, level) {
      const list = this.lists.get(numId);
      const at = l => list.own.get(l) || list.base.levels.get(l);
      if (!list?.base || !at(level)) return null;
      const counts = list.base.counts, own = at(level);
      if (!list.used) { list.used = true; for (const [l, start] of list.starts) counts[l] = start - 1; }
      counts[level] = (counts[level] ?? own.start - 1) + 1;
      counts.length = level + 1;
      if (own.format === 'bullet' || (own.format === 'none' && !/%/.test(own.text))) return { ordered: false, left: own.left, none: own.format === 'none' };
      const label = own.text.replace(/%(\d)/g, (m, k) => { const l = k - 1, f = at(l)?.format; return (FORMATS[f] || String)(counts[l] ?? at(l)?.start ?? 1); });
      // steps: a number made of several levels, such as 2.1
      return { ordered: true, format: own.format, text: own.text, steps: (own.text.match(/%\d/g) || []).length > 1, n: counts[level], label, left: own.left };
    }

    // ---- blocks ----
    read(container) {
      const out = [];
      for (const n of elements(container)) {
        const name = n.localName;
        if (name === 'p') this.paragraph(n, out);
        else if (name === 'tbl') this.table(n, out);
        else if (name === 'sdt') { if (/table of contents/i.test(val(child(child(n, 'sdtPr'), 'docPartObj'), 'docPartGallery') || '')) { out.push({ k: 'toc' }); this.skipFields(n); } else out.push(...this.read(child(n, 'sdtContent') || n)); }
        else if (name === 'AlternateContent') out.push(...this.read(child(n, 'Choice') || n));
        else if (name === 'altChunk') this.lose('chunk');
        else if (/^oMath(Para)?$/.test(name)) out.push(this.equation(n, true));
        else if (!/^(sectPr|del|moveFrom|bookmarkStart|bookmarkEnd|tblPr|tblGrid|trPr|tcPr|pPr|sdtPr|sdtEndPr)$/.test(name) && elements(n).length) out.push(...this.read(n)); // w:ins, w:customXml
      }
      return out;
    }
    skipFields() { this.fields = []; }

    equation(node, display) {
      let result;
      try {
        result = readEquation(node, display);
        if (!result.latex) return { k: 'math', eq: null, display };
      } catch (error) {
        console.error(error);
        result = { lost: 'unreadable', text: node.textContent.trim().slice(0, 200) };
      }
      const eq = { ...result, display };
      if (eq.notes?.has('changes')) this.lost.changes = 1;
      this.equations.push(eq);
      return { k: 'math', eq, display };
    }

    paragraph(p, out) {
      const ppr = child(p, 'pPr'), id = val(ppr, 'pStyle') ?? this.normal, chain = this.chain(id), names = chain.map(s => s.name);
      const inherited = read => { const own = read(ppr); if (own !== null && own !== undefined) return own; for (const s of chain) { const v = read(s.ppr); if (v !== null && v !== undefined) return v; } return null; };
      const outline = inherited(pr => { const v = val(pr, 'outlineLvl'); return v === null || v === '' ? null : Number(v); });
      const named = names.map(n => /^heading (\d)$/.exec(n)?.[1]).find(Boolean);
      const level = outline !== null && outline < 9 ? outline + 1 : named ? Number(named) : 0;
      const inToc = () => this.fields.some(f => /^\s*TOC\b/.test(f.code)), began = inToc(), [equations, notes] = [this.equations.length, this.notes.length];
      const items = this.runs(p, { style: chain });
      // Word often closes the contents list in the paragraph after it, which is then a paragraph like any other.
      if ((began && inToc()) || names.some(n => /^toc \d/.test(n))) {
        this.equations.length = equations; this.notes.length = notes; // they stand in the headings already
        if (out[out.length - 1]?.k !== 'toc') out.push({ k: 'toc' });
        return;
      }
      const align = { center: 'center', right: 'right', end: 'right' }[inherited(pr => val(pr, 'jc'))] || '';
      const num = inherited(pr => { const n = child(pr, 'numPr'); return n && { id: val(n, 'numId'), level: val(n, 'ilvl') }; });
      let list = null;
      if (num?.id && num.id !== '0') {
        // A style names its level in the list, not in itself.
        const styled = Number(num.level ?? (level ? level - 1 : 0)) || 0;
        list = this.count(num.id, Math.min(8, styled));
        if (list) list = { ...list, level: Math.min(8, styled), id: num.id };
      }
      const left = inherited(pr => { const i = child(pr, 'ind'), v = attribute(i, 'left') ?? attribute(i, 'start'); return i && v !== null ? Number(v) : null; });
      const block = { align, left };
      if (names.includes('title')) block.k = 'title';
      else if (names.includes('subtitle')) block.k = 'subtitle';
      else if (level) { block.k = 'heading'; block.level = Math.min(level, 6); block.label = list?.ordered ? list.label : ''; block.numbered = !!list?.ordered; }
      else if (names.includes('caption')) block.k = 'caption';
      else {
        block.k = 'p';
        if (list && !list.none) block.item = list;
        block.quote = names.some(n => /^(intense )?quote$|^dsquote$|^block ?text$|^ds quote$/.test(n));
      }
      const mono = names.some(n => /^(html preformatted|source code|code|code block|ds ?code|preformatted text|macro text)$/.test(n));
      if (block.k === 'p' && !block.item && (mono || (items.length && items.every(r => (r.t === 'text' ? r.code || !r.text.trim() : r.t === 'br')) && items.some(r => r.code)))) {
        out.push({ k: 'code', text: items.map(r => (r.t === 'br' ? '\n' : r.raw ?? r.text ?? '')).join(''), left });
        return;
      }
      this.place(items, block, out);
      if (!items.length && child(child(ppr, 'pBdr'), 'bottom')) out.push({ k: 'rule' });
      if (this.boxes?.length) { const boxes = this.boxes; this.boxes = []; out.push(...boxes); }
    }

    // A paragraph with display equations in it is divided at them.
    place(items, block, out) {
      const blank = r => r.t === 'br' || (r.t === 'text' && !r.text.trim());
      const maths = items.filter(r => r.t === 'math');
      if (block.k !== 'heading' && block.k !== 'title') {
        const rest = items.filter(r => r.t !== 'math' && !blank(r));
        if (maths.length === 1 && rest.every(r => r.t === 'text')) {
          const text = rest.map(r => r.text).join('').trim(), number = /^\(([\w.\-–]{1,10})\)$/.exec(text)?.[1];
          if (!text || (number && /\d/.test(number) && items.filter(r => !blank(r)).length >= 2)) {
            const eq = maths[0].eq;
            if (!maths[0].display && eq && !eq.lost) this.redo(maths[0], block.item);
            if (number && maths[0].eq && !maths[0].eq.own && !maths[0].eq.tag) maths[0].eq.tag = number;
            out.push({ ...block, k: 'math', eq: maths[0].eq });
            return;
          }
        }
      }
      let line = [], first = true;
      const flush = () => { if (line.some(r => !blank(r)) || (first && block.item)) { out.push({ ...block, runs: this.trim(line), ...(first ? {} : { item: block.item && { ...block.item, more: true } }) }); first = false; } line = []; };
      for (const r of items) {
        if (r.t === 'math' && r.display) { if (line.some(x => !blank(x))) flush(); else line = []; out.push({ ...block, k: 'math', eq: r.eq, item: block.item && { ...block.item, more: !first } }); first = false; }
        else line.push(r);
      }
      flush();
    }
    // An equation alone in its paragraph is shown by Word as a display equation, whatever the file calls it.
    redo(math) { const i = this.equations.indexOf(math.eq); try { math.eq = { ...readEquation(math.node, true), display: true }; } catch { math.eq.display = true; } if (i >= 0) this.equations[i] = math.eq; }

    trim(runs) {
      const out = [];
      for (const r of runs) {
        const last = out[out.length - 1];
        if (r.t === 'text' && last?.t === 'text' && ['b', 'i', 'u', 's', 'sup', 'sub', 'code', 'link', 'seq'].every(k => (last[k] || '') === (r[k] || ''))) last.text += r.text;
        else out.push({ ...r });
      }
      const text = r => r?.t === 'text';
      while (out[0]?.t === 'br' || (text(out[0]) && !out[0].text.trim())) out.shift();
      while (out[out.length - 1]?.t === 'br' || (text(out[out.length - 1]) && !out[out.length - 1].text.trim())) out.pop();
      if (text(out[0])) out[0].text = out[0].text.trimStart();
      if (text(out[out.length - 1])) out[out.length - 1].text = out[out.length - 1].text.trimEnd();
      return out;
    }

    // ---- what stands in a paragraph ----
    runs(p, how) {
      const out = [];
      this.inline(p, how, out);
      return out;
    }
    inline(node, how, out) {
      for (const n of elements(node)) {
        const name = n.localName;
        if (/^oMath(Para)?$/.test(name)) { if (this.showing()) { const m = this.equation(n, name === 'oMathPara'); if (m.eq) out.push({ t: 'math', eq: m.eq, display: m.display, node: n }); } }
        else if (name === 'r') this.oneRun(n, how, out);
        else if (name === 'hyperlink') this.inline(n, { ...how, link: this.address((how.links || this.links).get(attribute(n, 'id')), attribute(n, 'anchor')) }, out);
        else if (name === 'fldSimple') { const code = attribute(n, 'instr') || ''; const f = { code, result: true }; this.fields.push(f); this.inline(n, { ...how, ...this.fieldLook(code) }, out); this.fields.pop(); this.closeField(f, out); }
        else if (name === 'AlternateContent') this.inline(child(n, 'Choice') || n, how, out);
        else if (!/^(pPr|del|moveFrom|bookmarkStart|bookmarkEnd|proofErr|commentRangeStart|commentRangeEnd|sdtPr|sdtEndPr|rPr)$/.test(name)) { if (/^(ins|moveTo)$/.test(name)) this.lost.changes = 1; this.inline(name === 'sdt' ? child(n, 'sdtContent') || n : n, how, out); }
        else if (/^(del|moveFrom)$/.test(name)) this.lost.changes = 1;
      }
    }
    address(link, anchor) { return link?.outside && /^(?:https?:|mailto:|ftp:)/i.test(link.target) ? link.target + (anchor && !link.target.includes('#') ? `#${anchor}` : '') : ''; }
    showing() { return this.fields.every(f => f.result); }
    fieldLook(code) { const url = /^\s*HYPERLINK\s+"([^"]*)"/i.exec(code)?.[1]; return { ...(url && { link: this.address({ outside: true, target: url }) }), ...(/^\s*SEQ\b/.test(code) && { seq: true }) }; }

    closeField(f, out) {
      if (/^\s*TOC\b/.test(f.code)) out.length = 0;
      const drawn = !f.result && /^\s*SYMBOL\s+(\d+|0x[\da-f]+)(?:.*?\\f\s+"?([^"\\]+))?/i.exec(f.code);
      if (drawn && this.showing()) out.push({ t: 'text', text: window.WordSymbolFont((drawn[2] || '').trim(), Number(drawn[1]).toString(16)) });
      // Formulas of old Word files: { EQ \f(1,2) }.
      if (/^\s*EQ\s/i.test(f.code) && f.code.trim().length > 3) out.push(this.missing('field', f.code.trim()));
      // The number MathType writes beside an equation stands in the code of a field.
      else if (/^\s*MACROBUTTON\s/i.test(f.code) && this.showing()) { const text = f.code.replace(/^\s*MACROBUTTON\s+\S+\s*(?:\\\*\s*MERGEFORMAT\s*)?/i, '').replace(/\s+/g, ''); if (text) out.push({ t: 'text', text }); }
    }
    // An equation the page cannot read keeps its place.
    missing(kind, text) { const eq = { lost: kind, text: text || '', display: false }; this.equations.push(eq); return { t: 'math', eq, display: false }; }

    oneRun(r, how, out) {
      const pr = child(r, 'rPr'), chain = [...(val(pr, 'rStyle') ? this.chain(val(pr, 'rStyle')) : [])];
      const get = name => { let v = flag(pr, name); if (v === undefined) for (const s of chain) { v = flag(s.rpr, name); if (v !== undefined) break; } return v; };
      if (get('vanish')) return;
      const own = name => { const v = get(name); if (v !== undefined) return v; for (const s of how.style || []) { if (/^(heading|title|subtitle|caption|toc)/.test(s.name)) return false; const w = flag(s.rpr, name); if (w !== undefined) return w; } return false; };
      const fonts = [pr, ...chain.map(s => s.rpr), ...(how.style || []).map(s => s.rpr)].map(x => child(x, 'rFonts')).find(Boolean), font = attribute(fonts, 'ascii') || attribute(fonts, 'hAnsi') || '';
      const link = how.link || this.fields.map(f => f.look?.link).filter(Boolean).pop() || '';
      const look = { b: own('b'), i: own('i'), s: own('strike') || own('dstrike'), u: !link && !!val(pr, 'u') && val(pr, 'u') !== 'none', sup: false, sub: false,
        code: (!this.typewriter && MONO.test(font)) || chain.some(s => /^(html code|html keyboard|html typewriter|verbatim char|dsinlinecode|inline code|ds inline code|code)$/.test(s.name)), link, seq: how.seq || this.fields.some(f => f.look?.seq) };
      const raised = val(pr, 'vertAlign') ?? chain.map(s => val(s.rpr, 'vertAlign')).find(v => v);
      if (raised === 'superscript') look.sup = true; else if (raised === 'subscript') look.sub = true;
      const add = (text, raw) => {
        if (!text) return;
        const field = this.fields.find(f => !f.result);
        if (field) { field.code += text; return; }
        const tongue = (val(pr, 'lang') || this.usualTongue).slice(0, 2).toLowerCase();
        this.tongues[tongue] = (this.tongues[tongue] || 0) + text.length;
        out.push({ t: 'text', text, ...(raw !== undefined && { raw }), ...look });
      };
      for (const c of elements(r)) {
        switch (c.localName) {
          case 't': add(this.letters(c.textContent, font)); break;
          case 'instrText': { const f = this.fields[this.fields.length - 1]; if (f) f.code += c.textContent; break; }
          case 'fldChar': {
            const kind = attribute(c, 'fldCharType');
            if (kind === 'begin') this.fields.push({ code: '', result: false });
            else if (kind === 'separate') { const f = this.fields[this.fields.length - 1]; if (f) { f.result = true; f.look = this.fieldLook(f.code); } }
            else if (kind === 'end') { const f = this.fields.pop(); if (f) this.closeField(f, out); }
            break;
          }
          case 'tab': case 'ptab': add(look.code ? '\t' : ' '); break;
          case 'br': if (attribute(c, 'type') !== 'page' && attribute(c, 'type') !== 'column' && this.showing()) out.push({ t: 'br' }); break;
          case 'cr': if (this.showing()) out.push({ t: 'br' }); break;
          case 'noBreakHyphen': add('-'); break;
          case 'sym': add(window.WordSymbolFont(attribute(c, 'font'), attribute(c, 'char'))); break;
          case 'footnoteReference': case 'endnoteReference': this.note(c.localName.replace('Reference', ''), attribute(c, 'id'), out); break;
          case 'drawing': case 'pict': case 'object': this.picture(c, how, out); break;
          case 'AlternateContent': { const pick = child(c, 'Choice') || child(c, 'Fallback'); for (const d of pick ? elements(pick) : []) this.picture(d, how, out); break; }
          // The reading above Chinese and Japanese characters follows them in brackets.
          case 'ruby': { this.inline(child(c, 'rubyBase') || c, how, out); const above = child(c, 'rt')?.textContent.trim(); if (above) add(`(${above})`); break; }
          case 'oMath': case 'oMathPara': this.inline(r, how, out); return;
        }
      }
    }
    // Text in the font Symbol, and signs that Word stores at private places.
    letters(text, font) {
      if (/^(?:symbol|wingdings)$/i.test(font)) return [...text].map(c => { const code = c.codePointAt(0); return code < 0x100 || (code >= 0xf000 && code <= 0xf0ff) ? (/\s/.test(c) ? c : symbolLetter(font, code) || c) : c; }).join('');
      return text.replace(/[\uf020-\uf0ff]/g, c => symbolLetter('Symbol', c.charCodeAt(0)) || c);
    }

    note(kind, id, out) {
      const root = this.noteRoots[kind], n = root && elements(root).find(e => attribute(e, 'id') === id);
      if (!n || this.inNote) return;
      const [fields, links] = [this.fields, this.links];
      this.fields = []; this.inNote = true;
      if (this.noteLinks[kind]) this.links = this.noteLinks[kind];
      const blocks = this.read(n);
      this.fields = fields; this.links = links; this.inNote = false;
      if (blocks.length) { this.notes.push(blocks); out.push({ t: 'note', n: this.notes.length, blocks }); }
    }

    picture(node, how, out) {
      const ole = all(node, 'OLEObject')[0], program = attribute(ole, 'ProgID') || '';
      if (ole && /^(?:Equation|MathType|AxMath|Kingsoft.?Equation)/i.test(program)) { out.push(this.missing(/^Equation\.(?:2|3)$/i.test(program) ? 'equation3' : 'mathtype', program)); return; }
      if (all(node, 'rect').some(e => /^(t|true|1)$/.test(attribute(e, 'hr') || ''))) { (this.boxes ||= []).push({ k: 'rule' }); return; } // a line across the page
      const inside = all(node, 'txbxContent')[0];
      if (inside) { const boxes = this.read(inside); (this.boxes ||= []).push(...boxes); return; }
      const blip = all(node, 'blip')[0] || all(node, 'imagedata')[0], id = blip && (attribute(blip, 'embed') || attribute(blip, 'id'));
      const link = id && (how.links || this.links).get(id);
      if (!link) { if (attribute(blip, 'link')) this.lose('linked'); else if (all(node, 'chart').length) this.lose('chart'); else if (all(node, 'relIds').length) this.lose('smartart'); else if (ole) this.lose('object'); else if (node.localName === 'drawing' || elements(node).length) this.lose('drawing'); return; }
      if (link.outside) { this.lose('linked'); return; }
      if (ole) this.lose('object');
      const about = all(node, 'docPr')[0], size = all(node, 'extent')[0];
      const alt = (attribute(about, 'descr') || attribute(about, 'title') || attribute(blip, 'title') || '').replace(/\s+/g, ' ').trim();
      const shape = /width:([\d.]+)(pt|in|cm|px)/.exec(attribute(all(node, 'shape')[0], 'style') || '');
      const inches = size ? Number(attribute(size, 'cx')) / 914400 : shape ? shape[1] * { pt: 1 / 72, in: 1, cm: 1 / 2.54, px: 1 / 96 }[shape[2]] : 0;
      let picture = this.pictures.find(x => x.path === link.target);
      if (!picture) this.pictures.push(picture = { path: link.target, name: link.target.split('/').pop().replace(/[^\w.\-]/g, '_') });
      out.push({ t: 'img', picture, alt, share: inches > 0 ? Math.min(1, inches * 1440 / this.page.text) : 0 });
    }

    // ---- tables ----
    table(t, out) {
      const grid = elements(child(t, 'tblGrid') || t).filter(c => c.localName === 'gridCol').map(c => Number(attribute(c, 'w')) || 0);
      const rows = [];
      const collect = n => { for (const r of elements(n)) { if (r.localName === 'tr') rows.push(r); else if (/^(sdt|sdtContent|customXml|ins)$/.test(r.localName)) collect(r); } };
      collect(t);
      const cells = r => { const list = []; const walk = n => { for (const c of elements(n)) { if (c.localName === 'tc') list.push(c); else if (/^(sdt|sdtContent|customXml)$/.test(c.localName)) walk(c); } }; walk(r); return list; };
      const table = { k: 'table', grid, rows: rows.filter(r => !child(child(r, 'trPr'), 'del')).map(r => ({
        header: flag(child(r, 'trPr'), 'tblHeader') === true, skip: Math.min(60, Math.max(0, Number(val(child(r, 'trPr'), 'gridBefore')) || 0)),
        cells: cells(r).map(c => {
          const pr = child(c, 'tcPr'), merge = child(pr, 'vMerge');
          const blocks = this.tidy(this.read(c));
          return { blocks, span: Math.min(60, Number(val(pr, 'gridSpan')) || 1), merge: merge ? (attribute(merge, 'val') === 'restart' ? 'start' : 'more') : '', align: blocks.find(b => b.align)?.align || '' };
        }),
      })) };
      if (!table.rows.length) return;
      // A frame without lines around an equation and its number is no table.
      const numbered = table.rows.map(r => {
        const full = r.cells.filter(c => c.blocks.length), math = full.filter(c => c.blocks.length === 1 && c.blocks[0].k === 'math'), rest = full.filter(c => !math.includes(c));
        const number = rest.length === 1 && rest[0].blocks.length === 1 && /^\(([\w.\-–]{1,10})\)$/.exec((rest[0].blocks[0].runs || []).map(x => x.text || '').join('').trim())?.[1];
        return math.length === 1 && r.cells.length <= 4 && (rest.length ? number : r.cells.length > 1 || table.rows.length === 1) ? { block: math[0].blocks[0], number } : null;
      });
      if (numbered.every(Boolean) && (numbered.some(x => x.number) || table.rows.length === 1)) {
        for (const { block, number } of numbered) { if (number && block.eq && !block.eq.own && !block.eq.tag) block.eq.tag = number; out.push({ ...block, align: '', left: 0 }); }
        return;
      }
      out.push(table);
    }

    // Paragraphs under a list item, indented like its text, belong to the item; lines of code are one block.
    tidy(blocks) {
      const out = [];
      let item = null;
      for (const [i, b] of blocks.entries()) {
        const last = out[out.length - 1];
        if (b.k === 'code' && last?.k === 'code' && (last.left || 0) === (b.left || 0)) { last.text += '\n' + b.text; continue; }
        if (b.k === 'toc' && last?.k === 'toc') continue;
        if (/^(sub)?title$/.test(b.k) && last?.k === b.k) { last.runs.push({ t: 'br' }, ...b.runs); continue; } // a title in two paragraphs
        if (b.item) item = b.item;
        else if (item && /^(p|math|code)$/.test(b.k) && (b.left || 0) > 0 && b.left >= (item.left || 720 * (item.level + 1)) - 60) b.item = { ...item, more: true };
        else if (item && b.k === 'math' && !b.left) { const next = blocks[i + 1]; if (next?.item && next.item.id === item.id && next.item.n > 1) b.item = { ...item, more: true }; else item = null; }
        else item = null;
        out.push(b);
      }
      return out.filter(b => b.k !== 'math' || b.eq);
    }
  }

  // Why a file cannot be opened, told by its first bytes: 'doc', 'locked', 'pdf', 'other' …
  async function whatIs(buffer, name) {
    const b = new Uint8Array(buffer), start = String.fromCharCode(...b.subarray(0, 8));
    if (b[0] === 0xd0 && b[1] === 0xcf) return new TextDecoder('utf-16le').decode(b.subarray(0, Math.min(b.length, 4e6) & ~1)).includes('EncryptedPackage') ? 'locked' : 'doc';
    if (start.startsWith('%PDF')) return 'pdf';
    if (start.startsWith('{\\rtf')) return 'rtf';
    if (/\.docx?$/i.test(name) && /^\s*</.test(start)) return 'page';
    return 'other';
  }

  async function open(file) {
    const buffer = await file.arrayBuffer();
    if (!(buffer.byteLength > 22) || new Uint8Array(buffer)[0] !== 0x50) throw Object.assign(new Error('not a docx'), { kind: await whatIs(buffer, file.name) });
    let zip;
    try { zip = new Zip(buffer); } catch (error) { throw Object.assign(error, { kind: 'damaged' }); }
    const has = part => [...zip.files.keys()].some(n => n.startsWith(part));
    if (!has('word/')) {
      if (has('ppt/')) throw Object.assign(new Error('a presentation'), { kind: 'pptx' });
      if (has('content.xml')) throw Object.assign(new Error('an OpenDocument file'), { kind: 'odt' });
      if (has('xl/')) throw Object.assign(new Error('a workbook'), { kind: 'other' });
    }
    try { return await new WordFile(zip).open(); } catch (error) { throw Object.assign(error, { kind: /no document/.test(error.message) ? 'other' : 'damaged' }); }
  }

  window.ReadWord = { open };
})();
