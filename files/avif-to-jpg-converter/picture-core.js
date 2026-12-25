/*
 * Turns one picture file into JPG, PNG or WebP with the browser's own decoder and encoder. It runs in a worker, so that
 * the page stays free while a large picture is converted, and in the page itself where a browser has no canvas in
 * workers. It reads the file, draws it once and hands back the new file; nothing leaves the browser.
 */
const PictureCore = (() => {
  'use strict';

  // ---- what the file is, by its first bytes: names lie, and browsers go by the content too ------------------------------
  const text = (bytes, from, to) => String.fromCharCode(...bytes.subarray(from, to));
  const number = (bytes, at, size) => { let n = 0; for (let i = 0; i < size; i++) n = n * 256 + (bytes[at + i] || 0); return n; };

  function kind(bytes) {
    const at = (from, ...values) => values.every((value, i) => bytes[from + i] === value);
    if (at(0, 0xff, 0xd8, 0xff)) return 'jpg';
    if (at(0, 0x89, 0x50, 0x4e, 0x47)) return 'png';
    if (/^GIF8[79]a/.test(text(bytes, 0, 6))) return 'gif';
    if (text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 12) === 'WEBP') return 'webp';
    if (text(bytes, 0, 2) === 'BM') return 'bmp';
    if (at(0, 0, 0, 1, 0)) return 'ico';
    if (at(0, 0x49, 0x49, 0x2a, 0) || at(0, 0x4d, 0x4d, 0, 0x2a)) return 'tiff';
    if (at(0, 0xff, 0x0a) || text(bytes, 4, 8) === 'JXL ') return 'jxl';
    if (text(bytes, 0, 4) === '8BPS') return 'psd';
    if (text(bytes, 4, 8) === 'ftyp') {
      // The brands: AVIF and HEIC are the same container with another codec inside.
      const brands = text(bytes, 8, Math.min(number(bytes, 0, 4), 256)).match(/[\s\S]{4}/g) || [];
      if (brands.some(brand => brand === 'avif' || brand === 'avis')) return 'avif';
      if (brands.some(brand => /^(?:hei|hev|mif1|msf1)/.test(brand))) return 'heic';
    }
    if (/^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*|<!DOCTYPE svg[^>]*>\s*)*<svg[\s>]/i.test(text(bytes, 0, 1024).replace(/^\u00ef\u00bb\u00bf/, ''))) return 'svg';
    return '';
  }

  // Whether the file holds an animation, of which a JPG, PNG or WebP made here shows only the first picture.
  function animated(bytes, type) {
    if (type === 'avif') return text(bytes, 8, Math.min(number(bytes, 0, 4), 256)).includes('avis');
    if (type === 'webp') return text(bytes, 12, 16) === 'VP8X' && (bytes[20] & 2) > 0;
    if (type === 'png') {
      for (let at = 8; at < bytes.length; at += 12 + number(bytes, at, 4)) {
        const chunk = text(bytes, at + 4, at + 8);
        if (chunk === 'acTL') return true;
        if (chunk === 'IDAT') return false;
      }
    }
    if (type === 'gif') {
      const table = flags => (flags & 0x80 ? 3 << ((flags & 7) + 1) : 0);
      const skip = at => { while (bytes[at]) at += bytes[at] + 1; return at + 1; };
      let pictures = 0;
      for (let at = 13 + table(bytes[10]); at < bytes.length;) {
        if (bytes[at] === 0x21) at = skip(at + 2);
        else if (bytes[at] === 0x2c) { if (++pictures > 1) return true; at = skip(at + 11 + table(bytes[at + 9])); }
        else break;
      }
    }
    return false;
  }

  // A ZIP file needs this checksum of every file in it.
  const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  const crc32 = bytes => { let c = -1; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };

  // ---- one picture -------------------------------------------------------------------------------------------------------
  const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
  const problem = (code, more = {}) => Object.assign(new Error(code), { code, ...more });

  // A canvas takes paint and gives it back, unless it is larger than the browser can hold (it says so with no error) or
  // the browser hides canvases from pages, as Firefox does when it resists fingerprinting.
  const MARK = [12, 34, 56, 255];
  function paints(canvas, context) {
    try {
      context.fillStyle = `rgb(${MARK.slice(0, 3)})`;
      context.fillRect(canvas.width - 1, canvas.height - 1, 1, 1);
      const got = context.getImageData(canvas.width - 1, canvas.height - 1, 1, 1).data;
      return MARK.every((value, i) => Math.abs(value - got[i]) < 4);
    } catch { return false; }
  }

  // `tools` says how to decode a file and how to make a canvas: the worker and the page have different ways.
  // With `keep`, a JPEG asked for as JPG goes out as it came, byte for byte: saving it again would only cost quality. One
  // the browser cannot show goes out too, marked `unseen`: it may be too large for this browser and not for others.
  async function convert(file, { format, quality, background, keep }, tools) {
    let bytes;
    try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { throw problem('gone'); }
    if (!bytes.length) throw problem('empty');
    const type = kind(bytes), moves = animated(bytes, type), kept = !!keep && format === 'jpg' && type === 'jpg';
    if (!kept) bytes = null;

    let picture;
    try { picture = await tools.decode(file); } catch (error) {
      console.warn(file.name, error);
      if (kept) return { blob: new Blob([bytes], { type: TYPES.jpg }), crc: crc32(bytes), kind: type, kept, unseen: true };
      throw problem('unread', { kind: type });
    }
    const width = picture.naturalWidth || picture.width, height = picture.naturalHeight || picture.height;
    if (!width || !height) throw problem('unread', { kind: type });
    // WebP ends there, and Chrome would cut the rest of the picture off without a word.
    if (format === 'webp' && Math.max(width, height) > 16383) { picture.close?.(); throw problem('webp', { width, height }); }

    const scale = Math.min(1, 160 / Math.max(width, height));
    const small = tools.canvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    const result = (blob, crc, shown) => {
      const brush = small.getContext('2d');
      brush.imageSmoothingQuality = 'high';
      brush.drawImage(shown, 0, 0, small.width, small.height);
      return { blob, crc, kind: type, kept, width, height, moves, preview: small.transferToImageBitmap ? small.transferToImageBitmap() : small };
    };
    if (kept) {
      const same = result(new Blob([bytes], { type: TYPES.jpg }), crc32(bytes), picture);
      picture.close?.();
      return same;
    }

    // In memory of its own, not on the graphics card: many large pictures in a row would fill that.
    const canvas = tools.canvas(width, height), context = canvas.getContext('2d', { willReadFrequently: true });
    if (!paints(canvas, context)) {
      picture.close?.();
      const least = tools.canvas(1, 1);
      throw problem(paints(least, least.getContext('2d')) ? 'large' : 'blocked', { width, height });
    }
    context.clearRect(0, 0, width, height);
    // JPG has no transparency; without a colour underneath, transparent parts would turn black.
    if (format === 'jpg') { context.fillStyle = background; context.fillRect(0, 0, width, height); }
    context.drawImage(picture, 0, 0);
    picture.close?.();

    const blob = await tools.encode(canvas, TYPES[format], quality / 100).catch(() => null);
    if (blob?.type !== TYPES[format]) throw problem('large', { width, height });

    const made = result(blob, crc32(new Uint8Array(await blob.arrayBuffer())), canvas);
    canvas.width = canvas.height = 0; // gives the memory back at once
    return made;
  }

  // ---- the worker --------------------------------------------------------------------------------------------------------
  if (typeof WorkerGlobalScope !== 'undefined') {
    const tools = {
      decode: file => createImageBitmap(file, { imageOrientation: 'from-image' }),
      canvas: (width, height) => new OffscreenCanvas(width, height),
      encode: (canvas, type, quality) => canvas.convertToBlob({ type, quality }),
    };
    self.onmessage = async ({ data: { id, file, options } }) => {
      try {
        const result = await convert(file, options, tools);
        self.postMessage({ id, result }, result.preview ? [result.preview] : []);
      } catch (error) {
        self.postMessage({ id, error: { code: error.code || 'failed', kind: error.kind, width: error.width, height: error.height, said: String(error) } });
      }
    };
    let able = false;
    try { able = typeof createImageBitmap === 'function' && !!new OffscreenCanvas(1, 1).getContext('2d'); } catch { /* an older browser */ }
    self.postMessage({ able });
  }

  return { kind, crc32, convert };
})();
