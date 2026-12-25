import * as THREE from 'three';
import { mediaUrl, uploadMedia } from './bridge.js';

/** Photos, clips, models and fonts live in the app's media store; the project only keeps { id, kind, name }. */
export const kindOf = (name) => (/\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(name) ? 'image' : /\.(mp4|mov|webm|m4v)$/i.test(name) ? 'video'
  : /\.(glb|gltf|obj|stl|fbx|ply)$/i.test(name) ? 'model' : /\.(ttf|otf|woff2?)$/i.test(name) ? 'font' : null);

export async function store(file) {
  const kind = kindOf(file.name);
  if (!kind) throw new Error('This file type cannot be used here.');
  if (file.size > 400e6) throw new Error('This file is over 400 MB. Use a shorter or smaller version.');
  return { id: await uploadMedia(file), kind, name: file.name };
}

const blobs = new Map();
export async function blobOf(item) {
  if (!blobs.has(item.id)) {
    const loading = fetch(...mediaUrl(item.id)).then((r) => { if (!r.ok) throw new Error(`${item.name} is no longer in the media store. Add it again.`); return r.blob(); });
    blobs.set(item.id, loading);
    loading.catch(() => blobs.delete(item.id));
  }
  return blobs.get(item.id);
}

/** What the Photo & Video scene draws: a still, a clip or the camera. */
export class Picture {
  constructor() { this.texture = null; this.aspect = 1; }

  async load(item) {
    let element, stream = null;
    if (item.kind === 'image') element = await createImageBitmap(await blobOf(item), { imageOrientation: 'flipY' });
    else {
      element = Object.assign(document.createElement('video'), { muted: true, loop: true, playsInline: true });
      if (item.kind === 'camera') {
        try { stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, ...(item.id && { deviceId: item.id }) } }); }
        catch { throw new Error('The camera could not be opened. Check that no other app uses it and that your computer’s privacy settings allow it.'); }
        element.srcObject = stream;
      } else element.src = URL.createObjectURL(await blobOf(item));
      await new Promise((ok, no) => { element.onloadeddata = ok; element.onerror = () => no(new Error('This video format cannot be played. Export it as an H.264 MP4.')); });
      element.play().catch(() => {});
    }
    return { item, element, stream };
  }

  use({ item, element, stream }) {
    this.dispose();
    const video = item.kind !== 'image';
    Object.assign(this, { element, stream, item });
    this.video = video ? element : null;
    this.aspect = video ? element.videoWidth / element.videoHeight : element.width / element.height;
    this.texture = video ? new THREE.VideoTexture(element) : new THREE.Texture(element);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    if (!video) { this.texture.flipY = false; this.texture.generateMipmaps = true; this.texture.minFilter = THREE.LinearMipmapLinearFilter; }
    this.texture.needsUpdate = true;
  }

  /** Offline renders need the exact frame for each moment, not whatever is playing. */
  async seek(seconds) {
    const v = this.video;
    if (!v || this.stream || !(v.duration > 0)) return;
    v.pause();
    const t = seconds % v.duration;
    if (Math.abs(v.currentTime - t) > 0.002) await new Promise((ok) => { const done = () => { clearTimeout(timer); ok(); }, timer = setTimeout(done, 2000); v.addEventListener('seeked', done, { once: true }); v.currentTime = t; });
    this.texture.needsUpdate = true;
  }
  /** Keeps a clip in step with its own sound, playing as the song. */
  follow(seconds, playing) {
    const v = this.video;
    if (!v || this.stream || !(v.duration > 0)) return;
    const t = seconds % v.duration, off = Math.abs(v.currentTime - t);
    if (playing === v.paused) { if (playing) v.play().catch(() => {}); else v.pause(); }
    if (Math.min(off, v.duration - off) > (playing ? 0.12 : 0.03) && !v.seeking) v.currentTime = t;
  }
  resume() { this.video?.play().catch(() => {}); }

  /** Five colours, for the palette. */
  pixels() {
    const c = Object.assign(document.createElement('canvas'), { width: 96, height: 96 }), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(this.element, 0, 0, 96, 96);
    return ctx.getImageData(0, 0, 96, 96).data;
  }

  dispose() {
    this.stream?.getTracks().forEach((t) => t.stop());
    if (this.video?.src) URL.revokeObjectURL(this.video.src);
    this.element?.close?.();
    this.texture?.dispose();
    this.texture = this.video = this.stream = this.element = this.item = null;
    this.aspect = 1;
  }
}
