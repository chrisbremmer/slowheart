// Drives the interface in the running game: the frame loop, the words for the player's hands, phones, and letters over bright cloud.
// From the root: node src/ui/ui.test.mjs [name filter]   SHOTS=folder also saves a picture of every layout.
import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { open } from '../../tools/browser.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), only = process.argv[2], SHOTS = process.env.SHOTS;
let failed = 0; const ok = (c, what, got = '') => { if (!c) failed++; console.log(`${c ? '  ok  ' : '  FAIL'} ${what}${got === '' ? '' : '  ' + (typeof got === 'string' ? got : JSON.stringify(got))}`); };
const PHONES = [[844, 390], [390, 844], [667, 375], [568, 320], [360, 640], [320, 568]], LEAST = 4.5; // contrast, as for any small text
const shot = (page, name) => SHOTS && page.screenshot({ path: path.join(SHOTS, name + '.jpg'), type: 'jpeg', quality: 92 });

// Every piece on the screen as [left, top, right, bottom]; text counts by its letters, the glider by its wing tips, tail and pilot.
const pieces = page => page.evaluate(() => {
  const out = {}, put = (name, e) => {
    if (!e?.getClientRects().length || getComputedStyle(e).visibility === 'hidden' || +getComputedStyle(e).opacity === 0) return;
    let q = e.getBoundingClientRect(); if (e.textContent && !e.children.length && !/BUTTON|P/.test(e.tagName)) { const r = document.createRange(); r.selectNodeContents(e); q = r.getBoundingClientRect(); } out[name] = [q.left, q.top, q.right, q.bottom].map(Math.round);
  };
  const all = (name, sel) => document.querySelectorAll(sel).forEach((e, i) => put(name + ' ' + (i + 1), e)), one = (name, sel) => put(name, document.querySelector(sel));
  one('line under the title', '#premise'); one('phone note', '#phone'); all('steer line', '#menu .steer dd'); all('title button', '#menu .acts button'); one('turn line', '#turn');
  one('speed', '#hud .line'); one('boost bar', '.rule'); one('word', '.word.on'); one('numbers', '#numbers'); one('notice', '#note.on'); one('arrow', '#lead i'); one('arrow figure', '#lead span'); one('near figure', '#near span'); one('pause button', '#stop'); one('stick', '#stick'); all('thumb circle', '#thumbs p');
  const { flight: f, camera } = SH.ctx, P = [[-6.2, 1.2, 0], [6.2, 1.2, 0], [0, -1, -1], [0, 1.6, 0], [0, -0.4, 2.4]].map(a => new f.pos.constructor(...a).applyQuaternion(f.quat).add(f.pos).project(camera)), X = P.map(p => (p.x + 1) / 2 * innerWidth), Y = P.map(p => (1 - p.y) / 2 * innerHeight);
  out.glider = [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)].map(Math.round); return out;
});
// The corners of a round piece are empty.
const round = (name, [l, t, r, b], [L, T, R, B]) => { if (!/circle|stick|pause/.test(name)) return true; const x = (l + r) / 2, y = (t + b) / 2; return Math.hypot(x - Math.min(Math.max(x, L), R), y - Math.min(Math.max(y, T), B)) < (r - l) / 2; };
function clashes(o, w, h) {
  const names = Object.keys(o), out = []; for (const [i, a] of names.entries()) { const p = o[a]; if (p[0] < 0 || p[1] < 0 || p[2] > w || p[3] > h) out.push(`${a} leaves the screen ${p}`); for (const b of names.slice(i + 1)) { const q = o[b]; if (p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3] && round(a, p, q) && round(b, q, p)) out.push(`${a} (${p}) lies on ${b} (${q})`); } } return out;
}
// The lowest contrast of any letters with what is within two pixels of them, over a sky of plain white: the same page twice, once with see-through letters, their shadow left.
async function contrast(page, sel) {
  const css = (id, text) => page.evaluate(([id, text]) => { document.getElementById(id)?.remove(); if (text) document.body.append(Object.assign(document.createElement('style'), { id, textContent: text })); }, [id, text]), take = async () => (await page.screenshot({ type: 'png' })).toString('base64');
  await css('whitesky', '#view{visibility:hidden!important}html,body{background:#fffaf0!important}'); const full = await take(); await css('ghost', sel + '{color:transparent!important}'); const bare = await take(); await css('ghost'); await css('whitesky');
  return page.evaluate(async ([full, bare, sel]) => {
    const read = async b => { const im = new Image(); im.src = 'data:image/png;base64,' + b; await im.decode(); const c = Object.assign(document.createElement('canvas'), { width: im.width, height: im.height }), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); return g; };
    const A = await read(full), B = await read(bare), k = A.canvas.width / innerWidth, lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, lum = (d, i) => .2126 * lin(d[i]) + .7152 * lin(d[i + 1]) + .0722 * lin(d[i + 2]); let worst = [99, ''];
    for (const e of document.querySelectorAll(sel)) { if (!e.getClientRects().length || !e.textContent.trim()) continue; const range = document.createRange(), ink = lum(getComputedStyle(e).color.match(/[\d.]+/g).map(Number), 0); range.selectNodeContents(e);
      for (const r of range.getClientRects()) { const x = Math.max(0, r.x * k | 0), y = Math.max(0, r.y * k | 0), w = Math.min(A.canvas.width - x, r.width * k | 0), h = Math.min(A.canvas.height - y, r.height * k | 0); if (w < 3 || h < 3) continue;
        const a = A.getImageData(x, y, w, h).data, b = B.getImageData(x, y, w, h).data, letter = (i, j) => { if (i < 0 || j < 0 || i >= w || j >= h) return false; const n = (j * w + i) * 4; return Math.abs(a[n] - b[n]) + Math.abs(a[n + 1] - b[n + 1]) + Math.abs(a[n + 2] - b[n + 2]) > 60; }, R = Math.round(2 * k), near = [];
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let hit = false; for (let v = -R; v <= R && !hit; v++) for (let u = -R; u <= R && !hit; u++) hit = letter(i + u, j + v); if (hit) near.push(lum(b, (j * w + i) * 4)); }
        near.sort((p, q) => p - q); const c = (ink + .05) / ((near[Math.floor(near.length * .95)] ?? 0) + .05); if (c < worst[0]) worst = [Math.round(c * 100) / 100, e.textContent.slice(0, 30)]; } }
    return worst;
  }, [full, bare, sel]);
}
const TITLE = '#premise,.steer dt,.steer dd,#turn,#menu .quiet', FLIGHT = '.speed,.unit,.word.on,#thumbs p', LONGEST = 'Empty. Skim the cloud tops to fill it';
const word = (page, text) => page.evaluate(text => { const u = SH.ctx.ui; u.word.textContent = u.seen.word = text; u.word.classList.toggle('on', !!text); }, text);
const live = (page, frames = 6) => page.evaluate(n => new Promise(done => { SH.run(true); const f = () => n-- > 0 ? requestAnimationFrame(f) : (SH.run(false), done()); requestAnimationFrame(f); }), frames);

