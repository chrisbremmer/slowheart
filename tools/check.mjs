// Automated checks. About a minute in two browsers; exit code 1 when anything fails.
//   node tools/check.mjs --root <worktree> [--only spine,motion] [--out DIR] [--jobs 2] [--query q=high] [--url URL] [--quiet] [--times]
//   node tools/check.mjs --list      says what each check means. Limits stand at the top of each check in tools/checks/*.js
// Pictures go to --out (default: a temporary folder). node tools/checks/prove.mjs breaks a copy on purpose to show that the checks can fail.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fork, execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { parseArgs } from 'node:util';
import { help } from './checks/help.mjs'; help(import.meta.url, 'Limits are not options: a check that seems wrong is changed in its file, with the reason, and proved again with prove.mjs.');
const FLY = ['fly-mild', 'fly-left', 'fly-right', 'fly-weave', 'fly-low', 'fly-lazy'];
const ALL = ['compile', 'gaps', 'smoke', 'flicker', ...FLY, 'throat', 'surface', 'clearance', 'towers', 'motion', 'determinism', 'spine', 'reset']; // long ones first; compile first because it needs a new page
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
  towers: '64 flights with real keys, some that hunt cloud towers and some that wander: whoever gets into one had the wall in plain sight for 2 s before, and is out again within 3 s',
  throat: 'the mild flight at 1920x1080 while the head is up: share of the skin of head and throat that water changes, and share that takes on the color of what is behind it, like glass',
};
const FLIGHT = 'the flight plan of that name with real keys, through the player\'s own camera: glider hidden by water and mist, share of the picture and of the body they cover, head and throat like glass, skin with alpha below 1, head at the burst and tail at its dive in the picture and not hidden, no tower without warning';
for (const n of FLY) ABOUT[n] = FLIGHT;
const { values: a } = parseArgs({ options: { root: { type: 'string', default: '.' }, only: { type: 'string' }, out: { type: 'string', default: path.join(os.tmpdir(), 'slowheart-check') }, jobs: { type: 'string', default: '2' }, query: { type: 'string', default: '' }, url: { type: 'string', default: '' }, limit: { type: 'string', default: '100' }, quiet: { type: 'boolean', default: false }, times: { type: 'boolean', default: false }, list: { type: 'boolean', default: false } } });
if (a.list) { for (const [k, v] of Object.entries(ABOUT)) if (!FLY.includes(k)) console.log(k.padEnd(12) + v); console.log(`${FLY.join(', ')}\n${' '.repeat(12)}${FLIGHT}. --only fly runs all six`); process.exit(0); }
const want = a.only ? a.only.split(',').flatMap(n => n === 'fly' ? FLY : n) : ALL, odd = want.filter(n => !ALL.includes(n)); if (odd.length) { console.error(`unknown check: ${odd}. Known: ${ALL}`); process.exit(2); }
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
if (a.times) { // where the time went, longest first
  const s = ms => (ms / 1000).toFixed(1).padStart(8), sum = {}; console.log(`\n${'seconds'.padEnd(13)}${['in all', 'flying', 'drawing', 'reading', 'sums', 'page'].map(x => x.padStart(8)).join('')}   seconds of flight`);
  for (const r of [...results].sort((x, y) => y.ms - x.ms)) { const o = { all: r.ms, fly: r.spent?.fly || 0, draw: r.spent?.draw || 0, read: r.spent?.read || 0, rest: r.spent?.rest || 0, page: r.loadMs || 0, seconds: r.spent?.seconds || 0 }; for (const k in o) sum[k] = (sum[k] || 0) + o[k]; console.log(r.name.padEnd(13) + [o.all, o.fly, o.draw, o.read, o.rest, o.page].map(s).join('') + o.seconds.toFixed(0).padStart(20)); }
  console.log('together'.padEnd(13) + [sum.all, sum.fly, sum.draw, sum.read, sum.rest, sum.page].map(s).join('') + sum.seconds.toFixed(0).padStart(20));
}
const failed = ALL.filter(n => results.some(r => r.name === n && !r.pass)); console.log(`\n${results.length - failed.length} of ${results.length} passed in ${((Date.now() - t0) / 1000).toFixed(0)} s${failed.length ? '. Failed: ' + failed.join(', ') : ''}`); process.exit(failed.length ? 1 : 0);
