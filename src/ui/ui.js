// Everything the player reads or presses: loading, title, pause, the boost and speed readout, the numbers panel and the messages.
// The words live in index.html until this file arrives. One graduated rule runs through it all: load progress, then boost charge.
import { loadSettings, saveSettings } from './settings.js';
import { Dissolve } from './dissolve.js';
import { PadMenu } from './pad.js';
import { Matrix4, Vector3 } from 'three';

const $ = id => document.getElementById(id);
const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const JUMPS = ['glide', 'shape', 'breach-start', 'breach-apex', 'breach-fall', 'after'];
// What the hands are on decides the hint. ctx.input.device names the last one used.
const HOLD = { mouse: 'Hold the left button to boost', keys: 'Hold Shift to boost', touch: 'Hold the right side to boost', pad: 'Hold A to boost' };
// Nothing fills by itself (charge() in the flight): only within 26 m of the cloud tops or 45 m of the hide, and far more the nearer.
const CHARGE = 'It fills only while you skim: within about 25 m of the cloud tops or close by the creature, and faster the nearer you fly. A hard hit on the creature spills some.';
const REFILL = 'Empty. Skim the cloud tops to fill it', LOW = 0.2; // said for STAND seconds once there is less boost than this, until the player has filled it once, and again after a press that did nothing
const LOWER = 'Lower: it fills close over the tops', DAB = 'Dip lower still to fill it faster', ON_TITLE = 'Skim the cloud tops to fill it.'; // for a player who is on the way down, or rides the cushion of air over the deck, where it hardly fills
// Beside the creature its own air fills the bar (wake in the flight's charge(), from WAKE_FAR metres in): there the cloud tops are the wrong advice.
const BY_IT = 'Filling. Stay close to the creature', GO_TO_IT = 'Empty. Stay by the creature', IN_CLOUD = 'Empty. Climb out of the cloud', WAKE_FAR = 320, TOLD = 8;
const SMALL = 84, GIRTH = 120, FRESH = 3.5;   // px, metres, seconds: an animal that comes into view smaller than this (its head, or what stands out of the cloud if that is more) gets a ring round the head for its first seconds, so a small screen does not miss it
const STAND = 7, PAYS = 26, TRYING = 60;   // seconds; metres over the cloud tops: where filling begins, and from where a player low on boost is taken to be looking for it
const HINTED = 'Something vast moves under the cloud. The brass mark shows where.', HIT = 'Close by the creature the boost fills fast. A hard hit spills it.';
const CLOSE = 120, PAID = 45, HOT = 14;   // metres to the hide or a fin: the arc beside the glider appears, turns brass where the boost fills, and red where a touch is a breath away
const SKIMMED = 0.4;  // of FAST: less is not worth a word
const WORTH = 0.05;   // boost a second from skimming itself. What the air gives alone is neither called filling nor does it teach how to fill
const CONTROLS = {
  mouse: [['Steer', 'Mouse, arrow keys or W A S D'], ['Boost', 'Hold the left button or Shift'], ['Pause', 'Escape']],
  touch: [['Steer', 'Drag on the left side'], ['Boost', 'Hold the right side']],
  pad: [['Steer', 'Left stick'], ['Boost', 'Hold A or the right trigger'], ['Pause', 'Start']],
};
const START = { mouse: 'Click or press Enter to fly', touch: 'Tap to fly', pad: 'Press A to fly' };
const SOUND = { touch: 'Tap for sound' }, SOUND_ELSE = 'Click or press a key for sound';
const NOTE = 'slowheart.note';   // set once the phone note has been closed
const TEACH = 25;   // seconds of flight
const SOFT = /swiftshader|llvmpipe|softpipe|basic render|software/i; // a browser that draws without a graphics card names one of these
const FAST = 0.16;   // boost gained per second that counts as filling at full tilt
const PHASE = { glide: 'Quiet flight', shape: 'Something below', breach: 'Breach', free: 'Free flight' };

export class Ui {
  constructor(ctx) {
    this.ctx = ctx; ctx.settings ||= loadSettings();
    this.builtQuality = ctx.settings.quality;   // ctx.quality is settled in main.js, before any part is made
    this.seen = { speed: -1, boost: -1, rate: -1, word: '' }; this.rate = 0; this.lastBoost = 0; this.slow = 0; this.flow = 0; this.usedBoost = this.knowsFill = false; this.gained = 0; this.spills = 0; this.spilled = 0; this.cue = 0; this.cued = -1; this.silent = 0; this.denied = 0; this.noteLeft = 0; this.emptied = 0; this.told = this.warned = false;
    this.frames = new Float32Array(90); this.frameAt = 0; this.lastNow = 0;
    this.touch = matchMedia('(pointer: coarse)').matches; this.phone = this.touch && Math.min(screen.width, screen.height) < 600; this.hasPad = false; this.calm = matchMedia('(prefers-reduced-motion: reduce)');
  }

  // ---- loading ----
  progress(f, text) { window.shBoot.set(0.3 + 0.7 * f, text); }
  failed(message) { this.ctx.game.pause?.(false); window.shBoot.fail(message.replace(/: .*/s, '.'), message.replace(/^[^:]*: /, '')); }
  ready() {
    if (window.shBoot.final) return;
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
    // Asked only now: while the page loads, a question to the graphics card waits for everything it was given before, which is seconds.
    if (SOFT.test(this.card())) this.buildNote('This browser draws without its graphics card, so the flight will crawl. Turn on hardware acceleration in its settings.');
    const load = $('load'); window.shBoot.clear(); window.shBoot.ready = true; $('wait').hidden = true; this.menu.hidden = false; this.go.focus({ preventScroll: true, focusVisible: false });
    load.className = 'gone'; setTimeout(() => { load.hidden = true; }, 950);
  }

