// Named moments: jump targets for players, the test harness and the critics. t is seconds of run time under autoplay.
// cam: 'chase' is the player's camera. A function returns {pos, look, fov} from the live context and is used by critics only.
import * as THREE from 'three';
import { SUN_DIR } from './shared.js';
const v = (x, y, z) => new THREE.Vector3(x, y, z);
const fromPlayer = (c, off, look, fov = 55) => ({ pos: c.flight.pos.clone().add(off), look: c.flight.pos.clone().add(look), fov });
const onBody = (c, s, theta, dist, along, fov, aimS = s) => {
  const a = c.creature.surface(s, theta), b = c.creature.surface(aimS, theta);
  return { pos: a.point.clone().addScaledVector(a.normal, dist).addScaledVector(a.tangent, along), look: b.point, fov };
};
export const MOMENTS = [
  { name: 'start', t: 0.5, cam: 'chase' },
  { name: 'glide', t: 5, cam: 'chase' },
  { name: 'sky-sun', t: 5, cam: c => fromPlayer(c, v(0, 40, 0), SUN_DIR.clone().multiplyScalar(1000).add(v(0, -60, 0))) },
  { name: 'sky-antisun', t: 5, cam: c => fromPlayer(c, v(0, 40, 0), SUN_DIR.clone().multiplyScalar(-1000).add(v(0, 60, 0))) },
  { name: 'sky-side', t: 5, cam: c => fromPlayer(c, v(0, 120, 0), v(-700, -40, -900)) },
  { name: 'sky-down', t: 5, cam: c => fromPlayer(c, v(0, 260, 0), v(200, -500, -700)) },
  { name: 'shape', t: 13, cam: 'chase' },
  { name: 'breach-start', t: 20.5, cam: 'chase' },
  { name: 'breach-rise', t: 23, cam: 'chase' },
  { name: 'breach-apex', t: 27, cam: 'chase' },
  { name: 'breach-over', t: 31, cam: 'chase' },
  { name: 'breach-fall', t: 38, cam: 'chase' },
  { name: 'after', t: 54, cam: 'chase' },
  { name: 'wide', t: 30, cam: c => { const f = c.creature.spine.frame(0.35); return { pos: f.pos.clone().add(v(1000, 30, 570)), look: f.pos.clone().add(v(20, -110, 20)), fov: 54 }; } },
  { name: 'eye', t: 25, cam: c => c.creature.eyeView ? c.creature.eyeView(70, 40) : onBody(c, 0.075, 1.5, 60, 20, 45) },
  { name: 'hide', t: 27, cam: c => onBody(c, 0.22, 1.0, 26, 10, 50, 0.235) },
  { name: 'hide-far', t: 27, cam: c => onBody(c, 0.25, 1.1, 170, 60, 50, 0.27) },
  { name: 'fin', t: 28, cam: c => onBody(c, 0.17, -1.8, 150, -60, 50) },
  { name: 'chain', t: 28, cam: c => c.creature.chainView ? c.creature.chainView() : onBody(c, 0.4, 0.3, 40, 0, 50) },
];
export const moment = n => MOMENTS.find(m => m.name === n);
