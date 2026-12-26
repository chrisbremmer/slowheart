// One browser that runs the checks it is given. check.mjs starts two of these; each holds its own graphics lock.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { open } from '../browser.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), [root, query, url] = process.argv.slice(2);
// These need a page nothing else has touched, or leave one behind that nothing else should use.
export const FRESH = new Set(['compile']), SPOILS = new Set(['reset', 'compile']);
const SMALL = { smoke: '1280x720', compile: '640x360', towers: '640x360' }, sizeOf = name => SMALL[name] || (name.startsWith('fly-') ? '640x360' : '1920x1080');
const turn = () => process.send({ turn: true }); // the graphics card is ours: check.mjs counts its time limit from here
let early = [], spoiled = false, page, errors, warnings, close, clean = false, seenE = 0, seenW = 0, loadMs = 0, waitMs = 0;
async function load() {
  let t0 = Date.now(); seenE = seenW = 0;
  if (page) { // same browser, new page load: the graphics lock is already ours
    seenE = errors.length; seenW = warnings.length; await page.setViewportSize({ width: 1920, height: 1080 }); await page.reload({ waitUntil: 'load' }); await page.waitForFunction('window.SH && window.SH.isReady', null, { timeout: 90000 }).catch(e => errors.push('never became ready: ' + e.message)); waitMs = 0;
  } else { ({ page, errors, warnings, close } = await open({ root, query, url: url || null, timeout: 90000, onTurn: turn })); waitMs = Date.now() - t0; }
  loadMs = await page.evaluate(() => performance.now()); waitMs = Math.max(0, waitMs - loadMs);
  early = [...errors.slice(seenE).map(e => 'error while loading: ' + e), ...warnings.slice(seenW).map(e => 'warning while loading: ' + e)]; seenE = errors.length; seenW = warnings.length; clean = true; spoiled = false;
  if (errors.some(e => /never became ready/.test(e))) return;
  await page.route('**/__checks/*', r => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(HERE, path.basename(new URL(r.request().url()).pathname))) }));
  await page.evaluate(async () => { const at = f => new URL('__checks/' + f, document.baseURI).href; await import(at('sim.js')); await import(at('draw.js')); await import(at('player.js')); window.CHECK = (await import(at('lib.js'))).run; });
}
async function run(name) {
  if (page) turn();
  if (!page || spoiled || (FRESH.has(name) && !clean)) await load(); const fresh = clean, news = () => { const n = [...errors.slice(seenE).map(e => 'error: ' + e), ...warnings.slice(seenW).map(e => 'warning: ' + e)]; seenE = errors.length; seenW = warnings.length; return n; };
  if (errors.some(e => /never became ready/.test(e))) { const why = [...new Set(errors)].map(e => ' BAD ' + String(e).slice(0, 600)); await close(); page = null; return { pass: false, lines: why, pictures: [] }; }
  const [width, height] = sizeOf(name).split('x').map(Number); await page.setViewportSize({ width, height }); await page.waitForFunction(([w, h]) => SH.ctx.U.uRes.value.x === w && SH.ctx.U.uRes.value.y === h, [width, height], { timeout: 10000 });
  clean = false; const t0 = Date.now(); let r;
  try { r = await page.evaluate(n => CHECK(n), name); } catch (e) { r = { pass: false, lines: [' BAD stopped: ' + String(e.message || e).split('\n').slice(0, 3).join(' | ')], pictures: [] }; }
  r.ms = Date.now() - t0; r.loadMs = fresh ? loadMs : 0; r.waitMs = fresh ? waitMs : 0; await page.waitForTimeout(50);
  const talk = news(); if (name === 'smoke') talk.unshift(...early); if (talk.length) { r.pass = false; r.lines.push(...[...new Set(talk)].slice(0, 5).map(t => ' BAD page ' + t.slice(0, 500)), `     ${talk.length} console messages in all`); } else if (name === 'smoke') r.lines.push('     no console errors or warnings');
  if (SPOILS.has(name)) spoiled = true; return r;
}
process.on('message', async m => { if (m.quit) { if (page) await close(); process.exit(0); } let r; try { r = await run(m.name); } catch (e) { r = { pass: false, lines: [' BAD ' + String(e.stack || e).slice(0, 800)], pictures: [] }; if (page) await close().catch(() => {}); page = null; } process.send({ name: m.name, ...r }); });
process.on('disconnect', () => process.exit(1));
