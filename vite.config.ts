import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base so the same build works at the repo Pages subpath
// (science-wizard.github.io/Signalbox-/) and from a local preview.
export default defineConfig({
  base: './',
  plugins: [react()],
});
