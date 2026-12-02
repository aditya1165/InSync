import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// One project per test layer (plan §2.1). Layers that have no tests yet pass while empty; the gate
// prints each layer's count, so an empty layer is visible.
export default defineConfig({
  test: {
    passWithNoTests: true,
    projects: [
      { extends: true, test: { name: 'unit', include: ['test/unit/**/*.test.ts'], environment: 'node' } },
      { extends: true, test: { name: 'commands', include: ['test/commands/**/*.test.ts'], environment: 'node' } },
      { extends: true, test: { name: 'golden', include: ['test/golden/**/*.test.ts'], environment: 'node' } },
      { extends: true, test: { name: 'api', include: ['test/api/**/*.test.ts'], environment: 'node' } },
      { extends: true, test: { name: 'arch', include: ['test/arch/**/*.test.ts'], environment: 'node' } },
      {
        extends: true,
        plugins: [react()],
        test: { name: 'component', include: ['client/src/**/*.test.tsx'], environment: 'jsdom' },
      },
    ],
  },
});
