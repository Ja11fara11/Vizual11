const STEPS = [1, 0.85, 0.72, 0.6, 0.5, 0.42, 0.35], GOAL = 12;      // milliseconds of graphics time a preview frame may take

/** How large the preview is drawn. Weak graphics get fewer pixels rather than fewer frames. Exports are never touched. */
export class Quality {
  constructor(renderer, changed) {
    this.gl = renderer.getContext();
    this.timer = this.gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.changed = changed;
    this.waiting = [];
    this.known = new Map();          // what each look settled on
    this.step = 0;
    this.patience = 600;
    this.restart();
  }
  get scale() { return STEPS[this.step]; }
  restart() { this.gap = this.cost = this.age = 0; }
  move(step) { if (step === this.step) return; this.step = step; this.restart(); this.changed(); }

  /** Draws one frame, and learns from how long it took. `look` names what is drawn, `gap` is the time since the last one. */
  frame(look, gap, draw) {
    if (look !== this.look) { this.known.set(this.look, this.step); this.look = look; this.age = 0; this.move(this.known.get(look) ?? this.step); }
    const { gl, timer } = this, query = timer && this.waiting.length < 4 && gl.createQuery();
    if (query) { gl.beginQuery(timer.TIME_ELAPSED_EXT, query); this.waiting.push({ query, step: this.step }); }
    draw();
    if (query) gl.endQuery(timer.TIME_ELAPSED_EXT);
    while (this.waiting.length && gl.getQueryParameter(this.waiting[0].query, gl.QUERY_RESULT_AVAILABLE)) {
      const { query: done, step } = this.waiting.shift(), ms = gl.getQueryParameter(done, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(done);
      if (step === this.step && !gl.getParameter(timer.GPU_DISJOINT_EXT)) this.cost = this.cost ? this.cost + (ms - this.cost) * 0.15 : ms;
    }
    if (gap > 400) return;                                              // the window was covered, or something else held it up
    this.gap = this.gap ? this.gap + (gap - this.gap) * 0.12 : gap;
    if (++this.age < 14 || this.blind) return;
    const late = this.gap > 21, { step } = this, fits = (to) => this.cost * (STEPS[to] / STEPS[step]) ** 2 < GOAL;
    if (timer) {
      if (late && this.cost > GOAL && step < STEPS.length - 1) { let to = step + 1; while (to < STEPS.length - 1 && !fits(to)) to++; this.move(to); } else if (step && this.age > 60 && this.cost && fits(step - 1)) this.move(step - 1);
    } else if (late && step < STEPS.length - 1) {
      if (this.raised) this.patience *= 2;                             // the last step up was one too many
      this.raised = false;
      if (step === 2 && this.gap > this.first * 0.93) { this.blind = true; return this.move(0); }      // fewer pixels change nothing: the system itself draws slowly, to save power
      if (!step) this.first = this.gap;
      this.move(step + 1);
    } else if (step && !late && this.age > this.patience) { this.raised = true; this.move(step - 1); }
  }
}
