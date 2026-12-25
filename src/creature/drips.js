// The water that pours off the animal is drawn by src/fx/. creature.js still asks for drips of its own: it gets an empty, hidden object.
import { Object3D } from 'three';
export const buildDrips = () => { const o = new Object3D(); o.visible = false; return o; };
