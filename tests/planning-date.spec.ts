import { expect, test } from '@playwright/test';

test('Planning opens on the Rome date, jumps across pages and leaves filters in place', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.clock.setFixedTime(new Date('2040-02-01T23:20:00Z'));
  await page.request.post('/api/auth/login', {
    data: { email: 'narratore@demo.local', password: 'Demo1234!' },
  });
  const fixtures = Array.from({ length: 60 }, (_, index) => {
    const date = new Date(Date.UTC(2040, 0, index + 1)).toISOString().slice(0, 10);
    return {
      id: index + 1,
      kind: 'planning',
      version: '{}',
      values: { date, subject: index % 2 ? 'TPSIT' : 'SER', topic: 'Lezione ' + (index + 1) },
    };
  });
  let lessonToday = true;
  await page.route('**/api/planning?kind=planning', (route) =>
    route.fulfill({
      json: {
        planning: lessonToday
          ? fixtures
          : fixtures.filter(({ values }) => values.date !== '2040-02-02'),
      },
    }),
  );
  await page.goto('/planning');
  const current = page.locator('tr[data-today="true"]');
  const table = page.getByRole('region', { name: 'Tabella Planning' });
  await expect(page.getByLabel('Vai alla data')).toHaveValue('2040-02-02');
  await expect(page.getByText('Pagina 2 di 3')).toBeVisible();
  await expect(current).toBeInViewport();
  await expect.poll(() => table.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

  await page.getByLabel('Vai alla data').fill('2040-01-03');
  await expect(page.getByText('Pagina 1 di 3')).toBeVisible();
  await expect(page.locator('tr[data-selected="true"]')).toContainText('2040-01-03');
  await page.getByLabel('Materia lezione').selectOption('SER');
  await page.getByRole('button', { name: 'Oggi', exact: true }).click();
  await expect(page.getByLabel('Materia lezione')).toHaveValue('SER');
  await expect(current).toBeInViewport();

  lessonToday = false;
  await page.reload();
  await expect(page.getByText(/Nessuna lezione oggi.*1 febbraio 2040/)).toBeVisible();
  await expect(page.locator('tr[data-selected="true"]')).toContainText('2040-02-01');
  await expect(page.locator('tr[data-selected="true"]')).toBeInViewport();
});
