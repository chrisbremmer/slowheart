// Bakes sounds away from the main thread, so the loading screen never stutters: first what the wind needs, and all the rest when it is asked for.
import { recipes, FIRST } from './bake.js';
onmessage = ({ data: { quality, rest } }) => {
  const first = FIRST(quality); for (const [name, rate, make] of recipes(quality)) { if (first.includes(name) === rest) continue; const g = make(rate); let r; do r = g.next(); while (!r.done); postMessage([name, rate, r.value], r.value.map(c => c.buffer)); }
  if (rest) postMessage(null);
};
