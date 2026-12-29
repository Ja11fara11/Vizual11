import { h } from './dom.js';
import { icon } from './icons.js';
import { button, iconButton, link } from './controls.js';
import { changeLibrary, library } from './library.js';
import { send } from './bridge.js';

/** Three steps for the first time, each to be done right there. It goes for good once they are done or closed. */
export function createWelcome(root, app, actions, audio) {
  let key = '', heard = 0, asked = 0;
  const know = (yes) => { library.ui.welcomed = yes; changeLibrary((l) => { l.ui.welcomed = yes; }).catch(() => {}); };
  const forget = () => { root.hidden = true; key = ''; if (!library.ui.welcomed) know(true); };

  function steps() {
    const alone = app.hello.standalone, logo = !!app.doc.logo, music = alone ? !!app.track.name || !!app.listening.to : heard > 60, look = !!app.doc.preset || !!app.edited || actions.looks.canSwap();
    const file = h('input', { type: 'file', accept: '.svg,.png,image/svg+xml,image/png', hidden: true, onchange() { if (this.files[0]) actions.loadLogo(this.files[0]); } });
    return [
      [logo, 'Your logo', 'Drop a PNG or SVG anywhere here.', [file, button('Choose a file…', () => file.click())]],
      alone ? [music, 'Your music', app.hello.computerAudio ? 'A song from a file, or whatever plays on this computer.' : 'A song from a file, or live from a microphone or mixer.', [button('Open a song…', () => send('openTrack')), link('Play a test beat', actions.playTestBeat), app.hello.computerAudio ? link('Listen to this computer', () => actions.listenTo('computer')) : link('Use a microphone', () => actions.listenTo('input'))]]
        : [music, 'Your music', music ? 'Vizual11 hears your track.' : 'Press play in your DAW. Vizual11 listens to the track it is on.', []],
      [look, 'A look', 'Start from one you like. Everything can be changed.', [button('See the presets…', () => actions.browse('presets')), link('Surprise me', () => actions.looks.shuffle())]],
    ];
  }

  return {
    forget,
    again() { know(false); key = ''; this.tick(true); },
    /** Looks a few times a second whether a step was done. */
    tick(now = false) {
      if (audio.peak > 0.01) heard++;
      if (library.ui.welcomed || !app.ready || (!now && performance.now() - asked < 250)) return;
      asked = performance.now();
      const list = steps(), next = JSON.stringify([list.map(([done]) => done), app.hello.standalone, app.hello.computerAudio]);
      if (list.every(([done]) => done)) { const was = key; forget(); if (was) actions.toast('That is all it takes. Render video, on the right, makes the film. Press / to find anything.', 9000); return; }
      if (!key && list.filter(([done]) => done).length > 1 && !now) return forget();                 // somebody who knows their way around
      if (next === key) return;
      key = next;
      root.replaceChildren(iconButton('close', 'Close', forget), ...list.map(([done, title, text, ways], i) => h(done ? 'div.done' : 'div', {}, h('h2', {}, done ? icon('check') : h('i', {}, String(i + 1)), title), !done && h('p', {}, text), !done && h('div', {}, ...ways))));
      root.hidden = false;
    },
  };
}
