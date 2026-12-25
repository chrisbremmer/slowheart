// Opens the game in the installed Chrome on the real GPU. A lock keeps frame-rate runs alone on the graphics card:
// pictures take a shared slot, performance runs take the exclusive one and wait for every other user to finish.
import { chromium } from 'playwright-core'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { serve } from './serve.mjs';
const DIR = path.join(os.tmpdir(), 'slowheart-gpu'); fs.mkdirSync(DIR, { recursive: true });
const EX = path.join(DIR, 'exclusive'), me = path.join(DIR, 'shared-' + process.pid);
const nap = ms => new Promise(r => setTimeout(r, ms));
const alive = pid => { try { process.kill(+pid, 0); return true; } catch { return false; } };
const holder = () => { try { const p = fs.readFileSync(EX, 'utf8'); if (alive(p)) return p; fs.rmSync(EX, { force: true }); } catch {} return null; };
export async function lock(exclusive) {
  if (!exclusive) { for (;;) { while (holder()) await nap(300); fs.writeFileSync(me, ''); if (!holder()) return; fs.rmSync(me, { force: true }); } }
  for (;;) { try { fs.writeFileSync(EX, String(process.pid), { flag: 'wx' }); break; } catch { holder(); await nap(500); } }
  for (;;) { const o = fs.readdirSync(DIR).filter(f => f.startsWith('shared-')); const live = o.filter(f => alive(f.slice(7)) || (fs.rmSync(path.join(DIR, f), { force: true }), false)); if (!live.length) return; await nap(500); }
}
export function unlock() { fs.rmSync(me, { force: true }); if (holder() === String(process.pid)) fs.rmSync(EX, { force: true }); }
process.on('exit', unlock); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));
// live: the page a player gets, with its loop, sound and automatic quality running, instead of the test page.
export async function open({ root = '.', size = '1920x1080', query = '', exclusive = false, uncapped = false, url = null, timeout = 120000, mobile = false, live = false } = {}) {
  await lock(exclusive);
  const [width, height] = size.split('x').map(Number);
  const srv = url ? null : await serve(root);
  const args = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio'];
  if (uncapped) args.push('--disable-frame-rate-limit', '--disable-gpu-vsync');
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args });
  const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile })).newPage();
  const errors = [], warnings = [];
  page.on('console', m => { if (m.type() === 'error' || /GL_INVALID|WebGL: INVALID|THREE\.WebGLProgram/.test(m.text())) errors.push(m.text()); else if (m.type() === 'warning' && !/ReadPixels/.test(m.text())) warnings.push(m.text()); else if (process.env.VERBOSE) console.log('[page]', m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + (e.stack || e)));
  await page.goto((url || srv.url) + (live ? '?live=1' : '?test=1') + (query ? '&' + query : ''), { waitUntil: 'load' });
  // After an error while loading, allow 10 s more instead of the whole timeout: a page that threw rarely gets ready.
  const broke = new Promise((_, no) => { const t = setInterval(() => { if (errors.length) { clearInterval(t); setTimeout(() => no(new Error('gave up 10 s after an error')), 10000).unref(); } }, 200); t.unref(); }); broke.catch(() => {});
  try { const ready = page.waitForFunction('window.SH && window.SH.isReady', null, { timeout }); ready.catch(() => {}); await Promise.race([ready, broke]); } catch (e) { errors.push('never became ready: ' + e.message); }
  return { page, errors, warnings, close: async () => { await browser.close(); srv?.close(); unlock(); } };
}
