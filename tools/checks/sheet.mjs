// Lays pictures out on labelled sheets. Done in a small browser that uses neither the graphics card nor its queue, because not every
// ffmpeg can write text. A sheet is { title, note, width, rows: [{ cols, ratio, cells: [{ picture, label, text }] }] }: each row has
// its own number of columns; a picture is fitted into its cell whole. A cell without a picture says so. Returns where each cell went:
// [{ file, places: [{ label, text, x, y, w, h }] }].
import fs from 'node:fs'; import { chromium } from 'playwright-core';
const TYPE = { '.png': 'image/png', '.webp': 'image/webp' }, data = f => `data:${TYPE[f.slice(f.lastIndexOf('.')).toLowerCase()] || 'image/jpeg'};base64,${fs.readFileSync(f).toString('base64')}`;
export async function layOut(sheets) { // [{ file, ...sheet }]
  const o = [], browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-gpu'] });
  try {
    const page = await browser.newPage(); await page.setContent('<canvas></canvas>');
    for (const { file, ...s } of sheets) {
      const rows = s.rows.map(r => ({ ...r, cells: r.cells.map(c => ({ ...c, url: c.picture && fs.existsSync(c.picture) ? data(c.picture) : null, picture: undefined })) }));
      const { url, places } = await page.evaluate(async ({ title, note, width: W = 1920, rows }) => {
        const GAP = 6, BAR = 34, HEAD = 46 + (note ? 26 : 0), size = r => { const w = Math.floor((W - GAP * (r.cols - 1)) / r.cols); return [w, Math.round(w / (r.ratio || 16 / 9))]; }, high = r => (size(r)[1] + BAR + GAP) * Math.ceil(r.cells.length / r.cols), places = [];
        const c = document.querySelector('canvas'), g = c.getContext('2d'); c.width = W; c.height = HEAD + rows.reduce((a, r) => a + high(r), 0); g.fillStyle = '#161616'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.textBaseline = 'middle';
        const write = (t, x, y, font, colour, most) => { g.font = font; g.fillStyle = colour; g.fillText(t, x, y, most); return g.measureText(t).width; }; write(title, 12, 24, '600 26px system-ui', '#fff', W - 24); if (note) write(note, 12, 56, '400 18px system-ui', '#bbb', W - 24);
        let y = HEAD; for (const r of rows) {
          const [w, h] = size(r); for (const [i, k] of r.cells.entries()) {
            const x = (i % r.cols) * (w + GAP), top = y + Math.floor(i / r.cols) * (h + BAR + GAP), n = write(k.label || '', x + 10, top + BAR / 2 + 1, '700 24px system-ui', '#ffd98a', w - 20); if (k.text) write(k.text, x + 22 + Math.min(n, w - 20), top + BAR / 2 + 1, '400 18px system-ui', '#ddd', Math.max(10, w - n - 34));
            g.fillStyle = '#262626'; g.fillRect(x, top + BAR, w, h); places.push({ label: k.label, text: k.text, x, y: top + BAR, w, h }); if (!k.url) { write('no picture', x + 12, top + BAR + 24, '400 20px system-ui', '#999'); continue; }
            const im = new Image(); im.src = k.url; await im.decode(); const f = Math.min(w / im.width, h / im.height), a = Math.round(im.width * f), b = Math.round(im.height * f); g.drawImage(im, x + (w - a >> 1), top + BAR + (h - b >> 1), a, b);
          } y += high(r);
        }
        return { url: c.toDataURL('image/jpeg', 0.92), places };
      }, { ...s, rows });
      fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64')); o.push({ file, places });
    }
    return o;
  } finally { await browser.close(); }
}
