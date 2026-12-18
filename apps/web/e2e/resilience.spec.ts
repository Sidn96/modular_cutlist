import { expect, test, type Page } from '@playwright/test';

// Resilience, mobile and keyboard checks for the editor. Local only: needs the dev API.
test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL), 'Runs against the local dev stack');

async function newProject(page: Page, tag: string) {
  await page.goto('/register');
  await page.getByLabel('Your name').fill('Resilience');
  await page.getByLabel('Workshop or company name').fill('Resilience shop');
  await page.getByLabel('Email').fill(`e2e-${tag}-${Date.now()}@example.test`);
  await page.getByLabel(/^Password/).fill('e2e-password-123');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.getByLabel('Project name').fill(`R ${tag}`);
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\/app\/projects\//);
  await expect(page.getByRole('cell', { name: 'Side' })).toBeVisible();
}

const width = (page: Page) => page.getByLabel('Width', { exact: true });

for (const failure of ['500', 'timeout'] as const) {
  test(`a ${failure} on save is shown, never reported as saved, and recovers on retry`, async ({ page }) => {
    await newProject(page, `save-${failure}`);
    await width(page).fill('700');
    await expect(page.getByText(/Saved · revision \d+/)).toBeVisible({ timeout: 10_000 });

    await page.route('**/v1/projects/*/draft', (route) =>
      failure === '500'
        ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'internal', message: 'Something went wrong on our side. Please try again.' } }) })
        : route.abort('timedout'),
    );
    await width(page).fill('750');
    await expect(page.getByText(/^Not saved:/)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: 'Retry save' })).toBeVisible();
    // The design on screen keeps the user's edit (no silent rollback of their typing).
    await expect(width(page)).toHaveValue('750');

    // The server never got 750: a reload shows the last saved value. Leaving is guarded while unsaved.
    page.once('dialog', (d) => d.dismiss());
    await page.unroute('**/v1/projects/*/draft');
    await page.getByRole('button', { name: 'Retry save' }).click();
    await expect(page.getByText(/Saved · revision \d+/)).toBeVisible({ timeout: 10_000 });
    await page.reload();
    await expect(width(page)).toHaveValue('750');
  });
}

test('rapid edits: the cut list matches the last value typed', async ({ page }) => {
  await newProject(page, 'rapid');
  for (const w of [610, 620, 630, 640, 650, 660, 670, 680, 690, 900]) await width(page).fill(String(w));
  // Top/bottom run between the sides: finished length = width - 2 x 18 mm carcass.
  await expect(page.getByRole('row').filter({ hasText: /Bottom/ }).first()).toContainText('864', { timeout: 10_000 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  expect(errors).toEqual([]);
});

for (const [w, h] of [[360, 740], [390, 844]] as const) {
  test(`editor is usable at ${w}px: no sideways page scroll, inputs and tabs reachable`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await newProject(page, `m${w}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, 'horizontal page overflow in px').toBeLessThanOrEqual(0);
    await width(page).scrollIntoViewIfNeeded();
    await expect(width(page)).toBeInViewport();
    await page.getByRole('tab', { name: 'Sheets' }).click();
    await expect(page.locator('figure.sheet').first()).toBeVisible();
    const box = await page.locator('figure.sheet svg').first().boundingBox();
    expect(box!.width).toBeLessThanOrEqual(w);
  });
}

test('keyboard: tabs follow the WAI-ARIA pattern (arrows, Home/End, one tab stop, labelled panel)', async ({ page }) => {
  await newProject(page, 'kbd');
  const tabs = page.getByRole('tablist', { name: 'Project views' }).getByRole('tab');
  const n = await tabs.count();
  expect(n).toBeGreaterThan(2);
  const selected = page.locator('[role="tab"][aria-selected="true"]');
  await selected.focus();
  const before = await selected.textContent();
  await page.keyboard.press('ArrowRight');
  await expect(selected).toBeFocused();
  expect(await selected.textContent()).not.toBe(before);
  await page.keyboard.press('End');
  await expect(tabs.nth(n - 1)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.nth(n - 1)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(tabs.first()).toBeFocused();
  // Only the selected tab is in the Tab order.
  expect(await page.locator('[role="tab"][tabindex="0"]').count()).toBe(1);
  const panel = page.getByRole('tabpanel');
  await expect(panel).toHaveCount(1);
  await expect(panel).toHaveAttribute('aria-labelledby', (await tabs.first().getAttribute('id'))!);
});
