// Headless checks of the director and the automatic quality, in a second or two and without a browser: node tools/checks/core.test.mjs
import { Spine } from '../../src/core/spine.js'; import { Motion } from '../../src/creature/motion.js'; import { Director, BREACH_AT, BREACH_AGAIN } from '../../src/core/director.js'; import { afterLoss, Pace, pick, remember, remember30, rememberLoss, seen30 } from '../../src/core/quality.js';
let failed = 0; const ok = (c, what, got = '') => { if (!c) failed++; console.log(`${c ? '  ok  ' : '  FAIL'} ${what}  ${got}`); }, f1 = x => x.toFixed(1);

// The real spine and motion with a plain stand-in for the flight. hands(t, flight) steers.
function fly(seconds, hands = () => {}, { autoplay = false, own = false, deck = () => 0 } = {}) {
  const ctx = { time: 0, autoplay, events: new EventTarget(), env: { cloudHeight: deck } }, spine = new Spine(), log = [], phases = [];
  const V = (x, y, z) => ({ x, y, z, clone() { return V(this.x, this.y, this.z); } }), f = ctx.flight = { pos: V(0, 95, 0), vel: V(0, 0, -62), yaw: 0, speed: 62 };
  ctx.creature = { spine, breach(p, yaw) { log.push(['breach', ctx.time]); motion.breach(p, yaw); } }; const d = ctx.director = new Director(ctx), motion = new Motion(spine, d.pilot.view);
  ctx.events.addEventListener('splash', e => { if (!e.detail.fake) log.push([e.detail.part, ctx.time, e.detail]); });
  d.reset(); motion.reset(); let nexts = new Set();
  for (let i = 0; i < seconds * 120; i++) {
    ctx.time += 1 / 120; d.step(1 / 120); motion.step(1 / 120); hands(ctx.time, f); f.vel.x = -Math.sin(f.yaw) * f.speed; f.vel.z = -Math.cos(f.yaw) * f.speed; f.pos.x += f.vel.x / 120; f.pos.y += f.vel.y / 120; f.pos.z += f.vel.z / 120;
    if (own && i === 33 * 120) ctx.events.dispatchEvent(new CustomEvent('splash', { detail: { part: 'head', fake: true } }));
    if (d.next - ctx.time < 9.5) nexts.add(d.next.toFixed(6)); if (phases.at(-1) !== d.phase) phases.push(d.phase);
  }
  return { log, phases, d, calls: nexts.size, breaches: log.filter(l => l[0] === 'breach').map(l => l[1]), splashes: log.filter(l => l[0] !== 'breach') };
}
let r = fly(145); ok(r.breaches.map(f1).join() === '17.0,77.0,137.0', 'flying straight: a breach at 17 s and every 60 s', r.breaches.map(f1).join(', '));
ok(BREACH_AT === 17 && BREACH_AGAIN === 60, 'the times the named moments rely on'); ok(r.phases.slice(0, 6).join() === 'glide,shape,breach,free,shape,breach', 'phases in order', r.phases.join(' '));
ok(r.splashes.map(s => s[0]).join() === 'head,tail,head,tail', 'one splash for the head and one for the tail', r.splashes.map(s => `${s[0]} ${f1(s[1])} s x${s[2].strength.toFixed(2)}`).join(', '));
ok(r.splashes.every(s => s[2].position.y === 0 && Number.isFinite(s[2].position.x)), 'splash says where'); ok(r.calls === 3, 'the breach never moves once its call has sounded', `${r.calls} times`);
r = fly(145); const again = fly(145); ok(JSON.stringify(r.log) === JSON.stringify(again.log), 'the same steps give the same events');
r = fly(130, (t, f) => { f.yaw += 0.25 / 120; }); ok(r.breaches.length >= 1 && r.breaches[0] <= 33 && r.splashes.filter(s => s[1] < 80).map(s => s[0]).join() === 'head,tail', 'circling: it waits, but not for ever', r.log.map(l => `${l[0]} ${f1(l[1])}`).join(', '));
r = fly(70, (t, f) => { f.pos.y = t > 3 && t < 9 ? -60 : 95; }); ok(r.breaches[0] > 20 && r.breaches[0] < 22, 'inside the cloud: held until they come out, then 12 s', r.breaches.map(f1).join()); ok(r.calls === 1, 'and the call sounds once', r.calls);
r = fly(70, (t, f) => { f.pos.y = -60; }, { autoplay: true }); ok(f1(r.breaches[0]) === '17.0', 'autopilot: never held, so named moments stay put');
r = fly(60, undefined, { own: true }); ok(r.splashes.map(s => s[0]).join() === 'tail', "the creature's own head splash is not doubled", r.splashes.map(s => s[0]).join());

