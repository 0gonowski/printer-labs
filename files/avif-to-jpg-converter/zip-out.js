/*
 * Puts finished files into one ZIP. Pictures are compressed already, so they are stored as they are, and the ZIP is
 * made of references to them: no picture is read into memory a second time.
 */
window.ZipOut = (() => {
  'use strict';

  // The fields of a ZIP header, given as [size in bytes, value].
  function fields(...all) {
    const view = new DataView(new ArrayBuffer(all.reduce((sum, [size]) => sum + size, 0)));
    let at = 0;
    for (const [size, value] of all) { if (size === 2) view.setUint16(at, value, true); else view.setUint32(at, value, true); at += size; }
    return new Uint8Array(view.buffer);
  }

  // files: [{ name, blob, crc }], their names already unique. The plain ZIP format ends at 4 GB and 65,535 files.
  const fits = files => files.length < 65535 && files.reduce((sum, { name, blob }) => sum + blob.size + 2 * (3 * name.length + 60), 22) < 2 ** 32 - 1;

  function zip(files) {
    const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const day = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const parts = [], list = [];
    let offset = 0;
    for (const { name, blob, crc } of files) {
      const path = new TextEncoder().encode(name);
      const common = [[2, 20], [2, 0x800], [2, 0], [2, time], [2, day], [4, crc], [4, blob.size], [4, blob.size], [2, path.length], [2, 0]];
      const local = fields([4, 0x04034b50], ...common);
      parts.push(local, path, blob);
      list.push(fields([4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]), path);
      offset += local.length + path.length + blob.size;
    }
    const size = list.reduce((sum, part) => sum + part.length, 0);
    const end = fields([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0]);
    return new Blob([...parts, ...list, end], { type: 'application/zip' });
  }

  // Names every system can unpack, each used once: Windows forbids some signs and names, and takes A.jpg and a.jpg for
  // one file.
  const PICTURE = /(?:\.(?:avifs?|webp|a?png|p?jpe?g|jpe|pjp|jfif|gif|bmp|dib|ico|hei[cf]s?|tiff?))+$/i;
  function names(files, extension, fallback) {
    const used = new Set();
    return files.map(file => {
      const letters = [...file.name.normalize('NFC').replace(PICTURE, '')
        .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[\\/:*?"<>|]/g, '_')];
      while (new TextEncoder().encode(letters.join('')).length > 230) letters.pop(); // 255 bytes is the most Linux takes
      const base = letters.join('').trim().replace(/[. ]+$/, '').replace(/^(?:con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i, '$&_') || fallback;
      let name = `${base}.${extension}`;
      for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n}).${extension}`;
      used.add(name.toLowerCase());
      return name;
    });
  }

  return { zip, fits, names };
})();
