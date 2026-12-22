import { defineConfig } from 'vite';

// Fixed file names, because CMake embeds exactly index.html, app.js and app.css.
export default defineConfig({
  base: './',
  server: { fs: { allow: ['..'] } },
  build: {
    target: ['chrome111', 'safari16.4'],
    modulePreload: false,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: { codeSplitting: false, entryFileNames: 'app.js', assetFileNames: 'app[extname]' },
    },
  },
});