const tests = {
  // Paused and resumed within one frame, before the loop had its turn, after it, and between two frames: still one step a frame, each with time in it.
  async loop({ page }) {
    const r = await page.evaluate(() => new Promise(done => {
      const f = SH.ctx.flight, own = f.updateCamera, steps = []; let n = 0; f.updateCamera = (...a) => { steps.push([n, a[1]]); return own.apply(f, a); };
      const twice = () => { SH.run(false); SH.run(true); }, early = () => { n++; if (n === 6) twice(); if (n === 18) { twice(); twice(); } if (n < 36) requestAnimationFrame(early); }, late = () => { if (n === 12 || n === 18) twice(); if (n === 24) setTimeout(() => { twice(); twice(); twice(); }); if (n < 30) return requestAnimationFrame(late); SH.run(false); const had = steps.length; setTimeout(() => { delete f.updateCamera; done({ steps, more: steps.length - had }); }, 300); };
      requestAnimationFrame(early); SH.run(true); requestAnimationFrame(late);
    }));
    const per = {}; for (const [n] of r.steps) per[n] = (per[n] || 0) + 1; const most = Math.max(...Object.values(per)), least = Math.min(...r.steps.map(s => s[1]));
    ok(most === 1, 'never two steps in one frame', most); ok(least > 0, 'never a step without time', least); ok(r.steps.length >= 22, 'the flight goes on between them', r.steps.length + ' steps in 30 frames'); ok(r.more === 0, 'and stops when told');
    // Nothing else draws while the game is paused, and the clouds need some 40 pictures to lose their grain.
    const drawn = await page.evaluate(() => new Promise(done => { const c = SH.ctx, own = c.env.render; let n = 0, left = 60; c.game.started = true; c.game.pause(true); c.env.render = (...a) => { n++; return own.apply(c.env, a); }; document.querySelector('input[name=quality][value=medium]').click(); const f = () => left-- > 0 ? requestAnimationFrame(f) : (delete c.env.render, done(n)); requestAnimationFrame(f); }));
    ok(drawn >= 40, 'a picture quality picked in the pause is drawn until the clouds have settled', drawn + ' pictures');
  },
  // How to boost is said for whatever the player started with, before any steering.
  async hands({ page }) {
    const says = async (how, act, want) => {
      await page.evaluate(() => { const c = SH.ctx, f = document.getElementById('front'); c.game.started = false; f.classList.remove('away'); f.inert = false; c.input.reset(); c.input.use('mouse'); c.ui.go.focus(); }); await act(); await page.waitForTimeout(120); if (await page.evaluate(() => SH.ctx.game.paused)) await page.evaluate(() => SH.ctx.game.pause(false)); await live(page);
      const got = await page.evaluate(() => [SH.ctx.game.started, document.querySelector('.word.on')?.textContent || '']); ok(got[0] && got[1] === want, how, got[1] || 'nothing');
    };
    await page.mouse.move(300, 200); const KEYS = 'Hold Shift to boost';
    await says('started with Enter', () => page.keyboard.press('Enter'), KEYS); await says('with the Enter of the number pad', () => page.keyboard.press('NumpadEnter'), KEYS); await says('with Space', () => page.keyboard.press('Space'), KEYS);
    await says('with a mouse that moved before Enter', async () => { await page.mouse.move(420, 260, { steps: 4 }); await page.keyboard.press('Enter'); }, KEYS); await says('pressed by a screen reader', () => page.evaluate(() => SH.ctx.ui.go.click()), KEYS);
    await says('started with a click', () => page.mouse.click(400, 200), 'Hold the left button to boost');
    await page.evaluate(() => { const c = SH.ctx; c.flight.body.boost = 0.05; c.flight.boost = 0.05; c.ui.usedBoost = true; }); await page.keyboard.down('ShiftLeft'); await live(page); await page.keyboard.up('ShiftLeft'); await live(page, 20);
    ok(await page.evaluate(() => document.querySelector('.word.on')?.textContent) === LONGEST, 'a press on an empty bar says what fills it');
    const line = await page.evaluate(() => { const c = SH.ctx, d = c.director, u = c.ui, out = [], t = c.time; d.since = t; d.rising = () => -1; for (let i = 0; i < 40; i++) { c.time += 0.5; u.update(0.5); if (i === 1 || i === 21 || i === 25 || i === 39) out.push(u.note.classList.contains('on') ? u.note.textContent : ''); } delete d.rising; d.since = -1; c.time = t; return out; });
    ok(line[0] === 'It is rising on your right' && line[1] === line[0] && !line[2] && !line[3], 'the line about a leap goes after 12 s, even if the nose never shows', line);
    const side = await page.evaluate(() => { const c = SH.ctx, d = c.director, u = c.ui, m = c.creature.motion, was = m.pending, t = c.time, out = [], pass = () => { for (let i = 0; i < 4; i++) { c.time += 0.5; u.update(0.5); } out.push(u.note.classList.contains('on') ? u.note.textContent : ''); }; u.cued = -1; d.since = t; d.rising = () => 1; m.pending = { t: 0 }; pass(); m.pending = null; pass(); m.pending = { t: 0 }; pass(); m.pending = was; delete d.rising; d.since = -1; c.time = t; u.update(0.02); return out; });
    ok(!side[0] && side[1] === 'It is rising on your left' && !side[2], 'no side is named while the animal still tries places for its leap', side);
    const fills = await page.evaluate(() => { const c = SH.ctx, u = c.ui, f = c.flight, b = f.body, was = b.charging, run = own => { f.boost = 0.3; f.boosting = false; b.charging = own; u.update(1 / 60); for (let i = 0; i < 90; i++) { f.boost += 0.09 / 60; u.update(1 / 60); } return document.querySelector('.word.on')?.textContent || ''; }, out = [run(0), run(0.2)]; b.charging = was; f.boost = b.boost; return out; });
    ok(fills[0] !== 'Filling' && fills[1] === 'Filling', 'what the air gives by itself is not called filling', fills);
  },
  async phones({ page }) {
    const cdp = await page.context().newCDPSession(page), finger = (type, ...p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p.map(([x, y]) => ({ x, y, id: 1 })) });
    const each = async f => { for (const [w, h] of PHONES) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(80); await page.evaluate(() => SH.step(2)); await f(w, h, `${w}x${h}`); } };
    await each(async (w, h, at) => { await shot(page, at + '-title'); const c = clashes(await pieces(page), w, h); ok(!c.length, `${at} title: nothing lies on anything else`, c.join('; ')); const [k, t] = await contrast(page, TITLE); ok(k >= LEAST, `${at} title over white`, `${k} "${t}"`); });
    await page.touchscreen.tap(200, 260); await page.waitForTimeout(500); await live(page);
    await each(async (w, h, at) => {
      await live(page); await shot(page, at + '-flight'); let c = clashes(await pieces(page), w, h); ok(!c.length, `${at} flight: nothing lies on anything else`, c.join('; ')); await word(page, LONGEST); const [k, t] = await contrast(page, FLIGHT); ok(k >= LEAST, `${at} flight over white`, `${k} "${t}"`);
      await page.evaluate(() => SH.ctx.ui.showNumbers(true)); await finger('touchStart', [w * 0.2, h - 92]); await finger('touchMove', [w * 0.2 + 30, h - 110]); await page.evaluate(() => { SH.ctx.input.step(1 / 60); SH.ctx.ui.update(1 / 60); }); await word(page, LONGEST); await shot(page, at + '-steering');
      const o = await pieces(page); c = clashes(o, w, h); ok(o.stick && o.numbers && !c.length, `${at} steering with the numbers on: all clear`, c.join('; ')); await finger('touchEnd'); await page.evaluate(() => { SH.ctx.input.step(1 / 60); SH.ctx.ui.update(1 / 60); SH.ctx.ui.showNumbers(false); SH.ctx.ui.steered = 0; }); await word(page, '');
    });
    // What the thumbs are for stays until each has done it.
    const left = () => page.evaluate(() => [...document.querySelectorAll('#thumbs p')].filter(e => e.getClientRects().length).map(e => e.textContent)), pass = sec => page.evaluate(sec => { for (let i = 0; i < sec * 20; i++) SH.ctx.ui.update(1 / 20); }, sec);
    await page.setViewportSize({ width: 844, height: 390 }); await page.evaluate(() => { SH.ctx.ui.whereLeft = 25; SH.ctx.flight.body.boost = SH.ctx.flight.boost = 0.6; }); await pass(12); ok((await left()).length === 2, 'both circles still there after 12 s of doing nothing', await left());
    await finger('touchStart', [150, 300]); await finger('touchMove', [200, 300]); await page.evaluate(() => SH.ctx.input.step(1 / 60)); await pass(0.7); await finger('touchEnd'); await page.evaluate(() => SH.ctx.input.step(1 / 60)); await pass(0.1); ok((await left()).join() === 'Hold to boost', 'steered: only the other one is left', await left());
    await finger('touchStart', [700, 300]); await page.evaluate(() => { for (let i = 0; i < 6; i++) { SH.ctx.input.step(1 / 60); SH.ctx.flight.step(1 / 60); } }); await pass(0.1); await finger('touchEnd'); await pass(0.1); ok(!(await left()).length, 'boosted: none', await left());
    await page.evaluate(() => { SH.ctx.game.pause(true); document.querySelector('input[name=quality][value=medium]').click(); });
    await each(async (w, h, at) => {
      await page.evaluate(() => { document.querySelector('.sheet').scrollTop = 0; }); for (let k = 0; k < 9; k++) { await finger('touchStart', [60, h - 60]); for (let i = 1; i <= 6; i++) { await finger('touchMove', [60, h - 60 - i * (h - 120) / 6]); await page.waitForTimeout(16); } await finger('touchEnd'); await page.waitForTimeout(90); } await page.waitForTimeout(350); await shot(page, at + '-panel-end');
      const r = await page.evaluate(() => { const b = e => e.getBoundingClientRect(), last = b(document.querySelector('.sheet .steer').lastElementChild), reload = b(document.querySelector('.later .quiet')), row = b(document.querySelector('.later').nextElementSibling); return { ends: Math.round(last.bottom), gap: Math.round(row.top - reload.bottom) }; });
      ok(r.ends <= h - 16, `${at} panel: a finger reaches its last line`, `ends at ${r.ends} of ${h}`); ok(r.gap >= 14, `${at} panel: Reload now stands clear of the next row`, r.gap + ' px');
    });
  },
  // A plain white sky is worse than any cloud.
  async bright({ page }) {
    for (const [w, h] of [[1920, 1080], [1280, 720]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(80); await page.evaluate(() => SH.step(2)); await shot(page, `${w}x${h}-title`); const [k, t] = await contrast(page, TITLE); ok(k >= LEAST, `${w}x${h} title over white`, `${k} "${t}"`); }
    await page.mouse.click(700, 300); await page.waitForTimeout(500); await live(page);
    for (const [w, h] of [[1920, 1080], [1280, 720]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(80); await page.evaluate(() => SH.step(2)); await word(page, LONGEST); await shot(page, `${w}x${h}-flight`); const [k, t] = await contrast(page, FLIGHT); ok(k >= LEAST, `${w}x${h} flight over white`, `${k} "${t}"`); }
  },
};
const run = async ([name, f]) => { const g = await open({ root, size: name === 'phones' ? '844x390' : name === 'bright' ? '1920x1080' : '800x450', mobile: name === 'phones', query: 'q=low' }); try { await g.page.addStyleTag({ content: '*{animation:none!important;transition:none!important}' }); await f(g); } catch (e) { ok(false, name + ' threw: ' + e.stack.slice(0, 500)); } ok(!g.errors.length, name + ': no console errors', g.errors.length ? g.errors.slice(0, 3) : ''); await g.close(); };
for (const t of Object.entries(tests).filter(([n]) => !only || n.includes(only))) { console.log(t[0]); await run(t); }
console.log(failed ? failed + ' FAILED' : 'all passed'); process.exit(failed ? 1 : 0);
