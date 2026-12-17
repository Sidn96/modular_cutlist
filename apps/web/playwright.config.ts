import { defineConfig, devices } from '@playwright/test';

/** Needs the API (port 4000, with its database) and Vite (5173). Started here if not already running. */
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  use: { baseURL: 'http://localhost:5173', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    { command: 'pnpm --filter @cutlist/api dev', url: 'http://localhost:4000/healthz', reuseExistingServer: true, cwd: '../..' },
    { command: 'pnpm --filter @cutlist/web dev', url: 'http://localhost:5173', reuseExistingServer: true, cwd: '../..' },
  ],
});
