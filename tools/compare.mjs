// Side-by-side sheets of the same moments from several worktrees.
//   node tools/compare.mjs --roots ../clouds-a,../clouds-b,../clouds-c --moments glide,wide,hide --out DIR
//   [--labels "A,B,C"] [--ref photo.jpg,photo2.jpg]  photos shown beside every moment  [--cols 2] [--width 960] [--cam chase] [--query q=high] [--js code] [--reuse]
// Writes DIR/<moment>.jpg (one labelled sheet per moment), DIR/overview.jpg (moments down, worktrees across) and the single pictures in DIR/<label>/.
// At most two browsers at once. --reuse keeps pictures that are already there and only builds the sheets again.
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync, spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { parseArgs } from 'node:util'; import { chromium } from 'playwright-core';
import { help } from './checks/help.mjs'; help(import.meta.url);
const { values: a } = parseArgs({ options: { roots: { type: 'string' }, labels: { type: 'string' }, moments: { type: 'string', default: 'glide,breach-rise,wide,hide' }, out: { type: 'string' }, ref: { type: 'string', default: '' }, cols: { type: 'string' }, width: { type: 'string', default: '960' }, size: { type: 'string', default: '1920x1080' }, cam: { type: 'string' }, query: { type: 'string', default: '' }, js: { type: 'string' }, reuse: { type: 'boolean', default: false } } });
if (!a.roots || !a.out) { console.error('usage: node tools/compare.mjs --roots DIR,DIR --moments a,b --out DIR'); process.exit(2); }
const roots = a.roots.split(',').map(r => path.resolve(r)), moments = a.moments.split(','), refs = a.ref ? a.ref.split(',') : []; let labels = a.labels ? a.labels.split(',') : roots.map(r => path.basename(r));
labels = labels.map((l, i) => labels.indexOf(l) === i ? l : `${l}-${i + 1}`); if (labels.length !== roots.length) { console.error('--labels needs one name per worktree'); process.exit(2); }
fs.mkdirSync(a.out, { recursive: true }); const dir = l => path.join(a.out, l.replace(/[^\w.-]+/g, '_')), shot = fileURLToPath(new URL('shot.mjs', import.meta.url)), notes = {}, queue = roots.map((root, i) => ({ root, label: labels[i] }));
await Promise.all([0, 1].map(async () => {
  for (let j; (j = queue.shift());) {
    const todo = moments.filter(m => !a.reuse || !fs.existsSync(path.join(dir(j.label), m + '.jpg'))); if (!todo.length) continue; for (const m of todo) fs.rmSync(path.join(dir(j.label), m + '.jpg'), { force: true });
    const extra = [...(a.cam ? ['--cam', a.cam] : []), ...(a.js ? ['--js', a.js] : []), ...(a.query ? ['--query', a.query] : [])], p = spawn(process.execPath, [shot, '--root', j.root, '--out', dir(j.label), '--moments', todo.join(','), '--jobs', '1', '--size', a.size, ...extra]); let err = '';
    p.stderr.on('data', d => { err += d; }); p.stdout.resume(); const code = await new Promise(ok => p.on('exit', ok)); if (code) { notes[j.label] = 'console errors'; console.error(`${j.label}: ${err.trim().slice(0, 500)}`); }
  }
}));
// This ffmpeg may be built without text drawing, so labels are small pictures made by the browser.
const strips = path.join(a.out, 'labels'); fs.mkdirSync(strips, { recursive: true }); const browser = await chromium.launch({ channel: 'chrome', headless: true }), page = await browser.newPage({ viewport: { width: +a.width, height: 36 } }); let made = 0;
const label = async (text, width) => { const f = path.join(strips, `${made++}.png`); await page.setViewportSize({ width, height: 36 }); await page.setContent('<body style="margin:0;background:#111;color:#fff;font:600 20px/36px system-ui;padding-left:12px;white-space:nowrap;overflow:hidden"></body>'); await page.evaluate(t => { document.body.textContent = t; }, text); await page.screenshot({ path: f }); return f; };
const [sw, sh] = a.size.split('x').map(Number);
async function sheet(file, cells, cols, width) { // cells: { picture, text }, picture may be missing
  const height = Math.round(width * sh / sw / 2) * 2, input = [], graph = []; let n = 0; const rows = Math.ceil(cells.length / cols); while (cells.length < rows * cols) cells.push({ text: '' });
  for (const [i, c] of cells.entries()) { input.push('-i', await label(c.text + (c.text && !fs.existsSync(c.picture || '') ? '  (no picture)' : ''), width)); const l = n++; if (c.picture && fs.existsSync(c.picture)) { input.push('-i', c.picture); graph.push(`[${n++}]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=0x222222,setsar=1,format=yuv444p[p${i}]`); } else graph.push(`color=0x222222:s=${width}x${height}:d=1,format=yuv444p[p${i}]`); graph.push(`[${l}]setsar=1,format=yuv444p[l${i}]`, `[l${i}][p${i}]vstack[c${i}]`); }
  const at = cells.map((_, i) => `${(i % cols) * width}_${Math.floor(i / cols) * (height + 36)}`).join('|'); graph.push(cells.length > 1 ? `${cells.map((_, i) => `[c${i}]`).join('')}xstack=inputs=${cells.length}:layout=${at}[o]` : '[c0]null[o]');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...input, '-filter_complex', graph.join(';'), '-map', '[o]', '-frames:v', '1', '-q:v', '2', file]); console.log(file);
}
const shots = m => labels.map(l => ({ picture: path.join(dir(l), m + '.jpg'), text: `${l}: ${m}${notes[l] ? ' (' + notes[l] + ')' : ''}` })), photos = () => refs.map(r => ({ picture: r, text: 'photo: ' + path.basename(r) }));
for (const m of moments) { const cells = [...shots(m), ...photos()]; await sheet(path.join(a.out, m + '.jpg'), cells, +a.cols || (cells.length <= 2 ? cells.length : cells.length === 3 || cells.length > 6 ? 3 : cells.length > 4 ? 3 : 2), +a.width); }
if (moments.length > 1) await sheet(path.join(a.out, 'overview.jpg'), moments.flatMap(shots), labels.length, Math.max(320, Math.floor(1920 / labels.length / 2) * 2));
await browser.close(); fs.rmSync(strips, { recursive: true, force: true }); process.exit(Object.keys(notes).length ? 1 : 0);
