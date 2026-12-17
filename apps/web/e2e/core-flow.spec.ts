import { expect, test } from '@playwright/test';

test('register, design a cabinet, see results, export a cut list', async ({ page }) => {
  const email = `e2e-${Date.now()}@example.test`;
  await page.goto('/register');
  await page.getByLabel('Your name').fill('E2E Owner');
  await page.getByLabel('Workshop or company name').fill('E2E Workshop');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/^Password/).fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page).toHaveURL(/\/app$/);

  await page.getByLabel('Project name').fill('E2E base unit');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\/app\/projects\//);

  // Engine runs in the worker: results appear without a server round trip.
  await page.getByRole('tab', { name: 'Cut list' }).click();
  await expect(page.getByRole('cell', { name: 'Side' })).toBeVisible();

  // An impossible design is refused with a workshop-readable message.
  await page.getByLabel('Shelves').fill('20');
  await expect(page.getByRole('alert')).toContainText('Too many shelves');
  await page.getByLabel('Shelves').fill('1');
  await expect(page.getByText(/Saved · revision \d+/)).toBeVisible({ timeout: 10_000 });

  await page.getByRole('tab', { name: 'Exports' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Cut list (CSV)' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.csv$/);
});
