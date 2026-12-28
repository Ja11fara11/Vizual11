import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/** WCAG 2.3.1 counts a flash as two opposing changes of at least a tenth of full brightness, the darker side below 0.8,
    or two changes to or from a saturated red. Up to three in any second are safe, and so are more of them in less
    than a quarter of any window a third as wide and high as the picture. These numbers stay a little on the safe side. */
const CELLS = 1296, code = /* glsl */`
  #define STEP 0.090          // a change counts from here
  #define RED_STEP 0.055
  #define ROOM 0.072          // how much a cell that has used up its flashes may still brighten
  #define SECOND 1.02
  #define SHARE 0.18          // of a window
  #define SEEN 0              // what is remembered about every cell, four times: the brightness and the red that were seen, and those that were asked for
  #define SEEN_RED 1
  #define ASKED 2
  #define ASKED_RED 3
  uniform sampler2D tSeen, tAsked, tState, tFlicker, tArea, tReach, tGain;
  uniform float uDt, uTime, uOn, uGate; uniform bool uFresh; uniform vec2 uWin;
  ivec2 grid() { return textureSize(tSeen, 0); }
  /** [0] direction, last extreme, first extreme, a note. [1] ages of the last four changes. [2] of the three before, and since when nothing was held down. */
  vec4 kept(ivec2 c, int what, int i) { return texelFetch(tState, ivec2((c.x + what * grid().x) * 3 + i, c.y), 0); }
`;
export const luma = 'float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }';
/** Fills the cells with the average brightness and redness of a picture. `c` is the colour of one spot at `uv`. */
export const measure = (c) => /* glsl */`
  ${luma}
  uniform vec2 uCells; uniform int uTaps;
  void main() {
    vec2 sum = vec2(0.0);
    for (int i = 0; i < uTaps * uTaps; i++) { vec2 uv = (floor(gl_FragCoord.xy) + (vec2(i % uTaps, i / uTaps) + 0.5) / float(uTaps)) / uCells; ${c} sum += vec2(luma(c), max(0.0, c.r - c.g - c.b) * smoothstep(0.76, 0.80, c.r / max(1e-4, c.r + c.g + c.b))); }
    gl_FragColor = vec4(sum / float(uTaps * uTaps), 0.0, 1.0);
  }`;

/** Lets large areas flash at most three times in any second. Where more is asked for, the brightness stays in a narrow band:
    hits are held down, and the dark between them is lifted as far as there is something to lift. Kicks still come through, so the beat stays and the flicker goes.
    It works on the graphics card alone, in a picture of 1296 cells, so it acts in the same frame and costs next to nothing. */
