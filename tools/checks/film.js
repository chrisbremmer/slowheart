// Page side: one pass through the flight in exact steps of 1/60 s, by the autopilot or by the keys of a flight plan, with pictures on the way.
// The same steps every time, so two versions of the game are seen at the very same moments, and a computer that is busy changes nothing.
import { THREE, SH, ctx, FPS, begin, silent, view, draw, pixels, size, clamp, girth } from './lib.js';
import { planned } from './plans.js';
export const WARM = 45; // frames drawn before a picture, as SH.goto does: clouds and vapour gather over time

// The hands: null for the autopilot, else a plan by name. Keys go through the game's own keyboard code, as events at their exact step.
export class Pilot {
  constructor(name = null, until) {
    this.plan = name ? planned(name, until) : null; this.i = 0; this.held = new Set(); begin(); this.cold = true;
    if (this.plan) { ctx.game.started = ctx.game.paused = false; ctx.audio.start = () => {}; ctx.game.start(); delete ctx.audio.start; SH.run(false); ctx.autoplay = false; }
  }
  press(what, code) { if (what === 'down') this.held.add(code); else this.held.delete(code); dispatchEvent(new KeyboardEvent(what === 'down' ? 'keydown' : 'keyup', { code, key: code, bubbles: true })); }
  // Presses the keys that are due by now and returns the names of the pictures that are.
  due() { const o = [], s = this.plan?.steps || []; for (; this.i < s.length && s[this.i][0] <= ctx.time + 1e-4; this.i++) if (s[this.i][1] === 'shot') o.push(s[this.i][2]); else this.press(s[this.i][1], s[this.i][2]); return o; }
  // One frame of the game. After frames that were not drawn the clouds begin a new gathering, or old ones would shine through.
  step(drawn = false) { if (!drawn) { silent(() => SH.step(1, 1 / FPS)); this.cold = true; return; } if (this.cold) { ctx.env.clouds?.reset(); this.cold = false; } SH.step(1, 1 / FPS); }
  land() { for (const k of [...this.held]) this.press('up', k); if (this.plan) { ctx.game.started = ctx.game.paused = false; SH.run(false); ctx.autoplay = true; } }
}
export const frameOf = t => Math.round(t * FPS);
const jpeg = async () => { draw(); return ctx.renderer.domElement.toDataURL('image/jpeg', 0.93); }; // drawn again in the same task, or the picture is empty

// Where the camera stands and where the body lies, with its girth, at 33 places from nose to tail. From these blind.mjs works out where the outline
// of the body is in each picture, and warns when versions that should differ only in skin or water show it in different places.
// fixed: the camera was set by a named moment, not by the player's flight. Whatever goes wrong here must not cost the picture.
export function where(fixed = false) {
  const o = { t: ctx.time }; if (fixed) o.fixed = true;
  try {
    const c = ctx.camera, f = ctx.creature.spine.frame(0), r2 = x => Math.round(x * 100) / 100; c.updateMatrixWorld();
    o.cam = [...c.position.toArray(), ...c.quaternion.toArray(), c.fov, c.aspect];
    o.body = Array.from({ length: 33 }, (_, i) => { const s = 0.01 + 0.98 * i / 32, p = ctx.creature.spine.frame(s, f).pos; return [r2(p.x), r2(p.y), r2(p.z), r2(girth(s))]; });
  } catch (e) { delete o.cam; o.unknown = String(e.message || e).slice(0, 200); }
  return o;
}
// A camera as where() wrote it down, so that every version can be photographed from the very place that one of them chose.
function place(a) { const c = ctx.camera; c.position.fromArray(a); c.quaternion.fromArray(a, 3); c.fov = a[7]; c.updateProjectionMatrix(); c.updateMatrixWorld(true); ctx.U.uCamPos.value.copy(c.position); }

