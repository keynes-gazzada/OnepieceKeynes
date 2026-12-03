import { expect, test } from '@playwright/test';

test('weapon descriptions agree between student profile and rules', async ({ page }) => {
  await page.request.post('/api/auth/login', { data: { email: 'studentessa@demo.local', password: 'Demo1234!' } });
  await page.goto('/profilo');
  for (const weapon of ['Poseidon', 'Pluton', 'Uranus']) {
    await page.getByRole('button', { name: new RegExp(`^${weapon}:`) }).click();
    const dialog = page.getByRole('dialog', { name: weapon });
    await expect(dialog).toContainText(weapon === 'Pluton' ? 'raddoppia i punti del voto' : `segnare l’uso di ${weapon}`);
    await dialog.getByRole('button', { name: 'Chiudi', exact: true }).click();
  }
  await page.goto('/regole');
  await expect(page.getByText('Il registro permette di segnare l’uso di Poseidon', { exact: false })).toBeVisible();
  await expect(page.getByText('Pluton raddoppia i punti del voto', { exact: false })).toBeVisible();
});
