// Proves that each check can fail: breaks a scratch copy on purpose, one fault at a time, and expects a line to go bad that is good
// in the unbroken copy. A line that is bad anyway proves nothing and is reported as such.
//   node tools/checks/prove.mjs --root . --scratch DIR [--only motion,gaps] [--jobs 1]      (DIR outside the repo; two browsers at once unless --jobs 1)
// It also checks old commits in which a fault is known to have been: the checks of today must find it there.
import fs from 'node:fs'; import path from 'node:path'; import { spawn, execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { parseArgs } from 'node:util';
import { help } from './help.mjs'; help(import.meta.url);
const { values: a } = parseArgs({ options: { root: { type: 'string', default: '.' }, scratch: { type: 'string' }, only: { type: 'string' }, jobs: { type: 'string', default: '2' } } }); if (!a.scratch) { console.error('--scratch DIR is required (outside the repo)'); process.exit(2); }
import { FAULTS, KNOWN, badLines, broken } from './faults.mjs';
const wanted = n => !a.only || a.only.split(',').includes(n), list = FAULTS.map((f, i) => [i, ...f]).filter(f => wanted(f[1])), known = KNOWN.filter(f => wanted(f[0])), root = path.resolve(a.root), check = fileURLToPath(new URL('../check.mjs', import.meta.url)); fs.mkdirSync(a.scratch, { recursive: true });
const run = (dir, only) => new Promise(ok => { let out = ''; const p = spawn(process.execPath, [check, '--root', dir, '--only', only, '--jobs', '1', '--out', path.join(a.scratch, 'pictures')]); p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; }); p.on('exit', code => ok({ code, out })); });
const inRepo = (dir, ...x) => { try { return execFileSync('git', ['-C', dir, ...x], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } }, top = inRepo(path.dirname(check), 'rev-parse', '--show-toplevel')?.toString().trim(), git = (...x) => top ? inRepo(top, ...x) : null; // paths are meant from the top of the repository
const said = (hit, bad, out) => (hit || bad[0] || out.trim().split('\n').slice(-3).join(' | ')).replace(/^ BAD\s*/, '').slice(0, 230);
let missed = 0; const clean = {}, names = [...new Set(list.map(f => f[1]))], jobs = Math.max(1, Math.min(2, +a.jobs | 0));
await Promise.all((jobs > 1 ? [names.filter((_, i) => i % 2 === 0), names.filter((_, i) => i % 2)] : [names]).map(async l => { if (l.length) { const { out } = await run(root, l.join(',')), by = badLines(out); for (const n of l) clean[n] = by[n] || []; } }));
// One job for each fault put in on purpose, one for each old commit.
const queue = [...list.map(f => async () => {
  const [i, name, what, file, change, line] = f, lines = [line].flat(); if (lines.some(x => clean[name].some(l => x.test(l)))) { missed++; console.log(`UNPROVEN ${name}: ${what}\n        this line is already bad without the fault; use another --root`); return; } const dir = path.join(a.scratch, 'fault-' + i); fs.rmSync(dir, { recursive: true, force: true }); for (const d of ['src', 'vendor', 'index.html', 'assets']) if (fs.existsSync(path.join(root, d))) fs.cpSync(path.join(root, d), path.join(dir, d), { recursive: true });
  const target = path.join(dir, file), before = fs.readFileSync(target, 'utf8'), after = broken(before, change); if (after === null) { console.log(`MISSED ${name}: could not apply "${what}"`); missed++; return; } fs.writeFileSync(target, after);
  const { out } = await run(dir, name), bad = badLines(out)[name] || [], hits = lines.map(x => bad.find(l => x.test(l))), all = hits.every(Boolean); if (!all) missed++;
  console.log(`${all ? 'CAUGHT' : 'MISSED'} ${name}: ${what}\n${lines.map((x, j) => `        ${hits[j] ? said(hits[j], bad, out) : `no bad line like ${x}: ${said(null, bad, out)}`}`).join('\n')}`); fs.rmSync(dir, { recursive: true, force: true });
}), ...[...new Set(known.map(f => f[2]))].map(commit => async () => {
  const mine = known.filter(f => f[2] === commit), dir = path.join(a.scratch, 'known-' + commit), parts = ['index.html', 'src', 'vendor', 'assets'].filter(d => git('ls-tree', '--name-only', commit, d)?.length), tar = parts.length ? git('archive', commit, ...parts) : null;
  if (!tar) { for (const [name, what] of mine) { missed++; console.log(`UNPROVEN ${name} in ${commit}: ${what}\n        that commit is not in this repository`); } return; }
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(dir + '.tar', tar); execFileSync('tar', ['-xf', dir + '.tar', '-C', dir]); fs.rmSync(dir + '.tar');
  const { out } = await run(dir, [...new Set(mine.map(f => f[0]))].join(',')), by = badLines(out);
  for (const [name, what, , line] of mine) { const bad = by[name] || [], hit = bad.find(l => line.test(l)); if (!hit) missed++; console.log(`${hit ? 'CAUGHT' : 'MISSED'} ${name} in ${commit}: ${what}\n        ${said(hit, bad, out)}`); }
  fs.rmSync(dir, { recursive: true, force: true });
})];
await Promise.all(Array.from({ length: jobs }, async () => { for (let job; (job = queue.shift());) await job(); }));
console.log(`\n${list.length + known.length - missed} of ${list.length + known.length} faults caught`); process.exit(missed ? 1 : 0);