export class FlashGuard {
  constructor(engine) {
    this.engine = engine;
    const kind = { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }, target = (more) => new THREE.WebGLRenderTarget(4, 4, { ...kind, ...more }), v = (value) => ({ value });
    this.asked = target(); this.seen = target(); this.reach = target(); this.flicker = target({ type: THREE.UnsignedByteType });
    this.state = [target(), target()]; this.area = [target(), target()];
    this.gain = [0, 1].map(() => target({ type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }));       // how bright, how much red is softened, and the band of each cell
    this.shared = { tSeen: v(this.seen.texture), tAsked: v(null), tState: v(null), tFlicker: v(this.flicker.texture), tArea: v(null), tReach: v(this.reach.texture), tGain: v(null), tPicture: v(null), uCells: v(new THREE.Vector2(1, 1)), uTaps: v(8), uDt: v(0), uTime: v(0), uOn: v(1), uGate: v(0), uFresh: v(true), uWin: v(new THREE.Vector2(1, 1)) };
    const pass = (body) => new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.shared, vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: `${code}\n${body}`, depthTest: false, depthWrite: false, blending: THREE.NoBlending }));

    this.look = pass(/* glsl */`
      uniform sampler2D tPicture;
      ${measure('vec3 c = textureLod(tPicture, uv, 0.0).rgb; c *= c * (c * 0.305306 + 0.682171) + 0.012523;')}`);       // sRGB to light, to within 0.002

    this.count = pass(/* glsl */`
      void main() {
        ivec2 p = ivec2(gl_FragCoord.xy); int column = p.x / 3, across = grid().x, what = column / across; ivec2 cell = ivec2(column % across, p.y); bool red = what == SEEN_RED || what == ASKED_RED;
        vec2 seen = texelFetch(tSeen, cell, 0).rg, now = what < ASKED ? seen : texelFetch(tAsked, cell, 0).rg; vec4 given = texelFetch(tGain, cell, 0);
        vec4 a = vec4(0.0, 9.0, -9.0, what == SEEN ? 1.0 : 0.0), near = vec4(99.0), far = near;
        if (!uFresh) { a = kept(cell, what, 0); near = kept(cell, what, 1) + uDt; far = kept(cell, what, 2) + uDt; }
        float v = red ? now.g : now.r, size = red ? RED_STEP : STEP, dark = red ? 9.0 : 0.8, before = a.x;
        if (a.x <= 0.0) { a.y = min(a.y, v); if (v - a.y >= size && a.y < dark) a.x = 1.0; } else { a.y = max(a.y, v); if (a.y - v >= size && v < dark) a.x = -1.0; }
        if (before == 0.0 && a.x == 0.0) { a.z = max(a.z, v); if (a.z - v >= size && v < dark) a.x = -1.0; }
        // Notes: the most that was ever held back, for the report, and how dark it was lately.
        if (what == SEEN) a.w = min(a.w, given.x); else if (what == SEEN_RED) a.w = max(a.w, given.y); else if (what == ASKED) a.w = min(seen.r, a.w + uDt * 0.4);
        if (given.x < 0.99) far.w = 0.0;
        if (a.x != before) { a.y = v; far = vec4(near.w, far.xy, far.w); near = vec4(0.0, near.xyz); }
        gl_FragColor = p.x % 3 == 0 ? a : p.x % 3 == 1 ? near : far;
      }`);

    // Which cells flicker (brightness, red), and which did so more than is safe.
    this.mark = pass(/* glsl */`
      void main() {
        ivec2 c = ivec2(gl_FragCoord.xy); vec4 l = kept(c, SEEN, 2), r = kept(c, SEEN_RED, 2);
        gl_FragColor = vec4(l.x <= SECOND || kept(c, ASKED, 2).z <= 1.0, r.x <= SECOND || kept(c, ASKED_RED, 2).z <= 1.0, l.z < 0.995, r.z < 0.995);
      }`);
    // For every window: how much of it that is, the worst that was let through, and when that was too much.
    this.sum = pass(/* glsl */`
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy), win = ivec2(uWin), o = min(at, grid() - win); vec4 s = vec4(0.0), last = uFresh ? vec4(0.0, 0.0, 0.0, -1.0) : texelFetch(tArea, at, 0);
        for (int y = 0; y < win.y; y++) for (int x = 0; x < win.x; x++) s += texelFetch(tFlicker, o + ivec2(x, y), 0);
        s /= uWin.x * uWin.y; float worst = max(s.z, s.w);
        gl_FragColor = vec4(s.xy, max(last.z, worst), last.w >= 0.0 || worst <= 0.25 ? last.w : uTime);
      }`);
    this.spread = pass(/* glsl */`
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy), win = ivec2(uWin), last = grid() - win; vec2 most = vec2(0.0);
        for (int y = 0; y < win.y; y += 2) for (int x = 0; x < win.x; x += 2) { ivec2 o = at - ivec2(x, y); if (o.x >= 0 && o.y >= 0 && o.x <= last.x && o.y <= last.y) most = max(most, texelFetch(tArea, o, 0).rg); }
        gl_FragColor = vec4(most, 0.0, 1.0);
      }`);

    // How dark and how bright a cell may be. Going dark is always allowed, because nothing can light up a black picture,
    // so before it may brighten again, there must be room for the dark that follows. Regular pulses tell how soon that will be.
    // The lowest of nine neighbours counts, because the picture is dimmed smoothly between cells.
    this.hold = pass(/* glsl */`
      vec2 band(ivec2 c) {
        vec4 a = kept(c, SEEN, 0), near = kept(c, SEEN, 1), far = kept(c, SEEN, 2); vec2 b = vec2(0.0, 9.0); bool held = false;
        if (texelFetch(tReach, c, 0).r > SHARE) {
          float lit = near.y - near.x, before = near.w - near.z, soon = abs(lit - before) < 0.12 * max(lit, before) ? min(0.4, 0.9 * min(lit, before)) : 0.0, lately = kept(c, ASKED, 0).w;
          if (kept(c, ASKED, 0).x > 0.0) soon = max(0.0, soon - kept(c, ASKED, 1).x);               // it has been bright for a while already
          if (kept(c, ASKED, 2).z <= 1.0 && uGate < 0.5) { b = vec2(lately + 0.5 * ROOM, a.x < 0.0 ? lately + ROOM : 9.0); held = true; }
          if (a.x < 0.0 && far.x + soon <= SECOND) { b.y = min(b.y, a.y + ROOM); held = true; }
        }
        if (!held && far.w < 0.35 && uGate < 0.5) b = texelFetch(tGain, c, 0).ba + uDt * vec2(-0.8, 0.8);      // lets go gently
        return clamp(vec2(min(b.x, b.y), b.y), 0.0, 9.0);
      }
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy), last = grid() - 1; vec4 k = vec4(1.0, 0.0, 0.0, 9.0);
        if (!uFresh && uOn > 0.0) {
          k = vec4(9.0, 0.0, band(at));
          for (int i = 0; i < 9; i++) {
            ivec2 c = clamp(at + ivec2(i % 3, i / 3) - 1, ivec2(0), last); vec2 b = band(c); float want = max(1e-4, texelFetch(tAsked, c, 0).r);
            k.x = min(k.x, want > b.y ? b.y / want : want < b.x ? min(2.5, b.x / want) : 1.0);
            if (texelFetch(tReach, c, 0).g > SHARE && (kept(c, SEEN_RED, 2).x <= SECOND || kept(c, ASKED_RED, 2).z <= 1.0)) k.y = 1.0;
          }
          k.y = max(k.y, texelFetch(tGain, at, 0).y - uDt * 0.35);
        }
        gl_FragColor = k;
      }`);
    this.passes = [this.look, this.count, this.mark, this.sum, this.spread, this.hold];
    this.reset();
  }

  get texture() { return this.gain[0].texture; }
  reset() { this.shared.uFresh.value = true; this.time = 0; this.since = 9; }
  fit() {
    const { width, height } = this.engine.picture, across = Math.min(96, Math.max(14, Math.round(Math.sqrt((CELLS * width) / height)))), down = Math.min(96, Math.max(14, Math.round(CELLS / across)));
    this.shared.uTaps.value = Math.min(16, Math.max(4, Math.round(width / across / 5)));
    if (this.across === across && this.down === down) return;
    Object.assign(this, { across, down });
    for (const t of [this.asked, this.seen, this.reach, this.flicker, ...this.area, ...this.gain]) t.setSize(across, down);
    for (const t of this.state) t.setSize(across * 12, down);
    this.shared.uCells.value.set(across, down);
    this.shared.uWin.value.set(Math.ceil(across / 3), Math.ceil(down / 3));
    this.reset();
  }
  draw(pass, target) { this.engine.renderer.setRenderTarget(target); pass.render(this.engine.renderer); }
  /** Reads the newest of two pictures and draws the next one. */
  next(pass, pair, name) { this.shared[name].value = pair[0].texture; this.draw(pass, pair[1]); pair.reverse(); this.shared[name].value = pair[0].texture; }

  /** Before the picture is finished: how much of it may be seen. `measure` draws the cells that are asked for. */
  before(dt, on, hit, measure) {
    const u = this.shared;
    this.fit();
    this.since += dt;
    if ((hit && this.since > 0.36) || this.since > 0.75) this.since = 0;
    Object.assign(u.uDt, { value: dt }); u.uOn.value = on ? 1 : 0; u.uGate.value = this.since < 0.06 ? 1 : 0;
    u.tAsked.value = (on ? this.asked : this.seen).texture;
    u.tState.value = this.state[0].texture;
    if (on) measure(this.asked);
    this.next(this.hold, this.gain, 'tGain');
  }
  /** Afterwards: what was really seen, and what it adds up to. */
  after(dt) {
    const u = this.shared;
    u.uTime.value = this.time += dt;
    u.tPicture.value = this.engine.picture.texture;
    this.draw(this.look, this.seen);
    this.next(this.count, this.state, 'tState');
    this.draw(this.mark, this.flicker);
    this.next(this.sum, this.area, 'tArea');
    this.draw(this.spread, this.reach);
    u.uFresh.value = false;
  }

  /** How much of the picture is clearly held back now, from 0 to 1. Read in the background, so nothing waits for it. */
  async holding() {
    const gain = new Uint16Array(this.across * this.down * 4);
    await this.engine.renderer.readRenderTargetPixelsAsync(this.gain[0], 0, 0, this.across, this.down, gain);
    let held = 0;
    for (let i = 0; i < gain.length; i += 4) if (THREE.DataUtils.fromHalfFloat(gain[i]) < 0.7) held++;
    return held / (this.across * this.down);
  }

  /** What happened since the start: `worst` is the largest part of a window that flashed more than three times in a second,
      `at` when that first was too much, and `acted` whether anything was held back. */
  report() {
    const { renderer } = this.engine, wide = this.across * 12, area = new Float32Array(this.across * this.down * 4), state = new Float32Array(wide * this.down * 4);
    renderer.readRenderTargetPixels(this.area[0], 0, 0, this.across, this.down, area);
    renderer.readRenderTargetPixels(this.state[0], 0, 0, wide, this.down, state);
    let worst = 0, at = Infinity, least = 1, red = 0;
    for (let i = 0; i < area.length; i += 4) { worst = Math.max(worst, area[i + 2]); if (area[i + 3] >= 0) at = Math.min(at, area[i + 3]); }
    for (let y = 0; y < this.down; y++) for (let x = 0; x < this.across; x++) { const i = (y * wide + x * 3) * 4 + 3; least = Math.min(least, state[i]); red = Math.max(red, state[i + this.across * 12]); }
    return { passed: worst <= 0.25, worst, at: Number.isFinite(at) ? at : null, acted: least < 0.97 || red > 0.05, least, red };
  }
}
