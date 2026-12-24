// Bakes every sound away from the main thread, so the loading screen never stutters.
import { RECIPES } from './bake.js';
onmessage = e => { for (const [name, make] of RECIPES) { const g = make(e.data); let r; do r = g.next(); while (!r.done); postMessage([name, r.value], r.value.map(c => c.buffer)); } postMessage(null); };
