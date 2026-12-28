// Code shared by the content script, the swipe file, the watch report, the options page and the service worker:
// ad normalisation, reach and spend formatting, CSV/JSON building, file names, settings and plan limits.
(() => {
  // The first 60 ads of a search are free, for everything that counts ads: the page starts with 30, so nobody meets a
  // limit at the first click. reach: ads per search whose reach is revealed automatically; spend: those of them with an
  // estimated spend;
  // reports: advertiser reports, once and for all; watch: advertisers a free user can watch;
  // winners: likely winners listed per search; rank: loaded ads that sorting and the days and versions filters cover.
  const FREE = { csvRows: 60, bulkAds: 60, swipe: 25, loadAds: 60, reach: 60, spend: 3, reports: 1, watch: 1, winners: 3, rank: 60 };
  // The library also opens as /ads/library, with or without a question mark: the same addresses as in the manifest.
  const LIBRARY_PAGES = 'https://www.facebook.com/ads/library*';
  const LOAD_TARGETS = [100, 250, 500, 1000]; // choices for "Ads to load" on Pro; free has FREE.loadAds before them
  const MOST_ADS = Math.max(...LOAD_TARGETS);
  const WATCH_CAP = 300; // ads kept per snapshot of a watched advertiser
  // Spend estimate defaults: a typical cost per 1,000 impressions on Facebook and Instagram in the EU, and how many
  // times an average person sees the same ad. The user replaces both with their own numbers in the settings.
  const DEFAULTS = { fileTemplate: '{advertiser}_{id}_{n}', minDays: 0, media: 'all', hideDupes: false, cpm: 7, currency: 'EUR', frequency: 1.5, watchDaily: true };
  const CURRENCIES = ['EUR', 'USD', 'GBP', 'PLN', 'SEK', 'CZK', 'RON', 'CHF'];

  const t = (key, ...subs) => {
    try { return chrome.i18n.getMessage(key, subs.map(String)) || key; } catch { return key; }
  };

  const str = v => (typeof v === 'string' ? v : '');
  const pathOf = u => { try { const x = new URL(u); return x.origin + x.pathname; } catch { return u; } };
  // Dynamic creative and catalogue ads carry their versions as cards; Meta labels them "This ad has multiple versions".
  const VERSIONED_FORMATS = new Set(['DCO', 'DPA']);

  // Turns the raw object from Meta's JSON into the small, flat shape the rest of the code uses.
  function normalizeAd(raw) {
    const s = raw.snapshot || {};
    const cards = Array.isArray(s.cards) ? s.cards : [];
    const pool = [].concat(cards, s.videos || [], s.images || [], s.extra_videos || [], s.extra_images || [])
      .filter(c => c && typeof c === 'object');
    const media = [];
    const seen = new Set();
    for (const c of pool) {
      const video = str(c.video_hd_url) || str(c.video_sd_url);
      const image = str(c.original_image_url) || str(c.resized_image_url);
      const url = video || image;
      if (!url || seen.has(pathOf(url))) continue;
      seen.add(pathOf(url));
      media.push({ type: video ? 'video' : 'image', url, thumb: str(c.video_preview_image_url) || str(c.resized_image_url) || str(c.original_image_url) });
    }
    const first = cards[0] || {};
    // Dynamic product ads keep template placeholders such as {{product.name}} at the top level.
    const real = (top, card) => (top && !/\{\{/.test(top) ? top : str(card));
    const format = str(s.display_format);
    return {
      id: String(raw.ad_archive_id),
      advertiser: str(s.page_name) || str(raw.page_name),
      advertiserUrl: str(s.page_profile_uri),
      pageId: String(raw.page_id || s.page_id || ''),
      active: !!raw.is_active,
      start: Number(raw.start_date) || 0,
      end: Number(raw.end_date) || 0,
      platforms: Array.isArray(raw.publisher_platform) ? raw.publisher_platform.map(String) : [],
      format,
      text: real(str(s.body && s.body.text), first.body),
      headline: real(str(s.title), first.title),
      cta: str(s.cta_text) || str(first.cta_text),
      linkUrl: str(s.link_url) || str(first.link_url),
      count: Number(raw.collation_count) || 1,
      versions: VERSIONED_FORMATS.has(format) ? Math.max(1, cards.length) : 1,
      // Meta's own "Low impression count" label: fewer than 1,000 impressions, the two lowest steps of its scale
      // ("<100" is 0, "100 - 999" is 1). An ad without a published number has -1.
      lowImpressions: [0, 1].includes(raw.impressions_with_index && raw.impressions_with_index.impressions_index),
      // Meta marks the ads it publishes reach for: is_transparency_by_location_eligible for any region, the older
      // is_aaa_eligible for the EU alone (read when the first is missing). An ad with neither counts as eligible.
      reachEligible: (raw.is_transparency_by_location_eligible ?? raw.is_aaa_eligible) !== false,
      media,
      kind: media.some(m => m.type === 'video') ? 'video' : 'image',
    };
  }

  // Versions in the loosest sense the library shows: other ads using the same creative, or versions inside one ad.
  const versionsOf = ad => Math.max(ad.count || 1, ad.versions || 1);

  // Whole days the ad has been (or was) running. Inactive ads stop counting at their end date.
  function daysRunning(ad, nowSec = Date.now() / 1000) {
    if (!ad.start) return null;
    const stop = ad.active || !ad.end ? nowSec : Math.min(ad.end, nowSec);
    return Math.max(0, Math.floor((stop - ad.start) / 86400));
  }

  // ---------- likely winners ----------
  // An advertiser keeps paying for an ad that works and makes more versions of it. Meta publishes no sales, so this is
  // a sign, not proof. An ad can count when it is active and has run 30 days, or 7 days with at least 5 versions;
  // of those, the list keeps the best fifth of the ads searched (at least 3), because in most searches nearly every
  // ad Meta shows first has run for a month.
  const WIN = { days: 30, earlyDays: 7, earlyVersions: 5, share: 0.2, least: 3 };

  function isWinner(ad) {
    const days = daysRunning(ad) ?? 0;
    return ad.active && !ad.lowImpressions && (days >= WIN.days || (days >= WIN.earlyDays && versionsOf(ad) >= WIN.earlyVersions));
  }

  // Days count up to a year, so brand ads left on for years do not crowd out the rest; every doubling of the number
  // of versions adds half as much again.
  const winScore = ad => Math.min(daysRunning(ad) ?? 0, 365) * (1 + Math.log2(versionsOf(ad)) / 2);

  // Best first, each creative once. Every advertiser's best ad comes before anyone's second one, so one advertiser
  // with many ads does not fill the top of the list.
  function winnersOf(list) {
    const seen = new Set();
    const turns = new Map();
    return list.filter(isWinner).map(ad => ({ ad, score: winScore(ad) })).sort((a, b) => b.score - a.score)
      .filter(({ ad }) => { const k = creativeKey(ad); return seen.has(k) ? false : seen.add(k); })
      .slice(0, Math.max(WIN.least, Math.ceil(list.length * WIN.share)))
      .map(w => { const turn = turns.get(w.ad.pageId) || 0; turns.set(w.ad.pageId, turn + 1); return { ...w, turn }; })
      .sort((a, b) => a.turn - b.turn || b.score - a.score)
      .map(w => w.ad);
  }

  // Meta counts days in Pacific time, so the start date is shown the same way.
  const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });
  const formatDate = sec => (sec ? dateFmt.format(new Date(sec * 1000)) : '');
  // The user's own date, for what is made now: a report, the name of a file.
  const today = () => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

  const domainOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const adUrl = id => 'https://www.facebook.com/ads/library/?id=' + id;
  const advertiserUrl = pageId => 'https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&view_all_page_id='
    + encodeURIComponent(pageId) + '&search_type=page&media_type=all';

  // The library's results for a brand or a keyword. Meta's start page has no ads on it, and its search box stays off
  // until the user picks an ad category; an address with words goes past both. Without a country Meta takes the one the
  // user is in, which the browser's language does not tell: many people in Poland use an English browser.
  const searchUrl = (words, country) => 'https://www.facebook.com/ads/library/?active_status=active&ad_type=all'
    + (country ? '&country=' + country : '') + '&media_type=all&search_type=keyword_unordered&q=' + encodeURIComponent(words);

  // A ready search, for a first look at AdPluck. The word is an everyday product in the user's language, so the search is
  // about that language's country.
  const exampleUrl = () => searchUrl(t('exampleWord'), homeCountry());

  // The search box of the welcome page and the popup: a form with a label, a field and a button. `open` gets the address.
  function searchBox(form, open) {
    const field = form.querySelector('input');
    form.querySelector('label').textContent = t('searchWords');
    form.querySelector('button').textContent = t('searchShow');
    form.addEventListener('submit', e => {
      e.preventDefault();
      const words = field.value.trim();
      if (words) open(searchUrl(words)); else field.focus();
    });
    field.focus();
  }

  // The country in the browser's language ("pt-BR"), or the one its language is most spoken in ("pl" is PL).
  function homeCountry() {
    let region;
    try {
      const ui = new Intl.Locale(chrome.i18n.getUILanguage());
      const own = navigator.languages.map(l => new Intl.Locale(l)).find(l => l.language === ui.language && /^[A-Z]{2}$/.test(l.region || ''));
      ({ region } = own || ui.maximize());
    } catch { return 'US'; } // a language tag that is no language tag: "en-US@posix", or one typed in by hand
    // Spanish of Latin America names no country. Meta shows next to no ads in China, Russia and Iran, so there the search covers all countries.
    const country = { 419: 'MX', CN: 'ALL', RU: 'ALL', IR: 'ALL' }[region] || region;
    return /^[A-Z]{2,3}$/.test(country) ? country : 'US';
  }

  // An advertiser's name inside a sentence that runs from the right keeps its own direction, full stop included ("Nike, Inc.").
  const named = name => (XP.dir() === 'rtl' ? `\u2068${name}\u2069` : name);

  // Two ads with the same advertiser, wording and link are treated as the same creative.
  function creativeKey(ad) {
    const words = (ad.text + ad.headline).trim();
    const media = words ? '' : pathOf((ad.media[0] || {}).url || '');
    return [ad.pageId, ad.text, ad.headline, ad.linkUrl, media].join('\u0001');
  }

  // ---------- reach and estimated spend ----------

  // The regions Meta publishes reach for. ad.reach is { none: true }, or the figures of every region that has them,
  // { eu, uk, br }: each is { n: people reached, top: [[country, people], ...], ages: [[range, women, men, unknown], ...] }.
  const REGIONS = ['eu', 'uk', 'br'];
  const EU_COUNTRIES = new Set(['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV',
    'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK']);
  // The region a search is about, from its country; '' for "ALL" and for countries Meta publishes no reach for.
  const regionOf = country => (EU_COUNTRIES.has(country) ? 'eu' : { GB: 'uk', BR: 'br' }[country] || '');

  // An ad's figures by region. An ad saved to the swipe file up to AdPluck 1.1.3 holds the EU figures alone.
  const reachBy = ad => (ad.reach && typeof ad.reach.n === 'number' ? { eu: ad.reach } : ad.reach || {});
  // The regions that have figures: the search's own region first, then the largest reach first.
  const regionsIn = (figures, home) => REGIONS.filter(region => figures[region])
    .sort((a, b) => (b === home) - (a === home) || figures[b].n - figures[a].n);
  const hasReach = ad => regionsIn(reachBy(ad)).length > 0;

  const uiLang = () => { try { return chrome.i18n.getUILanguage(); } catch { return 'en'; } };
  const compact = n => new Intl.NumberFormat(uiLang(), { notation: 'compact', maximumFractionDigits: 1 }).format(n);
  const whole = n => new Intl.NumberFormat(uiLang(), { maximumFractionDigits: 0 }).format(n);
  const decimal = n => new Intl.NumberFormat(uiLang(), { maximumFractionDigits: 2 }).format(n);

  // Text for a region: tbReach is about the EU, tbReachUk and tbReachBr say the same about the UK and Brazil.
  const KEY_OF = { eu: '', uk: 'Uk', br: 'Br' };
  const tRegion = (key, region, ...subs) => t(key + KEY_OF[region], ...subs);
  const NAME_OF = { eu: 'rgEu', uk: 'rgUk', br: 'rgBr' };

  // An ad's reach as chips, one per region: the first says what the number is ("Brazil reach 75.5M"), the others
  // only name their region ("EU 553"), so three regions still fit on a card.
  const reachLabels = (ad, home) => regionsIn(reachBy(ad), home).map((region, i) => {
    const { n } = reachBy(ad)[region];
    return {
      region,
      text: i ? `${t(NAME_OF[region])} ${compact(n)}` : tRegion('tbReach', region, compact(n)),
      title: tRegion('tbReachTitle', region, whole(n), topCountries(ad) || '-'),
    };
  });

  // An ad's place when sorting by reach: the people reached in the search's own region or, when the search has none, in
  // all regions together; -1 (last) without a figure.
  function reachRank(ad, home) {
    const figures = reachBy(ad);
    const counted = (home ? [home] : REGIONS).filter(region => figures[region]);
    return counted.length ? counted.reduce((sum, region) => sum + figures[region].n, 0) : -1;
  }

  // The EU countries with the most people reached.
  function topCountries(ad) {
    const { eu } = reachBy(ad);
    if (!eu || !Array.isArray(eu.top)) return '';
    const sum = eu.top.reduce((a, [, n]) => a + n, 0) || 1;
    // Shares of the reach broken down by country; Meta's breakdown can be a little below the total.
    const total = Math.max(eu.n, sum);
    return eu.top.map(([c, n]) => `${c} ${Math.round(n / total * 100)}%`).join(', ');
  }

  // The Pro list of the upgrade dialog, with the line about what the user just ran into moved to the top. Its lines
  // name what is free as well, from the same limits the code keeps.
  const BULLET_NUMBERS = { pwB1: [FREE.reach, FREE.spend], pwB2: [FREE.watch], pwB3: [FREE.csvRows, FREE.bulkAds, FREE.swipe],
    pwB4: [MOST_ADS, FREE.loadAds], pwB6: [MOST_ADS, FREE.winners] };
  const BULLET_OF = { report: 'pwB5', reach: 'pwB1', watch: 'pwB2', rows: 'pwB3', load: 'pwB4', winners: 'pwB6' };
  // Meta publishes reach for the EU, the UK and Brazil only. A search with no such ads puts what Pro does for it
  // (every ad downloaded and exported) higher. Finding winning ads works for every search and comes first.
  // At a limit (`first` names it) three are enough: the dialog stays short, and its buttons fit on a small screen.
  function proBullets(first, reach = true) {
    const keys = reach ? ['pwB6', 'pwB5', 'pwB1', 'pwB2', 'pwB3'] : ['pwB6', 'pwB3', 'pwB2', 'pwB5', 'pwB1'];
    const top = BULLET_OF[first];
    return (top ? [top, ...keys.filter(k => k !== top)].slice(0, 3) : keys).map(k => t(k, ...(BULLET_NUMBERS[k] || [])));
  }

  // Age and gender of the people an ad reached in a region, as whole percentages of everyone in Meta's breakdown.
  // Several ads together (an advertiser report) are summed first. Null when Meta gave no breakdown.
  function audience(list, region) {
    const rows = new Map();
    for (const ad of [].concat(list)) {
      const figures = reachBy(ad)[region];
      if (!figures || !Array.isArray(figures.ages)) continue;
      for (const [range, f, m, u] of figures.ages) {
        const r = rows.get(range) || [range, 0, 0, 0];
        r[1] += f; r[2] += m; r[3] += u; rows.set(range, r);
      }
    }
    const all = [...rows.values()].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }));
    const total = all.reduce((s, r) => s + r[1] + r[2] + r[3], 0);
    if (!total) return null;
    const pct = n => Math.round(n / total * 100);
    // Age groups that round to 0% (Meta's "Unknown" is usually one) are left out.
    const ages = all.map(r => [r[0], pct(r[1] + r[2] + r[3]), pct(r[1]), pct(r[2])]).filter(r => r[1] > 0);
    const top = ages.reduce((a, b) => (b[1] > a[1] ? b : a));
    return { women: pct(all.reduce((s, r) => s + r[1], 0)), men: pct(all.reduce((s, r) => s + r[2], 0)), ages, topAge: top[0] };
  }

  // Estimated spend in the EU = EU reach × frequency × CPM ÷ 1000. An estimate from the user's own numbers, never
  // Meta's data. Not for the UK or Brazil: the user's CPM is the one they pay in the EU.
  function estimate(ad, est) {
    const { eu } = reachBy(ad);
    if (!est || !eu) return null;
    const cpm = Number(est.cpm); const freq = Number(est.frequency);
    if (!(cpm > 0) || !(freq > 0)) return null;
    return eu.n * freq * cpm / 1000;
  }

  // The mark after it keeps the "$" of "US$" on its side in a right-to-left line.
  const amount = (currency, digits, v) => new Intl.NumberFormat(uiLang(), { style: 'currency', currency, ...digits }).format(v)
    + (XP.dir() === 'rtl' ? '\u200e' : '');
  // Whole amounts, or the given number of decimal places (a CPM such as €7.00).
  const money = (v, currency, digits = 0) => amount(currency, { minimumFractionDigits: digits, maximumFractionDigits: digits }, v);
  // A short amount for a chip: €164K, €1.6M, €783, €7.8. A decimal stands only where it says something: below 10, and in
  // front of a word for thousands or millions, which some languages do not use for every size (German writes 23.895 €).
  function shortMoney(v, currency) {
    const short = { style: 'currency', currency, notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 };
    const worded = new Intl.NumberFormat(uiLang(), short).formatToParts(v).some(p => p.type === 'compact');
    return amount(currency, { ...short, maximumFractionDigits: worded || v < 10 ? 1 : 0 }, v);
  }
  // An estimate shown to two significant digits (€7,800 rather than €7,843), so it does not look more exact than it is.
  const roughMoney = (v, currency) => amount(currency, { maximumSignificantDigits: 2 }, v);

  // ---------- CSV and JSON ----------

  const COLUMNS = ['library_id', 'advertiser', 'advertiser_url', 'status', 'started', 'days_running', 'platforms', 'format',
    'ad_text', 'headline', 'cta', 'link_url', 'domain', 'ads_using_creative', 'media_urls', 'ad_library_url',
    'versions', 'low_impressions', 'eu_reach', 'eu_top_countries', 'est_eu_spend', 'est_eu_spend_currency',
    'eu_women_pct', 'eu_men_pct', 'eu_age_groups', 'br_reach', 'br_women_pct', 'br_men_pct', 'br_age_groups',
    'uk_reach', 'uk_women_pct', 'uk_men_pct', 'uk_age_groups'];

  // `est` holds the user's spend settings when the plan includes the estimate; otherwise the spend cells stay empty.
  function rowOf(ad, nowSec, est) {
    const days = daysRunning(ad, nowSec);
    const spend = estimate(ad, est);
    const reach = region => (reachBy(ad)[region] || { n: '' }).n;
    const aud = region => {
      const a = audience(ad, region);
      return a ? [a.women, a.men, a.ages.map(([r, p]) => `${r} ${p}%`).join(', ')] : ['', '', ''];
    };
    return [ad.id, ad.advertiser, ad.advertiserUrl, ad.active ? 'active' : 'inactive', formatDate(ad.start), days == null ? '' : days,
      ad.platforms.map(p => p.toLowerCase()).join(', '), ad.format, ad.text, ad.headline, ad.cta, ad.linkUrl, domainOf(ad.linkUrl),
      ad.count, ad.media.map(m => m.url).join(' | '), adUrl(ad.id),
      versionsOf(ad), ad.lowImpressions ? 'yes' : 'no', reach('eu'), topCountries(ad),
      spend == null ? '' : Math.round(spend), spend == null ? '' : est.currency,
      ...aud('eu'), reach('br'), ...aud('br'), reach('uk'), ...aud('uk')];
  }

  // Excel splits a CSV that is opened with a double click at the list separator of the computer's region: a semicolon
  // where the decimal mark is a comma. The browser's own language tells which region that is.
  const SEPARATOR = (() => {
    try { return new Intl.NumberFormat(navigator.language).formatToParts(1.5).some(p => p.type === 'decimal' && p.value === ',') ? ';' : ','; } catch { return ','; }
  })();
  const SPECIAL = new RegExp(`["${SEPARATOR}\\r\\n]`);

  // RFC 4180 quoting; a leading = + - @ is neutralised so spreadsheets do not run ad text as a formula.
  function cell(v) {
    let s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return SPECIAL.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  // A plain CSV from a header and rows. Excel would take a Library ID for a number, show it as 1.55E+15 and keep 15 of its
  // 16 digits: a tab in front of it makes it text there. The quotes keep the tab in its cell in programs that split at tabs.
  function csvOf(head, rows) {
    const id = head.indexOf('library_id');
    const line = r => r.map((v, i) => (i === id ? `"\t${v}"` : cell(v))).join(SEPARATOR);
    return '\ufeff' + [head.map(cell).join(SEPARATOR), ...rows.map(line)].join('\r\n') + '\r\n';
  }

  // `extra` adds columns: { column_name: ad => value }.
  function toCsv(ads, extra = {}, est = null) {
    const now = Date.now() / 1000;
    const head = COLUMNS.concat(Object.keys(extra));
    return csvOf(head, ads.map(ad => rowOf(ad, now, est).concat(Object.values(extra).map(f => f(ad)))));
  }

  function toJson(ads, est = null) {
    const now = Date.now() / 1000;
    return JSON.stringify(ads.map(ad => Object.fromEntries(rowOf(ad, now, est).map((v, i) => [COLUMNS[i], v]))), null, 2);
  }

  // File and folder names: no characters Windows rejects, no path tricks, bounded length.
  function sanitize(name, max = 60) {
    const clean = String(name || '').normalize('NFC')
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/\s+/g, '_').replace(/_+/g, '_').replace(/^[._]+|[._]+$/g, '');
    return clean.slice(0, max).replace(/[._]+$/, '');
  }

  function extensionOf(m) {
    let ext = '';
    try { ext = (new URL(m.url).pathname.match(/\.([a-z0-9]{2,4})$/i) || [])[1] || ''; } catch { /* keep default */ }
    return (ext || (m.type === 'video' ? 'mp4' : 'jpg')).toLowerCase();
  }

  // One entry per media file of the ad, named from the user's template.
  function mediaFiles(ad, template = DEFAULTS.fileTemplate) {
    const tpl = /\{id\}/.test(template) ? template : template + '_{id}';
    const withN = /\{n\}/.test(tpl) ? tpl : tpl + '_{n}';
    return ad.media.map((m, i) => {
      const base = withN.replace(/\{advertiser\}/g, sanitize(ad.advertiser) || 'ad').replace(/\{id\}/g, ad.id).replace(/\{n\}/g, String(i + 1));
      return { url: m.url, filename: (sanitize(base, 120) || ad.id + '_' + (i + 1)) + '.' + extensionOf(m) };
    });
  }

  async function loadSettings() {
    const { ap_settings } = await chrome.storage.local.get('ap_settings');
    return { ...DEFAULTS, ...(ap_settings || {}) };
  }

  async function keysWith(prefix) {
    const keys = chrome.storage.local.getKeys ? await chrome.storage.local.getKeys() : Object.keys(await chrome.storage.local.get(null));
    return keys.filter(k => k.startsWith(prefix));
  }
  const swipeKeys = () => keysWith('swipe:');
  const watchKeys = () => keysWith('watch:');

  // Saves text as a file through a temporary link; no extra permission and no size limit.
  function saveTextFile(filename, text, mime) {
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.documentElement.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  self.AP = {
    FREE, LIBRARY_PAGES, LOAD_TARGETS, MOST_ADS, WATCH_CAP, DEFAULTS, CURRENCIES, t, normalizeAd, versionsOf, daysRunning, WIN, winnersOf, audience, proBullets, formatDate, today,
    adUrl, advertiserUrl, searchUrl, exampleUrl, searchBox, creativeKey, named, REGIONS, regionOf, reachBy, regionsIn, hasReach, reachLabels, reachRank, tRegion, topCountries, estimate,
    compact, whole, decimal, money, shortMoney, roughMoney, toCsv, toJson, csvOf, sanitize, mediaFiles, loadSettings, swipeKeys, watchKeys, saveTextFile,
  };
})();
