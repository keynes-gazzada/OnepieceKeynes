import { createHash } from 'node:crypto';
import type { Cell, Worksheet } from 'exceljs';
import type { DatabaseSync } from 'node:sqlite';
import type { SqlDatabase } from './sql-database.ts';
import { describeImportRow, importPreviewLimit, type ImportPreviewRow } from './import-preview.ts';
import { isISODate } from './dates.ts';
import {
  planningFields,
  planningSheet,
  validatePlanningValues,
  type PlanningValues,
} from './planning.ts';

type ImportDatabase = DatabaseSync | SqlDatabase;
export type StudentImportRow = { row: number; values: PlanningValues; clear: string[] };

export function importKey(value: unknown) {
  return String(value ?? '')
    .trim()
    .toLocaleLowerCase('it-IT')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}
function value(cell: Cell): unknown {
  const raw = cell.value;
  if (raw && typeof raw === 'object' && !(raw instanceof Date) && 'result' in raw)
    return raw.result ?? '';
  if (raw && typeof raw === 'object' && !(raw instanceof Date) && 'richText' in raw)
    return cell.text;
  return raw ?? '';
}
function text(cell: Cell) {
  const raw = value(cell);
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  return String(raw ?? '').trim();
}
function time(cell: Cell) {
  const raw = value(cell);
  if (raw === '') return '';
  if (raw instanceof Date) return raw.toISOString().slice(11, 16);
  if (typeof raw === 'number' && raw >= 0 && raw < 1) {
    const minutes = Math.round(raw * 1440);
    if (minutes >= 1440) return '';
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  }
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(raw).trim());
  return match ? `${match[1].padStart(2, '0')}:${match[2]}` : String(raw).trim();
}
function columns(sheet: Worksheet) {
  const result = new Map<string, number>();
  sheet.getRow(1).eachCell((cell, column) => {
    const name = importKey(cell.text);
    if (name && !result.has(name)) result.set(name, column);
  });
  return (...names: string[]) =>
    names.map((name) => result.get(importKey(name))).find(Boolean) || 0;
}
function rows(sheet: Worksheet, callback: (rowNumber: number) => void) {
  let count = 0;
  sheet.eachRow((row, index) => {
    if (index === 1 || !row.hasValues) return;
    count++;
    if (count > 5000) throw new Error(`Il foglio ${sheet.name} supera 5000 righe.`);
    callback(index);
  });
}
export function parsePlanningSheet(
  sheet: Worksheet,
  options: { includeRowId?: boolean } = {},
): PlanningValues[] {
  const col = columns(sheet);
  const fields = {
    date: col('Data'),
    classCode: col('Classe'),
    subject: col('Disciplina', 'Materia'),
    coTeacher: col('Codocente'),
    topic: col('Argomento'),
    notes: col('Note'),
  };
  const idColumn = options.includeRowId ? col('ID riga') : 0;
  const versionColumn = options.includeRowId ? col('Versione riga') : 0;
  if (!options.includeRowId && Object.values(fields).some((column) => !column))
    throw new Error(
      'Il foglio Planning deve contenere Data, Classe, Disciplina, Codocente, Argomento e Note.',
    );
  if (!idColumn && (!fields.date || !fields.classCode || !fields.subject || !fields.coTeacher))
    throw new Error('Planning: indica ID riga oppure Data, Classe, Disciplina e Codocente.');
  const result: PlanningValues[] = [];
  rows(sheet, (index) => {
    const row = sheet.getRow(index);
    const rawDate = fields.date ? value(row.getCell(fields.date)) : '';
    const id = idColumn ? text(row.getCell(idColumn)) : '';
    const get = (column: number) => (column ? text(row.getCell(column)) : '');
    let date =
      rawDate instanceof Date ? rawDate.toISOString().slice(0, 10) : String(rawDate ?? '').trim();
    const italian = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date);
    if (italian)
      date = `${italian[3]}-${italian[2].padStart(2, '0')}-${italian[1].padStart(2, '0')}`;
    const values = {
      date,
      classCode: get(fields.classCode).toLocaleUpperCase('it-IT'),
      subject: get(fields.subject),
      coTeacher: get(fields.coTeacher),
      topic: get(fields.topic),
      notes: get(fields.notes),
    };
    if (!id && Object.values(values).every((entry) => !entry)) return;
    const error = 'Planning, riga ' + index + ': controlla ID, data e campi identificativi.';
    if (!id && (!fields.classCode || !fields.subject || !fields.coTeacher || !isISODate(date)))
      throw new Error(error);
    if (fields.date && !isISODate(date)) throw new Error(error);
    const valid = validatePlanningValues('planning', values, { partial: Boolean(id) });
    if (!valid || (id && !/^[1-9]\d*$/.test(id))) throw new Error(error);
    for (const [field, column] of Object.entries(fields)) {
      if (!column) delete valid[field];
    }
    if (options.includeRowId) valid._sourceRow = String(index);
    if (id) valid._rowId = id;
    if (versionColumn) valid._rowVersion = text(row.getCell(versionColumn));
    result.push(valid);
  });
  return result;
}
export function parseStudentsSheet(sheet: Worksheet): StudentImportRow[] {
  const col = columns(sheet);
  const fields = {
    classCode: col('Classe'),
    number: col('Nr.', 'Numero'),
    student: col('Alunno/a', 'Alunno', 'Studente'),
    crew: col('Ciurma'),
    entryExit: col('Entrate/Uscite'),
    lessonHour: col('Ora di lezione'),
    entry: col('Entrata'),
    exit: col('Uscita'),
    device: col('Pc/Tablet'),
    certification: col('Certificazione'),
    printTests: col('Stampa verifiche'),
    _studentId: col('ID studente'),
  };
  if (!fields.classCode || !fields.student)
    throw new Error('Il foglio Studenti deve contenere Classe e Alunno/a.');
  const result: StudentImportRow[] = [];
  const seen = new Set<string>();
  rows(sheet, (index) => {
    const row = sheet.getRow(index);
    const get = (column: number) => (column ? text(row.getCell(column)) : '');
    const combined = get(fields.entryExit);
    const match = /^(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})$/.exec(combined);
    const pad = (entry: string) => entry.replace(/^(\d):/, '0$1:');
    const lesson = get(fields.lessonHour);
    const lessonMatch = /^(?:ora\s*)?([1-8])\s*(?:[ª°a]\s*)?(?:ora)?$/i.exec(lesson);
    const values = {
      classCode: get(fields.classCode).toLocaleUpperCase('it-IT'),
      number: get(fields.number),
      student: get(fields.student).replace(/\s+/g, ' '),
      crew: get(fields.crew),
      entry: (fields.entry ? time(row.getCell(fields.entry)) : '') || (match ? pad(match[1]) : ''),
      exit: (fields.exit ? time(row.getCell(fields.exit)) : '') || (match ? pad(match[2]) : ''),
      entryExit: combined,
      lessonHour: lessonMatch ? lessonMatch[1] : lesson,
      device: get(fields.device),
      certification: get(fields.certification),
      printTests: get(fields.printTests),
    };
    if (Object.values(values).every((entry) => !entry)) return;
    const clear = Object.keys(values).filter(
      (field) =>
        !['classCode', 'student'].includes(field) &&
        values[field as keyof typeof values] === '[vuoto]',
    );
    for (const field of clear) values[field as keyof typeof values] = '';
    const valid = validatePlanningValues('students', values);
    if (!valid) throw new Error(`Studenti, riga ${index}: controlla classe, alunno e orari.`);
    const id = get(fields._studentId);
    if (id && !/^[1-9]\d*$/.test(id))
      throw new Error('Studenti, riga ' + index + ': ID studente non valido.');
    if (id) valid._studentId = id;
    const identity = id || importKey(valid.classCode) + '|' + importKey(valid.student);
    if (seen.has(identity))
      throw new Error(`Studenti, riga ${index}: studente duplicato nella stessa classe.`);
    seen.add(identity);
    result.push({ row: index, values: valid, clear });
  });
  return result;
}
export async function appendPlanningRows(database: ImportDatabase, entries: PlanningValues[]) {
  for (const entry of entries)
    await database
      .prepare('INSERT INTO imported_rows(sheet,data) VALUES(?,?)')
      .run(planningSheet('planning'), JSON.stringify(entry));
}
export async function createPlanningStudentSync(
  database: ImportDatabase,
  { sectionMerge = false } = {},
) {
  const stored = (await database
    .prepare('SELECT id,data FROM imported_rows WHERE sheet=? ORDER BY id')
    .all(planningSheet('students'))) as { id: number; data: string }[];
  const records = stored.map((row) => ({
    id: Number(row.id),
    raw: row.data,
    values: JSON.parse(row.data) as PlanningValues,
  }));
  return async (userId: number, values: PlanningValues, clear: string[] = []) => {
    const linked = records.filter((row) => row.values._studentId === String(userId));
    const unlinked = records.filter(
      (row) =>
        !row.values._studentId &&
        importKey(row.values.classCode) === importKey(values.classCode) &&
        importKey(row.values.student) === importKey(values.student),
    );
    if (linked.length > 1 || unlinked.length > 1 || (linked.length > 0 && unlinked.length > 0))
      throw new Error(
        `Studenti: più righe Planning corrispondono a ${values.student}, ${values.classCode}.`,
      );
    const current = linked[0] || unlinked[0];
    const merged: PlanningValues = {
      ...(current?.values || {}),
      ...Object.fromEntries(
        Object.entries(values).filter(
          ([name, entry]) => ['classCode', 'student'].includes(name) || entry !== '',
        ),
      ),
      _studentId: String(userId),
    };
    if (values.entryExit && !['entrata', 'uscita'].includes(importKey(values.entryExit))) {
      merged.entry = values.entry;
      merged.exit = values.exit;
    }
    for (const field of clear) merged[field] = '';
    if (sectionMerge && !validatePlanningValues('students', merged))
      throw new Error(
        `Studenti: controlla i dati uniti per ${values.student}, ${values.classCode}.`,
      );
    if (current) {
      const raw = JSON.stringify(merged);
      if (sectionMerge && raw === current.raw) return;
      const updated = await database
        .prepare('UPDATE imported_rows SET data=? WHERE id=? AND sheet=? AND data=?')
        .run(raw, current.id, planningSheet('students'), current.raw);
      if (!updated.changes)
        throw new Error(
          'Studenti: una scheda Planning è cambiata durante l’importazione. Ricarica e riprova.',
        );
      current.values = merged;
      current.raw = raw;
    } else {
      const inserted = await database
        .prepare('INSERT INTO imported_rows(sheet,data) VALUES(?,?)')
        .run(planningSheet('students'), JSON.stringify(merged));
      records.push({
        id: Number(inserted.lastInsertRowid),
        raw: JSON.stringify(merged),
        values: merged,
      });
    }
  };
}

