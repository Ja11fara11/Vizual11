import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

// The website: ui/site, running the same engine as the app. Every %NAME% below is filled in at build time.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)));
const repo = 'https://github.com/Ja11fara11/Vizual11';
const text = {
  VERSION: version, REPO: repo,
  INSTALLER: `${repo}/releases/download/v${version}/Vizual11-${version}-Windows-Setup.exe`,
};

export default defineConfig({
  root: 'site',
  base: './',
  server: { fs: { allow: ['../..'] } },
  plugins: [{ name: 'fill-in', transformIndexHtml: { order: 'pre', handler: (html) => html.replace(/%([A-Z]+)%/g, (all, k) => text[k] ?? all) } }],
  build: { outDir: '../dist-site', emptyOutDir: true, target: ['chrome111', 'safari16.4', 'firefox115'], chunkSizeWarningLimit: 2000 },
});
