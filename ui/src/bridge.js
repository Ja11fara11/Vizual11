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
export async function uploadMedia(file) {
  if (!juce) return URL.createObjectURL(file);
  return (await (await api(`media?name=${encodeURIComponent(file.name)}`, file)).json()).id;
}

/** Sends video frames. A WebSocket moves megabytes several times faster than fetch() does. */
export function frameChannel() {
  const socket = new WebSocket(`ws://${location.host}/api/socket?token=${token}`), waiting = [];
  socket.binaryType = 'arraybuffer';
  const opened = new Promise((resolve) => { socket.onopen = () => resolve(true); socket.onerror = () => resolve(false); });
  socket.onmessage = (e) => waiting.shift()(new Uint8Array(e.data)[0] === 1);
  socket.onclose = () => { while (waiting.length) waiting.shift()(false); };
  return {
    /** Resolves to false once the export no longer wants frames. Replies come in sending order. */
    async send(session, index, packet) {
      if (!(await opened) || socket.readyState !== WebSocket.OPEN) return false;
      new Int32Array(packet.buffer, 0, 2).set([session, index]);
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
