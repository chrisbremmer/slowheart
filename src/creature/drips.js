// The water that pours off the animal is drawn by src/fx (water, spray, mist), wherever the skin has just been. Its older, simpler drips
// stood here and were never seen: fx hid them, but they were still built and compiled at every start. This empty stand-in keeps creature.js working; both can go together.
import * as THREE from 'three';
export function buildDrips(radius, group) { const none = new THREE.Group(); none.visible = false; group.add(none); return none; }
