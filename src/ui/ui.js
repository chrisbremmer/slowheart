// Everything the player reads or presses: loading, title, pause, the boost and speed readout, the numbers panel and the messages.
// The words live in index.html until this file arrives. One graduated rule runs through it all: load progress, then boost charge.
import { loadSettings, saveSettings } from './settings.js';
import { Dissolve } from './dissolve.js';

const $ = id => document.getElementById(id);
const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const JUMPS = ['glide', 'shape', 'breach-start', 'breach-apex', 'breach-fall', 'after'];
// What the hands are on decides the hint. ctx.input.device names the last one used.
const HOLD = { mouse: 'Hold the left button to boost', keys: 'Hold Shift to boost', touch: 'Hold the right side to boost' };
const FAST = 0.16;   // boost gained per second that counts as filling at full tilt
const PHASE = { glide: 'Quiet flight', shape: 'Something below', breach: 'Breach', free: 'Free flight' };

export class Ui {
  constructor(ctx) {
    this.ctx = ctx; ctx.settings ||= loadSettings();
    const asked = new URLSearchParams(location.search).get('q');
    if (!asked) ctx.quality = ctx.settings.quality;
    this.builtQuality = ctx.quality;
    this.seen = { speed: -1, boost: -1, rate: -1, word: '' }; this.rate = 0; this.lastBoost = 0; this.slow = 0; this.flow = 0; this.usedBoost = false; this.hintLeft = 14; this.noteLeft = 0;
    this.frames = new Float32Array(90); this.frameAt = 0; this.lastNow = 0;
    this.touch = matchMedia('(pointer: coarse)').matches; this.calm = matchMedia('(prefers-reduced-motion: reduce)');
  }

  // ---- loading ----
  progress(f, text) { window.shBoot.set(0.3 + 0.7 * f, text); }
  failed(message) { this.ctx.game.pause?.(false); window.shBoot.fail(message.replace(/: .*/s, '.'), message.replace(/^[^:]*: /, '')); }
  ready() {
    if (window.shBoot.failed) return;
    if (this.ctx.test) { this.lift(); $('load').hidden = true; } else this.waiting = 1;
  }
  // The first live frames can take a while to reach the screen. Keep the cover on until the graphics card says some are done.
  watchFirstFrames() {
    const gl = this.ctx.renderer.getContext();
    if (this.waiting < 4) this.waiting++;
    else if (!this.fence) this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    else if (gl.getSyncParameter(this.fence, gl.SYNC_STATUS) === gl.SIGNALED || ++this.waiting > 300) { gl.deleteSync(this.fence); this.waiting = 0; this.lift(); }
  }
  lift() {
    const load = $('load'); window.shBoot.ready = true; $('wait').hidden = true; this.menu.hidden = false; this.go.focus({ preventScroll: true, focusVisible: false });
    load.className = 'gone'; setTimeout(() => { load.hidden = true; }, 950);
  }

  build() {
    const { game, events, renderer } = this.ctx;
    this.cut = new Dissolve(this.ctx); this.buildTitle(); this.buildReadout(); this.buildPause(); this.buildNumbers();
    this.applySound();
    events.addEventListener('start', () => this.onStart());
    events.addEventListener('restart', () => { this.lastBoost = this.ctx.flight.boost; this.rate = 0; });
    events.addEventListener('pause', () => this.onPause(game.paused));
    addEventListener('keydown', e => this.onKey(e));
    // Leaving the page, or the mouse being let go by Escape, should never fly the glider into the sea.
    const away = () => { if (game.started && !game.paused && !this.ctx.autoplay && !this.ctx.test && !this.jumping) game.pause(true); };
    document.addEventListener('visibilitychange', () => { if (document.hidden) away(); }); addEventListener('blur', away);
    document.addEventListener('pointerlockchange', () => { const on = !!document.pointerLockElement; document.body.classList.toggle('locked', on); if (!on) away(); });
    document.addEventListener('fullscreenchange', () => this.syncFull());
    // A resize clears the canvas, and nothing redraws it while the game is paused. A few frames let the clouds settle again.
    let settle = 0; const redraw = () => { if (!game.paused || settle-- <= 0) { settle = 0; return; } this.ctx.env.render(this.ctx.scene, this.ctx.camera); requestAnimationFrame(redraw); };
    addEventListener('resize', () => { if (!game.paused) return; const idle = !settle; settle = 40; if (idle) requestAnimationFrame(redraw); });
    renderer.domElement.addEventListener('webglcontextlost', () => {
      this.pause.open && this.pause.close(); window.SH?.run(false); this.hud.hidden = true; this.stop.hidden = true; this.numbers.hidden = true; this.say(''); this.menu.hidden = true;
      window.shBoot.fail('The graphics card let go of the game.', 'This can happen when the computer sleeps or another program needs the card. Reloading brings the sky back.');
    });
  }

