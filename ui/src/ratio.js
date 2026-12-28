/** Video shapes: [id, where it is used]. */
export const RATIOS = [
  ['16:9', 'YouTube, TV'], ['9:16', 'Reels, TikTok, Shorts'], ['1:1', 'Square post'], ['4:5', 'Instagram portrait'],
  ['21:9', 'Ultrawide, cinema'], ['2:1', 'Wide screens'], ['4:3', 'Classic, projectors'], ['3:4', 'Portrait photo'],
];
export const SIZES = [[720, '720p'], [1080, '1080p'], [1440, '1440p'], [2160, '4K']];
/** A GIF keeps time in hundredths of a second, so not every frame rate is possible. */
export const GIF = { sizes: [[320, '320'], [480, '480'], [720, '720']], rates: [[20, '20'], [25, '25'], [50, '50']], loop: { least: 0, most: 20, want: 4 } };

/** Where a video goes, and what that place wants. `loop`: it takes nothing but loops, this many seconds long. `song`: only a song can be made into it. */
export const TARGETS = [
  { id: 'youtube', name: 'YouTube', hint: 'Full HD, 60 frames a second', set: { ratio: '16:9', size: 1080, fps: 60, type: 'mp4', silent: false } },
  { id: 'tall', name: 'TikTok, Reels', hint: 'Upright, also for Shorts and Stories', set: { ratio: '9:16', size: 1080, fps: 30, type: 'mp4', silent: false } },
  { id: 'post', name: 'Instagram post', hint: 'As tall as a post in the feed can be', set: { ratio: '4:5', size: 1080, fps: 30, type: 'mp4', silent: false } },
  { id: 'canvas', name: 'Spotify Canvas', hint: 'A silent loop of 3 to 8 seconds that never jumps', song: true, loop: { least: 3, most: 8, want: 8 }, set: { ratio: '9:16', size: 608, fps: 30, type: 'mp4', silent: true } },
  { id: 'gif', name: 'GIF loop', hint: 'Runs on and on without a seam', song: true, loop: GIF.loop, set: { ratio: '1:1', size: 480, fps: 25, type: 'gif', silent: true } },
  { id: 'overlay', name: 'See-through', hint: 'Lies over your own video in Premiere, Resolve, Final Cut or CapCut', song: true, set: { ratio: '16:9', size: 1080, fps: 30, type: 'overlay', silent: false } },
];
/** The place whose wishes the settings still meet. */
export const targetOf = (e) => TARGETS.find((t) => Object.entries(t.set).every(([k, v]) => e[k] === v));

const LONGEST = 4096;       // the limit of most H.264 hardware, encoders and players alike

/** Width / height, kept within 4:1 either way. Anything unreadable counts as 16:9. */
export function parseRatio(text) {
  const [w, h] = String(text).split(':').map(Number);
  return w > 0 && h > 0 && Number.isFinite(w / h) ? Math.min(4, Math.max(0.25, w / h)) : 16 / 9;
}

/** `size` is the short side. The exporter needs a width divisible by 4 and an even height. */
export function pixels(size, ratio) {
  const r = parseRatio(ratio), long = size * Math.max(r, 1 / r), short = size * Math.min(1, LONGEST / long);
  const fit = (v, step) => Math.round(v / step) * step;
  return { width: fit(r >= 1 ? short * r : short, 4), height: fit(r >= 1 ? short : short / r, 2) };
}

/** The listed shape closest to a picture's own, or exactly its own when none is close. */
export function nearestRatio(aspect) {
  const off = (r) => Math.abs(Math.log(parseRatio(r) / aspect)), best = RATIOS.map(([r]) => r).sort((a, b) => off(a) - off(b))[0];
  return off(best) < 0.03 ? best : aspect >= 1 ? `${Math.round(aspect * 100)}:100` : `100:${Math.round(100 / aspect)}`;
}
