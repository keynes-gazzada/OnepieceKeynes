import { expect, test, type APIRequestContext } from '@playwright/test';
import ExcelJS from 'exceljs';

const login = (request: APIRequestContext) =>
  request.post('/api/auth/login', {
    data: { email: 'narratore@demo.local', password: 'Demo1234!' },
  });

async function excel(name: string, rows: ExcelJS.CellValue[][]) {
  const book = new ExcelJS.Workbook();
  book.addWorksheet(name).addRows(rows);
  return {
    name: name + '.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(await book.xlsx.writeBuffer()),
  };
}

test('Planning merges with stable IDs, previews and rejects stale confirmation', async ({
  request,
}) => {
  await login(request);
  const read = async () => (await request.get('/api/planning')).json();
  const post = (values: Record<string, string>) =>
    request.post('/api/planning', { data: { kind: 'planning', action: 'create', values } });
  await post({ date: '2031-02-01', classCode: '3CI', subject: 'SER', topic: 'Prima' });
  await post({ date: '2031-02-02', topic: 'Da conservare' });
  const before = await read();
  const file = await excel('Planning', [
    ['Data', 'Classe', 'Disciplina', 'Codocente', 'Argomento', 'Note'],
    ['2031-02-01', '3CI', 'SER', '', 'Aggiornata', ''],
    ['2031-02-03', '3CI', 'SER', '', 'Nuova', ''],
  ]);
  const upload = (options: Record<string, string>) =>
    request.post('/api/planning', { multipart: { kind: 'planning', file, ...options } });
  expect((await upload({})).status()).toBe(428);
  const preview = await (await upload({ preview: '1' })).json();
  expect(preview.changes).toMatchObject({ added: 1, updated: 1 });
  expect(await read()).toEqual(before);
  await post({ date: '2031-02-04', topic: 'Concorrente' });
  expect((await upload({ confirmation: preview.confirmation })).status()).toBe(409);
  const fresh = await (await upload({ preview: '1' })).json();
  expect((await upload({ confirmation: fresh.confirmation })).ok()).toBeTruthy();
  const after = await read();
  expect(after.students).toEqual(before.students);
  expect(after.planning.find((r: any) => r.values.date === '2031-02-01')).toMatchObject({
    id: before.planning.find((r: any) => r.values.date === '2031-02-01').id,
    values: { topic: 'Aggiornata' },
  });
  expect(after.planning).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ values: expect.objectContaining({ topic: 'Da conservare' }) }),
      expect.objectContaining({ values: expect.objectContaining({ topic: 'Concorrente' }) }),
    ]),
  );
  const repeat = await (await upload({ preview: '1' })).json();
  expect(repeat.changes).toMatchObject({ added: 0, updated: 0, unchanged: 2 });
  expect((await upload({ confirmation: repeat.confirmation })).ok()).toBeTruthy();
  expect(await read()).toEqual(after);

  const exported = new ExcelJS.Workbook();
  const download = await request.get('/api/planning?export=1&kind=planning');
  await exported.xlsx.load((await download.body()) as never);
  const sheet = exported.getWorksheet('Planning')!;
  const exportedRow = sheet
    .getRows(2, sheet.rowCount - 1)!
    .find((row) => row.getCell(5).text === 'Aggiornata')!;
  const changed = await excel('Planning', [
    ['Data', 'Classe', 'Disciplina', 'Codocente', 'Argomento', 'Note', 'ID riga', 'Versione riga'],
    [
      '2031-02-05',
      '4CI',
      'TPSIT',
      '',
      'Spostata',
      '',
      exportedRow.getCell(7).value,
      exportedRow.getCell(8).value,
    ],
  ]);
  const move = (options: Record<string, string>) =>
    request.post('/api/planning', { multipart: { kind: 'planning', file: changed, ...options } });
  const movePreview = await (await move({ preview: '1' })).json();
  expect(movePreview.changes).toMatchObject({ added: 0, updated: 1 });
  expect((await move({ confirmation: movePreview.confirmation })).ok()).toBeTruthy();
  const moved = await read();
  expect(moved.planning).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: after.planning.find((r: any) => r.values.topic === 'Aggiornata').id,
        values: expect.objectContaining({
          date: '2031-02-05',
          classCode: '4CI',
          topic: 'Spostata',
        }),
      }),
    ]),
  );
  expect((await (await move({ preview: '1' })).json()).changes).toMatchObject({ unchanged: 1 });

  const movedRow = moved.planning.find((r: any) => r.values.topic === 'Spostata');
  const manual = await request.post('/api/planning', {
    data: {
      kind: 'planning',
      action: 'update',
      id: movedRow.id,
      expected: movedRow.version,
      values: { ...movedRow.values, topic: 'Successiva' },
    },
  });
  expect(manual.ok()).toBeTruthy();
  expect((await move({ preview: '1' })).status()).toBe(409);
  expect((await read()).planning).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: movedRow.id,
        values: expect.objectContaining({ topic: 'Successiva' }),
      }),
    ]),
  );
});

