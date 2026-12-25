// Shader programs are most of a first visit. Made one by one, each at its first draw, the page waits for every one of them.
// So a part that has just been built is drawn once with the pen lifted, only to learn which programs it needs, and those are linked side by
// side in the background while the next part is being made. After that it is drawn for real, because the graphics card finishes a material
// only at its first draw; that happens in the browser's graphics process and does not hold up the page, as long as the page asks it nothing.
// The textures a part bakes inside its build() need programs too, one after the other. early() finds those before the first build() starts.
import * as THREE from 'three';
const nap = ms => new Promise(ok => setTimeout(ok, ms)), kind = o => o.isPoints ? THREE.Points : o.isLine ? THREE.Line : THREE.Mesh;
export class Rehearsal {
  constructor({ renderer, scene, camera }) { this.r = renderer; this.scene = scene; this.camera = camera; this.asked = new Set(); this.known = new Set(); this.next = null; this.twins = []; this.told = renderer.extensions.has('KHR_parallel_shader_compile'); }
  link(pairs) { const kit = new THREE.Group(); for (const [geometry, material, Kind = THREE.Mesh] of pairs) kit.add(new Kind(geometry, material)); if (kit.children.length) this.r.compile(kit, this.camera, this.scene); this.send(); }
  // Without this the browser may keep the orders to itself until the page asks for something, and the graphics process idles meanwhile.
  send() { this.r.getContext().flush(); }
  // Each bake is run once with a renderer that draws nothing, only to learn its materials. The program a material needs is found by its source,
  // so linking these twins links the real ones. Only for bakes that cost next to nothing without the drawing. end() lets go of the twins.
  early(bakes) {
    const r = this.r, seen = new Set(), pairs = [], none = () => {}, note = scene => scene.traverse(o => { if (o.material && !seen.has(o.material)) { seen.add(o.material); pairs.push([o.geometry, o.material]); } });
    const pretend = { capabilities: r.capabilities, extensions: r.extensions, getRenderTarget: () => null, setRenderTarget: none, setClearColor: none, clear: none, render: note };
    for (const bake of bakes) try { bake(pretend); } catch (e) { console.warn('A bake could not be rehearsed, so loading takes longer:', e); }
    this.link(pairs); this.twins = [...seen];
  }
  end() { for (const m of this.twins) m.dispose(); this.twins = []; }
  // Links what this object has been given since the last look, while the rest of it is still being made.
  seek(object) { const pairs = []; object?.traverse(o => { const m = o.material; if (m && !Array.isArray(m) && !this.known.has(m)) { this.known.add(m); pairs.push([o.geometry, m, kind(o)]); } }); if (pairs.length) this.link(pairs); }
  // What fn would draw goes its usual way, but instead of being drawn each thing is noted, and all of it is linked at once. now() draws it.
  note(fn) {
    const r = this.r, own = r.renderBufferDirect, noted = new Map(), pairs = []; this.next = fn;
    r.renderBufferDirect = (camera, scene, geometry, material, object) => { let seen = noted.get(material); if (!seen) noted.set(material, seen = new Set()); if (seen.has(geometry)) return; seen.add(geometry); pairs.push([geometry, material, kind(object)]); };
    try { fn(); } finally { r.renderBufferDirect = own; }
    this.link(pairs);
  }
  get ready() { return this.r.info.programs.every(p => p.isReady()); }
  ask(p) { if (this.asked.has(p)) return; this.asked.add(p); p.getUniforms(); p.getAttributes(); } // the only questions that wait for an answer
  // Draws what was noted last, if all of it is ready and it has not been drawn yet. What fn changes in the world is for the caller's reset() to put back.
  now() { if (this.next && this.told && this.ready) this.draw(); }
  draw() { const fn = this.next; this.next = null; for (const p of this.r.info.programs) this.ask(p); fn(); this.send(); } // all questions before anything is drawn that takes long
  // Firefox cannot say whether a program is ready, so every question there waits. One at a time, and the page can breathe in between.
  async breathe(say) { if (this.told) return; for (const p of [...this.r.info.programs]) if (!this.asked.has(p)) { this.ask(p); say?.(this.asked.size / this.r.info.programs.length); await nap(0); } }
  // say(f) hears how much of the linking is done.
  async play(fn, say) {
    let n; do { n = this.r.info.programs.length; this.note(fn); await this.breathe(say); while (!this.ready) { const all = this.r.info.programs; say?.(all.filter(p => p.isReady()).length / all.length); await nap(8); } } while (n !== this.r.info.programs.length); this.draw();
  }
}
