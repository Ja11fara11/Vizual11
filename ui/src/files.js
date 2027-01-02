/** Files that somebody brings: what they can be, which one came last, and one way to say that one is of no use. */
const WORKS = {
  logo: 'PNG or SVG', picture: 'PNG, SVG, JPG or WebP', photo: 'JPG, PNG or WebP', clip: 'an H.264 MP4', model: 'GLB, OBJ, STL, FBX or PLY', font: 'TTF, OTF or WOFF', song: 'WAV, MP3 or FLAC', lyrics: 'LRC, SRT, VTT or TXT',
};
/** Files that are close to something that works, by what they were meant to be. */
const MEANT = [[/\.(ai|eps|pdf|psd|cdr|svgz|afdesign|sketch|fig)$/i, 'logo'], [/\.(hei[cf]|tiff?|jxl|dng|cr[23]|nef|arw|raw|tga|exr)$/i, 'photo'], [/\.(mp4|mov|webm|m4v|mkv|avi|wmv|mpe?g|m2?ts|mxf|flv|3gp|gif)$/i, 'clip'],
  [/\.(blend|dae|3ds|usdz?|3mf|ma|max|c4d|step)$/i, 'model'], [/\.(eot|pfb|dfont|ttc)$/i, 'font'], [/\.(wma|midi?|opus|aac|amr|ape|als|flp)$/i, 'song'], [/\.(docx?|rtf|odt|pages|ass|sub)$/i, 'lyrics']];

/** An error whose words are made for the person. All others come from the browser and say nothing useful. */
export const told = (text) => Object.assign(new Error(text), { told: true });
/** "IMG_2041.HEIC can’t be read. Use JPG, PNG or WebP." */
export const unusable = (name, kind, what = 'can’t be read') => Object.assign(told(WORKS[kind] ? `${name} ${what}. Use ${WORKS[kind]}.`
  : `${name} can’t be used. Drop a logo (PNG, SVG), photo (JPG, PNG, WebP), clip (MP4), 3D model (GLB, OBJ, STL, FBX, PLY), font (TTF, OTF), song (WAV, MP3, FLAC) or lyrics (LRC, SRT).`), { file: name, kind });
/** Whatever went wrong with a file, in words for the person. */
export const explain = (e, name, kind, what) => (e?.told ? e : unusable(name, kind, what));
const PLURAL = { logo: 'Logos', picture: 'Pictures', photo: 'Photos', clip: 'Clips', model: 'Models', font: 'Fonts', song: 'Songs', lyrics: 'Lyrics' };
/** What was wrong with several files that came together, in one short message. */
export function together(errors) {
  const files = errors.filter((e) => e.file), rest = errors.filter((e) => !e.file || files.length < 2).map((e) => e.message);
  if (files.length < 2) return rest.join(' ');
  const names = files.map((e) => e.file), shown = names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names, kinds = [...new Set(files.map((e) => e.kind).filter((k) => WORKS[k]))];
  return [`${shown.slice(0, -1).join(', ')} and ${shown.at(-1)} can’t be used.`, ...(kinds.length === 1 ? [`Use ${WORKS[kinds[0]]}.`] : kinds.length < 4 ? kinds.map((k) => `${PLURAL[k]}: ${WORKS[k]}.`) : []), ...rest].join(' ');
}
export const meantAs = (name) => MEANT.find(([test]) => test.test(name))?.[1];

export const isAudio = (f) => /^audio\//.test(f.type) || /\.(wav|mp3|flac|aiff?|m4a|ogg)$/i.test(f.name);

/** Files on their way in, by kind. The function that comes back tells whether a file is still the newest of its kind. */
export function arrivals() {
  const coming = {};
  return (kind) => { const turn = coming[kind] = (coming[kind] ?? 0) + 1; return () => turn === coming[kind]; };
}
