// Drives the running game with real mouse, key and touch events. From the root: node src/input/input.test.mjs [name filter]
import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { open } from '../../tools/browser.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), only = process.argv[2];
let failed = 0; const ok = (c, what, got = '') => { if (!c) failed++; console.log(`${c ? '  ok  ' : '  FAIL'} ${what}${got === '' ? '' : '  ' + JSON.stringify(got)}`); };
const near = (a, b, e) => Math.abs(a - b) <= e, r3 = v => Math.round(v * 1000) / 1000;

async function session(o = {}) {
  const s = await open({ root, size: '800x450', ...o }), { page } = s; let f = page;
  if (o.sandbox) { // a page that forbids the lock for real
    await page.route('**/wrap.html', r => r.fulfill({ contentType: 'text/html', body: '<body style="margin:0"><iframe sandbox="allow-scripts allow-same-origin" src="/?test=1" style="border:0;position:fixed;inset:0;width:100vw;height:100vh"></iframe>' }));
    await page.goto(new URL('/wrap.html', page.url()).href); f = await (await page.waitForSelector('iframe')).contentFrame(); await f.waitForFunction('window.SH && SH.isReady');
  }
  const g = {
    ...s, page, js: c => f.evaluate(c), wait: ms => page.waitForTimeout(ms),
    state: () => f.evaluate(() => ({ ...SH.ctx.input.state })),
    // Simulation only, at a given display rate; drawing changes nothing here.
    fly: (sec, hz = 60) => f.evaluate(([sec, hz]) => { const n = Math.round(sec * hz); for (let i = 0; i < n; i++) { const dt = 1 / hz, k = Math.max(1, Math.ceil(dt * 120 - 1e-6)); for (let j = 0; j < k; j++) { SH.ctx.input.step(dt / k); if (SH.ctx.autoplay) SH.ctx.autopilot.step(dt / k); } } return { ...SH.ctx.input.state }; }, [sec, hz]),
    start: async (x = 400, y = 225) => { await page.mouse.move(x, y); await page.mouse.click(x, y); await page.waitForTimeout(250); },
    refuse: () => f.evaluate(() => { SH.ctx.input.view.requestPointerLock = () => { window.asked = (window.asked || 0) + 1; return Promise.reject(new DOMException('no', 'NotAllowedError')); }; }),
    locked: () => f.evaluate(() => !!document.pointerLockElement),
    away: () => f.evaluate(() => dispatchEvent(new Event('blur'))),
  };
  return g;
}
const tests = {
  async title(g) {
    const { page } = g; await g.refuse(); await g.js('SH.ctx.autoplay = true; SH.ctx.autopilot.reset()');
    const calm = await g.fly(0.5); await g.js('SH.ctx.autopilot.reset()'); // the autopilot eases its own stick, so only the same half second from the same start compares
    await page.mouse.move(790, 20); await page.keyboard.down('KeyD'); await page.keyboard.down('KeyE');
    const s = await g.fly(0.5); ok(near(s.x, calm.x, 1e-9) && near(s.y, calm.y, 1e-9) && !s.boost && !s.tether, 'title: firm input leaves the autopilot alone', s);
    await page.keyboard.up('KeyD'); await page.keyboard.up('KeyE'); await g.js('SH.ctx.autoplay = false'); await page.keyboard.down('KeyA'); ok((await g.fly(0.4)).x === 0, 'title: nothing before start'); await page.keyboard.up('KeyA');
    await page.keyboard.down('Space'); ok(await g.js('SH.ctx.game.started'), 'title: Space starts'); await page.keyboard.down('Space'); // auto-repeat
    ok(!(await g.fly(0.3)).boost, 'the key that starts does not boost'); await page.keyboard.up('Space'); await page.keyboard.down('Space'); ok((await g.fly(0.05)).boost, 'pressed again it does'); await page.keyboard.up('Space');
  },
  async locked(g) {
    const { page } = g; await page.mouse.move(700, 60); await page.mouse.down(); await page.mouse.up(); await g.wait(250); ok(await g.locked(), 'lock granted by the starting click'); ok(!(await g.fly(0.2)).boost, 'the starting click does not boost');
    ok((await g.fly(0.3)).x === 0, 'off-centre start is neutral');
    await page.mouse.move(712, 60); let s = await g.fly(0.2); ok(s.x > 0.005 && s.x < 0.06, 'locked: 12 px is a nudge', s.x);
    await g.js('SH.ctx.input.reset()'); await page.mouse.move(552, 60); await page.mouse.move(392, 60); s = await g.fly(0.2); ok(s.x < -0.93, 'locked: 320 px is full stick', s.x);
    await page.mouse.move(520, 60); s = await g.fly(0.2); ok(s.x > -0.5 && s.x < -0.36, 'locked: 128 px back of 250 gives up half the stick, no more', s.x);
    await g.js('SH.ctx.input.reset()'); await page.mouse.move(520, 260); s = await g.fly(0.15); ok(s.y < -0.3 && s.x === 0, 'locked: down dives, no cross-talk', s); { const y = s.y; s = await g.fly(4); ok(s.y === y, 'locked: the stick stays where the hand put it', [y, s.y]); }
    await page.mouse.down({ button: 'right' }); s = await g.fly(0.05); ok(s.tether && !s.boost, 'right button: tether'); await page.mouse.down(); s = await g.fly(0.05); ok(s.tether && s.boost, 'both buttons'); await page.mouse.up({ button: 'right' }); await g.fly(0.1); s = await g.state(); ok(!s.tether && s.boost, 'right released, left still held'); await page.mouse.up(); await g.fly(0.1); ok(!(await g.state()).boost, 'left released');
    await page.mouse.move(700, 260); await g.js('SH.ctx.input.reset()'); await page.mouse.move(560, 260); await g.fly(0.2); s = await g.state(); for (let i = 0; i < 50; i++) { await page.mouse.move(560 + i % 2, 260); await g.fly(0.1); } ok(s.x < -0.3 && Math.abs((await g.state()).x - s.x) < 0.03, 'locked: a trembling hand keeps its turn', [s.x, (await g.state()).x]);
    // The browser takes the lock away mid-turn, as Escape does.
    await page.mouse.move(700, 260); await page.mouse.move(790, 260); await g.fly(0.2); await g.js('window.lost = 0; SH.ctx.events.addEventListener("lockloss", () => lost++); document.exitPointerLock()'); await g.wait(150);
    ok(await g.js('lost') === 1 && await g.js('SH.ctx.game.paused') && await g.js('!!document.querySelector("dialog[open]")'), 'lock lost: the game pauses at once and the panel is up');
    await page.click('dialog .plate'); await g.js('SH.run(false)'); s = await g.fly(0.3); ok(s.x === 0 && !s.boost, 'Resume: wings level, no boost', s); await g.wait(1700); ok(await g.locked(), 'and the lock comes back by itself after the refusal time');
    await g.js('SH.ctx.game.pause(true)'); await g.wait(150); ok(!(await g.locked()), 'pause frees the pointer'); await page.mouse.move(100, 100); await g.js('SH.ctx.game.pause(false); SH.run(false)'); s = await g.fly(0.3); ok(s.x === 0 && s.y === 0, 'movement in the menu does not steer', s); await g.wait(150); ok(await g.locked(), 'resumed by a key: the lock comes back without a click');
  },
  async refused(g) {
    const { page } = g; await g.refuse(); await g.start(560, 330); ok(!(await g.locked()) && await g.js('asked') >= 1, 'lock refused');
    ok((await g.fly(0.5)).x === 0, 'refused: off-centre start is neutral');
    let bad = 0; for (let i = 0; i < 12; i++) { await page.mouse.move(560 - i * 6, 330); bad = Math.max(bad, (await g.fly(1 / 60)).x); } ok(bad === 0, 'refused: hand goes left, never steers right', bad);
    for (let i = 0; i < 2; i++) await page.mouse.move(i ? 400 : 200, i ? 225 : 100, { steps: 12 }); await page.mouse.move(406, 222, { steps: 3 }); let s = await g.fly(0.4); ok(s.x === 0 && s.y === 0, 'refused: dead zone', s);
    await page.mouse.move(445, 225, { steps: 3 }); s = await g.fly(0.4); ok(s.x > 0.03 && s.x < 0.2, 'refused: 45 px is gentle', s.x);
    await page.mouse.move(600, 225, { steps: 6 }); s = await g.fly(0.4); ok(s.x > 0.9, 'refused: 200 px is full stick', s.x); s = await g.fly(3); ok(s.x > 0.9, 'refused: holds while the pointer stays', s.x);
    await page.mouse.move(400, 60, { steps: 6 }); s = await g.fly(0.4); ok(s.y > 0.6 && Math.abs(s.x) < 0.15, 'refused: up climbs', s);
    await page.keyboard.down('ArrowLeft'); s = await g.fly(0.6); ok(s.x < -0.9 && Math.abs(s.y) < 0.02, 'keys take over from a resting pointer', s); await page.keyboard.up('ArrowLeft'); s = await g.fly(0.6); ok(s.x === 0 && s.y === 0, 'and it stays level after', s);
    for (let i = 0; i < 6; i++) { await page.mouse.click(400, 225); await g.wait(120); } ok(await g.js('asked') <= 3, 'refused: does not keep asking', await g.js('asked'));
    await page.mouse.move(700, 225, { steps: 6 }); await g.fly(0.3); await g.js('document.documentElement.dispatchEvent(new PointerEvent("pointerleave"))'); const a = (await g.fly(0.8)).x, b = (await g.fly(1.2)).x; ok(a > 0.8 && b === 0, 'pointer left the window: holds, then levels', [a, b]);
    await g.js('document.documentElement.dispatchEvent(new PointerEvent("pointerenter", { clientX: 30, clientY: 200 }))'); await page.mouse.move(34, 200); s = await g.fly(0.3); ok(Math.abs(s.x) < 0.05, 'and coming back on the other side does not jerk', s.x);
  },
  async sandbox(g) { // no lock allowed by the page around the game
    const { page } = g; await g.start(); ok(!(await g.locked()), 'sandboxed: no lock'); await page.mouse.move(600, 100, { steps: 8 }); const s = await g.fly(0.4); ok(s.x > 0.6 && s.y > 0.3, 'sandboxed: still steers', s);
    await page.keyboard.down('KeyA'); ok((await g.fly(0.6)).x < -0.9, 'sandboxed: keys reach the frame'); await page.keyboard.up('KeyA'); g.errors.splice(0, g.errors.length, ...g.errors.filter(e => !/pointer lock/i.test(e)));
  },
  async letgo(g) {
    const { page } = g, held = async () => { await page.keyboard.down('KeyD'); await page.keyboard.down('ShiftLeft'); await page.mouse.down({ button: 'right' }); return g.fly(0.5); };
    const free = async () => { await page.keyboard.up('KeyD'); await page.keyboard.up('ShiftLeft'); await page.mouse.up({ button: 'right' }); await g.fly(0.5); };
    await g.refuse(); await g.start(); let s = await held(); ok(s.x > 0.95 && s.boost && s.tether, 'held', s);
    await g.away(); s = await g.fly(0.5); ok(s.x === 0 && !s.boost && !s.tether, 'blur lets go of everything', s); await page.mouse.move(420, 240); s = await g.fly(0.3); ok(!s.boost && !s.tether, 'and movement does not bring it back'); await free();
    await held(); await g.js(`Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden`); s = await g.fly(0.5); ok(s.x === 0 && !s.boost, 'hidden tab lets go'); await free();
    // A real change of tab, with the key let go over there.
    await held(); const tab = await page.context().newPage(); await tab.goto('about:blank'); await tab.bringToFront(); await tab.keyboard.up('KeyD'); await page.bringToFront(); await g.away(); s = await g.fly(0.5); ok(s.x === 0 && !s.boost, 'other tab and back'); await tab.close(); await free();
    await held(); await g.js('SH.ctx.game.pause(true)'); s = await g.state(); ok(s.x === 0 && !s.boost, 'pause: state is neutral at once'); await free(); await g.js('SH.ctx.game.pause(false); SH.run(false)'); s = await g.fly(0.4); ok(s.x === 0 && !s.boost && !s.tether, 'released in the menu: nothing sticks', s);
    await page.keyboard.down('ShiftLeft'); await g.js('SH.ctx.game.pause(true); SH.ctx.game.pause(false); SH.run(false)'); ok(!(await g.fly(0.2)).boost, 'boost held through a pause waits for a new press'); await page.keyboard.up('ShiftLeft');
    await page.keyboard.down('KeyA'); await page.keyboard.down('KeyD'); ok((await g.fly(0.5)).x > 0.95, 'opposite keys: newest wins'); await page.keyboard.up('KeyD'); ok((await g.fly(0.5)).x < -0.95, 'and the older one returns'); await page.keyboard.up('KeyA'); await g.fly(0.5);
    await page.keyboard.press('ShiftLeft'); ok((await g.fly(1 / 30, 30)).boost, 'a tap between two frames still boosts'); ok(!(await g.fly(0.2)).boost, 'briefly');
    await page.keyboard.down('KeyW'); await page.keyboard.down('Meta'); await page.keyboard.up('Meta'); ok((await g.fly(0.5)).y === 0, 'Command key does not leave a key stuck'); await page.keyboard.up('KeyW');
  },
  async page(g) {
    const { page } = g; await g.refuse(); await g.start();
    await g.js(`document.body.insertAdjacentHTML('beforeend', '<input id=t style="position:fixed;left:0;top:0;width:90px"><button id=b style="position:fixed;left:0;top:60px">B</button>'); b.onclick = () => window.clicked = (window.clicked || 0) + 1; document.body.style.height = '3000px'; document.documentElement.style.overflow = 'auto';
      window.stopped = {}; for (const n of ['contextmenu', 'wheel', 'keydown']) addEventListener(n, e => stopped[n] = e.defaultPrevented)`);
    await page.mouse.click(20, 10); await g.js('SH.ctx.input.reset()'); await page.keyboard.down('KeyD'); await page.keyboard.down('Space'); let s = await g.fly(0.4); ok(s.x === 0 && !s.boost, 'typing in a field does not fly'); await page.keyboard.up('KeyD'); await page.keyboard.up('Space'); await page.keyboard.type('was d'); ok(/was d/.test(await g.js('t.value')), 'and the field gets the text');
    await page.mouse.down(); ok(!(await g.fly(0.1)).boost, 'pressing a field does not boost'); await page.mouse.up();
    await page.mouse.click(8, 70); ok(await g.js('clicked') === 1, 'interface buttons still work'); await page.keyboard.press('Space'); ok(await g.js('clicked') === 1, 'Space in flight does not press the last button'); await g.fly(0.3);
    await page.mouse.move(400, 225); await page.mouse.wheel(0, 400); await page.keyboard.press('Space'); await page.keyboard.press('ArrowDown'); await g.wait(150); ok(await g.js('scrollY') === 0 && await g.js('stopped.wheel') && await g.js('stopped.keydown'), 'no scrolling');
    await page.mouse.click(400, 225, { button: 'right' }); ok(await g.js('stopped.contextmenu') === true, 'no context menu');
    await g.fly(1); await g.js('SH.ctx.settings = { sensitivity: 1, invertY: true }'); await page.keyboard.down('KeyW'); s = await g.fly(0.4); ok(s.y < -0.9, 'invert Y is read live', s.y); await page.keyboard.up('KeyW'); await g.fly(0.5);
    const at = async v => { await g.js(`SH.ctx.settings.sensitivity = ${v}`); return (await g.fly(0.4)).x; }; await page.mouse.move(460, 225, { steps: 4 }); const lo = await at(0.5), mid = await at(1), hi = await at(2); ok(lo < mid && mid < hi, 'sensitivity scales', [lo, mid, hi].map(r3));
    await page.keyboard.down('Escape'); await page.keyboard.up('Escape'); ok(await g.js('SH.ctx.game.paused') === true, 'Escape still reaches the interface');
  },
  async rates(g) { // the same hands at 30, 60 and 144 frames a second, compared every sixth of a second
    const { page } = g; await page.mouse.move(400, 225); await page.mouse.click(400, 225); await g.wait(250); ok(await g.locked(), 'rates: locked'); const all = {};
    for (const hz of [30, 60, 144]) {
      await g.js('SH.ctx.input.reset()'); const out = all[hz] = []; await page.mouse.move(400, 225); await g.js('SH.ctx.input.reset()'); let mx = 400;
      const plan = [() => page.keyboard.down('KeyD'), null, () => page.keyboard.up('KeyD'), () => page.keyboard.down('KeyS'), () => page.keyboard.down('ShiftLeft'), () => page.keyboard.up('KeyS'), () => page.keyboard.up('ShiftLeft'), null];
      for (const act of plan) { if (act) await act(); const s = await g.fly(1 / 6, hz); out.push(s.x, s.y, +s.boost); }
      const sweep = async v => { for (let i = 0; i < hz / 6; i++) { mx += v / hz; await page.mouse.move(mx, 225); await g.fly(1 / hz, hz); } out.push((await g.state()).x); }; // a hand moving steadily, one event a frame
      for (const v of [600, 600, 0, -900, 0, 0]) await sweep(v); for (let i = 0; i < 6; i++) out.push((await g.fly(1 / 6, hz)).x);
    }
    for (const hz of [30, 144]) { const d = all[hz].map((v, i) => Math.abs(v - all[60][i])); ok(Math.max(...d.slice(0, 24)) < 1e-9, `rates: keys at ${hz} Hz equal 60 Hz`, Math.max(...d.slice(0, 24))); ok(Math.max(...d.slice(24)) < 0.05, `rates: mouse sweep at ${hz} Hz follows 60 Hz`, r3(Math.max(...d.slice(24)))); }
    console.log('       sweep', all[60].slice(24).map(r3).join(' '));
  },
  async pad(g) {
    await g.refuse(); await g.js(`window.pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }; navigator.getGamepads = () => [null, pad]; dispatchEvent(new Event('gamepadconnected')); SH.run(true)`); await g.wait(300); await g.js('pad.buttons[0].pressed = true'); await g.wait(300); ok(!(await g.js('SH.ctx.game.started')), 'pad: A held does nothing yet'); await g.js('pad.buttons[0].pressed = false'); await g.wait(300); ok(await g.js('SH.ctx.game.started'), 'pad: A starts, let go'); await g.js('SH.run(false)'); ok(!(await g.fly(0.1)).boost, 'pad: without boosting');
    await g.js('pad.axes[0] = 0.1'); ok((await g.fly(0.3)).x === 0, 'pad: dead zone'); await g.js('pad.axes[0] = 1; pad.axes[1] = -0.5; pad.buttons[7].value = 0.6'); let s = await g.fly(0.4); ok(s.x > 0.8 && s.y > 0.1 && s.boost, 'pad: stick and trigger', s); ok(await g.js('SH.ctx.input.device') === 'pad', 'pad: named as the device');
    await g.js('SH.ctx.game.pause(true); SH.ctx.game.pause(false); SH.run(false)'); ok(!(await g.fly(0.3)).boost, 'pad: trigger held through a pause is masked'); await g.js('pad.buttons[7].value = 0'); await g.fly(0.1); await g.js('pad.buttons[7].value = 1'); ok((await g.fly(0.1)).boost, 'pad: pressed again');
    await g.js('pad.buttons[7].value = 0; SH.run(true)'); await g.wait(300); await g.js('pad.buttons[9].pressed = true'); await g.wait(300); ok(await g.js('SH.ctx.game.paused'), 'pad: Start pauses'); await g.js('pad.buttons[9].pressed = false'); await g.wait(300); await g.js('pad.buttons[1].pressed = true'); await g.wait(300); ok(!(await g.js('SH.ctx.game.paused')), 'pad: B resumes'); await g.js('SH.run(false)');
    await g.js('pad.connected = false; dispatchEvent(new Event("gamepaddisconnected"))'); s = await g.fly(0.5); ok(s.x === 0 && !s.boost, 'pad: unplugged mid-turn lets go', s);
  },
  async touch(g) {
    const { page } = g, cdp = await page.context().newCDPSession(page), t = (type, ...p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p.map(([x, y, id]) => ({ x, y, id })) });
    await page.touchscreen.tap(300, 200); ok(await g.js('SH.ctx.game.started'), 'touch: a tap starts'); let s = await g.fly(0.2); ok(!s.boost && s.x === 0, 'touch: that tap does nothing else', s);
    await t('touchStart', [150, 300, 1]); await t('touchMove', [200, 300, 1]); s = await g.fly(0.3); ok(s.x > 0.4 && !s.boost, 'touch: left thumb steers', s.x); await t('touchStart', [200, 300, 1], [650, 300, 2]); s = await g.fly(0.1); ok(s.boost && !s.tether && s.x > 0.4, 'touch: right thumb boosts', s);
    await t('touchStart', [200, 300, 1], [650, 300, 2], [700, 200, 3]); ok((await g.fly(0.1)).tether, 'touch: second right finger tethers'); await t('touchMove', [400, 300, 1], [650, 300, 2], [700, 200, 3]); await g.wait(60); await t('touchMove', [370, 300, 1], [650, 300, 2], [700, 200, 3]); await g.wait(60); s = await g.fly(0.3); ok(s.x < 0.5, 'touch: turning back is felt at once', s.x);
    await t('touchEnd'); s = await g.fly(0.4); ok(s.x === 0 && !s.boost && !s.tether && !(await g.locked()), 'touch: lifting lets go', s);
  },
};
const run = async ([name, f]) => { const g = await session({ sandbox: name === 'sandbox', mobile: name === 'touch' }); try { await f(g); } catch (e) { ok(false, name + ' threw: ' + e.stack.slice(0, 500)); } ok(!g.errors.length, name + ': no console errors', g.errors.length ? g.errors.slice(0, 3) : ''); await g.close(); };
for (const t of Object.entries(tests).filter(([n]) => !only || n.includes(only))) { console.log(t[0]); await run(t); }
console.log(failed ? failed + ' FAILED' : 'all passed'); process.exit(failed ? 1 : 0);
