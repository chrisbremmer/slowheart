// Which of several pads is in the player's hands: the one that last did something. Pressing a button or clearly moving a stick
// counts; a worn stick that trembles does not. Pads that fits(pad) turns down are not looked at.
export class LatestPad {
  constructor(fits) { this.fits = fits; this.seen = []; this.at = -1; this.pressed = false; } // pressed: a button went down since the last look
  find() {
    const pads = navigator.getGamepads?.() || []; let first = -1; this.pressed = false;
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i]; if (!p || !p.connected || !this.fits(p)) { this.seen[i] = null; continue; }
      const s = this.seen[i] ||= { axes: [...p.axes], down: [] }; let did = false;
      for (let b = 0; b < p.buttons.length; b++) { const on = p.buttons[b].pressed || p.buttons[b].value > 0.5; if (on && !s.down[b]) did = this.pressed = true; s.down[b] = on; }
      for (let a = 0; a < p.axes.length; a++) if (Math.abs(p.axes[a] - s.axes[a]) > 0.3) { did = true; s.axes[a] = p.axes[a]; }
      if (did) this.at = i; if (first < 0 || (p.mapping === 'standard' && pads[first].mapping !== 'standard')) first = i;
    }
    if (!this.seen[this.at]) this.at = first; return pads[this.at] || null;
  }
  // For 'gamepaddisconnected': was it the one in use?
  lost(e) { return this.at >= 0 && (e.gamepad?.index === this.at || !navigator.getGamepads?.()[this.at]?.connected); }
}
