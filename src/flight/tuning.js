// Every number that shapes the feel. Metres, seconds, radians.
const DEG = Math.PI / 180;
export const T = {
  // speed
  cruise: 62, minSpeed: 38, diveG: 24, climbG: 13,              // diving pays more than climbing costs
  dragLin: 0.12, dragQuad: 0.0009, recover: 0.55,               // extra speed lingers; lost speed comes back quickly
  // turning: yaw rate at full bank by speed
  turnAt: [[38, 0.92], [62, 0.86], [100, 0.64], [150, 0.45], [200, 0.36]],
  bankSlow: 60 * DEG, bankFast: 74 * DEG, rollW: 6.4, rollZ: 0.80, rudder: 0.32, pullInTurn: 0.25,
  turnBleed: 5, turnBleedFast: 0.16,
  // climbing and diving: the stick asks for an angle, letting go asks for level
  climb: 38 * DEG, dive: 50 * DEG, pitchW: 3.5, pitchWFast: 2.7, pitchZ: 0.9,
  gripSlow: 5.2, gripFast: 3.4,                                 // how fast the path follows the nose
  hands: 26,
  // boost
  punch: 95, punchTime: 0.16, thrust: 36, thrustTop: 205, drain: 0.26, light: 0.12, relight: 0.3, minBurn: 0.35,
  // skimming
  skimFar: 45, skimNear: 4, skimRate: 0.42, cloudRate: 0.23, skimPower: 1.7, draftFar: 115, draftNear: 25,
  // the soft walls
  body: 2.5, wallRate: 1.6, wallFloor: 2, deckGap: 10, deckDip: 6, deckLook: 0.9, deckLow: -70, ceiling: 620, ceilingTop: 860,
  // camera
  fovSlow: 58, fovFast: 84, span: 10, sizeSlow: 0.086, sizeFast: 0.071, low: 0.34, tilt: 15.5 * DEG,
  orbitW: 4.1, lead: 0.2, camRoll: 0.31,
};
export function turnRate(v) { const a = T.turnAt; if (v <= a[0][0]) return a[0][1]; for (let i = 1; i < a.length; i++) if (v < a[i][0]) { const t = (v - a[i - 1][0]) / (a[i][0] - a[i - 1][0]); return a[i - 1][1] + (a[i][1] - a[i - 1][1]) * t; } return a[a.length - 1][1]; }