  // ---- title ----
  // A mouse click may also take the mouse for steering. A key press (detail 0) or a finger leaves it alone.
  grab(e) { if (e.detail && (e.pointerType || 'mouse') === 'mouse') this.ctx.input.capture?.(); }
  buildTitle() {
    const verb = this.touch ? 'Tap' : 'Click', row = (a, b) => el('div', {}, el('dt', { textContent: a }), el('dd', { textContent: b }));
    this.steer = this.touch
      ? el('dl', { id: 'steer' }, row('Steer', 'Drag on the left side'), row('Boost', 'Hold the right side. Skim the clouds or the creature to charge it.'))
      : el('dl', { id: 'steer' }, row('Steer', 'Mouse, arrow keys or W A S D'), row('Boost', 'Hold the left button or Shift. Skim the clouds or the creature to charge it.'), row('Pause', 'Escape'));
    this.go = el('button', { id: 'go', type: 'button', className: 'plate', textContent: verb + ' to fly' });
    this.menu = el('div', { id: 'menu', hidden: true }, this.steer, this.go);
    $('front').append(this.menu);
    // The whole picture is the button; the plate is there for the eye and the keyboard. A click event, so sound and mouse capture are allowed.
    $('front').addEventListener('click', e => { this.begin(); this.grab(e); }); $('front').classList.add('live');
  }
  begin() { const g = this.ctx.game; if (g.started || !window.shBoot.ready || window.shBoot.failed) return; this.cut.take(); g.start(); this.cut.fade(this.calm.matches ? 200 : 700); }
  onStart() {
    const f = $('front'); f.classList.add('away'); f.inert = true; document.activeElement?.blur?.(); this.applySound();
    this.hud.hidden = false; this.stop.hidden = false; this.lastBoost = this.ctx.flight.boost; this.rate = 0;
  }

  // ---- in flight ----
  buildReadout() {
    this.knots = el('span', { className: 'speed', textContent: '0' }); this.fill = el('i', { className: 'fill' }); this.stream = el('i', { className: 'stream' }); this.fill.append(this.stream);
    this.rule = el('div', { className: 'rule' }, this.fill); this.word = el('div', { className: 'word' });
    this.hud = el('div', { id: 'hud', hidden: true, ariaHidden: 'true' }, el('div', { className: 'line' }, this.knots, el('span', { className: 'unit', textContent: 'km/h' })), this.rule, this.word);
    this.thumb = el('i'); this.stick = el('div', { id: 'stick', hidden: true }, this.thumb); document.body.append(this.stick);
    this.note = el('div', { id: 'note', role: 'status' });
    this.stop = el('button', { id: 'stop', type: 'button', hidden: true, ariaLabel: 'Pause' }, el('i'), el('i'));
    this.stop.addEventListener('click', () => this.ctx.game.pause(true));
    document.body.append(this.hud, this.note, this.stop);
  }
  hint() { const d = this.ctx.input.device; return this.touch && d !== 'keys' ? HOLD.touch : HOLD[d] || 'Boost ready'; }
  say(text, seconds = 2.5) { this.note.textContent = text; this.noteLeft = seconds; this.note.classList.toggle('on', !!text); }

