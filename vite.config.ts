import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The SPA build. The server serves dist/client from the same origin as the API (design §3).
export default defineConfig({
  root: 'client',
  plugins: [react()],
  build: { outDir: '../dist/client', emptyOutDir: true },
});
