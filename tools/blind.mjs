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
--size 1920x1080   --jobs 2 browsers at once   --query q=medium   --again  takes new pictures although these versions have been photographed before
Each version is copied first, so nobody needs to stop working on it. Pictures are kept in the temporary folder by their content: with one
new rival only that one is photographed. Console errors stand in the key, not on the sheets. About a minute and a half for each version.`;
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
function copy(given, to) {
  fs.rmSync(to, { recursive: true, force: true }); fs.mkdirSync(to, { recursive: true }); const dir = path.resolve(given), info = { given };
  if (fs.existsSync(path.join(dir, 'index.html'))) {
    for (const p of PARTS) if (fs.existsSync(path.join(dir, p))) fs.cpSync(path.join(dir, p), path.join(to, p), { recursive: true });
    if (git(dir, 'rev-parse', '--show-prefix') === '' && git(dir, 'rev-parse', '--git-dir')) { info.branch = git(dir, 'branch', '--show-current'); info.commit = git(dir, 'rev-parse', 'HEAD'); info.changed = git(dir, 'status', '--porcelain', '--', ...PARTS).split('\n').filter(Boolean); }
  } else {
    info.commit = git(REPO, 'rev-parse', '--verify', '--quiet', given + '^{commit}'); if (!info.commit) throw new Error(`"${given}" is neither a folder with an index.html nor a branch or commit of this repository`); info.branch = given;
    const have = PARTS.filter(p => git(REPO, 'ls-tree', '--name-only', info.commit, p)); fs.writeFileSync(to + '.tar', execFileSync('git', ['-C', REPO, 'archive', info.commit, ...have], { maxBuffer: 1 << 28 })); execFileSync('tar', ['-xf', to + '.tar', '-C', to]); fs.rmSync(to + '.tar');
  }
  const sum = crypto.createHash('sha1'); for (const f of files(to)) if (!/\.test\.mjs$/.test(f)) sum.update(f).update(fs.readFileSync(path.join(to, f))); info.sum = sum.digest('hex'); return info;
}

// ---- the pictures: one browser for one version, in a process of its own ----
async function shoot({ game, dir, size, query, moments, frames, flight }) {
  const { page, errors, warnings, close } = await open({ root: game, size, query, timeout: 240000, onTurn: () => process.send?.({ turn: true }) }), rec = { taken: {}, notes: [], failed: [] }, t0 = Date.now();
  try {
    if (!await page.evaluate('!!window.SH?.isReady')) throw new Error('the game never became ready'); await inject(page);
    await page.exposeFunction('keep', (name, url, info) => { fs.writeFileSync(path.join(dir, name + '.jpg'), Buffer.from(url.split(',')[1], 'base64')); rec.taken[name] = info; });
    const r = await page.evaluate(async ({ moments, frames }) => { const at = f => new URL('__checks/' + f, document.baseURI).href, film = await import(at('film.js')), { MOMENTS } = await import(at('moments.js')), list = moments.map(n => MOMENTS.find(m => m.name === n)); return film.moments(list, frames, keep); }, { moments, frames: frames.map(f => ({ name: 'frames-' + f, ...FRAMES[f] })) });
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

export async function blind({ roots, out, key, sets = 1, refs, photos = '', moments = MOMENTS.split(','), frames = Object.keys(FRAMES), flight = 'mild', size = '1920x1080', query = '', jobs = 2, again = false, work = path.join(os.tmpdir(), 'slowheart-blind'), take = inChild, say = console.log }) {
  if (fs.existsSync(out) && fs.readdirSync(out).length) throw new Error(`${out} is not empty: take a new folder, or an old sheet might stay between the new ones`); const id = crypto.randomBytes(3).toString('hex'); key ||= path.join(work, `key-${id}.json`); if (!path.relative(path.resolve(out), path.resolve(key)).startsWith('..')) throw new Error('the key must not lie in the folder for the judges');
  const choice = Object.fromEntries(photos.split(';').filter(Boolean).map(p => { const [m, l] = p.split('='); return [m.trim(), (l || '').split(',').map(x => x.trim()).filter(Boolean)]; })), absent = new Set();
  const photo = m => (choice[m] || PHOTOS[m] || CLOUD).map(p => { const [d, f] = p.split('/'), at = refs && path.join(refs, d), hit = at && fs.existsSync(at) ? fs.readdirSync(at).find(x => x.startsWith(f) && /\.(jpe?g|png|webp)$/i.test(x)) : null; if (!hit) { absent.add(p); return null; } return { picture: path.join(at, hit), label: 'real photo', text: SAYS[p.slice(0, p.indexOf('/') + 3)] || '' }; }).filter(Boolean);
  for (const m of [...moments, ...(flight ? ['flight'] : [])]) photo(m); if (refs && absent.size) say(`photos not found in --refs: ${[...absent].join(', ')}`);
  // Copies, and pictures of those that have none yet. What the pictures depend on: the game, these tools, and what was asked for.
  fs.mkdirSync(work, { recursive: true }); const tool = crypto.createHash('sha1'); for (const f of ['checks/film.js', 'checks/lib.js', 'checks/plans.js', '../src/core/moments.js']) tool.update(fs.readFileSync(path.join(HERE, f))); const spec = JSON.stringify({ size, query, moments, frames, flight }), about = tool.update(spec).update(JSON.stringify(FRAMES)).digest('hex');
  const rivals = roots.map((given, i) => { const game = path.join(work, `game-${id}-${i}`), r = copy(given, game); r.game = game; r.dir = path.join(work, crypto.createHash('sha1').update(r.sum + about).digest('hex').slice(0, 16)); return r; });
  const same = rivals.findIndex((r, i) => rivals.findIndex(q => q.sum === r.sum) !== i); if (same >= 0) say(`note: ${rivals[same].given} is the same game, byte for byte, as another one given`);
  const todo = [...new Map(rivals.map(r => [r.dir, r])).values()].filter(r => again || !fs.existsSync(path.join(r.dir, 'done.json'))); if (todo.length < rivals.length) say(`${rivals.length - todo.length} of ${rivals.length} versions have been photographed before`);
  const queue = shuffle(todo.length).map(i => todo[i]); await Promise.all(Array.from({ length: Math.min(jobs, 2, queue.length) }, async () => { for (let r; (r = queue.shift());) { fs.rmSync(r.dir, { recursive: true, force: true }); fs.mkdirSync(r.dir, { recursive: true }); const rec = await take({ game: r.game, dir: r.dir, size, query, moments, frames, flight }); if (!rec.failed.length) fs.writeFileSync(path.join(r.dir, 'done.json'), JSON.stringify(rec)); r.rec = rec; say(`photographed one version in ${rec.seconds ?? '?'} s${rec.failed.length ? ': INCOMPLETE, see the key' : ''}`); } }));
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
  const cameras = rivals.map(r => r.rec.taken), trouble = rivals.filter(r => r.rec.errors.length || r.rec.failed.length).length;
  fs.mkdirSync(path.dirname(key), { recursive: true }); fs.writeFileSync(key, JSON.stringify({ id, made: now.toISOString(), judges: path.resolve(out), letters: many ? Object.fromEntries(given.map((g, i) => [i + 1, g])) : given[0], versions: rivals.map((r, i) => ({ given: r.given, branch: r.branch, commit: r.commit, notCommitted: r.changed, errors: r.rec.errors, warnings: r.rec.warnings, notes: r.rec.notes, failed: r.rec.failed, leap: r.rec.seen, seconds: r.rec.seconds, pictures: r.dir, times: cameras[i] })), asked: { moments, frames, flight, size, query } }, null, 1));
  if (found.length) throw new Error('something gives a version away, do not show this folder: ' + found.slice(0, 5).join('; ')); if (place.length) say(`CAREFUL: the path of --out itself says "${place[0]}"`);
  say(`${files(out).filter(f => /^(\d\/)?\d\d-/.test(f)).length} sheets for the judges in ${out}`); say(`the key, not for the judges: ${key}`); if (trouble) say(`${trouble} of the versions had console errors or did not finish: the key says which`); return { key, trouble, letters: given, sheets };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--shoot') { const r = await shoot(JSON.parse(process.argv[3])).catch(e => nothing(String(e.message || e).slice(0, 400))); process.send(r, () => process.exit(0)); }
  else {
    const { values: a } = parseArgs({ options: { roots: { type: 'string' }, out: { type: 'string' }, key: { type: 'string' }, sets: { type: 'string', default: '1' }, refs: { type: 'string', default: process.env.SLOWHEART_REFS || '' }, photos: { type: 'string', default: '' }, moments: { type: 'string', default: MOMENTS }, frames: { type: 'string', default: Object.keys(FRAMES).join(',') }, flight: { type: 'string', default: 'mild' }, size: { type: 'string', default: '1920x1080' }, jobs: { type: 'string', default: '2' }, query: { type: 'string', default: '' }, work: { type: 'string' }, again: { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h', default: false } } });
    if (a.help) { console.log(HELP); process.exit(0); } const list = s => s === 'none' ? [] : s.split(',').map(x => x.trim()).filter(Boolean), roots = list(a.roots || ''), wrong = m => { console.error(m); process.exit(2); };
    if (!a.roots || !a.out) wrong('--roots and --out are required\n' + HELP); if (roots.length < 2 || roots.length > 8) wrong('--roots needs 2 to 8 versions'); if (!a.refs || !fs.existsSync(a.refs)) wrong('--refs DIR: the folder with the real photos (or set SLOWHEART_REFS)');
    const { MOMENTS: known } = await import('../src/core/moments.js').catch(() => ({ MOMENTS: null })), moments = list(a.moments), odd = known ? moments.filter(m => !known.some(k => k.name === m)) : []; if (odd.length) wrong(`unknown moment: ${odd}. Known: ${known.map(k => k.name).join(', ')}`);
    const frames = list(a.frames), flight = a.flight === 'none' ? null : a.flight; if (frames.some(f => !FRAMES[f])) wrong(`--frames knows ${Object.keys(FRAMES).join(', ')} and none`); if (flight && !PLANS[flight]) wrong(`no flight "${flight}". Known: ${Object.keys(PLANS).join(', ')}, none`);
    try { const r = await blind({ ...a, roots, moments, frames, flight, sets: Math.max(1, Math.min(9, +a.sets | 0)), jobs: Math.max(1, +a.jobs | 0) }); process.exit(r.trouble ? 1 : 0); } catch (e) { console.error(String(e.message || e)); process.exit(1); }
  }
}
