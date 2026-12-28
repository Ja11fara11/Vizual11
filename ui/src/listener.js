const GROUPS = 8, SIZE = 64 / GROUPS;

/** Notices when the music turns into something else: the beat comes back, an instrument enters, the floor drops out. */
export class Listener {
  constructor() { this.reset(); }
  reset() { this.near = null; this.lastKick = -1; this.quiet = 0; this.since = 0; this.age = 0; this.ready = true; this.beats = 0; this.settle = 0; }

  /** Call once per frame. True at the moment of a change. */
  hear(audio, dt) {
    const hit = this.lastKick >= 0 && audio.kickCount !== this.lastKick, waited = this.quiet;
    this.lastKick = audio.kickCount;
    this.quiet = hit ? 0 : this.quiet + dt;
    this.since += dt;
    this.age += dt;
    if (hit) this.beats++;
    const now = new Float32Array(GROUPS + 2);
    for (let i = 0; i < 64; i++) now[i >> 3] += audio.spectrum[i] / SIZE;
    now[GROUPS] = audio.rms;
    now[GROUPS + 1] = this.quiet < 1.2 ? 0.6 : 0;                        // whether there is a beat counts as much as any part of the sound
    if (!this.near) { this.near = now.slice(); this.far = now.slice(); return false; }
    const quick = 1 - Math.exp(-dt / 1.2), slow = 1 - Math.exp(-dt / 9);
    let change = 0;
    if (this.settle > 0) { this.settle -= dt; this.far.set(this.near); }       // right after a change, everything still moves to its new level
    for (let i = 0; i < now.length; i++) {
      this.near[i] += (now[i] - this.near[i]) * quick;
      this.far[i] += (now[i] - this.far[i]) * slow;
      change += Math.abs(this.near[i] - this.far[i]) / now.length;
    }
    this.change = change;
    if (change < 0.035) this.ready = true;
    const drop = hit && waited > 3.5 && this.beats > 8, turn = this.ready && change > 0.055 && this.age > 6;
    if (!(drop || turn) || this.since < 6) return false;
    this.since = 0;
    this.ready = false;
    this.settle = 3;
    return true;
  }
}
