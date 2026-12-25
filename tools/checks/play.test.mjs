// Tests tools/play.mjs: the flight plans without a browser, then a short flight in a pretend game, whose pictures say when they were taken
// and which key was down. About 15 seconds, and no need of the graphics card.
//   node tools/checks/play.test.mjs [--plans]      --plans: only the part without a browser
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync, execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { PLANS, planned } from './plans.js'; import { play, summary } from '../play.mjs'; import { pretend } from './pretend.mjs';
let failed = 0; const ok = (c, what, got = '') => { if (!c) failed++; console.log(`${c ? '  ok  ' : '  FAIL'} ${what}  ${typeof got === 'string' ? got : JSON.stringify(got)}`); };
const tool = fileURLToPath(new URL('../play.mjs', import.meta.url)), keyboard = fs.readFileSync(new URL('../../src/input/keyboard.js', import.meta.url), 'utf8');

for (const [name, p] of Object.entries(PLANS)) {
  let bad = '', was = 0; const down = new Set(), names = new Set(); for (const [t, what, which] of p.steps) {
    if (!(t >= was) || t > p.end) bad ||= `step at ${t} s is out of order`; was = t;
    if (what === 'shot') { if (names.has(which)) bad ||= `two pictures named ${which}`; names.add(which); } else { if (!new RegExp(`\\b${which}\\b`).test(keyboard)) bad ||= `the game knows no key ${which}`; if (what === 'down' ? down.has(which) : !down.has(which)) bad ||= `${which} goes ${what} twice, at ${t} s`; if (what === 'down') down.add(which); else down.delete(which); }
  }
  ok(!bad && !down.size && names.size >= 15, `plan ${name}: in order, every key let go, ${names.size} pictures`, bad || [...down].join());
}
const share = (n, key) => { const s = PLANS[n].steps; let sum = 0; for (const [t, w, k] of s) if (k === key) sum += w === 'up' ? t : -t; return sum / PLANS[n].end; };
ok(PLANS.lazy.steps.every(s => s[1] === 'shot') && share('left', 'KeyA') > 0.4 && share('right', 'KeyD') > 0.4 && share('weave', 'KeyA') > 0.3 && share('weave', 'KeyD') > 0.3 && share('low', 'ArrowDown') > 0.4 && PLANS.low.steps.filter(s => s[2] === 'Space').length >= 16, 'each plan does what its name says');
ok(PLANS.mild.steps.map(s => s.join(' ')).join(',') === '2 down KeyD,3.2 up KeyD,4 down KeyA,5.4 up KeyA,6 shot 06-calm,7 down ArrowUp,8.2 up ArrowUp,9 down ArrowDown,10.2 up ArrowDown,11 down Space,12.5 shot 12-boost,12.7 up Space,14 down KeyD,14.6 up KeyD,16 down KeyA,16.8 up KeyA,18.5 shot 18-gather,21 shot 21-out,22.5 down KeyA,23.2 up KeyA,25 shot 25-rise,29 shot 29-arch,31 down KeyD,32 up KeyD,33 shot 33-head,34 shot 34-head-in,35 shot 35-post,36 shot 36-neck,37 shot 37-over,40 down KeyD,42 up KeyD,42 shot 39-stock,42 shot 41-flukes,43 shot 43-tail,47 shot 47-gone,50 down Space,51 shot 51-boost,52 up Space,56 shot 56-after', 'mild is still the flight that older pictures were taken on');
const cut = planned('left', 4).steps; ok(cut.at(-1).join() === '4,up,KeyA' && cut.length === 3 && planned('left', 4).end === 4, 'an end time drops later steps and lets go of what is held', cut);
const run = (...a) => spawnSync(process.execPath, [tool, ...a], { encoding: 'utf8' }); let r = run('--help'); ok(r.status === 0 && /--until/.test(r.stdout) && /--url/.test(r.stdout), 'prints its help'); r = run('--plan', 'nope', '--out', 'x'); ok(r.status === 2 && /Known: mild, left/.test(r.stderr), 'an unknown plan: names the known ones'); ok(run().status === 2, 'no folder given: says so'); ok(/lazy .*never touches/.test(run('--list').stdout), 'lists the plans');

