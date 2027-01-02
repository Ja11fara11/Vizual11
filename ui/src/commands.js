import { SCENES, values } from './params.js';
import { send } from './bridge.js';
import { CTRL, h } from './dom.js';

/** Asks for a file. */
function ask(accept, use) {
  const input = h('input', { type: 'file', accept, hidden: true, onchange() { this.remove(); if (this.files[0]) use(this.files[0]); }, oncancel() { this.remove(); } });
  document.body.append(input);
  input.click();
}

/** Everything that can be done without pointing at it: the source of the shortcuts, the list of them, Find, and what MIDI pads can start.
    `key` is a letter for the app; in a DAW it needs Shift, because there bare letters play notes. `always` means also while a video is made. */
export function createCommands(app, actions, { browser, find, toggleDebug }) {
  const { looks } = actions, alone = () => app.hello.standalone, song = () => alone() && app.track.name;
  const list = [
    ['Look'],
    { id: 'presets', name: 'Browse presets', key: 'Q', run: () => browser().toggle('presets') },
    { id: 'variations', name: 'Variations of this look', key: 'J', run: () => browser().toggle('variations') },
    { id: 'shuffle', name: 'Shuffle', key: 'X', run: () => looks.shuffle() },
    { id: 'diceScene', name: 'Vary the scene', key: 'N', run: () => looks.diceScene() },
    { id: 'diceLook', name: 'Vary effects and colours', key: 'L', run: () => looks.diceLook() },
    { id: 'undo', name: 'Undo', key: 'U', also: `${CTRL}Z`, run: () => actions.undo() },
    { id: 'redo', name: 'Redo', key: 'Y', also: `${CTRL}Y`, run: () => actions.redo() },
    { id: 'revert', name: 'Back to the preset as it was', if: () => app.edited && app.doc.preset, run: () => actions.revert() },
    { id: 'compare', name: 'Compare with the look before', key: 'B', run: () => looks.swap() },
    { id: 'savePreset', name: 'Save this look as a preset', also: `${CTRL}S`, run: () => browser().save() },
    { id: 'share', name: 'Copy a link to this look', run: () => actions.share() },
    { id: 'cycle', name: 'Change presets by itself', run: () => browser().unfold('Change by itself') },
    { id: 'glide', name: 'Glide between presets', run: () => browser().unfold('Glide between presets') },
    { id: 'openPreset', name: 'Open a preset file', run: () => send('loadPreset') },
    { id: 'writePreset', name: 'Save this look to a file', run: () => actions.presetFile() },
    { id: 'previousPreset', name: 'Previous preset', run: () => actions.stepPreset(-1) },
    { id: 'nextPreset', name: 'Next preset', run: () => actions.stepPreset(1) },
    { id: 'previousScene', name: 'Previous scene', code: 'ArrowLeft', shows: '←', run: () => actions.goScene(values.scene - 1) },
    { id: 'nextScene', name: 'Next scene', code: 'ArrowRight', shows: '→', run: () => actions.goScene(values.scene + 1) },
    ...SCENES.slice(0, 10).map((name, i) => ({ id: `scene${i}`, name: `Scene: ${name}`, code: `Digit${(i + 1) % 10}`, shows: String((i + 1) % 10), quiet: true, run: () => actions.goScene(i) })),
    { id: 'palettes', name: 'Palettes', key: 'P', run: () => browser().toggle('palettes') },
    { id: 'effects', name: 'Picture effects', key: 'V', run: () => browser().toggle('effects') },
    { id: 'filters', name: 'Filters', run: () => browser().toggle('filters') },
    { id: 'previousFilter', name: 'Previous filter', run: () => actions.stepNamed('filter', -1) },
    { id: 'nextFilter', name: 'Next filter', run: () => actions.stepNamed('filter', 1) },
    { id: 'showTransition', name: 'Show the transition once', run: () => actions.showTransition() },
    { id: 'overall', name: 'Effects over the whole picture', run: () => browser().toggle('effects3') },
    { id: 'logo', name: 'Logo effects', key: 'M', run: () => browser().toggle('logo') },
    { id: 'openLogo', name: 'Open a logo', run: () => ask('.svg,.png,image/svg+xml,image/png', actions.loadLogo) },
    { id: 'openMedia', name: 'Open a photo or video', run: () => ask('image/*,video/*,.mkv,.avi,.mts,.m2ts,.mxf,.glb,.gltf,.obj,.stl,.fbx,.ply', actions.useMedia) },
    { id: 'addPicture', name: 'Add a picture beside the logo', run: () => actions.chooseMark() },
    { id: 'camera', name: 'Camera on or off', key: 'C', run: () => actions.useCamera(app.doc.media?.kind !== 'camera') },
    { id: 'shader', name: 'Shader code', key: 'E', run: () => { if (values.scene !== 14) actions.goScene(14); actions.toggleEditor(); } },
    { id: 'previousLine', name: 'Previous text line', code: 'BracketLeft', shows: '[', run: () => actions.stepLine(-1) },
    { id: 'nextLine', name: 'Next text line', code: 'BracketRight', shows: ']', run: () => actions.stepLine(1) },
    ['Video'],
    { id: 'record', name: 'Record', key: 'R', run: () => actions.record() },
    { id: 'render', name: 'Render the song to a video', if: song, run: () => actions.render() },
    { id: 'still', name: 'Save a still', key: 'S', run: () => actions.still() },
    { id: 'shape', name: 'Next video shape', key: 'A', run: () => actions.nextRatio() },
    { id: 'safe', name: 'Show what phone apps leave free', run: () => actions.toggleSafe() },
    { id: 'output', name: 'Output window', key: 'O', always: true, run: () => send('toggleOutput') },
    { id: 'fill', name: 'Fill the screen', key: 'F', always: true, run: () => send('fullscreen') },
    { id: 'pause', name: 'Pause the picture', key: 'K', run: () => actions.togglePause() },
    ['Song'],
    { id: 'play', name: 'Play or pause the song', code: 'Space', shows: 'Space', bare: true, if: song, run: () => send('play') },
    { id: 'open', name: 'Open a song', if: alone, run: () => send('openTrack') },
    { id: 'beat', name: 'Play a test beat', if: alone, run: () => actions.playTestBeat() },
    { id: 'cut', name: 'Cut the video to the song', key: 'W', if: song, run: () => actions.timeline.cutToSong() },
    { id: 'part', name: 'New part at the playhead', key: 'I', if: song, run: () => actions.timeline.splitAt(app.position) },
    { id: 'openLyrics', name: 'Open lyrics', run: () => ask('.lrc,.srt,.vtt,.txt', actions.useLyrics) },
    { id: 'tapLyrics', name: 'Tap the lyrics along', run: () => actions.tapLyrics() },
    { id: 'timeline', name: 'Timeline', key: 'Z', if: alone, run: () => actions.toggleTimeline() },
    { id: 'tap', name: 'Tap the tempo', key: 'T', run: () => actions.tap() },
    ['Window'],
    { id: 'find', name: 'Find anything', also: `${CTRL}K`, code: 'Slash', shows: '/', run: () => find().toggle() },
    { id: 'panel', name: 'Show or hide the panel', key: 'G', always: true, run: () => actions.togglePanel() },
    { id: 'settings', name: 'Settings', run: () => actions.goPage('settings') },
    { id: 'soundSettings', name: 'Speakers and MIDI controllers', if: alone, run: () => send('soundSettings') },
    { id: 'welcome', name: 'Show the first steps again', run: () => actions.welcome() },
    { id: 'help', name: 'All shortcuts', key: 'H', run: () => actions.toggleHelp() },
    { id: 'debug', name: 'Speed and levels', key: 'D', always: true, run: toggleDebug },
  ];
  const all = list.filter((c) => c.id), byCode = Object.fromEntries(all.filter((c) => c.key || c.code).map((c) => [c.code ?? `Key${c.key}`, c]));
  return {
    list, all,
    get: (id) => all.find((c) => c.id === id),
    can: (c) => !c.if || c.if(),
    run(id) { const c = all.find((x) => x.id === id); if (c && (!c.if || c.if())) c.run(); },
    forKey: (code) => { const c = byCode[code]; return c && (!c.if || c.if()) ? c : null; },
    /** How to press it, here: "X", or "Shift+X" in a DAW. */
    shows: (c) => { const k = c.shows ?? c.key; return [k && (alone() || c.bare ? k : `Shift+${k}`), c.also].filter(Boolean).join('  '); },
  };
}
