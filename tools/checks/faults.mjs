// The faults that tools/checks/prove.mjs puts into a copy of the game, and the commits in which a fault is known to have been.
// Kept apart from prove.mjs so that tools/checks/prove.test.mjs can look at them without a browser.
const wrap = (cls, fn, before, after = '') => `\n{ const own = ${cls}.prototype.${fn}; ${cls}.prototype.${fn} = function (...a) { ${before} const r = own.apply(this, a); ${after} return r; }; }\n`;
const ENV = 'src/env/env.js', CRE = 'src/creature/creature.js', FLI = 'src/flight/flight.js', FX = 'src/fx/fx.js', shift = code => wrap('Creature', 'step', '', `{ const D = this.spine.data, N = D.length / 16, t = this.ctx.time; for (let i = 0; i < N; i++) { const s = i / (N - 1), k = i * 4; ${code} } this.spine.commit(); }`);
// [check, what is broken, file, text to append or [find, replace], the line that must go bad, or several lines]
export const FAULTS = [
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
  // Steered flights. These are put in where the parts of the game meet, not inside one of them, so that they still apply when a part is rewritten.
  ['fly-lazy', 'a white veil hangs between the camera and the glider', FX, wrap('Fx', 'update', '', '{ const X = this.ctx; if (!this.veilX) { this.veilX = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 2.5, 2.5), transparent: true, opacity: 0.92, depthWrite: false, fog: false, toneMapped: false })); this.veilX.frustumCulled = false; this.veilX.renderOrder = 99; this.object.add(this.veilX); } this.veilX.position.copy(X.flight.pos).lerp(X.camera.position, 0.25); this.veilX.quaternion.copy(X.camera.quaternion); }'), [/glider behind water and mist/, /water and mist over the picture/]],
  ['fly-lazy', 'the skin is drawn with alpha 0.5', CRE, wrap('Creature', 'build', '', "return Promise.resolve(r).then(v => { this.object.traverse(o => { const m = o.material; if (m?.fragmentShader && !m.transparent) { m.fragmentShader = m.fragmentShader.replace(/}\\s*$/, ' gl_FragColor.a = 0.5; }'); m.needsUpdate = true; } }); return v; });"), /see-through skin/],
  ['fly-lazy', 'the leap happens behind the player', CRE, shift('{ const P = this.ctx.flight.pos; D[k] = 2 * P.x - D[k]; D[k + 2] = 2 * P.z - D[k + 2]; }'), /head at the burst/],
  ['fly-lazy', 'the tail is two kilometres off to the side', CRE, shift('if (s > 0.8) D[k] += 10000 * (s - 0.8);'), /tail at its dive/],
  ['reset', 'restart takes 2.5 s', FLI, wrap('Flight', 'reset', 'if (this.ctx.game?.started) { const end = performance.now() + 2500; while (performance.now() < end); }'), /restart to first/],
];
// Faults that history made itself: [check, what was wrong, a commit that has it, the line that must be bad there]. The game of that commit is
// unpacked into the scratch folder and checked with the tools of today.
export const KNOWN = [
  ['throat', 'water runs over head and throat until they look like glass', '4f5b69f', /like glass/],
  ['fly-mild', 'the splash lies over a quarter of the picture for seconds', '223acb5', /water and mist over the picture/],
  ['fly-mild', 'and rubs out nearly half of the body', '223acb5', /water and mist over the body/],
  ['fly-right', 'in a right turn the head bursts out behind the player', '223acb5', /head at the burst/],
  ['fly-right', 'and the tail dives there too', '223acb5', /tail at its dive/],
  ['fly-left', 'in a left turn the head bursts out at the edge of the picture and beyond', '223acb5', /head at the burst/],
  ['fly-low', 'low over the cloud tops the tail dives behind the player', '223acb5', /tail at its dive/],
];
// The bad lines of each check in what check.mjs printed. A line only counts by what it measures, not by its numbers, and only for its own check:
// the six flights say the same things.
export const badLines = out => { const by = {}; let now = null; for (const l of out.split('\n')) { const m = /^(PASS|FAIL) (\S+)/.exec(l); if (m) by[now = m[2]] ||= []; else if (now && l.startsWith(' BAD ')) by[now].push(l); } return by; };
// The text of a file with a fault put in: a change is text to append, or [find, replace]. Returns null when the fault no longer fits the file.
export const broken = (before, change) => { const after = Array.isArray(change) ? before.replace(change[0], change[1]) : before + change; return after === before ? null : after; };