if (!process.argv.includes('--plans')) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slowheart-play-')), game = pretend(path.join(dir, 'game')), log = [], say = l => log.push(l);
  // Reads a picture back: its colour, and the time written into it.
  const read = f => { const raw = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', f, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 }), W = 640, at = (x, y) => [...raw.subarray((y * W + x) * 3, (y * W + x) * 3 + 3)], [R, G, B] = at(320, 200); let n = 0; for (let i = 0; i < 16; i++) if (at(32 + i * 24, 32)[1] > 128) n |= 1 << i; return { time: n / 100, colour: R > 150 && G < 90 ? 'red' : B > 150 && R < 90 ? 'blue' : G > 150 && R < 90 ? 'green' : 'grey' }; };
  try {
    PLANS.test = { about: 'for this test', end: 3.2, steps: [[0.5, 'down', 'KeyD'], [0.9, 'shot', 'a'], [1.2, 'up', 'KeyD'], [1.5, 'shot', 'b'], [1.8, 'down', 'Space'], [2.1, 'shot', 'c'], [2.4, 'up', 'Space'], [2.6, 'down', 'KeyA'], [2.9, 'shot', 'd'], [3.1, 'up', 'KeyA']] };
    let out = path.join(dir, 'one'), rec = await play({ root: game, out, plan: 'test', size: '640x360', title: 100, say }); const seen = Object.fromEntries(['a', 'b', 'c', 'd'].map(n => [n, read(path.join(out, n + '.jpg'))]));
    ok(rec.ok && !rec.errors.length, 'a clean flight', rec.stopped || ''); ok(Object.values(seen).map(s => s.colour).join() === 'red,grey,green,blue', 'the right key is down in every picture', Object.values(seen).map(s => s.colour).join());
    const off = rec.rows.slice(1).map(w => seen[w.picture].time - w.t); ok(off.every(x => x > -0.05 && x < 0.4), 'the numbers belong to the picture: seconds between them', off.map(x => x.toFixed(2)).join(' ')); ok(rec.late.every(x => x > -0.02 && x < 0.4), 'keys arrive when the plan wants them, seconds late', rec.late.map(x => x.toFixed(2)).join(' ')); ok(rec.untrusted === 0 && rec.keys.length === 6, 'and they are real key presses');
    ok(rec.sounds.map(s => s.what).join() === 'wind,groan,splash head' && rec.sounds[0].heard && !rec.sounds[1].heard, 'sounds and events in order, and which was left out', rec.sounds.map(s => s.what)); ok(rec.frames.count > 60 && rec.frames.median > 5 && rec.frames.median < 40, 'frame times', rec.frames.median + ' ms'); ok(log.filter(l => /\.jpg$/.test(l) && /m\/s .*boost .*creature .*fps .*pixels/.test(l)).length === 5, 'one line of numbers per picture', log.at(-1)); ok(fs.existsSync(path.join(out, 'play-sheet.jpg')) && JSON.parse(fs.readFileSync(path.join(out, 'play.json'))).rows.length === 5, 'contact sheet and play.json');
    out = path.join(dir, 'two'); rec = await play({ root: game, out, plan: 'test', until: 1.4, size: '640x360', title: 100, query: 'faults=1', say }); ok(!rec.ok && /pretend error/.test(rec.errors.join()) && /pretend warning/.test(rec.warnings.join()) && /1 errors, 1 warnings/.test(summary(rec)), 'an error and a warning in the console are reported, and the run fails'); ok(rec.rows.length === 2 && rec.last.t < 2, 'an end time ends it', rec.rows.map(w => w.picture));
    rec = await play({ root: game, out: path.join(dir, 'three'), plan: 'test', size: '640x360', title: 100, query: 'stops=1', patience: 1000, say }); ok(!rec.ok && /stands still at 1\.5 s, paused/.test(rec.stopped), 'a flight that stands still is given up', rec.stopped);
  } catch (e) { ok(false, 'stopped', String(e.stack).slice(0, 600)); }
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(failed ? `${failed} failed` : 'all good'); process.exit(failed ? 1 : 0);
