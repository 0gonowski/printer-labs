/*
 * The part of LaTeX around the formulas, for the LaTeX to Word converter: headings, bold and italic text, lists, tables,
 * code, links, accents and a paper's own \newcommand short forms, turned into Markdown, which read-answer.js reads next.
 * Layout, bibliographies and packages are left alone: a command it does not know stays in the text, and the page says so.
 */
window.ReadLatex = (() => {
  'use strict';

  const BLOCKS = 'theorem|lemma|proof|definition|proposition|corollary|remark|example|abstract';
  const STRUCTURE = new RegExp(`^[ \\t]*\\\\(?:documentclass|usepackage|(?:sub)*section\\*?\\s*\\{|(?:re)?newcommand|DeclareMathOperator|def\\\\|item\\b|begin\\{(?:document|itemize|enumerate|description|tabular\\*?|figure|table|center|verbatim|lstlisting|${BLOCKS})\\*?\\})`, 'm');

  // Whether a text is LaTeX with a structure of its own, not Markdown that mentions it in a formula or in code.
  function is(text) {
    const prose = text.replace(/^ {0,3}(```|~~~)[\s\S]*?(?:^ {0,3}\1|$(?![\s\S]))/gm, '').replace(/`[^`\n]+`/g, '').replace(/\\begin\{(verbatim|lstlisting)\}[\s\S]*?\\end\{\1\}/g, '\\begin{$1}');
    return STRUCTURE.test(prose) && !/^#{1,6} \S/m.test(prose);
  }

  // Finds the text in the braces that open at a place in s, and where it ends; null when they do not close. All pairs
  // are found in one go, so a text full of braces nobody closed is read as fast as any other.
  function braces(s) {
    let ends = null;
    return at => {
      if (s[at] !== '{') return null;
      if (!ends) {
        ends = new Map();
        const open = [];
        for (let i = 0; i < s.length; i++) {
          if (s[i] === '\\') i++;
          else if (s[i] === '{') open.push(i);
          else if (s[i] === '}' && open.length) ends.set(open.pop(), i);
        }
      }
      return ends.has(at) ? { text: s.slice(at + 1, ends.get(at)), end: ends.get(at) + 1 } : null;
    };
  }

  // Replaces \name[…]{…}{…} with what write makes of the texts in braces.
  function command(s, name, args, write) {
    const find = new RegExp(`\\\\${name}(?![a-zA-Z])\\*?[ \\t]{0,9}(?:\\[[^\\]\\n]*\\])?[ \\t]{0,9}(?=\\{)`, 'g'), group = braces(s);
    let out = '', from = 0;
    for (let m; (m = find.exec(s));) {
      const values = [];
      let at = find.lastIndex;
      for (let next; values.length < args && (next = group(at)); at = next.end) values.push(next.text);
      if (values.length < args) continue;
      out += s.slice(from, m.index) + write(...values);
      from = find.lastIndex = at;
    }
    return out + s.slice(from);
  }

  // The definitions of \newcommand, \DeclareMathOperator and a plain \def, put in place wherever they are used.
  function expand(s) {
    const own = [], group = braces(s);
    const define = /\\(?:(?:re)?newcommand|providecommand|DeclareMathOperator|def)(\*?)\s*\{?\\([a-zA-Z]+)\}?\s*(?:\[(\d)\])?\s*(?:\[([^\]\n]*)\])?\s*(?=\{)/g;
    let out = '', from = 0;
    for (let m; (m = define.exec(s));) {
      const body = group(define.lastIndex);
      if (!body) continue;
      own.push({ name: m[2], args: Number(m[3] || 0), first: m[4], body: m[0].startsWith('\\Declare') ? `\\operatorname${m[1]}{${body.text}}` : body.text });
      out += s.slice(from, m.index);
      from = define.lastIndex = body.end;
    }
    out += s.slice(from);
    // Twice, because one short form may use another.
    for (let round = 0; round < 2; round++) {
      for (const { name, args, first, body } of own) {
        const fill = values => body.replace(/#(\d)/g, (all, n) => values[n - 1] ?? all);
        if (first === undefined) out = args ? command(out, name, args, (...values) => fill(values)) : out.replace(new RegExp(`\\\\${name}(?![a-zA-Z])`, 'g'), () => body);
        // A first argument with a default is written in square brackets, or left out.
        else out = out.replace(new RegExp(`\\\\${name}(?![a-zA-Z])(?:\\[([^\\]\\n]*)\\])?${'\\{([^{}]*)\\}'.repeat(args - 1)}`, 'g'), (all, given, ...rest) => fill([given ?? first, ...rest.slice(0, args - 1)]));
      }
    }
    return out;
  }

  const MARKS = { '"': '\u0308', "'": '\u0301', '`': '\u0300', '^': '\u0302', '~': '\u0303', c: '\u0327', v: '\u030c', H: '\u030b' };
  const LETTERS = { ss: 'ß', o: 'ø', O: 'Ø', l: 'ł', L: 'Ł', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', aa: 'å', AA: 'Å' };
  // In an address % and ~ mean themselves; they travel as these two characters until the text is read.
  const PERCENT = '\ue1f2', TILDE = '\ue1f3';

  // Before the formulas are set aside: only the document's text, without comments, with its code in fences.
  function open(text) {
    const s = expand(text
      .replace(/\\begin\{(verbatim|lstlisting)\}(?:\[[^\]]*\])?\n?([\s\S]*?)\\end\{\1\}/g, (all, kind, code) => `\n\`\`\`\n${code.replace(/\s+$/, '')}\n\`\`\`\n`)
      .split(/(^```[\s\S]*?^```$)/m).map((part, i) => (i % 2 ? part : part
        .replace(/\\verb\*?([^a-zA-Z\s*])(.*?)\1/g, '`$2`')
        .replace(/\\(?:url|href)\{[^{}\n]*\}/g, address => address.replace(/\\?%/g, PERCENT).replace(/~/g, TILDE))
        // A comment runs from % to the end of its line. After a digit it is a percent sign somebody forgot to escape:
        // better a comment too many in the file than a sentence too few.
        .replace(/^((?:[^%`\\\n]|\\[\s\S]|(?<=\d)%|`[^`\n]*`)*)%.*$/gm, '$1')
        .replace(/``/g, '“').replace(/''/g, '”')
        .replace(/\{\\(["'`^~])\s?([A-Za-z])\}|\\(["'`^~])(?:\{([A-Za-z])\}|([A-Za-z]))|\\([cvH])\{([A-Za-z])\}/g,
          (all, a, b, c, d, e, f, g) => ((b || d || e || g) + MARKS[a || c || f]).normalize('NFC'))
        .replace(/\\(ss|ae|AE|oe|OE|aa|AA|o|O|l|L)(?![a-zA-Z])(?:\{\}| )?/g, (all, letter) => LETTERS[letter])
        // The indent of a LaTeX source means nothing, and in Markdown it would mean code.
        .replace(/^[ \t]+/gm, ''))).join(''));
    const [, before, body] = /^([\s\S]*?)\\begin\{document\}([\s\S]*?)(?:\\end\{document\}|$(?![\s\S]))/.exec(s) || [null, '', s];
    const about = name => { let found = ''; command(before || body, name, 1, value => { found = value; return ''; }); return found.replace(/\\(?:\\|and\b|today\b)/g, ' ').replace(/\\thanks\{[^{}]*\}/g, '').replace(/\s+/g, ' ').trim(); };
    const [title, author, date] = ['title', 'author', 'date'].map(about);
    const head = [title && `# ${title}`, author, date].filter(Boolean).join('\n\n');
    return `${head}\n\n${['title', 'author', 'date'].reduce((t, name) => command(t, name, 1, () => ''), body)}`;
  }

  function table(body) {
    const rows = body.replace(/\\(?:hline|toprule|midrule|bottomrule|(?:cline|cmidrule)(?:\([a-z]+\))?\{[^}]*\})/g, '').split(/\\\\(?:\[[^\]\n]*\])?/)
      .map(row => command(row, 'multicolumn', 3, (n, how, text) => text).split(/(?<!\\)&/).map(cell => cell.replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|')))
      .filter(cells => cells.some(Boolean));
    if (!rows.length) return '';
    const wide = Math.max(...rows.map(cells => cells.length));
    const line = cells => `| ${Array.from({ length: wide }, (_, i) => cells[i] || '').join(' | ')} |`;
    return `\n\n${[line(rows[0]), `|${' --- |'.repeat(wide)}`, ...rows.slice(1).map(line)].join('\n')}\n\n`;
  }

  // Bold, italic and typewriter text, also in Markdown that borrows it from LaTeX.
  function styles(text) {
    let s = text;
    // From the outside in, so that bold inside italic text is found too.
    for (let round = 0; round < 3; round++) {
      s = command(s, 'textbf', 1, t => (t.trim() ? `**${t.trim()}**` : ''));
      s = command(s, '(?:textit|emph|textsl)', 1, t => (t.trim() ? `*${t.trim()}*` : ''));
      s = command(s, 'texttt', 1, t => `\`${t.replace(/\\([%&_#$])/g, '$1')}\``);
      s = command(s, '(?:underline|textsc|textrm|textsf|textnormal|mbox)', 1, t => t);
    }
    return s;
  }

  // After the formulas have been set aside, so none of this touches them.
  function close(text) {
    let s = text;
    for (const [name, marks] of [['chapter', '#'], ['section', '##'], ['subsection', '###'], ['subsubsection', '####']]) {
      s = command(s, name, 1, title => `\n\n${marks} ${title.replace(/\s+/g, ' ').trim()}\n\n`);
    }
    s = command(s, 'paragraph', 1, title => `\n\n**${title.trim()}** `);
    s = styles(s);
    s = command(s, 'href', 2, (url, name) => `[${name}](${url})`);
    s = command(s, 'url', 1, url => `<${url}>`);
    s = command(s, 'footnote', 1, note => ` (${note.trim()})`);
    s = command(s, 'includegraphics', 1, name => `*[${name}]*`);
    s = command(s, 'caption', 1, name => `\n\n*${name.trim()}*\n\n`);
    s = command(s, '(?:cite[tp]?|(?:eq|auto|c)?ref)', 1, key => `[${key}]`);
    s = command(s, '(?:label|vspace|hspace|bibliographystyle|bibliography|documentclass|usepackage|input|thispagestyle|pagestyle)', 1, () => '');
    s = s.replace(/\\begin\{(tabular|longtable)\}(?:\[[a-z]\])?\{((?:[^{}]|\{[^{}]*\})*)\}([\s\S]*?)\\end\{\1\}/g, (all, kind, columns, body) => table(body))
      .replace(/\\begin\{(tabular\*|tabularx)\}\{[^{}]*\}\{((?:[^{}]|\{[^{}]*\})*)\}([\s\S]*?)\\end\{\1\}/g, (all, kind, columns, body) => table(body));
    // Lists: each \item gets the mark and the indent of the list it is in.
    const lists = [];
    s = s.replace(/(?:(?<!\s)\s+)?\\(?:(begin|end)\{(itemize|enumerate|description)\}(?:\[[^\]]*\])?\s*|item\b\s*(?:\[([^\]]*)\])?[ \t]*)/g, (all, edge, kind, label) => {
      if (edge === 'begin') { lists.push(kind); return lists.length === 1 ? '\n\n' : ''; }
      if (edge === 'end') { lists.pop(); return `\n\n${'   '.repeat(lists.length)}`; }
      return `\n${'   '.repeat(Math.max(0, lists.length - 1))}${lists[lists.length - 1] === 'enumerate' ? '1.' : '-'} ${label ? `**${label}** ` : ''}`;
    });
    return s.replace(new RegExp(`\\\\begin\\{(${BLOCKS})\\*?\\}(?:\\[([^\\]\\n]*)\\])?\\s*`, 'g'), (all, kind, name) => `\n\n**${kind[0].toUpperCase()}${kind.slice(1)}${name ? ` (${name})` : ''}.** `)
      .replace(new RegExp(`\\\\(?:begin|end)\\{(?:center|figure|table|quote|quotation|flushleft|flushright|minipage|thebibliography|${BLOCKS})\\*?\\}(?:\\[[^\\]\\n]*\\]|\\{[^{}\\n]*\\})*`, 'g'), '\n\n')
      .replace(/\\(?:maketitle|centering|noindent|newpage|clearpage|tableofcontents|small|footnotesize|large|Large|normalsize|bigskip|medskip|smallskip|par|hfill|appendix|qed|today)\b[ \t]*/g, '')
      .replace(/\\\\(?:\[\d[^\]\n]*\])?[ \t]*\n?/g, '  \n')
      .replace(/\\(La)?TeX\b(?:\{\}|\\(?= ))?/g, (all, la) => `${la || ''}TeX`).replace(/\\l?dots\b(?:\{\})?/g, '…')
      .replace(/(?<=[\p{L}\d,.)”] ?)---(?= ?[\p{L}\d“(])/gu, '—').replace(/(?<=\d|\s)--(?=\d|\s)/g, '–')
      .replace(/(?<![\\~])~(?!~)/g, '\u00a0').replace(/\\([%&{}])/g, '$1').replace(/\\[,;:!]/g, ' ')
      .replaceAll(PERCENT, '%').replaceAll(TILDE, '~');
  }

  return { is, open, styles, close };
})();