  build() {
    const { game, events, renderer } = this.ctx;
    this.cut = new Dissolve(this.ctx); this.pad = new PadMenu(this); this.buildTitle(); this.buildReadout(); this.buildLead(); this.buildPause(); this.buildNumbers();
    this.applySound();
    events.addEventListener('start', () => this.onStart());
    events.addEventListener('restart', () => { this.cued = -1; this.lastBoost = this.ctx.flight.boost; this.rate = 0; });
    events.addEventListener('pause', () => this.onPause(game.paused));
    addEventListener('keydown', e => this.onKey(e));
    // The input part also offers start, pause and resume from a pad. The menus here need the same buttons for more, so they answer.
    events.addEventListener('command', e => { if (this.pad.find()) e.preventDefault(); });
    // Leaving the page, or the mouse being let go by Escape, should never fly the glider into the sea.
    const away = () => { if (game.started && !game.paused && !this.ctx.autoplay && !this.ctx.test && !this.jumping) game.pause(true); };
    document.addEventListener('visibilitychange', () => { if (document.hidden) away(); }); addEventListener('blur', away);
    document.addEventListener('pointerlockchange', () => { const on = !!document.pointerLockElement; document.body.classList.toggle('locked', on); if (!on) away(); });
    document.addEventListener('fullscreenchange', () => this.syncFull());
    // A new size or picture quality starts the clouds afresh, and nothing redraws them while the game is paused. A few frames let them settle again.
    let settle = 0; const redraw = () => { if (!game.paused || settle-- <= 0) { settle = 0; return; } this.ctx.env.render(this.ctx.scene, this.ctx.camera); requestAnimationFrame(redraw); };
    const again = () => { if (!game.paused) return; const idle = !settle; settle = 40; if (idle) requestAnimationFrame(redraw); };
    addEventListener('resize', again); events.addEventListener('settings', e => { if (e.key === 'quality') again(); });
    renderer.domElement.addEventListener('webglcontextlost', () => {
      this.hidePanel(); window.SH?.run(false); this.hud.hidden = this.dusk.hidden = this.aim.hidden = this.lead.hidden = this.near.hidden = true; this.stop.hidden = true; this.numbers.hidden = true; this.say(''); this.menu.hidden = true;
      window.shBoot.fail('The graphics card let go of the game.', 'This can happen when the computer sleeps or another program needs the card. Reloading brings the sky back.', true);
    });
  }

  // ---- title ----
  // A mouse click may also take the mouse for steering. A key press (detail 0) or a finger leaves it alone.
  grab(e) { if (e.detail && (e.pointerType || 'mouse') === 'mouse') this.ctx.input.capture?.(); }
  buildTitle() {
    this.steer = el('dl', { className: 'steer' }); this.go = el('button', { id: 'go', type: 'button', className: 'plate' });
    const settings = el('button', { type: 'button', className: 'quiet', textContent: 'Settings' }); settings.addEventListener('click', e => { e.stopPropagation(); this.showPanel(); });
    this.menu = el('div', { id: 'menu', hidden: true }, this.steer, el('div', { className: 'acts' }, this.go, settings));
    if (this.phone) this.buildPhoneNote();
    this.writeControls();
    $('front').append(this.menu);
    // The shade is as large as the words need, whatever the screen and the lettering.
    const fit = new ResizeObserver(() => { const m = this.menu.getBoundingClientRect(), s = this.steer.getBoundingClientRect(), put = (k, v) => $('shade').style.setProperty(k, Math.round(v) + 'px'); if (m.height) put('--words', innerHeight - m.top); if (s.width) put('--reach', s.right); }); fit.observe(this.menu); fit.observe(this.steer);
    // The whole picture is the button; the plate is there for the eye and the keyboard. A click event, so sound and mouse capture are allowed.
    // A click without a pointer (detail 0) is a key, or a pad, which begin() knows by itself.
    $('front').addEventListener('click', e => { if (!e.detail && !this.touch) this.ctx.input.use('keys'); this.begin(); this.grab(e); }); $('front').classList.add('live');
  }
  // Said once, and only on a phone. The line about turning it shows while it is upright.
  buildPhoneNote() {
    this.menu.append(el('p', { id: 'turn', textContent: 'Turn your phone sideways for a wider view.' }));
    let closed = false; try { closed = !!localStorage.getItem(NOTE); } catch { /* no storage: it shows again next time */ } if (closed) return;
    this.buildNote('Best on a computer for now. A phone may run it slowly.', () => { try { localStorage.setItem(NOTE, '1'); } catch { /* as above */ } });
  }
  // One note under the title, clear of the glider. The newest takes the place of an older one.
  buildNote(text, closed) {
    const x = el('button', { type: 'button', ariaLabel: 'Close this note', textContent: '\u00d7' }), note = el('aside', { id: 'phone' }, el('span', { textContent: text }), x);
    note.addEventListener('click', e => e.stopPropagation()); x.addEventListener('click', () => { note.remove(); closed?.(); });
    $('phone')?.remove(); $('front').querySelector('header').append(note);
  }
  // The graphics card by its own name, as far as the browser tells.
  card() { try { const gl = this.ctx.renderer.getContext(), name = String(gl.getParameter(gl.RENDERER)), more = /^WebKit/.test(name) && gl.getExtension('WEBGL_debug_renderer_info'); return more ? String(gl.getParameter(more.UNMASKED_RENDERER_WEBGL)) : name; } catch { return ''; } } // Firefox tells at once, and warns when asked the other way
  // What the player is holding: the last device used in flight, or a pad that has just been picked up.
  hands() { const d = this.ctx.input.device; return d === 'pad' || (this.hasPad && !this.ctx.game.started) ? 'pad' : d === 'touch' || (this.touch && d !== 'keys') ? 'touch' : d === 'keys' ? 'keys' : 'mouse'; }
  writeControls() {
    const h = this.hands(), k = h === 'keys' ? 'mouse' : h; if (this.shown === k) return; this.shown = k; this.go.textContent = START[k];
    // The title says how to fill it in a few words, the panel in full.
    for (const [list, fill] of [[this.steer, ON_TITLE], [this.help, CHARGE]]) list?.replaceChildren(...CONTROLS[k].map(([a, b]) => el('div', {}, el('dt', { textContent: a }), el('dd', { textContent: a === 'Boost' ? b + '. ' + fill : b }))));
  }

