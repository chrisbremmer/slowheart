// Sheets for judges who must not know whose version is whose.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto'; import { execFileSync, fork } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { parseArgs } from 'node:util';
import { open } from './browser.mjs'; import { inject } from './checks/inject.mjs'; import { layOut } from './checks/sheet.mjs'; import { PLANS } from './checks/plans.js';
const HELP = `Photographs several versions of the game at the same moments and lays them out for blind judges as A, B, C in random order.
  node tools/blind.mjs --roots ../r2-skin,../r2-skin-b,wip/r2-skin-c --refs PHOTOS --out JUDGES [--sets 3]
--roots    2 to 8 versions: worktrees (as they are now, also what is not committed) or branches and commits of this repository
--out      folder for the judges. Everything in it is safe to show; nothing in it tells a branch. Must be new or empty
--key      file for the key (default: in the temporary folder; its place is printed). Never inside --out
--sets     folders 1, 2, 3 in --out for as many judges, the same pictures under other letters, so that no version always comes first
--refs     folder with the real photos (cloudsea/01*.jpg, skin/05*.jpg ...), or SLOWHEART_REFS. --photos "hide=skin/01,skin/04;eye=skin/07" changes the choice
--moments  default glide,breach-rise,breach-apex,breach-over,hide,hide-far,fin,eye,wide (src/core/moments.js of this worktree, the same cameras for all)
--frames   three neighbouring frames at full size: burst, crest, dive (default all three) or none
--flight   one steered flight, the same keys in exact steps for all (default mild; tools/play.mjs --list names them) or none
--cameras  a version (worktree, branch or commit) that lends its cameras: every version is photographed at the named moments from exactly where
           this one's cameras stand. For rivals that differ only in skin or water: give their common base. Without it each version sets the
           cameras on its own body, which is right when the leap itself differs
--base     a commit. Every version given as a branch or commit is then built from it, with only the --take paths as that version has them
--take     those paths, files or folders: src/creature/hide.js,src/fx      --also 68e2354:src/glider   more paths for all, from other commits
--size 1920x1080   --jobs 2 browsers at once   --query q=medium   --again  takes new pictures although these versions have been photographed before
Each version is copied first, so nobody needs to stop working on it. Pictures are kept in the temporary folder by their content: with one
new rival only that one is photographed. Console errors stand in the key, not on the sheets. About a minute and a half for each version.
At the end it says whether the body lies in the same place in every version's pictures, and if not, in which pictures and why.`;
const MOMENTS = 'glide,breach-rise,breach-apex,breach-over,hide,hide-far,fin,eye,wide', HERE = path.dirname(fileURLToPath(import.meta.url)), REPO = path.dirname(HERE), PARTS = ['index.html', 'src', 'vendor', 'assets'];
// The nearest thing in nature for each moment, by folder and number of the photo.
const CLOUD = ['cloudsea/01', 'cloudsea/03', 'cloudsea/05'], LEAP = ['skin/06', 'skin/05', 'cloudsea/01'], PHOTOS = {
  glide: CLOUD, start: CLOUD, shape: CLOUD, after: CLOUD, 'sky-sun': ['cloudsea/02', 'cloudsea/01', 'cloudsea/04'], 'sky-antisun': ['cloudsea/01', 'cloudsea/05', 'cloudsea/03'], 'sky-side': CLOUD, 'sky-down': ['cloudsea/03', 'cloudsea/04', 'cloudsea/05'],
  'breach-start': LEAP, 'breach-rise': LEAP, 'breach-apex': LEAP, 'breach-over': LEAP, 'breach-fall': LEAP, wide: ['skin/05', 'skin/06', 'cloudsea/01'], flight: LEAP,
  hide: ['skin/01', 'skin/04', 'skin/03'], 'hide-far': ['skin/01', 'skin/05', 'skin/04'], fin: ['fin/01', 'fin/02', 'skin/05'], eye: ['skin/07', 'skin/03', 'skin/04'], chain: ['chain/01', 'chain/02', 'chain/04'], frames: [],
};
const SAYS = { 'cloudsea/01': 'cumulus in evening sun', 'cloudsea/02': 'sun on a cloud deck', 'cloudsea/03': 'broken deck, low sun', 'cloudsea/04': 'rolls in gold light', 'cloudsea/05': 'deck in blue shade', 'cloudsea/06': 'rain at sunset', 'skin/01': 'wet back of a humpback', 'skin/02': 'barnacles on a whale', 'skin/03': 'chin of a humpback', 'skin/04': 'gray whale, scars and glints', 'skin/05': 'humpback leaping', 'skin/06': 'humpback leaping, side light', 'skin/07': 'eye of a whale, under water', 'fin/01': 'bat wing lit from behind', 'fin/02': 'tail fin of a fish', 'chain/01': 'old ship chain', 'chain/02': 'one worn link', 'chain/03': 'dry rust', 'chain/04': 'damp rust' };
const FRAMES = { burst: { on: 'burst', after: 1.2, spot: 'cloud', says: 'a second after the head breaks the clouds, where the body goes through them' }, crest: { on: 'crest', after: 0.5, spot: 'skin', says: 'at the top of the leap, the part of the body nearest to the camera' }, dive: { on: 'dive', after: 0.8, spot: 'cloud', says: 'as the head goes back in, where the body goes through the clouds' } };
const SAID = { glide: 'gliding, before anything happens', 'breach-rise': 'the head comes up, the player\'s camera', 'breach-apex': 'near the top of the leap, the player\'s camera', 'breach-over': 'it goes over, the player\'s camera', hide: 'the skin from 26 m', 'hide-far': 'the skin from 170 m', fin: 'a side fin', eye: 'the eye; its size and shape are meant to be so', wide: 'the whole leap from far off' };
const git = (dir, ...a) => { try { return execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28 }).trim(); } catch { return ''; } };
const files = (dir, at = '') => fs.readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(dir, path.join(at, e.name)) : [path.join(at, e.name)]).sort();

