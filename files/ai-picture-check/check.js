// The page where anyone can check a picture or a video for the two signs of AI that mark.js describes: a note in the file and the
// invisible mark of AdPluck's ad maker. All of it happens in the page, whose policy forbids every connection.
(() => {
  const $ = id => document.getElementById(id);
  // Every sentence the page can say stands in the page itself; this shows the ones that are true now.
  const say = (...now) => { for (const el of document.querySelectorAll('[data-when]')) el.hidden = !now.includes(el.dataset.when); };
  const FRAMES = 8; // of a video, at most
  let newest;

  // Asks up to FRAMES frames, spread over the whole video, until one of them has the mark. Each is saved as a picture for
  // Mark.check; the first has the bytes of the video behind it, where a note of the file would stand.
  async function checkVideo(blob, wanted) {
    const video = document.createElement('video'), canvas = document.createElement('canvas');
    const heard = name => new Promise((ok, fail) => { video.addEventListener(name, ok, { once: true }); video.addEventListener('error', () => fail(video.error), { once: true }); });
    const loaded = heard('loadeddata');
    Object.assign(video, { muted: true, playsInline: true, preload: 'auto', src: URL.createObjectURL(blob) });
    try {
      await loaded;
      if (!video.videoWidth) throw new Error('This video has no picture');
      Object.assign(canvas, { width: video.videoWidth, height: video.videoHeight });
      const count = Number.isFinite(video.duration) ? FRAMES : 1; // a recording may not say how long it is
      let answer;
      for (let i = 0; i < count && !answer?.watermark && wanted(); i++) {
        if (count > 1) { const there = heard('seeked'); video.currentTime = video.duration * (i + 0.5) / count; await there; }
        canvas.getContext('2d').drawImage(video, 0, 0);
        const frame = await new Promise(ok => canvas.toBlob(ok, 'image/png')), found = await Mark.check(answer ? frame : new Blob([frame, blob]));
        answer = { ...found, metadata: answer?.metadata ?? found.metadata, painted: answer ? answer.painted : found.painted, frame };
      }
      return answer;
    } finally { URL.revokeObjectURL(video.src); video.removeAttribute('src'); video.load(); }
  }

  async function look(blob) {
    newest = blob;
    say('busy');
    URL.revokeObjectURL($('picture').src);
    let found;
    try { found = await (blob.type.startsWith('video/') ? checkVideo(blob, () => newest === blob) : Mark.check(blob)); } catch { if (newest === blob) say('unreadable'); return; }
    if (newest !== blob) return; // another file was dropped in the meantime
    $('picture').src = URL.createObjectURL(found.frame || blob);
    say('done', found.metadata || found.watermark ? 'sign' : 'nothing', found.painted ? 'painted' : found.metadata ? 'helped' : 'no-note', found.watermark ? 'mark' : 'no-mark');
  }

  $('choose').disabled = false;
  $('choose').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', e => { if (e.target.files[0]) look(e.target.files[0]); e.target.value = ''; });
  document.addEventListener('paste', e => { if (e.clipboardData.files[0]) look(e.clipboardData.files[0]); });
  // A file dropped beside the box counts too; without this the browser would leave the page and open it.
  document.addEventListener('dragover', e => { e.preventDefault(); $('drop').classList.add('over'); });
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').classList.remove('over'); });
  document.addEventListener('drop', e => { e.preventDefault(); $('drop').classList.remove('over'); if (e.dataTransfer.files[0]) look(e.dataTransfer.files[0]); });
})();
