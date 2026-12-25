/*
 * Looks at one design and makes the larger copy of it. It runs in a worker, after picture-core.js of the picture
 * converter, whose file kinds and checksum it uses. Nothing it reads leaves the browser.
 *
 * look: the size in pixels, where the artwork is inside the file, whether the background is transparent, and what a
 *       seller finds out too late: a white or chequered background that is part of the picture, tiny leftovers beside the
 *       artwork (Redbubble's sticker cutter goes around them), a nearly invisible haze.
 * make: the same artwork on a canvas of the chosen size.
 */
(() => {
  'use strict';

  const FAINT = 26;        // of 255: under 10% opaque, which nobody sees on a white page
  const PREVIEW = 176;     // pixels, for a box of 88 on a sharp screen
  const STRIP = 512;       // rows read at a time, so that a large design is not in memory twice
  const SPOTS = 12;        // more small spots than this are part of the drawing: stars, snow, splashes of paint
  const LARGEST = 13500;   // the longest side Redbubble accepts

  const problem = (code, more = {}) => Object.assign(new Error(code), { code, ...more });
  const canvasOf = (width, height) => {
    const canvas = new OffscreenCanvas(width, height), context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw problem('large');
    context.imageSmoothingQuality = 'high';
    return { canvas, context };
  };

  const latin = bytes => new TextDecoder('latin1').decode(bytes);

  // The size a PNG or JPEG states, for a picture too large for this browser to open.
  function stated(bytes, kind) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    if (kind === 'png' && bytes.length > 24) return { width: view.getUint32(16), height: view.getUint32(20) };
    if (kind !== 'jpg') return null;
    for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff;) {
      const mark = bytes[at + 1];
      if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
      at += 2 + view.getUint16(at + 2);
    }
    return null;
  }

  async function open(file) {
    let head;
    try { head = new Uint8Array(await file.slice(0, 1 << 21).arrayBuffer()); } catch { throw problem('gone'); }
    if (!head.length) throw problem('empty');
    const kind = PictureCore.kind(head);
    // Firefox opens half a PNG and leaves the rest empty, which would pass for a transparent design.
    if (kind === 'png' && !latin(await file.slice(-65536).arrayBuffer()).includes('IEND')) throw problem('damaged', { kind });
    try { return { kind, picture: await createImageBitmap(file, { imageOrientation: 'from-image' }) }; } catch (error) {
      const size = stated(head, kind);
      // Half a file also has a size at its start; only one too large for a browser is worth an answer without a look.
      if (size && size.width * size.height > 100e6) return { kind, size };
      throw problem(kind ? 'damaged' : 'unknown', { kind, said: String(error) });
    }
  }

  // ---- where the artwork is ------------------------------------------------------------------------------------------------
  // Goes over every pixel once. The file is also divided into tiles, a few hundred along its longer side, which are
  // counted: tiles that hang together are one part of the drawing, and a tiny part away from the rest is a spot.
  function scan(picture) {
    const { width, height } = picture, { context } = canvasOf(width, Math.min(STRIP, height));
    const tile = Math.max(4, Math.ceil(Math.max(width, height) / 400)), across = Math.ceil(width / tile);
    const tiles = new Uint32Array(across * Math.ceil(height / tile));
    const box = { left: width, top: height, right: -1, bottom: -1 }, seen = { ...box };
    const wider = (one, x1, x2, y) => { one.left = Math.min(one.left, x1); one.right = Math.max(one.right, x2); one.top = Math.min(one.top, y); one.bottom = y; };
    let clear = false;
    for (let from = 0; from < height; from += STRIP) {
      const rows = Math.min(STRIP, height - from);
      context.clearRect(0, 0, width, STRIP);
      context.drawImage(picture, 0, -from);
      const { data } = context.getImageData(0, 0, width, rows);
      for (let row = 0; row < rows; row++) {
        const y = from + row, line = Math.floor(y / tile) * across;
        let first = -1, last = -1, firstSeen = -1, lastSeen = -1;
        for (let x = 0, at = row * width * 4 + 3; x < width; x++, at += 4) {
          const alpha = data[at];
          if (alpha < FAINT) clear = true;
          if (!alpha) continue;
          if (first < 0) first = x;
          last = x;
          tiles[line + Math.floor(x / tile)]++;
          if (alpha < FAINT) continue;
          if (firstSeen < 0) firstSeen = x;
          lastSeen = x;
        }
        if (first >= 0) wider(box, first, last, y);
        if (firstSeen >= 0) wider(seen, firstSeen, lastSeen, y);
      }
    }
    return { clear, box, seen, spots: clear ? spots(tiles, across, tile) : [] };
  }

  function spots(tiles, across, tile) {
    const down = tiles.length / across, met = new Uint8Array(tiles.length), parts = [];
    let all = 0;
    for (let start = 0; start < tiles.length; start++) {
      if (!tiles[start] || met[start]) continue;
      const part = { pixels: 0, left: across, top: down, right: 0, bottom: 0 }, next = [start];
      met[start] = 1;
      while (next.length) {
        const at = next.pop(), x = at % across, y = (at - x) / across;
        part.pixels += tiles[at];
        part.left = Math.min(part.left, x); part.right = Math.max(part.right, x);
        part.top = Math.min(part.top, y); part.bottom = Math.max(part.bottom, y);
        for (let j = Math.max(0, y - 1); j <= Math.min(down - 1, y + 1); j++) {
          for (let i = Math.max(0, x - 1); i <= Math.min(across - 1, x + 1); i++) {
            const other = j * across + i;
            if (tiles[other] && !met[other]) { met[other] = 1; next.push(other); }
          }
        }
      }
      all += part.pixels;
      parts.push(part);
    }
    const tiny = parts.filter(part => part.pixels < all / 2000 && part.right - part.left < 3 && part.bottom - part.top < 3);
    if (!tiny.length || tiny.length > SPOTS || tiny.length === parts.length) return [];
    return tiny.map(part => ({ x: (part.left + part.right + 1) / 2 * tile, y: (part.top + part.bottom + 1) / 2 * tile }));
  }

  // ---- a background that is part of the picture -------------------------------------------------------------------------------
  // Read from four lines just inside the edges. One colour along all of them is a background; two greys taking turns at
  // even distances are the squares that programs show for "transparent", saved or drawn into the picture.
  function background(picture) {
    const { width, height } = picture, inset = Math.min(3, Math.floor(Math.min(width, height) / 4));
    const { context } = canvasOf(Math.max(width, height), 1);
    const line = (x, y, w, h) => {
      const length = Math.max(w, h);
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, length, 1);
      if (h > 1) context.setTransform(0, 1, 1, 0, 0, 0); // a column is drawn lying down
      context.drawImage(picture, x, y, w, h, 0, 0, w, h);
      return context.getImageData(0, 0, length, 1).data;
    };
    const lines = [line(0, inset, width, 1), line(0, height - 1 - inset, width, 1), line(inset, 0, 1, height), line(width - 1 - inset, 0, 1, height)];

    const [red, green, blue] = lines[0];
    let same = 0, all = 0;
    for (const data of lines) {
      for (let at = 0; at < data.length; at += 4) {
        all++;
        if (Math.abs(data[at] - red) < 10 && Math.abs(data[at + 1] - green) < 10 && Math.abs(data[at + 2] - blue) < 10) same++;
      }
    }
    if (same / all > .97) return Math.min(red, green, blue) > 244 ? 'white' : Math.max(red, green, blue) < 14 ? 'black' : 'colour';
    return lines.filter(chequered).length > 1 ? 'chequered' : 'picture';
  }

  function chequered(data) {
    const greys = [];
    for (let at = 0; at < data.length; at += 4) {
      const most = Math.max(data[at], data[at + 1], data[at + 2]);
      if (most - Math.min(data[at], data[at + 1], data[at + 2]) > 14) continue;
      greys.push(data[at + 1]);
    }
    if (greys.length < data.length / 4 * .9) return false;
    const sorted = Float32Array.from(greys).sort(), dark = sorted[Math.floor(sorted.length * .15)], light = sorted[Math.floor(sorted.length * .85)];
    if (light - dark < 10 || light - dark > 140) return false;
    const middle = (dark + light) / 2, runs = [];
    let near = 0, length = 0;
    for (let i = 0; i < greys.length; i++) {
      if (Math.min(Math.abs(greys[i] - dark), Math.abs(greys[i] - light)) < (light - dark) * .3) near++;
      if (i && greys[i] > middle !== greys[i - 1] > middle) { runs.push(length); length = 0; }
      length++;
    }
    if (near < greys.length * .85) return false;
    const whole = runs.slice(1); // the first square may be cut by the edge
    if (whole.length < 5) return false;
    const usual = [...whole].sort((a, b) => a - b)[Math.floor(whole.length / 2)];
    return usual > 2 && whole.filter(run => Math.abs(run - usual) <= Math.max(1.5, usual * .3)).length > whole.length * .75;
  }

  // ---- one design ----------------------------------------------------------------------------------------------------------------
  // A canvas gives back what was painted, unless the browser hides canvases from pages, as Firefox can, or the canvas is
  // larger than the browser can hold, which it does not say.
  function honest(canvas, context) {
    const x = canvas.width - 1, y = canvas.height - 1;
    context.fillStyle = 'rgb(12, 34, 56)';
    context.fillRect(x, y, 1, 1);
    const got = context.getImageData(x, y, 1, 1).data;
    context.clearRect(x, y, 1, 1);
    return got[0] === 12 && got[1] === 34 && got[2] === 56 && got[3] === 255;
  }

  async function look(file) {
    const least = canvasOf(1, 1);
    if (!honest(least.canvas, least.context)) throw problem('blocked');
    const { kind, picture, size } = await open(file);
    if (!picture) return { kind, ...size, unseen: true };
    const { width, height } = picture, { clear, box, seen, spots } = scan(picture);
    if (box.right < 0) { picture.close(); throw problem('nothing'); }
    const artwork = { x: box.left, y: box.top, width: box.right - box.left + 1, height: box.bottom - box.top + 1 };
    // How far the haze reaches beyond what can be seen, at its widest side.
    const haze = clear && (seen.right < 0 || Math.max(seen.left - box.left, box.right - seen.right) > width * .03 || Math.max(seen.top - box.top, box.bottom - seen.bottom) > height * .03);
    const scale = Math.min(1, PREVIEW / Math.max(width, height));
    const { canvas, context } = canvasOf(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    for (const { x, y } of haze ? [] : spots) {
      for (const [colour, line] of [['#fff', 5], ['#d3262c', 3]]) {
        context.beginPath();
        context.arc(x * scale, y * scale, 9, 0, 7);
        context.strokeStyle = colour;
        context.lineWidth = line;
        context.stroke();
      }
    }
    const result = { kind, width, height, clear, artwork, spots: haze ? 0 : spots.length, haze, behind: clear ? '' : background(picture), preview: canvas.transferToImageBitmap() };
    picture.close();
    return result;
  }

  // Nothing is cropped, stretched or made smaller, unless a side is longer than Redbubble accepts. Artwork on a
  // transparent background is enlarged until it touches the new canvas and stands in its middle. A picture with a
  // background of its own gets no empty edges: it is enlarged until both of its sides are long enough.
  function plan({ clear, artwork, width, height }, target) {
    const from = clear ? artwork : { x: 0, y: 0, width, height };
    const ratios = [target.width / from.width, target.height / from.height];
    let scale = Math.max(1, clear ? Math.min(...ratios) : Math.max(...ratios));
    scale = Math.min(scale, LARGEST / from.width, LARGEST / from.height);
    const drawn = { width: Math.max(1, Math.round(from.width * scale)), height: Math.max(1, Math.round(from.height * scale)) };
    const canvas = clear ? { width: Math.max(target.width, drawn.width), height: Math.max(target.height, drawn.height) } : drawn;
    return { from, scale, drawn, canvas };
  }

  async function make(file, { design, target }) {
    const { picture } = await open(file);
    if (!picture) throw problem('large');
    const { from, scale, drawn, canvas: size } = plan(design, target), { canvas, context } = canvasOf(size.width, size.height);
    if (!honest(canvas, context)) { picture.close(); throw problem('large'); }
    context.drawImage(picture, from.x, from.y, from.width, from.height,
      Math.round((size.width - drawn.width) / 2), Math.round((size.height - drawn.height) / 2), drawn.width, drawn.height);
    picture.close();
    const blob = await canvas.convertToBlob({ type: 'image/png' }).catch(() => null);
    canvas.width = canvas.height = 0; // gives the memory back at once
    if (blob?.type !== 'image/png') throw problem('large');
    return { blob, crc: PictureCore.crc32(new Uint8Array(await blob.arrayBuffer())), width: size.width, height: size.height, scale };
  }

  self.onmessage = async ({ data: { id, job, file, options } }) => {
    try {
      const result = await (job === 'make' ? make(file, options) : look(file));
      self.postMessage({ id, result }, result.preview ? [result.preview] : []);
    } catch (error) {
      self.postMessage({ id, error: { code: error.code || 'failed', kind: error.kind || '', said: error.said || String(error) } });
    }
  };
})();
