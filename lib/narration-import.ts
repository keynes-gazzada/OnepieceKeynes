import type { Cell, Workbook } from 'exceljs';
import { all, database, run, type Daily, type User } from './database';
import { describeImportRow, importPreviewLimit } from './import-preview';
import { isISODate } from './dates';
import { importKey } from './planning-import';
import { SectionImportError, sectionImport, type SectionChanges } from './section-import';
import { unifiedDaily } from './unified-registry';

const fields = {
  presence: ['Presenza'],
  phone: ['Telefono'],
  bug: ['Bug'],
  anxiety: ['Ansia'],
  mystery: ['Mistero'],
  fruit_points: ['Frutti', 'Punti frutti'],
  fruit_note: ['Note'],
} as const;
type Field = keyof typeof fields;
type DailyValues = Pick<Daily, Field | 'imported_points_offset'>;

function cellValue(cell: Cell) {
  const value = cell.value;
  return value && typeof value === 'object' && 'result' in value ? value.result : value;
}

export function importNarrationSection(form: FormData, book: Workbook) {
  const sheets = book.worksheets.filter((sheet) => importKey(sheet.name) === 'update');
  if (sheets.length !== 1)
    throw new SectionImportError('Il file deve contenere un solo foglio Update.');
  const sheet = sheets[0];
  const headers = new Map<string, number>();
  sheet.getRow(1).eachCell((cell, column) => {
    const key = importKey(cell.text);
    if (!key) return;
    if (headers.has(key)) throw new SectionImportError('Update: intestazioni duplicate.');
    headers.set(key, column);
  });
  const col = (...aliases: string[]) =>
    aliases.map((alias) => headers.get(importKey(alias))).find(Boolean);
  const dateColumn = col('Data');
  const emailColumn = col('Mail', 'Email');
  const nameColumn = col('Pirata', 'Nome');
  const columns = (Object.keys(fields) as Field[]).flatMap((field) => {
    const column = col(...fields[field]);
    return column ? [{ field, column }] : [];
  });
  if (!dateColumn || (!emailColumn && !nameColumn) || !columns.length)
    throw new SectionImportError(
      'Update: servono Data, Mail o Pirata e almeno una colonna del registro.',
    );

  return sectionImport(form, 'narration', async (check, preview) => {
    const db = database();
    if (db.dialect === 'postgres') {
      await db.exec('LOCK TABLE keynes.users IN SHARE MODE');
      await db.exec('LOCK TABLE keynes.daily IN SHARE ROW EXCLUSIVE MODE');
    }
    const users = await all<Pick<User, 'id' | 'email' | 'first_name' | 'last_name'>>(
      "SELECT id,email,first_name,last_name FROM users WHERE role='student' ORDER BY id",
    );
    const incoming: Daily[] = [];
    sheet.eachRow((row, index) => {
      if (index === 1) return;
      const invalid = (message: string) =>
        new SectionImportError(`Update, riga ${index}: ${message}`);
      if (incoming.length >= 5000) throw invalid('il foglio supera 5000 righe.');
      const text = (column?: number) =>
        column ? String(cellValue(row.getCell(column)) ?? '').trim() : '';
      const email = text(emailColumn).toLowerCase();
      const name = importKey(text(nameColumn));
      const rawDate = cellValue(row.getCell(dateColumn));
      let date = rawDate instanceof Date ? rawDate.toISOString().slice(0, 10) : text(dateColumn);
      const italian = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date);
      if (italian)
        date = `${italian[3]}-${italian[2].padStart(2, '0')}-${italian[1].padStart(2, '0')}`;
      const matches = users.filter((user) =>
        email
          ? user.email.toLowerCase() === email
          : name &&
            [`${user.last_name} ${user.first_name}`, `${user.first_name} ${user.last_name}`].some(
              (value) => importKey(value) === name,
            ),
      );
      if (!isISODate(date)) throw invalid('data non valida.');
      if (matches.length !== 1) throw invalid('studente sconosciuto o ambiguo. Usa la sua email.');
      const day: Daily = {
        id: index,
        date,
        user_id: matches[0].id,
        subject: '',
        updated_at: '',
        presence: 'P',
        phone: '',
        bug: 0,
        anxiety: 0,
        mystery: 0,
        weapon: '',
        multiverse: '',
        multiverse_points: 0,
        fruit_points: 0,
        fruit_note: '',
        imported_points_offset: 0,
      };
      for (const { field, column } of columns) {
        const value = text(column);
        switch (field) {
          case 'presence':
            if (!['', 'P', 'A', 'A+'].includes(value))
              throw invalid('Presenza deve essere P, A o A+.');
            day.presence = value || 'P';
            break;
          case 'phone':
            if (!['', '+', '-'].includes(value))
              throw invalid('Telefono deve essere + o una cella vuota.');
            day.phone = value === '+' ? '+' : '';
            break;
          case 'fruit_note':
            if (value.length > 2000) throw invalid('Note supera 2000 caratteri.');
            day.fruit_note = value;
            break;
          default: {
            const amount = Number(value);
            if (
              (value && !/^-?\d+$/.test(value)) ||
              !Number.isSafeInteger(amount) ||
              amount < (field === 'fruit_points' ? -1_000_000 : 0) ||
              amount > (field === 'mystery' ? 1 : 1_000_000)
            )
              throw invalid(`controlla ${fields[field][0]}.`);
            day[field] = amount;
          }
        }
      }
      incoming.push(day);
    });
    if (!incoming.length) throw new SectionImportError('Il foglio Update è vuoto.');

    // The legacy model can list several entries per student/date. Preserve its
    // aggregation, including the point offset, without rewriting named lessons.
    const before = await all<Daily>("SELECT * FROM daily WHERE subject='' ORDER BY id");
    check([before, users]);
    const identity = (day: Daily) => `${day.date}:${day.user_id}`;
    const previousByKey = new Map(before.map((day) => [identity(day), day]));
    const replacesOffset = columns.some(
      ({ field }) => field === 'presence' || field === 'phone' || field === 'mystery',
    );
    const previewRows: NonNullable<SectionChanges['rows']> = [];
    const changes: SectionChanges = { added: 0, updated: 0, unchanged: 0, retained: before.length, rows: previewRows };
    const usersById = new Map(users.map((user) => [user.id, user]));
    const previewFields = columns.map(({ field }) => [field, fields[field][0]] as const);
    const merged = unifiedDaily(incoming).map((day) => {
      const key = identity(day);
      const previous = previousByKey.get(key);
      const values: DailyValues = { ...day };
      if (previous) {
        changes.retained--;
        for (const field of Object.keys(fields) as Field[]) {
          if (!columns.some((entry) => entry.field === field))
            Object.assign(values, { [field]: previous[field] });
        }
        if (!replacesOffset) values.imported_points_offset = previous.imported_points_offset ?? 0;
      }
      if (
        [values.bug, values.anxiety, Math.abs(values.fruit_points)].some(
          (value) => value > 1_000_000,
        ) ||
        values.fruit_note.length > 2000
      )
        throw new SectionImportError(
          'Update: la somma delle righe di uno studente per data supera i limiti.',
        );
      const managed = [
        values.presence,
        values.phone,
        values.bug,
        values.anxiety,
        values.mystery,
        values.fruit_points,
        values.fruit_note,
        values.imported_points_offset ?? 0,
      ] as const;
      const unchanged =
        previous &&
        managed.every(
          (value, index) =>
            value ===
            [
              previous.presence,
              previous.phone,
              previous.bug,
              previous.anxiety,
              previous.mystery,
              previous.fruit_points,
              previous.fruit_note,
              previous.imported_points_offset ?? 0,
            ][index],
        );
      if (unchanged) changes.unchanged++;
      else {
        if (previous) changes.updated++;
        else changes.added++;
        if (preview && previewRows.length < importPreviewLimit) {
          const user = usersById.get(day.user_id)!;
          const label = user.last_name + ' ' + user.first_name + ' · ' + day.date;
          previewRows.push(describeImportRow(label, previous, values, previewFields));
        }
      }
      return { day, previous, managed, unchanged };
    });
    if (!preview) {
      for (const { day, previous, managed, unchanged } of merged) {
        if (unchanged) continue;
        if (previous) {
          await run(
            'UPDATE daily SET presence=?,phone=?,bug=?,anxiety=?,mystery=?,fruit_points=?,fruit_note=?,imported_points_offset=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',
            ...managed,
            previous.id,
          );
        } else {
          await run(
            "INSERT INTO daily(date,user_id,subject,presence,phone,bug,anxiety,mystery,fruit_points,fruit_note,imported_points_offset) VALUES(?,?,'',?,?,?,?,?,?,?,?)",
            day.date,
            day.user_id,
            ...managed,
          );
        }
      }
    }
    return changes;
  });
}
