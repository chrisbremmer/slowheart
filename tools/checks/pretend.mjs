// A pretend game for testing the tools themselves: the same handles as the real one (window.SH), a flight that takes no graphics card and
// a picture whose colours tell what was going on: red while D is held, blue while A is held, green while Space is held, else grey.
// The clock is written into the picture as 16 black or white squares, so that a test can read from a picture when it was taken.
import fs from 'node:fs'; import path from 'node:path';
const PAGE = `<!DOCTYPE html><meta charset="utf-8"><title>pretend</title><link rel="icon" href="data:,"><style>html,body{margin:0;overflow:hidden}</style><canvas id="view"></canvas><script>
const canvas = document.getElementById('view'), g = canvas.getContext('2d'), held = new Set(), q = new URLSearchParams(location.search), V = (x, y, z) => ({ x, y, z, toArray() { return [this.x, this.y, this.z]; }, distanceTo(o) { return Math.hypot(this.x - o.x, this.y - o.y, this.z - o.z); } });
const events = new EventTarget(), U = { uRes: { value: V(innerWidth, innerHeight, 0) } }, ctx = window.ctx_ = { time: 0, U, events, director: { phase: 'glide' }, settings: {}, quality: 'high' };
ctx.flight = { pos: V(0, 95, 0), speed: 62, boost: 0.3, boosting: false, skim: 90, yaw: 0 };
ctx.creature = { spine: { frame: () => ({ pos: V(100, 20 * ctx.time, 0) }) }, project: p => ({ distance: 200 - 10 * ctx.time }) };
ctx.audio = { live: true, ac: { state: 'running' }, play(name) { return name === 'groan' ? null : {}; } };
ctx.game = { started: false, paused: false, start() { ctx.time = 0; this.started = true; }, pause(on) { this.paused = on; events.dispatchEvent(new Event('pause')); } };
addEventListener('keydown', e => held.add(e.code)); addEventListener('keyup', e => held.delete(e.code)); addEventListener('mousedown', () => { if (!ctx.game.started) ctx.game.start(); });
function draw() { canvas.width = innerWidth; canvas.height = innerHeight; g.fillStyle = held.has('KeyD') ? '#c02020' : held.has('KeyA') ? '#2020c0' : held.has('Space') ? '#20c020' : '#808080'; g.fillRect(0, 0, innerWidth, innerHeight); const n = Math.round(ctx.time * 100); for (let i = 0; i < 16; i++) { g.fillStyle = n >> i & 1 ? '#fff' : '#000'; g.fillRect(20 + i * 24, 20, 24, 24); } }
let last = 0, said = false; function loop(now) { requestAnimationFrame(loop); const dt = last ? Math.min((now - last) / 1000, 0.05) : 0; last = now; const was = ctx.time; if (!ctx.game.paused) ctx.time += dt; ctx.flight.pos.z -= 62 * dt; ctx.flight.boosting = held.has('Space');
  if (ctx.game.started) { if (was < 1 && ctx.time >= 1) { ctx.audio.play('wind'); ctx.audio.play('groan'); events.dispatchEvent(new CustomEvent('splash', { detail: { part: 'head' } })); } if (q.has('stops') && ctx.time > 1.5 && !ctx.game.paused) ctx.game.pause(true); if (q.has('faults') && !said && ctx.time > 1) { said = true; console.error('pretend error'); console.warn('pretend warning'); } } draw(); }
window.SH = { ctx, isReady: true, stats: () => ({ phase: ctx.director.phase, quality: 'high', scale: 1, fps: 60 }) }; requestAnimationFrame(loop);
</script>`;
export function pretend(dir) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'index.html'), PAGE); return dir; }