  // ---- gamepad in the menus ----
  menuRoot() { return this.pause.open ? this.pause : this.menu; }
  padFound(on, lost = false) {
    this.hasPad = on; this.pad.clear(); this.writeControls(); const g = this.ctx.game;
    if (lost && this.ctx.input.device === 'pad' && g.started && !g.paused && !this.ctx.autoplay) g.pause(true);   // the batteries ran out: nobody is flying
  }
  padStart() { const g = this.ctx.game; if (!g.started) { if (this.pause.open) this.hidePanel(); else this.go.click(); } else g.pause(!g.paused); }
  padBack() { if (this.pause.open) this.leave(); }

  begin() { const g = this.ctx.game; if (g.started || !window.shBoot.ready || window.shBoot.failed) return; this.cut.take(); if (this.hasPad && this.pad.any && this.shown === 'pad') this.ctx.input.device = 'pad'; g.start(); this.cut.fade(this.calm.matches ? 200 : 700); }
  onStart() {
    this.hidePanel(); this.pad.clear(); this.cued = -1;
    const f = $('front'); f.classList.add('away'); f.inert = true; document.activeElement?.blur?.(); this.applySound();
    this.hud.hidden = this.dusk.hidden = false; this.stop.hidden = false; this.lastBoost = this.ctx.flight.boost; this.rate = 0;
  }

  // ---- in flight ----
  buildReadout() {
    this.knots = el('span', { className: 'speed', textContent: '0' }); this.fill = el('i', { className: 'fill' }); this.stream = el('i', { className: 'stream' }); this.fill.append(this.stream);
    this.rule = el('div', { className: 'rule' }, el('div', { className: 'tank' }, this.fill)); this.word = el('div', { className: 'word' });
    this.hud = el('div', { id: 'hud', hidden: true, ariaHidden: 'true' }, el('div', { className: 'line' }, this.knots, el('span', { className: 'unit', textContent: 'km/h' })), this.rule, this.word);
    // On a touch screen: where the thumbs go. Each circle stays until its own half has been used, or for TEACH seconds of flight.
    this.where = el('div', { id: 'thumbs', hidden: true, ariaHidden: 'true' }, el('p', { textContent: 'Drag to steer' }), el('p', { textContent: 'Hold to boost' })); document.body.append(this.where); this.whereLeft = TEACH; this.steered = 0;
    this.thumb = el('i'); this.stick = el('div', { id: 'stick', hidden: true }, this.thumb); document.body.append(this.stick);
    this.note = el('div', { id: 'note', role: 'status' });
    this.stop = el('button', { id: 'stop', type: 'button', hidden: true, ariaLabel: 'Pause' }, el('i'), el('i'));
    this.stop.addEventListener('click', () => this.ctx.game.pause(true));
    this.dusk = el('div', { id: 'dusk', hidden: true });
    // Without the pointer lock the hidden pointer's place is the stick: a ring shows it, a dot shows the centre.
    this.ring = el('i'); this.dot = el('b'); this.aim = el('div', { id: 'aim', hidden: true, ariaHidden: 'true' }, this.dot, this.ring); this.aimed = { x: NaN, y: NaN, ax: NaN, ay: NaN };
    document.body.append(this.dusk, this.aim, this.hud, this.note, this.stop);
  }
  hint() { return HOLD[this.hands()]; }
  drawAim() {
    const i = this.ctx.input, m = i.mouse, a = this.aimed, on = !!m && i.device === 'mouse' && !this.touch && !m.locked && !m.pending && !this.ctx.autoplay && m.px === m.px;
    if (on === this.aim.hidden) this.aim.hidden = !on; if (!on) return;
    if (Math.abs(m.px - a.x) + Math.abs(m.py - a.y) > 0.2 || a.x !== a.x) { a.x = m.px; a.y = m.py; this.ring.style.transform = 'translate(' + a.x.toFixed(1) + 'px,' + a.y.toFixed(1) + 'px)'; }
    if (Math.abs(m.ax - a.ax) + Math.abs(m.ay - a.ay) > 0.2 || a.ax !== a.ax) { a.ax = m.ax; a.ay = m.ay; this.dot.style.transform = 'translate(' + a.ax.toFixed(1) + 'px,' + a.ay.toFixed(1) + 'px)'; }
  }
  say(text, seconds = 2.5) { this.asking = false; this.boxAge = 0; this.note.textContent = text; this.noteLeft = seconds; this.note.classList.toggle('on', !!text); }

  // Once a visit, some seconds long, and gone as soon as there is sound.
  askForSound(dt) {
    if (!this.ctx.audio.blocked) { if (this.asking) this.say(''); this.silent = 0; return; }
    this.silent += dt; if (this.silent > 1.5 && !this.asked && this.noteLeft <= 0 && this.ctx.game.started) { this.say(SOUND[this.hands()] || SOUND_ELSE, 6); this.asked = this.asking = true; }
  }

