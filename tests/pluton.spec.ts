import { expect, test } from '@playwright/test';

test('Pluton collega un solo voto, anche inserito dopo, e ripristina i punti', async ({ request }) => {
  expect((await request.post('/api/auth/login', { data: { email: 'narratore@demo.local', password: 'Demo1234!' } })).ok()).toBeTruthy();
  const date = '2027-03-04';
  const row = { user_id: 2, presence: 'P', phone: '', weapon: 'Pluton' };
  const registry = (weapon: string) => request.post('/api/admin/registry', { data: { date, subject: 'TPSIT', rows: [{ ...row, weapon }] } });
  const grade = (value: number) => request.post('/api/admin/grade', { data: { date, type: 'verifica', user_id: 2, grade: value } });
  const history = async () => (await (await request.get('/api/data?student=2')).json()).grades;

  expect((await registry('Pluton')).ok()).toBeTruthy();
  const first = await (await grade(8)).json();
  expect(first.grade.points).toBe(3200);
  expect((await history()).find((g: { id: number }) => g.id === first.grade.id)).toMatchObject({ points: 3200, weapon: 'Pluton' });
  expect((await registry('Pluton')).ok()).toBeTruthy();
  expect((await history()).find((g: { id: number }) => g.id === first.grade.id).points).toBe(3200);
  expect((await request.post('/api/admin/grade-update', { data: { id: first.grade.id, user_id: 2, date, type: 'verifica', grade: 9 } })).ok()).toBeTruthy();
  expect((await history()).find((g: { id: number }) => g.id === first.grade.id).points).toBe(3600);
  expect((await registry('')).ok()).toBeTruthy();
  expect((await history()).find((g: { id: number }) => g.id === first.grade.id).points).toBe(1800);
  expect((await registry('Pluton')).ok()).toBeTruthy();
  const second = await (await grade(7)).json();
  expect(second.grade.points).toBe(1400);
  expect((await registry('')).ok()).toBeTruthy();
  expect((await registry('Pluton')).ok()).toBeTruthy();
  const grades = await history();
  expect(grades.find((g: { id: number }) => g.id === first.grade.id).points).toBe(1800);
  expect(grades.find((g: { id: number }) => g.id === second.grade.id).points).toBe(1400);
});
