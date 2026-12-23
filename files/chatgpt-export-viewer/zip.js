/*
 * ZIP files for the ChatGPT export viewer. An export can have several gigabytes, most of them pictures, so nothing is
 * loaded whole: open() reads the list at the end of the file, stream() unpacks one entry while it is read, and write()
 * puts entries together from pieces that stay on the disk. An entry copied from the opened ZIP keeps its packed bytes.
 */
(() => {
  'use strict';

  const fail = (code, more) => Object.assign(new Error(code), { code, ...more });
  const view = async (blob, from, to) => new DataView(await blob.slice(from, to).arrayBuffer());
  const big = (data, at) => Number(data.getBigUint64(at, true));
  const LIST_END = 0x06054b50, LIST_END_64 = 0x06064b50, LIST_END_64_AT = 0x07064b50, LISTED = 0x02014b50, ENTRY = 0x04034b50;
  const FULL = 0xffffffff;

  // The entries of a ZIP: [{ name, size, packed, method, crc, at, blob }], folders left out.
  async function open(blob) {
    // The list's own address stands in the last 22 bytes, or before a comment of up to 64 KB.
    const tailAt = Math.max(0, blob.size - 65557), tail = await view(blob, tailAt, blob.size);
    // The comment may hold the same mark; the right one is that whose comment ends with the file.
    let end = -1;
    for (let i = tail.byteLength - 22; i >= 0; i--) {
      if (tail.getUint32(i, true) !== LIST_END) continue;
      if (end < 0) end = i;
      if (i + 22 + tail.getUint16(i + 20, true) === tail.byteLength) { end = i; break; }
    }
    if (end < 0) throw fail('cut');
    let count = tail.getUint16(end + 10, true), size = tail.getUint32(end + 12, true), at = tail.getUint32(end + 16, true);
    if (end >= 20 && tail.getUint32(end - 20, true) === LIST_END_64_AT) {
      const from = big(tail, end - 12), end64 = await view(blob, from, from + 56);
      if (end64.byteLength < 56 || end64.getUint32(0, true) !== LIST_END_64) throw fail('cut');
      count = big(end64, 32); size = big(end64, 40); at = big(end64, 48);
    }
    const list = await view(blob, at, at + size), entries = [];
    if (list.byteLength < size) throw fail('cut');
    for (let i = 0, p = 0; i < count; i++) {
      if (p + 46 > list.byteLength || list.getUint32(p, true) !== LISTED) throw fail('damaged');
      const field = at => list.getUint16(p + at, true), number = at => list.getUint32(p + at, true);
      const nameLength = field(28), extraLength = field(30), commentLength = field(32);
      const bytes = new Uint8Array(list.buffer, p + 46, nameLength);
      const entry = { name: new TextDecoder().decode(bytes).replace(/\\/g, '/'), method: field(10), locked: !!(field(8) & 1), crc: number(16), packed: number(20), size: number(24), at: number(42), blob };
      // Sizes past 4 GB stand in an extra field, each only if the short one is full.
      for (let e = p + 46 + nameLength, stop = e + extraLength; e + 4 <= stop;) {
        const kind = list.getUint16(e, true), length = list.getUint16(e + 2, true);
        if (kind === 1) {
          let v = e + 4;
          for (const key of ['size', 'packed', 'at']) if (entry[key] === FULL && v + 8 <= stop) { entry[key] = big(list, v); v += 8; }
        }
        e += 4 + length;
      }
      if (!entry.name.endsWith('/')) entries.push(entry);
      p += 46 + nameLength + extraLength + commentLength;
    }
    return entries;
  }

  // The bytes of an entry as they lie in the ZIP.
  async function packed(entry) {
    const head = await view(entry.blob, entry.at, entry.at + 30);
    if (head.byteLength < 30 || head.getUint32(0, true) !== ENTRY) throw fail('damaged');
    const from = entry.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    if (from + entry.packed > entry.blob.size) throw fail('cut');
    return entry.blob.slice(from, from + entry.packed);
  }

  async function stream(entry) {
    if (entry.locked) throw fail('locked');
    if (entry.method !== 0 && entry.method !== 8) throw fail('method');
    const bytes = await packed(entry);
    return entry.method ? bytes.stream().pipeThrough(new DecompressionStream('deflate-raw')) : bytes.stream();
  }

  // An entry as one block, to be opened as a ZIP itself. Stored ones stay on the disk; packed ones are held in memory.
  async function whole(entry) {
    if (!entry.locked && entry.method === 0) return packed(entry);
    return new Response(atMost(await stream(entry), 1e9)).blob();
  }
  // A stream that stops where it gets too large for the memory, whatever size the ZIP names.
  function atMost(stream, most) {
    let size = 0;
    return stream.pipeThrough(new TransformStream({ transform(bytes, to) { size += bytes.length; if (size > most) to.error(fail('large')); else to.enqueue(bytes); } }));
  }

  const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  const crcOn = (bytes, crc) => { for (let i = 0; i < bytes.length; i++) crc = TABLE[(crc ^ bytes[i]) & 255] ^ (crc >>> 8); return crc; };

  // One entry for write(): a text is packed, a File is read once for its checksum and stored, an entry of an opened ZIP
  // is taken over with its packed bytes.
  async function text(name, string) {
    const bytes = new TextEncoder().encode(string);
    const data = await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).blob();
    return { name, data, method: 8, crc: ~crcOn(bytes, -1) >>> 0, packed: data.size, size: bytes.length };
  }
  async function copy(name, source) {
    if (source.blob) return { name, data: await packed(source), method: source.method, crc: source.crc, packed: source.packed, size: source.size };
    let crc = -1;
    for (const reader = source.stream().getReader(); ;) { const { value, done } = await reader.read(); if (done) break; crc = crcOn(value, crc); }
    return { name, data: source, method: 0, crc: ~crc >>> 0, packed: source.size, size: source.size };
  }

  // entries: what text() and copy() gave. The simple form of the format ends at 4 GB and 65,535 files.
  function write(entries, date = new Date()) {
    const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1), day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    // A ZIP header, its fields of 2 and 4 bytes given as [size, value].
    const fields = all => {
      const data = new DataView(new ArrayBuffer(all.reduce((sum, [size]) => sum + size, 0)));
      let at = 0;
      for (const [size, value] of all) { if (size === 2) data.setUint16(at, value, true); else data.setUint32(at, value, true); at += size; }
      return data;
    };
    const parts = [], list = [];
    let at = 0, listed = 0;
    for (const entry of entries) {
      const name = new TextEncoder().encode(entry.name);
      const common = [[2, 20], [2, 0x800], [2, entry.method], [2, time], [2, day], [4, entry.crc], [4, entry.packed], [4, entry.size], [2, name.length], [2, 0]];
      parts.push(fields([[4, ENTRY], ...common]), name, entry.data);
      list.push(fields([[4, LISTED], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), name);
      at += 30 + name.length + entry.packed;
      listed += 46 + name.length;
      if (entries.length >= 0xffff) throw fail('tooMany');
      if (at + listed >= FULL || entry.size >= FULL) throw fail('tooMuch');
    }
    return new Blob([...parts, ...list, fields([[4, LIST_END], [2, 0], [2, 0], [2, entries.length], [2, entries.length], [4, listed], [4, at], [2, 0]])], { type: 'application/zip' });
  }

  self.Zip = { open, stream, whole, atMost, text, copy, write, fail };
})();
