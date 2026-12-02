import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  use: { baseURL, trace: 'retain-on-failure' },
  webServer: {
    command: 'npx vite build && node scripts/e2e-server.ts',
    url: `${baseURL}/api/health`,
    timeout: 60_000,
  },
});