test('Narratore requires validation and leaves all rows untouched on invalid workbook', async ({
  page,
}) => {
  await login(page.request);
  const date = '2031-04-04';
  const table = () =>
    page.request.get('/api/data?date=' + date).then((response) => response.json());
  const before = await table();
  const invalid = await excel('Update', [
    ['Mail', 'Data', 'Bug'],
    ['studentessa@demo.local', date, 3],
    ['missing@demo.local', date, 1],
  ]);
  await page.goto('/narratore?classe=3CI&materia=TPSIT&data=' + date);
  const registry = page.getByRole('region', { name: /Registro punti/ });
  const file = registry.getByLabel('Importa Excel Narrazione');
  await file.setInputFiles(invalid);
  await expect(registry.getByRole('alert')).toContainText('riga 3');
  expect((await table()).daily).toEqual(before.daily);

  await file.setInputFiles(
    await excel('Update', [
      ['Mail', 'Data', 'Bug'],
      ['studentessa@demo.local', date, 3],
    ]),
  );
  await expect(page.getByText('1 da aggiungere')).toBeVisible();
  expect((await table()).daily).toEqual(before.daily);
  await page.getByRole('button', { name: 'Conferma importazione' }).click();
  await expect(page.getByText('Importazione completata.')).toBeVisible();
  expect((await table()).daily).toEqual(
    expect.arrayContaining([expect.objectContaining({ user_id: 2, subject: '', bug: 3 })]),
  );
});

test('Studenti reuses the roster merge and rolls back a conflict after an earlier valid row', async ({
  request,
}) => {
  await login(request);
  const read = async () => (await request.get('/api/planning')).json();
  const before = await read();
  const headers = ['Classe', 'Alunno/a', 'Ciurma'];
  const upload = async (rows: string[][], options: Record<string, string>) =>
    request.post('/api/planning', {
      multipart: {
        kind: 'students',
        file: await excel('Studenti', [headers, ...rows]),
        ...options,
      },
    });
  const good = [['3ZZ', 'SINTETICO ALFA', 'Prova']];
  // Reuse the same bytes across preview and confirmation.
  const file = await excel('Studenti', [headers, ...good]);
  const send = (options: Record<string, string>) =>
    request.post('/api/planning', { multipart: { kind: 'students', file, ...options } });
  const preview = await (await send({ preview: '1' })).json();
  expect(preview.changes).toMatchObject({ added: 1, updated: 0 });
  expect(await read()).toEqual(before);
  expect((await send({ confirmation: preview.confirmation })).ok()).toBeTruthy();
  const after = await read();
  expect(after.planning).toEqual(before.planning);
  expect(after.students).toEqual(expect.arrayContaining(before.students));
  const repeat = await (await send({ preview: '1' })).json();
  expect(repeat.changes).toMatchObject({ added: 0, updated: 0, unchanged: 1 });
  expect((await send({ confirmation: repeat.confirmation })).ok()).toBeTruthy();
  expect(await read()).toEqual(after);
  expect(
    (
      await upload(
        [
          ['3ZZ', 'SINTETICO BETA', 'Prova'],
          ['1ZZ', 'SINTETICO ALFA', 'Prova'],
        ],
        { preview: '1' },
      )
    ).status(),
  ).toBe(400);
  expect(await read()).toEqual(after);
});

