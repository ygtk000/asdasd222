import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'tools/**/*.test.ts'],
    environment: 'node', // renderer tests opt into jsdom via `// @vitest-environment jsdom`
  },
});
