// BASELINE interface. ctx.game has start(), restart(), pause(on), started, paused. The page behind the title flies itself.
export class Ui {
  constructor(ctx) { this.ctx = ctx; }
  build() { const g = this.ctx.game; addEventListener('pointerdown', () => { if (!g.started) g.start(); }); addEventListener('keydown', e => { if (e.repeat) return; if (!g.started && /Enter|Space/.test(e.code)) g.start(); else if (e.code === 'KeyR') g.restart(); else if (e.code === 'Escape' || e.code === 'KeyP') g.pause(!g.paused); }); }
  progress(f, text) { document.getElementById('bar').style.width = f * 100 + '%'; }
  ready() { document.getElementById('load').hidden = true; }
  failed(message) { document.getElementById('load').hidden = false; document.getElementById('msg').textContent = message; }
  update(dt) {}
}