export class PlanningMergeError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export const planningRowVersion = (data: string) => createHash('sha256').update(data).digest('hex');

export async function mergePlanningRows(
  db: ImportDatabase,
  incoming: PlanningValues[],
  before: { id: number; data: string }[],
  preview = false,
) {
  type StoredRow = (typeof before)[number];
  const sheet = planningSheet('planning');
  const byId = new Map(before.map((row) => [String(row.id), row]));
  const byKey = new Map<string, StoredRow[]>();
  const naturalKey = (values: PlanningValues) =>
    JSON.stringify([
      values.date,
      ...['classCode', 'subject', 'coTeacher'].map((field) => importKey(values[field])),
    ]);
  for (const row of before) {
    const key = naturalKey(JSON.parse(row.data));
    const group = byKey.get(key) || [];
    group.push(row);
    byKey.set(key, group);
  }
  const explicitIds = new Set(incoming.map((row) => row._rowId).filter(Boolean));
  const seen = new Set<string>();
  const changes = {
    added: 0,
    updated: 0,
    unchanged: 0,
    retained: before.length,
    rows: [] as ImportPreviewRow[],
  };
  const merged = incoming.map(({ _rowId, _rowVersion, _sourceRow, ...values }) => {
    const where = _sourceRow ? 'Planning, riga ' + _sourceRow + ': ' : 'Planning: ';
    const key = naturalKey(values);
    const candidates = (byKey.get(key) || []).filter((row) => !explicitIds.has(String(row.id)));
    if (_rowId && !byId.has(_rowId))
      throw new PlanningMergeError(
        where + 'un ID riga non esiste più. Scarica il modello aggiornato.',
      );
    if (!_rowId && candidates.length > 1)
      throw new PlanningMergeError(
        where + 'più lezioni con la stessa chiave. Usa gli ID del modello Excel.',
      );
    const current = _rowId ? byId.get(_rowId) : candidates[0];
    const identity = current ? String(current.id) : key;
    if (seen.has(identity))
      throw new PlanningMergeError(where + 'due righe hanno la stessa chiave.');
    seen.add(identity);
    const previous = current ? (JSON.parse(current.data) as PlanningValues) : {};
    const next = { ...previous, ...values };
    const data = JSON.stringify(next);
    const unchanged =
      current &&
      Object.entries(values).every(([field, value]) => (previous[field] ?? '') === value);
    if (_rowVersion && !unchanged && (!current || _rowVersion !== planningRowVersion(current.data)))
      throw new PlanningMergeError(
        where + 'una riga è cambiata dopo l’esportazione. Scarica il modello aggiornato.',
        409,
      );
    if (current) changes.retained--;
    if (unchanged) changes.unchanged++;
    else {
      if (current) changes.updated++;
      else changes.added++;
      if (preview && changes.rows.length < importPreviewLimit) {
        const label = [next.date, next.classCode, next.subject].filter(Boolean).join(' · ');
        changes.rows.push(
          describeImportRow(label, current ? previous : undefined, next, planningFields.planning),
        );
      }
    }
    return { current, data, unchanged, where, key: naturalKey(JSON.parse(data)) };
  });
  const changedKeys = new Set(
    merged
      .filter((row) => row.current && naturalKey(JSON.parse(row.current.data)) !== row.key)
      .map((row) => row.current!.id),
  );
  const existingKeys = new Set(
    before.filter((row) => !changedKeys.has(row.id)).map((row) => naturalKey(JSON.parse(row.data))),
  );
  for (const row of merged) {
    if (row.current && !changedKeys.has(row.current.id)) continue;
    if (existingKeys.has(row.key))
      throw new PlanningMergeError(
        row.where +
          'questa combinazione di data, classe, materia e codocente appartiene già a un’altra lezione.',
        409,
      );
    existingKeys.add(row.key);
  }
  if (!preview) {
    for (const { current, data, unchanged } of merged) {
      if (unchanged) continue;
      if (current)
        await db
          .prepare('UPDATE imported_rows SET data=? WHERE id=? AND sheet=?')
          .run(data, current.id, sheet);
      else await db.prepare('INSERT INTO imported_rows(sheet,data) VALUES(?,?)').run(sheet, data);
    }
  }
  return changes;
}
