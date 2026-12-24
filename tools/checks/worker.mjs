// One browser that runs the checks it is given. check.mjs starts two of these; each holds its own graphics lock.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { open } from '../browser.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), [root, query, url] = process.argv.slice(2);
// These need a page nothing else has touched, or leave one behind that nothing else should use.
export const FRESH = new Set(['compile']), SPOILS = new Set(['reset', 'compile']);
const SMALL = { smoke: '1280x720', compile: '640x360' };
let page, errors, warnings, close, clean = false, seenE = 0, seenW = 0, loadMs = 0, waitMs = 0;
async function load() {
  if (close) await close(); const t0 = Date.now(); ({ page, errors, warnings, close } = await open({ root, query, url: url || null, timeout: 90000 })); loadMs = await page.evaluate(() => performance.now()); waitMs = Date.now() - t0 - loadMs; seenE = seenW = 0; clean = true;
  if (errors.some(e => /never became ready/.test(e))) return;
  await page.route('**/__checks/*', r => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(HERE, path.basename(new URL(r.request().url()).pathname))) }));
  await page.evaluate(async () => { const at = f => new URL('__checks/' + f, document.baseURI).href; await import(at('sim.js')); await import(at('draw.js')); window.CHECKS = (await import(at('lib.js'))).checks; });
}
async function run(name) {
  if (!page || (FRESH.has(name) && !clean)) await load(); const fresh = clean, news = () => { const n = [...errors.slice(seenE).map(e => 'error: ' + e), ...warnings.slice(seenW).map(e => 'warning: ' + e)]; seenE = errors.length; seenW = warnings.length; return n; };
  if (errors.some(e => /never became ready/.test(e))) { const why = [...new Set(errors)].map(e => ' BAD ' + String(e).slice(0, 600)); page = null; return { pass: false, lines: why, pictures: [] }; }
  const [width, height] = (SMALL[name] || '1920x1080').split('x').map(Number); await page.setViewportSize({ width, height }); await page.waitForFunction(([w, h]) => SH.ctx.U.uRes.value.x === w && SH.ctx.U.uRes.value.y === h, [width, height], { timeout: 10000 });
  clean = false; const t0 = Date.now(); let r;
  try { r = await page.evaluate(n => CHECKS[n]({}), name); } catch (e) { r = { pass: false, lines: [' BAD stopped: ' + String(e.message || e).split('\n').slice(0, 3).join(' | ')], pictures: [] }; }
  r.ms = Date.now() - t0; r.loadMs = fresh ? loadMs : 0; r.waitMs = fresh ? waitMs : 0; await page.waitForTimeout(50);
  const talk = news(); if (talk.length) { r.pass = false; r.lines.push(...[...new Set(talk)].slice(0, 5).map(t => ' BAD page ' + t.slice(0, 500)), `     ${talk.length} console messages in all`); } else if (name === 'smoke') r.lines.push('     no console errors or warnings');
  if (SPOILS.has(name)) { await close(); page = close = null; } return r;
}
process.on('message', async m => { if (m.quit) { if (close) await close(); process.exit(0); } let r; try { r = await run(m.name); } catch (e) { r = { pass: false, lines: [' BAD ' + String(e.stack || e).slice(0, 800)], pictures: [] }; page = null; } process.send({ name: m.name, ...r }); });
process.on('disconnect', () => process.exit(1));
