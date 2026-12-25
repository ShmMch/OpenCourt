import { defineConfig, devices } from '@playwright/test';
import { DIR, E2E_SECRET } from './tests/e2e/prepare.mjs';

const accounts = `--persist-to ${DIR} --var BETTER_AUTH_SECRET:${E2E_SECRET} --var GOOGLE_CLIENT_ID:test --var GOOGLE_CLIENT_SECRET:test`;
export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  use: { baseURL: 'http://localhost:8787', timezoneId: 'Asia/Jerusalem', locale: 'he-IL' },
  webServer: [
    { command: `node tests/e2e/prepare.mjs && npx wrangler dev --port 8787 --inspector-port 9331 ${accounts}`, url: 'http://localhost:8787/api/health', timeout: 60_000 },
    { command: 'npx wrangler dev --env production --port 8788 --inspector-port 9332', url: 'http://localhost:8788/api/health', timeout: 60_000 }
  ],
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'], viewport: { width: 360, height: 740 } } }
  ]
});
