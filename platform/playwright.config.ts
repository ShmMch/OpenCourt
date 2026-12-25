import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  use: { baseURL: 'http://localhost:8787', timezoneId: 'Asia/Jerusalem', locale: 'he-IL' },
  webServer: [
    { command: 'npx wrangler dev --port 8787 --inspector-port 9331', url: 'http://localhost:8787/api/health', timeout: 60_000 },
    { command: 'npx wrangler dev --env production --port 8788 --inspector-port 9332', url: 'http://localhost:8788/api/health', timeout: 60_000 }
  ],
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'], viewport: { width: 360, height: 740 } } }
  ]
});
