// The mark that a picture was made with AI's help, and the code that finds it again. EU law asks for one that machines can
// read (AI Act, Art. 50(2)). A note in the file is lost as soon as a site saves the picture anew, so there are two marks:
//   put(canvas)               a pattern in the pixels, too faint to see, that lives through saving, resizing and cropping
//   file(blob, { painted })   the PNG or JPEG file with a note in it, where IPTC says such notes belong (in XMP)
//   note(painted)             that note by itself, for a film (lib/film.js)
//   check(blob)               looks for both in any picture: { metadata, painted, watermark, score }, found from a score of 1 on
// `painted`: true = AI painted the scene, false = the picture is the user's own and AI helped with the words, null = no note.
//
// The pattern is a square tile, repeated from the picture's top left corner on. A tile is a sum of some hundred waves with
// fixed phases that look random. To find it, the picture is taken apart into waves as well, and for every size and position
// that a tile can have we ask how well those waves agree with ours. In any other picture they agree only by chance.
(() => {
  const TILE = 256 / 1080; // the side of a tile, as a part of the picture's width

  // ---------- the pattern ----------

  let seed = 20261227; // never to be changed: pictures marked before would not be found again
  const random = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 2 ** 32; };

  // All waves that go `low` to `high` times across a tile: `x` times to the right and `y` times down.
  function pattern(low, high) {
    const waves = [];
    for (let y = -high; y <= high; y++) for (let x = 0; x <= high; x++) {
      const times = Math.hypot(x, y);
      if (times >= low && times <= high && (x || y > 0)) waves.push({ x, y, phase: random() * 2 * Math.PI });
    }
    return { waves, high, tiles: new Map() };
  }
  // One pattern in brightness, too fine to be seen, and one in blue, where the eye is weakest. The second is twice as coarse,
  // as JPEG and WebP keep colours at half the size; on a flat ground it is often all that they leave.
  const LIGHT = pattern(8, 20), BLUE = pattern(4, 10);

  // The pixels of a tile: 1 on average, at most 2.2. The waves are summed along the rows first and then down the columns,
  // which takes milliseconds; wave by wave it would be a second.
  function tile({ waves, high, tiles }, size) {
    if (tiles.has(size)) return tiles.get(size);
    const lines = 2 * high + 1, re = new Float64Array(lines * size), im = new Float64Array(lines * size), sum = new Float64Array(size * size);
    for (const { x, y, phase } of waves) for (let i = 0; i < size; i++) {
      const to = (y + high) * size + i, angle = phase + 2 * Math.PI * x * i / size;
      re[to] += Math.cos(angle); im[to] += Math.sin(angle);
    }
    for (let l = 0; l < lines; l++) for (let y = 0; y < size; y++) {
      const angle = 2 * Math.PI * (l - high) * y / size, cos = Math.cos(angle), sin = Math.sin(angle);
      for (let x = 0; x < size; x++) sum[y * size + x] += re[l * size + x] * cos - im[l * size + x] * sin;
    }
    const even = Math.sqrt(2 / waves.length);
    tiles.set(size, sum.map(v => Math.max(-2.2, Math.min(2.2, v * even))));
    return tiles.get(size);
  }

  const round = v => (v + 99.5 | 0) - 99; // Math.round takes too long for two million pixels
  const byte = v => (v < 0 ? 0 : v > 255 ? 255 : v);

  // Writes the pattern into a finished picture.
  function put(canvas) {
    const { width, height } = canvas, context = canvas.getContext('2d'), image = context.getImageData(0, 0, width, height);
    const pixels = new Uint32Array(image.data.buffer); // red is the lowest byte of a pixel, then green, blue and opacity
    const size = Math.round(width * TILE), light = tile(LIGHT, size), blue = tile(BLUE, size);
    // The picture in cells of 8 × 8 pixels: how bright they are, how blue, and how rough, which is the usual step from a pixel
    // to the next. A step counts as 12 at most: letters are a few large ones on a calm ground, and would show the pattern there.
    const line = Math.ceil(width / 8) + 2, cells = line * (Math.ceil(height / 8) + 2); // with a rim of one cell around them
    const brights = new Float32Array(cells), blues = new Float32Array(cells), roughs = new Float32Array(cells).fill(12);
    for (let top = 0, cell = line + 1; top < height; top += 8, cell += 2) for (let left = 0; left < width; left += 8, cell++) {
      const right = Math.min(width, left + 8), bottom = Math.min(height, top + 8);
      let n = 0, sum = 0, sumBlue = 0, steps = 0;
      for (let y = top; y < bottom; y += 2) for (let x = left, last = -1; x < right; x += 2) { // every fourth pixel tells enough
        const p = pixels[y * width + x], b = p >>> 16 & 255, bright = ((p & 255) + 2 * (p >>> 8 & 255) + b) / 4;
        n++; sum += bright; sumBlue += b;
        if (last >= 0) steps += Math.min(12, Math.abs(bright - last));
        last = bright;
      }
      brights[cell] = sum / n / 255; blues[cell] = sumBlue / n / 255; roughs[cell] = steps / n;
    }
    for (let top = 0, cell = line + 1; top < height; top += 8, cell += 2) for (let left = 0; left < width; left += 8, cell++) {
      const right = Math.min(width, left + 8), bottom = Math.min(height, top + 8);
      // A rough place hides more. The calmest neighbour decides, so that nothing shows on a flat ground beside it. In the dark
      // less is written: there one step of 255 is a far larger part of the light, or of the blue in it, than on a bright ground.
      let rough = 12;
      for (let c = cell - line; c <= cell + line; c += line) rough = Math.min(rough, roughs[c - 1], roughs[c], roughs[c + 1]);
      const a = Math.min(2.4, 0.28 + 0.2 * brights[cell] + 0.25 * rough), b = Math.min(2, 0.3 + 0.4 * blues[cell] + 0.02 * rough ** 2);
      for (let y = top; y < bottom; y++) {
        const row = y % size * size;
        for (let x = left, i = y * width + left; x < right; x++, i++) {
          const p = pixels[i], colour = p & 0xffffff;
          if (colour === 0 || colour === 0xffffff) continue; // black and white stay clean
          const t = row + x % size, change = round(a * light[t]), more = change + round(b * blue[t]);
          pixels[i] = p & 0xff000000 | byte((p >>> 16 & 255) + more) << 16 | byte((p >>> 8 & 255) + change) << 8 | byte((p & 255) + change);
        }
      }
    }
    context.putImageData(image, 0, 0);
  }

  // ---------- the note in the file ----------

  const note = painted => `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/${painted ? 'compositeWithTrainedAlgorithmicMedia' : 'composite'}" Iptc4xmpExt:AISystemUsed="AdPluck ad maker"/>
</rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;

  // The checksum at the end of every part of a PNG file.
  function crc(bytes) {
    let c = -1;
    for (const byte of bytes) { c ^= byte; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xEDB88320 : 0); }
    return ~c;
  }
  const four = n => new Uint8Array([n >>> 24, n >>> 16, n >>> 8, n]);

  async function file(blob, { painted = true } = {}) {
    const bytes = new Uint8Array(await blob.arrayBuffer()), text = new TextEncoder();
    const insert = (at, ...parts) => new Blob([bytes.subarray(0, at), ...parts, bytes.subarray(at)], { type: blob.type });
    if (blob.type === 'image/png') {
      const body = text.encode('iTXtXML:com.adobe.xmp\0\0\0\0\0' + note(painted));
      return insert(33, four(body.length - 4), body, four(crc(body))); // 33: behind the signature and the header
    }
    if (blob.type !== 'image/jpeg') throw new Error(`Cannot write a note into ${blob.type}`);
    const body = text.encode('http://ns.adobe.com/xap/1.0/\0' + note(painted)), length = body.length + 2;
    return insert(bytes[3] === 0xE0 ? 4 + bytes[4] * 256 + bytes[5] : 2, new Uint8Array([0xFF, 0xE1, length >> 8, length]), body); // 0xE0: JFIF's own part comes first
  }

  // ---------- finding ----------

  // The Fourier transform of `n` numbers, a power of two, from `at` on; the result takes their place.
  const tables = new Map();
  function fourier(re, im, n, at = 0) {
    if (!tables.has(n)) {
      const swap = new Uint32Array(n);
      for (let i = 1; i < n; i++) swap[i] = (swap[i >> 1] >> 1) | (i & 1 ? n / 2 : 0);
      const angles = Float64Array.from(swap, (_, i) => -2 * Math.PI * i / n);
      tables.set(n, { swap, cos: angles.map(Math.cos), sin: angles.map(Math.sin) });
    }
    const { swap, cos, sin } = tables.get(n);
    for (let i = 0; i < n; i++) if (swap[i] > i) {
      const a = at + i, b = at + swap[i], x = re[a], y = im[a];
      re[a] = re[b]; im[a] = im[b]; re[b] = x; im[b] = y;
    }
    for (let half = 1, step = n / 2; half < n; half *= 2, step /= 2) for (let start = at; start < at + n; start += 2 * half) for (let k = 0; k < half; k++) {
      const a = start + k, b = a + half, c = cos[k * step], s = sin[k * step], x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }

  // The mean of the numbers around each one, `r` to every side; beyond the rim its numbers go on.
  function around(numbers, width, height, r) {
    const smooth = (from, lines, line, length, step) => {
      const to = new Float32Array(from.length);
      for (let l = 0; l < lines; l++) {
        const at = i => l * line + Math.max(0, Math.min(length - 1, i)) * step;
        let sum = 0;
        for (let i = -r; i <= r; i++) sum += from[at(i)];
        for (let i = 0; i < length; i++) { to[at(i)] = sum / (2 * r + 1); sum += from[at(i + r + 1)] - from[at(i - r)]; }
      }
      return to;
    };
    return smooth(smooth(numbers, height, width, width, 1), width, 1, height, width);
  }

  // The waves of a picture that is `width` × `height` pixels large, in the mix [r, g, b] of its colours. Its middle is at 0;
  // the waves stand column by column, `across` × `down` of them, the right half only: the left one repeats it.
  function look(picture, width, height, [r, g, b]) {
    const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    context.fillStyle = '#fff'; context.fillRect(0, 0, width, height); // behind a transparent picture
    context.imageSmoothingQuality = 'high'; context.drawImage(picture, 0, 0, width, height);
    const p = context.getImageData(0, 0, width, height).data, plane = new Float32Array(width * height);
    for (let i = 0; i < plane.length; i++) plane[i] = r * p[4 * i] + g * p[4 * i + 1] + b * p[4 * i + 2];
    const ground = around(plane, width, height, 5);
    // Powers of two for the transform, with empty room beside the picture: then some wave is near each one we ask for.
    const across = 2 ** Math.ceil(Math.log2(1.5 * width)), down = 2 ** Math.ceil(Math.log2(1.5 * height)), columns = across / 2 + 1;
    const lineRe = new Float32Array(height * across), lineIm = new Float32Array(height * across), re = new Float32Array(columns * down), im = new Float32Array(columns * down);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const v = plane[y * width + x] - ground[y * width + x];
        lineRe[y * across + ((x - (width >> 1)) & (across - 1))] = v / (Math.abs(v) + 0.25); // up or down counts, hardly how far: edges would drown the pattern
      }
      fourier(lineRe, lineIm, across, y * across);
    }
    for (let x = 0; x < columns; x++) {
      for (let y = 0; y < height; y++) { const to = x * down + ((y - (height >> 1)) & (down - 1)); re[to] = lineRe[y * across + x]; im[to] = lineIm[y * across + x]; }
      fourier(re, im, down, x * down);
    }
    // Every wave is measured against its neighbours: what knitting or a grid puts into a few of them must not outweigh the rest.
    const strength = re.map((v, i) => Math.sqrt(v * v + im[i] * im[i])), usual = around(strength, down, columns, 4);
    for (let i = 0; i < re.length; i++) { const even = strength[i] ? Math.min(2 / strength[i], 1 / usual[i]) : 0; re[i] *= even; im[i] *= even; }
    return { width, height, across, down, re, im };
  }

  // How well the waves agree with tiles of this size, where 1 is usual by chance: in the best of 64 × 64 positions, and with the
  // first tile in the picture's corner, where `put` lays it. `scale` and `weight` belong to the pattern that is looked for.
  function agreement(looks, size) {
    const re = new Float32Array(64 * 64), im = new Float32Array(64 * 64);
    let power = 0;
    for (const { waves, scale, weight, width, height, across, down, ...found } of looks) for (const { x, y, phase } of waves) {
      const right = Math.round(x * across / (size * scale)), below = Math.round(y * down / (size * scale));
      if (right > across / 2 || Math.abs(below) >= down / 2) continue; // too fine for this look
      const at = right * down + (below & (down - 1)), a = weight * found.re[at], b = weight * found.im[at], to = x * 64 + (y & 63);
      const angle = phase + 2 * Math.PI * (x * (width >> 1) + y * (height >> 1)) / (size * scale), cos = Math.cos(angle), sin = Math.sin(angle);
      re[to] += a * cos + b * sin; im[to] += b * cos - a * sin; // turned back by our phase, all of them point the same way
      power += a * a + b * b;
    }
    const chance = Math.sqrt(power / 2) || 1, lineRe = new Float32Array(64), lineIm = new Float32Array(64);
    let best = 0, corner = 0;
    for (let x = 0; x <= LIGHT.high; x++) fourier(re, im, 64, x * 64);
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) { lineRe[x] = re[x * 64 + y]; lineIm[x] = im[x * 64 + y]; }
      fourier(lineRe, lineIm, 64);
      if (y === 0) corner = lineRe[0] / chance;
      for (let x = 0; x < 64; x++) best = Math.max(best, lineRe[x] / chance);
    }
    return { best, corner };
  }

  async function find(picture) {
    const long = Math.max(picture.width, picture.height), short = Math.min(picture.width, picture.height);
    let best = 0, corner = 0, tried = 0, shrink = Math.min(2, 1365 / long, 682 / short);
    // Three times, each at half the size of the one before: a tile is small in a whole ad and large in a piece cut out of it.
    for (let i = 0; i < 3 && short * shrink >= 48; i++, shrink /= 2) {
      const width = Math.round(picture.width * shrink), height = Math.round(picture.height * shrink), own = width * TILE;
      const looks = [
        { ...LIGHT, scale: 1, weight: 1, ...look(picture, width, height, [0.299, 0.587, 0.114]) },
        { ...BLUE, scale: 0.5, weight: 1.5, ...look(picture, Math.round(width / 2), Math.round(height / 2), [-0.169, -0.331, 0.5]) },
      ];
      if (own >= 90 && own < 180) corner = agreement(looks, own).corner; // for a picture that was not cropped
      for (let tiles = long * shrink / 180; tiles < long * shrink / (i ? 90 : 56); tiles += 0.0225) {
        best = Math.max(best, agreement(looks, long * shrink / tiles).best);
        if (++tried % 64 === 0) await new Promise(ok => setTimeout(ok)); // so that the page stays alive
      }
    }
    return { best, corner };
  }

  // The limits, 6.5 for `best` and 4 for `corner`, are higher than chance goes: 832 pictures without the mark (photos, screenshots,
  // text, knitting, grids, halftones), each at two sizes and searched for two patterns, came to 6.4 and 3.3 at most. By the
  // spread of their scores, at most 1 in 2000 would pass. Of 180 marked ads these were found (December 2026):
  //   100%  saved as JPEG 90 to 50; a screenshot; up to 30% cut off a side; a border; words over 15%; light or contrast ± 10%
  //    95%  saved as WebP 75
  //   resized and saved as JPEG 75: 100% from 1440 down to 720 px wide, 99% at 540, 94% at 320
  //   cut and saved as JPEG 75: 99% when 15% went off every side, 96% when 30% did
  // 27 of the 30 misses are drawings or cut-outs on one flat colour, where a pattern this faint is rounded away. What loses the
  // mark: mirroring, turning by 2° or more, stretching by a tenth.
  async function check(blob) {
    const text = new TextDecoder('latin1').decode(await blob.arrayBuffer());
    const painted = /trainedAlgorithmicMedia/i.test(text) ? true : /AISystemUsed/.test(text) ? false : null;
    const picture = await createImageBitmap(blob), { best, corner } = await find(picture), score = Math.max(best / 6.5, corner / 4);
    picture.close();
    return { metadata: painted !== null, painted, watermark: score >= 1, score };
  }

  self.Mark = { put, file, note, check };
})();
