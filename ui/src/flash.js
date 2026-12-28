import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/** WCAG 2.3.1 counts a flash as two opposing changes of at least a tenth of full brightness, the darker side below 0.8,
    or two changes between a saturated red and a clearly different colour, at any brightness. A red that gets a little brighter and darker is still the same red,
    but here one that falls below a fifth counts as gone, although the text would let it pass.
    Up to three in any second are safe, and so are more of them in less than a quarter of any window a third as wide and high as the picture.
    These numbers stay a little on the safe side. */
const CELLS = 1296, code = /* glsl */`
  #define STEP 0.090          // a change counts from here
  #define RED 0.79            // so much red in a colour makes it a saturated red
  #define AWAY 0.19           // and so far from there, in CIE 1976 u'v', it is another colour
  #define LESS 5.0            // or so many times weaker it is nearly gone
  #define ROOM 0.072          // how much a cell that has used up its flashes may still change
  #define SECOND 1.002
  #define SHARE 0.18          // of a window may flash too often before anything is held
  #define FAR 6               // how many cells around it soften with a cell
  #define SEEN 0              // what is remembered about every cell, four times: the brightness and the red that were seen, and those that were asked for
  #define SEEN_RED 1
  #define ASKED 2
  #define ASKED_RED 3
  uniform sampler2D tSeen, tAsked, tState, tFlicker, tArea, tReach, tGain;
  uniform float uDt, uTime, uOn, uGate; uniform bool uFresh; uniform vec2 uWin;
  ivec2 grid() { return textureSize(tSeen, 0); }
  /** [0] direction, last extreme, the one before it, a note; for red see below. [1] ages of the last four changes. [2] of the three before, and since when nothing was held down. */
  vec4 kept(ivec2 c, int what, int i) { return texelFetch(tState, ivec2((c.x + what * grid().x) * 3 + i, c.y), 0); }
  /** How long it will stay bright, or red, if it does so now. Regular pulses tell. */
  float lasts(vec4 near) { float lit = near.y - near.x, before = near.w - near.z; return min(0.4, (abs(lit - before) < 0.12 * max(lit, before) ? 0.9 : 0.5) * min(lit, before)); }
  /** Where a colour lies, and how much of it is red. Seen with a little light in the room, so black has a place too and the darkest red is close to it. */
  vec3 place(vec3 c) { float red = c.r / max(1e-5, c.r + c.g + c.b); vec3 m = (c + 0.01) * mat3(0.4124564, 0.3575761, 0.1804375, 0.2126729, 0.7151522, 0.0721750, 0.0193339, 0.1191920, 0.9503041); return vec3(vec2(4.0, 9.0) * m.xy / (m.x + 15.0 * m.y + 3.0 * m.z), red); }
  /** What a cell remembers of red, with the next colour: whether it is red, where that lies, and how strong it was at most, or how weak it was since. */
  vec4 redder(vec4 a, vec3 c, float ease) {
    vec3 spot = place(c); float much = max(0.0, c.r - c.g - c.b) + 0.01; bool other = distance(spot.xy, a.yz) > AWAY;
    if (a.x > 0.0) { a.w = max(a.w, much); if (other || much * LESS < a.w) return vec4(-1.0, a.yz, other ? 0.0 : much); return spot.z < RED ? a : vec4(1.0, spot.xy, a.w); }
    a.w = a.x == 0.0 || other ? 0.0 : min(a.w, much);
    return spot.z >= RED - ease && much * (1.0 + 5.0 * ease) > max(0.03, a.w * LESS) ? vec4(1.0, spot.xy, much) : a;
  }
  bool strobes(ivec2 c) { return kept(c, ASKED_RED, 2).z + uDt <= SECOND; }
  /** Red comes again in this picture, and would be one time too many: either now, or when it goes again. */
  bool reddens(ivec2 c) {
    vec4 a = kept(c, SEEN_RED, 0), far = kept(c, SEEN_RED, 2) + uDt;
    return a.x < 0.0 && redder(a, texelFetch(tAsked, c, 0).rgb, 0.01).x > 0.0 && min(far.y, far.x + lasts(kept(c, SEEN_RED, 1))) <= SECOND;
  }
`;
export const luma = 'float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }';
/** Fills the cells with the average colour of a picture, and how bright that is. `c` is the light of one spot at `uv`. */
export const measure = (c) => /* glsl */`
  ${luma}
  uniform vec2 uCells; uniform int uTaps;
  void main() {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < uTaps * uTaps; i++) { vec2 uv = (floor(gl_FragCoord.xy) + (vec2(i % uTaps, i / uTaps) + 0.5) / float(uTaps)) / uCells; ${c} sum += c; }
    sum /= float(uTaps * uTaps); gl_FragColor = vec4(sum, luma(sum));
  }`;

