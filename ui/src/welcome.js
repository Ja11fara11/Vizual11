import { h } from './dom.js';
import { icon } from './icons.js';
import { button, iconButton, link } from './controls.js';
import { changeLibrary, library } from './library.js';
import { send } from './bridge.js';

const ASIDE = 4000;           // ms that the card stays away when somebody's own logo appears for the first time

/** Three steps for the first time, each to be done right there. What is done shrinks to a tick and its name, in front, and it all goes for good once everything is done or it is closed.
    `covered` tells whether something else needs the room, `toast` is where messages appear. */
export function createWelcome(root, app, actions, audio, { covered, toast }) {
  let key = '', heard = 0, asked = 0, hadLogo = null, aside = 0;
  const know = (yes) => { library.ui.welcomed = yes; changeLibrary((l) => { l.ui.welcomed = yes; }).catch(() => {}); };
  const forget = () => { root.hidden = true; key = ''; if (!library.ui.welcomed) know(true); };

  /** What is done of the logo, the music and the look. */
  const state = () => [!!app.doc.logo, app.hello.standalone ? !!app.track.name || !!app.listening.to : heard > 60, !!app.doc.preset || !!app.edited || actions.looks.canSwap()];
  function steps() {
    const alone = app.hello.standalone, [logo, music, look] = state();
    const file = h('input', { type: 'file', accept: '.svg,.png,image/svg+xml,image/png', hidden: true, onchange() { if (this.files[0]) actions.loadLogo(this.files[0]); } });
    return [
      [logo, 'Your logo', 'Drop a PNG or SVG anywhere here.', [file, button('Choose a file…', () => file.click())]],
      alone ? [music, 'Your music', 'A song, or what plays now.', [button('Open a song…', () => send('openTrack')), link('Test beat', actions.playTestBeat, { title: 'Play a test beat' }), app.hello.computerAudio ? link('This computer', () => actions.listenTo('computer'), { title: 'Listen to whatever plays on this computer' }) : link('Microphone', () => actions.listenTo('input'), { title: 'Listen to a microphone or mixer' })]]
        : [music, 'Your music', music ? 'Vizual11 hears your track.' : 'Press play in your DAW.', []],
      [look, 'A look', 'Everything can be changed later.', [button('See the presets…', () => actions.browse('presets')), link('Surprise me', () => actions.looks.shuffle())]],
    ];
  }
  /** The last word leads to the finished video. */
  function done() {
    if (app.hello.standalone && app.track.name && !app.song?.hasParts) actions.toast('That is all it takes. Give every part of the song a look of its own, then Render video makes the film.', 15000, { text: 'Cut the video to the song', run: () => actions.timeline.cutToSong() });
    else actions.toast(`That is all it takes. ${app.hello.standalone && app.track.name ? 'Render video' : 'Record'}, on the right, makes the film. Press / to find anything.`, 9000);
  }

  return {
    forget,
    again() { know(false); key = ''; this.tick(true); },
    /** Looks a few times a second whether a step was done. */
    tick(now = false) {
      if (audio.peak > 0.01) heard++;
      if (library.ui.welcomed || !app.ready) return;
      const time = performance.now(), logo = !!app.doc.logo;
      if (logo && hadLogo === false) aside = time + ASIDE;         // the first sight of one's own logo is the moment that counts
      hadLogo = logo;
      const away = time < aside || covered() || state().every(Boolean);           // with everything done, only the last word is still to come
      if (key && root.hidden !== away) { root.hidden = away; if (!away) toast.classList.add('high'); }
      if (!now && time - asked < 250) return;
      asked = time;
      const list = steps(), next = JSON.stringify([list.map(([done]) => done), app.hello.standalone, app.hello.computerAudio]), left = list.filter(([done]) => !done).length;
      if (!left) {
        root.hidden = true;
        if (!key) return forget();
        if (time < aside || covered() || (!toast.hidden && toast.querySelector('button'))) return;          // first whatever can be done about the logo
        forget(); done();
        return;
      }
      if (!key && left < 2 && !now) return forget();                 // somebody who knows their way around
      if (next === key) return;
      key = next;
      root.classList.toggle('last', left === 1);
      const open = list.map(([done, title, text, ways], i) => !done && h('div.step', {}, h('h2', {}, h('i', {}, String(i + 1)), title), h('p', {}, text), ways.length > 0 && h('div.ways', {}, ...ways))).filter(Boolean);
      const ticks = list.filter(([done]) => done).map(([, title]) => h('span', { role: 'img', 'aria-label': `${title}: done`, title: `${title}: done` }, icon('check'), title));
      root.replaceChildren(h('div.row', {}, ticks.length > 0 && h('div.done', {}, ...ticks), ...open, iconButton('close', 'Close', forget)));
      root.hidden = away;
      if (!away) toast.classList.add('high');
    },
  };
}
