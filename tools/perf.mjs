// Frame times for the whole opening under autoplay, alone on the GPU. Waits for all other users of the lock.
//   node tools/perf.mjs --root . [--from 16 --to 44]  (the breach; use 0 to 60 for a final figure) [--query q=high] [--capped]
// Uncapped frame intervals show real headroom; --capped shows what a 60 Hz player sees, including hitches.
import { parseArgs } from 'node:util'; import { open } from './browser.mjs';
import { help } from './checks/help.mjs'; help(import.meta.url, 'It takes the graphics card for itself: only for a finished candidate, under a minute, in the first two minutes of every six. Print uptime beside its numbers.');
const { values: a } = parseArgs({ options: { root: { type: 'string', default: '.' }, from: { type: 'string', default: '16' }, to: { type: 'string', default: '44' }, query: { type: 'string', default: '' }, size: { type: 'string', default: '1920x1080' }, capped: { type: 'boolean', default: false }, url: { type: 'string' }, mobile: { type: 'boolean', default: false } } });
const { page, errors, close } = await open({ ...a, exclusive: true, uncapped: !a.capped, timeout: 240000 });
const r = await page.evaluate(([f, t]) => SH.measure(f, t), [+a.from, +a.to]);
console.log(await page.evaluate('SH.gpu()')); console.log(JSON.stringify(r, null, 1));
if (errors.length) console.log('ERRORS', [...new Set(errors)].slice(0, 5));
await close();