// ---- the versions ----
// Copies what a page needs, so that work in the worktree can go on. Returns what the key will say, and a number made from the content.
// With a base, a version given as a branch or commit is the base with only the taken paths as that version has them: what its owner may change.
function copy(given, to, { repo = REPO, base = '', paths = [], also = [] } = {}) {
  fs.rmSync(to, { recursive: true, force: true }); fs.mkdirSync(to, { recursive: true }); const dir = path.resolve(given), info = { given };
  const commitOf = x => git(repo, 'rev-parse', '--verify', '--quiet', x + '^{commit}'), clear = p => fs.rmSync(path.join(to, p), { recursive: true, force: true });
  // Unpacks paths of a commit; returns those it does not have.
  const unpack = (commit, list) => { const have = list.filter(p => git(repo, 'ls-tree', '--name-only', commit, p)); if (have.length) { fs.writeFileSync(to + '.tar', execFileSync('git', ['-C', repo, 'archive', commit, ...have], { maxBuffer: 1 << 28 })); execFileSync('tar', ['-xf', to + '.tar', '-C', to]); fs.rmSync(to + '.tar'); } return list.filter(p => !have.includes(p)); };
  if (fs.existsSync(path.join(dir, 'index.html'))) {
    for (const p of PARTS) if (fs.existsSync(path.join(dir, p))) fs.cpSync(path.join(dir, p), path.join(to, p), { recursive: true });
    if (git(dir, 'rev-parse', '--show-prefix') === '' && git(dir, 'rev-parse', '--git-dir')) { info.branch = git(dir, 'branch', '--show-current'); info.commit = git(dir, 'rev-parse', 'HEAD'); info.changed = git(dir, 'status', '--porcelain', '--', ...PARTS).split('\n').filter(Boolean); }
  } else {
    info.commit = commitOf(given); if (!info.commit) throw new Error(`"${given}" is neither a folder with an index.html nor a branch or commit of this repository`); info.branch = given;
    if (base) {
      info.base = commitOf(base); if (!info.base) throw new Error(`--base "${base}" is not a commit of this repository`); unpack(info.base, PARTS);
      for (const [c, p] of also) { const from = commitOf(c); clear(p); if (!from || unpack(from, [p]).length) throw new Error(`--also: there is no ${p} in "${c}"`); }
      // A path that this version no longer has is gone here too.
      info.take = paths; info.without = paths.filter(p => { clear(p); return unpack(info.commit, [p]).length; });
    } else unpack(info.commit, PARTS);
  }
  const sum = crypto.createHash('sha1'); for (const f of files(to)) if (!/\.test\.mjs$/.test(f)) sum.update(f).update(fs.readFileSync(path.join(to, f))); info.sum = sum.digest('hex'); return info;
}

