// Proves that each check can fail: breaks a scratch copy on purpose, one fault at a time, and expects a line to go bad that is good
// in the unbroken copy. A line that is bad anyway proves nothing and is reported as such.
//   node tools/checks/prove.mjs --root . --scratch DIR [--only motion,gaps]      (DIR outside the repo; about two minutes for all)
import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { parseArgs } from 'node:util';
import { help } from './help.mjs'; help(import.meta.url);
const { values: a } = parseArgs({ options: { root: { type: 'string', default: '.' }, scratch: { type: 'string' }, only: { type: 'string' } } }); if (!a.scratch) { console.error('--scratch DIR is required (outside the repo)'); process.exit(2); }
const wrap = (cls, fn, before, after = '') => `\n{ const own = ${cls}.prototype.${fn}; ${cls}.prototype.${fn} = function (...a) { ${before} const r = own.apply(this, a); ${after} return r; }; }\n`;
const ENV = 'src/env/env.js', CRE = 'src/creature/creature.js', FLI = 'src/flight/flight.js', shift = code => wrap('Creature', 'step', '', `{ const D = this.spine.data, N = D.length / 16, t = this.ctx.time; for (let i = 0; i < N; i++) { const s = i / (N - 1), k = i * 4; ${code} } this.spine.commit(); }`);
// [check, what is broken, file, text to append or [find, replace], the line that must go bad]
const FAULTS = [
  ['smoke', 'black picture after 20 s', ENV, wrap('Env', 'render', '', 'if (this.ctx.time > 20) { const g = this.ctx.renderer; g.setRenderTarget(null); g.setClearColor(0, 1); g.clear(); g.setClearColor(0, 0); }'), /wide .*mean 0/],
  ['smoke', 'white picture', ENV, wrap('Env', 'render', '', '{ const g = this.ctx.renderer; g.setRenderTarget(null); g.setClearColor(0xffffff, 1); g.clear(); g.setClearColor(0, 0); }'), /glide .*blown 100/],
  ['smoke', 'an illegal WebGL call', ENV, wrap('Env', 'render', '', 'this.ctx.renderer.getContext().enable(1);'), /GL error 1280|INVALID_ENUM/],
  ['smoke', 'an error in the console', FLI, "\nconsole.error('broken on purpose');\n", /broken on purpose/],
  ['spine', 'GPU curve weight off by 0.2%', 'src/core/shared.js', ['- 5.0 * b', '- 5.01 * b'], /centre line/],
  ['motion', 'body jumps 0.1 m at 30 s', CRE, shift('if (t > 30) D[k] += 0.1;'), /velocity jump/],
  ['motion', 'tail shivers', CRE, shift('D[k] += s * s * 0.15 * Math.sin(t * 40);'), /acceleration|jerk/],
  ['motion', 'bend runs from tail to head', CRE, shift('D[k] += 90 * Math.sin(t * 0.55 + s * 9); D[k + 1] += 90 * Math.cos(t * 0.55 + s * 9);' + ' { const w = o => 90 * 9 / 1609 * o, e = N * 4 + k; D[e] -= w(Math.cos(t * 0.55 + s * 9)); D[e + 1] += w(Math.sin(t * 0.55 + s * 9)); }'), /bend travels/],
  ['motion', 'body folds over itself', CRE, shift('if (s > 0.5) { const j = (N - 1 - i) * 4; D[k] = D[j] + 20; D[k + 1] = D[j + 1]; D[k + 2] = D[j + 2]; }'), /nearest two parts/],
  ['motion', 'body 30% too short', CRE, shift('{ const c = 64 * 4; if (i !== 64) for (let o = 0; o < 3; o++) D[k + o] -= (D[k + o] - D[c + o]) * 0.3; }'), /shortest stretch/],
  ['motion', 'body 30% too long', CRE, shift('{ const c = 64 * 4; if (i !== 64) for (let o = 0; o < 3; o++) D[k + o] += (D[k + o] - D[c + o]) * 0.3; }'), /longest stretch/],
  ['motion', 'a kink in the neck', CRE, shift('D[k] += 30 * Math.exp(-((s - 0.2) ** 2) / 0.0004);'), /tightest bend/],
  ['motion', 'the skin rolls at 30 s', CRE, shift('if (t > 30) { const u = 2 * N * 4 + k; [D[u], D[u + 2]] = [D[u + 2] + 0.5, -D[u]]; }'), /skin roll/],
  ['motion', 'stored velocity 20 m/s off', CRE, shift('D[3 * N * 4 + k + 1] += 20;'), /stored velocity/],
  ['surface', 'surface() 3 m off, project() right', CRE, wrap('Creature', 'surface', '', 'r.point.addScaledVector(r.normal, 3);'), /project\(surface/],
  ['surface', 'both agree, but 2.5 m outside the drawn skin', CRE, wrap('Creature', 'project', '', 'r.distance -= 2.5;') + wrap('Creature', 'surface', '', 'r.point.addScaledVector(r.normal, 2.5);'), /drawn hide/],
  ['surface', 'distance has the wrong sign far away', CRE, wrap('Creature', 'project', '', 'if (r.distance > 400) r.distance = -r.distance;'), /points far off/],
  ['flicker', 'a band flashes one frame in 12', ENV, wrap('Env', 'render', '', '{ const g = this.ctx.renderer.getContext(); this.n = (this.n || 0) + 1; if (this.n % 12 === 0) { this.ctx.renderer.setRenderTarget(null); g.enable(g.SCISSOR_TEST); g.scissor(0, 0, 1920, 200); g.clearColor(0.9, 0.9, 0.9, 1); g.clear(g.COLOR_BUFFER_BIT); g.clearColor(0, 0, 0, 0); g.disable(g.SCISSOR_TEST); } }'), /tiles flicker/],
  ['flicker', 'a patch lights up every other frame', ENV, wrap('Env', 'render', '', '{ const g = this.ctx.renderer.getContext(); this.odd = !this.odd; if (this.odd) { this.ctx.renderer.setRenderTarget(null); g.enable(g.SCISSOR_TEST); g.scissor(900, 700, 90, 90); g.clearColor(0.9, 0.9, 0.9, 1); g.clear(g.COLOR_BUFFER_BIT); g.clearColor(0, 0, 0, 0); g.disable(g.SCISSOR_TEST); } }'), /tiles flicker/],
  ['determinism', 'chance in the flight', FLI, wrap('Flight', 'step', '', 'this.pos.x += (Math.random() - 0.5) * 0.02;'), /player/],
  ['determinism', 'a leftover after reset', CRE, wrap('Creature', 'step', '', 'this.runs = (this.runs || 0) + 1; this.spine.data[1] += this.runs * 1e-5;'), /spine/],
  ['gaps', 'one triangle in 900 missing', CRE, wrap('Creature', 'build', '', 'return Promise.resolve(r).then(v => { this.object.traverse(o => { const x = o.geometry?.index; if (x && x.count > 60000) { for (let i = 0; i + 2 < x.count; i += 2700) x.array[i + 1] = x.array[i + 2] = x.array[i]; x.needsUpdate = true; } }); return v; });'), /see-through/],
  ['gaps', 'not-a-number in a shader', CRE, wrap('Creature', 'build', '', "return Promise.resolve(r).then(v => { let done = false; this.object.traverse(o => { const m = o.material; if (!done && m?.fragmentShader) { done = true; m.fragmentShader = m.fragmentShader.replace(/}\\s*$/, ' gl_FragColor.r += sqrt(sin(gl_FragCoord.x) - 0.999); }'); } }); return v; });"), /not-a-number/],
  ['compile', 'a new material at 25 s', CRE, wrap('Creature', 'update', "if (this.ctx.time > 25 && !this.late) { this.late = new THREE.Mesh(new THREE.BoxGeometry(9, 9, 9), new THREE.MeshBasicMaterial({ color: 0x334455, fog: false, alphaTest: 0.1 })); this.late.frustumCulled = false; this.object.add(this.late); }"), /programs linked/],
  ['compile', 'a 4 MB texture sent at 25 s', CRE, wrap('Creature', 'update', 'if (this.ctx.time > 25 && !this.late) { this.late = new THREE.DataTexture(new Uint8Array(1024 * 1024 * 4), 1024, 1024); this.late.needsUpdate = true; this.ctx.renderer.initTexture(this.late); }'), /uploads/],
  ['clearance', 'it comes up through the player', CRE, wrap('Creature', 'breach', 'a[0] = a[0].clone(); a[0].x += 215;'), /nearest hide/],
  ['clearance', 'it comes up a kilometre away', CRE, wrap('Creature', 'breach', 'a[0] = a[0].clone(); a[0].x -= 1000;'), /autopilot: within/],
  ['reset', 'restart takes 2.5 s', FLI, wrap('Flight', 'reset', 'if (this.ctx.game?.started) { const end = performance.now() + 2500; while (performance.now() < end); }'), /restart to first/],
];
const list = FAULTS.map((f, i) => [i, ...f]).filter(f => !a.only || a.only.split(',').includes(f[1])), root = path.resolve(a.root), check = fileURLToPath(new URL('../check.mjs', import.meta.url)); fs.mkdirSync(a.scratch, { recursive: true });
const run = (dir, only) => new Promise(ok => { let out = ''; const p = spawn(process.execPath, [check, '--root', dir, '--only', only, '--jobs', '1', '--out', path.join(a.scratch, 'pictures')]); p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; }); p.on('exit', code => ok({ code, out })); });
let missed = 0; const queue = [...list], clean = {}, names = [...new Set(list.map(f => f[1]))];
const badLines = out => out.split('\n').filter(l => l.startsWith(' BAD ')); // a line only counts by what it measures, not by its numbers
await Promise.all([names.filter((_, i) => i % 2 === 0), names.filter((_, i) => i % 2)].map(async l => { if (l.length) { const { out } = await run(root, l.join(',')); for (const n of l) clean[n] = badLines(out); } }));
await Promise.all([0, 1].map(async () => {
  for (let f; (f = queue.shift());) {
    const [i, name, what, file, change, line] = f; if (clean[name].some(l => line.test(l))) { missed++; console.log(`UNPROVEN ${name}: ${what}\n        this line is already bad without the fault; use another --root`); continue; } const dir = path.join(a.scratch, 'fault-' + i); fs.rmSync(dir, { recursive: true, force: true }); for (const d of ['src', 'vendor', 'index.html']) fs.cpSync(path.join(root, d), path.join(dir, d), { recursive: true });
    const target = path.join(dir, file), before = fs.readFileSync(target, 'utf8'), after = Array.isArray(change) ? before.replace(change[0], change[1]) : before + change; if (after === before) { console.log(`MISSED ${name}: could not apply "${what}"`); missed++; continue; } fs.writeFileSync(target, after);
    const { out } = await run(dir, name), bad = badLines(out), hit = bad.find(l => line.test(l)); if (!hit) missed++; console.log(`${hit ? 'CAUGHT' : 'MISSED'} ${name}: ${what}\n        ${(hit || bad[0] || out.trim().split('\n').slice(-3).join(' | ')).replace(/^ BAD\s*/, '').slice(0, 230)}`); fs.rmSync(dir, { recursive: true, force: true });
  }
}));
console.log(`\n${list.length - missed} of ${list.length} faults caught`); process.exit(missed ? 1 : 0);