for (const k of [0, 1, 2]) { r = fly(135, undefined, { autoplay: true, deck: (x, z) => -60 + 120 * Math.sin(x / 310 + k * 2) * Math.cos(z / 270 + k) }); ok(r.splashes.map(s => s[0]).join() === 'head,tail,head,tail' && r.splashes.every((s, i) => { const a = s[1] - r.breaches[i >> 1]; return i % 2 ? a > 24 && a < 36 : a > 14 && a < 22; }), 'over hills and gaps in the cloud: the same four splashes', r.splashes.map(s => `${s[0]} ${f1(s[1])}`).join(', ')); }

const run = (pace, ms, frames, calm = true) => { const out = []; for (let i = 0; i < frames; i++) { const s = pace.frame(typeof ms === 'function' ? ms(pace.scale, i) : ms, calm); if (s) out.push(s); } return out; };
ok(run(new Pace(), 16.7, 9000).length === 0, 'steady 60: nothing changes'); ok(run(new Pace(), (s, i) => i % 90 ? 16.7 : 100, 9000).length === 0, 'a hitch now and then: nothing changes');
ok(run(new Pace(), 20, 9000).length === 0, 'a 50 Hz screen: nothing changes'); let p = new Pace(); ok(run(p, s => 30 * s * s, 9000).join() === '0.85,0.72'  && run(p, 16.7, 5000).length === 0, 'slow card: pixels go until it keeps up', p.scale); ok(p.advice('high') === 'medium' && p.advice('low') === 'low', 'and the next visit starts a level lower');
p = new Pace(); ok(run(p, 33.3, 9000).join() === '0.85,0.72,0.6,1' && p.scale === 1 && p.advice('high') === null && p.is30, 'capped at 30: pixels come back when giving them up bought nothing');
p = new Pace(true); ok(run(p, (s, i) => i % 200 ? 33.3 + i % 3 * 0.4 : 66.7, 9000).length === 0, 'known to be capped at 30: not tried again'); ok(run(p, 50, 400)[0] === 0.85, 'but slower than that still counts');
p = new Pace(); run(p, (s, i) => i % 2 ? 16.7 : 50, 9000); ok(p.scale === 1 && !p.is30, 'uneven frames that average 33 ms are not a 30 Hz screen'); ok(run(new Pace(true), s => 34 * s * s, 9000).length === 0 && run(new Pace(true), (s, i) => i % 2 ? 24 : 42, 900)[0] === 0.85, 'and uneven ones are still acted on');
p = new Pace(); ok(run(p, 40, 900, false).length === 0 && run(p, 16.7, 1).join() === '0.85', 'slow in the breach: waits for its end, then steps down at once'); p = new Pace(); p.on = false; ok(run(p, 60, 2000).length === 0, "the player's own choice: never touched");
const say = (...a) => { const { level, step } = pick(...a); return level + step; }; ok([say(2), say(5), say(7), say(9), say(12), say(30), say(0), say(4.4, 1920 * 1080 * 1.6)].join() === 'high0,high0,medium0,low0,low1,low3,medium0,medium0', 'levels and first pixel step from the probe', [say(2), say(7), say(30)].join(' '));
p = new Pace(); p.reset(3); ok(run(p, 40, 2000).length === 0 && p.scale === 0.6, 'begun at the fewest pixels and still slow: stays there');
// What is remembered between visits, with a pretend storage.
const kept = new Map(); Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: k => kept.delete(k) } });
ok(afterLoss('high') === 'high', 'no card lost: the choice stands'); rememberLoss('high'); ok(afterLoss('high') === 'medium' && afterLoss('high') === 'high', 'a lost card: one visit a level below the choice, then the choice again');
rememberLoss('high'); ok(afterLoss('low') === 'low', 'never above the choice'); remember('medium'); ok(afterLoss('high') === 'high', 'slow frames alone never overrule a choice'); remember(null); const before = seen30(); remember30(); ok(!before && seen30(), 'a 30 Hz screen is remembered');
console.log(failed ? `${failed} failed` : 'all good'); process.exit(failed ? 1 : 0);
