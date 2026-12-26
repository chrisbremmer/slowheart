// Shader programs are most of a first visit. Two things take long: linking a program, which the browser does on several threads at once if it
// is asked in time, and the last piece of a material, which the graphics card only builds at the material's first real draw, one after the
// other. Neither holds up the page as long as the page asks nothing. So:
// recall() asks for the programs of the whole game in the page's first second, from a list written beforehand (programs.mjs);
// early() and seek() ask for what the list did not know, as soon as a part has made it;
// note() takes a way of drawing, and now() draws from it, unseen, each thing whose program is ready, while the page goes on building.
import * as THREE from 'three';
const nap = ms => new Promise(ok => setTimeout(ok, ms)), kind = o => o.isPoints ? 1 : o.isLine ? 2 : 0;
const STUCK = 30000; // ms without one more thing drawn
const KINDS = [THREE.Mesh, THREE.Points, THREE.Line], LEVELS = ['high', 'medium', 'low'], SOME = new THREE.BufferAttribute(new Float32Array(9), 3), SOME4 = new THREE.BufferAttribute(new Float32Array(12), 4);
export class Rehearsal {
  constructor({ renderer, scene, camera }) {
    this.r = renderer; this.scene = scene; this.camera = camera; this.asked = new Set(); this.known = new Set(); this.drawn = new Set(); this.next = null; this.twins = []; this.listed = this.stale = 0;
    this.told = renderer.extensions.has('KHR_parallel_shader_compile'); // Firefox cannot say whether a program is ready: there every question waits for its answer
  }
  link(list) { const kit = new THREE.Group(); for (const [geometry, material, k = 0] of list) kit.add(new KINDS[k](geometry, material)); if (kit.children.length) this.r.compile(kit, this.camera, this.scene); this.send(); }
  // Without this the browser may keep the orders to itself until the page asks for something, and the graphics process idles meanwhile.
  send() { this.r.getContext().flush(); }
  // The list holds the shader sources of everything the game draws at this level. A twin of each material is linked here, and the real material
  // finds that program by its source. What comes from a file whose length has changed since the list was written is left out, and no list at
  // all, or none within a second, only means that everything is linked as it turns up. Not where programs are linked one after the other anyway.
  async recall(level) {
    if (!this.told) return;
    try {
      const got = await Promise.race([window.shBoot?.list, nap(1000)]); if (!got) throw new Error('it is not here');
      const { files, text, programs } = got, n = LEVELS.indexOf(level), home = new URL('../../', import.meta.url).href;
      const long = new Map(performance.getEntriesByType('resource').map(e => [e.name.split('?')[0], e.decodedBodySize])), same = Object.entries(files).map(([f, bytes]) => (long.get(home + f) || bytes) === bytes), mine = programs.filter(p => p.q.includes(n));
      const list = mine.filter(p => p.from.every(i => same[i])).map(({ q, from, v, f, has, kind, ...rest }) => {
        const m = new THREE.ShaderMaterial({ ...rest, vertexShader: v.map(i => text[i]).join('\n'), fragmentShader: f.map(i => text[i]).join('\n') }), g = new THREE.BufferGeometry(); this.twins.push(m);
        if (has & 1) g.setAttribute('position', SOME); if (has & 2) g.setAttribute('normal', SOME); if (has & 12) g.setAttribute('color', has & 8 ? SOME4 : SOME); return [g, m, kind];
      });
      this.listed = list.length; this.stale = mine.length - list.length; this.link(list);
    } catch (e) { console.info('Loading without the list of shader programs: ' + e.message); }
  }
  // Each bake is run once with a renderer that draws nothing, only to learn its materials, and twins of those are linked: the textures a part
  // bakes inside its build() need programs too, one after the other. Only for bakes that cost next to nothing without the drawing.
  early(bakes) {
    const r = this.r, seen = new Set(), list = [], none = () => {}, note = scene => scene.traverse(o => { if (o.material && !seen.has(o.material)) { seen.add(o.material); list.push([o.geometry, o.material]); } });
    const pretend = { capabilities: r.capabilities, extensions: r.extensions, getRenderTarget: () => null, setRenderTarget: none, setClearColor: none, clear: none, render: note };
    for (const bake of bakes) try { bake(pretend); } catch (e) { console.warn('A bake could not be rehearsed, so loading takes longer:', e); }
    this.link(list); this.twins.push(...seen);
  }
  // Lets go of the twins: a program that a real material has taken stays, the others go.
  end() { for (const m of this.twins) m.dispose(); this.twins = []; this.next = null; this.drawn.clear(); }
  // Links what this object has been given since the last look, while the rest of it is still being made.
  seek(object) { const list = []; object?.traverse(o => { const m = o.material; if (m && !Array.isArray(m) && !this.known.has(m)) { this.known.add(m); list.push([o.geometry, m, kind(o)]); } }); if (list.length) this.link(list); }
  // Runs fn with another pen, which is handed every single draw instead of the graphics card.
  trace(fn, pen) { const r = this.r, own = r.renderBufferDirect; r.renderBufferDirect = (...a) => pen(own, a); try { fn(); } finally { r.renderBufferDirect = own; } this.send(); }
  // fn is what now() draws from here on. First with the pen lifted, only to learn which programs it needs: those are asked for all at once.
  note(fn) { const seen = new Set(), list = []; this.next = fn; this.trace(fn, (own, [, , geometry, material, object]) => { const key = material.id + ' ' + geometry.id; if (!seen.has(key)) { seen.add(key); list.push([geometry, material, kind(object)]); } }); this.link(list); }
  ask(p) { if (this.asked.has(p)) return; this.asked.add(p); p.getUniforms(); p.getAttributes(); } // the only questions that wait for an answer
  // Draws for real what is ready and has not been drawn yet, everything once, and says how much is still missing.
  // All questions come before anything is drawn: an answer also waits for whatever the graphics card was given before it.
  // What fn changes in the world is for the caller's reset() to put back.
  now() { if (!this.next || !this.told) return 0; for (const p of this.r.info.programs) if (p.isReady()) this.ask(p); return this.draw(); }
  draw() {
    const r = this.r, late = []; let left = 0;
    this.trace(this.next, (own, a) => {
      const [, , geometry, material, object] = a, key = material.id + ' ' + geometry.id + ' ' + material.side + ' ' + (r.getRenderTarget()?.texture.id ?? 0); if (this.drawn.has(key)) return;
      const p = r.properties.get(material).currentProgram; if (!p) late.push([geometry, material, kind(object)]); if (!p || !this.asked.has(p)) { left++; return; }
      this.drawn.add(key); own(...a);
    });
    if (late.length) this.link(late); return left;
  }
  // Where every question waits: one at a time, so that the page can breathe in between.
  async breathe(say) { if (this.told) return; for (const p of [...this.r.info.programs]) if (!this.asked.has(p)) { this.ask(p); say?.(this.asked.size / this.r.info.programs.length); await nap(0); } }
  // Everything fn draws, linked and drawn once. say(f) hears how far it is. A lost graphics card ends it (the page says so itself), and should
  // nothing become ready for a very long time, all of it is drawn the plain way, which waits for whatever is missing.
  async play(fn, say) {
    this.note(fn);
    for (let had = -1, since = 0; ;) {
      await this.breathe(say); const left = this.told ? this.now() : this.draw(), got = this.drawn.size; say?.(got / (got + left || 1)); if (!left || this.r.getContext().isContextLost()) return;
      if (got !== had) { had = got; since = performance.now(); } else if (performance.now() - since > STUCK) { console.warn('Shader programs took too long to get ready: drawing all of it at once.'); fn(); return; }
      await nap(this.told ? 30 : 0);
    }
  }
}
