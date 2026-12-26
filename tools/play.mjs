// Plays the page a player gets, with its own clock, sound and automatic quality, pressing real keys along a named flight plan.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { parseArgs } from 'node:util';
import { open } from './browser.mjs'; import { PLANS, planned } from './checks/plans.js';
const HELP = `Plays the live page with real key presses along a flight plan, takes pictures and writes down what happened.
  node tools/play.mjs --root . --out DIR [--plan mild] [--size 1920x1080] [--until 40] [--query q=high] [--alone]
  node tools/play.mjs --url https://... --out DIR       the published game instead of a worktree
  node tools/play.mjs --list                            the flight plans (tools/checks/plans.js)
Writes DIR/<picture>.jpg as the player sees them, words included, a contact sheet DIR/play-sheet.jpg, and everything in numbers in DIR/play.json.
Prints one line per picture (time, speed, boost, distance to the creature's skin, frames a second just before, share of the pixel rows drawn),
then the sounds in order, frame times without the moments of picture taking, and console errors and warnings. Exit code 1 after an error.
--until  stops at this second of the flight          --size  of the window; the plan's keys stay the same
--query  goes into the address: q=high fixes the picture quality, so that a busy computer cannot lower it. Use it to compare pictures
--alone  waits for a timing window and has the graphics card to itself: only then do frame times say anything. Keep it under a minute`;
const nap = ms => new Promise(r => setTimeout(r, ms)), r1 = x => Math.round(x * 10) / 10, q = (a, p) => a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : NaN;

