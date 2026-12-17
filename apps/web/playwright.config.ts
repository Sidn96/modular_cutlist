import { defineConfig, devices } from '@playwright/test';

/**
 * Local (default): needs the API (port 4000, with its database) and Vite (5173); started here if not running.
 * Staging: set PLAYWRIGHT_BASE_URL=https://staging.panelura.com to run against a deployed site; no local
 * servers are started, and tests that arrange state through the local database skip themselves.
 * Uses the locally installed Google Chrome (no browser download). Set PW_CHANNEL=chromium to use
 * Playwright's bundled Chromium instead (after `npx playwright install chromium`).
 */
const remote = process.env.PLAYWRIGHT_BASE_URL;

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  workers: 1,
  use: { baseURL: remote ?? 'http://localhost:5173', trace: 'retain-on-failure' },
  projects: [{ name: 'chrome', use: { ...devices['Desktop Chrome'], channel: process.env.PW_CHANNEL === 'chromium' ? undefined : 'chrome' } }],
  webServer: remote ? [] : [
    { command: 'pnpm --filter @panelura/api dev', url: 'http://localhost:4000/healthz', reuseExistingServer: true, cwd: '../..' },
    { command: 'pnpm --filter @panelura/web dev', url: 'http://localhost:5173', reuseExistingServer: true, cwd: '../..' },
  ],
});
