import { execFileSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';

const API_DIR = new URL('../../api/', import.meta.url).pathname;
/**
 * Locally the API logs emails instead of sending them. On a deployed site real mail goes out, so use
 * Resend's test inbox (accepts everything, never bounces) to protect the sending domain's reputation.
 */
const testEmail = (tag: string) =>
  process.env.PLAYWRIGHT_BASE_URL ? `delivered+e2e-${tag}-${Date.now()}@resend.dev` : `e2e-${tag}-${Date.now()}@example.test`;

/** Arranges test state (see apps/api/scripts/e2e-set-plan.ts). Not a payment path. */
const setPlan = (email: string, plan: string) =>
  execFileSync('pnpm', ['exec', 'tsx', '--env-file=.env', 'scripts/e2e-set-plan.ts', email, plan], { cwd: API_DIR, stdio: 'pipe' });

async function register(page: Page, email: string) {
  await page.goto('/register');
  await page.getByLabel('Your name').fill('E2E Owner');
  await page.getByLabel('Workshop or company name').fill('E2E Workshop');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/^Password/).fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

async function createProject(page: Page, name: string) {
  await page.getByLabel('Project name').fill(name);
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\/app\/projects\//);
}

test('Free: design, save, reopen, see cut list and sheets; exports and 3D are restricted', async ({ page }) => {
  const email = testEmail('free');
  await register(page, email);
  // The banner reports what really happened to the verification email (dev server: written to the log).
  if (!process.env.PLAYWRIGHT_BASE_URL) await expect(page.getByRole('status').filter({ hasText: 'not configured' })).toBeVisible();

  await createProject(page, 'E2E base unit');
  await expect(page.getByRole('cell', { name: 'Side' })).toBeVisible();

  await page.getByLabel('Width', { exact: true }).fill('800');
  await page.getByLabel('Shelves').fill('20');
  await expect(page.getByRole('alert')).toContainText('Must be between 0 and 10');
  await page.getByLabel('Shelves').fill('1');
  await expect(page.getByText(/Saved · revision \d+/)).toBeVisible({ timeout: 10_000 });

  // Reopen: the saved design comes back.
  await page.reload();
  await expect(page.getByLabel('Width', { exact: true })).toHaveValue('800');

  await page.getByRole('tab', { name: 'Sheets' }).click();
  await expect(page.locator('figure.sheet').first()).toBeVisible();

  await page.getByRole('tab', { name: /3D/ }).click();
  await expect(page.getByText('Available on Basic and above')).toBeVisible();

  await page.getByRole('tab', { name: 'Exports' }).click();
  await expect(page.getByRole('button', { name: /Cut list \(CSV\)/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: /Sheet layouts \(DXF\)/ })).toBeDisabled();

  // The server refuses even if the UI is bypassed.
  const projectId = page.url().split('/').pop()!;
  const res = await page.request.post(`/v1/projects/${projectId}/exports`, { headers: { 'x-panelura-csrf': '1' }, data: { format: 'cutlist.csv' } });
  expect(res.status()).toBe(402);
  const second = await page.request.post('/v1/projects', { headers: { 'x-panelura-csrf': '1' }, data: { name: 'Second' } });
  expect(second.status()).toBe(402);
});

test('Basic entitlements: 3D, PDF and CSV available; DXF still restricted', async ({ page }) => {
  test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL), 'Sets the plan through the local database; on staging use a real test-mode subscription instead');
  const email = testEmail('basic');
  await register(page, email);
  setPlan(email, 'basic');
  await page.reload();
  await createProject(page, 'E2E basic');

  await page.getByRole('tab', { name: '3D' }).click();
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15_000 });

  await page.getByRole('tab', { name: 'Exports' }).click();
  const csv = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Cut list (CSV)' }).click();
  expect((await csv).suggestedFilename()).toMatch(/-cutlist\.csv$/);
  const pdf = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Manufacturing pack (PDF)' }).click();
  expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/);
  await expect(page.getByRole('button', { name: /Sheet layouts \(DXF\)/ })).toBeDisabled();

  // Upgrade (state arranged) and DXF becomes available.
  setPlan(email, 'professional');
  await page.reload();
  await page.getByRole('tab', { name: 'Exports' }).click();
  const dxf = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Sheet layouts (DXF)' }).click();
  expect((await dxf).suggestedFilename()).toMatch(/-layout\.dxf$/);
});

// Needs a Razorpay TEST-mode account configured on the API (rzp_test_ keys, test plans, and a
// webhook reaching this machine). Without it this test cannot run and is reported as skipped.
test('Razorpay test mode: subscribe to Basic through Checkout', async ({ page }) => {
  test.skip(process.env.E2E_RAZORPAY_TEST !== '1', 'Set E2E_RAZORPAY_TEST=1 with Razorpay test keys configured on the API');
  const email = testEmail('pay');
  await register(page, email);
  await page.goto('/app/billing');
  await page.getByRole('button', { name: 'Choose Basic' }).click();
  const frame = page.frameLocator('iframe.razorpay-checkout-frame');
  await expect(frame.locator('body')).toBeVisible({ timeout: 20_000 });
  // Card details are typed by the tester in Razorpay's own frame using Razorpay's published test card;
  // this suite does not automate entry of card numbers.
  await page.pause();
  await expect(page.getByText('Your Basic plan is active.')).toBeVisible({ timeout: 120_000 });
});