  // Called once per drawn frame. Touches the page only when something visible changed.
  update(dt) {
    if (this.jumping) return;   // a jump runs thousands of steps in one go
    if (this.waiting) this.watchFirstFrames(); else if (!this.pause.open && window.shBoot.ready) this.pad.poll(this.ctx.game.started);
    const now = performance.now(); if (this.lastNow) { this.frames[this.frameAt] = now - this.lastNow; this.frameAt = (this.frameAt + 1) % this.frames.length; } this.lastNow = now;
    if (this.noteLeft > 0 && (this.noteLeft -= dt) <= 0) this.say('');
    this.askForSound(dt);
    if (!this.numbers.hidden && (this.slow -= dt) <= 0) { this.slow = 0.25; this.writeNumbers(); }
    if (this.hud.hidden) return;
    this.drawAim();
    const f = this.ctx.flight, s = this.seen, step = dt > 0 ? (f.boost - this.lastBoost) / dt : 0; this.lastBoost = f.boost;
    this.rate += (Math.min(Math.max(step / FAST, 0), 1) - this.rate) * (1 - Math.exp(-dt * 7));
    if (f.boosting) this.usedBoost = true;
    const own = f.body?.charging, skim = own === undefined ? step > SKIMMED * FAST : own > WORTH; // the flight's own word for it; without one, more than the air ever gives
    if (this.usedBoost && !this.knowsFill && !f.boosting) { if (skim && step > 0) this.gained += step * dt; if (this.gained > 0.35) this.knowsFill = true; }
    if (f.spills !== this.spills) { if (f.spills > this.spills) this.spilled = 1.8; this.spills = f.spills; } else if (this.spilled > 0) this.spilled -= dt;
    this.sayWhere(dt);
    const speed = Math.round(f.speed * 3.6); if (speed !== s.speed) { s.speed = speed; this.knots.textContent = speed; }
    if (Math.abs(f.boost - s.boost) > 0.0015) { s.boost = f.boost; this.fill.style.transform = 'scaleX(' + f.boost.toFixed(4) + ')'; }
    if (Math.abs(this.rate - s.rate) > 0.02) { s.rate = this.rate; this.rule.style.setProperty('--rate', this.rate.toFixed(2)); }
    if (this.rate > 0.03 && !this.calm.matches) { this.flow = (this.flow + dt * (20 + 130 * this.rate)) % 40; this.stream.style.transform = 'translateX(' + (this.flow - 40).toFixed(1) + 'px)'; }
    if (this.burning !== f.boosting) { this.burning = f.boosting; this.rule.classList.toggle('burning', f.boosting); }
    const t = this.ctx.input.touch, held = !!t?.active;   // the stick that appears under a thumb
    if (held === this.stick.hidden) { this.stick.hidden = !held; this.boxAge = 0; }
    if (held) { this.stick.style.transform = 'translate(' + t.ox.toFixed(1) + 'px,' + t.oy.toFixed(1) + 'px)'; this.thumb.style.transform = 'translate(' + (t.tx - t.ox).toFixed(1) + 'px,' + (t.ty - t.oy).toFixed(1) + 'px)'; }
    const auto = this.ctx.autoplay; this.teach(dt, t, held, auto);
    const low = f.boost < LOW && !f.boosting; if (low !== this.low) { this.low = low; this.rule.classList.toggle('low', low); if (low) this.emptied = STAND; } else if (this.emptied > 0 && !auto) this.emptied -= dt;
    const over = f.skimKind === 'cloud' ? f.skim : Infinity;   // metres over the tops, when they are what is nearest
    if (low && !auto && this.ctx.input.state.boost) this.denied = 2.5; else if (this.denied > 0) this.denied -= dt; // held on an empty bar: say why nothing happens, long enough to be read
    // What fills it now, in the flight's own word: 'wake' or the hide itself is the creature's doing, and the line must not send the player away from it.
    const kind = f.gainKind, byIt = !!kind && kind !== 'cloud' && kind !== 'air' && f.gain > 0.02, near = f.hide < WAKE_FAR, sunk = f.body?.depth > 6;
    if (byIt && !f.boosting && !auto && this.wakeTold < TOLD) this.wakeTold += dt;
    const ask = this.denied > 0 || (this.usedBoost && !this.knowsFill && low && (this.emptied > 0 || over < TRYING));
    const word = f.boosting ? '' : this.spilled > 0 && !auto ? 'Too hard, boost spilled' : f.boost > 0.985 ? 'Boost full' : byIt && !auto && (low || this.wakeTold < TOLD) ? BY_IT : (skim || byIt) && this.rate > SKIMMED ? 'Filling' : auto ? '' : ask ? (sunk ? IN_CLOUD : near ? (byIt ? BY_IT : GO_TO_IT) : over < PAYS ? DAB : over < TRYING ? LOWER : REFILL) : this.usedBoost || !this.where.hidden ? '' : this.hint(); // how to boost stays until it has been done once
    if (word !== s.word) { s.word = word; if (word) this.word.textContent = word; this.word.classList.toggle('on', !!word); }
    this.point(dt, auto);
  }

