// Makes cover.webp, the loading picture: the game's own first frame, so loading dissolves into the flight without a jump.
// Run it again whenever sky, clouds, glider or camera change:   node src/ui/cover.mjs [folder for the raw frame]
// Needs cwebp and ffmpeg. The field of view is fixed top to bottom, so one wide picture lines up on every screen shape.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { open } from '../../tools/browser.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), dir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'cover-')), raw = path.join(dir, 'raw.jpg'), small = path.join(dir, 'small.png'), thumb = path.join(dir, 'thumb.webp');
if (!fs.existsSync(path.join(here, 'cover.webp'))) fs.writeFileSync(path.join(here, 'cover.webp'), '');   // a missing file would count as a page error
const { page, errors, close } = await open({ root: path.join(here, '../..'), size: '1920x872' });
if (errors.length) { console.error(errors.slice(0, 3).join('\n')); await close(); process.exit(1); }
await page.evaluate('SH.goto(0.3)'); fs.writeFileSync(raw, Buffer.from((await page.evaluate('SH.grab()')).split(',')[1], 'base64')); await close();
if (errors.length) { console.error(errors.slice(0, 3).join('\n')); process.exit(1); }
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-vf', 'scale=1408:640:flags=lanczos', small]);
execFileSync('cwebp', ['-quiet', '-q', '44', '-m', '6', '-sharp_yuv', small, '-o', path.join(here, 'cover.webp')]);
// A thumbnail of a few hundred bytes sits in index.html (--soft) and shows until the picture has landed.
execFileSync('cwebp', ['-quiet', '-q', '40', '-m', '6', '-resize', '44', '20', small, '-o', thumb]);
const page0 = path.join(here, '../../index.html'), html = fs.readFileSync(page0, 'utf8'), next = html.replace(/--soft:url\([^)]*\)/, '--soft:url(data:image/webp;base64,' + fs.readFileSync(thumb).toString('base64') + ')');
if (next === html && !html.includes('--soft:url(')) console.error('index.html has no --soft:url(...) to fill'); fs.writeFileSync(page0, next);
console.log('cover.webp', fs.statSync(path.join(here, 'cover.webp')).size, 'bytes, thumbnail', fs.statSync(thumb).size, 'bytes');