  // Called once per drawn frame. Touches the page only when something visible changed.
  update(dt) {
    if (this.jumping) return;   // a jump runs thousands of steps in one go
    if (this.waiting) this.watchFirstFrames();
    const now = performance.now(); if (this.lastNow) { this.frames[this.frameAt] = now - this.lastNow; this.frameAt = (this.frameAt + 1) % this.frames.length; } this.lastNow = now;
    if (this.noteLeft > 0 && (this.noteLeft -= dt) <= 0) this.say('');
    if (!this.numbers.hidden && (this.slow -= dt) <= 0) { this.slow = 0.25; this.writeNumbers(); }
    if (this.hud.hidden) return;
    const f = this.ctx.flight, s = this.seen, step = dt > 0 ? (f.boost - this.lastBoost) / dt : 0; this.lastBoost = f.boost;
    this.rate += (Math.min(Math.max(step / FAST, 0), 1) - this.rate) * (1 - Math.exp(-dt * 7));
    if (f.boosting) this.usedBoost = true; else if (this.hintLeft > 0) this.hintLeft -= dt;   // the hint goes away by itself
    const speed = Math.round(f.speed * 3.6); if (speed !== s.speed) { s.speed = speed; this.knots.textContent = speed; }
    if (Math.abs(f.boost - s.boost) > 0.0015) { s.boost = f.boost; this.fill.style.transform = 'scaleX(' + f.boost.toFixed(4) + ')'; }
    if (Math.abs(this.rate - s.rate) > 0.02) { s.rate = this.rate; this.rule.style.setProperty('--rate', this.rate.toFixed(2)); }
    if (this.rate > 0.03 && !this.calm.matches) { this.flow = (this.flow + dt * (20 + 130 * this.rate)) % 40; this.stream.style.transform = 'translateX(' + (this.flow - 40).toFixed(1) + 'px)'; }
    if (this.burning !== f.boosting) { this.burning = f.boosting; this.rule.classList.toggle('burning', f.boosting); }
    const t = this.ctx.input.touch, held = !!t?.active;   // the stick that appears under a thumb
    if (held === this.stick.hidden) this.stick.hidden = !held;
    if (held) { this.stick.style.transform = 'translate(' + t.ox.toFixed(1) + 'px,' + t.oy.toFixed(1) + 'px)'; this.thumb.style.transform = 'translate(' + (t.tx - t.ox).toFixed(1) + 'px,' + (t.ty - t.oy).toFixed(1) + 'px)'; }
    const word = f.boosting ? '' : f.boost > 0.985 ? 'Boost full' : this.rate > 0.12 ? 'Filling' : this.usedBoost || this.hintLeft <= 0 || this.ctx.autoplay ? '' : f.boost > 0.25 ? this.hint() : 'Fly close to fill the boost';
    if (word !== s.word) { s.word = word; if (word) this.word.textContent = word; this.word.classList.toggle('on', !!word); }
  }

  // ---- numbers ----
  buildNumbers() {
    this.cells = {}; const dl = el('dl');
    for (const [k, name] of [['fps', 'Frames per second'], ['ms', 'Frame time'], ['speed', 'Speed'], ['alt', 'Altitude'], ['pos', 'Position'], ['far', 'To the creature'], ['phase', 'Phase'], ['auto', 'Autopilot']]) dl.append(el('dt', { textContent: name }), this.cells[k] = el('dd'));
    this.numbers = el('aside', { id: 'numbers', hidden: true, ariaLabel: 'Numbers' }, dl, el('p', { textContent: 'Keys 1 to 6 jump ahead, O autopilot, F closes this.' }));
    document.body.append(this.numbers);
  }
  writeNumbers() {
    const c = this.cells, x = this.ctx, f = x.flight, p = f.pos, r = Math.round; let sum = 0, n = 0, worst = 0;
    for (const m of this.frames) if (m) { sum += m; n++; if (m > worst) worst = m; }
    const set = (k, v) => { if (c[k].textContent !== v) c[k].textContent = v; }, mean = n ? sum / n : 0; let far = NaN;
    try { far = x.creature.project(p).distance; } catch { /* not in the world yet */ }
    set('fps', mean ? String(r(1000 / mean)) : '-'); set('ms', mean ? mean.toFixed(1) + ' ms, peak ' + worst.toFixed(1) : '-'); set('speed', f.speed.toFixed(1) + ' m/s'); set('alt', r(p.y) + ' m');
    set('pos', r(p.x) + ', ' + r(p.y) + ', ' + r(p.z)); set('far', Number.isFinite(far) ? r(far) + ' m' : '-'); set('phase', (PHASE[x.director.phase] || x.director.phase) + ', ' + x.time.toFixed(1) + ' s'); set('auto', x.autoplay ? 'On' : 'Off');
  }

