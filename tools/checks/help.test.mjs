// Every tool explains itself: --help prints what it is for and how it is called, ends with exit code 0 and starts no browser.
//   node tools/checks/help.test.mjs       a few seconds, no graphics card
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { head } from './help.mjs';
const TOOLS = path.dirname(path.dirname(fileURLToPath(import.meta.url))), list = ['check.mjs', 'shot.mjs', 'perf.mjs', 'compare.mjs', 'play.mjs', 'blind.mjs', 'merge-check.mjs', 'serve.mjs', 'woff2.mjs', 'checks/live.mjs', 'checks/prove.mjs', 'checks/help.test.mjs', 'checks/prove.test.mjs', 'checks/merge-check.test.mjs'];
let failed = 0; const ok = (c, what, got = '') => { if (!c) failed++; console.log(`${c ? '  ok  ' : '  FAIL'} ${what}  ${got}`); };
for (const tool of list) for (const flag of ['--help', '-h']) {
  if (tool.endsWith('.test.mjs')) { if (flag === '-h') ok(head(new URL(path.basename(tool), import.meta.url)).includes('node tools/' + tool), `${tool}: its head says how to call it`); continue; }
  const t0 = Date.now(), r = spawnSync(process.execPath, [path.join(TOOLS, tool), flag], { encoding: 'utf8', timeout: 20000 }), text = r.stdout.trim(), lines = text.split('\n');
  ok(r.status === 0 && lines[0].length > 30 && text.includes('node tools/' + tool) && !r.stderr.trim() && Date.now() - t0 < 15000, `${tool} ${flag}`, r.status === 0 ? lines[0].slice(0, 70) : `exit ${r.status}: ${(r.stderr || text).trim().split('\n').pop().slice(0, 200)}`);
}
// A tool nobody listed here: every .mjs in tools/ that reads arguments must be in the list.
const all = [...fs.readdirSync(TOOLS).filter(f => f.endsWith('.mjs')), ...fs.readdirSync(path.join(TOOLS, 'checks')).filter(f => f.endsWith('.mjs')).map(f => 'checks/' + f)].filter(f => /process\.argv|parseArgs/.test(fs.readFileSync(path.join(TOOLS, f), 'utf8')));
const quiet = ['browser.mjs', 'checks/worker.mjs', 'checks/blind.test.mjs', 'checks/play.test.mjs', 'checks/help.mjs'], left = all.filter(f => !list.includes(f) && !quiet.includes(f)); // worker: started by check.mjs only; the tests say in their head how to call them
ok(!left.length, 'no tool is left without help', left.join(', '));
for (const f of ['checks/blind.test.mjs', 'checks/play.test.mjs', 'checks/core.test.mjs']) ok(head(new URL(path.basename(f), import.meta.url)).includes('node tools/' + f), `${f}: its head says how to call it`);
console.log(failed ? `${failed} FAILED` : 'all good'); process.exit(failed ? 1 : 0);
