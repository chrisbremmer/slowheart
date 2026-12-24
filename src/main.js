// Start-up, the frame loop and the test hooks (window.SH). Parts only talk through ctx.
import * as THREE from 'three';
import { U } from './core/shared.js';
import { MOMENTS, moment } from './core/moments.js';
import { Director } from './core/director.js';
import { Autopilot } from './core/autopilot.js';
import { Env } from './env/env.js';
import { Creature } from './creature/creature.js';
import { Flight } from './flight/flight.js';
import { Input } from './input/input.js';

const params = new URLSearchParams(location.search), TEST = params.has('test');
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.autoClear = false; renderer.setClearColor(0, 0);
renderer.info.autoReset = false;
const ctx = { renderer, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(62, 16 / 9, 1, 40000), U, time: 0, autoplay: params.has('auto'), quality: params.get('q') || 'high', test: TEST, events: new EventTarget() };
ctx.input = new Input(ctx); ctx.director = new Director(ctx); ctx.autopilot = new Autopilot(ctx);
ctx.env = new Env(ctx); ctx.creature = new Creature(ctx); ctx.flight = new Flight(ctx);
const parts = [ctx.input, ctx.autopilot, ctx.director, ctx.creature, ctx.flight];
let fixedCam = null;

function resize() {
  const w = innerWidth, h = innerHeight, pr = TEST ? 1 : Math.min(devicePixelRatio, 1920 / Math.max(w, 1), 1.5);
  renderer.setPixelRatio(Math.max(pr, 0.5)); renderer.setSize(w, h, false); ctx.camera.aspect = w / h; ctx.camera.updateProjectionMatrix();
  renderer.getDrawingBufferSize(U.uRes.value); ctx.env.resize(U.uRes.value.x, U.uRes.value.y);
}
function reset() { ctx.time = 0; for (const p of parts) p.reset(); ctx.env.reset(); }
function simulate(dt) {
  const n = Math.max(1, Math.ceil(dt * 120 - 1e-6)), h = dt / n;
  for (let i = 0; i < n; i++) { ctx.time += h; ctx.input.step(h); if (ctx.autoplay) ctx.autopilot.step(h); ctx.director.step(h); ctx.creature.step(h); ctx.flight.step(h); }
  U.uTime.value = ctx.time; U.uDt.value = dt; ctx.creature.update(dt); ctx.env.update(dt);
  ctx.flight.updateCamera(ctx.camera, dt);
}
function draw() {
  if (fixedCam) { ctx.camera.position.copy(fixedCam.pos); ctx.camera.up.set(0, 1, 0); ctx.camera.lookAt(fixedCam.look); ctx.camera.fov = fixedCam.fov; ctx.camera.updateProjectionMatrix(); }
  ctx.camera.updateMatrixWorld(); U.uCamPos.value.copy(ctx.camera.position); renderer.info.reset(); ctx.env.render(ctx.scene, ctx.camera);
}
const times = []; let running = false, last = 0;
function loop(now) {
  if (!running) return; requestAnimationFrame(loop);
  const raw = last ? now - last : 16.7; last = now; times.push(raw); if (times.length > 240) times.shift();
  simulate(Math.min(raw / 1000, 1 / 20)); draw();
}
const run = on => { if (on === running) return; running = on; last = 0; if (on) requestAnimationFrame(loop); };
const pct = (a, p) => a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : 0;
const r1 = x => Math.round(x * 10) / 10;

window.SH = {
  isReady: false, ctx, MOMENTS, run, step(n = 1, dt = 1 / 60) { for (let i = 0; i < n; i++) { simulate(dt); draw(); } },
  // Jump to a named moment. Critics' cameras freeze the world and let temporal effects settle.
  goto(name, camOverride) {
    const m = typeof name === 'number' ? { t: name, cam: 'chase' } : moment(name), cam = camOverride || m.cam; fixedCam = null; ctx.autoplay = true; reset();
    const frames = Math.round(m.t * 60), warm = 45; for (let i = 0; i < frames; i++) { simulate(1 / 60); if (cam === 'chase' && frames - i <= warm) draw(); }
    if (cam !== 'chase') { fixedCam = cam(ctx); ctx.env.reset(); for (let i = 0; i < warm; i++) draw(); }
  },
  camera(pos, look, fov = 55) { fixedCam = pos ? { pos: new THREE.Vector3(...pos), look: new THREE.Vector3(...look), fov } : null; ctx.env.reset(); for (let i = 0; i < 45; i++) draw(); },
  advance(sec) { const n = Math.max(1, Math.round(sec * 60)); for (let i = 0; i < n; i++) { simulate(1 / 60); if (!fixedCam || n - i < 30) draw(); } },
  grab() { draw(); return canvas.toDataURL('image/jpeg', 0.93); },
  stats() { const f = ctx.flight; return { t: r1(ctx.time), phase: ctx.director.phase, fps: running ? r1(1000 / (times.reduce((a, b) => a + b, 0) / times.length || 1)) : null, speed: r1(f.speed), pos: f.pos.toArray().map(r1), skim: r1(Math.min(f.skim, 9999)), boost: r1(f.boost * 100) / 100, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, programs: renderer.info.programs?.length }; },
  gpu() { const g = renderer.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; },
  // Plays from..to in real time and records every frame interval. Uncapped Chrome gives true cost; gl.finish keeps the GPU honest.
  async measure(from, to) {
    run(false); fixedCam = null; ctx.autoplay = true; reset(); while (ctx.time < from) simulate(1 / 60);
    const g = renderer.getContext(), px = new Uint8Array(4), dts = [], at = []; let prev = 0; const p0 = renderer.info.programs?.length;
    await new Promise(done => { const f = now => { if (prev) { dts.push(now - prev); at.push(ctx.time); } prev = now; if (ctx.time >= to) return done(); simulate(Math.min(dts.at(-1) || 16.7, 50) / 1000); draw(); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); requestAnimationFrame(f); }; requestAnimationFrame(f); });
    const buckets = {}; dts.forEach((d, i) => { const k = Math.floor(at[i] / 3) * 3; (buckets[k] ||= []).push(d); });
    const worst = dts.map((d, i) => [r1(d), r1(at[i])]).sort((a, b) => b[0] - a[0]).slice(0, 6);
    return { frames: dts.length, meanFps: r1(1000 * dts.length / dts.reduce((a, b) => a + b, 0)), ms: { median: r1(pct(dts, .5)), p95: r1(pct(dts, .95)), p99: r1(pct(dts, .99)), max: r1(Math.max(...dts)) }, over16_7: dts.filter(d => d > 17.2).length, worst_ms_at_s: worst, newProgramsDuringPlay: renderer.info.programs?.length - p0, perThreeSeconds: Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, { median: r1(pct(v, .5)), p95: r1(pct(v, .95)) }])) };
  },
};
async function boot() {
  const bar = document.getElementById('bar'), jobs = [ctx.env, ctx.creature, ctx.flight];
  for (let i = 0; i < jobs.length; i++) await jobs[i].build(f => { bar.style.width = ((i + f) / jobs.length * 100) + '%'; });
  ctx.scene.add(ctx.creature.object, ctx.flight.object); addEventListener('resize', resize); resize(); reset();
  simulate(1 / 60); draw(); reset(); bar.style.width = '100%'; document.getElementById('load').hidden = true; SH.isReady = true; if (!TEST) run(true);
}
boot().catch(e => { console.error(e); document.getElementById('msg').textContent = 'Slowheart could not start: ' + e.message; });
