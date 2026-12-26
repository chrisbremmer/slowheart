// Makes programs.json: the shader sources of everything the game draws, so that a first visit can link all of them side by side from its first
// second on (recall() in rehearsal.js). A part's own materials exist only once it is built, late and in a rush.
// Run it again whenever a shader has changed:   node src/ui/programs.mjs          and to see whether the list still fits:   node src/ui/programs.mjs check
// An old list costs time but breaks nothing: what a changed file holds is left out by the loader and linked later, as if there were no list.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { open } from '../../tools/browser.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '../..'), out = path.join(here, 'programs.json'), LEVELS = ['high', 'medium', 'low'], check = process.argv[2] === 'check';
// In the page, for every draw: notes each material once for every kind of geometry it is drawn with.
const spy = () => {
  const seen = new Set(), list = window.__drawn = []; let hooks;
  Object.defineProperty(window, 'SH', { configurable: true, get: () => hooks, set: v => {
    hooks = v; const r = v.ctx.renderer, own = r.renderBufferDirect, used = new Set(), first = v.first, end = first?.end;
    // A twin's program that nothing real was ever drawn with was linked for nothing. Counted here, before the loader lets go of the twins.
    if (end) first.end = function () { window.__idle = this.twins.filter(m => { const p = r.properties.get(m).currentProgram; return p && !used.has(p); }).length; return end.apply(this, arguments); };
    r.renderBufferDirect = function (camera, scene, geometry, m, object) {
      const a = geometry.attributes, has = (a.position ? 1 : 0) + (a.normal ? 2 : 0) + (m.vertexColors && a.color ? (a.color.itemSize === 4 ? 8 : 4) : 0), kind = object.isPoints ? 1 : object.isLine ? 2 : 0, key = [m.uuid, m.version, has, kind, m.side].join();
      if (!seen.has(key)) {
        seen.add(key); const o = { v: m.vertexShader, f: m.fragmentShader, has, kind, glslVersion: m.glslVersion, side: m.side, transparent: m.transparent, blending: m.blending, premultipliedAlpha: m.premultipliedAlpha, alphaToCoverage: m.alphaToCoverage, vertexColors: m.vertexColors };
        if (Object.keys(m.defines || {}).length) o.defines = m.defines;
        // What a twin of this kind could not stand in for is left out, and linked as before.
        const plain = m.type === 'ShaderMaterial' && !object.isInstancedMesh && !object.isSkinnedMesh && !a.uv1 && !a.uv2 && !a.uv3 && !Object.keys(geometry.morphAttributes).length && !m.fog && !m.clipping && !m.dithering && !m.alphaTest && !m.alphaHash && !m.flatShading;
        list.push(plain ? { d: o } : { other: m.type + ' ' + (m.name || object.name || '') });
      }
      const done = own.apply(this, arguments), p = r.properties.get(m).currentProgram; if (p) used.add(p); return done;
    };
  } });
};
const sources = new Map(), walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : /\.js$/.test(e.name) ? [path.join(d, e.name)] : []);
for (const f of walk(path.join(root, 'src'))) sources.set(path.relative(root, f).split(path.sep).join('/'), fs.readFileSync(f, 'utf8'));
if (!fs.existsSync(out)) fs.writeFileSync(out, '{"files":{},"text":[],"programs":[]}'); // a missing file would count as a page error
// One turn on the graphics card for all levels: the page is small, and only what it draws while loading counts.
const { page, errors, close } = await open({ root, size: '640x360', query: 'q=low', timeout: 180000 }), drawn = [], state = [];
if (!errors.length) {
  await page.addInitScript(spy);
  for (const q of LEVELS) {
    await page.goto(page.url().replace(/q=\w+/, 'q=' + q), { waitUntil: 'load' }); await page.waitForFunction('window.SH && SH.isReady', null, { timeout: 180000 });
    drawn.push(await page.evaluate(() => window.__drawn)); state.push(await page.evaluate(() => { const f = SH.first; return f ? { listed: f.listed, stale: f.stale, unused: window.__idle ?? -1 } : null; })); if (errors.length) break;
  }
}
await close(); if (errors.length) { console.error(errors.slice(0, 3).join('\n')); process.exit(1); }
const found = new Map();   // by everything that tells one program from another, so that the list is the same whatever the order of the draws
for (const [n, list] of drawn.entries()) {
  let left = 0;
  for (const { d, other } of list) { if (other) { left++; console.log(LEVELS[n] + ': left out,', other); continue; } const key = JSON.stringify(d), had = found.get(key); if (had) { if (!had.q.includes(n)) had.q.push(n); } else found.set(key, { q: [n], d }); }
  console.log(LEVELS[n] + ':', list.length - left, 'kinds of draw while loading' + (state[n] ? `; the list in use gave ${state[n].listed} programs, left out ${state[n].stale} as changed, ${state[n].unused} were linked for nothing` : '; no list in use'));
}
// The files a program's long lines stand in: when one of them changes its length, the loader leaves the program out.
for (const e of found.values()) { const lines = (e.d.v + '\n' + e.d.f).split('\n').map(l => l.trim()).filter(l => l.length > 40); e.from = [...sources].filter(([, t]) => lines.some(l => t.includes(l))).map(s => s[0]); }
// In the order of their text, so that the list is the same every time. Tried and worse by 3 s: first what the bakes wait for. The page then stands
// still at once, for as long as the graphics process needs to read those long shaders.
const text = [], at = new Map(), index = line => { if (!at.has(line)) { at.set(line, text.length); text.push(line); } return at.get(line); }, programs = [];
for (const key of [...found.keys()].sort()) { const { q, d, from } = found.get(key); programs.push({ q, from, ...d, v: d.v.split('\n').map(index), f: d.f.split('\n').map(index) }); }
const files = [...new Set(programs.flatMap(p => p.from))].sort(), list = { files: Object.fromEntries(files.map(f => [f, Buffer.byteLength(sources.get(f))])), text, programs: programs.map(p => ({ ...p, from: p.from.map(f => files.indexOf(f)) })) }, json = JSON.stringify(list);
if (check) {
  const old = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '', bad = state.some(s => !s || s.stale || s.unused) || old !== json;
  console.log(old === json ? 'programs.json is what this game draws' : 'programs.json is not what this game draws: run node src/ui/programs.mjs'); if (bad && old === json) console.log('but the page did not use all of it'); process.exit(bad ? 1 : 0);
}
fs.writeFileSync(out, json); console.log('programs.json:', list.programs.length, 'programs from', files.length, 'files,', fs.statSync(out).size, 'bytes'); process.exit(0);
