import { byId, fromUnit, reach } from './params.js';
import { changeLibrary, library } from './library.js';

/** Knobs, pads and game controllers. Assignments are kept in the library, one control per target. */
export function createMidi({ setParam, run, slot, toast, learned }) {
  let learning = null, before = {};
  const label = (key) => { const [kind, a, b] = key.split(':'); return kind === 'cc' ? `CC ${b}` : kind === 'note' ? `Note ${b}` : kind === 'pc' ? `Program ${Number(b) + 1}` : kind === 'stick' ? `Stick ${a}` : `Button ${a}`; };
  const keyOf = (target) => Object.keys(library.midi).find((k) => library.midi[k] === target);

  function event(key, unit, press) {
    if (learning) {
      if (learning.startsWith('param:') ? unit === undefined : !press) return;
      const target = learning;
      learning = null;
      changeLibrary((l) => { for (const k in l.midi) if (l.midi[k] === target) delete l.midi[k]; l.midi[key] = target; }).then(() => { toast(`${label(key)} assigned.`); learned(); });
      return;
    }
    const target = library.midi[key];
    if (!target) { if (key.startsWith('pc:') && press) slot(Number(key.split(':')[2]) + 1); return; }
    const [kind, id] = [target.slice(0, target.indexOf(':')), target.slice(target.indexOf(':') + 1)];
    if (kind === 'param') { if (unit !== undefined && byId[id]) setParam(id, fromUnit(byId[id], unit * reach(byId[id]))); } else if (press) run(kind, id);
  }

  return {
    label: (target) => { const k = keyOf(target); return k ? label(k) : ''; },
    learn(target) { learning = target; toast(target.startsWith('param:') ? 'Turn the knob you want to use. Esc cancels.' : 'Press the key, pad or button you want to use. Esc cancels.', 12000); },
    cancel() { const was = learning; learning = null; return !!was; },
    clear: (target) => changeLibrary((l) => { for (const k in l.midi) if (l.midi[k] === target) delete l.midi[k]; }).then(learned),
    receive([status, a, b]) {
      const kind = status & 0xf0, channel = status & 0x0f;
      if (kind === 0x90 && b > 0) event(`note:${channel}:${a}`, b / 127, true);
      else if (kind === 0xb0) { const key = `cc:${channel}:${a}`; event(key, b / 127, b >= 64 && !(before[key] >= 64)); before[key] = b; }
      else if (kind === 0xc0) event(`pc:${channel}:${a}`, undefined, true);
    },
    /** Game controllers have no events, so they are looked at once per frame. */
    poll() {
      for (const pad of navigator.getGamepads?.() ?? []) {
        if (!pad) continue;
        pad.axes.forEach((v, i) => { const key = `stick:${i}`; if (Math.abs(v - (before[key] ?? 0)) > (learning ? 0.5 : 0.01)) { before[key] = v; event(key, 0.5 + 0.5 * (i % 2 ? -v : v), false); } });
        pad.buttons.forEach((v, i) => { const key = `button:${i}`; if (v.value !== (before[key] ?? 0)) { event(key, v.value, v.pressed && !(before[key] > 0.5)); before[key] = v.value; } });
      }
    },
  };
}
