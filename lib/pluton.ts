import { all, one, run, type Grade } from './database';

// Call inside a transaction, after locking the student row.
export async function syncDailyPluton(userId: number, date: string) {
  const rows = await all<{ weapon: string }>(
    'SELECT weapon FROM daily WHERE user_id=? AND date=?', userId, date,
  );
  const active = rows.some((row) => row.weapon.split(/,\s*/).includes('Pluton'));
  const grades = await all<Grade>('SELECT * FROM grades WHERE user_id=? AND date=?', userId, date);
  const links = await all<{ sheet: string; data: string }>(
    'SELECT sheet,data FROM imported_rows WHERE sheet LIKE ?', '__weapon:grade:%',
  );
  const parsed = links.flatMap((row) => {
    try { return [{ ...row, value: JSON.parse(row.data) }]; } catch { return []; }
  });
  if (!active) {
    for (const link of parsed) {
      const v = link.value;
      if (v.user_id !== userId || v.daily_date !== date || v.weapon !== 'Pluton') continue;
      const id = Number(link.sheet.slice('__weapon:grade:'.length));
      const grade = await one<Grade>('SELECT * FROM grades WHERE id=? AND user_id=?', id, userId);
      if (!grade || !Number.isSafeInteger(v.base) || grade.points !== v.base * 2)
        throw new Error('Collegamento Pluton non coerente.');
      await run('UPDATE grades SET points=? WHERE id=? AND user_id=?', v.base, id, userId);
      await run('DELETE FROM imported_rows WHERE sheet=?', link.sheet);
    }
    return;
  }
  if (grades.length !== 1) return;
  const grade = grades[0];
  const sheet = `__weapon:grade:${grade.id}`;
  if (parsed.some((link) => link.sheet === sheet) || parsed.some((link) =>
    link.value.user_id === userId && link.value.daily_date === date)) return;
  const base = Number(grade.points);
  if (!Number.isSafeInteger(base) || Math.abs(base) > 1_000_000_000)
    throw new Error('Punti del voto non validi.');
  await run('UPDATE grades SET points=? WHERE id=? AND user_id=?', base * 2, grade.id, userId);
  await run('INSERT INTO imported_rows(sheet,data) VALUES(?,?)', sheet,
    JSON.stringify({ weapon: 'Pluton', base, user_id: userId, daily_date: date }));
}
