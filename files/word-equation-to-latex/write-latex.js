/*
 * The blocks of read-docx.js as a LaTeX document (article class) that pdfLaTeX, XeLaTeX and LuaLaTeX read, with only
 * the packages the text needs.
 */
(() => {
  'use strict';

  const { escapeText, inText, beside } = window.ReadEquation;
  const SECTIONS = ['section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph', 'subparagraph'];
  const DRAWN = /\.(?:png|jpe?g|pdf)$/i;
  const COUNTERS = { lowerLetter: '\\alph*', upperLetter: '\\Alph*', lowerRoman: '\\roman*', upperRoman: '\\Roman*', decimal: '\\arabic*' };
  const BY_LEVEL = ['\\arabic*.', '(\\alph*)', '\\roman*.', '\\Alph*.'];
  const url = address => address.replace(/[\\{}^`\s]/g, c => encodeURIComponent(c)).replace(/[%#&]/g, '\\$&');

  // The formula as it stands in a text: with $ or \[ \], and its number.
  const inline = eq => (eq.lost ? lostText(eq) : `$${inText(eq.latex)}${eq.tag ? beside(eq.tag) : ''}$`);
  const display = eq => (eq.lost ? (eq.tag ? `\\[\n${lostText(eq)} \\tag{${eq.tag}}\n\\]` : `\\begin{center}\n${lostText(eq)}\n\\end{center}`) : eq.own ? wrap(eq.latex) : `\\[\n${wrap(eq.latex)}${eq.tag ? ` \\tag{${eq.tag}}` : ''}\n\\]`);
  // The rows of an environment that is the whole formula, each on its own line.
  const wrap = latex => latex.replace(/^(\\begin\{([a-z]+\*?)\}) ([\s\S]*) (\\end\{\2\})$/, (all, open, name, body, close) => (/\\begin/.test(body) ? all : `${open}\n${body.split(' \\\\ ').map(row => `  ${row}`).join(' \\\\\n')}\n${close}`));
  let words = {};
  const lostText = eq => `\\fbox{${escapeText(words[eq.lost] || words.mathtype)}${/^(field|unreadable)$/.test(eq.lost) && eq.text ? `: \\texttt{${escapeText(eq.text)}}` : ''}}`;
  // The caption at i belongs to the picture above it, or to the table below or above it: the number of that block, or -1.
  const alone = b => b?.k === 'p' && !b.item && b.runs?.length === 1 && b.runs[0].t === 'img';
  const owner = (blocks, i) => (alone(blocks[i - 1]) ? i - 1 : blocks[i + 1]?.k === 'table' ? i + 1 : blocks[i - 1]?.k === 'table' && (blocks[i - 2]?.k !== 'caption' || owner(blocks, i - 2) !== i - 1) ? i - 1 : -1);
  const captionOf = (blocks, i) => [i - 1, i + 1].map(j => (blocks[j]?.k === 'caption' && owner(blocks, j) === i ? blocks[j] : null)).find(Boolean) || null;
  // "Figure 1:" typed by hand would stand beside the number LaTeX writes.
  const TYPED_NUMBER = /^(?:figure|fig|table|tab|scheme|chart|graph|abbildung|abb|tabelle|figura|tabla|tabela|quadro|rysunek|rys|wykres|tableau|hình|bảng|図|表|图|圖|그림|표)\.?\s*\d+(?:[.\-–]\d+)*\s*[.:–—-]*\s*/iu;
  // What pdfLaTeX knows without more packages.
  const KNOWN = /[\x00-\x7e\u00a1-\u0125\u0128-\u0137\u0139-\u0148\u014a-\u0165\u0168-\u017e\u0218-\u021b\u2013\u2014\u2018-\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122]/g;
  const SCRIPTS = [['ja', /[\u3040-\u30ff]/], ['ko', /[\uac00-\ud7af]/], ['zh', /[\u3400-\u9fff]/], ['arabic', /[\u0600-\u06ff]/], ['hebrew', /[\u0590-\u05ff]/], ['cyrillic', /[\u0400-\u04ff]/], ['greek', /[\u0370-\u03ff]/]];
  const FONTS = { ja: 'Noto Serif CJK JP', ko: 'Noto Serif CJK KR', zh: 'Noto Serif CJK SC', arabic: 'Amiri', hebrew: 'David CLM', cyrillic: 'CMU Serif', greek: 'CMU Serif' };

  class Writer {
    constructor(file) { this.file = file; this.packages = new Set(); this.pictures = new Set(); this.waiting = []; }

    runs(runs, how = {}) {
      let out = '';
      for (const r of runs) {
        if (r.t === 'br') out += how.cell ? '\\newline ' : how.flat ? ' ' : '\\\\\n';
        else if (r.t === 'math') out += inline(r.eq);
        else if (r.t === 'img') out += this.image(r);
        else if (r.t === 'note') {
          if (how.flat) continue;
          const note = this.blocks(r.blocks, { note: true }).replace(/\n{2,}/g, '\\par ').trim();
          // In a table or a caption LaTeX would lose the text: only the mark stands there, the text follows the table.
          if (how.cell || how.caption) { this.waiting.push(note); out += '\\footnotemark{}'; } else out += `\\footnote{${note}}`;
        }
        else out += this.styled(r);
      }
      // A line may not begin with [ after \\, and nothing may follow the last one.
      return out.replace(/\\\\\n(?=\s*[[*])/g, '\\\\\n{}').replace(/(?:\\\\\n)+$/, '');
    }
    noteTexts() {
      const texts = this.waiting;
      this.waiting = [];
      return texts.map((t, i) => `\n${i ? '\\stepcounter{footnote}' : texts.length > 1 ? `\\addtocounter{footnote}{-${texts.length - 1}}` : ''}\\footnotetext{${t}}`).join('');
    }
    styled(r) {
      const [, before, body, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(r.text);
      if (!body) return ' ';
      let s = escapeText(body);
      if (r.code) s = `\\texttt{${s}}`;
      if (r.sup) s = `\\textsuperscript{${s}}`;
      if (r.sub) s = `\\textsubscript{${s}}`;
      if (r.i) s = `\\textit{${s}}`;
      if (r.b) s = `\\textbf{${s}}`;
      if (r.u) { this.packages.add('ulem'); s = `\\uline{${s}}`; }
      if (r.s) { this.packages.add('ulem'); s = `\\sout{${s}}`; }
      if (r.link) { this.packages.add('hyperref'); s = body === r.link && !/[\\{}%#^]/.test(body) ? `\\url{${body}}` : `\\href{${url(r.link)}}{${s}}`; }
      return (before ? ' ' : '') + s + (after ? ' ' : '');
    }
    image({ picture, alt, share }) {
      this.packages.add('graphicx');
      this.pictures.add(picture);
      const name = picture.name.replace(/\.(?:gif|bmp|webp)$/i, '.png');
      if (!DRAWN.test(name)) return `\\fbox{${escapeText(name)}}`;
      return `\\includegraphics[width=${share ? (Math.round(share * 100) / 100) : 0.8}\\linewidth]{images/${name}}`;
    }

    // ---- blocks ----
    blocks(blocks, how = {}) {
      const out = [], open = []; // the lists that are open: { ordered, id }
      const close = depth => { while (open.length > depth) { const l = open.pop(); out.push(`${'  '.repeat(open.length)}\\end{${l.ordered ? 'enumerate' : 'itemize'}}`); } };
      const add = text => out.push(open.length ? text.replace(/^(?=.)/gm, '  '.repeat(open.length)) : text);
      blocks.forEach((b, i) => {
        const item = b.item;
        if (!item) { if (open.length) { close(0); } } else {
          const depth = Math.min(item.level, 3) + 1;
          if (open.length > depth) close(depth);
          if (open.length === depth && !item.more && (open[depth - 1].ordered !== item.ordered || (open[depth - 1].id !== item.id && item.n === 1))) close(depth - 1);
          while (open.length < depth) {
            const l = { ordered: item.ordered, id: item.id }, counts = open.filter(x => x.ordered).length;
            out.push(`${'  '.repeat(open.length)}\\begin{${l.ordered ? 'enumerate' : 'itemize'}}${l.ordered ? this.label(item, counts) : ''}`);
            open.push(l);
          }
          if (!item.more) add(item.steps ? `\\item[{${escapeText(item.label)}}]` : '\\item'); else if (!/^\s*\\item(?:\[.*\])?$/.test(out[out.length - 1])) out.push('');
        }
        const text = this.block(b, blocks, i, how);
        if (text === null) return;
        if (item && !item.more) { const last = out.length - 1; out[last] += ` ${/^[[]/.test(text) ? '{}' : ''}${text.replace(/\n(?=.)/g, '\n' + '  '.repeat(open.length))}`; return; }
        if (!item && out.length) out.push('');
        add(text);
      });
      close(0);
      return out.join('\n');
    }
    // How a numbered list counts, where it is not LaTeX's own way or does not begin at 1.
    label(item, depth) {
      if (item.steps) return ''; // each item carries its number, 2.1, itself
      const mark = COUNTERS[item.format] || '\\arabic*', plain = (item.text.match(/%\d/g) || []).length === 1 ? item.text.replace(/%\d/, '\x00').trim() : '\x00.';
      const label = escapeText(plain).replace('\x00', '') === '' ? mark : plain.split('\x00').map(escapeText).join(mark);
      const options = [...(label !== BY_LEVEL[depth] ? [`label=${/[,\]=]/.test(label) ? `{${label}}` : label}`] : []), ...(item.n > 1 ? [`start=${item.n}`] : [])];
      if (options.length) this.packages.add('enumitem');
      return options.length ? `[${options.join(', ')}]` : '';
    }

    block(b, blocks, i, how) {
      if (how.cell && /^(sub)?title$|^heading$/.test(b.k)) return b.runs.length ? `\\textbf{${this.runs(b.runs, how)}}` : null;
      if (how.cell && b.k === 'caption') return this.runs(b.runs, how);
      if (how.cell && /^(toc|rule)$/.test(b.k)) return null;
      switch (b.k) {
        case 'title': case 'subtitle': return this.front.includes(b) ? null : `\\begin{center}\n\\textbf{\\Large ${this.runs(b.runs)}}\n\\end{center}`;
        case 'toc': return '\\tableofcontents';
        case 'rule': return '\\noindent\\rule{\\linewidth}{0.4pt}';
        case 'heading': {
          const name = SECTIONS[b.level - 1], plain = this.runs(b.runs, { flat: true }), full = this.runs(b.runs);
          if (b.numbered && b.level > 3) this.deep = true;
          const listed = !b.numbered && this.contents ? `\n\\addcontentsline{toc}{${name}}{${plain}}` : '';
          return b.runs.length ? `\\${name}${b.numbered ? '' : '*'}${b.numbered && plain !== full ? `[${plain}]` : ''}{${full}}${listed}` : null;
        }
        case 'math': return how.cell ? inline(b.eq) : display(b.eq);
        case 'code': return /\\end\{verbatim\}/.test(b.text) || how.cell || how.note ? b.text.split('\n').map(line => `\\texttt{${escapeText(line).replace(/ {2}/g, '~~')}}`).join(how.cell ? '\\newline ' : '\\\\\n') : `\\begin{verbatim}\n${b.text.replace(/\t/g, '    ').replace(/[\u00a0\u202f]/g, ' ')}\n\\end{verbatim}`;
        case 'table': return this.table(b, captionOf(blocks, i), how);
        case 'caption': return owner(blocks, i) >= 0 ? null : `\\begin{center}\n\\small ${this.runs(b.runs)}\n\\end{center}`;
      }
      if (!b.runs?.length) return null;
      const image = b.runs.length === 1 && b.runs[0].t === 'img';
      const caption = alone(b) && !how.cell && captionOf(blocks, i);
      if (caption) return `\\begin{figure}[ht]\n\\centering\n${this.image(b.runs[0])}\n${this.caption(caption)}\n\\end{figure}${this.noteTexts()}`;
      let text = this.runs(b.runs, how);
      if (how.cell) return text;
      if (/^\s*\\\[/.test(text)) text = '{}' + text;
      if (image || b.align === 'center') return `\\begin{center}\n${text}\n\\end{center}`;
      if (b.align === 'right') return `\\begin{flushright}\n${text}\n\\end{flushright}`;
      return b.quote ? `\\begin{quote}\n${text}\n\\end{quote}` : text;
    }

    // The "Figure 1" of a caption is LaTeX's to count.
    caption(b) {
      const counted = b.runs.findIndex(r => r.seq);
      let runs = counted < 0 ? b.runs : b.runs.slice(counted + 1).map((r, i) => (i || r.t !== 'text' ? r : { ...r, text: r.text.replace(/^[\s.:–—-]+/, '') }));
      if (counted < 0 && runs[0]?.t === 'text') runs = [{ ...runs[0], text: runs[0].text.replace(TYPED_NUMBER, '') }, ...runs.slice(1)];
      const plain = this.runs(runs, { flat: true }), full = this.runs(runs, { caption: true });
      return `\\caption${plain === full ? '' : `[${plain}]`}{${full}}`;
    }

    table(t, caption, how) {
      const said = caption ? this.caption(caption) : ''; // first, as its footnotes count before those of the rows
      const width = Math.max(1, ...t.rows.map(r => r.skip + r.cells.reduce((n, c) => n + c.span, 0)));
      const flat = c => c.blocks.map(b => (b.runs || []).map(r => r.text || '').join('') || (b.eq?.latex || '').slice(0, 20) || b.text || '').join(' ');
      const long = Array(width).fill(0), sides = Array.from({ length: width }, () => []);
      for (const [y, r] of t.rows.entries()) { let x = r.skip; for (const c of r.cells) { if (c.span === 1) { long[x] = Math.max(long[x], flat(c).length); if (y || t.rows.length === 1) sides[x].push(c.align || 'l'); } x += c.span; } }
      const wide = long.reduce((a, b) => a + b, 0) > 85 || t.rows.some(r => r.cells.some(c => c.blocks.length > 1 || c.blocks.some(b => b.k === 'table' || b.runs?.some(x => x.t === 'br' || x.t === 'img'))));
      const total = t.grid.length === width ? t.grid.reduce((a, b) => a + b, 0) : 0;
      const side = i => { const list = sides[i].filter(Boolean); return list.length && list.every(s => s === list[0]) ? { center: 'c', right: 'r' }[list[0]] || 'l' : 'l'; };
      if (wide) this.packages.add('array');
      const share = i => (total ? t.grid[i] / total : 1 / width);
      const box = (part, how) => `>{${{ c: '\\centering', r: '\\raggedleft', l: '\\raggedright' }[how]}\\arraybackslash}p{\\dimexpr ${part.toFixed(3)}\\linewidth-2\\tabcolsep}`;
      const column = i => (wide ? box(share(i), side(i)) : side(i));
      const header = t.rows.findIndex(r => !r.header) > 0 ? t.rows.findIndex(r => !r.header) : t.rows.length > 1 ? 1 : 0;
      const nested = how.cell;
      const rows = t.rows.map((r, y) => {
        const cells = Array(r.skip).fill('');
        let x = r.skip;
        for (const c of r.cells) {
          let s = c.merge === 'more' ? '' : this.blocks(c.blocks.map(b => ({ ...b, item: undefined, runs: b.item && b.runs ? [{ t: 'text', text: b.item.ordered ? `${b.item.label} ` : '• ' }, ...b.runs] : b.runs })), { cell: true }).replace(/\n+/g, wide ? ' \\newline ' : ' ').trim();
          if (c.merge === 'start') { let n = 1; while (this.cellAt(t.rows[y + n], x)?.merge === 'more') n++; if (n > 1) { this.packages.add('multirow'); s = `\\multirow{${n}}{${wide ? '=' : '*'}}{${s}}`; } }
          const how = { center: 'c', right: 'r' }[c.align] || 'l';
          if (c.span > 1) s = `\\multicolumn{${c.span}}{${wide ? box(Array.from({ length: c.span }, (_, i) => share(x + i) || 0).reduce((a, b) => a + b, 0), how) : how}}{${s}}`;
          cells.push(s);
          x += c.span;
        }
        const row = cells.join(' & ');
        return `${/^\s*[[*]/.test(row) ? '{}' : ''}${row} \\\\`;
      });
      if (!nested) this.packages.add('booktabs');
      const paged = !nested && rows.length > 30; // more than a page would hold
      const rule = name => (nested ? '\\hline' : `\\${name}rule`);
      const body = `\\begin{tabular}{${Array.from({ length: width }, (_, i) => column(i)).join(wide ? '\n  ' : '')}}\n${rule('top')}\n${rows.slice(0, header).join('\n')}${header ? `\n${rule('mid')}\n` : ''}${rows.slice(header).join('\n')}\n${rule('bottom')}\n\\end{tabular}`;
      if (nested) return body.replace(/\n\s*/g, ' '); // a line break would become one in the cell
      if (paged) {
        this.packages.add('longtable');
        const head = `\\toprule\n${rows.slice(0, header).join('\n')}\n\\midrule\n`;
        return body.replace('\\begin{tabular}', '\\begin{longtable}').replace(/\\end\{tabular\}$/, '\\end{longtable}').replace(/\n\\toprule\n/, () => `\n${said ? `${said} \\\\\n` : ''}${header ? `${head}\\endfirsthead\n` : ''}\\toprule\n`).replace(/\n\\midrule\n(?!\\endfirsthead)/, () => '\n\\midrule\n\\endhead\n') + this.noteTexts();
      }
      return (caption ? `\\begin{table}[ht]\n\\centering\n${said}\n${body}\n\\end{table}` : `\\begin{center}\n${body}\n\\end{center}`) + this.noteTexts();
    }
    cellAt(row, column) { let x = row?.skip; for (const c of row?.cells || []) { if (x === column) return c; x += c.span; } return null; }

    document(name, said) {
      const f = this.file, at = f.blocks.findIndex(b => b.k === 'title');
      // The title and what stands right under it go into \\title; a subtitle further down keeps its place.
      this.front = at >= 0 && at < 6 ? f.blocks.slice(at, at + 1 + Math.max(0, f.blocks.slice(at + 1).findIndex(b => b.k !== 'subtitle'))) : [];
      if (at >= 0 && at < 6 && f.blocks.slice(at + 1).every(b => b.k === 'subtitle')) this.front = f.blocks.slice(at);
      this.contents = f.blocks.some(b => b.k === 'toc');
      const body = this.blocks(f.blocks), title = this.front.map((b, i) => `${i === 1 ? '\\large ' : ''}${this.runs(b.runs)}`).join('\\\\ ');
      for (const eq of f.equations) for (const p of eq.packages || []) this.packages.add(p);
      const letters = (title + body).replace(KNOWN, ''), script = SCRIPTS.find(([, test]) => test.test(letters))?.[0], font = FONTS[script], asian = /^(ja|ko|zh)$/.test(script);
      this.beyond = !!letters;
      const has = p => this.packages.has(p);
      const tongue = Object.entries(f.tongues || {}).sort((a, b) => b[1] - a[1])[0]?.[0];
      return [
        `% ${said}`,
        ...(letters ? ['% Compile with XeLaTeX or LuaLaTeX: this text has letters or signs that pdfLaTeX does not know without more packages.'] : []),
        ...(/^(arabic|hebrew)$/.test(script) ? ['% Lines that run from right to left also need babel with its option bidi, or polyglossia.'] : []),
        `\\documentclass[11pt,${f.page.width === 12240 ? 'letterpaper' : 'a4paper'}]{article}`,
        '\\usepackage[margin=2.5cm]{geometry}',
        '\\usepackage{iftex}',
        '\\ifPDFTeX',
        '  \\usepackage[T1]{fontenc}',
        '  \\usepackage[utf8]{inputenc}',
        '  \\usepackage{lmodern}',
        '\\else',
        '  \\usepackage{fontspec}',
        ...(font && !asian ? [`  \\setmainfont{${font}} % or another font of your computer that has these letters`] : []),
        '\\fi',
        ...(asian ? [`\\ifXeTeX \\usepackage{xeCJK}\\setCJKmainfont{${font}}\\fi % or another font of your computer`, `\\ifLuaTeX \\usepackage{luatexja-fontspec}\\setmainjfont{${font}}\\fi`] : []),
        // Without its shorthands, which would turn a straight quotation mark and the letter after it into one sign.
        ...(tongue === 'de' ? ['\\usepackage[ngerman,shorthands=off]{babel} % "Abbildung", "Tabelle" and German hyphenation'] : []),
        `\\usepackage{amsmath,amssymb${has('esint') ? ',esint' : ''}${has('cancel') ? ',cancel' : ''}}`,
        ...['mathtools', 'mathrsfs', 'bm', 'braket', 'physics', 'siunitx', 'bbm', 'dsfont', 'xcolor'].filter(has).map(p => `\\usepackage{${p}}`),
        ...(has('mhchem') ? ['\\usepackage[version=4]{mhchem}'] : []),
        ...['array', 'booktabs', 'longtable', 'multirow', 'enumitem', 'graphicx'].filter(has).map(p => `\\usepackage{${p}}`),
        ...(has('ulem') ? ['\\usepackage[normalem]{ulem}'] : []),
        ...(has('hyperref') ? ['\\usepackage{hyperref}'] : []),
        ...(this.deep ? ['\\setcounter{secnumdepth}{5}'] : []),
        ...(title ? [`\\title{${title}}`, '\\author{}', '\\date{}'] : []),
        '',
        '\\begin{document}',
        ...(title ? ['\\maketitle', ''] : []),
        body.split(/(\\begin\{verbatim\}[\s\S]*?\\end\{verbatim\})/).map((s, i) => (i % 2 ? s : s.replace(/\n{3,}/g, '\n\n'))).join('').trim(),
        '',
        '\\end{document}',
        '',
      ].join('\n');
    }
  }

  // said: the first line, a comment; lost: how the places of unreadable equations are named.
  window.WriteLatex = { inline, display, write(file, said, lost) { words = lost; const w = new Writer(file); const text = w.document('', said); return { text, pictures: [...w.pictures], beyond: w.beyond }; } };
})();
