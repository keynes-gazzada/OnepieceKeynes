import { expect, test } from '@playwright/test';

test('mobile leaderboard filters, reset and student details remain usable', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.request.post('/api/auth/login', { data: { email: 'narratore@demo.local', password: 'Demo1234!' } });
  await page.goto('/viaggio?classe=3CI');
  const search = page.getByLabel('Cerca studente');
  await search.fill('Rossi');
  await page.getByRole('button', { name: 'Applica' }).click();
  await expect(page.locator('.leader-row')).toHaveCount(1);
  const row = page.locator('.leader-row').first();
  await expect(row.locator('.student-bounty-name')).toHaveText('Rossi Nami');
  await expect(row.locator('.leader-name strong')).toHaveCount(0);
  await row.getByRole('button', { name: 'Rossi Nami' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Chiudi', exact: true }).click();
  await page.getByRole('link', { name: 'Azzera filtri' }).click();
  await expect(page.getByLabel('Cerca studente')).toHaveValue('');
  expect(await page.locator('.leader-row').count()).toBeGreaterThan(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('mobile registry and planning keep filters and tables reachable', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.request.post('/api/auth/login', { data: { email: 'narratore@demo.local', password: 'Demo1234!' } });
  await page.goto('/narratore?classe=3CI&materia=TPSIT');
  await expect(page.getByLabel('Presenza di Nami')).toBeEnabled();
  const registrySearch = page.getByLabel('Cerca studente');
  await registrySearch.fill('Rossi');
  await expect(page.getByLabel('Presenza di Nami')).toBeVisible();
  await expect(page.getByLabel('Presenza di Luca')).toHaveCount(0);
  await page.getByRole('button', { name: 'Azzera ricerca e ciurma' }).click();
  await expect(registrySearch).toHaveValue('');
  await expect(page.getByLabel('Presenza di Luca')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('/planning');
  const search = page.getByLabel('Cerca in Studenti');
  await search.fill('nessun risultato sintetico');
  await expect(page.getByRole('region', { name: 'Studenti', exact: true }).getByText(/Nessuna riga/)).toBeVisible();
  await page.getByRole('region', { name: 'Studenti', exact: true }).getByRole('button', { name: 'Azzera ricerca' }).click();
  await expect(search).toHaveValue('');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
