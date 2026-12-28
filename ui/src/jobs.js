/** What each instrument moves when nobody has said anything else, in the order of PARTS and best first.
    The last one of every list shows in every scene and belongs to that instrument alone. */
const hits = (id, amount, release = 220) => ({ id, source: 'part', by: 'hits', amount, attack: 5, release });
const level = (id, amount, attack = 20, release = 300) => ({ id, source: 'part', by: 'level', amount, attack, release });
const JOBS = [
  [hits('punch', 0.4), hits('logoScale', 0.05), hits('punch', 0.4)],
  [hits('split', 0.7, 300), hits('shake', 0.4, 300), hits('split', 0.7, 300)],
  [hits('buzz', 0.5, 160), hits('brightness', 0.07, 140), hits('buzz', 0.5, 160)],
  [hits('shake', 0.3), hits('logoRotation', 0.02), hits('twist', 0.05, 300)],
  [level('shape', 0.4), level('intensity', 0.35), level('lens', 0.35)],
  [level('textSize', 0.07), level('logoScale', 0.06), level('brightness', 0.12)],
  [level('intensity', 0.3), level('symmetry', 0.2), level('sway', 0.6)],
  [level('camera', 0.3, 400, 1500), level('trails', 0.4, 400, 1500), level('vignette', -0.5, 400, 1500)],
];
/** For an instrument whose own controls are all moved by something else already. */
const REST = [level('trails', 0.4), level('sway', 0.5), hits('buzz', 0.4), level('hue', 0.1), level('lens', 0.3), hits('shake', 0.3), level('vignette', -0.4), hits('twist', 0.05), hits('brightness', 0.07)];

/** One movement for each instrument, by the control it moves. `shows` tells whether a movement of a control would be seen now, `taken` whether it moves already, and every `turn` shares them out differently.
    Who else is playing makes no difference, so nothing jumps when an instrument falls silent. */
export function share({ shows, taken, turn = 0 }) {
  const given = {}, can = ({ id }) => !given[id] && !taken(id) && shows(id);
  JOBS.forEach((list, part) => {
    const n = list.length, order = [...list.map((_, i) => list[(i + turn) % n]), ...REST], job = order.find(can);
    if (job) { const { id, ...mod } = job; given[id] = { ...mod, part }; }
  });
  return given;
}
