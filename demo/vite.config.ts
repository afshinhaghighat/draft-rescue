import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const src = fileURLToPath(new URL('../src', import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: process.env.DEMO_BASE ?? '/draft-rescue/',
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^draft-rescue\/react$/, replacement: `${src}/react.ts` },
      { find: /^draft-rescue$/, replacement: `${src}/index.ts` },
    ],
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
