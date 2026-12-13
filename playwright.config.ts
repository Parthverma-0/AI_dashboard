import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run against the local test gateway (see tests/gateway/server.ts).
// E2E_PREVIEW=1 tests the production bundle instead of the dev server.
const app = process.env.E2E_PREVIEW ? 'npx vite build && npx vite preview' : 'npx vite';
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:5199', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: [
    { command: 'npm run gateway', url: 'http://localhost:54399/health', env: { GATEWAY_PORT: '54399' }, timeout: 120_000 },
    {
      command: `${app} --port 5199 --strictPort`, url: 'http://localhost:5199',
      env: { VITE_SUPABASE_URL: 'http://localhost:54399', VITE_SUPABASE_ANON_KEY: 'local-test-key' },
    },
  ],
});
