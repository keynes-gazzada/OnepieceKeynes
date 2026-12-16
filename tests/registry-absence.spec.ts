import { test, expect } from '@playwright/test';

test('absence clears the phone and keeps separate subject registers', async ({ page }) => {
  await page.request.post('/api/auth/login', { data: { email: 'narratore@demo.local', password: 'Demo1234!' } });
  const date = '2034-05-04';
  await page.goto(`/narratore?classe=3CI&materia=TePi&data=${date}`);
  await expect(page.getByLabel('Materia', { exact: true })).toHaveValue('TPSIT');
  const presence = page.getByLabel('Presenza di Nami');
  const phone = page.getByLabel('Telefono di Nami');
  await presence.selectOption('A');
  await expect(phone).toHaveValue('');
  await expect(page.getByText('Le modifiche al registro vengono salvate automaticamente.')).toBeVisible();
  await page.reload();
  await expect(presence).toHaveValue('A');
  await expect(phone).toHaveValue('');
  await page.getByLabel('Seleziona tutti i telefoni').uncheck();
  await page.getByLabel('Seleziona tutti i telefoni').check();
  await expect(phone).toHaveValue('');
  const allPresent = page.getByRole('checkbox', { name: 'Seleziona tutte le presenze visibili' });
  await expect(allPresent).toBeChecked({ indeterminate: true });
  await allPresent.focus();
  await page.keyboard.press('Space');
  await expect(allPresent).toBeChecked();
  await allPresent.uncheck();
  await expect(page.getByLabel('Presenza di Luca')).toHaveValue('A');
  await expect(page.getByLabel('Telefono di Luca')).toHaveValue('');
  await expect.poll(async () => {
    const data = await (await page.request.get(`/api/data?date=${date}&subject=TPSIT`)).json();
    return data.daily.filter((row: { presence: string; phone: string }) => row.presence === 'A' && row.phone === '').length;
  }).toBeGreaterThanOrEqual(2);
  await page.reload();
  await expect(page.getByLabel('Presenza di Luca')).toHaveValue('A');
  await expect(phone).toHaveValue('');
  await page.getByLabel('Materia', { exact: true }).selectOption('SER');
  await expect(presence).toHaveValue('P');
  await expect(phone).toHaveValue('+');
});


test('opening date follows Rome and explicit dates survive navigation', async ({ page }) => {
  await page.request.post('/api/auth/login', { data: { email: 'narratore@demo.local', password: 'Demo1234!' } });
  await page.goto('/narratore?classe=3CI&materia=SER');
  const date = page.getByLabel('Data', { exact: true });
  await expect(date).toHaveValue(new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' }));
  await expect(page.getByLabel('Presenza di Nami')).toBeEnabled();
  await date.fill('2034-04-03');
  await expect(page).toHaveURL(/data=2034-04-03/);
  await page.reload();
  await expect(date).toHaveValue('2034-04-03');
  await page.goto('/narratore?classe=3CI&materia=TPSIT&data=2034-03-02');
  await expect(date).toHaveValue('2034-03-02');
});