  // ---- pause ----
  buildPause() {
    const s = this.ctx.settings, g = this.ctx.game; let id = 0;
    const change = (k, v) => { s[k] = v; saveSettings(s); if (k === 'sound') this.applySound(); if (k === 'quality') syncQuality(); const e = new Event('settings'); e.key = k; this.ctx.events.dispatchEvent(e); };
    const toggle = (k, label) => {
      const b = el('input', { type: 'checkbox', id: 'set' + ++id, checked: s[k] }); b.setAttribute('role', 'switch'); b.addEventListener('change', () => change(k, b.checked));
      return el('label', { className: 'row', htmlFor: b.id }, el('span', { textContent: label }), b);
    };
    const pct = el('output'), range = el('input', { type: 'range', min: 50, max: 150, step: 10, id: 'set' + ++id }); range.value = s.sensitivity * 100;
    const show = () => { pct.textContent = range.value + '%'; range.style.setProperty('--at', (range.value - 50) / 100); }; show();
    range.addEventListener('input', () => { show(); change('sensitivity', range.value / 100); });
    const levels = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']].map(([v, t]) => {
      const r = el('input', { type: 'radio', name: 'quality', value: v, checked: v === s.quality }); r.addEventListener('change', () => change('quality', v)); return el('label', {}, r, el('span', { textContent: t }));
    });
    const reload = el('button', { type: 'button', className: 'quiet', textContent: 'Reload now' }); reload.addEventListener('click', () => location.reload());
    const later = el('p', { className: 'later', hidden: true }, el('span', { textContent: 'The new quality starts when the page reloads.' }), reload);
    const syncQuality = () => { later.hidden = this.ctx.liveQuality || s.quality === this.builtQuality; };
    const button = (text, cls, fn) => { const b = el('button', { type: 'button', className: cls, textContent: text }); b.addEventListener('click', fn); return b; };
    this.resume = button('Resume', 'plate', e => { g.pause(false); this.grab(e); });
    this.full = button('Full screen', 'quiet', () => this.toggleFull()); this.full.hidden = !document.fullscreenEnabled;
    this.pause = el('dialog', { id: 'pause' }, el('div', { className: 'sheet' },
      el('h2', { textContent: 'Paused', id: 'pausehead' }),
      el('div', { className: 'acts' }, this.resume, button('Restart', 'quiet', e => { this.restart(); this.grab(e); }), this.full),
      el('div', { className: 'rows' }, toggle('sound', 'Sound'),
        el('div', { className: 'row tall' }, el('label', { textContent: 'Steering sensitivity', htmlFor: range.id }), pct, range),
        toggle('invertY', 'Invert up and down'), toggle('reducedShake', 'Reduce camera shake'),
        el('fieldset', { className: 'row' }, el('legend', { textContent: 'Picture quality' }), el('div', { className: 'pick' }, ...levels)), later)));
    this.pause.setAttribute('aria-labelledby', 'pausehead');
    this.pause.addEventListener('cancel', e => { e.preventDefault(); g.pause(false); });
    // Keys pressed in the panel belong to the panel: the flight controls would swallow the arrows and the space bar.
    this.pause.addEventListener('keydown', e => { e.stopPropagation(); if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return; if (e.code === 'KeyP') g.pause(false); else if (e.code === 'KeyR') this.restart(); });
    document.body.append(this.pause);
  }
  onPause(on) {
    document.body.classList.toggle('paused', on);
    if (on && !this.pause.open) { if (document.pointerLockElement) document.exitPointerLock(); this.pause.showModal(); this.resume.focus(); }
    if (!on && this.pause.open) { this.pause.close(); document.activeElement?.blur?.(); }
    this.lastNow = 0; this.lastBoost = this.ctx.flight.boost;
  }
  restart() { const g = this.ctx.game; if (!g.started) return; this.cut.take(); g.restart(); this.cut.fade(this.calm.matches ? 200 : 700); }
  applySound() { this.ctx.audio.setMuted(!this.ctx.settings.sound); }
  // Browsers and embedding pages may refuse full screen. Then nothing happens and the button goes away.
  toggleFull() { try { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => { this.full.hidden = true; }); } catch { this.full.hidden = true; } }
  syncFull() { this.full.textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen'; }

  // ---- keys ----
  onKey(e) {
    const g = this.ctx.game, c = e.code; if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || !window.shBoot.ready || window.shBoot.failed || this.jumping) return;
    if (c === 'F3' || c === 'KeyF') { e.preventDefault(); this.numbers.hidden = !this.numbers.hidden; this.slow = 0; if (!this.numbers.hidden) this.writeNumbers(); return; }
    if (/^(Digit|Numpad)[1-6]$/.test(c)) return this.jump(+c.slice(-1) - 1);
    if (!g.started) { if (/^(Enter|NumpadEnter|Space)$/.test(c)) { e.preventDefault(); this.begin(); } return; }
    if (c === 'Escape' || c === 'KeyP') { e.preventDefault(); g.pause(!g.paused); }   // preventDefault, or the same press would close the panel again
    else if (c === 'KeyR') this.restart();
    else if (c === 'KeyO') { this.ctx.autoplay = !this.ctx.autoplay; this.say(this.ctx.autoplay ? 'Autopilot on' : 'You have the controls'); }
  }
  // The world is replayed from its start up to the moment, which holds the page still for a second or more. The last picture stays up meanwhile.
  jump(i) {
    const g = this.ctx.game, had = g.started && this.ctx.autoplay; this.jumping = true; this.cut.take(); if (!g.started) g.start(); this.say('Flying ahead', 60);
    setTimeout(() => {
      try { window.SH.goto(JUMPS[i]); } finally { this.ctx.autoplay = had; this.jumping = false; this.say(''); this.frames.fill(0); this.lastNow = 0; this.lastBoost = this.ctx.flight.boost; this.cut.fade(this.calm.matches ? 200 : 700); }
    }, 60);
  }
}
