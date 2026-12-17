import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Same-origin API in dev, mirroring production routing (/v1 -> API).
  server: { proxy: { '/v1': 'http://localhost:4000' } },
  worker: { format: 'es' },
  // The 3D viewer (three.js, ~950 kB) is a lazily loaded chunk.
  build: { chunkSizeWarningLimit: 1000 },
  test: { include: ['src/**/*.test.{ts,tsx}'], environment: 'jsdom', globals: true },
});