/** Lets large areas flash at most three times in any second. Where more is asked for, the brightness stays in a narrow band, by holding on to the last picture there:
    what stands still looks the same as ever, and what jumps moves softly instead. Kicks still come through, so the beat stays and the flicker goes.
    It works on the graphics card alone, in a picture of 1296 cells, so it acts in the same frame and costs next to nothing. */
export class FlashGuard {
  constructor(engine) {
    this.engine = engine;
    const kind = { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }, target = (more) => new THREE.WebGLRenderTarget(4, 4, { ...kind, ...more }), v = (value) => ({ value });
    this.asked = target(); this.seen = target(); this.reach = target(); this.flicker = target({ type: THREE.UnsignedByteType });
    this.state = [target(), target()]; this.area = [target(), target()];
    this.gain = [0, 1].map(() => target({ type: THREE.HalfFloatType }));       // how much of the last picture must stay, how much red is softened, and the band of each cell
    this.soft = target({ type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });      // the first two, spread out smoothly
    this.shared = { tSeen: v(this.seen.texture), tAsked: v(null), tState: v(null), tFlicker: v(this.flicker.texture), tArea: v(null), tReach: v(this.reach.texture), tGain: v(null), tPicture: v(null), uCells: v(new THREE.Vector2(1, 1)), uTaps: v(8), uDt: v(0), uTime: v(0), uOn: v(1), uGate: v(0), uFresh: v(true), uWin: v(new THREE.Vector2(1, 1)) };
    const pass = (body) => new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.shared, vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: `${code}\n${body}`, depthTest: false, depthWrite: false, blending: THREE.NoBlending }));

    this.look = pass(/* glsl */`
      uniform sampler2D tPicture;
      ${measure('vec3 c = textureLod(tPicture, uv, 0.0).rgb; c *= c * (c * 0.305306 + 0.682171) + 0.012523;')}`);       // sRGB to light, to within 0.002

    this.count = pass(/* glsl */`
      void main() {
        ivec2 p = ivec2(gl_FragCoord.xy); int column = p.x / 3, across = grid().x, what = column / across; ivec2 cell = ivec2(column % across, p.y); bool red = what == SEEN_RED || what == ASKED_RED;
        vec4 now = what < ASKED ? texelFetch(tSeen, cell, 0) : texelFetch(tAsked, cell, 0), a = vec4(0.0, 9.0, -9.0, 0.0), near = vec4(99.0), far = near;
        if (!uFresh) { a = kept(cell, what, 0); near = kept(cell, what, 1) + uDt; far = kept(cell, what, 2) + uDt; }
        float v = now.a, before = a.x, reached = a.y;
        if (red) a = redder(a, now.rgb, 0.0);
        else if (a.x <= 0.0) { a.y = min(a.y, v); if (v - a.y >= STEP && a.y < 0.8) a.x = 1.0; } else { a.y = max(a.y, v); if (a.y - v >= STEP && v < 0.8) a.x = -1.0; }
        if (!red && before == 0.0 && a.x == 0.0) { a.z = max(a.z, v); if (a.z - v >= STEP && v < 0.8) a.x = -1.0; }
        if (what == ASKED) a.w = min(v, a.w + uDt * 0.4);            // how dark it was lately
        if (texelFetch(tReach, cell, 0).b > 0.01) far.w = 0.0;
        if (a.x != before) { if (!red) { if (before + a.x >= 0.0) a.z = reached; a.y = v; } far = vec4(near.w, far.xy, far.w); near = vec4(0.0, near.xyz); }
        else if (!red && a.x != 0.0 && a.y != reached && abs(reached - a.z) < 1.2 * STEP) near.x = 0.0;        // a step that was hardly one goes on: then it happens now, not when it began
        gl_FragColor = p.x % 3 == 0 ? a : p.x % 3 == 1 ? near : far;
      }`);

    // Which cells flash too often, or would now if nothing held them (brightness, red), and which were seen to.
    this.mark = pass(/* glsl */`
      void main() {
        ivec2 c = ivec2(gl_FragCoord.xy); float l = kept(c, SEEN, 2).z, r = kept(c, SEEN_RED, 2).z;
        gl_FragColor = uFresh ? vec4(0.0) : vec4(l < 0.995 || texelFetch(tGain, c, 0).x > 0.02, strobes(c) || reddens(c) || r + uDt <= SECOND || (kept(c, SEEN_RED, 0).x > 0.0 && kept(c, SEEN_RED, 2).y + uDt <= SECOND), l < 0.995, r < 0.995);
      }`);
    // For every window: how much of it that is, the worst that was let through, and when that was too much.
    this.sum = pass(/* glsl */`
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy), win = ivec2(uWin), o = min(at, grid() - win); vec4 s = vec4(0.0), last = uFresh ? vec4(0.0, 0.0, 0.0, -1.0) : texelFetch(tArea, at, 0);
        for (int y = 0; y < win.y; y++) for (int x = 0; x < win.x; x++) s += texelFetch(tFlicker, o + ivec2(x, y), 0);
        s /= uWin.x * uWin.y; float worst = max(s.z, s.w);
        gl_FragColor = vec4(s.xy, max(last.z, worst), last.w >= 0.0 || worst <= 0.25 ? last.w : uTime);
      }`);
    // For every cell: how much that is in the worst window around it, and so whether it gets what it needs.
    this.spread = pass(/* glsl */`
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy), win = ivec2(uWin), last = grid() - win; vec2 most = vec2(0.0);
        for (int y = 0; y < win.y; y += 2) for (int x = 0; x < win.x; x += 2) { ivec2 o = at - ivec2(x, y); if (o.x >= 0 && o.y >= 0 && o.x <= last.x && o.y <= last.y) most = max(most, texelFetch(tArea, o, 0).rg); }
        vec2 need = texelFetch(tGain, at, 0).xy;
        gl_FragColor = vec4(most, most.x > SHARE ? need.x : 0.0, uOn > 0.0 && most.y > SHARE && (strobes(at) || reddens(at)) ? 1.0 : need.y);
      }`);

    // How dark and how bright a cell may be when it has used up its flashes, and how much of the last picture that takes. Before it may brighten again, there
    // must be room for the dark that follows, and regular pulses tell how soon that will be. If it is bright already, it has to wait there.
    this.hold = pass(/* glsl */`
      vec2 band(ivec2 c) {
        vec4 a = kept(c, SEEN, 0), near = kept(c, SEEN, 1) + uDt, far = kept(c, SEEN, 2) + uDt, asked = kept(c, ASKED, 0); vec2 b = vec2(0.0, 9.0); bool held = false;
        float soon = lasts(near), lately = asked.w;
        if (asked.x > 0.0) soon = max(0.0, soon - kept(c, ASKED, 1).x - uDt);               // it has been bright for a while already
        if (kept(c, ASKED, 2).z + uDt <= SECOND && uGate < 0.5) { b = vec2(lately + 0.5 * ROOM, a.x < 0.0 ? lately + ROOM : 9.0); held = true; }
        if (a.x < 0.0 && min(far.y, far.x + soon) <= SECOND) { b.y = min(b.y, a.y + ROOM); held = true; }
        if (a.x > 0.0 && far.y <= SECOND) { b.x = max(b.x, a.y - ROOM); held = true; }
        if (!held && far.w < 0.35 && uGate < 0.5) b = texelFetch(tGain, c, 0).ba + uDt * vec2(-0.8, 0.8);      // lets go gently
        return clamp(vec2(min(b.x, b.y), b.y), 0.0, 9.0);
      }
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy); vec4 k = vec4(0.0, 0.0, 0.0, 9.0);
        if (!uFresh && uOn > 0.0) {
          k.ba = band(at);
          float want = texelFetch(tAsked, at, 0).a, was = texelFetch(tSeen, at, 0).a;
          k.x = clamp(want > was ? (want - max(k.a, was)) / (want - was) : (min(k.b, was) - want) / max(1e-5, was - want), 0.0, 1.0);
          k.y = max(0.0, texelFetch(tReach, at, 0).a - uDt * 0.35);
        }
        gl_FragColor = k;
      }`);
    // What a cell needs also holds for those beside it, and fades out far around them. So it looks like a long exposure and not like a patch.
    this.soften = pass(/* glsl */`
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy), last = grid() - 1; vec2 k = vec2(0.0);
        for (int y = -FAR; y <= FAR; y++) for (int x = -FAR; x <= FAR; x++) {
          vec2 need = texelFetch(tReach, clamp(at + ivec2(x, y), ivec2(0), last), 0).ba;
          k = max(k, need * (1.0 - smoothstep(0.0, 1.0, (length(vec2(x, y)) - 1.42) / (float(FAR) - 0.42))));
        }
        gl_FragColor = vec4(k, 0.0, 1.0);
      }`);
    this.passes = [this.look, this.count, this.hold, this.mark, this.sum, this.spread, this.soften];
    this.reset();
  }

  get texture() { return this.soft.texture; }
  reset() { this.shared.uFresh.value = true; this.time = 0; this.since = 9; }
  fit() {
    const { width, height } = this.engine.picture, across = Math.min(96, Math.max(14, Math.round(Math.sqrt((CELLS * width) / height)))), down = Math.min(96, Math.max(14, Math.round(CELLS / across)));
    this.shared.uTaps.value = Math.min(16, Math.max(4, Math.round(width / across / 5)));
    if (this.across === across && this.down === down) return;
    Object.assign(this, { across, down });
    for (const t of [this.asked, this.seen, this.reach, this.flicker, this.soft, ...this.area, ...this.gain]) t.setSize(across, down);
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
    Object.assign(u.uDt, { value: dt }); u.uOn.value = on ? 1 : 0; u.uGate.value = this.since < 0.045 ? 1 : 0;
    u.tAsked.value = (on ? this.asked : this.seen).texture;
    u.tState.value = this.state[0].texture;
    if (on) measure(this.asked);
    this.next(this.hold, this.gain, 'tGain');
    this.tally();
    this.draw(this.spread, this.reach);
    this.draw(this.soften, this.soft);
  }
  tally() {
    this.shared.uTime.value = this.time;
    this.draw(this.mark, this.flicker);
    this.next(this.sum, this.area, 'tArea');
  }
  /** Afterwards: what was really seen. */
  after(dt) {
    const u = this.shared;
    this.time += dt;
    u.tPicture.value = this.engine.picture.texture;
    this.draw(this.look, this.seen);
    this.next(this.count, this.state, 'tState');
    u.uFresh.value = false;
  }

  /** How much of the picture is clearly held back now, from 0 to 1. Read in the background, so nothing waits for it. */
  async holding() {
    const gain = new Uint16Array(this.across * this.down * 4);
    await this.engine.renderer.readRenderTargetPixelsAsync(this.soft, 0, 0, this.across, this.down, gain);
    let held = 0;
    for (let i = 0; i < gain.length; i += 4) if (THREE.DataUtils.fromHalfFloat(gain[i]) > 0.3) held++;
    return held / (this.across * this.down);
  }

  /** What happened since the start: `worst` is the largest part of a window that flashed more than three times in a second, and `at` when that first was too much. */
  report() {
    const { renderer } = this.engine, area = new Float32Array(this.across * this.down * 4);
    this.tally();
    renderer.readRenderTargetPixels(this.area[0], 0, 0, this.across, this.down, area);
    let worst = 0, at = Infinity;
    for (let i = 0; i < area.length; i += 4) { worst = Math.max(worst, area[i + 2]); if (area[i + 3] >= 0) at = Math.min(at, area[i + 3]); }
    return { passed: worst <= 0.25, worst, at: Number.isFinite(at) ? at : null };
  }
}
