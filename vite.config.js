import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so dist/ works from any subfolder (portfolio, GitHub Pages).
  base: './',
  build: {
    target: 'es2020',
    sourcemap: false,
  },
});
