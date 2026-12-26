import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { buildInfoDefines } from './scripts/build-info.mjs';

export default defineConfig({
  define: buildInfoDefines(fileURLToPath(new URL('.', import.meta.url))),
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('index.html', import.meta.url)),
        civet: fileURLToPath(new URL('civet/index.html', import.meta.url)),
      },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
