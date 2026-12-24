// When things happen. The opening: glide, a shape below, the breach, then free flight with a new breach now and then.
export const BREACH_AT = 17, BREACH_AGAIN = 75;
export class Director {
  constructor(ctx) { this.ctx = ctx; this.reset(); }
  reset() { this.next = BREACH_AT; this.phase = 'glide'; }
  step() { const { time, creature, flight } = this.ctx; this.phase = time < 9 ? 'glide' : time < this.next && this.next === BREACH_AT ? 'shape' : time < this.next - BREACH_AGAIN + 32 ? 'breach' : 'free';
    if (time >= this.next) { this.next = time + BREACH_AGAIN; creature.breach(flight.pos.clone(), flight.yaw); } }
}
