import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: rootDir,
  test: {
    environment: 'jsdom',
    setupFiles: [path.resolve(rootDir, 'src/__tests__/setup.ts')],
    include: ['src/__tests__/**/*.test.ts'],
  },
});
