import * as THREE from 'three';
import { convertMedia, mediaUrl, native, streamUrl, uploadMedia } from './bridge.js';
import { ClipReader } from './clip.js';
import { explain, meantAs, told, unusable } from './files.js';

/** With FFmpeg at hand, any clip will do: what the web view cannot play is converted when it comes in. */
const CLIPS = native ? /\.(mp4|mov|webm|m4v|mkv|avi|wmv|mpe?g|m2?ts|mxf|flv|3gp|gif)$/i : /\.(mp4|mov|webm|m4v)$/i;
/** Photos, clips, models and fonts live in the app's media store; the project only keeps { id, kind, name }. */
export const kindOf = (name) => (CLIPS.test(name) ? 'video' : /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(name) ? 'image'
  : /\.(glb|gltf|obj|stl|fbx|ply)$/i.test(name) ? 'model' : /\.(ttf|otf|woff2?)$/i.test(name) ? 'font' : null);

/** Puts a file into the store. `tell` hears how far it is, and what is being done if it takes longer. */
export async function store(file, tell) {
  const kind = kindOf(file.name);
  if (!kind) throw unusable(file.name, meantAs(file.name));
  if (file.size > (kind === 'video' ? 4e9 : 400e6)) throw told(kind === 'video' ? `${file.name} is over 4 GB. Use a shorter or smaller version.` : `${file.name} is over 400 MB. Use a smaller version.`);
  await tried(file, kind);
  const item = { id: await uploadMedia(file, tell).catch(() => { throw told(`${file.name} could not be stored. Is there room on the disk?`); }), kind, name: file.name };
  if (kind !== 'video') return item;
  try { closeClip(await openClip(item)); return item; } catch (e) {
    if (!e.unknown) throw e;
    try { return { ...item, id: await convertMedia(item.id, (done) => tell?.(done, 'Converting')) }; } catch { throw e; }
  }
}

/** Opens a photo, model or font once before it is stored, so that a broken one never takes the place of a good one. Clips are tried from the store, where they can be converted. */
async function tried(file, kind) {
  try {
    if (kind === 'image') (await createImageBitmap(file)).close();
    else if (kind === 'font') await new FontFace('tried', await file.arrayBuffer()).load();
    else if (kind === 'model') await (await import('./scenes/model.js')).read(file, file.name);
  } catch (e) { throw explain(e, file.name, { image: 'photo' }[kind] ?? kind); }
}

const blobs = new Map();
export async function blobOf(item) {
  if (!blobs.has(item.id)) {
    const loading = fetch(...mediaUrl(item.id)).then((r) => { if (!r.ok) throw gone(item); return r.blob(); });
    blobs.set(item.id, loading);
    loading.catch(() => blobs.delete(item.id));
  }
  return blobs.get(item.id);
}

const gone = (item) => told(`${item.name} is no longer in the media store. Add it again.`);
/** A clip that has begun to load. It is played from the disk and never held in memory as a whole, unless the player here cannot do that. */
export async function openClip(item) {
  const video = Object.assign(document.createElement('video'), { muted: true, loop: true, playsInline: true, preload: 'auto' });
  const from = (src) => new Promise((ok) => { video.onloadeddata = () => ok(video.videoWidth > 0); video.onerror = () => ok(false); video.src = src; });
  if (await from(streamUrl(item.id))) return video;
  const file = await fetch(streamUrl(item.id), { headers: { Range: 'bytes=0-0' } }).catch(() => null), size = Number(file?.headers.get('content-range')?.split('/')[1]);
  if (!file?.ok) throw gone(item);
  if (/Mac/.test(navigator.userAgent) && size < 400e6 && await from((video.kept = URL.createObjectURL(await blobOf(item))))) return video;
  closeClip(video);
  throw Object.assign(unusable(item.name, 'clip', 'can’t be played'), { unknown: true });
}
export function closeClip(video) { video.onerror = null; video.pause(); video.removeAttribute('src'); video.load(); if (video.kept) URL.revokeObjectURL(video.kept); }

/** From the wide colours of HDR video to those of a screen, column by column. The shaders have the same in `fitted`. */
const NARROW = [1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187];
/** Some browsers hand HDR clips, as phones record them, to WebGL in their wide colours, which look pale. A bitmap always has the colours of the screen, so it tells. */
async function isWide(video) {
  try {
    const frame = new VideoFrame(video), hdr = frame.colorSpace.primaries === 'bt2020'; frame.close();
    if (!hdr) return false;
    const w = 64, h = 36, gl = new OffscreenCanvas(w, h).getContext('webgl2'), g = new OffscreenCanvas(w, h).getContext('2d'), texture = gl.createTexture(), got = new Uint8Array(w * h * 4);
    gl.bindTexture(gl.TEXTURE_2D, texture); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, video);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, gl.createFramebuffer()); gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.blitFramebuffer(0, 0, video.videoWidth, video.videoHeight, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, got); gl.getExtension('WEBGL_lose_context')?.loseContext();
    g.drawImage(await createImageBitmap(video), 0, 0, w, h);
    const right = g.getImageData(0, 0, w, h).data; let as = 0, fitted = 0;
    for (let i = 0; i < got.length; i += 4) {
      const c = [0, 1, 2].map((k) => (got[i + k] / 255) ** 2.2);
      for (let k = 0; k < 3; k++) { as += Math.abs(got[i + k] - right[i + k]); fitted += Math.abs(255 * Math.max(0, NARROW[k] * c[0] + NARROW[k + 3] * c[1] + NARROW[k + 6] * c[2]) ** (1 / 2.2) - right[i + k]); }
    }
    return Math.abs(as - fitted) < got.length / 8 ? /Chrom/.test(navigator.userAgent) : fitted < as;       // nothing to see in black or grey
  } catch { return false; }
}

