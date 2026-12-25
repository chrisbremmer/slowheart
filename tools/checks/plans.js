// Flights that can be repeated. play.mjs flies them on the live page with real keys; other tools may fly the same keys in exact steps.
// A step is [seconds since the start, what, which]: 'down' and 'up' press a key and let it go, 'shot' takes a picture of that name.
// Steps stand in the order they happen. Loaded by node and by the page, so nothing here may import anything.
const hold = (key, ...spans) => spans.flatMap(([a, b]) => [[a, 'down', key], [b, 'up', key]]);
const shots = (...times) => times.map(t => [t, 'shot', String(t).padStart(2, '0')]);
const every = (from, to, step, f) => { const o = []; for (let i = 0; from + i * step < to - 1e-9; i++) o.push(...f(+(from + i * step).toFixed(2), i)); return o; };
const plan = (about, end, ...steps) => ({ about, end, steps: steps.flat().map(([t, ...x], i) => [[+t.toFixed(2), ...x], i]).sort((a, b) => a[0][0] - b[0][0] || a[1] - b[1]).map(s => s[0]) });
// The breach in steps of two seconds, and a few pictures before and after.
const BREACH = shots(4, 8, 12, 15, 17, 19, 21, 23, 25, 27, 29, 31, 33, 35, 37, 39, 41, 43, 46, 50, 55, 60);
const turn = key => [[2, 5], [8, 12], [15, 20], [23.5, 29.5], [33, 39], [43, 48], [52, 58]].flatMap(s => hold(key, s));

export const PLANS = {
  // The lead's own flight since the first play test. Its pictures are compared with older ones, so times and names stay as they are:
  // 39-stock and 41-flukes have always been taken at 42 s, right after the key is let go.
  mild: { about: "a careful player: short turns, one climb, one dip, two boosts; the lead's own flight, never changed", end: 62, steps: [
    [2, 'down', 'KeyD'], [3.2, 'up', 'KeyD'], [4, 'down', 'KeyA'], [5.4, 'up', 'KeyA'], [6, 'shot', '06-calm'], [7, 'down', 'ArrowUp'], [8.2, 'up', 'ArrowUp'], [9, 'down', 'ArrowDown'], [10.2, 'up', 'ArrowDown'],
    [11, 'down', 'Space'], [12.5, 'shot', '12-boost'], [12.7, 'up', 'Space'], [14, 'down', 'KeyD'], [14.6, 'up', 'KeyD'], [16, 'down', 'KeyA'], [16.8, 'up', 'KeyA'], [18.5, 'shot', '18-gather'], [21, 'shot', '21-out'],
    [22.5, 'down', 'KeyA'], [23.2, 'up', 'KeyA'], [25, 'shot', '25-rise'], [29, 'shot', '29-arch'], [31, 'down', 'KeyD'], [32, 'up', 'KeyD'], [33, 'shot', '33-head'], [34, 'shot', '34-head-in'], [35, 'shot', '35-post'], [36, 'shot', '36-neck'], [37, 'shot', '37-over'],
    [40, 'down', 'KeyD'], [42, 'up', 'KeyD'], [42, 'shot', '39-stock'], [42, 'shot', '41-flukes'], [43, 'shot', '43-tail'], [47, 'shot', '47-gone'], [50, 'down', 'Space'], [51, 'shot', '51-boost'], [52, 'up', 'Space'], [56, 'shot', '56-after']] },
  left: plan('left held for 3 to 6 seconds at a time, also through the burst, the arch and the dive', 62, turn('KeyA'), BREACH),
  right: plan('the same to the right', 62, turn('KeyD'), BREACH),
  weave: plan('never straight: left and right by turns, with a climb or a dip on every third', 62, every(1.5, 58, 3.6, (t, i) => [...hold('KeyA', [t, t + 1.4]), ...hold('KeyD', [t + 1.8, t + 3.2]), ...(i % 3 === 1 ? hold('ArrowUp', [t + 0.5, t + 1.5]) : i % 3 === 2 ? hold('ArrowDown', [t + 0.5, t + 1.6]) : [])]), BREACH),
  low: plan('down on the cloud tops: dabs of the stick, and a boost whenever there may be charge for it', 62, every(1.5, 60, 2.2, t => hold('ArrowDown', [t, t + 1])), every(6, 60, 5.5, t => hold('Space', [t, t + 1.3])), hold('KeyA', [18, 19], [30, 31]), hold('KeyD', [24, 25], [40, 41.5]), BREACH),
  lazy: plan('starts, then never touches anything', 62, BREACH),
};
// The plan by name, cut off at a time: later steps go, and keys still down then are let go at the end.
export function planned(name, until = Infinity) {
  const p = PLANS[name]; if (!p) throw new Error(`no flight plan "${name}". Known: ${Object.keys(PLANS).join(', ')}`);
  const end = Math.min(p.end, until), steps = p.steps.filter(s => s[0] <= end), down = new Set(); for (const [, what, key] of steps) if (what === 'down') down.add(key); else if (what === 'up') down.delete(key);
  return { name, about: p.about, end, steps: [...steps, ...[...down].map(k => [end, 'up', k])] };
}
