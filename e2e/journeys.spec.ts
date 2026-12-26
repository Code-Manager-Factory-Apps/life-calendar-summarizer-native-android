import { expect, test } from '@playwright/test';

test('opens the original sample and shows its report evidence', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sample report' }).click();
  await expect(page.getByRole('heading', { name: 'A little more of 2025' })).toBeVisible();
  await expect(page.getByText('13 entries · 22 logged hours · Original sample data')).toBeVisible();
  await expect(page.getByText('October', { exact: true })).toBeVisible();
  await expect(page.getByText('Monday gym session · 4×')).toBeVisible();
  await expect(page.getByText(/six-hour October coast day/)).toBeVisible();
});

test('replaces the sample with an imported year and recalculates after category correction', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sample report' }).click();
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.locator('#year').fill('2025');
  await page.locator('#calendar-file').setInputFiles({
    name: 'replacement.ics', mimeType: 'text/calendar',
    buffer: Buffer.from('BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:Office planning\nDTSTART:20250506T100000Z\nDTEND:20250506T120000Z\nEND:VEVENT\nEND:VCALENDAR'),
  });
  await expect(page.getByRole('heading', { name: 'Review your calendar' })).toBeVisible();
  await expect(page.getByText('Entries').locator('..')).toContainText('1');
  await page.getByLabel('Category for Office planning').selectOption('travel');
  await page.getByRole('button', { name: 'Continue to your year' }).click();
  await expect(page.getByText('1 entries · 2 logged hours · From your calendar export')).toBeVisible();
  await expect(page.getByText('Travel', { exact: true })).toBeVisible();
});

test('rejects an unreadable replacement while preserving the previous report', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sample report' }).click();
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.locator('#year').fill('2025');
  await page.locator('#calendar-file').setInputFiles({ name: 'broken.ics', mimeType: 'text/calendar', buffer: Buffer.from('not a calendar') });
  await expect(page.getByRole('alert')).toContainText('No calendar events were found');
  await page.getByRole('button', { name: 'Your year' }).click();
  await expect(page.getByText('13 entries · 22 logged hours · Original sample data')).toBeVisible();
});

test('print action reaches the browser print flow', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sample report' }).click();
  await page.getByRole('button', { name: 'Export or share' }).click();
  await page.evaluate(() => { window.print = () => { document.documentElement.dataset.printCalled = 'yes'; }; });
  await page.getByRole('button', { name: 'Export printable PDF' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-print-called', 'yes');
});

test('offline reload after a successful service worker install', async ({ page, context }) => {
  await page.goto('/');
  await page.waitForTimeout(500);
  const registered = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return false;
    await navigator.serviceWorker.ready.catch(() => undefined);
    return Boolean(await navigator.serviceWorker.getRegistration());
  });
  test.skip(!registered, 'The development server does not register the production service worker; run the built preview for this check.');
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Open sample report' })).toBeVisible();
});

test('persists datasets and edits across restart', async () => {
  test.todo('Requires the persistent StorageAdapter, which is not present in this combined build.');
});

test('pairs two devices and receives a report without a server', async () => {
  test.todo('Requires the peer-to-peer pairing and encrypted transport flow, which is not present in this combined build.');
});
