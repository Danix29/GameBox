import { defineConfig } from 'vitest/config';

// Apart from the rest: coverage counters and the module wrapper of Vitest make the code
// several times slower than in the app, so a time measured with them says nothing.
export default defineConfig({
  test: {
    include: ['bench/**/*.bench.test.ts'],
    experimental: { viteModuleRunner: false },
    // Absorbs a busy machine.
    retry: 2,
    silent: false,
  },
});