// ---- the pictures: one browser for one version, in a process of its own ----
async function shoot({ game, dir, size, query, moments, frames, flight, cams = null }) {
  const { page, errors, warnings, close } = await open({ root: game, size, query, timeout: 240000, onTurn: () => process.send?.({ turn: true }) }), rec = { taken: {}, notes: [], failed: [] }, t0 = Date.now();
  try {
    if (!await page.evaluate('!!window.SH?.isReady')) throw new Error('the game never became ready'); await inject(page);
    await page.exposeFunction('keep', (name, url, info) => { fs.writeFileSync(path.join(dir, name + '.jpg'), Buffer.from(url.split(',')[1], 'base64')); rec.taken[name] = info; });
    const r = await page.evaluate(async ({ moments, frames, cams }) => { const at = f => new URL('__checks/' + f, document.baseURI).href, film = await import(at('film.js')), { MOMENTS } = await import(at('moments.js')), list = moments.map(n => MOMENTS.find(m => m.name === n)); return film.moments(list, frames, keep, cams); }, { moments, frames: frames.map(f => ({ name: 'frames-' + f, ...FRAMES[f] })), cams });
    rec.seen = r.seen; if (r.missing.length) rec.notes.push('not reached: ' + r.missing.join(', '));
    if (flight) await page.evaluate(async name => { const film = await import(new URL('__checks/film.js', document.baseURI).href); await film.flight(name, undefined, (n, ...x) => keep('flight-' + n, ...x)); }, flight);
  } catch (e) { rec.failed.push('stopped: ' + String(e.message || e).split('\n').slice(0, 2).join(' ')); }
  await close(); rec.errors = [...new Set(errors)].slice(0, 20).map(e => e.slice(0, 600)); rec.warnings = [...new Set(warnings)].slice(0, 20).map(e => e.slice(0, 300)); rec.seconds = Math.round((Date.now() - t0) / 1000); return rec;
}
const nothing = why => ({ taken: {}, errors: [], warnings: [], notes: [], failed: [why] });
const inChild = (spec, limit = 15 * 60e3) => new Promise(done => {
  const p = fork(fileURLToPath(import.meta.url), ['--shoot', JSON.stringify(spec)], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }); let end = v => { clearTimeout(timer); end = () => {}; done(v); }, timer = setTimeout(() => p.kill(), 60 * 60e3);
  p.on('message', m => { if (m.turn) { clearTimeout(timer); timer = setTimeout(() => { p.kill(); end(nothing(`no end in ${limit / 60e3} minutes`)); }, limit); } else end(m); }); p.on('exit', c => end(nothing(`the browser process ended (${c})`)));
});

// ---- nothing may tell ----
// Everything that could name a version: how it was given, its folder, its branch and the last part of it, its commit. Then every file of the judges is searched, names and contents.
export function telling(rivals) { const w = new Set(); for (const r of rivals) for (const x of [r.given, path.basename(path.resolve(r.given)), r.branch, r.branch?.split('/').pop(), r.commit, r.commit?.slice(0, 7)]) if (x && x.length > 1) w.add(x); return [...w]; }
const whole = w => new RegExp(`(^|[^A-Za-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9])`, 'i');
export function leaks(dir, words) {
  const o = [];
  for (const f of files(dir)) { const b = fs.readFileSync(path.join(dir, f)), text = /\.(txt|md|json|html)$/.test(f); for (const w of words) { if (whole(w).test(f)) o.push(`the name of ${f} says "${w}"`); if (text ? whole(w).test(b.toString('utf8')) : w.length > 4 && b.includes(w)) o.push(`${f} contains "${w}"`); } }
  return o;
}

