// Pictures for the exported file, prepared in the export dialog.
// The bytes come from the chat page first: its content script fetches the picture with the user's own session.
// A picture on one of the chat site's own file hosts that the page may not read (no CORS) is fetched by the
// extension's background instead, which has host access to exactly those hosts. Pictures anywhere else on the web
// are never fetched. A picture is then checked (it must really be an image), and a very large one is scaled down
// and re-encoded so that Word, the print view and the web page stay light. What cannot be loaded (an expired link,
// a file that is too large or not a picture) comes back as an error, and the dialog puts a short note in its place.
(() => {
  const DS = self.DocShift = self.DocShift || {};

  const MAX_DOWNLOAD = 30 * 1024 * 1024;     // bytes; anything larger is not used
  const WORD_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif' };
  // Word and the web page: pictures up to this size go in unchanged; larger ones are scaled down.
  const FULL = { maxSide: 2400, maxBytes: 3 * 1024 * 1024 };
  // The print view receives the document through chrome.storage.session (10 MB in all), so its pictures are smaller.
  const PRINT = { maxSide: 1600, maxBytes: 900 * 1024 };
  const PRINT_SMALL = { maxSide: 1000, maxBytes: 350 * 1024, jpeg: 0.8 };
  const PRINT_BUDGET = 6 * 1024 * 1024;      // characters of base64 for all pictures of one print view

  const ascii = (b, at, s) => [...s].every((c, i) => b[at + i] === c.charCodeAt(0));
  // The real type, from the first bytes; the server's Content-Type is not trusted.
  function sniff(b) {
    if (b[0] === 0x89 && ascii(b, 1, 'PNG')) return 'image/png';
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
    if (ascii(b, 0, 'GIF8')) return 'image/gif';
    if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) return 'image/webp';
    if (ascii(b, 0, 'BM')) return 'image/bmp';
    if (ascii(b, 4, 'ftypavif') || ascii(b, 4, 'ftypavis')) return 'image/avif';
    const head = new TextDecoder().decode(b.subarray(0, 4096)).replace(/^\uFEFF/, '').trimStart();
    if (head.startsWith('<') && /<svg[\s>]/i.test(head)) return 'image/svg+xml';
    return '';
  }

  // The size an SVG asks for: width/height on its root, or else its viewBox, drawn at least 800 px wide.
  function svgSize(bytes) {
    const text = new TextDecoder().decode(bytes.subarray(0, 8192));
    const root = /<svg\b[^>]*>/i.exec(text);
    const attr = name => root && parseFloat((new RegExp('\\s' + name + '\\s*=\\s*["\']\\s*([\\d.]+)(px)?\\s*["\']', 'i').exec(root[0]) || [])[1]);
    let w = attr('width'), h = attr('height');
    const vb = root && /\sviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(root[0]);
    if (!(w > 0 && h > 0) && vb) { w = +vb[1]; h = +vb[2]; }
    if (!(w > 0 && h > 0)) { w = 800; h = 600; }
    const k = w < 800 ? 800 / w : 1;
    return { width: Math.round(w * k), height: Math.round(h * k) };
  }

  async function decode(bytes, mime) {
    if (mime !== 'image/svg+xml') {
      const bmp = await createImageBitmap(new Blob([bytes], { type: mime }));
      return { source: bmp, width: bmp.width, height: bmp.height, done: () => bmp.close() };
    }
    // An SVG goes through an <img>, where it can run no scripts and load nothing; it is drawn at the size it asks for.
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch (e) { URL.revokeObjectURL(url); throw e; }
    return { source: img, ...svgSize(bytes), done: () => URL.revokeObjectURL(url) };
  }

  async function encode(d, w, h, type, quality) {
    const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    const ctx = canvas.getContext('2d');
    if (type === 'image/jpeg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); } // JPEG has no transparency: white paper
    ctx.drawImage(d.source, 0, 0, w, h);
    const blob = canvas.convertToBlob ? await canvas.convertToBlob({ type, quality })
      : await new Promise((ok, no) => canvas.toBlob(b => (b ? ok(b) : no(new Error('encode'))), type, quality));
    return new Uint8Array(await blob.arrayBuffer());
  }

  // bytes -> { data, mime, type ('png'|'jpg'|'gif'), width, height } or { error }.
  // A PNG, JPEG or GIF within the limits is kept byte for byte (an animated GIF stays animated); anything else is
  // drawn again: PNG keeps transparency, and a photo that would make a heavy PNG is saved as JPEG.
  async function prepare(bytes, limits) {
    const mime = sniff(bytes);
    if (!mime) return { error: 'not_image' };
    let d;
    try { d = await decode(bytes, mime); } catch { return { error: 'not_image' }; }
    try {
      const { width, height } = d;
      if (!width || !height) return { error: 'not_image' };
      if (WORD_TYPES[mime] && !limits.jpeg && bytes.length <= limits.maxBytes && Math.max(width, height) <= limits.maxSide) {
        return { data: bytes, mime, type: WORD_TYPES[mime], width, height };
      }
      const k = Math.min(1, limits.maxSide / Math.max(width, height));
      const w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k));
      let data = null, out = 'image/png';
      if (mime !== 'image/jpeg' && !limits.jpeg) data = await encode(d, w, h, out);
      if (!data || data.length > limits.maxBytes) { out = 'image/jpeg'; data = await encode(d, w, h, out, limits.jpeg || 0.88); }
      return { data, mime: out, type: WORD_TYPES[out], width: w, height: h };
    } catch {
      return { error: 'not_image' };
    } finally {
      d.done();
    }
  }

  function dataUrlBytes(u) {
    const m = /^data:[^;,]*;base64,(.*)$/s.exec(u);
    if (!m) return null;
    const bin = atob(m[1]);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function toDataUrl(rec) {
    let s = '';
    for (let i = 0; i < rec.data.length; i += 0x8000) s += String.fromCharCode(...rec.data.subarray(i, i + 0x8000));
    return `data:${rec.mime};base64,${btoa(s)}`;
  }

  // io.page(src) -> { data: ArrayBuffer, url } or { error, url }: the chat page fetches the picture (and, for an
  // "asset:" id, first asks the site for its address). io.extension(url) -> bytes or null: the background, for the
  // site's own file hosts. Returns the original bytes, or { error }.
  async function fetchBytes(src, io) {
    if (src.startsWith('data:')) return { bytes: dataUrlBytes(src) };
    const got = await io.page(src);
    if (got.data) {
      if (got.data.byteLength > MAX_DOWNLOAD) return { error: 'too_large' };
      return { bytes: new Uint8Array(got.data), url: got.url };
    }
    if (got.url && got.error === 'blocked') {
      const bytes = await io.extension(got.url);
      if (bytes) return bytes.length > MAX_DOWNLOAD ? { error: 'too_large' } : { bytes, url: got.url };
    }
    return { error: got.error || 'failed' };
  }

  // Loads every picture once, four at a time. srcs: the distinct addresses; onProgress(done, total).
  // Returns Map(src -> record or { error }). For the print view the pictures are made smaller, and once their
  // total would not fit the view any more, the remaining ones get the error 'too_large'.
  async function loadAll(srcs, io, { forPrint = false, onProgress } = {}) {
    const results = new Map();
    const originals = new Map();
    let next = 0, done = 0;
    const worker = async () => {
      while (next < srcs.length) {
        const src = srcs[next++];
        let rec;
        try {
          const got = await fetchBytes(src, io);
          if (got.bytes) originals.set(src, got.bytes);
          rec = got.bytes ? await prepare(got.bytes, forPrint ? PRINT : FULL) : { error: got.error };
        } catch {
          rec = { error: 'failed' };
        }
        results.set(src, rec);
        onProgress?.(++done, srcs.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, srcs.length) }, worker));
    if (forPrint) await fitPrintBudget(srcs, results, originals);
    return results;
  }

  const b64 = rec => Math.ceil(rec.data.length / 3) * 4;
  async function fitPrintBudget(srcs, results, originals) {
    const ok = () => srcs.filter(s => results.get(s).data);
    const total = () => ok().reduce((n, s) => n + b64(results.get(s)), 0);
    if (total() <= PRINT_BUDGET) return;
    for (const s of ok()) {
      const small = await prepare(originals.get(s), PRINT_SMALL);
      if (small.data && small.data.length < results.get(s).data.length) results.set(s, small);
    }
    let used = 0;
    for (const s of ok()) {
      const n = b64(results.get(s));
      if (used + n > PRINT_BUDGET) results.set(s, { error: 'too_large' });
      else used += n;
    }
  }

  DS.images = { loadAll, prepare, sniff, toDataUrl, dataUrlBytes };
})();
