import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths, so the build works from a GitHub Pages sub-folder.
  base: './',
  // host: true listens on the local network, so a phone on the same Wi-Fi can connect.
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
});