/** What the Photo & Video scene draws: a still, a clip or the camera. */
export class Picture {
  constructor() { this.texture = null; this.aspect = 1; }
  /** For `fitted` in the shaders: 0 no picture, 1 a photo, 2 a clip or the camera, 3 an HDR clip. */
  get has() { return !this.texture ? 0 : !this.video ? 1 : this.wide ? 3 : 2; }

  async load(item) {
    let element, stream = null;
    if (item.kind === 'image') element = await createImageBitmap(await blobOf(item), { imageOrientation: 'flipY' });
    else if (item.kind === 'camera') {
      element = Object.assign(document.createElement('video'), { muted: true, playsInline: true });
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, ...(item.id && { deviceId: item.id }) } }); }
      catch { throw told('The camera could not be opened. Check that no other app uses it and that your computer’s privacy settings allow it.'); }
      element.srcObject = stream;
      await new Promise((ok, no) => { element.onloadeddata = ok; element.onerror = () => no(told('The camera sends no picture.')); });
    } else element = await openClip(item);
    const wide = item.kind === 'video' && await isWide(element);
    if (item.kind !== 'image') element.play().catch(() => {});
    return { item, element, stream, wide };
  }

  use({ item, element, stream, wide }) {
    this.dispose();
    const video = item.kind !== 'image';
    Object.assign(this, { element, stream, item, wide });
    this.video = video ? element : null;
    this.aspect = video ? element.videoWidth / element.videoHeight : element.width / element.height;
    this.texture = video ? new THREE.VideoTexture(element) : new THREE.Texture(element);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    if (!video) { this.texture.flipY = false; this.texture.generateMipmaps = true; this.texture.minFilter = THREE.LinearMipmapLinearFilter; }
    this.texture.needsUpdate = true;
  }

  /** Where the clip is, for a moment of the song: its speed, and a jump to somewhere else on every few kicks. */
  at(seconds, { speed = 1, cut = 0 } = {}, hits = 0) {
    const n = cut ? Math.floor(hits / cut) : 0, jump = n ? Math.abs(Math.sin(n * 12.9898 + 4.1) * 43758.5453) % 1 : 0;       // the same jumps in the preview and in the finished video
    return seconds * speed + jump * this.video.duration;
  }

  /** Offline renders need the exact frame for each moment, not whatever is playing. */
  async seek(seconds, how, hits) {
    const v = this.video;
    if (!v || this.stream || !(v.duration > 0)) return;
    v.pause();
    const t = this.at(seconds, how, hits) % v.duration;
    if (this.reader === undefined) this.reader = await ClipReader.open(v);
    if (this.reader) {
      try { this.texture.image = await this.reader.at(t); this.texture.needsUpdate = true; return; } catch { this.reader.close(); this.reader = null; this.texture.image = v; }       // then the player has to find every frame
    }
    if (Math.abs(v.currentTime - t) > 0.002) await new Promise((ok) => { const done = () => { clearTimeout(timer); ok(); }, timer = setTimeout(done, 2000); v.addEventListener('seeked', done, { once: true }); v.currentTime = t; });
    this.texture.needsUpdate = true;
  }
  /** Keeps a clip in step with its own sound, playing as the song. */
  follow(seconds, playing, how, hits) {
    const v = this.video;
    if (!v || this.stream || !(v.duration > 0)) return;
    v.playbackRate = how?.speed ?? 1;
    const t = this.at(seconds, how, hits) % v.duration, off = Math.abs(v.currentTime - t);
    if (playing === v.paused) { if (playing) v.play().catch(() => {}); else v.pause(); }
    if (Math.min(off, v.duration - off) > (playing ? 0.12 : 0.03) && !v.seeking) v.currentTime = t;
  }
  /** With nothing to follow, the clip runs by itself and only jumps. */
  wander(how, hits) {
    const v = this.video;
    if (!v || this.stream || !(v.duration > 0)) return;
    v.playbackRate = how?.speed ?? 1;
    const n = how?.cut ? Math.floor(hits / how.cut) : 0;
    if (v.seeking) return;                                      // a slow computer skips a cut rather than never arriving
    if (n !== this.jumped && this.jumped !== undefined) v.currentTime = this.at(0, how, hits) % v.duration;
    this.jumped = n;
    if (v.paused) v.play().catch(() => {});
  }
  /** The video is made, and the clip plays again. */
  resume() {
    if (this.reader) { this.reader.close(); this.texture.image = this.video; this.texture.needsUpdate = true; }
    this.reader = undefined;
    this.video?.play().catch(() => {});
  }

  /** Five colours, for the palette. */
  pixels() {
    const c = Object.assign(document.createElement('canvas'), { width: 96, height: 96 }), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(this.element, 0, 0, 96, 96);
    return ctx.getImageData(0, 0, 96, 96).data;
  }

  dispose() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.reader?.close();
    if (this.video?.src) closeClip(this.video);
    this.element?.close?.();
    this.texture?.dispose();
    this.texture = this.video = this.stream = this.element = this.item = null;
    this.reader = undefined;
    this.wide = false;
    this.aspect = 1;
  }
}
