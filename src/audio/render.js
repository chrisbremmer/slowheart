// For tests only, never loaded by the game: plays a stretch of the flight without drawing and records the sound faster than real time.
//   const { render } = await import('./src/audio/render.js'); const { channels, log } = await render(SH.ctx, { seconds: 60 });
// each(ctx, t) may change the flight after every step, to visit places the autopilot does not.
import { Audio } from './audio.js';
import { LIVE } from './bake.js';
export async function render(ctx, { seconds = 60, from = 0, each = null, before = null } = {}) {
  const SR = LIVE(ctx.quality), F = 1 / 60, steps = 2, dt = Math.round(SR * F / 128) * 128 / SR, oc = new OfflineAudioContext(2, Math.ceil(seconds * SR), SR), au = new Audio(ctx), log = [], cost = [];
  await au.baked; ctx.autoplay = true; ctx.time = 0; const parts = [ctx.input, ctx.autopilot, ctx.director, ctx.creature, ctx.flight]; for (const p of parts) p.reset(); ctx.env.reset();
  const sim = d => { for (let i = 0; i < steps; i++) { const h = d / steps; ctx.time += h; ctx.input.step(h); ctx.autopilot.step(h); ctx.director.step(h); ctx.creature.step(h); ctx.flight.step(h); each?.(ctx, ctx.time, h); } ctx.flight.updateCamera(ctx.camera, d); ctx.camera.updateMatrixWorld(); };
  while (ctx.time < from) sim(dt);
  au.offline = true; au.ac = oc; au.graph(oc); au.live = true; au.breathe(0.3); before?.(au);
  const say = au.play.bind(au); au.play = (n, ...a) => { log.push([+ctx.time.toFixed(2), n]); return say(n, ...a); };
  let fail; const broken = new Promise((_, no) => { fail = no; }), tick = () => { sim(dt); const q = performance.now(); au.update(dt); cost.push(performance.now() - q); };
  for (let t = dt; t < seconds; t += dt) oc.suspend(t).then(() => { try { tick(); } catch (e) { fail(e); } oc.resume(); });
  tick(); const b = await Promise.race([oc.startRendering(), broken]); cost.sort((a, b) => a - b);
  return { channels: [b.getChannelData(0), b.getChannelData(1)], log, au, cpu: { median: cost[cost.length >> 1], p99: cost[cost.length * 0.99 | 0], max: cost.at(-1) } };
}