// Pictures of named moments, in one pass under the autopilot. list: [{ name, t, cam }], cam 'chase' or a function as in core/moments.js.
// frames: [{ name, on, after }] takes three neighbouring frames round a place on the body, `after` seconds after something happened.
// cams: { name: camera } as where() gives them, lent by another version: those moments are photographed from there instead of from this version's own camera.
export async function moments(list, frames, save, cams = null) {
  const pilot = new Pilot(), jobs = list.map(m => ({ at: frameOf(m.t), ...m })).sort((a, b) => a.at - b.at || (a.cam === 'chase' ? 0 : 1) - (b.cam === 'chase' ? 0 : 1)), waits = [...frames], seen = {}, near = [], C = ctx.creature, late = frameOf(60);
  let top = -1e9;
  for (let n; (n = frameOf(ctx.time)) < late && (jobs.length || waits.length || near.length);) { // by the game's own clock: pictures of neighbouring frames move it on
    while (jobs.length && jobs[0].at <= n) { const m = jobs.shift(), fixed = m.cam !== 'chase'; if (fixed) { if (cams?.[m.name]) place(cams[m.name]); else { const c = m.cam(ctx); view(c.pos, c.look, c.fov); } ctx.env.clouds?.reset(); draw(WARM); pilot.cold = true; } await save(m.name, await jpeg(), where(fixed)); }
    if (near.length && near[0].at <= n) { const f = near.shift(), w = where(); await save(f.name, neighbours(f), w); continue; }
    pilot.step([...jobs.slice(0, 1).filter(m => m.cam === 'chase'), ...near.slice(0, 1)].some(j => j.at - n <= WARM));
    // What the creature does, from its spine alone, so that a rival with other timing is met at the same point of its leap.
    const head = C.spine.frame(0.02).pos, over = head.y - Math.max(ctx.env.cloudHeight(head.x, head.z), -40); if (ctx.director.phase === 'breach' && over > 20) seen.burst ??= ctx.time; if (seen.burst !== undefined) { if (head.y > top) top = head.y; else seen.crest ??= ctx.time; if (seen.crest !== undefined && over < 0) seen.dive ??= ctx.time; }
    for (let i = waits.length - 1; i >= 0; i--) if (seen[waits[i].on] !== undefined) { const w = waits.splice(i, 1)[0]; near.push({ ...w, at: Math.max(frameOf(seen[w.on] + w.after), n + 1 + WARM) }); near.sort((a, b) => a.at - b.at); }
  }
  pilot.land(); return { seen, missing: [...jobs, ...waits, ...near].map(j => j.name) };
}

// A steered flight: a picture at every 'shot' of the plan, through the player's own camera.
export async function flight(name, until, save) {
  const pilot = new Pilot(name, until), shots = pilot.plan.steps.filter(s => s[1] === 'shot').map(s => frameOf(s[0])), end = frameOf(pilot.plan.end);
  for (let n = 0; n <= end; n++) { for (const s of pilot.due()) await save(s, await jpeg(), where()); while (shots.length && shots[0] <= n) shots.shift(); if (!shots.length) break; pilot.step(shots[0] - n <= WARM); }
  pilot.land();
}

// Three frames 1/60 s apart, cut out at full size round a place on the body, and beside them what does not follow from the frames round it:
// the middle one less the mean of its neighbours, eight times stronger. Edges that move show a little; what flickers or crawls shows a lot.
function neighbours({ spot }) {
  const [W, H] = size(), w = Math.min(480, W), h = Math.min(400, H), got = [], f = ctx.creature.spine.frame(0), p = new THREE.Vector3(), onScreen = s => { p.copy(ctx.creature.spine.frame(s, f).pos).project(ctx.camera); return p.z < 1 && Math.abs(p.x) < 1.2 && Math.abs(p.y) < 1.2 ? [(p.x + 1) / 2 * W, (p.y + 1) / 2 * H] : null; };
  const out = s => { const q = ctx.creature.spine.frame(s, f).pos; return q.y > Math.max(ctx.env.cloudHeight(q.x, q.z), -40); }, all = Array.from({ length: 98 }, (_, i) => 0.01 + i * 0.01); let place = null;
  if (spot === 'cloud') { const i = all.findIndex((s, i) => i && out(all[i - 1]) !== out(s)); if (i > 0) place = onScreen(all[i]); } // where the body goes through the cloud tops
  if (spot === 'skin') { let best = 1e9; for (const s of all) if (out(s)) { const d = ctx.creature.spine.frame(s, f).pos.distanceTo(ctx.camera.position), q = onScreen(s); if (q && d < best) { best = d; place = q; } } } // the nearest part in the picture
  place ||= onScreen(0.03) || [W / 2, H / 2]; const x0 = Math.round(clamp(place[0] - w / 2, 0, W - w)), y0 = Math.round(clamp(place[1] - h / 2, 0, H - h));
  for (let k = 0; k < 3; k++) { if (k) SH.step(1, 1 / FPS); else draw(); const px = pixels(), cut = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) cut.set(px.subarray(((y0 + h - 1 - y) * W + x0) * 4, ((y0 + h - 1 - y) * W + x0 + w) * 4), y * w * 4); for (let i = 3; i < cut.length; i += 4) cut[i] = 255; got.push(cut); }
  const odd = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < odd.length; i++) odd[i] = i % 4 === 3 ? 255 : 8 * Math.abs(got[1][i] - (got[0][i] + got[2][i]) / 2);
  const c = document.createElement('canvas'); c.width = w * 4; c.height = h; const g = c.getContext('2d'); [...got, odd].forEach((d, k) => g.putImageData(new ImageData(d, w, h), k * w, 0)); return c.toDataURL('image/jpeg', 0.95);
}