// Runs in the page before the start: notes sounds, events, keys as they arrive, and every frame. Changes nothing that is drawn or flown.
function listen() {
  const c = SH.ctx, P = window.PLAY = { sounds: [], frames: [], keys: [], busy: false, calm: 0 }, t = () => Math.round(c.time * 100) / 100, note = (what, extra) => P.sounds.push({ t: t(), what, ...extra }), A = c.audio, own = A.play;
  if (own) A.play = function (name, ...x) { const v = own.call(this, name, ...x), h = c.creature.spine.frame(0.02).pos; note(name, { heard: !!v, head: [Math.round(h.y), Math.round(h.distanceTo(c.flight.pos))] }); return v; };
  for (const [n, say] of [['breach', () => 'breach called'], ['splash', e => 'splash ' + e.detail.part], ['quality', e => `pixels ${e.scale}`], ['lockloss', () => 'mouse let go'], ['pause', () => c.game.paused ? 'PAUSED' : 'goes on']]) c.events.addEventListener(n, e => note(say(e), { event: true }));
  for (const n of ['keydown', 'keyup']) addEventListener(n, e => { if (!e.repeat) P.keys.push([t(), n === 'keydown' ? 'down' : 'up', e.code, e.isTrusted]); }, true);
  // Frames while a picture is taken, and for a moment after, say nothing about the game.
  let last = 0; const tick = now => { if (P.busy) P.calm = now + 120; else if (last && now > P.calm && c.time > 1) P.frames.push([now - last, c.time]); last = now; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
}
function numbers() {
  const c = SH.ctx, f = c.flight, s = SH.stats(), near = window.PLAY?.frames.slice(-60) || [], h = c.creature.spine.frame(0.02).pos;
  return { t: c.time, phase: s.phase, speed: f.speed, boost: f.boost, boosting: !!f.boosting, creature: c.creature.project(f.pos).distance, head: h.y, height: f.pos.y, skim: Math.min(f.skim, 9999), pos: f.pos.toArray().map(x => Math.round(x)), yaw: f.yaw, fps: near.length > 9 ? 1000 * near.length / near.reduce((a, x) => a + x[0], 0) : s.fps, quality: s.quality, scale: s.scale, drawn: [c.U.uRes.value.x, c.U.uRes.value.y], paused: c.game.paused, started: c.game.started };
}
const line = n => `${n.t.toFixed(1).padStart(5)} s  ${n.speed.toFixed(0).padStart(3)} m/s  boost ${n.boost.toFixed(2)}${n.boosting ? '!' : ' '} creature ${(n.creature > 5000 ? 'far' : n.creature.toFixed(0) + ' m').padStart(6)}  ${(n.fps ?? 0).toFixed(0).padStart(3)} fps  pixels ${n.scale.toFixed(2)}  ${n.phase.padEnd(6)}`;

export async function play({ root = '.', url = null, size = '1920x1080', plan = 'mild', out, until = Infinity, query = '', alone = false, title = 2500, patience = 15000, say = console.log } = {}) {
  const flight = planned(plan, until), files = []; fs.mkdirSync(out, { recursive: true });
  const { page, errors, warnings, close } = await open({ root, url, size, query, live: true, exclusive: alone }), others = () => { try { return fs.readdirSync(path.join(os.tmpdir(), 'slowheart-gpu')).filter(f => f.startsWith('shared-')).length - 1; } catch { return 0; } }, rec = { plan, alone, others: Math.max(0, others()), about: flight.about, end: flight.end, size, query, version: url || version(root), rows: [], late: [], load: os.loadavg()[0] };
  // The clock of the flight decides when a key goes down. It stands still while the game is paused or the graphics card is lost: then give up and say so.
  const until_ = async t => { let was = -1, still = Date.now(); for (;;) { const r = await page.waitForFunction(t => SH.ctx.time >= t, t, { polling: 'raf', timeout: Math.min(patience, 5000) }).then(() => true, e => { if (/closed|crashed/.test(e.message)) throw e; return false; }); if (r) return; const now = await page.evaluate(() => [SH.ctx.time, SH.ctx.game.paused]); if (now[0] > was + 0.01) { was = now[0]; still = Date.now(); } else if (Date.now() - still > patience) throw new Error(`the flight stands still at ${now[0].toFixed(1)} s${now[1] ? ', paused' : ''}`); } };
  const shot = async name => {
    const n = await page.evaluate(numbers).catch(e => { throw new Error('no numbers from the page: ' + e.message.split('\n')[0]); }), f = path.join(out, name + '.jpg'); await page.evaluate('window.PLAY && (PLAY.busy = true)'); await page.screenshot({ path: f, type: 'jpeg', quality: 88 }); await page.evaluate('window.PLAY && (PLAY.busy = false)');
    files.push(f); rec.rows.push({ picture: name, ...n }); say(`${line(n)} ${path.basename(f)}`);
  };
  try {
    if (!await page.evaluate('!!window.SH?.isReady')) throw new Error('the game never became ready');
    say(`flight "${plan}" to ${flight.end} s, ${size}, ${rec.version}${query ? ', ' + query : ''}`);
    await page.waitForTimeout(title); await shot('00-title'); await page.evaluate(listen);
    const [w, h] = size.split('x').map(Number); await page.mouse.click(Math.round(900 / 1920 * w), Math.round(500 / 1080 * h)); await page.waitForFunction(() => SH.ctx.game.started && SH.ctx.time < 5, null, { timeout: 15000 }).catch(() => { throw new Error('a click did not start the flight'); });
    for (const [t, what, which] of flight.steps) { await until_(t); if (what === 'shot') await shot(which); else await page.keyboard[what](which); }
    await until_(flight.end); rec.last = await page.evaluate(numbers);
  } catch (e) { rec.stopped = e.message; say('STOPPED ' + e.message); }
  const P = await page.evaluate(() => window.PLAY && { sounds: PLAY.sounds, frames: PLAY.frames, keys: PLAY.keys, ac: SH.ctx.audio.ac?.state, live: SH.ctx.audio.live }).catch(() => null); await close();
  rec.sounds = P?.sounds || []; rec.sound = P ? `${P.live ? 'on' : 'off'}, ${P.ac || 'no device'}` : 'unknown'; rec.errors = [...new Set(errors)]; rec.warnings = [...new Set(warnings)];
  // Were the keys there when the plan wanted them? Pictures and a busy computer hold them up a little.
  const asked = flight.steps.filter(s => s[1] !== 'shot'); rec.keys = P?.keys || []; rec.late = asked.map(([t, what, key]) => { const i = rec.keys.findIndex(k => !k.used && k[1] === what && k[2] === key); if (i < 0) return null; rec.keys[i].used = true; return rec.keys[i][0] - t; }); rec.untrusted = rec.keys.filter(k => !k[3]).length;
  const all = P?.frames || [], ms = all.map(f => f[0]).sort((a, b) => a - b); rec.frames = { count: ms.length, median: r1(q(ms, .5)), p95: r1(q(ms, .95)), p99: r1(q(ms, .99)), max: r1(ms.at(-1)), over40: all.filter(f => f[0] > 40).length, slowest: [...all].sort((a, b) => b[0] - a[0]).slice(0, 8).map(f => f.map(r1)) }; rec.load = [rec.load, os.loadavg()[0]].map(r1);
  if (files.length > 1) try { sheet(files, path.join(out, 'play-sheet.jpg'), w_h(size)); } catch (e) { say('no contact sheet: ' + e.message.split('\n')[0]); }
  fs.writeFileSync(path.join(out, 'play.json'), JSON.stringify(rec, null, 1)); rec.ok = !rec.stopped && !rec.errors.length; return rec;
}
const w_h = s => s.split('x').map(Number);
// Which version this is: the commit, and whether something was changed since. A plain folder has none.
function version(root) { const git = (...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); try { if (fs.realpathSync(git('rev-parse', '--show-toplevel')) !== fs.realpathSync(root)) return path.basename(path.resolve(root)); return git('rev-parse', '--short', 'HEAD') + (git('status', '--porcelain', '--', 'src', 'index.html', 'vendor') ? ' with changes' : ''); } catch { return path.basename(path.resolve(root)); } }
function sheet(files, to, [w, h]) { const W = 480, H = Math.round(W * h / w / 2) * 2, cols = Math.min(5, Math.ceil(Math.sqrt(files.length))); execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...files.flatMap(f => ['-i', f]), '-filter_complex', files.map((_, i) => `[${i}]scale=${W}:${H},setsar=1[v${i}]`).join(';') + ';' + files.map((_, i) => `[v${i}]`).join('') + `concat=n=${files.length}:v=1,tile=${cols}x${Math.ceil(files.length / cols)}`, '-frames:v', '1', '-q:v', '3', to]); }