  // ---- where the creature is ----
  // An arrow at the edge of the picture while the creature is out of it, a ring over the place while cloud hides it, nothing while it is in plain view.
  // And beside the glider an arc on the side of the nearest hide or fin, from CLOSE metres in. Both are worked out from the spine and the camera.
  buildLead() {
    this.leadText = el('span'); this.lead = el('div', { id: 'lead', hidden: true, ariaHidden: 'true' }, el('i'), this.leadText);
    this.nearText = el('span'); this.near = el('div', { id: 'near', hidden: true, ariaHidden: 'true' }, el('i'), this.nearText);
    document.body.append(this.lead, this.near);
    this.P = new Vector3(); this.G = new Vector3(); this.T = new Vector3(); this.view = new Matrix4(); this.boxes = new Float32Array(36); this.boxN = 0; this.boxAge = 0;
    this.led = { x: NaN, y: NaN, a: NaN, text: '', spot: null, way: '', size: 0, urgent: false, edge: '' }; this.sight = 0; this.urge = 0; this.turned = -1; this.wakeTold = 0;
    this.edge = el('div', { id: 'edge', hidden: true, ariaHidden: 'true' }); document.body.append(this.edge); this.neared = { x: NaN, y: NaN, a: NaN, text: '', tone: '', dim: -1 };
  }
  // What the arrow must keep off: read twice a second, never in between.
  fences() {
    const B = this.boxes; let n = 0; const put = e => { if (!e || n >= 8) return; const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return; B[n * 4] = r.left; B[n * 4 + 1] = r.top; B[n * 4 + 2] = r.right; B[n * 4 + 3] = r.bottom; n++; };
    put(this.hud); { const w = this.word, r = w.getBoundingClientRect(); if (n < 8 && r.width > 2) { B[n * 4] = r.left; B[n * 4 + 1] = r.top; B[n * 4 + 2] = r.left + Math.max(w.scrollWidth, r.width); B[n * 4 + 3] = r.top + Math.max(w.scrollHeight, r.height); n++; } }   // the words under the bar may be longer than the bar, shown or not
    if (this.note.classList.contains('on')) put(this.note); put(this.stop); put(this.numbers); put(this.where.children[0]); put(this.where.children[1]); if (!this.stick.hidden) put(this.stick); this.boxN = n;
  }
  // The free place nearest to (px, py) for something that takes hw to each side, hu up and hd down: first along one way, then along the other.
  // Left in fx, fy; true if none was found.
  free(px, py, hw, hu, hd, upDown, both, mx, my, W, H) {
    const B = this.boxes, x0 = px, y0 = py; let hit = false;
    for (let pass = 0; pass < (both ? 6 : 3); pass++) { const along = upDown === pass < 3; hit = false; if (pass === 3) { px = x0; py = y0; }
      for (let j = 0; j <= this.boxN; j++) { const l = B[j * 4] - hw, t = B[j * 4 + 1] - hd, r = B[j * 4 + 2] + hw, b = B[j * 4 + 3] + hu; if (px <= l || px >= r || py <= t || py >= b) continue; hit = true;
        if (along) { const up = t >= my, down = b <= H - my; py = up && (!down || py - t < b - py) ? t : down ? b : py; } else { const left = l >= mx, right = r <= W - mx; px = left && (!right || px - l < r - px) ? l : right ? r : px; } }
      if (!hit) break; }
    this.fx = px; this.fy = py; return hit;
  }
  point(dt, auto) {
    const x = this.ctx, f = x.flight, c = x.creature, sp = c.spine, d = x.director, cam = x.camera, P = this.P, G = this.G, W = innerWidth, H = innerHeight, L = this.led, N = this.neared;
    if (auto || !sp) { if (!this.lead.hidden) this.lead.hidden = true; if (!this.edge.hidden) this.edge.hidden = true; if (!this.near.hidden) this.near.hidden = true; return; }
    if ((this.boxAge -= dt) <= 0) { this.boxAge = 0.5; this.fences(); }
    cam.updateMatrixWorld(); this.view.copy(cam.matrixWorld).invert(); const e = cam.projectionMatrix.elements;
    // Where: the place the called leap will break the cloud, once the animal has settled on one; else the highest of nine places along the body.
    const m = c.motion, called = d.since >= 0 && !m?.pending && m?.arch && d.rising() === d.rising(); let tx, ty, tz, hid = true, ring = 0;
    if (called) { const k = Math.round(m.arch.E) & (m.px.length - 1); tx = m.px[k]; tz = m.pz[k]; ty = Math.min(x.env.cloudHeight(tx, tz) || 0, 140); }
    else {
      // Nine places along the body. One of them in the picture, clear of the deck and of towers: the animal is in plain view and needs no mark.
      // Else the mark goes to the nearest place that is in the open, and if all are under, to the highest.
      let best = -1e9, at = 0.02, open = 1e9, seen = false, sAt = 0, sz = 1, tall = 0; for (let i = 0; i < 9; i++) {
        const s = 0.02 + i * 0.11, y = sp._row(s, 0, 1); P.set(sp._row(s, 0, 0), y, sp._row(s, 0, 2)); const deck = Math.min(x.env.cloudHeight(P.x, P.z) || 0, 140), clear = y > deck + 25; if (clear && y - deck > tall) tall = y - deck; if (seen) continue; const r = P.distanceTo(f.pos);   // the deck, not a tower beside the body, as the director reads it
        if (clear ? r < open : open === 1e9 && y > best) { at = s; best = y; if (clear) open = r; }
        if (clear && !(x.env.blocked?.(cam.position, P) > 0.7)) { P.applyMatrix4(this.view); seen = P.z < -1 && Math.abs(P.x * e[0]) < 0.9 * -P.z && Math.abs(P.y * e[5]) < 0.84 * -P.z; sAt = s; sz = -P.z; }
      }
      // In view, but small (the head leaving the cloud on a phone is 45 px of dark on dark): a ring round it for its first seconds in the open.
      this.sight = seen ? this.sight + dt : 0; ring = seen && f.hide >= CLOSE && this.sight < FRESH ? Math.max(GIRTH, tall) * e[5] * H / 2 / sz : 0; if (ring >= SMALL) ring = 0; this.ringZ = sz;
      if (!ring && (seen || f.hide < CLOSE)) { this.hush(L); return this.beside(c, f, e, W, H); }
      if (ring) { tx = sp._row(sAt, 0, 0); ty = sp._row(sAt, 0, 1); tz = sp._row(sAt, 0, 2); hid = false; }
      else { tx = sp._row(at, 0, 0); tz = sp._row(at, 0, 2); hid = open === 1e9; ty = hid ? Math.min(x.env.cloudHeight(tx, tz) || 0, 140) : best; }
    }
    // The place may change from one stretch of the body to another, or to where the leap is laid: the mark glides there, it does not jump.
    const T = this.T; if (this.lead.hidden) T.set(tx, ty, tz); else { const g = 1 - Math.exp(-dt * 5); T.x += (tx - T.x) * g; T.y += (ty - T.y) * g; T.z += (tz - T.z) * g; }
    P.copy(T); const far = P.distanceTo(f.pos); if (!hid && !ring && x.env.blocked?.(cam.position, P) > 0.7) hid = true; P.applyMatrix4(this.view);
    let nx, ny, out = true; if (P.z < -1) { nx = P.x * e[0] / -P.z; ny = P.y * e[5] / -P.z; out = Math.abs(nx) > 0.9 || Math.abs(ny) > 0.84; } else { const l = Math.hypot(P.x, P.y); nx = l > 1 ? P.x / l * 9 : 0; ny = l > 1 ? P.y / l * 9 : -9; }
    // Out of the picture while it is in the open or its leap is called: the mark must turn the player, not only tell. Larger, with the way to turn in words,
    // and a glow down that edge. It holds a second after cloud passes between, so it does not flicker.
    if (out && d.since >= 0 && (called || !hid)) this.urge = 1; else if (this.urge > 0) this.urge -= dt; const urgent = out && this.urge > 0;
    const show = out || hid || ring > 0; if (!show) this.hush(L);
    if (show) {
      const dx = nx * W / 2, dy = -ny * H / 2, mx = Math.min(Math.max(0.05 * W, 40), 96), my = Math.min(Math.max(0.08 * H, 40), 96);
      const k = out ? Math.min((W / 2 - mx) / Math.max(Math.abs(dx), 1e-3), (H / 2 - my) / Math.max(Math.abs(dy), 1e-3)) : 1, side = (W / 2 - mx) / Math.max(Math.abs(dx), 1e-3) < (H / 2 - my) / Math.max(Math.abs(dy), 1e-3);
      let px = W / 2 + dx * k, py = H / 2 + dy * k; if (!out) { px = Math.min(Math.max(px, 88), W - 88); py = Math.min(Math.max(py, 40), H - 64); }
      // Off the readout, the notice, the buttons. A ring moves up or down a little; one that cannot stand near its place becomes an arrow
      // beside whatever covers the place, pointing at it.
      { const B = this.boxes, n = this.boxN * 4, G = this.G.copy(f.pos).applyMatrix4(this.view), z = Math.min(G.z, -1), gx = W / 2 + G.x * e[0] / -z * W / 2, gy = H / 2 - G.y * e[5] / -z * H / 2; B[n] = gx - 0.08 * W; B[n + 1] = gy - 0.035 * W; B[n + 2] = gx + 0.08 * W; B[n + 3] = gy + 0.035 * W; }   // the glider itself, after the eight of the page
      const x0 = px, y0 = py, wide = urgent ? 150 : 104; let spot = !out;
      if (spot) { const shut = this.free(px, py, 96, 26, 58, true, false, mx, my, W, H); if (shut || Math.abs(this.fy - y0) > 70) spot = false; else py = this.fy; }
      if (!spot && this.free(x0, y0, side ? wide : 44, side ? 28 : 60, side ? 28 : 60, side, true, mx, my, W, H)) { this.hush(L); return this.beside(c, f, e, W, H); }   // no room on a small screen full of other things: none, rather than one lying on them
      if (!spot) { px = this.fx; py = this.fy; }
      const a = out ? Math.atan2(dy, dx) : spot ? 0 : Math.atan2(y0 - py, x0 - px), text = Math.round(far / 10) * 10 + ' m', turn = Math.abs(dx) * H < Math.abs(dy) * W * 0.6 ? '' : dx > 0 ? 'right' : 'left', way = spot ? (ring ? 'in the open' : called ? 'rising here' : 'under the cloud') : '', lone = spot && ring ? Math.round(Math.max(Math.min(ring, GIRTH * e[5] * H / 2 / (this.ringZ || 1)) * 1.3, 44)) : 0;
      if (lone !== L.size && !(lone && L.size && Math.abs(lone - L.size) < 3)) { L.size = lone; this.lead.classList.toggle('open', !!lone); if (lone) this.lead.style.setProperty('--s', lone + 'px'); else this.lead.style.removeProperty('--s'); }
      const loud = urgent && !spot, edge = loud ? turn : ''; if (loud !== L.urgent) { L.urgent = loud; this.lead.classList.toggle('urgent', loud); }
      if (edge !== L.edge) { L.edge = edge; this.edge.hidden = !edge; if (edge) this.edge.className = edge; }
      if (loud && turn && this.turned !== d.since && this.noteLeft <= 0) { this.turned = d.since; this.say('It is out in the open on your ' + turn + '. Turn to see it.', 6); }
      if (this.lead.hidden) this.lead.hidden = false;
      if (L.x !== L.x || Math.abs(px - L.x) + Math.abs(py - L.y) > 20) { L.x = px; L.y = py; } else { const g = 1 - Math.exp(-dt * 14); L.x += (px - L.x) * g; L.y += (py - L.y) * g; }
      this.lead.style.transform = 'translate(' + L.x.toFixed(1) + 'px,' + L.y.toFixed(1) + 'px)';
      if (spot !== L.spot) { L.spot = spot; this.lead.classList.toggle('spot', spot); L.a = NaN; }
      if (!spot && !(Math.abs(a - L.a) < 0.01)) { L.a = a; const s = this.lead.style; s.setProperty('--a', a.toFixed(3) + 'rad'); s.setProperty('--lx', (-Math.cos(a)).toFixed(3)); s.setProperty('--ly', (-Math.sin(a)).toFixed(3)); }
      const said = (L.urgent ? turn : '') + way; if (text !== L.text || said !== L.way) { L.text = text; L.way = said; this.leadText.textContent = way ? text + ', ' + way : L.urgent && turn ? 'Turn ' + turn + ', ' + text : text; }
    }
    if (!this.told && !this.lead.hidden && x.time > 3 && d.since < 0 && this.noteLeft <= 0) { this.told = true; this.say(HINTED, 7); }
    this.beside(c, f, e, W, H);
  }
  // The mark away, and with it the glow at the edge.
  hush(L) { if (!this.lead.hidden) { this.lead.hidden = true; L.x = NaN; } if (L.edge) { L.edge = ''; this.edge.hidden = true; } }
  // Danger: the hide and the fins are solid. The flight knows the nearest place on them; without its word the creature is asked.
  beside(c, f, e, W, H) {
    const P = this.P, G = this.G, N = this.neared, gap = f.hide, on = gap < CLOSE; if (on === this.near.hidden) { this.near.hidden = !on; N.x = NaN; } if (!on) return;
    if (!this.warned) { this.warned = true; this.say(HIT, 7); }
    const n = f.body?.hide?.normal || c.project(f.pos).normal; G.copy(f.pos).applyMatrix4(this.view); P.copy(f.pos).addScaledVector(n, -Math.max(gap, 1)).applyMatrix4(this.view);
    const a = Math.atan2(-(P.y - G.y), P.x - G.x), gz = Math.min(G.z, -1), gx = W / 2 + G.x * e[0] / -gz * W / 2, gy = H / 2 - G.y * e[5] / -gz * H / 2;
    const tone = gap < HOT ? 'hot' : gap < PAID ? 'paid' : '', dim = Math.round(Math.min(1, (CLOSE - gap) / (CLOSE - PAID)) * 20), text = Math.max(0, Math.round(gap)) + ' m';
    if (!(Math.abs(gx - N.x) + Math.abs(gy - N.y) < 0.3)) { N.x = gx; N.y = gy; this.near.style.transform = 'translate(' + gx.toFixed(1) + 'px,' + gy.toFixed(1) + 'px)'; }
    if (!(Math.abs(a - N.a) < 0.01)) { N.a = a; const s = this.near.style; s.setProperty('--a', a.toFixed(3) + 'rad'); s.setProperty('--lx', Math.cos(a).toFixed(3)); s.setProperty('--ly', Math.sin(a).toFixed(3)); }
    if (tone !== N.tone) { N.tone = tone; this.near.className = tone; } if (dim !== N.dim) { N.dim = dim; this.near.style.opacity = (0.35 + 0.65 * dim / 20).toFixed(2); } if (text !== N.text) { N.text = text; this.nearText.textContent = text; }
  }

