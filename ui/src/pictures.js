import { H, W } from './miniature.js';

/** Small pictures of whole looks, with your own logo, photo and colours. Drawn once and kept, for the browser and for the parts of a song. */
export function createPictures(app, actions) {
  const made = new Map(), waiting = [];
  let working = false;
  async function work() {
    if (working) return;
    working = true;
    while (waiting.length) {
      const { look, key, wanted, done } = waiting.shift();
      if (!made.has(key) && wanted()) {
        const image = await actions.miniature.still(look, actions.palette(), wanted).catch(() => null);
        if (image) {
          const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
          canvas.getContext('2d').putImageData(image, 0, 0);
          made.set(key, canvas);
          if (made.size > 320) made.delete(made.keys().next().value);
        }
      }
      done(made.get(key) ?? null);
    }
    working = false;
  }
  return {
    /** What a picture depends on. */
    keyOf: (look) => JSON.stringify([look.params, look.mods ?? {}, look.palette ?? actions.palette(), actions.sourceKey('picture'), look.params?.scene === 14 ? app.doc.shader?.code : '']),
    ready: (key) => made.get(key),
    /** Resolves to a canvas, or to null if nobody wants it any more. */
    make: (look, key, wanted) => new Promise((done) => { waiting.push({ look, key, wanted, done }); work(); }),
  };
}
