// After a merge: the quick checks on the merged game, flights of four plans, and every picture of those flights beside the same moment of
// the game before the merge (223acb5): old left, new right. Says what a merge broke, and shows what it changed.
//   node tools/merge-check.mjs --root DIR --out DIR [--base 223acb5] [--plans mild,left,right,weave] [--query q=high] [--size 1920x1080]
//                              [--checks LIST | all | none] [--again]
// DIR/README.txt says what is where. DIR/<plan>-N.jpg are the sheets of pairs in order of time, DIR/full/old and DIR/full/new the single
// pictures at full size, one folder for each plan. DIR/checks.txt is what tools/check.mjs said; a line that was already bad before the
// merge is marked as such, so that what the merge broke stands out. --out must be new or empty.
// The flights press the keys of tools/checks/plans.js at the same frames in both games, through the player's own camera; q=high fixes the
// picture quality. Pictures and checks of the base are kept between runs (--again takes them anew): only the first run flies the base.
// At most two browsers at a time, both through the queue of tools/browser.mjs. Exit code 1 when a check fails that did not fail before
// the merge, or when a picture is missing. --base must be a commit of the repository this tool lies in.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto'; import { fork, spawn, execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { parseArgs } from 'node:util';
import { PLANS } from './checks/plans.js'; import { badLines } from './checks/faults.mjs';
const SELF = fileURLToPath(import.meta.url), HERE = path.dirname(SELF), REPO = path.dirname(HERE), sha = (...x) => crypto.createHash('sha256').update(x.join('\0')).digest('hex').slice(0, 16);
// The checks that take a few seconds each (3 to 17 s on 223acb5, some 130 s together) and those of the four flights. Left out: gaps, flicker, compile.
export const QUICK = ['smoke', 'fly-mild', 'fly-left', 'fly-right', 'fly-weave', 'throat', 'surface', 'clearance', 'towers', 'motion', 'determinism', 'spine', 'reset'];
export const shotsOf = plan => PLANS[plan].steps.filter(s => s[1] === 'shot').map(([t, , name]) => ({ t, name }));
// Everything of the tools that decides how a picture or a check comes out: when it changes, what was kept of the base is taken anew.
const tools = () => sha(...[HERE, path.join(HERE, 'checks')].flatMap(d => fs.readdirSync(d).filter(f => /\.m?js$/.test(f) && !/\.test\.mjs$/.test(f)).sort().map(f => f + fs.readFileSync(path.join(d, f), 'utf8'))));

// ---- one browser: the flights of one game ----
async function shoot({ game, dirs, size, query }) { // dirs: the folder for the pictures of each plan
  const { open } = await import('./browser.mjs'), { inject } = await import('./checks/inject.mjs'), rec = { taken: {}, failed: [], errors: [] }, t0 = Date.now();
  const { page, errors, close } = await open({ root: game, size, query, timeout: 240000, onTurn: () => process.send?.({ turn: true }) });
  try {
    if (!await page.evaluate('!!window.SH?.isReady')) throw new Error('the game never became ready'); await inject(page);
    await page.exposeFunction('keep', (plan, name, url, info) => { fs.mkdirSync(dirs[plan], { recursive: true }); fs.writeFileSync(path.join(dirs[plan], name + '.jpg'), Buffer.from(url.split(',')[1], 'base64')); (rec.taken[plan] ||= {})[name] = info; });
    for (const plan of Object.keys(dirs)) await page.evaluate(async plan => { const film = await import(new URL('__checks/film.js', document.baseURI).href); await film.flight(plan, undefined, (n, ...x) => keep(plan, n, ...x)); }, plan);
  } catch (e) { rec.failed.push(String(e.message || e).split('\n').slice(0, 2).join(' ')); }
  await close(); rec.errors = [...new Set(errors)].slice(0, 20).map(e => e.slice(0, 400)); rec.seconds = Math.round((Date.now() - t0) / 1000); return rec;
}
const nothing = why => ({ taken: {}, errors: [], failed: [why] });
const inChild = spec => new Promise(done => {
  const p = fork(SELF, ['--shoot', JSON.stringify(spec)], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }), timer = setTimeout(() => p.kill(), 40 * 60e3); let end = v => { clearTimeout(timer); end = () => {}; done(v); };
  p.on('message', m => { if (!m.turn) end(m); }); p.on('exit', c => end(nothing(`the browser process ended (${c})`)));
});
const runChecks = ({ root, only, out }) => new Promise(done => {
  const p = spawn(process.execPath, [path.join(HERE, 'check.mjs'), '--root', root, '--jobs', '1', '--out', out, ...(only ? ['--only', only.join(',')] : [])]); let text = ''; p.stdout.on('data', d => { text += d; }); p.stderr.on('data', d => { text += d; }); p.on('exit', code => done({ code, text }));
});

