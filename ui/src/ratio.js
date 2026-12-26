/** Video shapes: [id, where it is used]. */
export const RATIOS = [
  ['16:9', 'YouTube, TV'], ['9:16', 'Reels, TikTok, Shorts'], ['1:1', 'Square post'], ['4:5', 'Instagram portrait'],
  ['21:9', 'Ultrawide, cinema'], ['2:1', 'Wide screens'], ['4:3', 'Classic, projectors'], ['3:4', 'Portrait photo'],
];
export const SIZES = [[720, '720p'], [1080, '1080p'], [1440, '1440p'], [2160, '4K']];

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
