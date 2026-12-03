import { createHash } from 'node:crypto';
import type { Workbook } from 'exceljs';
import { all, database, run, transaction } from './database';
import {
  PLANNING_IMPORT_LOCK,
  planningSheet,
  type PlanningKind,
  type PlanningValues,
} from './planning';
import { importKey, parsePlanningSheet } from './planning-import';
import { importPuntiWorkbook } from './punti-import';

export class SectionImportError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export type SectionChanges = {
  added: number;
  updated: number;
  unchanged: number;
  retained: number;
  accounts?: { added: number; updated: number };
};
type ImportResult = { ok: true; count: number; confirmation: string; changes: SectionChanges };

export async function sectionImport(
  form: FormData,
  section: string,
  work: (check: (snapshot: unknown) => void, preview: boolean) => Promise<SectionChanges>,
) {
  const file = form.get('file') as File;
  const preview = form.get('preview') === '1';
  const submitted = form.get('confirmation');
  if (!preview && typeof submitted !== 'string')
    throw new SectionImportError('Controlla l’anteprima prima di confermare l’importazione.', 428);
  const fileHash = createHash('sha256')
    .update(Buffer.from(await file.arrayBuffer()))
    .digest('hex');
  let result: ImportResult | undefined;
  const rollback = new Error('section preview');
  try {
    return await transaction(async () => {
      let confirmation = '';
      const changes = await work((snapshot) => {
        confirmation = createHash('sha256')
          .update(JSON.stringify([section, fileHash, snapshot]))
          .digest('hex');
        if (!preview && submitted !== confirmation) {
          throw new SectionImportError(
            'I dati sono cambiati dopo l’anteprima. Controlla una nuova anteprima.',
            409,
          );
        }
      }, preview);
      result = {
        ok: true,
        count: changes.added + changes.updated + changes.unchanged,
        confirmation,
        changes,
      };
      if (preview) throw rollback;
      return result;
    });
  } catch (error) {
    if (error === rollback && result) return result;
    throw error;
  }
}

type StoredRow = { id: number; data: string };

export const planningRowVersion = (data: string) => createHash('sha256').update(data).digest('hex');

export function importPlanningSection(form: FormData, book: Workbook, kind: PlanningKind) {
  const sheetName = kind === 'students' ? 'Studenti' : 'Planning';
  const workbookSheets = book.worksheets.filter(
    (entry) => importKey(entry.name) === importKey(sheetName),
  );
  if (workbookSheets.length !== 1)
    throw new SectionImportError(`Il file deve contenere un solo foglio ${sheetName}.`);

  return sectionImport(form, kind, async (check, preview) => {
    const db = database();
    if (db.dialect === 'postgres')
      await db.prepare('SELECT pg_advisory_xact_lock(?)').get(PLANNING_IMPORT_LOCK);
    const sheet = planningSheet(kind);
    const read = () =>
      all<StoredRow>('SELECT id,data FROM imported_rows WHERE sheet=? ORDER BY id', sheet);

    if (kind === 'students') {
      // The official import resolves accounts and crews. Serialize other account writers
      // while taking the snapshot and applying the merge.
      if (db.dialect === 'postgres')
        await db.exec('LOCK TABLE keynes.users, keynes.crews IN SHARE ROW EXCLUSIVE MODE');
      const readUsers = () =>
        all<{
          id: number;
          email: string;
          first_name: string;
          last_name: string;
          class_code: string;
          crew_id: number | null;
        }>(
          "SELECT id,email,first_name,last_name,class_code,crew_id FROM users WHERE role='student' ORDER BY id",
        );
      const before = await read();
      const users = await readUsers();
      const crews = await all('SELECT id,name,class_code FROM crews ORDER BY id');
      check([before, users, crews]);

      // Preview runs the same identity checks and rolls back the transaction.
      const result = await importPuntiWorkbook(db, book, 'Punti.xlsx', false, {
        planning: false,
        points: false,
        mergeStudentSection: true,
      });
      const changes = changesById(before, await read());
      const accountChanges = changesById(
        users.map((row) => ({ id: row.id, data: JSON.stringify(row) })),
        (await readUsers()).map((row) => ({ id: row.id, data: JSON.stringify(row) })),
      );
      return {
        ...changes,
        unchanged: result.students - changes.added - changes.updated,
        retained: before.length - result.students + changes.added,
        accounts: { added: accountChanges.added, updated: accountChanges.updated },
      };
    }

    const incoming = parsePlanningSheet(workbookSheets[0], { includeRowId: true });
    if (!incoming.length) throw new SectionImportError('Il foglio Planning è vuoto.');
    const before = await read();
    check(before);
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
    const changes: SectionChanges = { added: 0, updated: 0, unchanged: 0, retained: before.length };
    const merged = incoming.map(({ _rowId, _rowVersion, ...values }) => {
      const key = naturalKey(values);
      const candidates = (byKey.get(key) || []).filter((row) => !explicitIds.has(String(row.id)));
      if (_rowId && !byId.has(_rowId))
        throw new SectionImportError(
          'Planning: un ID riga non esiste più. Scarica il modello aggiornato.',
        );
      if (!_rowId && candidates.length > 1)
        throw new SectionImportError(
          'Planning: più lezioni con la stessa chiave. Usa gli ID del modello Excel.',
        );
      const current = _rowId ? byId.get(_rowId) : candidates[0];
      const identity = current ? String(current.id) : key;
      if (seen.has(identity))
        throw new SectionImportError('Planning: due righe hanno la stessa chiave.');
      seen.add(identity);
      const previous = current ? (JSON.parse(current.data) as PlanningValues) : {};
      const data = JSON.stringify({ ...previous, ...values });
      const unchanged =
        current &&
        Object.entries(values).every(([field, value]) => (previous[field] ?? '') === value);
      if (
        _rowVersion &&
        !unchanged &&
        (!current || _rowVersion !== planningRowVersion(current.data))
      )
        throw new SectionImportError(
          'Planning: una riga è cambiata dopo l’esportazione. Scarica il modello aggiornato.',
          409,
        );
      if (current) changes.retained--;
      if (unchanged) changes.unchanged++;
      else if (current) changes.updated++;
      else changes.added++;
      return { current, data, unchanged };
    });
    if (!preview) {
      for (const { current, data, unchanged } of merged) {
        if (unchanged) continue;
        if (current)
          await run(
            'UPDATE imported_rows SET data=? WHERE id=? AND sheet=?',
            data,
            current.id,
            sheet,
          );
        else await run('INSERT INTO imported_rows(sheet,data) VALUES(?,?)', sheet, data);
      }
    }
    return changes;
  });
}

function changesById(before: StoredRow[], after: StoredRow[]) {
  const previous = new Map(before.map((row) => [row.id, row.data]));
  let added = 0;
  let updated = 0;
  for (const row of after) {
    if (!previous.has(row.id)) added++;
    else if (previous.get(row.id) !== row.data) updated++;
  }
  return { added, updated };
}