// ---- the same place in every picture ----
// With every picture the page writes down the camera and 33 places along the body with its girth there (where() in checks/film.js).
// outline(): where each place lies in the picture, and how wide the body is there, in widths of the picture; null behind the camera.
const turned = ([x, y, z, w], v) => { const a = 2 * (y * v[2] - z * v[1]), b = 2 * (z * v[0] - x * v[2]), c = 2 * (x * v[1] - y * v[0]); return [v[0] + w * a + y * c - z * b, v[1] + w * b + z * a - x * c, v[2] + w * c + x * b - y * a]; };
export function outline({ cam, body }) {
  const [cx, cy, cz, qx, qy, qz, qw, fov, aspect] = cam, ty = Math.tan(fov * Math.PI / 360);
  return body.map(([x, y, z, r]) => { const v = turned([-qx, -qy, -qz, qw], [x - cx, y - cy, z - cz]), d = -v[2]; if (!(d > 1)) return null; const o = { x: (v[0] / d / ty / aspect + 1) / 2, y: (1 - v[1] / d / ty) / 2 / aspect, r: r / d / ty / aspect / 2 }; o.in = o.x + o.r > 0 && o.x - o.r < 1 && o.y + o.r > 0 && o.y - o.r < 1 / aspect; return o; });
}
// How far the same places of the body lie apart in two pictures, at most, as a share of the picture's width. Only places that are in one of the pictures count.
export function apart(a, b) { let worst = 0; for (let i = 0; i < a.length; i++) { const p = a[i], q = b[i]; if (!(p?.in || q?.in)) continue; worst = Math.max(worst, p && q ? Math.hypot(p.x - q.x, p.y - q.y) + Math.abs(p.r - q.r) : 1); } return Math.min(worst, 1); }
// What differs between two records of the same picture, in the order in which one thing causes the next.
function why(a, b) {
  const far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), body = Math.max(...a.body.map((p, i) => far(p, b.body[i]))), stand = far(a.cam, b.cam), dot = [3, 4, 5, 6].reduce((n, i) => n + a.cam[i] * b.cam[i], 0), turn = 2 * Math.acos(Math.min(1, Math.abs(dot))) * 180 / Math.PI;
  if (Math.abs(a.t - b.t) > 0.002) return `taken ${Math.abs(a.t - b.t).toFixed(2)} s apart in the flight: the leap came at another time`;
  if (body > 0.5) return `the body itself lies up to ${body.toFixed(0)} m elsewhere: the leap, or the flight it answers to, is not the same`;
  if (stand > 0.05 || turn > 0.05 || Math.abs(a.cam[7] - b.cam[7]) > 0.05) return `the body lies in the same place, but the camera stands ${stand.toFixed(1)} m away and is turned by ${turn.toFixed(1)} degrees${a.fixed ? ': the camera of this moment is set on the skin, so surface() or eyeView() gives other places' : ': the player\'s camera, so the flight or the camera rules differ'}`;
  return `same camera, same centre line: the body is up to ${Math.max(...a.body.map((p, i) => Math.abs(p[3] - b.body[i][3]))).toFixed(1)} m thicker or thinner`;
}
// versions: what was written down for each, { picture: where }, in the order they were given. For every picture the version that lies nearest to all
// others counts as the usual one, and the others are measured against it.
export const SAME = 3; // percent of the picture's width by which an outline may lie elsewhere before it is called another framing
export function framing(versions) {
  const out = { limit: SAME, compared: 0, worst: 0, differ: {} };
  for (const name of new Set(versions.flatMap(v => Object.keys(v || {})))) {
    const got = versions.map((v, i) => ({ i, w: v?.[name] })).filter(x => x.w?.cam && x.w.body); if (got.length < 2) continue; out.compared++;
    const shape = got.map(x => outline(x.w)), d = got.map((_, a) => got.map((_, b) => apart(shape[a], shape[b]) * 100)), sum = d.map(row => row.reduce((p, q) => p + q, 0)), usual = sum.indexOf(Math.min(...sum));
    const others = got.map((x, a) => ({ version: x.i + 1, percent: +d[a][usual].toFixed(1), why: a === usual ? '' : why(x.w, got[usual].w) })).filter((x, a) => a !== usual), most = Math.max(...others.map(x => x.percent));
    out.worst = Math.max(out.worst, most); if (most > SAME) out.differ[name] = { usual: got[usual].i + 1, others: others.filter(x => x.percent > SAME) };
  }
  return out;
}
// What blind.mjs says about it, without a name of a version.
export function framingSays(f, n) {
  const bad = Object.entries(f.differ); if (!f.compared) return ['framing: nothing to compare, the pictures carry no cameras'];
  if (!bad.length) return [`framing: the body lies in the same place in all ${n} versions, in each of ${f.compared} pictures (largest difference ${f.worst.toFixed(1)} % of the picture's width, limit ${f.limit})`];
  return [`FRAMING DIFFERS in ${bad.length} of ${f.compared} pictures: the body lies up to ${f.worst.toFixed(0)} % of the picture's width elsewhere (limit ${f.limit}). That is expected when the leap itself differs.`,
    `  If only skin or water differs, the versions were not drawn from the same place: run again with --cameras <their common base>, and see what else differs:`,
    ...bad.slice(0, 8).map(([name, x]) => `  ${name}: ${x.others.map(o => `version ${o.version} of --roots by ${o.percent} %, ${o.why}`).join('; ')}`), ...(bad.length > 8 ? [`  and ${bad.length - 8} more: the key lists them all`] : [])];
}

