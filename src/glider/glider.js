// BASELINE glider. Nose toward -Z, right wing toward +X, about 10 m span, origin at the centre of mass.
import * as THREE from 'three';
export async function buildGlider(ctx) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -2.4, -5, 0.5, 1.2, 0, 0.25, 0.8, 0, 0, -2.4, 0, 0.25, 0.8, 5, 0.5, 1.2], 3)); g.computeVertexNormals();
  const object = new THREE.Group(); object.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x8a5a3a, side: THREE.DoubleSide })));
  return { object, update(dt, flight) {} };
}
