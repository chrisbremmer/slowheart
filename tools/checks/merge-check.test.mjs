// tools/merge-check.mjs without the graphics card: stand-ins take the pictures and give the words of the checks; the unpacking of the base, the
// keeping of its pictures, the pairs on the sheets, the marking of what was bad before, and the exit code are the real ones.
//   node tools/checks/merge-check.test.mjs          under a minute; lays its sheets out in a small browser that needs no graphics card
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { mergeCheck, sheetsFor, shotsOf, against, QUICK } from '../merge-check.mjs'; import { PLANS } from './plans.js';
const HERE = path.dirname(fileURLToPath(import.meta.url)), REPO = path.resolve(HERE, '../..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'slowheart-merge-test-')); let failed = 0;
const ok = (c, what, got = '') => { if (!c) failed++; console.log(`${c ? '  ok  ' : '  FAIL'} ${what}${c ? '' : '  ' + got}`); return c; };
const paint = (file, colour) => { fs.mkdirSync(path.dirname(file), { recursive: true }); execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=0x${colour}:s=192x108`, '-frames:v', '1', file]); };
const body = dx => ({ t: 1, cam: [0, 0, 0, 0, 0, 0, 1, 50, 16 / 9], body: [[dx, 0, -100, 5], [dx + 10, 0, -100, 5]] });
// A stand-in for the browser: paints one picture for each shot, red for the game in `root`, blue for any other; `skip` leaves one out.
const calls = [], taker = (root, { skip = '', dx = 0 } = {}) => async ({ game, dirs }) => { const mine = path.resolve(game) === path.resolve(root); calls.push(mine ? 'new' : 'old'); const taken = {}; for (const [plan, dir] of Object.entries(dirs)) { taken[plan] = {}; for (const { name } of shotsOf(plan)) { if (mine && `${plan}/${name}` === skip) continue; paint(path.join(dir, name + '.jpg'), mine ? 'cc2222' : '2222cc'); taken[plan][name] = body(mine ? dx : 0); } } return { taken, failed: [], errors: [], seconds: 1 }; };
const words = (root, now, before) => async ({ root: r }) => ({ code: 0, text: path.resolve(r) === path.resolve(root) ? now : before });
const BEFORE = 'PASS spine  (1 s)\n     fine\nFAIL fly-left  (2 s)\n BAD head at the burst (t=25.7): seen in 3 of 9 samples\nFAIL motion  (1 s)\n BAD velocity jump between frames: 1.5\n\n1 of 3 passed in 4 s. Failed: fly-left, motion';
const NOW = 'FAIL spine  (1 s)\n BAD body leaves its curve: 3 m\nFAIL fly-left  (2 s)\n BAD head at the burst (t=24.1): seen in 0 of 9 samples\nPASS motion  (1 s)\n     fine\n\n1 of 3 passed in 4 s. Failed: spine, fly-left';
const quiet = () => {}, cache = path.join(tmp, 'cache'), base = 'HEAD', plans = ['mild', 'left'];

// ---- the words of the checks ----
{ const a = against(NOW, BEFORE); ok(a.fresh.join() === 'spine', 'only what was not bad before counts as new', a.fresh.join()); ok(a.lines.some(l => /^NEW\s+spine: body leaves/.test(l)) && a.lines.some(l => /^bad before too\s+fly-left: head at the burst \(t=24.1\)/.test(l)) && a.lines.some(l => /^mended\s+motion: velocity jump/.test(l)), 'lines say new, bad before too, or mended', a.lines.join(' | '));
  const b = against(NOW, null); ok(b.fresh.join() === 'spine,fly-left' && b.lines.every(l => /^bad /.test(l)), 'without the words of the base every bad line counts', b.lines.join(' | ')); }
// ---- the sheets ----
{ const s = sheetsFor('/x', 'left', { base: 'abc1234', query: 'q=high', moved: { '21': 12.5 } }), cells = s.flatMap(x => x.rows[0].cells), n = shotsOf('left').length;
  ok(s.length === Math.ceil(n / 4) && cells.length === 2 * n, 'four pairs to a sheet, every shot of the plan', `${s.length} sheets, ${cells.length} cells`);
  ok(cells.every((c, i) => c.label === (i % 2 ? 'merged' : 'before') && c.picture.includes(i % 2 ? '/full/new/left/' : '/full/old/left/')) && s.every(x => x.rows[0].cols === 2), 'old left, new right, in every row');
  ok(cells.filter((c, i) => i % 2 === 0).map(c => c.picture.split('/').pop()).join() === shotsOf('left').map(x => x.name + '.jpg').join(), 'in order of time');
  ok(cells.some(c => /21, 21 s: the body lies 12.5 % of the width elsewhere/.test(c.text)) && /abc1234/.test(s[0].title), 'a pair in which the body lies elsewhere says so; the title names the base'); }
// ---- a whole run, twice ----
const out1 = path.join(tmp, 'one'), r1 = await mergeCheck({ root: REPO, out: out1, base, plans, cache, checks: ['spine', 'fly-left', 'motion'], take: taker(REPO), check: words(REPO, NOW, BEFORE), say: quiet });
ok(calls.join() === 'new,old' || calls.join() === 'old,new', 'the first run takes both games', calls.join());
ok(!r1.ok && r1.bad.join() === 'spine' && !r1.missing.length, 'a check that fails only after the merge makes the run bad', JSON.stringify([r1.ok, r1.bad, r1.missing]));
const n = plans.reduce((s, p) => s + shotsOf(p).length, 0), has = (...f) => fs.existsSync(path.join(out1, ...f));
ok(plans.every(p => shotsOf(p).every(s => has('full', 'old', p, s.name + '.jpg') && has('full', 'new', p, s.name + '.jpg'))), `all ${n} pairs at full size, in full/old and full/new`);
ok(r1.sheets.length === plans.reduce((s, p) => s + Math.ceil(shotsOf(p).length / 4), 0) && r1.sheets.every(f => fs.statSync(f).size > 2000) && has('mild-1.jpg') && has('left-1.jpg'), 'the sheets are written', r1.sheets.length);
const readme = fs.readFileSync(path.join(out1, 'README.txt'), 'utf8'), txt = fs.readFileSync(path.join(out1, 'checks.txt'), 'utf8');
ok(/NOT GOOD/.test(readme) && /NEW\s+spine/.test(readme) && /bad before too\s+fly-left/.test(readme) && /mended\s+motion/.test(readme), 'README.txt says what is new, what was bad before and what is mended', readme);
ok(/the body lies in the same place in all/.test(readme) && /old left, new right/.test(readme), 'and that the body lies in the same place in both games');
ok(txt.includes('---- the merged game ----') && txt.includes('---- before the merge (HEAD) ----') && txt.includes('seen in 0 of 9') && txt.includes('seen in 3 of 9'), 'checks.txt keeps the words of both games');
calls.length = 0; const out2 = path.join(tmp, 'two'), r2 = await mergeCheck({ root: REPO, out: out2, base, plans, cache, checks: ['spine', 'fly-left', 'motion'], take: taker(REPO, { skip: 'left/21', dx: 30 }), check: words(REPO, BEFORE, 'never asked'), say: quiet });
ok(calls.join() === 'new', 'the second run keeps the pictures and the checks of the base', calls.join());
ok(!r2.ok && r2.missing.join() === 'new/left/21' && !r2.bad.length, 'a missing picture makes the run bad, and is named; nothing new is broken when the same lines are bad', JSON.stringify([r2.ok, r2.missing, r2.bad]));
ok(/the body lies elsewhere in \d+ of \d+, at most \d/.test(fs.readFileSync(path.join(out2, 'README.txt'), 'utf8')), 'a body that lies elsewhere is told', fs.readFileSync(path.join(out2, 'README.txt'), 'utf8'));
calls.length = 0; const r3 = await mergeCheck({ root: REPO, out: path.join(tmp, 'three'), base, plans: ['mild'], cache, checks: 'none', take: taker(REPO), check: () => { throw new Error('asked for checks'); }, say: quiet });
ok(r3.ok && calls.join() === 'new', 'without checks, with all pictures: good', JSON.stringify([r3.ok, calls]));
// ---- what it refuses ----
const refused = async (o, re) => { try { await mergeCheck({ root: REPO, base, plans, cache, checks: 'none', take: taker(REPO), say: quiet, ...o }); return false; } catch (e) { return re.test(e.message); } };
ok(await refused({ out: out1 }, /not empty/), 'a folder that holds something is refused'); ok(await refused({ out: path.join(tmp, 'x'), plans: ['sideways'] }, /no flight plan/), 'an unknown plan is refused'); ok(await refused({ out: path.join(tmp, 'y'), base: 'no-such-commit' }, /not a commit/), 'an unknown base is refused'); ok(await refused({ out: path.join(tmp, 'z'), root: tmp }, /index.html is missing/), 'a folder without a game is refused');
ok(QUICK.every(c => spawnSync(process.execPath, [path.join(HERE, '../check.mjs'), '--list'], { encoding: 'utf8' }).stdout.includes(c.replace(/^fly-.*/, 'fly-'))) && ['mild', 'left', 'right', 'weave'].every(p => PLANS[p] && QUICK.includes('fly-' + p)), 'the quick checks are checks that check.mjs knows, the four flights among them');
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `${failed} FAILED` : 'all good'); process.exit(failed ? 1 : 0);
