// Film dissolve for the cuts between title, restart and jumps: the last drawn frame stays on top and fades while the new world already flies.
export class Dissolve {
  constructor(ctx) { this.ctx = ctx; this.c = document.createElement('canvas'); this.c.id = 'cut'; this.c.hidden = true; this.g = this.c.getContext('2d', { alpha: false }); ctx.renderer.domElement.after(this.c); }
  take() {
    const { env, scene, camera, renderer } = this.ctx, v = renderer.domElement; this.anim?.cancel(); this.anim = null;
    env.render(scene, camera);   // the drawing buffer can only be copied in the same task that filled it
    this.c.width = v.width; this.c.height = v.height; this.g.drawImage(v, 0, 0); this.c.hidden = false;
  }
  fade(ms) {
    const a = this.anim = this.c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'cubic-bezier(.4,0,.3,1)', fill: 'forwards' });
    a.onfinish = () => { if (this.anim !== a) return; this.c.hidden = true; a.cancel(); this.anim = null; this.c.width = this.c.height = 1; };
  }
}
