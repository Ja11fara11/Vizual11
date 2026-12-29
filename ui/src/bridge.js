// Talks to VisualView.cpp (small messages, through JUCE) and LocalServer.cpp (bulk data, over loopback HTTP).
const juce = window.__JUCE__?.backend;
const query = new URLSearchParams(location.search);
const token = query.get('token') ?? '';

export const role = query.get('role') ?? 'editor';
export const native = !!juce;

const listeners = {};
export const on = (type, fn) => { (listeners[type] ??= []).push(fn); };
const dispatch = (type, data) => listeners[type]?.forEach((fn) => fn(data));

export const send = (type, data = {}) => (juce ? juce.emitEvent('ui', { type, ...data }) : mock?.receive(type, data));

export async function api(path, body) {
  if (!juce) return mock.api(path, body);
  const r = await fetch(`/api/${path}`, { method: body === undefined ? 'GET' : 'POST', body, headers: { 'X-Vizual-Token': token } });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r;
}

/** Arguments for fetch() that read a stored file, and the upload that stores one. */
export const mediaUrl = (id) => (juce ? [`/api/media?id=${encodeURIComponent(id)}`, { headers: { 'X-Vizual-Token': token } }] : [id]);
/** An address that a player can read from piece by piece, however long the clip is. Players cannot send headers, so the token stands in it. */
export const streamUrl = (id) => (juce ? `/api/media?id=${encodeURIComponent(id)}&token=${token}` : id);
export async function uploadMedia(file, tell) {
  if (!juce) return URL.createObjectURL(file);
  return (await (await api(`media?name=${encodeURIComponent(file.name)}&upload=${await upload(file, tell)}`, '')).json()).id;
}
/** Turns a clip that cannot be played here into one that can. Returns its new id. */
export async function convertMedia(id, tell) {
  if (!juce) throw new Error('convert');
  const path = `convert?id=${encodeURIComponent(id)}`;
  for (let now = await (await api(path, '')).json(); ; now = await (await api(path)).json()) {
    if (now.id) return now.id;
    tell(now.progress);
    await new Promise((ok) => { setTimeout(ok, 250); });
  }
}
/** Opens a song, unless it is no longer `wanted` when all of it has arrived. */
export async function uploadSong(file, tell, wanted) {
  const id = juce ? `&upload=${await upload(file, tell)}` : '';
  if (!await wanted()) return false;
  await api(`track?name=${encodeURIComponent(file.name)}${id}`, '');
  return true;
}

/** Sends a file in pieces, however large it is, and returns the name it can be asked for by. `tell` hears how much has arrived, from 0 to 1. */
async function upload(file, tell) {
  const piece = 4 << 20, id = Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 10)).join(''), to = channel(`upload?id=${id}&`), flight = [];
  const land = async () => { if (!(await flight.shift())) throw new Error('upload'); };
  try {
    for (let at = 0; at < file.size; at += piece) {
      flight.push(to.send(await file.slice(at, at + piece).arrayBuffer()));
      if (flight.length > 3) await land();
      tell?.(Math.min(1, (at + piece) / file.size));
    }
    while (flight.length) await land();
  } finally { to.close(); }
  return id;
}

/** Sends video frames: each one begins with the number of its take and its own. */
export function frameChannel() {
  const to = channel('socket?');
  return { send(session, index, packet) { new Int32Array(packet.buffer, 0, 2).set([session, index]); return to.send(packet); }, close: to.close };
}
/** A WebSocket moves megabytes several times faster than fetch() does, and has no limit. */
function channel(path) {
  const socket = new WebSocket(`ws://${location.host}/api/${path}token=${token}`), waiting = [];
  socket.binaryType = 'arraybuffer';
  const opened = new Promise((resolve) => { socket.onopen = () => resolve(true); socket.onerror = () => resolve(false); });
  socket.onmessage = (e) => waiting.shift()(new Uint8Array(e.data)[0] === 1);
  socket.onclose = () => { while (waiting.length) waiting.shift()(false); };
  return {
    /** Resolves to false once nobody wants more. Replies come in sending order. */
    async send(packet) {
      if (!(await opened) || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(packet);
      return new Promise((resolve) => { waiting.push(resolve); });
    },
    close() { socket.close(); },
  };
}

let mock = null;
export async function connect() {
  if (juce) {
    juce.addEventListener('frame', (m) => dispatch('frame', m));
    juce.addEventListener('msg', (m) => dispatch(m.type, m));
  } else if (import.meta.env.DEV) {
    // `npm run dev`: a synthetic beat stands in for the plugin.
    mock = (await import('./mock.js')).createMock(dispatch);
  }
  send('ready');
}
