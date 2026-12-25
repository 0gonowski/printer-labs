/*
 * Chats as Markdown files. ChatGPT writes its answers in Markdown, so they go into the file as they are, except that
 * formulas get the $ signs note apps read, citations become links, pictures on the web become links too (or the note app
 * would fetch them), HTML stays visible as on the page, and code that was left open is closed so that it does not swallow
 * the messages after it. What the person typed is plain text: signs that Markdown would swallow get a backslash.
 */
(() => {
  'use strict';

  const { protectMath } = self.DocShift.math;

  // ---- names ----------------------------------------------------------------------------------------------------------
  // A name Windows, macOS and Linux all take: none of the signs Windows refuses, no invisible ones, no device names.
  // Most disks take 255 bytes; an emoji has four.
  function safe(name, most = 200) {
    const clean = name.normalize('NFC').replace(/[\p{Cf}\p{Co}\p{Cs}]/gu, '').replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ').replace(/(?<=^|\s)\.+(?=\s|$)/g, ' ').replace(/\s+/g, ' ');
    let size = 0;
    const cut = [...clean].filter(sign => (size += sign < '\x80' ? 1 : new Blob([sign]).size) <= most).join('').replace(/^[.\s]+|[.\s]+$/g, '');
    return /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[\d¹²³])(?:\.|$)/i.test(cut) ? `_${cut}` : cut;
  }
  // The next free name in a folder where, as on Windows and macOS, capital letters make no difference.
  function namer() {
    const taken = new Set(), last = new Map();
    return (base, extension) => {
      const key = (base + extension).toLowerCase();
      let name = base + extension, n = last.get(key) || 1;
      while (taken.has(name.toLowerCase())) name = `${base} (${++n})${extension}`;
      last.set(key, n);
      taken.add(name.toLowerCase());
      return name;
    };
  }
  const day = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  // ---- texts ------------------------------------------------------------------------------------------------------------
  const fence = code => '`'.repeat(Math.max(3, ...[...code.matchAll(/^[ \t]*(`{3,})/gm)].map(m => m[1].length + 1)));
  const block = (code, language = '') => { const marks = fence(code); return `${marks}${language.replace(/[^\w+#.-]/g, '')}\n${code.replace(/\n$/, '')}\n${marks}`; };
  const quoted = text => text.split('\n').map(line => (line ? `> ${line}` : '>')).join('\n');
  const plain = text => text.replace(/\s+/g, ' ').trim().replace(/([\\`*_[\]<>#|$~])/g, '\\$1');

  // Each line with whether it is code; at the end the marks that close what was left open.
  function byLine(text, change) {
    let open = '';
    const out = text.replace(/\r\n?/g, '\n').split('\n').map((line, i, all) => {
      const marks = /^ {0,3}(?:> ?)*(?:[-*+] |\d+[.)] )?[ \t]*(`{3,}|~{3,})(.*)$/.exec(line);
      if (open) { if (marks && marks[1][0] === open[0] && marks[1].length >= open.length && !marks[2].trim()) open = ''; return line; }
      if (marks && !(marks[1][0] === '`' && marks[2].includes('`'))) { open = marks[1]; return line; }
      return change ? change(line, all[i + 1], all[i - 1]) : line;
    });
    if (open) out.push(open);
    return out.join('\n');
  }

  const outsideCode = (line, change) => line.split(/(`+[^`]+`+)/).map((piece, i) => (i % 2 ? piece : change(piece))).join('');

  // A prompt: its line ends stay line ends, a tag such as <div>, the stars of 2*3*4 and the lines of __init__ stay visible,
  // and a row of dashes makes no heading.
  const typed = text => byLine(text.trim(), (line, next, before) => {
    if (before?.trim() && /^ {0,3}(?:-+|=+)\s*$/.test(line)) return `\\${line.trimStart()}`;
    const [, start, rest] = /^(\s*(?:[*+-] +)?)(.*)$/s.exec(line);
    const shown = start + outsideCode(rest, piece => piece.replace(/\\(?=[!-/:-@[-`{-~])/g, '\\\\').replace(/<(?=[a-z/!?])/gi, '\\<').replace(/\*(?! )|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\$&'));
    return shown.trim() && next?.trim() && !/^\s*(?:#{1,6} |[-*+] |\d+[.)] |>|\|)/.test(shown) ? `${shown.trimEnd()}  ` : shown;
  });

  // An answer: \( … \) and \[ … \] become $ … $ and $$ … $$, code left alone, and a price beside a formula gets a backslash,
  // or the note app would take the text between two $ signs for a formula. A linked [1] keeps its brackets outside the
  // link, because [[1]] is a link to a note in Obsidian. A bracket or star written as a number (&#40;, see markdownOf in
  // chatgpt-answers.js) becomes a sign again.
  function answer(markdown, words) {
    const { text, math } = protectMath(markdown.trim());
    const formula = k => {
      const { source, latex } = math[k];
      if (/^\\\[/.test(source)) return `$$${source.slice(2, -2)}$$`;
      return /^\\\(/.test(source) ? `$${latex.replace(/\s*\n\s*/g, ' ')}$` : source;
    };
    const lines = byLine(text, line => outsideCode(line, piece => {
      const shown = piece
        .replace(/(?<!\])&#4([01]);/g, (all, n) => '()'[n]).replace(/&#(42|95|96);/g, (all, n) => `\\${String.fromCharCode(n)}`)
        .replace(/<(?=[a-z/!?])(?!https?:|mailto:|\/?(?:br|sup|sub|b|strong|i|em|u|s|del|kbd|mark)\s*\/?>)/gi, '\\<')
        .replace(/!\[(?=\])/g, `[${words.picture}`).replace(/!\[(?=[^\]\n]*\][([])/g, '[').replace(/!\[/g, '\\![')
        .replace(/\[\[(\d{1,3})\]\]\((https?:[^)\s]+)\)/g, '[[$1]($2)]');
      return math.length ? shown.replace(/(?<!\\)\$/g, '\\$') : shown;
    }));
    return lines.replace(/\ue000(\d+)\ue001/g, (all, k) => (math[k] ? formula(k) : all));
  }

  // ---- a chat ---------------------------------------------------------------------------------------------------------
  // words: the names of things in the page's language; options: { steps, others }, what to put in besides the messages, and
  // { single } for one of many chats in one file, where the front matter becomes a line under the title;
  // linked(id): the path of a picture or file that goes along, or ''.
  function part(p, words, linked) {
    if (p.step) {
      const label = `*${words.kinds[p.kind]}${p.name ? ` (${plain(p.name)})` : ''}*`;
      return quoted(`${label}\n\n${p.code === undefined ? answer(p.markdown, words) : block(p.code, p.language)}`);
    }
    if (p.text !== undefined) return typed(p.text);
    if (p.quote !== undefined) return quoted(typed(p.quote));
    if (p.markdown !== undefined) return answer(p.markdown, words);
    if (p.code !== undefined) return block(p.code, p.language);
    if (p.canvas) {
      const { title, kind, language, content, change } = p.canvas;
      const name = [title && plain(title), change && words[change]].filter(Boolean).join(', ');
      return ['---', name && `**${name}**`, kind === 'code' ? block(content, language) : answer(content, words), '---'].filter(Boolean).join('\n\n');
    }
    const thing = p.picture || p.file || p.voice, path = linked(thing.id);
    const name = plain(thing.name || thing.alt || '') || (p.voice ? words.voice : words.picture);
    if (path) return `${p.picture ? '!' : ''}[${name}](${path.split('/').map(encodeURIComponent).join('/').replace(/[()]/g, c => (c === '(' ? '%28' : '%29'))})`;
    return `*\\[${p.voice ? words.voice : `${p.picture ? words.picture : words.file}${thing.name || thing.alt ? `: ${name}` : ''}`}\\]*`;
  }

  function messages(all, words, options, linked) {
    return all.flatMap(({ role, parts, sources }) => {
      const texts = parts.filter(p => options.steps || !p.step).map(p => part(p, words, linked));
      if (!texts.length) return [];
      if (sources.length) texts.push(`**${words.sources}**`, sources.map(({ url, title }, i) => `${i + 1}. ${[title && plain(title), url && `<${url.replace(/[<>\s]/g, encodeURIComponent)}>`].filter(Boolean).join(' ')}`).join('\n'));
      return [`**${words[role]}**`, ...texts];
    });
  }

  function markdown(chat, words, options, linked = () => '') {
    const front = { title: chat.title || words.untitled, date: chat.created && day(chat.created), updated: chat.updated && day(chat.updated),
      source: chat.id && `https://chatgpt.com/c/${encodeURIComponent(chat.id)}`, model: chat.model, project: chat.project, gpt: chat.gpt };
    // A value in JSON's quotes is a value for the front matter's YAML too.
    const lines = Object.entries(front).filter(([, value]) => value).map(([key, value]) => `${key}: ${/date/.test(key) ? value : JSON.stringify(value)}`);
    const title = `# ${plain(chat.title || words.untitled)}`;
    const head = options.single ? [title, [front.date, front.model].filter(Boolean).join(' · ')] : [['---', ...lines, '---'].join('\n'), title];
    const out = [...head, ...messages(chat.messages, words, options, linked)];
    const others = options.others ? chat.others.map(other => [other, messages(other.messages, words, options, linked)]).filter(([, all]) => all.length) : [];
    if (others.length) out.push('---', `## ${words.others}`);
    for (const [{ of, to }, all] of others) out.push(`*${plain(words.versions[of && to ? of : 'loose'].replace('{text}', () => to))}*`, ...all);
    return `${out.filter(Boolean).join('\n\n')}\n`;
  }

  self.WriteMarkdown = { markdown, safe, namer, day };
})();
