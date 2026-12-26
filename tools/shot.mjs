// Pictures of named moments, or a strip of frames in time order.
//   node tools/shot.mjs --root . --out DIR --moments glide,breach-rise [--size 1920x1080] [--query q=high] [--ui]
//   node tools/shot.mjs --root . --out DIR --seq breach-start --count 12 --every 0.5     (also writes a contact sheet)
//   node tools/shot.mjs ... --cam chase            forces the player's camera; --js "code" runs in the page before each picture
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { parseArgs } from 'node:util';
import { open } from './browser.mjs';
import { help } from './checks/help.mjs'; help(import.meta.url);
const { values: a } = parseArgs({ options: { root: { type: 'string', default: '.' }, out: { type: 'string' }, moments: { type: 'string', default: 'glide' }, size: { type: 'string', default: '1920x1080' }, query: { type: 'string', default: '' }, seq: { type: 'string' }, count: { type: 'string', default: '12' }, every: { type: 'string', default: '0.5' }, cam: { type: 'string' }, js: { type: 'string' }, ui: { type: 'boolean', default: false }, url: { type: 'string' }, jobs: { type: 'string', default: '2' } } });
if (!a.out) { console.error('--out DIR is required (keep it outside the repo)'); process.exit(2); }
fs.mkdirSync(a.out, { recursive: true });
// Several moments: share them between a few browsers, since each one replays from the start.
const names = a.moments.split(','), jobs = Math.min(+a.jobs, names.length);
if (!a.seq && jobs > 1) {
  const { spawn } = await import('node:child_process'), rest = process.argv.slice(2).filter((x, i, l) => !['--moments', '--jobs'].includes(x) && !['--moments', '--jobs'].includes(l[i - 1]));
  const codes = await Promise.all(Array.from({ length: jobs }, (_, j) => new Promise(ok => spawn(process.execPath, [process.argv[1], ...rest, '--jobs', '1', '--moments', names.filter((_, i) => i % jobs === j).join(',')], { stdio: 'inherit' }).on('exit', ok))));
  process.exit(codes.some(c => c) ? 1 : 0);
}
const { page, errors, close } = await open(a);
const save = async name => {
  if (a.js) await page.evaluate(a.js);
  const f = path.join(a.out, name + '.jpg');
  if (a.ui) await page.screenshot({ path: f, type: 'jpeg', quality: 92 });
  else fs.writeFileSync(f, Buffer.from((await page.evaluate('SH.grab()')).split(',')[1], 'base64'));
  console.log(f, JSON.stringify(await page.evaluate('SH.stats()')));
};
try {
  if (a.seq) {
    await page.evaluate(([m, c]) => SH.goto(m, c), [a.seq, a.cam]);
    for (let i = 0; i < +a.count; i++) { if (i) await page.evaluate(s => SH.advance(s), +a.every); await save(`${a.seq}-${String(i).padStart(3, '0')}`); }
    const cols = Math.min(4, Math.ceil(Math.sqrt(+a.count))), rows = Math.ceil(+a.count / cols), sheet = path.join(a.out, a.seq + '-sheet.jpg');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', path.join(a.out, a.seq + '-%03d.jpg'), '-vf', `scale=640:-1,tile=${cols}x${rows}`, '-frames:v', '1', '-q:v', '3', sheet]); console.log(sheet);
  } else for (const m of a.moments.split(',')) { await page.evaluate(([m, c]) => SH.goto(m, c), [m, a.cam]); await save(m); }
} catch (e) { errors.push(String(e)); }
await close();
if (errors.length) { console.error('CONSOLE ERRORS (' + errors.length + ')\n' + [...new Set(errors)].slice(0, 8).join('\n').slice(0, 6000)); process.exit(1); }
console.log('no console errors');