  // A touch is not yet steering: the first circle goes for good once the stick has been held over for half a second in all. While a thumb is
  // down the stick itself is there instead.
  teach(dt, t, held, auto) {
    if (this.whereLeft <= 0) return; if (!auto) this.whereLeft -= dt; if (held && Math.abs(t.x) + Math.abs(t.y) > 0.25) this.steered += dt;
    const [a, b] = this.where.children, known = this.steered > 0.5; if (this.hands() !== 'touch' || (known && this.usedBoost)) this.whereLeft = 0;
    const off = this.whereLeft <= 0 || auto; if (this.where.hidden !== off) this.where.hidden = off;
    if (a.hidden !== (known || held)) a.hidden = known || held; if (b.hidden !== this.usedBoost) b.hidden = this.usedBoost;
  }

  // The leap is called: one line says where to look, and goes when the nose is out, or after a while if the nose stays in a tower.
  // The words follow the player's own turning.
  sayWhere(dt) {
    const d = this.ctx.director; if (this.ctx.autoplay || d.since < 0) { if (this.cue) { this.cue = 0; this.say(''); } return; } if (this.cued === d.since) return;
    if (this.ctx.creature.motion?.pending) { if (this.cue) { this.cue = 0; this.say(''); } return; } // it is still trying places for its leap: a side named now is often the wrong one
    const a = d.rising(); if (a !== a || this.ctx.time - d.since > 12) { this.cued = d.since; this.cue = 0; this.say(''); return; } if ((this.cue -= dt) > 0) return; this.cue = 0.8;
    const b = Math.abs(a), text = b < 0.30 ? 'It is rising ahead of you' : b > 2.1 ? 'It is rising behind you' : a > 0 ? 'It is rising on your left' : 'It is rising on your right'; if (this.note.textContent !== text) this.say(text, 9); else this.noteLeft = 9;
  }

