// Automated checks. About a minute in two browsers; exit code 1 when anything fails.
//   node tools/check.mjs --root <worktree> [--only spine,motion] [--out DIR] [--jobs 2] [--query q=high] [--url URL] [--quiet]
//   node tools/check.mjs --list      says what each check means. Limits stand at the top of each check in tools/checks/*.js
// Pictures go to --out (default: a temporary folder). node tools/checks/prove.mjs breaks a copy on purpose to show that the checks can fail.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fork, execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { parseArgs } from 'node:util';
const ALL = ['compile', 'gaps', 'smoke', 'flicker', 'surface', 'clearance', 'motion', 'determinism', 'spine', 'reset']; // long ones first; compile first because it needs a new page
const ABOUT = {
  smoke: 'loads, every named moment draws, no console errors, warnings or GL errors, not black, flat or blown out; writes smoke-sheet.jpg',
  spine: 'shSpine on the graphics card equals Spine.frame to 1 cm, at 4096 places in 8 poses',
  motion: '0 to 70 s at 1/60 s, 60 points: velocity jumps, acceleration, jerk, skin roll, stored velocity, bend radius against body radius, overlap, stretch, and that bends travel from head to tail. Jumps deep in cloud are noted, not failed',
  surface: 'creature.surface and project agree with each other and, from about 27 cameras, with the depth of the drawn hide within 1.5 m for 99% of pixels. Mark hide meshes with userData.hide = true if the guess is wrong',
  flicker: '12 neighbouring frames of a straight glide at 4 times: 16-pixel tiles whose brightness leaves its trend and is not explained by movement; writes heat pictures (orange and red flicker, blue moves, purple is too fast to judge)',
  determinism: 'two runs to 28 s with a mess in between: same spine, player and camera each second, same final picture',
  gaps: '29 cameras round the body during the breach: pixels that see through the hide, and not-a-number pixels; circles them in gaps-0.jpg and gaps-1.jpg',
  compile: 'no shader is linked and no block of 1 MB or more is uploaded after loading, over the opening, the second breach and key presses',
  clearance: 'three flights (straight, turned, autopilot) past the breach: never within 8 m of anything drawn, but within 200 m of the hide',
  reset: 'restart in mid-breach to the first finished frame in under 2 s',
};
const { values: a } = parseArgs({ options: { root: { type: 'string', default: '.' }, only: { type: 'string' }, out: { type: 'string', default: path.join(os.tmpdir(), 'slowheart-check') }, jobs: { type: 'string', default: '2' }, query: { type: 'string', default: '' }, url: { type: 'string', default: '' }, limit: { type: 'string', default: '100' }, quiet: { type: 'boolean', default: false }, list: { type: 'boolean', default: false } } });
if (a.list) { for (const [k, v] of Object.entries(ABOUT)) console.log(k.padEnd(12) + v); process.exit(0); }
const want = a.only ? a.only.split(',') : ALL, odd = want.filter(n => !ALL.includes(n)); if (odd.length) { console.error(`unknown check: ${odd}. Known: ${ALL}`); process.exit(2); }
fs.mkdirSync(a.out, { recursive: true }); const queue = ALL.filter(n => want.includes(n)), results = [], t0 = Date.now(), worker = fileURLToPath(new URL('checks/worker.mjs', import.meta.url));
const show = r => {
  results.push(r); console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.name}  (${((r.ms || 0) / 1000).toFixed(1)} s${r.loadMs ? `, page ready in ${(r.loadMs / 1000).toFixed(1)} s${r.waitMs > 5000 ? ` after ${(r.waitMs / 1000).toFixed(0)} s waiting for the graphics card` : ''}` : ''})`); if (!a.quiet || !r.pass) for (const l of r.lines) console.log(l);
  const files = (r.pictures || []).map(p => { const f = path.join(a.out, p.name + '.jpg'); fs.writeFileSync(f, Buffer.from(p.url.split(',')[1], 'base64')); return f; });
  if (r.sheet && files.length) { const sheet = path.join(a.out, r.sheet + '-sheet.jpg'), cols = 4, rows = Math.ceil(files.length / cols); execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...files.flatMap(f => ['-i', f]), '-filter_complex', files.map((_, i) => `[${i}]scale=480:270[v${i}]`).join(';') + ';' + files.map((_, i) => `[v${i}]`).join('') + `concat=n=${files.length}:v=1,tile=${cols}x${rows}`, '-frames:v', '1', '-q:v', '3', sheet]); console.log('     picture ' + sheet); }
  else for (const f of files) console.log('     picture ' + f);
};
await Promise.all(Array.from({ length: Math.min(+a.jobs, 2, queue.length) }, async () => {
  let w = null; const start = () => { w = fork(worker, [a.root, a.query, a.url]); };
  while (queue.length) {
    const name = queue.shift(); if (!w) start();
    const r = await new Promise(done => { let timer; const clock = more => { clearTimeout(timer); timer = setTimeout(() => { w.kill(); w = null; done({ name, pass: false, lines: [` BAD no answer in ${a.limit} s`] }); }, +a.limit * 1000 + more); }, end = v => { clearTimeout(timer); w?.removeAllListeners(); done(v); }; clock(900000); w.on('message', m => m.turn ? clock(90000) : end(m)); w.once('exit', code => { w = null; end({ name, pass: false, lines: [` BAD the browser process ended (${code})`] }); }); w.send({ name }); });
    show(r);
  }
  if (w) await new Promise(done => { w.once('exit', done); w.send({ quit: true }); });
}));
const failed = ALL.filter(n => results.some(r => r.name === n && !r.pass)); console.log(`\n${results.length - failed.length} of ${results.length} passed in ${((Date.now() - t0) / 1000).toFixed(0)} s${failed.length ? '. Failed: ' + failed.join(', ') : ''}`); process.exit(failed.length ? 1 : 0);