// ---- the game before the merge ----
const git = (...a) => execFileSync('git', ['-C', REPO, ...a], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
export function unpack(commit, to) {
  let id; try { id = git('rev-parse', '--verify', '--quiet', commit + '^{commit}').toString().trim(); } catch { throw new Error(`"${commit}" is not a commit of this repository`); }
  const dir = path.join(to, 'game-' + id.slice(0, 12)); if (!fs.existsSync(dir + '.ok')) {
    const parts = ['index.html', 'src', 'vendor', 'assets'].filter(d => git('ls-tree', '--name-only', id, d).length); if (!parts.includes('index.html')) throw new Error(`commit ${commit} holds no game: index.html is missing`);
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(dir + '.tar', git('archive', id, ...parts)); execFileSync('tar', ['-xf', dir + '.tar', '-C', dir]); fs.rmSync(dir + '.tar'); fs.writeFileSync(dir + '.ok', id);
  }
  return { id, dir };
}

// ---- what the checks say, against what they said before the merge ----
// A bad line counts by what it measures, not by its numbers: "head at the burst (t=25.7): seen in 3 of 9" and "... (t=24.1): seen in 0 of 9" are the same line.
const what = l => l.replace(/^ BAD\s*/, '').split(':')[0].replace(/\s*\(.*$/, '').replace(/[\d.]+/g, '#').trim();
export function against(now, before) { // texts of check.mjs; before may be null
  const a = badLines(now), b = before == null ? null : badLines(before), lines = [], fresh = [];
  for (const [name, bad] of Object.entries(a)) for (const l of bad) { const old = b && (b[name] || []).some(x => what(x) === what(l)); if (!old) fresh.push(name); lines.push(`${old ? 'bad before too' : b ? 'NEW          ' : 'bad          '}  ${name}: ${l.replace(/^ BAD\s*/, '')}`); }
  const mended = b ? Object.entries(b).flatMap(([name, bad]) => name in a ? bad.filter(l => !a[name].some(x => what(x) === what(l))).map(l => `mended          ${name}: ${l.replace(/^ BAD\s*/, '')}`) : []) : [];
  return { lines: [...lines, ...mended], fresh: [...new Set(fresh)], ran: Object.keys(a).length, last: now.trim().split('\n').pop() || '' };
}

// ---- sheets: one pair to a row, old left, new right ----
export function sheetsFor(out, plan, { base, query = '', size = '1920x1080', moved = {} } = {}) {
  const [W, H] = size.split('x').map(Number), shots = shotsOf(plan), PER = 4, n = Math.ceil(shots.length / PER), o = [];
  for (let a = 0; a < shots.length; a += PER) o.push({ file: path.join(out, `${plan}-${a / PER + 1}.jpg`), width: 1920, title: `${plan}, part ${a / PER + 1} of ${n}. Left: before the merge (${base}). Right: the merged game. ${PLANS[plan].about}`,
    note: `The same keys at the same frames for both, through the player's own camera${query ? ', ' + query : ''}. Time runs down the sheet. At full size: full/old/${plan}/ and full/new/${plan}/`,
    rows: [{ cols: 2, ratio: W / H, cells: shots.slice(a, a + PER).flatMap(({ t, name }) => [{ picture: path.join(out, 'full', 'old', plan, name + '.jpg'), label: 'before', text: `${name}, ${t} s` }, { picture: path.join(out, 'full', 'new', plan, name + '.jpg'), label: 'merged', text: `${name}, ${t} s${moved[name] ? `: the body lies ${moved[name]} % of the width elsewhere` : ''}` }]) }] });
  return o;
}

export async function mergeCheck({ root = '.', out, base = '223acb5', plans = ['mild', 'left', 'right', 'weave'], query = 'q=high', size = '1920x1080', checks = QUICK, again = false, cache = path.join(os.tmpdir(), 'slowheart-merge'), take = inChild, check = runChecks, lay = null, say = console.log } = {}) {
  if (!out) throw new Error('--out DIR is needed'); root = path.resolve(root); out = path.resolve(out);
  if (!fs.existsSync(path.join(root, 'index.html'))) throw new Error(`no game in ${root}: index.html is missing`);
  for (const p of plans) if (!PLANS[p]) throw new Error(`no flight plan "${p}". Known: ${Object.keys(PLANS).join(', ')}`); if (!/^\d+x\d+$/.test(size)) throw new Error('--size is WIDTHxHEIGHT');
  if (fs.existsSync(out) && fs.readdirSync(out).length) throw new Error(`${out} is not empty: name a new folder, so that old pictures cannot pass for new ones`);
  const t0 = Date.now(), sec = () => Math.round((Date.now() - t0) / 1000), old = unpack(base, (fs.mkdirSync(cache, { recursive: true }), cache)), key = tools(), list = checks === 'all' ? null : checks;
  const oldDir = p => path.join(cache, `pictures-${sha(old.id, key, size, query, p)}`), newDir = p => path.join(out, 'full', 'new', p), full = dir => p => shotsOf(p).every(s => fs.existsSync(path.join(dir(p), s.name + '.jpg'))), kept = p => fs.existsSync(path.join(oldDir(p), 'taken.json')) && full(oldDir)(p);
  const oldChecks = path.join(cache, `checks-${sha(old.id, key, String(list))}.txt`), res = { fresh: null, old: null, checks: null, before: null }, jobs = [], count = r => Object.values(r?.taken || {}).reduce((n, t) => n + Object.keys(t).length, 0);
  if (again) { for (const p of plans) fs.rmSync(oldDir(p), { recursive: true, force: true }); fs.rmSync(oldChecks, { force: true }); }
  fs.mkdirSync(out, { recursive: true }); const need = plans.filter(p => !kept(p)), dirs = (ps, dir) => Object.fromEntries(ps.map(p => [p, dir(p)]));
  jobs.push(async () => { res.fresh = await take({ game: root, dirs: dirs(plans, newDir), size, query }); say(`the merged game: ${count(res.fresh)} pictures of ${plans.length} flights${res.fresh.seconds ? ` in ${res.fresh.seconds} s` : ''}, ${sec()} s after the start`); });
  if (checks !== 'none' && (list === null || list.length)) {
    jobs.push(async () => { res.checks = await check({ root, only: list, out: path.join(out, 'checks') }); say(`checks of the merged game: ${res.checks.text.trim().split('\n').pop()}, ${sec()} s after the start`); });
    if (fs.existsSync(oldChecks)) res.before = fs.readFileSync(oldChecks, 'utf8'); else jobs.push(async () => { const r = await check({ root: old.dir, only: list, out: path.join(cache, 'checks-pictures') }); if (/\d+ of \d+ passed/.test(r.text)) { fs.writeFileSync(oldChecks, r.text); res.before = r.text; } say(`checks of ${base}: ${r.text.trim().split('\n').pop()}, ${sec()} s after the start`); });
  }
  if (need.length) jobs.push(async () => { for (const p of need) fs.rmSync(oldDir(p), { recursive: true, force: true }); res.old = await take({ game: old.dir, dirs: dirs(need, oldDir), size, query }); for (const p of need) if (full(oldDir)(p)) fs.writeFileSync(path.join(oldDir(p), 'taken.json'), JSON.stringify(res.old.taken?.[p] || {})); say(`${base}: ${count(res.old)} pictures of ${need.length} flights${res.old.seconds ? ` in ${res.old.seconds} s` : ''}, ${sec()} s after the start`); });
  else say(`the pictures of ${base} are kept from an earlier run`);
  await Promise.all([0, 1].map(async () => { for (let j; (j = jobs.shift());) await j(); })); // never more than two browsers

  // Pictures of the base into the folder, pairs counted, the place of the body compared where both games say where it is.
  const missing = [], moved = {}, far = {}, cmp = {}; let outline = null, apart = null; try { ({ outline, apart } = await import('./blind.mjs')); } catch { /* the sheets do without */ }
  for (const p of plans) {
    const was = kept(p) ? JSON.parse(fs.readFileSync(path.join(oldDir(p), 'taken.json'), 'utf8')) : {}, now = res.fresh?.taken?.[p] || {}; moved[p] = {};
    for (const { name } of shotsOf(p)) {
      const a = path.join(oldDir(p), name + '.jpg'), b = path.join(newDir(p), name + '.jpg'), to = path.join(out, 'full', 'old', p, name + '.jpg'); if (fs.existsSync(a)) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(a, to); } else missing.push(`old/${p}/${name}`); if (!fs.existsSync(b)) missing.push(`new/${p}/${name}`);
      try { if (outline && was[name]?.cam && now[name]?.cam) { const d = apart(outline(was[name]), outline(now[name])) * 100; cmp[p] = (cmp[p] || 0) + 1; if (d >= 0.1) moved[p][name] = +d.toFixed(1); far[p] = Math.max(far[p] || 0, d); } } catch { /* a game that does not say where its body is */ }
    }
  }
  const sheets = plans.flatMap(p => sheetsFor(out, p, { base, query, size, moved: moved[p] })); lay ||= (await import('./checks/sheet.mjs')).layOut; await lay(sheets);
  const stopped = [...(res.fresh?.failed || []).map(f => 'the merged game: ' + f), ...(res.old?.failed || []).map(f => base + ': ' + f)], errors = res.fresh?.errors || [];
  const said = res.checks ? against(res.checks.text, res.before) : null; if (res.checks) fs.writeFileSync(path.join(out, 'checks.txt'), `${said.lines.join('\n')}\n\n---- the merged game ----\n${res.checks.text}\n${res.before ? `---- before the merge (${base}) ----\n${res.before}` : ''}`);
  const crashed = res.checks && !/\d+ of \d+ passed/.test(res.checks.text), bad = said ? (res.before ? said.fresh : Object.keys(badLines(res.checks.text)).filter(n => badLines(res.checks.text)[n].length)) : [];
  const ok = !missing.length && !stopped.length && !errors.length && !crashed && !bad.length, lines = [
    `Merge check of ${root}, against ${base}. ${ok ? 'Nothing new is broken.' : 'NOT GOOD: see below.'}`, '',
    ...(said ? [`Checks (${list ? list.join(', ') : 'all'}): ${said.last}`, ...(crashed ? ['  tools/check.mjs did not come to an end: see checks.txt'] : []), ...said.lines.map(l => '  ' + l), ...(res.before ? [] : [`  the checks of ${base} did not run, so every bad line counts as new`]), '  all of it: checks.txt', ''] : ['Checks: not asked for', '']),
    `Flights: ${plans.join(', ')} at ${size}${query ? ', ' + query : ''}. ${sheets.length} sheets of pairs, old left, new right: ${plans.map(p => `${p}-1.jpg to ${p}-${Math.ceil(shotsOf(p).length / 4)}.jpg`).join(', ')}`,
    ...plans.map(p => `  ${p}: ${shotsOf(p).length} pictures; ${!cmp[p] ? 'where the body lies could not be compared' : far[p] >= 0.1 ? `the body lies elsewhere in ${Object.keys(moved[p]).length} of ${cmp[p]}, at most ${far[p].toFixed(1)} % of the picture's width: the merge changed where or when it leaps, or where the camera is` : `the body lies in the same place in all ${cmp[p]} that show where it is`}`),
    '  single pictures at full size: full/old/<plan>/ and full/new/<plan>/', ...(missing.length ? [`  MISSING: ${missing.join(', ')}`] : []), ...stopped.map(s => '  STOPPED: ' + s), ...errors.map(e => '  ERROR in the page of the merged game: ' + e), '', `${sec()} s in all.`];
  fs.writeFileSync(path.join(out, 'README.txt'), lines.join('\n') + '\n'); say('\n' + lines.join('\n')); say(`\nsheets and README.txt in ${out}`);
  return { ok, missing, stopped, errors, bad, sheets: sheets.map(s => s.file), seconds: sec(), took: (res.fresh ? 1 : 0) + (res.old ? 1 : 0), lines };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(SELF)) {
  if (process.argv[2] === '--shoot') { const r = await shoot(JSON.parse(process.argv[3])).catch(e => nothing(String(e.message || e).slice(0, 400))); process.send(r, () => process.exit(0)); }
  else {
    const { help } = await import('./checks/help.mjs'); help(import.meta.url);
    const { values: a } = parseArgs({ options: { root: { type: 'string', default: '.' }, out: { type: 'string' }, base: { type: 'string', default: '223acb5' }, plans: { type: 'string', default: 'mild,left,right,weave' }, query: { type: 'string', default: 'q=high' }, size: { type: 'string', default: '1920x1080' }, checks: { type: 'string' }, again: { type: 'boolean', default: false } } });
    const list = s => s.split(',').map(x => x.trim()).filter(Boolean), checks = a.checks === undefined ? QUICK : a.checks === 'all' || a.checks === 'none' ? a.checks : list(a.checks);
    try { const r = await mergeCheck({ ...a, plans: list(a.plans), checks }); process.exit(r.ok ? 0 : 1); } catch (e) { console.error(String(e.message || e)); process.exit(2); }
  }
}