  // ---- numbers ----
  buildNumbers() {
    this.cells = {}; const dl = el('dl');
    for (const [k, name] of [['fps', 'Frame rate'], ['ms', 'Frame time'], ['speed', 'Speed'], ['alt', 'Altitude'], ['pos', 'Position'], ['far', 'To the creature'], ['phase', 'Phase'], ['auto', 'Autopilot']]) dl.append(el('dt', { textContent: name }), this.cells[k] = el('dd'));
    this.numbers = el('aside', { id: 'numbers', hidden: true, ariaLabel: 'Numbers' }, dl, el('p', { className: 'keys', textContent: 'Keys 1 to 6 jump ahead, O autopilot, F closes this.' }));
    document.body.append(this.numbers);
  }
  showNumbers(on) { this.boxAge = 0; this.numbers.hidden = !on; document.body.classList.toggle('figs', on); this.slow = 0; if (on) this.writeNumbers(); }
  writeNumbers() {
    const c = this.cells, x = this.ctx, f = x.flight, p = f.pos, r = Math.round; let sum = 0, n = 0, worst = 0;
    for (const m of this.frames) if (m) { sum += m; n++; if (m > worst) worst = m; }
    const set = (k, v) => { if (c[k].textContent !== v) c[k].textContent = v; }, mean = n ? sum / n : 0; let far = NaN;
    try { far = x.creature.project(p).distance; } catch { /* not in the world yet */ }
    set('fps', mean ? String(r(1000 / mean)) : '-'); set('ms', mean ? mean.toFixed(1) + ' ms, peak ' + worst.toFixed(1) : '-'); set('speed', r(f.speed * 3.6) + ' km/h'); set('alt', r(p.y) + ' m');
    set('pos', r(p.x) + ', ' + r(p.y) + ', ' + r(p.z)); set('far', Number.isFinite(far) ? r(far) + ' m' : '-'); set('phase', (PHASE[x.director.phase] || x.director.phase) + ', ' + x.time.toFixed(1) + ' s'); set('auto', x.autoplay ? 'On' : 'Off');
  }