export function summary(r) {
  const o = [], late = r.late.filter(x => x !== null), lost = r.late.length - late.length, F = r.frames;
  o.push(`sounds (${r.sound}): ` + (r.sounds.map(s => `${s.t.toFixed(1)} ${s.event ? s.what.toUpperCase() : s.what}${s.event || s.heard ? '' : ' (left out)'}`).join(' | ') || 'none'));
  o.push(`keys: ${late.length} arrived, on average ${(1000 * late.reduce((a, x) => a + x, 0) / (late.length || 1)).toFixed(0)} ms after the plan, at worst ${(1000 * Math.max(0, ...late)).toFixed(0)} ms${lost ? `; ${lost} NEVER ARRIVED` : ''}${r.untrusted ? `; ${r.untrusted} were not real` : ''}`);
  o.push(`frames: ${F.count}, median ${F.median} ms, 95th ${F.p95}, 99th ${F.p99}, longest ${F.max}; ${F.over40} over 40 ms; slowest [ms, at s] ${F.slowest.slice(0, 6).map(x => `[${x}]`).join(' ')}; load average ${r.load.join(' to ')}, ${r.alone ? 'alone on the graphics card' : `${r.others} other browsers drew at the time`}`);
  const few = Math.min(...r.rows.map(w => w.scale)); if (few < 1) o.push(`note: the automatic quality went down to ${few} of the pixels, as on a slow or busy computer. For comparing pictures add --query q=high`);
  o.push(`console: ${r.errors.length} errors, ${r.warnings.length} warnings`, ...r.errors.slice(0, 6).map(e => '  error: ' + e.slice(0, 400)), ...r.warnings.slice(0, 6).map(e => '  warning: ' + e.slice(0, 300))); return o.join('\n');
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values: a } = parseArgs({ options: { root: { type: 'string', default: '.' }, url: { type: 'string' }, size: { type: 'string', default: '1920x1080' }, plan: { type: 'string', default: 'mild' }, out: { type: 'string' }, until: { type: 'string' }, query: { type: 'string', default: '' }, alone: { type: 'boolean', default: false }, list: { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h', default: false } } });
  if (a.help) { console.log(HELP); process.exit(0); } if (a.list) { for (const [n, p] of Object.entries(PLANS)) console.log(`${n.padEnd(6)} ${p.about}; ${p.steps.filter(s => s[1] === 'shot').length} pictures, ${p.end} s`); process.exit(0); }
  if (!a.out || !PLANS[a.plan] || !/^\d+x\d+$/.test(a.size) || (a.until !== undefined && !(+a.until > 0))) { console.error(!a.out ? '--out DIR is required (keep it outside the repo)\n' + HELP : !PLANS[a.plan] ? `no flight plan "${a.plan}". Known: ${Object.keys(PLANS).join(', ')}` : '--size needs 1920x1080, --until a number of seconds'); process.exit(2); }
  const r = await play({ ...a, until: a.until ? +a.until : Infinity }); console.log(summary(r)); process.exit(r.ok ? 0 : 1);
}