// ---- sheets ----
const LETTERS = 'ABCDEFGH';
export function shuffle(n) { const a = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function sheetsFor(dir, order, { moments, frames, flight, size, photo, title }) { // order: folder of pictures behind each letter
  const [W, H] = size.split('x').map(Number), ratio = W / H, n = order.length, real = m => { const l = photo(m); return l.length ? [{ cols: 3, ratio: 1.5, cells: l }] : []; }, pic = (i, name) => path.join(order[i], name + '.jpg'), all = f => order.map((_, i) => f(i)), out = []; let k = 0; const file = name => path.join(dir, `${String(++k).padStart(2, '0')}-${name}.jpg`);
  for (const m of moments) out.push({ file: file(m), title: `${m}: ${SAID[m] || 'the same moment'}`, note: `${title} At full size: ${all(i => `full/${LETTERS[i]}/${m}.jpg`).join(', ')}`, rows: [...real(m), { cols: Math.min(n, 2), ratio, cells: all(i => ({ picture: pic(i, m), label: LETTERS[i] })) }] });
  for (const f of frames) out.push({ file: file('frames-' + f), title: `neighbouring frames: ${FRAMES[f].says}`, note: 'Three frames, 1/60 s apart, cut out at full size. Fourth: what does not follow from the frames round it, 8 times stronger. Moving edges show a little, flicker and crawling a lot.', rows: [{ cols: 1, ratio: 1920 / 400, cells: all(i => ({ picture: pic(i, 'frames-' + f), label: LETTERS[i] })) }] });
  if (flight) { const shots = PLANS[flight].steps.filter(s => s[1] === 'shot'), PER = 3; for (let a = 0; a < shots.length; a += PER) out.push({ file: file(`flight-${a / PER + 1}`), title: `the same steered flight, part ${a / PER + 1} of ${Math.ceil(shots.length / PER)}`, note: 'The same keys at the same moments for all, the player\'s own camera. Time runs down the sheet.', rows: [...real('flight'), { cols: n, ratio, cells: shots.slice(a, a + PER).flatMap(([t, , s]) => all(i => ({ picture: pic(i, 'flight-' + s), label: LETTERS[i], text: `${t} s` }))) }] }); }
  return out;
}
const README = (n, moments, frames, flight) => `${n} versions of the same game, called ${[...LETTERS.slice(0, n)].join(', ')}. Which is whose is not told here; please do not try to find out.

Each sheet shows one moment. First real photos of the nearest thing in nature, then every version at the very same moment of the game.
  01 to ${String(moments.length).padStart(2, '0')}    ${moments.join(', ')}
${frames.length ? `  frames    three neighbouring frames, 1/60 s apart, cut out at full size, and what flickers between them\n` : ''}${flight ? `  flight    one flight with the same keys for all, through the player's own camera, in order of time\n` : ''}  full/     the single pictures at full size, one folder for each letter. The sheets are shrunk: look here before you judge a detail

The photos show how real skin, water, cloud and light behave. The creature is invented: a mile long, overgrown, with one very large
almond-shaped eye on each side. Its size and shape are not mistakes. The question is which version could pass for a photograph or a film.
`;

export async function blind({ roots, out, key, sets = 1, refs, photos = '', moments = MOMENTS.split(','), frames = Object.keys(FRAMES), flight = 'mild', size = '1920x1080', query = '', jobs = 2, again = false, cameras = '', base = '', paths = [], also = [], repo = REPO, work = path.join(os.tmpdir(), 'slowheart-blind'), take = inChild, say = console.log }) {
  if (fs.existsSync(out) && fs.readdirSync(out).length) throw new Error(`${out} is not empty: take a new folder, or an old sheet might stay between the new ones`); const id = crypto.randomBytes(3).toString('hex'); key ||= path.join(work, `key-${id}.json`); if (!path.relative(path.resolve(out), path.resolve(key)).startsWith('..')) throw new Error('the key must not lie in the folder for the judges');
  const choice = Object.fromEntries(photos.split(';').filter(Boolean).map(p => { const [m, l] = p.split('='); return [m.trim(), (l || '').split(',').map(x => x.trim()).filter(Boolean)]; })), absent = new Set();
  const photo = m => (choice[m] || PHOTOS[m] || CLOUD).map(p => { const [d, f] = p.split('/'), at = refs && path.join(refs, d), hit = at && fs.existsSync(at) ? fs.readdirSync(at).find(x => x.startsWith(f) && /\.(jpe?g|png|webp)$/i.test(x)) : null; if (!hit) { absent.add(p); return null; } return { picture: path.join(at, hit), label: 'real photo', text: SAYS[p.slice(0, p.indexOf('/') + 3)] || '' }; }).filter(Boolean);
  for (const m of [...moments, ...(flight ? ['flight'] : [])]) photo(m); if (refs && absent.size) say(`photos not found in --refs: ${[...absent].join(', ')}`);
  // Copies, and pictures of those that have none yet. What the pictures depend on: the game, these tools, and what was asked for.
  fs.mkdirSync(work, { recursive: true }); const tool = crypto.createHash('sha1'); for (const f of ['checks/film.js', 'checks/lib.js', 'checks/plans.js', '../src/core/moments.js']) tool.update(fs.readFileSync(path.join(HERE, f))); const tools = tool.digest('hex'), sha = (...x) => crypto.createHash('sha1').update(x.join('|')).digest('hex');
  const build = { repo, base, paths: paths.map(p => p.replace(/\/+$/, '')), also: also.map(x => { const i = x.indexOf(':'); return [x.slice(0, i), x.slice(i + 1).replace(/\/+$/, '')]; }) };
  for (const p of [...build.paths, ...build.also.map(x => x[1])]) if (!p || path.isAbsolute(p) || p.split('/').includes('..') || !PARTS.includes(p.split('/')[0])) throw new Error(`"${p}" is not a path inside the game (${PARTS.join(', ')})`); if (base && !build.paths.length) throw new Error('--base needs --take: the paths that each version may bring along'); if (!base && (build.paths.length || build.also.length)) throw new Error('--take and --also need --base');
  const rivals = roots.map((given, i) => { const game = path.join(work, `game-${id}-${i}`), r = copy(given, game, build); r.game = game; return r; }), drop = why => { for (const r of rivals) fs.rmSync(r.game, { recursive: true, force: true }); throw new Error(why); };
  const nowhere = build.paths.filter(p => rivals.every(r => r.without?.includes(p))); if (nowhere.length) drop(`--take: none of the versions has "${nowhere[0]}"`);
  // A version that lends its cameras is photographed first, at the named moments only, and its own pictures are not shown.
  let cams = null, lent = null; if (cameras) {
    const game = path.join(work, `game-${id}-c`); let l; try { l = copy(cameras, game, build); } catch (e) { drop('--cameras: ' + (e.message || e)); } const ask = { size, query, moments, frames: [], flight: null }, dir = path.join(work, sha(l.sum, tools, JSON.stringify(ask), 'lends').slice(0, 16)), done = path.join(dir, 'done.json');
    let rec = !again && fs.existsSync(done) ? JSON.parse(fs.readFileSync(done, 'utf8')) : null; if (!rec) { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); rec = await take({ game, dir, ...ask }); if (!rec.failed.length) fs.writeFileSync(done, JSON.stringify(rec)); }
    fs.rmSync(game, { recursive: true, force: true }); cams = Object.fromEntries(Object.entries(rec.taken).filter(([, w]) => w.fixed && w.cam).map(([name, w]) => [name, w.cam])); lent = { given: cameras, branch: l.branch, commit: l.commit, moments: Object.keys(cams), errors: rec.errors, failed: rec.failed };
    if (rec.failed.length || !lent.moments.length) drop(`the version that should lend its cameras gave none${rec.failed.length ? ': ' + rec.failed.join('; ') : ' (no moment with a camera of its own was asked for)'}`); say(`one version lends its cameras for ${lent.moments.join(', ')}`);
  }
  const spec = JSON.stringify({ size, query, moments, frames, flight }), about = sha(tools, spec, JSON.stringify(FRAMES), cams ? JSON.stringify(cams) : '');
  for (const r of rivals) r.dir = path.join(work, sha(r.sum, about).slice(0, 16));
  const same = rivals.findIndex((r, i) => rivals.findIndex(q => q.sum === r.sum) !== i); if (same >= 0) say(`note: ${rivals[same].given} is the same game, byte for byte, as another one given`);
  const todo = [...new Map(rivals.map(r => [r.dir, r])).values()].filter(r => again || !fs.existsSync(path.join(r.dir, 'done.json'))); if (todo.length < rivals.length) say(`${rivals.length - todo.length} of ${rivals.length} versions have been photographed before`);
  const queue = shuffle(todo.length).map(i => todo[i]); await Promise.all(Array.from({ length: Math.min(jobs, 2, queue.length) }, async () => { for (let r; (r = queue.shift());) { fs.rmSync(r.dir, { recursive: true, force: true }); fs.mkdirSync(r.dir, { recursive: true }); const rec = await take({ game: r.game, dir: r.dir, size, query, moments, frames, flight, cams }); if (!rec.failed.length) fs.writeFileSync(path.join(r.dir, 'done.json'), JSON.stringify(rec)); r.rec = rec; say(`photographed one version in ${rec.seconds ?? '?'} s${rec.failed.length ? ': INCOMPLETE, see the key' : ''}`); } }));
  for (const r of rivals) { r.rec ||= rivals.find(q => q.dir === r.dir && q.rec)?.rec || JSON.parse(fs.readFileSync(path.join(r.dir, 'done.json'), 'utf8')); fs.rmSync(r.game, { recursive: true, force: true }); }
  // One folder for each judge. The first order is drawn by lot; each further one moves everybody up by one place.
  const lot = shuffle(rivals.length), given = [], sheets = [], many = sets > 1; fs.mkdirSync(out, { recursive: true });
  for (let s = 0; s < sets; s++) {
    const order = lot.map((_, i) => lot[(i + s) % lot.length]), dir = many ? path.join(out, String(s + 1)) : out; fs.mkdirSync(dir, { recursive: true }); given.push(Object.fromEntries(order.map((r, i) => [LETTERS[i], roots[r]])));
    for (const [i, r] of order.entries()) { const to = path.join(dir, 'full', LETTERS[i]); fs.mkdirSync(to, { recursive: true }); for (const f of fs.readdirSync(rivals[r].dir)) if (f.endsWith('.jpg')) fs.copyFileSync(path.join(rivals[r].dir, f), path.join(to, f)); }
    sheets.push(...await layOut(sheetsFor(dir, order.map(r => rivals[r].dir), { moments, frames, flight, size, photo, title: 'Above: real photos.' }))); fs.writeFileSync(path.join(dir, 'READ-ME.txt'), README(rivals.length, moments, frames, flight));
  }
  // The same date on everything: the order in which files were made tells nothing either.
  const now = new Date(); for (const f of files(out)) fs.utimesSync(path.join(out, f), now, now);
  const common = README(rivals.length, moments, frames, flight) + moments.concat(frames).join(' '), words = telling(rivals).filter(w => !whole(w).test(common)); // words that stand on every sheet tell nothing
  const found = leaks(out, words), place = words.filter(w => whole(w).test(path.resolve(out)));
  const trouble = rivals.filter(r => r.rec.errors.length || r.rec.failed.length).length, times = r => Object.fromEntries(Object.entries(r.rec.taken).map(([name, w]) => [name, +w.t?.toFixed(3)]));
  // Does the body lie in the same place in every version's pictures? Said to whoever runs this, and written into the key with the names.
  const frame = framing(rivals.map(r => r.rec.taken)), named = Object.fromEntries(Object.entries(frame.differ).map(([name, x]) => [name, { usual: roots[x.usual - 1], others: x.others.map(o => ({ ...o, version: roots[o.version - 1] })) }]));
  fs.mkdirSync(path.dirname(key), { recursive: true }); fs.writeFileSync(key, JSON.stringify({ id, made: now.toISOString(), judges: path.resolve(out), letters: many ? Object.fromEntries(given.map((g, i) => [i + 1, g])) : given[0], versions: rivals.map(r => ({ given: r.given, branch: r.branch, commit: r.commit, builtOn: r.base, taking: r.take, notCommitted: r.changed, errors: r.rec.errors, warnings: r.rec.warnings, notes: [...r.rec.notes, ...(r.without?.length ? [`this version has no ${r.without.join(', ')}: left out of its build too`] : [])], failed: r.rec.failed, leap: r.rec.seen, seconds: r.rec.seconds, pictures: r.dir, times: times(r) })),
    asked: { moments, frames, flight, size, query, base: base || undefined, take: build.paths, also }, cameras: lent || 'each version its own', framing: { limitPercent: frame.limit, pictures: frame.compared, worstPercent: +frame.worst.toFixed(1), differ: named } }, null, 1));
  if (found.length) throw new Error('something gives a version away, do not show this folder: ' + found.slice(0, 5).join('; ')); if (place.length) say(`CAREFUL: the path of --out itself says "${place[0]}"`);
  say(`${files(out).filter(f => /^(\d\/)?\d\d-/.test(f)).length} sheets for the judges in ${out}`); say(`the key, not for the judges: ${key}`); if (trouble) say(`${trouble} of the versions had console errors or did not finish: the key says which`);
  for (const l of framingSays(frame, rivals.length)) say(l); const gone = rivals.filter(r => r.without?.length).length; if (gone) say(`${gone} of the versions lack a path that was to be taken: the key says which`);
  return { key, trouble, letters: given, sheets, framing: frame };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--shoot') { const r = await shoot(JSON.parse(process.argv[3])).catch(e => nothing(String(e.message || e).slice(0, 400))); process.send(r, () => process.exit(0)); }
  else {
    const { values: a } = parseArgs({ options: { roots: { type: 'string' }, out: { type: 'string' }, key: { type: 'string' }, sets: { type: 'string', default: '1' }, refs: { type: 'string', default: process.env.SLOWHEART_REFS || '' }, photos: { type: 'string', default: '' }, moments: { type: 'string', default: MOMENTS }, frames: { type: 'string', default: Object.keys(FRAMES).join(',') }, flight: { type: 'string', default: 'mild' }, size: { type: 'string', default: '1920x1080' }, jobs: { type: 'string', default: '2' }, query: { type: 'string', default: '' }, work: { type: 'string' }, again: { type: 'boolean', default: false }, cameras: { type: 'string', default: '' }, base: { type: 'string', default: '' }, take: { type: 'string', default: '' }, also: { type: 'string', default: '' }, help: { type: 'boolean', short: 'h', default: false } } });
    if (a.help) { console.log(HELP); process.exit(0); } const list = s => s === 'none' ? [] : s.split(',').map(x => x.trim()).filter(Boolean), roots = list(a.roots || ''), wrong = m => { console.error(m); process.exit(2); };
    if (!a.roots || !a.out) wrong('--roots and --out are required\n' + HELP); if (roots.length < 2 || roots.length > 8) wrong('--roots needs 2 to 8 versions'); if (!a.refs || !fs.existsSync(a.refs)) wrong('--refs DIR: the folder with the real photos (or set SLOWHEART_REFS)');
    const { MOMENTS: known } = await import('../src/core/moments.js').catch(() => ({ MOMENTS: null })), moments = list(a.moments), odd = known ? moments.filter(m => !known.some(k => k.name === m)) : []; if (odd.length) wrong(`unknown moment: ${odd}. Known: ${known.map(k => k.name).join(', ')}`);
    const frames = list(a.frames), flight = a.flight === 'none' ? null : a.flight; if (frames.some(f => !FRAMES[f])) wrong(`--frames knows ${Object.keys(FRAMES).join(', ')} and none`); if (flight && !PLANS[flight]) wrong(`no flight "${flight}". Known: ${Object.keys(PLANS).join(', ')}, none`);
    try { const r = await blind({ ...a, take: undefined, paths: list(a.take), also: list(a.also), roots, moments, frames, flight, sets: Math.max(1, Math.min(9, +a.sets | 0)), jobs: Math.max(1, +a.jobs | 0) }); process.exit(r.trouble ? 1 : 0); } catch (e) { console.error(String(e.message || e)); process.exit(1); }
  }
}
