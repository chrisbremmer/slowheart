// Tests tools/blind.mjs: the letters are honest, the key is right, nothing tells a version, and the pictures are those of the named moments.
//   node tools/checks/blind.test.mjs [--sheets]   --sheets leaves out the last part, the only one that needs the graphics card (about 20 s)
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { blind, shuffle, leaks, telling } from '../blind.mjs'; import { open } from '../browser.mjs'; import { inject } from './inject.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), TOOL = path.join(HERE, '../blind.mjs'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slowheart-blind-test-')); let n = 0, bad = 0;
const test = async (name, fn) => { n++; try { await fn(); console.log('ok   ' + name); } catch (e) { bad++; console.log(`FAIL ${name}\n     ${String(e.message).split('\n').slice(0, 6).join('\n     ')}`); } };
const at = (...p) => path.join(dir, ...p), run = (...a) => spawnSync(process.execPath, [TOOL, ...a], { encoding: 'utf8' }), walk = d => fs.readdirSync(d, { recursive: true }).map(String);
const paint = (file, colour) => { fs.mkdirSync(path.dirname(file), { recursive: true }); execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=0x${colour}:s=192x108`, '-frames:v', '1', file]); };
const colour = (file, x, y) => [...execFileSync('ffmpeg', ['-loglevel', 'error', '-i', file, '-vf', `format=rgb24,crop=1:1:${x}:${y}`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])], near = (a, hex) => a.every((v, i) => Math.abs(v - parseInt(hex.slice(i * 2, i * 2 + 2), 16)) < 24);

// Pretend versions: folders whose names must not come out, each with a colour of its own instead of pictures.
const COLOUR = { 'secret-north': 'c02020', 'secret-south': '20a020', 'secret-west': '2030c0', 'secret-late': 'c0c020' };
for (const name of Object.keys(COLOUR)) { fs.mkdirSync(at('games', name, 'src'), { recursive: true }); fs.writeFileSync(at('games', name, 'index.html'), '<title>x</title>'); fs.writeFileSync(at('games', name, 'src/a.js'), `// ${COLOUR[name]}`); }
for (const p of ['cloudsea/01_x', 'cloudsea/03_x', 'cloudsea/05_x', 'skin/01_x', 'skin/03_x', 'skin/04_x', 'skin/05_x', 'skin/06_x']) paint(at('photos', p + '.jpg'), '808080');
let taken = []; const take = async ({ game, dir, moments, frames, flight }) => { const c = fs.readFileSync(path.join(game, 'src/a.js'), 'utf8').slice(3); taken.push(c); for (const f of [...moments, ...frames.map(f => 'frames-' + f), ...(flight ? ['flight-06-calm', 'flight-12-boost'] : [])]) paint(path.join(dir, f + '.jpg'), c); return { taken: {}, errors: [], warnings: [], notes: [], failed: [] }; };
const games = (...names) => names.map(x => at('games', x)), ask = o => ({ refs: at('photos'), moments: ['glide', 'hide'], frames: ['burst'], flight: 'mild', work: at('work'), take, say: () => {}, ...o });

await test('--help explains itself; wrong use is refused with exit code 2', () => {
  const h = run('--help'); assert.equal(h.status, 0); for (const w of ['--roots', '--out', '--key', '--refs', '--sets']) assert.ok(h.stdout.includes(w), w);
  for (const a of [[], ['--roots', 'x', '--out', at('no')], ['--roots', 'x,y', '--out', at('no'), '--refs', at('photos'), '--moments', 'nope'], ['--roots', 'x,y', '--out', at('no'), '--refs', at('photos'), '--flight', 'nope']]) assert.equal(run(...a).status, 2, a.join(' ')); assert.ok(!fs.existsSync(at('no')));
});
await test('the order is drawn by lot: every order of three turns up, none far too often', () => { const c = {}; for (let i = 0; i < 6000; i++) { const k = shuffle(3).join(''); c[k] = (c[k] || 0) + 1; } assert.equal(Object.keys(c).length, 6); assert.ok(Math.max(...Object.values(c)) < 1200 && Math.min(...Object.values(c)) > 800, JSON.stringify(c)); });
await test('names of versions are found in file names, in text and inside pictures', () => {
  fs.mkdirSync(at('leak/full'), { recursive: true }); fs.writeFileSync(at('leak/01-glide.jpg'), Buffer.concat([Buffer.from([255, 216, 0]), Buffer.from('made in /wt/secret-north/x')])); fs.writeFileSync(at('leak/full/secret-west.jpg'), 'x'); fs.writeFileSync(at('leak/a.txt'), 'commit ABCDEF1 won');
  const f = leaks(at('leak'), ['secret-north', 'secret-west', 'abcdef1', 'secret-south']); assert.equal(f.length, 3, f.join('; ')); assert.deepEqual(telling([{ given: '../wt/hide-b', branch: 'wip/hide-b', commit: '0123456789' }]).sort(), ['../wt/hide-b', '0123456', '0123456789', 'hide-b', 'wip/hide-b'].sort());
});
let first;
await test('three versions, three judges: each letter shows the version the key says, in every sheet', async () => {
  first = await blind(ask({ roots: games('secret-north', 'secret-south', 'secret-west'), out: at('judges'), sets: 3 })); assert.equal(taken.length, 3); assert.equal(first.letters.length, 3); let seen = 0;
  for (const { file, places } of first.sheets) { const set = +path.relative(at('judges'), file).split(path.sep)[0]; for (const p of places) { const want = p.label === 'real photo' ? '808080' : COLOUR[path.basename(first.letters[set - 1][p.label])], is = p.text && +p.text.split(' ')[0] > 12 ? null : colour(file, p.x + (p.w >> 1), p.y + (p.h >> 1)); if (is) { seen++; assert.ok(near(is, want), `${path.relative(dir, file)} ${p.label}: ${is} is not ${want}`); } } }
  assert.ok(seen > 40, 'cells looked at: ' + seen); for (const s of [1, 2, 3]) for (const l of 'ABC') assert.ok(near(colour(at('judges', String(s), 'full', l, 'hide.jpg'), 90, 50), COLOUR[path.basename(first.letters[s - 1][l])]));
});
await test('no version is always first: over three judges each is A, B and C once', () => { for (const l of 'ABC') assert.equal(new Set(first.letters.map(g => g[l])).size, 3); });
await test('nothing for the judges tells: names, texts, bytes, dates; the key lies elsewhere and is complete', () => {
  const all = walk(at('judges')), key = JSON.parse(fs.readFileSync(first.key, 'utf8')); assert.ok(all.length > 30); for (const f of all) { assert.ok(!/secret|north|south|west/.test(f), f); if (fs.statSync(at('judges', f)).isFile()) assert.ok(!fs.readFileSync(at('judges', f)).includes('secret-'), f); }
  assert.equal(new Set(all.map(f => fs.statSync(at('judges', f))).filter(s => s.isFile()).map(s => Math.round(s.mtimeMs))).size, 1); assert.ok(!path.resolve(first.key).startsWith(at('judges'))); assert.equal(Object.keys(key.letters).length, 3); assert.equal(key.versions.length, 3);
});
await test('another set of rivals: only the new one is photographed', async () => { taken = []; const r = await blind(ask({ roots: games('secret-late', 'secret-south'), out: at('judges-2') })); assert.deepEqual(taken, [COLOUR['secret-late']]); assert.deepEqual(Object.keys(r.letters[0]), ['A', 'B']); assert.deepEqual(Object.values(r.letters[0]).map(x => path.basename(x)).sort(), ['secret-late', 'secret-south']); });
await test('refuses a folder that is not empty and a key beside the sheets', async () => { await assert.rejects(blind(ask({ roots: games('secret-north', 'secret-south'), out: at('judges') })), /not empty/); await assert.rejects(blind(ask({ roots: games('secret-north', 'secret-south'), out: at('judges-3'), key: at('judges-3/key.json') })), /must not lie/); });
await test('a version that fails is reported and photographed again next time, and its name stays out of the message', async () => {
  taken = []; const said = [], sick = async s => ({ ...await take(s), failed: ['stopped'] }), o = ask({ roots: games('secret-north', 'secret-west'), moments: ['glide'], frames: [], flight: null, take: sick, say: t => said.push(t) }); assert.equal((await blind({ ...o, out: at('judges-4') })).trouble, 2); await blind({ ...o, out: at('judges-5') }); assert.equal(taken.length, 4); assert.ok(said.some(t => /INCOMPLETE/.test(t)) && !said.some(t => /secret/.test(t.replaceAll(dir, ''))), said.join('\n'));
});

// The real game, small: the one pass must give the pictures that the page gives when it jumps to a moment, and the flight must be steered.
if (!process.argv.includes('--sheets')) await test('the pictures are those of the named moments, and the keys steer', async () => {
  const { page, errors, close } = await open({ root: path.join(HERE, '../..'), size: '480x270' });
  try {
    await inject(page); const r = await page.evaluate(async () => {
      const film = await import(new URL('__checks/film.js', document.baseURI).href), { planned } = await import(new URL('__checks/plans.js', document.baseURI).href), got = {}, keep = (n, url, i) => { got[n] = { url, ...i, x: SH.ctx.flight.pos.x }; };
      const read = async url => { const im = new Image(); im.src = url; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; }, psnr = async (a, b) => { const p = await read(a), q = await read(b); let s = 0; for (let i = 0; i < p.length; i++) s += (p[i] - q[i]) ** 2; return s ? 10 * Math.log10(255 * 255 * p.length / s) : 99; };
      const m = await film.moments(['glide', 'hide'].map(n => SH.MOMENTS.find(x => x.name === n)), [{ name: 'burst', on: 'burst', after: 1.2, spot: 'cloud' }], keep), same = {}; for (const n of ['glide', 'hide']) { SH.goto(n); same[n] = await psnr(got[n].url, SH.grab()); } const im = new Image(); im.src = got.burst.url; await im.decode();
      await film.flight('mild', 6, (n, ...x) => keep('mild-' + n, ...x)); await film.flight('left', 6, (n, ...x) => keep('left-' + n, ...x)); return { same, seen: m.seen, missing: m.missing, burst: [im.width, im.height], times: Object.fromEntries(Object.entries(got).map(([k, v]) => [k, v.t])), apart: Math.abs(got['mild-06-calm'].x - got['left-04'].x), names: planned('left', 6).steps.filter(s => s[1] === 'shot').map(s => s[2]) };
    });
    assert.ok(r.same.glide > 35 && r.same.hide > 35, 'likeness in dB: ' + JSON.stringify(r.same)); assert.deepEqual(r.missing, []); assert.deepEqual(r.burst, [1920, 270]); assert.ok(Math.abs(r.times.burst - r.seen.burst - 1.2) < 0.05, JSON.stringify(r)); assert.ok(Math.abs(r.times.hide - 27) < 0.01); assert.ok(Math.abs(r.times['mild-06-calm'] - 6) < 0.02 && r.apart > 5, JSON.stringify(r)); assert.deepEqual(errors, []);
  } finally { await close(); }
});
fs.rmSync(dir, { recursive: true, force: true }); console.log(`${n - bad} of ${n} ok`); process.exit(bad ? 1 : 0);
