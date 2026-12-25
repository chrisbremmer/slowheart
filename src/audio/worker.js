// Bakes every sound away from the main thread, so the loading screen never stutters.
import { recipes } from './bake.js';
onmessage = e => { for (const [name, rate, make] of recipes(e.data)) { const g = make(rate); let r; do r = g.next(); while (!r.done); postMessage([name, rate, r.value], r.value.map(c => c.buffer)); } postMessage(null); };
