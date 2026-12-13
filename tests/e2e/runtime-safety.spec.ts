import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const KEY = 'leave-requests-v1';
const NOW = '2026-04-13T08:00:00Z';
const header = 'id,userId,leaveType,startDate,endDate,reason,status,createdAt,updatedAt';
const row = (id: string, reason = 'Runtime import') => [id, 'u-1', 'Vacation', '2026-04-20T09:00:00Z', '2026-04-21T09:00:00Z', reason, 'Submitted', NOW, NOW].join(',');
const csv = (id: string, reason?: string) => header + '\n' + row(id, reason);
const file = (content: string) => ({ name: 'import.csv', mimeType: 'text/csv', buffer: Buffer.from(content) });
const stored = (page: Page) => page.evaluate(key => localStorage.getItem(key), KEY);

async function dashboard(page: Page, raw = '[]') {
  await page.clock.setFixedTime(new Date(NOW));
  await page.addInitScript(({ key, raw }) => {
    if (!sessionStorage.getItem('runtime-test-initialized')) {
      localStorage.setItem(key, raw);
      sessionStorage.setItem('runtime-test-initialized', '1');
    }
  }, { key: KEY, raw });
  await page.goto('./');
  await page.getByRole('button', { name: /Enter Dashboard/i }).click();
  await expect(page.getByRole('heading', { name: /Leave Operations Studio/i })).toBeVisible();
}

async function role(page: Page, name: 'Manager' | 'Employee') {
  // MUI's exiting listbox shares the Role label with the actual select.
  const select = page.getByRole('combobox', { name: 'Role', exact: true });
  await select.click();
  await page.getByRole('listbox', { name: 'Role', exact: true }).getByRole('option', { name, exact: true }).click();
  await expect(select).toHaveAttribute('aria-expanded', 'false');
  await expect(select).toHaveText(name);
  await expect(page.getByRole('listbox', { name: 'Role', exact: true })).toBeHidden();
}

async function upload(page: Page, content: string) {
  await page.getByLabel('Import CSV file').setInputFiles(file(content));
}

type PendingRead = { resolve: (value: string) => void; reject: (reason: Error) => void };
type ReadWindow = Window & { pendingReads: PendingRead[] };
async function interceptReads(page: Page) {
  await page.evaluate(() => {
    const target = window as unknown as ReadWindow;
    target.pendingReads = [];
    File.prototype.text = function () {
      return new Promise<string>((resolve, reject) => target.pendingReads.push({ resolve, reject }));
    };
  });
}

test('valid empty store stays empty across reload; successful import is durable', async ({ page }) => {
  await dashboard(page);
  expect(await stored(page)).toBe('[]');
  await page.reload();
  await page.getByRole('button', { name: /Enter Dashboard/i }).click();
  expect(await stored(page)).toBe('[]');
  await role(page, 'Manager');
  await upload(page, csv('durable'));
  await expect(page.getByText(/Imported 1 record\(s\)/)).toBeVisible();
  expect(JSON.parse((await stored(page))!)[0]).toMatchObject({ id: 'durable', status: 'Submitted' });
  await page.reload();
  await page.getByRole('button', { name: /Enter Dashboard/i }).click();
  await expect(page.locator('tbody tr', { hasText: 'Runtime import' })).toHaveCount(1);
});

test('corrupt storage is preserved and import is disabled', async ({ page }) => {
  await dashboard(page, '{invalid json');
  await expect(page.getByText(/Saved data could not be read or initialized/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export original' })).toBeVisible();
  await role(page, 'Manager');
  await expect(page.getByRole('button', { name: 'Import CSV', exact: true })).toBeDisabled();
  expect(await stored(page)).toBe('{invalid json');
});

test('quota failure does not publish a successful import or change stored data', async ({ page }) => {
  await dashboard(page);
  await role(page, 'Manager');
  await page.evaluate(key => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException('Injected quota error', 'QuotaExceededError');
      return original.call(this, name, value);
    };
  }, KEY);
  await upload(page, csv('failed', 'Never committed'));
  await expect(page.getByText(/CSV import failed\. Saved data was not changed/)).toBeVisible();
  await expect(page.locator('tbody tr', { hasText: 'Never committed' })).toHaveCount(0);
  await expect(page.getByText(/Imported 1 record\(s\)/)).toHaveCount(0);
  expect(await stored(page)).toBe('[]');
});

test('external storage replacement is detected before import can overwrite it', async ({ page }) => {
  await dashboard(page);
  await role(page, 'Manager');
  await page.evaluate(key => localStorage.setItem(key, ' [ ] '), KEY);
  await upload(page, csv('conflict'));
  await expect(page.getByText(/Saved data changed in another tab/).first()).toBeVisible();
  expect(await stored(page)).toBe(' [ ] ');
  await expect(page.getByRole('button', { name: 'Import CSV', exact: true })).toBeDisabled();
});

test('role change invalidates an outstanding asynchronous read', async ({ page }) => {
  await dashboard(page);
  await role(page, 'Manager');
  await interceptReads(page);
  await upload(page, csv('stale'));
  await expect.poll(() => page.evaluate(() => (window as unknown as ReadWindow).pendingReads.length)).toBe(1);
  await role(page, 'Employee');
  await expect(page.getByRole('button', { name: 'Import CSV', exact: true })).toBeDisabled();
  await page.evaluate(content => (window as unknown as ReadWindow).pendingReads[0].resolve(content), csv('stale'));
  await expect(page.getByText(/Import cancelled because the data or role changed/)).toBeVisible();
  expect(await stored(page)).toBe('[]');
});

test('newer file wins even if an earlier read finishes later', async ({ page }) => {
  await dashboard(page);
  await role(page, 'Manager');
  await interceptReads(page);
  await upload(page, csv('old'));
  await expect.poll(() => page.evaluate(() => (window as unknown as ReadWindow).pendingReads.length)).toBe(1);
  await upload(page, csv('new', 'New import'));
  await expect.poll(() => page.evaluate(() => (window as unknown as ReadWindow).pendingReads.length)).toBe(2);
  await page.evaluate(content => (window as unknown as ReadWindow).pendingReads[1].resolve(content), csv('new', 'New import'));
  await expect(page.getByText(/Imported 1 record\(s\)/)).toBeVisible();
  await page.evaluate(async content => {
    (window as unknown as ReadWindow).pendingReads[0].resolve(content);
    // Drain the resolved promise and subsequent browser task.
    await new Promise<void>(resolve => setTimeout(resolve, 0));
  }, csv('old'));
  expect(JSON.parse((await stored(page))!).map((r: { id: string }) => r.id)).toEqual(['new']);
  await expect(page.locator('tbody tr', { hasText: 'New import' })).toHaveCount(1);
});

test('partial import reports rejected overlap and persists only accepted rows', async ({ page }) => {
  await dashboard(page);
  await role(page, 'Manager');
  const download = page.waitForEvent('download');
  await upload(page, header + '\n' + row('first') + '\n' + row('overlap', 'Overlapping row'));
  const report = await download;
  expect(report.suggestedFilename()).toMatch(/^leave-import-errors-.*\.csv$/);
  await expect(page.getByText(/Imported 1 record\(s\).*1 row error/)).toBeVisible();
  expect(JSON.parse((await stored(page))!).map((r: { id: string }) => r.id)).toEqual(['first']);
});
