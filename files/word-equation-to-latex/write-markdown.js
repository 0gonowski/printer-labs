/*
 * The blocks of read-docx.js as Markdown with tables, footnotes and strikethrough as GitHub writes them, and with
 * formulas between dollar signs.
 */
(() => {
  'use strict';

  const { inText, beside } = window.ReadEquation;

  // Signs Markdown would take for its own, wherever they stand in a text.
  const escape = text => text.replace(/[\\`*[\]<$~]/g, '\\$&').replace(/_/g, (sign, i, all) => (/^[\p{L}\p{N}]_[\p{L}\p{N}]$/u.test(all.slice(Math.max(0, i - 1), i + 2)) ? sign : '\\_')).replace(/&(?=#?\w{1,30};)/g, '\\&').replace(/[\u200b\u2060\ufeff\u00ad]/g, '');
  // And those that count at the start of a line.
  const lineStart = text => text.replace(/^(\s*)(#{1,6}(?=\s|$)|[-+](?=\s|$)|={2,}|-{2,}|>|:{3,})/, '$1\\$2').replace(/^(\s*\d{1,9})([.)])(?=\s|$)/, '$1\\$2');

  const styled = r => r.t === 'text' && (r.b || r.i || r.s) && !r.code;
  // Markdown ends bold only where no letter follows a closing sign: "**Note:**text" would stay as it is typed. There the
  // colon goes outside the marks.
  const loosen = runs => runs.flatMap((r, i) => {
    if (!styled(r)) return [r];
    const before = runs[i - 1]?.t === 'text' ? runs[i - 1].text : '', after = runs[i + 1]?.t === 'text' ? runs[i + 1].text : '';
    let head = '', { text } = r, tail = '';
    if (/[\p{L}\p{N}]$/u.test(before) && !styled(runs[i - 1])) head = /^[^\p{L}\p{N}\s]*/u.exec(text)[0];
    text = text.slice(head.length);
    if (/^[\p{L}\p{N}]/u.test(after) && !styled(runs[i + 1])) tail = /[^\p{L}\p{N}\s]*$/u.exec(text)[0];
    const plain = part => (part ? [{ ...r, b: false, i: false, s: false, text: part }] : []);
    return [...plain(head), { ...r, text: text.slice(0, text.length - tail.length) }, ...plain(tail)];
  });

  // Lists of Markdown count 1. 2. 3. only: (a), iv. and 2.1 stand as text behind a bullet.
  const counted = item => item.format === 'decimal' && !item.steps && /^%\d[.)]?$/.test(item.text.trim());

  class Writer {
    constructor(file, how) { this.file = file; this.how = how; this.pictures = new Set(); this.notes = []; this.spans = 0; }

    math(eq, block, cell) {
      if (eq.lost) return `*[${this.how.lost[eq.lost] || this.how.lost.mathtype}]*${/^(field|unreadable)$/.test(eq.lost) && eq.text ? ` \`${eq.text.replace(/`/g, '\'').replace(/\|/g, cell ? '\\|' : '|')}\`` : ''}${eq.tag ? ` (${eq.tag})` : ''}`;
      const own = eq.latex.replace(/\\(?:begin|end)\{equation\*?\}/g, '').trim();
      let latex = (block ? own : inText(eq.latex)).replace(/<(?=[a-zA-Z/!?])/g, '< ') + (eq.tag ? (block ? ` \\tag{${eq.tag}}` : beside(eq.tag)) : '');
      const [open, close] = this.how.marks === 'brackets' ? (block ? ['\\[', '\\]'] : ['\\(', '\\)']) : block ? ['$$', '$$'] : ['$', '$'];
      // A | would end the cell. In the columns of an array it has no other name, so there it gets the backslash of Markdown.
      if (cell) latex = latex.replace(/(\\begin\{array\}\{[^{}]*\})|(\\?)\|( ?)/g, (all, columns, double, space, i) => (columns ? columns.replace(/\|/g, '\\|') : `${double ? '\\Vert' : '\\vert'}${space || (/[a-zA-Z]/.test(latex[i + all.length] || '') ? ' ' : '')}`));
      if (!block) return open + latex.trim() + close;
      // A row of a matrix that begins a line with + or - would become a list.
      return `${open}\n${latex.replace(/ \\\\ (?=\S)/g, () => ' \\\\\n').replace(/^\s*([-+])(?=\s)/gm, '{}$1')}\n${close}`;
    }

    runs(runs, cell) {
      // Bold and italic marks go around whole stretches, or **a****b** would stand in the text.
      let out = '', open = [], formula = false;
      const close = keep => { while (open.length && !keep.includes(open[open.length - 1])) { const m = open.pop(), space = /\s*$/.exec(out)[0]; out = out.slice(0, out.length - space.length) + m + space; } };
      for (const r of loosen(runs)) {
        // A formula ends at a dollar sign only where no digit and no other formula follows.
        if (formula && (r.t === 'math' || (r.t === 'text' && /^\d/.test(r.text)))) out += ' ';
        formula = r.t === 'math' && !r.eq.lost && this.how.marks !== 'brackets';
        if (r.t === 'br') { close([]); out += cell ? '<br>' : '\\\n'; continue; }
        if (r.t === 'math') { close([]); out += this.math(r.eq, false, cell); continue; }
        if (r.t === 'img') { this.pictures.add(r.picture); out += `![${escape(r.alt).replace(/\|/g, cell ? '\\|' : '|')}](images/${r.picture.name})`; continue; }
        if (r.t === 'note') { close([]); this.notes.push(r.blocks); out += `[^${this.notes.length}]`; continue; }
        const [, before, body, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(r.text);
        const want = [...(r.s ? ['~~'] : []), ...(r.b ? ['**'] : []), ...(r.i ? ['*'] : [])];
        if (!body) { out += out && !/\s$/.test(out) ? ' ' : ''; continue; }
        // Marks that stay open must be the first ones of the new run.
        const keep = open.filter((m, i) => want.includes(m) && open.slice(0, i).every(x => want.includes(x)));
        close(keep);
        out += before && !/\s$/.test(out) ? ' ' : '';
        for (const m of want) if (!open.includes(m)) { out += m; open.push(m); }
        let s;
        if (r.code) { const ticks = '`'.repeat(1 + Math.max(0, ...(body.match(/`+/g) || []).map(t => t.length))); s = `${ticks}${ticks.length > 1 ? ' ' : ''}${cell ? body.replace(/\|/g, '\\|') : body}${ticks.length > 1 ? ' ' : ''}${ticks}`; }
        else { s = escape(body); if (cell) s = s.replace(/\|/g, '\\|'); if (!out || out.endsWith('\n')) s = lineStart(s); }
        if (r.sup) s = `<sup>${s}</sup>`;
        if (r.sub) s = `<sub>${s}</sub>`;
        if (r.link) s = body === r.link && /^https?:/i.test(body) ? `<${body}>` : `[${s}](${r.link.replace(/[\s()<>\\|]/g, c => (/[()]/.test(c) ? '%' + c.charCodeAt(0).toString(16) : encodeURIComponent(c)))})`;
        out += s + (after ? ' ' : '');
      }
      close([]);
      return out.replace(/(?:\\\n)+$/, '').trim();
    }

    // Blocks as { text, item, tight }, joined with an empty line between them unless both belong to one tight list.
    blocks(blocks) {
      const out = [];
      let widths = []; // of the list marks above, for the indent of what stands under them
      let last = null;
      for (const b of blocks) {
        let text = this.block(b);
        if (text === null) continue;
        const item = b.item;
        let indent = '';
        if (item) {
          if (!item.more) {
            widths.length = Math.min(widths.length, item.level);
            while (widths.length < item.level) widths.push(widths.length ? 0 : 0);
            indent = ' '.repeat(widths.reduce((a, w) => a + w, 0));
            const plain = item.ordered && counted(item), mark = plain ? `${item.n}${/\)$/.test(item.text) ? ')' : '.'} ` : item.ordered ? `- ${escape(item.label)} ` : '- ';
            widths.push(plain ? mark.length : 2);
            text = mark + text;
          } else indent = ' '.repeat(widths.slice(0, item.level + 1).reduce((a, w) => a + w, 0));
          const inner = item.more ? indent : ' '.repeat(widths.reduce((a, w) => a + w, 0));
          text = indent + text.replace(/\n(?=.)/g, '\n' + inner);
        } else widths = [];
        if (out.length) {
          const tight = item && last?.item && !item.more && !last.item.more && last.k === 'p' && b.k === 'p';
          // Two lists of the same kind side by side would be read as one.
          const apart = item && last?.item && !item.more && item.level === 0 && item.id !== last.item.id && item.ordered === last.item.ordered && (!item.ordered || item.n === 1) && last.item.level === 0;
          out.push(apart ? '\n\n<!-- -->\n\n' : tight && !(item.level === 0 && item.id !== last.item.id) ? '\n' : '\n\n');
        }
        out.push(text);
        last = b;
      }
      return out.join('');
    }

    block(b) {
      switch (b.k) {
        case 'title': return b.runs.length ? `# ${this.runs(b.runs).replace(/\\?\n/g, ' ')}` : null;
        case 'heading': return b.runs.length ? `${'#'.repeat(Math.min(6, b.level + this.shift))} ${b.label ? escape(b.label) + ' ' : ''}${this.runs(b.runs).replace(/\\?\n/g, ' ')}` : null;
        case 'toc': return null;
        case 'rule': return '---';
        case 'math': return this.math(b.eq, true);
        case 'code': { const fence = '`'.repeat(Math.max(3, 1 + Math.max(0, ...(b.text.match(/`+/g) || []).map(t => t.length)))); return `${fence}\n${b.text}\n${fence}`; }
        case 'table': return this.table(b);
      }
      if (!b.runs?.length) return b.item ? '' : null;
      const text = this.runs(b.runs);
      return text && (b.quote ? text.replace(/^/gm, '> ') : text);
    }

    // A pipe table: one line for a row, so the paragraphs of a cell are divided by <br> and joined cells are repeated empty.
    table(t) {
      const width = Math.max(1, ...t.rows.map(r => r.skip + r.cells.reduce((n, c) => n + c.span, 0)));
      const cell = c => c.blocks.map(b => {
        if (c.head && b.runs) b = { ...b, runs: b.runs.map(r => ({ ...r, b: false })) }; // the first row is bold anyway
        if (b.k === 'table') { this.nested = true; return b.rows.map(r => r.cells.map(cell).join(' · ')).join('<br>'); }
        if (b.k === 'math') return this.math(b.eq, false, true);
        if (b.k === 'code') return b.text.split('\n').map(line => (line.trim() ? '`' + line.replace(/`/g, '\'').replace(/\|/g, '\\|') + '`' : '')).join('<br>');
        return (b.item && !b.item.more ? (b.item.ordered ? `${b.item.label} ` : '• ') : '') + (b.runs ? this.runs(b.runs, true) : '');
      }).filter(Boolean).join('<br>');
      const rows = t.rows.map((r, y) => { const out = Array(r.skip).fill(''); for (const c of r.cells) { if (c.span > 1 || c.merge) this.spans++; out.push(c.merge === 'more' ? '' : cell(y ? c : { ...c, head: true })); for (let i = 1; i < c.span; i++) out.push(''); } while (out.length < width) out.push(''); return out; });
      const sides = Array.from({ length: width }, (_, x) => { const list = t.rows.slice(1).map(r => { let at = r.skip; for (const c of r.cells) { if (at === x) return c.align; at += c.span; } return ''; }); return list.length && list.every(s => s === list[0]) ? list[0] : ''; });
      const line = cells => `| ${cells.join(' | ')} |`;
      return [line(rows[0]), `|${sides.map(s => ({ center: ':---:', right: '---:' }[s] || '---')).map(s => ` ${s} `).join('|')}|`, ...rows.slice(1).map(line)].join('\n');
    }

    document() {
      const titles = this.file.blocks.some(b => b.k === 'title' && b.runs.length);
      // Under a title of its own the headings go one level down.
      this.shift = titles && this.file.blocks.some(b => b.k === 'heading' && b.level === 1) ? 1 : 0;
      const body = this.blocks(this.file.blocks);
      let notes = '';
      for (let i = 0; i < this.notes.length; i++) notes += `${i ? '\n' : '\n\n'}[^${i + 1}]: ${this.blocks(this.notes[i]).replace(/\n(?=.)/g, '\n    ')}`;
      return `${body}${notes}\n`;
    }
  }

  // how: { marks: 'dollars' or 'brackets', lost: the names of unreadable equations }
  window.WriteMarkdown = { write(file, how) { const w = new Writer(file, how); const text = w.document(); return { text, pictures: [...w.pictures], spans: w.spans, nested: w.nested }; } };
})();
