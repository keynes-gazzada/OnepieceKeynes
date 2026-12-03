import { expect, test } from '@playwright/test';

test('route and profile year filters reset without changing the overall total', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.request.post('/api/auth/login', { data: { email: 'studentessa@demo.local', password: 'Demo1234!' } });
  await page.goto('/rotte');
  await expect(page.locator('.year-section')).toHaveCount(3);
  await page.getByLabel('Anno delle rotte').selectOption('2');
  await page.getByRole('button', { name: 'Applica' }).click();
  await expect(page.locator('.year-section')).toHaveCount(1);
  await expect(page.locator('.year-section')).toContainText('Anno 2');
  await page.getByRole('link', { name: 'Azzera filtro' }).click();
  await expect(page.locator('.year-section')).toHaveCount(3);
  await page.goto('/profilo');
  const total = await page.locator('.table-total').innerText();
  await expect(page.locator('.year-total')).toHaveCount(3);
  await page.getByLabel('Anno dello storico').selectOption('2');
  await page.getByRole('button', { name: 'Applica' }).click();
  await expect(page.locator('.year-total')).toHaveCount(1);
  await expect(page.locator('.year-total')).toContainText('2° anno');
  expect(await page.locator('.table-total').innerText()).toBe(total);
  await page.getByRole('link', { name: 'Azzera filtro' }).click();
  await expect(page.locator('.year-total')).toHaveCount(3);
  expect(await page.locator('.table-total').innerText()).toBe(total);
});

test('mystery status filters preserve secrecy and reset', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.request.post('/api/auth/login', { data: { email: 'narratore@demo.local', password: 'Demo1234!' } });
  expect((await page.request.post('/api/admin/mystery', { data: { id: 2, revealed: true } })).ok()).toBeTruthy();
  await page.request.post('/api/auth/login', { data: { email: 'studentessa@demo.local', password: 'Demo1234!' } });
  await page.goto('/misteri');
  expect(await page.content()).not.toContain('Il faro scomparso');
  expect(await page.content()).not.toContain('Quattro indizi conducono al segreto');
  await page.getByLabel('Stato dei misteri').selectOption('revealed');
  await page.getByRole('button', { name: 'Applica' }).click();
  await expect(page.getByRole('region', { name: 'Svelati', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Da risolvere', exact: true })).toHaveCount(0);
  expect(await page.content()).not.toContain('Il faro scomparso');
  await page.getByLabel('Stato dei misteri').selectOption('pending');
  await page.getByRole('button', { name: 'Applica' }).click();
  await expect(page.getByRole('region', { name: 'Da risolvere', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Svelati', exact: true })).toHaveCount(0);
  expect(await page.content()).not.toContain('Il faro scomparso');
  await page.getByRole('link', { name: 'Azzera filtro' }).click();
  await expect(page.getByRole('region', { name: 'Da risolvere', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Svelati', exact: true })).toBeVisible();
});
