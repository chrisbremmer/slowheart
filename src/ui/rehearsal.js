// Shader programs are most of a first visit. Made one by one, each at its first draw, the page waits for every one of them.
// So a part that has just been built is drawn once with the pen lifted, only to learn which programs it needs, and those are linked side by
// side in the background while the next part is being made. After that it is drawn for real, because the graphics card finishes a material
// only at its first draw; that happens in the browser's graphics process and does not hold up the page, as long as the page asks it nothing.
import * as THREE from 'three';
const nap = ms => new Promise(ok => setTimeout(ok, ms));
export class Rehearsal {
  constructor({ renderer, scene, camera }) { this.r = renderer; this.scene = scene; this.camera = camera; this.asked = new Set(); this.next = null; }
  link(pairs) { const kit = new THREE.Group(); for (const [geometry, material, Kind = THREE.Mesh] of pairs) kit.add(new Kind(geometry, material)); if (kit.children.length) this.r.compile(kit, this.camera, this.scene); }
  // A part may offer early(): [geometry, material] of everything its build() will paint with. All of them are linked before the first build().
  early(parts) { this.link(parts.flatMap(p => p.early?.() || [])); }
  // What fn would draw goes its usual way, but instead of being drawn each thing is noted, and all of it is linked at once. now() draws it.
  note(fn) {
    const r = this.r, own = r.renderBufferDirect, noted = new Map(), pairs = []; this.next = fn;
    r.renderBufferDirect = (camera, scene, geometry, material, object) => { let seen = noted.get(material); if (!seen) noted.set(material, seen = new Set()); if (seen.has(geometry)) return; seen.add(geometry); pairs.push([geometry, material, object.isPoints ? THREE.Points : object.isLine ? THREE.Line : THREE.Mesh]); };
    try { fn(); } finally { r.renderBufferDirect = own; }
    this.link(pairs);
  }
  get ready() { return this.r.info.programs.every(p => p.isReady()); }
  // Draws what was noted last, if all of it is ready and it has not been drawn yet. What fn changes in the world is for the caller's reset() to put back.
  now() {
    if (!this.next || !this.ready) return false; const fn = this.next; this.next = null;
    for (const p of this.r.info.programs) if (!this.asked.has(p)) { this.asked.add(p); p.getUniforms(); p.getAttributes(); } // the only questions that wait for an answer: all of them now, before anything is drawn that takes long
    fn(); return true;
  }
  async play(fn) { let n; do { n = this.r.info.programs.length; this.note(fn); while (!this.ready) await nap(8); } while (n !== this.r.info.programs.length); this.now(); }
}