test('Narratore reviews and imports Planning and Studenti from their own sections', async ({
  page,
}) => {
  await login(page.request);
  await page.goto('/planning');
  for (const [sectionName, workbook, expected] of [
    [
      'Planning',
      await excel('Planning', [
        ['Data', 'Classe', 'Disciplina', 'Codocente', 'Argomento', 'Note'],
        ['2032-04-04', '3CI', 'SER', '', 'Lezione Excel sintetica', ''],
      ]),
      'Lezione Excel sintetica',
    ],
    [
      'Studenti',
      await excel('Studenti', [
        ['Classe', 'Alunno/a', 'Ciurma'],
        ['3ZZ', 'SINTETICO UI', 'Ciurma sintetica'],
      ]),
      'SINTETICO UI',
    ],
  ] as const) {
    if (sectionName === 'Studenti') await page.goto('/studenti');
    const section = page.getByRole('region', { name: sectionName, exact: true });
    const file = section.getByLabel('Importa Excel ' + sectionName);
    await file.setInputFiles(workbook);
    const preview = section.getByRole('region', { name: 'Anteprima importazione ' + sectionName });
    await expect(preview.getByText('1 da aggiungere')).toBeVisible();
    await expect(preview.locator('.import-preview-rows')).toContainText(expected);
    await expect(section.locator('tbody').getByText(expected, { exact: true })).toHaveCount(0);
    await preview.getByRole('button', { name: 'Annulla', exact: true }).click();
    await expect(preview).toHaveCount(0);
    await file.setInputFiles(workbook);
    await preview.getByRole('button', { name: 'Conferma importazione' }).click();
    await expect(section.getByText('Importazione completata.')).toBeVisible();
    const search = section.getByLabel('Cerca in ' + sectionName);
    await search.fill(expected);
    await expect(section.getByText(expected, { exact: true })).toBeVisible();
  }
});

test('partial Excel updates preserve omitted columns and allow explicit clearing', async ({ request }) => {
  await login(request);
  async function merge(kind: string, file: Awaited<ReturnType<typeof excel>>) {
    const preview = await request.post('/api/planning', { multipart: { kind, file, preview: '1' } });
    expect(preview.ok(), await preview.text()).toBeTruthy();
    const { confirmation } = await preview.json();
    const result = await request.post('/api/planning', { multipart: { kind, file, confirmation } });
    expect(result.ok(), await result.text()).toBeTruthy();
  }
  await request.post('/api/planning', { data: { kind: 'planning', action: 'create', values: { date: '2045-01-01', classCode: '3CI', subject: 'SER', notes: 'Da conservare', topic: 'Da svuotare' } } });
  const read = async () => (await request.get('/api/planning')).json();
  const before = (await read()).planning.find((row: any) => row.values.date === '2045-01-01');
  await merge('planning', await excel('Planning', [['ID riga', 'Argomento'], [before.id, '']]));
  expect((await read()).planning.find((row: any) => row.id === before.id).values).toMatchObject({ date: '2045-01-01', topic: '', notes: 'Da conservare' });
  await merge('students', await excel('Studenti', [['Classe', 'Alunno/a', 'Ciurma', 'Pc/Tablet'], ['3PX', 'PARZIALE STUDENTE', 'Prova', 'Laptop']]));
  const record = (await read()).students.find((row: any) => row.values.student === 'PARZIALE STUDENTE');
  await merge('students', await excel('Studenti', [['Classe', 'Alunno/a', 'ID studente', 'Pc/Tablet'], ['3PX', 'PARZIALE STUDENTE', record.values._studentId, '[vuoto]']]));
  const after = (await read()).students.find((row: any) => row.id === record.id);
  expect(after.values).toMatchObject({ crew: 'Prova', device: '', _studentId: record.values._studentId });
});
