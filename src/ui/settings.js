// The player's choices. ctx.settings is one plain object that every part may read at any time:
//   sound (bool), sensitivity (0.5..1.5, 1 is normal), invertY (bool), reducedShake (bool), quality ('low' | 'medium' | 'high')
// ctx.events fires 'settings' after each change, with event.key naming what changed.
const KEY = 'slowheart.settings', LEVELS = ['low', 'medium', 'high'];
const calm = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
// A phone starts on low; the player can raise it. The size test leaves tablets and touch laptops on high.
export const isPhone = () => { try { return matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600; } catch { return false; } };
export const DEFAULTS = () => ({ sound: true, sensitivity: 1, invertY: false, reducedShake: calm(), quality: isPhone() ? 'low' : 'high' });

const VALID = {
  sound: v => typeof v === 'boolean', invertY: v => typeof v === 'boolean', reducedShake: v => typeof v === 'boolean',
  sensitivity: v => Number.isFinite(v) && v >= 0.5 && v <= 1.5, quality: v => LEVELS.includes(v),
};
// Safe to call before anything else exists, for example to pick the quality before the world is built.
export function loadSettings() {
  const s = DEFAULTS();
  try { const o = JSON.parse(localStorage.getItem(KEY)) || {}; for (const k in VALID) if (VALID[k](o[k])) s[k] = o[k]; } catch { /* private window or sandbox: play with the defaults */ }
  return s;
}
export function saveSettings(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* the choice still holds until the page closes */ } }
