/*
 * Reading a file on the page of the Markdown to Word converter (markdown-to-word-converter.html and its versions in
 * other languages). An opened file takes the whole width of the page, with its headings listed beside it; a text that was
 * typed or pasted stays next to its Markdown until somebody asks for this view. The browser's own print dialog prints the
 * document alone, or saves it as a PDF. converter.js, loaded after this file, draws the document and calls start().
 */
window.ReadingView = (() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const element = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text) e.textContent = text; return e; };
  const preview = $('preview'), box = $('answer'), option = document.querySelector('.conv-option'), optionText = option.querySelector('span');
  const OPTION = optionText.textContent;
  const conv = preview.closest('.conv'), bar = conv.querySelector('.conv-out .conv-bar');
  const HEADINGS = 'h1, h2, h3, h4, h5, h6';
  const MOST_LISTED = 300; // headings in the list; a longer text lists only its upper two levels

  let page = null;       // what converter.js gives start(): { say, drawAll, name, files }
  let wide = false;      // the document alone, or beside its Markdown
  let chosen = null;     // the same, as somebody asked for with the button; null: nobody has yet
  let filled = false;
  let arrived = false;   // a file has just been opened, and its document is not drawn yet
  let places = new Map(); // the name of a heading, as links in the text give it → the heading
  let view, print, outline, contents, next;

  // ---- the two views -----------------------------------------------------------------------------------------------
  // Called with every change of the text, before it is drawn. Typing never changes the view: the box would be gone.
  function arrange(hasText) {
    filled = hasText;
    if (!hasText) arrived = false;
    for (const control of [view, print]) control.hidden = !hasText;
    // The styles for paper hang on this class all the time: an iPhone says that printing is over before it has begun.
    document.documentElement.classList.toggle('prints', hasText);
    turn(hasText && (arrived ? chosen ?? true : wide));
    // The document is drawn from its start again. Until that is done the page keeps its height, and so the place in it.
    preview.style.minHeight = wide && !arrived ? `${preview.offsetHeight}px` : '';
  }
  function turn(now) {
    view.textContent = page.say(now ? 'beside' : 'wide');
    if (now === wide) return;
    wide = now;
    conv.classList.toggle('wide', wide);
    next.hidden = !wide;
    // How line breaks are read matters in both views, so its box goes along, with fewer words.
    if (wide) view.before(option); else box.after(option);
    optionText.textContent = wide ? page.say('keep') : OPTION;
    if (!wide) { outline.hidden = true; preview.style.minHeight = ''; }
  }

  // The document starts right under the page's header; of several files the row with their names stays in sight.
  const toTop = () => (page.files.count() > 1 ? $('drop') : bar).scrollIntoView({ block: 'start' });

  // The other view opens at the paragraph that was at the top of this one.
  function change() {
    const edge = (wide ? bar.getBoundingClientRect().bottom : preview.getBoundingClientRect().top) + 8;
    const block = [...preview.children].find(one => one.getBoundingClientRect().bottom > edge);
    turn(chosen = !wide);
    if (wide) drawn(false);
    (wide ? bar : conv).scrollIntoView({ block: 'start' });
    if (block && block !== preview.firstElementChild) {
      if (wide) scrollBy(0, block.getBoundingClientRect().top - bar.getBoundingClientRect().bottom - 8);
      else preview.scrollTop = block.offsetTop - preview.offsetTop - 8;
    }
    if (wide) page.drawAll();
  }

  // ---- headings ----------------------------------------------------------------------------------------------------
  // GitHub's name for a heading, which a link such as [Install](#install) goes by. A name used before gets a number. In
  // the page a heading is only numbered: its words are the reader's own, and browsers keep the addresses they visit.
  function nameHeadings(headings) {
    places = new Map();
    const times = new Map();
    for (const [i, heading] of headings.entries()) {
      const name = heading.textContent.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replace(/ /g, '-');
      let n = times.get(name) || 0, now = n ? `${name}-${n}` : name;
      while (places.has(now)) now = `${name}-${++n}`;
      times.set(name, n + 1);
      places.set(now, heading);
      heading.id = `part-${i + 1}`;
    }
  }
  const placeOf = link => {
    let name = link.getAttribute('href').split('#')[1];
    try { name = decodeURIComponent(name); } catch { /* not encoded */ }
    return places.get(name) || places.get(name.toLowerCase());
  };

  // Called when the document has been drawn; whole: to its end.
  function drawn(whole) {
    const headings = [...preview.querySelectorAll(HEADINGS)], level = heading => Number(heading.localName[1]);
    nameHeadings(headings);
    if (whole) preview.style.minHeight = '';
    if (arrived) { arrived = false; if (wide) toTop(); }
    // A link whose heading may still come waits for the rest of the document; one that leads nowhere is only words.
    for (const link of preview.querySelectorAll('a[href^="https:#"]')) {
      const place = placeOf(link);
      if (place) { link.href = `#${place.id}`; link.removeAttribute('target'); link.removeAttribute('rel'); }
      else if (whole) link.replaceWith(...link.childNodes);
    }
    if (!wide) return;
    const top = headings.reduce((least, heading) => Math.min(least, level(heading)), 6);
    const listed = (headings.length > MOST_LISTED ? headings.filter(heading => level(heading) < top + 2) : headings).filter(heading => heading.textContent.trim()).slice(0, MOST_LISTED);
    outline.hidden = listed.length < 3;
    contents.replaceChildren(...listed.map(heading => {
      const item = element('li'), link = element('a', '', heading.textContent.trim());
      item.dataset.depth = Math.min(level(heading) - top, 3);
      link.href = `#${heading.id}`;
      item.append(link);
      return item;
    }));
  }

  // ---- paper and PDF -----------------------------------------------------------------------------------------------
  // For Ctrl+P too. A PDF is called like the file, because browsers take its name from the page's title.
  let title = '';
  function beforePrint() {
    if (!filled) return;
    title = document.title;
    document.title = page.name();
    // A table whose words alone are wider than a sheet may break them. Its width is measured at 16 or 15 px and printed at
    // 10 points; a sheet of A4 or Letter has about 640 px between its margins.
    const tables = [...preview.querySelectorAll('.conv-table > table')];
    for (const table of tables) table.style.width = 'min-content';
    const size = parseFloat(getComputedStyle(preview).fontSize), broad = tables.map(table => table.offsetWidth * 13.3 / size > 640);
    tables.forEach((table, i) => { table.style.width = ''; table.parentElement.classList.toggle('broad', broad[i]); });
  }
  function afterPrint() {
    if (!title) return;
    document.title = title;
    title = '';
  }

  // ---- the start ---------------------------------------------------------------------------------------------------
  function start(given) {
    page = given;
    const control = (id, text) => { const b = element('button', 'mini', text); b.type = 'button'; b.id = id; b.hidden = true; return b; };
    view = control('view');
    print = control('print', page.say('print'));
    $('save').before(view, print);
    outline = element('nav');
    outline.id = 'outline';
    outline.hidden = true;
    outline.setAttribute('aria-label', page.say('contents'));
    const folded = outline.appendChild(element('details', 'fold'));
    folded.open = matchMedia('(min-width: 1001px)').matches;
    folded.append(element('summary', '', page.say('contents')), contents = element('ol'));
    const reading = element('div', 'conv-read');
    preview.replaceWith(reading);
    reading.append(outline, preview);
    next = element('div', 'conv-after');
    next.hidden = true;
    next.append($('conv-next').content.cloneNode(true));
    reading.after(next);

    view.addEventListener('click', change);
    preview.addEventListener('click', async event => {
      const link = event.target.closest('a[href^="https:#"]');
      if (!link) return;
      event.preventDefault();
      await page.drawAll();
      if (link.isConnected) link.click();
    });
    print.addEventListener('click', async () => {
      if (print.getAttribute('aria-busy')) return;
      print.setAttribute('aria-busy', 'true');
      await page.drawAll();
      print.removeAttribute('aria-busy');
      window.print();
    });
    addEventListener('beforeprint', beforePrint);
    addEventListener('afterprint', afterPrint);
  }

  // arrive: a file is being opened, and arrange() is called next.
  return { start, arrange, drawn, arrive: () => { arrived = true; }, isWide: () => wide };
})();
