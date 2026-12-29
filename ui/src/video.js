import { FLOATS, audio, clock, fromFeatures, tempoOf } from './audio.js';
import { api, frameChannel, send } from './bridge.js';
import { Seam } from './capture.js';
import { cutOf, cutsFor, highlight, spanOf } from './cuts.js';
import { h } from './dom.js';
import { values } from './params.js';
import { GIF, pixels, targetOf } from './ratio.js';

const KINDS = { mp4: 'MP4', gif: 'GIF', overlay: 'see-through MOV' };

/** Makes the videos: live, one picture for each frame of the sound, or from the song, where every picture gets the time it needs.
    `now()` gives the parts of the app that are made later: { timeline, panel }. The output window only watches. */
export function createVideo(app, { engine, capture, canvas, follow, keepUp, layout, toast, restored, now, output, stems }) {
  let channel = null, last = -1, waiting = 0, queue = null, filming = false, check = null;
  /** Busy is whoever draws for the video. The output window goes on through a live take, and rests while a song is rendered. */
  const settings = () => app.doc.export, state = () => app.exporting.state, busy = () => state() === 'rendering' || (state() === 'recording' && !output);
  const hasSong = () => !!app.hello.standalone && !!app.track.name;

  /** What “Render” would make now, and what else it could. */
  function plan() {
    const e = settings(), target = targetOf(e), limits = target?.loop ?? (e.type === 'gif' ? GIF.loop : null), { timeline } = now(), { map } = app, { length = 0 } = app.track;
    const parts = timeline?.parts ?? [], i = parts.indexOf(timeline?.part), part = i >= 0 ? { t: parts[i].t, end: parts[i + 1]?.t ?? length, label: parts[i].label } : null;
    const cuts = cutsFor({ length, map, part, loop: limits }), cut = cutOf(e.cut, cuts, { map, loop: limits }), from = map ? e.from ?? 'drop' : 'here', span = spanOf(cut, from, { length, map, part, position: app.position, fps: e.fps, loops: !!limits });
    const shapes = [e.ratio, ...(limits || e.type === 'overlay' ? [] : (e.also ?? []).filter((r) => r !== e.ratio))];
    return { target, limits, cuts, cut, from, span, shapes, part, drop: map && highlight(map), placed: !!map && /^[sb]/.test(cut),
      button: e.type === 'gif' ? 'Make GIF' : shapes.length > 1 ? `Render ${shapes.length} videos` : span.loop ? 'Render loop' : 'Render video' };
  }
  const size = (ratio = settings().ratio) => pixels(settings().size, ratio);
  /** "1920 × 1080, 60 fps, MP4 with sound" */
  function describe() {
    const { fps, type = 'mp4', silent } = settings(), { width, height } = size();
    return `${width} × ${height}, ${fps} fps, ${KINDS[type]}${type !== 'mp4' ? '' : silent ? ' without sound' : ' with sound'}`;
  }
  function use(target) {
    const e = settings();
    Object.assign(e, target.set);
    if (!target.loop && /^b/.test(e.cut)) e.cut = 'whole';
  }

  /** An overlay is drawn on black, and black is what becomes see-through. A live take is always a plain video. */
  function dress() {
    const e = settings();
    engine.overlay = e.type === 'overlay' && !!app.hello.standalone && state() !== 'recording';
    engine.bare = engine.overlay && !!e.bare;
    engine.grain = state() !== 'rendering' || e.type === 'mp4';
  }

  function record() {
    if (state() === 'rendering') return;
    const { fps, encoder, withHost } = settings();
    send('record', { ...size(), fps, encoder, withHost: !!withHost });
  }

  function render() {
    if (!hasSong() || state() !== 'idle' || queue || app.track.loading) return;
    const { span, shapes, cut, target, part } = plan(), { fps, encoder, type, silent } = settings(), { start, length, loop, lead } = span;
    const what = target?.id === 'canvas' ? ' Canvas' : loop ? ' loop' : cut === 'part' ? ` ${part.label}` : cut === 'whole' ? '' : ` ${cut.slice(1)}s`;
    queue = { at: 0, made: [], checks: [], began: 0, jobs: shapes.map((ratio) => ({ ...size(ratio), fps, encoder, kind: type, silent: !!silent, start, length, lead, loop, suffix: what + (shapes.length > 1 ? ` ${ratio.replace(':', 'x')}` : '') })) };
    next();
    now().panel?.refreshExport();
  }
  function next() {
    const mine = queue, { at } = queue;
    send('render', queue.jobs[at]);
    setTimeout(() => { if (queue === mine && mine.at === at && state() === 'idle') { queue = null; toast('The video could not be started.'); now().panel?.refreshExport(); } }, 6000);
  }

  async function post(session, index, buffer) {
    try { return !!channel && await channel.send(session, index, buffer); } finally { capture.release(buffer); }
  }

  /** One call per video frame, clocked by the audio thread's sample count. */
  async function frame(index) {
    // Too slow for this size: skip the whole frame, or GPU work would pile up. C++ repeats the last one.
    if (waiting >= 4) return;
    const { session, fps } = app.exporting, dt = last < 0 ? 1 / fps : (index - last) / fps;
    if (last < 0) { app.started = true; now().panel?.refreshExport(); }
    last = index;
    keepUp();
    engine.render(Math.min(0.25, dt), stems.mods());
    engine.present(canvas.width, canvas.height);
    waiting++;
    try { await post(session, index, await capture.grab(engine.picture)); } finally { waiting--; }
  }

  /** Draws the song frame by frame, at whatever speed the machine manages. */
  async function film({ session, fps, totalFrames: total, lead = 0 }) {
    const mine = queue, job = mine?.jobs[mine.at], active = () => app.exporting.session === session && state() === 'rendering', { timeline } = now();
    if (!job) return send('cancel');
    let seam = null, back = () => {};
    filming = true;
    try {
      await Promise.all([stems.ready(), engine.marks.ready()]);
      const rows = new Float32Array(await (await api('features')).arrayBuffer()), count = (row) => rows[row * FLOATS + 5], kicks = [];
      const was = { ...values }, { edited } = app, doc = structuredClone({ mods: app.doc.mods, palette: app.doc.palette, preset: app.doc.preset }), live = { ...clock };
      back = () => {                                      // automation moves things while a video is made
        Object.assign(values, was);
        Object.assign(app.doc, doc);
        Object.assign(clock, live);
        app.edited = edited;
        app.moved = true;
        timeline.restart();
        engine.photo.resume();
        restored();
      };
      for (let i = 1; i < total; i++) if (count(lead + i) !== count(lead + i - 1)) kicks.push(i / fps);
      Object.assign(clock, { bpm: tempoOf(kicks) || 120, playing: false });
      // Before a loop begins comes its own end, so the one flows into the other. The kicks are counted on across that place.
      const turn = (i) => (job.loop && i < 0 ? ((i % total) + total) % total : i), again = job.loop && lead ? count(lead - 1) - count(lead + total - 1) : 0;
      const usesPhoto = () => engine.photo.video && (values.scene === 4 || values.layer === 5 || values.logoMaterial === 7);
      engine.exact = true;
      engine.reset();
      timeline.restart();
      if (job.loop && lead) seam = new Seam(engine, Math.min(Math.round(fps / 2), total >> 2, lead));
      // A few frames are in flight at once, which hides the latency of reading back and sending.
      const flight = [], kind = { gif: 'rgba', overlay: 'overlay' }[job.kind] ?? 'nv12';
      let grabbed = Promise.resolve();
      mine.began ||= performance.now();                 // the first seconds say little about how long the rest takes
      for (let i = -lead; i < total && active(); i++) {
        const at = turn(i), t = job.start + at / fps;
        follow(t, true);
        if (usesPhoto()) await engine.photo.seek(t, app.doc.media, engine.hits);
        fromFeatures(rows, lead + at);
        if (i < 0) audio.kickCount += again;
        stems.hear(t, i < 0 && job.loop ? { from: job.start - 1 / fps, to: job.start + (total - 1) / fps } : {});
        engine.render(1 / fps, stems.mods());
        if (seam && i < 0 && i >= -seam.size) seam.keep(i + seam.size);
        if (seam && i >= total - seam.size) seam.mix(i - total + seam.size);
        const took = performance.now() - mine.began;
        if (i % 30 === 29 && took > 5000) { const done = mine.at * total + i + 1, left = (took / done) * (mine.jobs.length * total - done) / 1000; app.timeLeft = `, ${left > 90 ? `${Math.round(left / 60)} min` : `${Math.ceil(left)} s`} left`; }
        if (i % 6 === 0) engine.present(canvas.width, canvas.height);
        const picture = capture.grab(engine.picture, kind), before = grabbed;
        grabbed = before.then(() => picture);             // keeps sending order equal to frame order
        flight.push(grabbed.then((b) => { if (i >= 0) return post(session, i, b); capture.release(b); return true; }));
        if (flight.length >= 4 && !(await flight.shift())) break;      // C++ ended the export and reports why
      }
      const seen = engine.guard.report(), i = Math.round((seen.at ?? 0) * fps) - 1 - lead;
      check = { ...seen, at: job.start + turn(i) / fps, song: true };
      await Promise.all(flight);
    } catch (e) {
      toast(`Render stopped: ${e.message}`);
      send('cancel');
    } finally { engine.exact = false; app.timeLeft = ''; seam?.dispose(); back(); filming = false; }
  }

  /** One video is done, or nothing came of it. */
  function ended(m) {
    const { made, checks } = queue ?? { made: [], checks: [] };
    if (m.output) { made.push(m.output); if (check) checks.push(check); }
    check = null;
    if (m.output && queue && ++queue.at < queue.jobs.length) return next();
    if (m.error && m.error !== 'Cancelled') toast(m.error, 9000);
    if (made.length) {
      app.saved = { files: made, flash: checks.sort((a, b) => b.worst - a.worst)[0], repeated: queue ? 0 : m.repeated ?? 0 };
      if (!app.doc.panel) toast(`Saved ${made.length > 1 ? `${made.length} videos` : made[0]}`, 6000);
    }
    queue = null;
  }

  /** What the exporter says about itself. */
  function receive(m) {
    const was = app.exporting;
    app.exporting = m;
    if (output) { if (!busy()) layout(); return; }
    if (busy() && was.state !== m.state) {
      engine.poster = false;
      dress();
      engine.setSize(m.width, m.height);
      last = -1;
      app.started = false;
      check = null;
      channel?.close();
      channel = frameChannel();
      if (m.state === 'rendering') film(m); else { engine.watching = true; engine.guard.reset(); }
    }
    if (!busy()) {
      if (was.state === 'recording') { engine.watching = false; check = { ...engine.guard.report(), song: false }; }
      layout();
      channel?.close();
      channel = null;
    }
    if (m.state === 'idle' && was.state !== 'idle') ended(m);
    now().panel?.refreshExport();
  }

  /** A picture at the export size, whatever size the window is. */
  async function still() {
    if (busy()) return toast('Stop the recording first.');
    const { width, height } = size(), before = [engine.picture.width, engine.picture.height];
    engine.setSize(width, height);
    engine.exact = true;
    for (let i = 0; i < 12; i++) engine.render(1 / 60, stems.mods());             // lets trails and feedback build up again
    engine.exact = false;
    const grabbing = capture.grab(engine.picture, engine.overlay ? 'overlay' : 'rgba');
    engine.setSize(...before);
    const px = await grabbing, c = h('canvas', { width, height });
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer, 8, width * height * 4), width, height), 0, 0);
    const blob = await new Promise((ok) => { c.toBlob(ok, 'image/png'); });
    capture.release(px);
    try { toast(`Saved ${(await (await api('still', blob)).json()).file ?? 'the still'}`, 6000); } catch { toast('The still could not be saved. Check the folder under Export.'); }
  }

  return {
    busy, size, plan, describe, use, dress, record, render, receive, frame, still, hasSong,
    /** From the button to the last video. Nothing may change meanwhile, or the rest of the video would change with it. */
    get going() { return !!queue; },
    /** What arrives while a video is made waits here until it is done. */
    async free() { while (queue || filming) await new Promise((ok) => { setTimeout(ok, 100); }); },
    get turn() { return queue && queue.jobs.length > 1 ? `${queue.at + 1} of ${queue.jobs.length}: ` : ''; },
    cancel() { send('cancel'); },
  };
}