  // ---- pause ----
  buildPause() {
    const s = this.ctx.settings, g = this.ctx.game; let id = 0;
    const change = (k, v) => { s[k] = v; saveSettings(s); if (k === 'sound') this.applySound(); if (k === 'quality') syncQuality(); const e = new Event('settings'); e.key = k; this.ctx.events.dispatchEvent(e); };
    const box = (on, fn) => { const b = el('input', { type: 'checkbox', id: 'set' + ++id, checked: on }); b.setAttribute('role', 'switch'); b.addEventListener('change', () => fn(b.checked)); return b; };
    const line = (label, b) => el('label', { className: 'row', htmlFor: b.id }, el('span', { textContent: label }), b), toggle = (k, label) => line(label, box(s[k], v => change(k, v)));
    this.figures = box(false, v => this.showNumbers(v));
    const pct = el('output'), range = el('input', { type: 'range', min: 50, max: 150, step: 10, id: 'set' + ++id }); range.value = s.sensitivity * 100;
    const show = () => { pct.textContent = range.value + '%'; range.style.setProperty('--at', (range.value - 50) / 100); }; show();
    range.addEventListener('input', () => { show(); change('sensitivity', range.value / 100); });
    const levels = [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']].map(([v, t]) => {
      const r = el('input', { type: 'radio', name: 'quality', value: v, checked: v === s.quality }); r.addEventListener('change', () => change('quality', v)); return el('label', {}, r, el('span', { textContent: t }));
    });
    const reload = el('button', { type: 'button', className: 'quiet', textContent: 'Reload now' }); reload.addEventListener('click', () => location.reload());
    const later = el('p', { className: 'later', hidden: true }, el('span', { textContent: 'The new quality starts when the page reloads.' }), reload);
    const syncQuality = () => { later.hidden = this.ctx.liveQuality || s.quality === this.builtQuality; };
    const button = (text, cls, fn) => { const b = el('button', { type: 'button', className: cls, textContent: text }); b.addEventListener('click', fn); return b; };
    this.resume = button('Resume', 'plate', e => { this.leave(); this.grab(e); }); this.again = button('Restart', 'quiet', e => { this.restart(); this.grab(e); });
    this.full = button('Full screen', 'quiet', () => this.toggleFull()); this.full.hidden = !document.fullscreenEnabled;
    this.pause = el('dialog', { id: 'pause' }, el('div', { className: 'sheet' },
      this.head = el('h2', { id: 'pausehead' }),
      el('div', { className: 'acts' }, this.resume, this.again, this.full),
      el('div', { className: 'rows' }, toggle('sound', 'Sound'),
        el('div', { className: 'row tall' }, el('label', { textContent: 'Steering sensitivity', htmlFor: range.id }), pct, range),
        toggle('invertY', 'Invert up and down'), toggle('reducedShake', 'Reduce camera shake'),
        el('fieldset', { className: 'row' }, el('legend', { textContent: 'Picture quality' }), el('div', { className: 'pick' }, ...levels)), later, line('Show numbers', this.figures)),
      this.help = el('dl', { className: 'steer' })));
    this.pause.setAttribute('aria-labelledby', 'pausehead');
    this.pause.addEventListener('cancel', e => { e.preventDefault(); this.leave(); });
    // Keys pressed in the panel belong to the panel: the flight controls would swallow the arrows and the space bar.
    this.pause.addEventListener('keydown', e => { e.stopPropagation(); if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return; if (e.code === 'KeyP') this.leave(); else if (e.code === 'KeyR') this.restart(); });
    document.body.append(this.pause);
    // A short screen cuts the sheet: a fade and an arrow at its foot for as long as more is below.
    const sheet = this.pause.firstChild, more = () => sheet.classList.toggle('more', sheet.scrollTop + sheet.clientHeight < sheet.scrollHeight - 12); sheet.addEventListener('scroll', more, { passive: true }); addEventListener('resize', more); this.more = more; addEventListener('resize', () => { this.boxAge = 0; });
  }
  // The same panel serves the title, where the flight behind it goes on, and the pause, where nothing else runs.
  showPanel() {
    if (this.pause.open) return; const on = this.ctx.game.paused; if (document.pointerLockElement) document.exitPointerLock();
    this.head.textContent = on ? 'Paused' : 'Settings'; this.resume.textContent = on ? 'Resume' : 'Close'; this.again.hidden = !on; this.figures.checked = !this.numbers.hidden;
    this.shown = ''; this.writeControls(); this.pad.clear(); document.body.classList.add('panel'); this.pause.showModal(); this.resume.focus(); this.more();
    const watch = () => { if (this.pause.open) { this.pad.poll(false); requestAnimationFrame(watch); } }; requestAnimationFrame(watch);
  }
  hidePanel() { if (!this.pause.open) return; this.pause.close(); document.body.classList.remove('panel'); this.pad.clear(); document.activeElement?.blur?.(); }
  leave() { if (this.ctx.game.paused) this.ctx.game.pause(false); else this.hidePanel(); }
  onPause(on) {
    document.body.classList.toggle('paused', on);
    if (on) this.showPanel(); else this.hidePanel();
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
    if (c === 'F3' || c === 'KeyF') { e.preventDefault(); this.showNumbers(this.numbers.hidden); return; }
    if (/^(Digit|Numpad)[1-6]$/.test(c)) return this.jump(+c.slice(-1) - 1);
    if (!g.started) { if (/^(Enter|NumpadEnter|Space)$/.test(c) && !document.activeElement?.closest('button:not(#go)')) { e.preventDefault(); this.ctx.input.use('keys'); this.begin(); } return; }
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
