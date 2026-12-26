// The faults of prove.mjs still fit the game and the checks, asked without a browser: every file is there, every change applies and leaves a file
// that parses, every class and method a fault hooks into exists, every check named is one that check.mjs knows, every line that must go bad is
// one that a check can print, and the old commits with known faults are in this repository. A fault that no longer fits would otherwise show
// only as MISSED after minutes on the graphics card.
//   node tools/checks/prove.test.mjs [--root DIR]       a few seconds; DIR is the game the faults go into (default: this worktree)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { parseArgs } from 'node:util';
import { FAULTS, KNOWN, badLines, broken } from './faults.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), { values: a } = parseArgs({ options: { root: { type: 'string', default: path.resolve(HERE, '../..') } } }), root = path.resolve(a.root);
let failed = 0; const ok = (c, what, got = '') => { if (!c) failed++; if (!c || process.env.ALL) console.log(`${c ? '  ok  ' : '  FAIL'} ${what}  ${got}`); return c; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'slowheart-prove-')), node = (...x) => spawnSync(process.execPath, x, { encoding: 'utf8' });
// The checks that check.mjs knows, from its own list.
const listed = node(path.join(HERE, '../check.mjs'), '--list').stdout, checks = new Set(listed.split('\n').flatMap(l => /^fly-/.test(l) ? l.split(',').map(x => x.trim()) : /^\S/.test(l) ? [l.split(/\s+/)[0]] : []));
ok(checks.size > 12 && checks.has('fly-lazy') && checks.has('gaps'), 'check.mjs --list names the checks', [...checks].join(' '));
// What the checks can say: the texts of the page side and of the tools round it.
const says = ['sim.js', 'draw.js', 'player.js', 'lib.js', 'worker.mjs', '../check.mjs', '../browser.mjs'].map(f => fs.readFileSync(path.join(HERE, f), 'utf8')).join('\n');
const words = re => re.source.split('|').map(part => (part.replace(/\\(.)/g, '$1').match(/[A-Za-z][A-Za-z ,-]{4,}/g) || []).sort((x, y) => y.length - x.length)[0]); // the longest plain run of each alternative
const canSay = (re, also = '') => words(re).some(w => w && (says.includes(w) || also.includes(w)));
for (const [i, [name, what, file, change, line]] of FAULTS.entries()) {
  const at = path.join(root, file), tag = `${name}: ${what}`; if (!ok(checks.has(name), `${tag}: a check of that name`, name) || !ok(fs.existsSync(at), `${tag}: the file is there`, file)) continue;
  const before = fs.readFileSync(at, 'utf8'), after = broken(before, change); if (!ok(after !== null, `${tag}: the change applies`, Array.isArray(change) ? `"${change[0]}" is not in ${file}` : '')) continue;
  const copy = path.join(tmp, `fault-${i}.mjs`); fs.writeFileSync(copy, after); const r = node('--check', copy); ok(r.status === 0, `${tag}: the broken file still parses`, r.stderr.split('\n').slice(0, 6).join(' | '));
  if (!Array.isArray(change)) for (const m of change.matchAll(/const own = (\w+)\.prototype\.(\w+);/g)) { ok(new RegExp(`class ${m[1]}\\b`).test(before), `${tag}: class ${m[1]} is defined in ${file}`); ok(new RegExp(`^\\s+(async\\s+)?${m[2]}\\(`, 'm').test(before), `${tag}: it has a method ${m[2]}()`); }
  for (const re of [line].flat()) ok(re instanceof RegExp && canSay(re, String(change)), `${tag}: a check can print a line like ${re}`, words(re).join(' / '));
}
const top = spawnSync('git', ['-C', HERE, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).stdout.trim(), git = (...x) => spawnSync('git', ['-C', top, ...x], { encoding: 'utf8' }); // paths are meant from the top of the repository
for (const [name, what, commit, line] of KNOWN) { const tag = `${name} in ${commit}: ${what}`; ok(checks.has(name), `${tag}: a check of that name`); ok(git('cat-file', '-e', commit + '^{commit}').status === 0, `${tag}: the commit is in this repository`); ok(git('ls-tree', '--name-only', commit, 'index.html').stdout.trim() === 'index.html', `${tag}: it holds the game`); ok(canSay(line), `${tag}: a check can print a line like ${line}`); }
// Bad lines count for their own check only.
const by = badLines('PASS spine  (1.0 s)\n     fine\nFAIL fly-mild  (2 s, page ready in 3 s)\n BAD water and mist over the picture: up to 24%\n     glider fine\n     picture x.jpg\nFAIL fly-low  (3 s)\n BAD tail at its dive\n\n1 of 3 passed');
ok(JSON.stringify(by) === JSON.stringify({ spine: [], 'fly-mild': [' BAD water and mist over the picture: up to 24%'], 'fly-low': [' BAD tail at its dive'] }), 'bad lines are sorted by check', JSON.stringify(by));
ok(broken('abc', ['b', 'x']) === 'axc' && broken('abc', ['q', 'x']) === null && broken('abc', 'd') === 'abcd', 'a change is a replacement or an addition, and a replacement that finds nothing is no change');
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `${failed} FAILED` : `all good: ${FAULTS.length} faults fit the game, ${KNOWN.length} known faults of old commits can be looked up`); process.exit(failed ? 1 : 0);
