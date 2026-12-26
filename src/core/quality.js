// Picture quality without asking. ctx.quality ('low' | 'medium' | 'high') is fixed when the world is built; after that only the
// number of drawn pixels can change. A choice made by the player wins over everything in this file but a lost graphics card.
//   first guess   a short timing of the graphics card before anything is built
//   while flying  Pace watches the frames and gives up pixels when they stay slow, never during a breach
//   next visit    if that was not enough, the next visit starts one level lower, for a few days
//   lost card     the next visit starts one level lower, once even against the player's own choice
export const LEVELS = ['low', 'medium', 'high'];
const NOTE = 'slowheart.pace2', SLOW_SCREEN = 'slowheart.30hz2', DAYS = 1;
// The probe's time on the reference card (M1 Pro), where 1920 x 1080 takes 15, 13 and 11 ms a frame in the breach on high, medium and low.
const REFERENCE = 3.6;
// How many times slower than that card, counted at the player's own number of pixels, each level may be. Generous: Pace corrects a guess that was too kind.
const HIGH = 1.5, MEDIUM = 2.1, FEWER = [2.6, 3.6, 5];

export const isChoice = q => LEVELS.includes(q);
// Returns the level and the step of Pace to begin with. A probe that failed says 0.
export function pick(ms, pixels = 1920 * 1080) { const t = ms / REFERENCE * pixels / (1920 * 1080); return !(t > 0) ? { level: 'medium', step: 0 } : { level: t <= HIGH ? 'high' : t <= MEDIUM ? 'medium' : 'low', step: FEWER.filter(x => t > x).length }; }
const lower = q => LEVELS[Math.max(0, LEVELS.indexOf(q) - 1)];

// Milliseconds for a fixed piece of cloud-like work. Runs once, before the world is built. The least of a few tries: other programs only ever add time.
export function probe(gl, tries = 4) {
  const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }, p = gl.createProgram(), vs = make(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){ gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }'), fs = make(gl.FRAGMENT_SHADER, `#version 300 es
precision highp float; out vec4 o; float h(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float n(vec3 p){ vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(h(i), h(i + vec3(1, 0, 0)), f.x), mix(h(i + vec3(0, 1, 0)), h(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h(i + vec3(0, 0, 1)), h(i + vec3(1, 0, 1)), f.x), mix(h(i + vec3(0, 1, 1)), h(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
void main(){ vec3 d = vec3(gl_FragCoord.xy / 512.0 - 0.5, 1.0); float a = 0.0; for (int i = 0; i < 160; i++) a += n(d * float(i) * 0.43) * 0.006; o = vec4(a); }`);
  gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return 0;
  const tex = gl.createTexture(), fb = gl.createFramebuffer(), va = gl.createVertexArray(), px = new Uint8Array(4); let best = Infinity;
  gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 512, 512); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindVertexArray(va); gl.viewport(0, 0, 512, 512); gl.useProgram(p); const began = performance.now();
  for (let i = 0; i <= tries && performance.now() - began < 250; i++) { const t = performance.now(); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (i) best = Math.min(best, performance.now() - t); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindVertexArray(null); gl.useProgram(null); gl.deleteFramebuffer(fb); gl.deleteTexture(tex); gl.deleteVertexArray(va); gl.deleteProgram(p); gl.deleteShader(vs); gl.deleteShader(fs);
  return Number.isFinite(best) ? best : 250;
}

// What to build with when the player has not chosen: { level, step, ms }. The clock here only decides how long a remembered level lasts.
export function firstGuess(gl, pixels, phone) {
  const ms = probe(gl), { level, step } = pick(ms, pixels); let q = phone && level === 'high' ? 'medium' : level;
  try { const o = JSON.parse(localStorage.getItem(NOTE)); if (o && isChoice(o.level) && Date.now() < o.until && LEVELS.indexOf(o.level) < LEVELS.indexOf(q)) q = o.level; } catch { /* no storage: nothing remembered */ }
  return { level: q, step, ms };
}
export function remember(level, lost = false) { try { if (level) localStorage.setItem(NOTE, JSON.stringify({ level, until: Date.now() + DAYS * 864e5, lost })); else localStorage.removeItem(NOTE); } catch { /* the next visit starts from the guess */ } }

// The graphics card let go of the game: build less next time.
export const rememberLoss = level => remember(lower(level), true);
// The level to start with after that, else the given one. Counts once: from then on the note is an ordinary one, which a choice overrules.
export function afterLoss(level) {
  try { const o = JSON.parse(localStorage.getItem(NOTE)); if (!o?.lost || !isChoice(o.level)) return level; remember(o.level); return Date.now() < o.until && LEVELS.indexOf(o.level) < LEVELS.indexOf(level) ? o.level : level; } catch { return level; }
}

// A screen or power saver that shows 30 pictures a second whatever is drawn. A card that is too slow for 60 looks just the same,
// frame by frame: only the try with fewer pixels tells them apart. So it is made once, and what it showed is kept for the next visits.
export const seen30 = () => { try { return Date.now() < +localStorage.getItem(SLOW_SCREEN); } catch { return false; } };
export function remember30() { try { localStorage.setItem(SLOW_SCREEN, String(Date.now() + DAYS * 864e5)); } catch { /* tried again next time */ } }

// Watches real frame times. frame() returns a new pixel scale when it is time to change, else 0.
const STEPS = [1, 0.85, 0.72, 0.6], WINDOW = 120, SLOW = 21, SETTLE = 60, HALF = 1000 / 30; // SLOW: a mean above this many ms means that more than a quarter of the frames at 60 Hz came late
export class Pace {
  constructor(is30 = false) { this.on = true; this.is30 = is30; this.reset(); } // is30: fewer pixels have been tried on a steady 30 and bought nothing
  reset(step = 0) { this.at = step; this.first = Infinity; this.done = false; this.restart(); }
  restart() { this.sum = this.n = this.bad = this.odd = 0; this.skip = SETTLE; }           // after anything that upsets the timing
  get scale() { return STEPS[this.at]; }
  // calm: false while a breach is on or near. Slow frames are still counted then, but nothing changes until it is over.
  frame(ms, calm) {
    if (!this.on || this.done) return 0; if (this.skip > 0) { this.skip--; return 0; }
    this.sum += Math.min(ms, 100); if (Math.abs(ms - HALF) > 3) this.odd++; if (++this.n >= WINDOW) { const mean = this.sum / this.n; this.even = Math.abs(mean - HALF) < 1.5 && this.odd < WINDOW * 0.1; this.sum = this.n = this.odd = 0; if (mean > SLOW && !(this.is30 && this.even)) { this.bad += mean > 2 * SLOW ? 2 : 1; this.last = mean; } else this.bad = 0; }
    if (this.bad < 2 || !calm) return 0;
    if (!this.at) this.first = this.last;
    // Fewest pixels already. If that bought nothing, pixels were never the trouble (a 30 Hz power saver, a busy processor): give them back.
    if (this.at === STEPS.length - 1) { this.done = true; if (this.last > this.first * 0.93) { this.is30 = this.even; this.at = 0; return STEPS[0]; } return 0; }
    this.at++; this.restart(); return this.scale;
  }
  // One level lower next time when a good part of the pixels had to go and it helped.
  advice(level) { return this.at >= 2 ? lower(level) : null; }
}
