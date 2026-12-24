/** Named colour sets, most prominent first. "Logo colours" is not in here: it comes from the logo. */
export const PALETTES = [
  ['Ember', '#ff5a1f', '#b3122a', '#ffb347', '#ffe9c9', '#4a0d16'], ['Glacier', '#8fd8ff', '#2f6fb0', '#d9f3ff', '#ffffff', '#123a5c'],
  ['Orchid', '#e65fb4', '#6f2c91', '#ff9ecb', '#ffe1f1', '#2e1246'], ['Moss', '#8fbf4d', '#35602d', '#d4e88a', '#f4f7d8', '#17301b'],
  ['Sodium', '#ffb000', '#8a4a00', '#ffd36b', '#fff2cc', '#3a1f00'], ['Bone', '#e8e4da', '#8d897f', '#c9c4b7', '#ffffff', '#3b3934'],
  ['Cobalt', '#2f5bff', '#0b1f7a', '#ff7a2e', '#cfe0ff', '#081040'], ['Lagoon', '#12b5a6', '#0a4f63', '#ff7f6a', '#c8fff4', '#062b38'],
  ['Vapour', '#ff4fd8', '#5b2bd9', '#28e0ff', '#f7d6ff', '#1c0f4d'], ['Verdigris', '#4fae95', '#7a3b22', '#d08a4e', '#e2f2e6', '#2b1a14'],
  ['Aurora', '#3dffa8', '#4b2fb0', '#7be0ff', '#e4fff3', '#120c3d'], ['Velvet', '#8a3ffc', '#3b0f6b', '#e8b64c', '#f3e3ff', '#1a0733'],
  ['Acid', '#c6ff2e', '#3f7a12', '#ff3fa4', '#f6ffd1', '#17330a'], ['Night City', '#ff2e4d', '#1a1c5e', '#26e6ff', '#ffe3ea', '#0a0b2b'],
  ['Mirage', '#e58a7b', '#3c3a78', '#f2c98f', '#fff0dd', '#191a3f'], ['Canyon', '#cf5b34', '#6d2a1c', '#9fb08a', '#f7dcc4', '#2f120d'],
  ['Adobe', '#c9764f', '#5f3a2e', '#8fb0c4', '#f4e2d3', '#2a1914'], ['Olive', '#b7a75a', '#565a2c', '#e6d9a6', '#faf5e3', '#262814'],
  ['Walnut', '#c08a4a', '#4c2f1c', '#e3c48f', '#f6ead4', '#21140c'], ['Prism', '#7a3cff', '#1677ff', '#ff3b3b', '#ffd83b', '#1b0b57'],
  ['Carnival', '#ff4f9a', '#6a2bd1', '#2ecb6f', '#ffc93b', '#260f52'], ['Candy', '#ff8ac4', '#6bbcff', '#ffe66b', '#ffffff', '#5a2a63'],
  ['Tropic', '#ff5c7a', '#0f7a4b', '#ffb13d', '#eaffd6', '#053322'], ['Mono', '#ffffff', '#6e6e6e', '#bdbdbd', '#ffffff', '#2a2a2a'],
].map(([name, ...colours]) => ({ name, colours }));
