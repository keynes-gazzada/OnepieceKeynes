'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileUp,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { todayInRome } from '@/lib/dates';
import { Modal } from './interactive';
import { DataSection, SectionExcelUpload } from './section-excel-upload';
import {
  planningFields,
  type PlanningKind,
  type PlanningRow,
  type PlanningValues,
} from '@/lib/planning';

const empty = (kind: PlanningKind) =>
  Object.fromEntries(planningFields[kind].map(([name]) => [name, '']));

const pageSize = 25;
const collator = new Intl.Collator('it', { numeric: true, sensitivity: 'base' });
const dateLabel = new Intl.DateTimeFormat('it-IT', { dateStyle: 'long', timeZone: 'UTC' });
const displayDate = (date: string) => dateLabel.format(new Date(date + 'T12:00:00Z'));

function nearestDate(dates: string[], requested: string) {
  const time = Date.parse(requested);
  return dates.reduce(
    (best, date) =>
      !best || Math.abs(Date.parse(date) - time) < Math.abs(Date.parse(best) - time) ? date : best,
    '',
  );
}

// Date and time controls can consume Enter instead of submitting their form.
function submitDateOrTime(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
  event.preventDefault();
  if (!event.repeat) event.currentTarget.form?.requestSubmit();
}

function PlanningTable({
  kind,
  rows,
  reload,
}: {
  kind: PlanningKind;
  rows: PlanningRow[];
  reload: () => Promise<void>;
}) {
  const inlineFormId = useId();
  const saveInProgress = useRef(false);
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [editingField, setEditingField] = useState('');
  const [editingVersion, setEditingVersion] = useState<string | null>(null);
  const [values, setValues] = useState<PlanningValues>(() => empty(kind));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [remove, setRemove] = useState<number | null>(null);
  const label = kind === 'planning' ? 'Planning' : 'Studenti';
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState('');
  const [page, setPage] = useState<number | null>(null);
  const [sort, setSort] = useState({
    field: kind === 'planning' ? 'date' : 'student',
    descending: false,
  });
  const [today] = useState(todayInRome);
  const [requestedDate, setRequestedDate] = useState(today);
  const groupField = kind === 'planning' ? 'subject' : 'crew';
  const groups = useMemo(
    () =>
      [...new Set(rows.map(({ values }) => values[groupField]).filter(Boolean))].sort(
        collator.compare,
      ),
    [rows, groupField],
  );
  const filterActive = Boolean(search || group);
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('it-IT');
    return rows
      .filter(({ values }) => {
        if (group && values[groupField] !== group) return false;
        if (!query) return true;
        return kind === 'students'
          ? (values.student || '').toLocaleLowerCase('it-IT').includes(query)
          : planningFields.planning.some(([field]) =>
              (values[field] || '').toLocaleLowerCase('it-IT').includes(query),
            );
      })
      .sort((a, b) => {
        const order = collator.compare(a.values[sort.field] || '', b.values[sort.field] || '');
        return (sort.descending ? -order : order) || a.id - b.id;
      });
  }, [rows, kind, search, group, groupField, sort]);
  const dates = useMemo(
    () =>
      kind === 'planning'
        ? [...new Set(filtered.map(({ values }) => values.date).filter(Boolean))].sort()
        : [],
    [kind, filtered],
  );
  const selectedDate = requestedDate ? nearestDate(dates, requestedDate) : '';
  const targetIndex = selectedDate
    ? filtered.findIndex(({ values }) => values.date === selectedDate)
    : -1;
  const targetId = targetIndex >= 0 ? filtered[targetIndex].id : null;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page ?? Math.max(0, Math.floor(targetIndex / pageSize)), pages - 1);
  const visibleRows = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const selectedRow = useRef<HTMLTableRowElement>(null);
  const pendingScroll = useRef(kind === 'planning');
  const [jump, setJump] = useState(0);
  useEffect(() => {
    if (!pendingScroll.current) return;
    pendingScroll.current = false;
    selectedRow.current?.scrollIntoView({
      behavior: 'instant',
      block: 'center',
      inline: 'nearest',
    });
  }, [targetId, jump]);

  function goToDate(date: string) {
    pendingScroll.current = true;
    setRequestedDate(date);
    setPage(null);
    setJump((value) => value + 1);
  }

  const focusEditControl = useCallback((element: HTMLInputElement | HTMLSelectElement | null) => {
    element?.focus({ preventScroll: true });
  }, []);

  function editRow(row: PlanningRow, field = '') {
    setMessage('');
    setEditingField(field);
    setValues({ ...row.values });
    setEditing(row.id);
    setEditingVersion(row.version);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editing === null || busy || saveInProgress.current) return;
    saveInProgress.current = true;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/planning', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          action: editing === 'new' ? 'create' : 'update',
          id: editing,
          expected: editingVersion,
          values,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      await reload();
      setEditing(null);
      setMessage('Riga salvata.');
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      saveInProgress.current = false;
      setBusy(false);
    }
  }
  async function deleteRow(id: number) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/planning', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, action: 'delete', id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      await reload();
      setRemove(null);
      setMessage('Riga eliminata.');
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const editor =
    editing !== null ? (
      <form className="planning-form" onSubmit={save}>
        {kind === 'planning' || editing === 'new' ? (
          <h3>{editing === 'new' ? 'Nuova riga' : 'Modifica riga'}</h3>
        ) : null}
        {kind === 'students' && typeof editing === 'number' && message ? (
          <p role="alert" className="form-error">
            {message}
          </p>
        ) : null}
        <div className="planning-fields">
          {planningFields[kind]
            .filter(
              ([name]) => kind !== 'students' || name !== 'entry' || values.entryExit !== 'Uscita',
            )
            .filter(
              ([name]) => kind !== 'students' || name !== 'exit' || values.entryExit !== 'Entrata',
            )
            .map(([name, title, type]) => (
              <label key={name}>
                {title}
                {kind === 'students' && name === 'entryExit' ? (
                  <select
                    value={values[name] || ''}
                    onChange={(event) =>
                      setValues((old) => ({ ...old, [name]: event.target.value }))
                    }
                  >
                    <option value="">Nessuna selezione</option>
                    <option value="Entrata">Entrata</option>
                    <option value="Uscita">Uscita</option>
                    {values[name] && !['Entrata', 'Uscita'].includes(values[name]) ? (
                      <option value={values[name]}>{values[name]}</option>
                    ) : null}
                  </select>
                ) : kind === 'students' && name === 'lessonHour' ? (
                  <select
                    value={values[name] || ''}
                    onChange={(event) =>
                      setValues((old) => ({ ...old, [name]: event.target.value }))
                    }
                  >
                    <option value="">Seleziona l’ora</option>
                    {Array.from({ length: 8 }, (_, index) => (
                      <option key={index + 1} value={String(index + 1)}>
                        {index + 1}ª ora
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={type}
                    enterKeyHint="done"
                    onKeyDown={type === 'date' || type === 'time' ? submitDateOrTime : undefined}
                    value={values[name] || ''}
                    required={
                      kind === 'planning'
                        ? name === 'date'
                        : name === 'classCode' || name === 'student'
                    }
                    maxLength={type === 'text' ? (name === 'notes' ? 2000 : 250) : undefined}
                    onChange={(event) =>
                      setValues((old) => ({ ...old, [name]: event.target.value }))
                    }
                  />
                )}
              </label>
            ))}
        </div>
        <div className="planning-form-actions">
          <button
            type="submit"
            className="button navy small"
            disabled={busy}
            title="Salva riga (Invio)"
          >
            Salva riga
          </button>
          <button
            className="button outline small"
            type="button"
            disabled={busy}
            onClick={() => setEditing(null)}
          >
            Annulla
          </button>
        </div>
      </form>
    ) : null;
  return (
    <DataSection
      titleId={`${kind}-title`}
      header={
        <div className="planning-header">
          <h2 className="sr-only" id={kind + '-title'}>
            {label}
          </h2>
          <button
            className="button navy small"
            type="button"
            onClick={() => {
              setValues(empty(kind));
              setEditing('new');
              setEditingVersion(null);
              setMessage('');
            }}
          >
            <Plus size={16} /> Aggiungi riga
          </button>
        </div>
      }
      upload={
        <SectionExcelUpload
          label={label}
          endpoint="/api/planning"
          field="kind"
          value={kind}
          onImported={reload}
          disabled={busy}
          description={
            kind === 'planning'
              ? 'Il foglio Planning aggiorna le lezioni tramite ID riga o data, classe, materia e codocente. Le lezioni fuori dal file restano in tabella.'
              : 'Il foglio Studenti aggiorna le schede e sincronizza gli account e le ciurme. Conserva gli studenti fuori dal file, i voti e lo storico. Scrivi [vuoto] per svuotare un campo facoltativo.'
          }
        >
          <a className="button outline small" href={`/api/planning?export=1&kind=${kind}`}>
            <Download size={16} /> Scarica Excel / modello
          </a>
        </SectionExcelUpload>
      }
    >
      {message ? (
        <p role="status" className="admin-message">
          {message}
        </p>
      ) : null}
      {editing === 'new' ? editor : null}
      {kind === 'students' && typeof editing === 'number' ? (
        <Modal
          title="Modifica studente"
          onClose={() => {
            if (!busy) setEditing(null);
          }}
        >
          {editor}
        </Modal>
      ) : null}
      {kind === 'students' && remove !== null ? (
        <Modal
          title="Elimina scheda studente"
          onClose={() => {
            if (!busy) setRemove(null);
          }}
        >
          <p>
            Sei sicuro di voler eliminare la riga di{' '}
            <strong>
              {rows.find((row) => row.id === remove)?.values.student || 'questo studente'}
            </strong>{' '}
            dall’elenco?
          </p>
          <p>L’account, i punti e lo storico restano disponibili.</p>
          {message ? (
            <p role="alert" className="form-error">
              {message}
            </p>
          ) : null}
          <div className="planning-form-actions">
            <button
              type="button"
              className="button navy small"
              disabled={busy}
              onClick={() => deleteRow(remove)}
            >
              Conferma eliminazione
            </button>
            <button
              type="button"
              className="button outline small"
              disabled={busy}
              onClick={() => setRemove(null)}
            >
              Annulla
            </button>
          </div>
        </Modal>
      ) : null}
      <div className="workspace-filters" role="group" aria-label={'Filtri ' + label}>
        <label>
          Cerca in {label}
          <input
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(0);
            }}
            placeholder={kind === 'planning' ? 'Classe, argomento o data' : 'Nome e cognome'}
          />
        </label>
        <label>
          {kind === 'planning' ? 'Materia lezione' : 'Ciurma'}
          <select
            value={group}
            onChange={(event) => {
              setGroup(event.target.value);
              setPage(0);
            }}
          >
            <option value="">{kind === 'planning' ? 'Tutte le materie' : 'Tutte le ciurme'}</option>
            {groups.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </label>
        <label className="mobile-sort">
          Ordina per
          <select
            value={sort.field + ':' + Number(sort.descending)}
            onChange={(event) => {
              const [field, direction] = event.target.value.split(':');
              setSort({ field, descending: direction === '1' });
              setPage(0);
            }}
          >
            {planningFields[kind].flatMap(([field, title]) => [
              <option key={field + ':0'} value={field + ':0'}>
                {title} ↑
              </option>,
              <option key={field + ':1'} value={field + ':1'}>
                {title} ↓
              </option>,
            ])}
          </select>
        </label>
        <button
          type="button"
          className="button outline small"
          disabled={!filterActive}
          onClick={() => {
            setSearch('');
            setGroup('');
            setPage(0);
          }}
        >
          Azzera filtri
        </button>
        <output className="filter-count">
          {filtered.length} di {rows.length} {kind === 'planning' ? 'lezioni' : 'studenti'}
        </output>
      </div>
      {kind === 'planning' ? (
        <div className="planning-dates">
          <button
            type="button"
            className="button navy small"
            onClick={() => goToDate(todayInRome())}
          >
            Oggi
          </button>
          <button
            type="button"
            className="button outline small"
            aria-label="Giorno precedente"
            disabled={dates.indexOf(selectedDate) < 1}
            onClick={() => goToDate(dates[dates.indexOf(selectedDate) - 1])}
          >
            <ChevronLeft size={17} aria-hidden="true" />
          </button>
          <label>
            Vai alla data
            <input
              type="date"
              value={requestedDate}
              onChange={(event) => goToDate(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="button outline small"
            aria-label="Giorno successivo"
            disabled={!selectedDate || dates.indexOf(selectedDate) >= dates.length - 1}
            onClick={() => goToDate(dates[dates.indexOf(selectedDate) + 1])}
          >
            <ChevronRight size={17} aria-hidden="true" />
          </button>
          <p role="status">
            {selectedDate
              ? selectedDate === requestedDate
                ? (selectedDate === today ? 'Oggi · ' : '') + displayDate(selectedDate)
                : (requestedDate === today
                    ? 'Nessuna lezione oggi'
                    : 'Nessuna lezione nella data scelta') +
                  (filterActive ? ' con questi filtri' : '') +
                  '. Data più vicina: ' +
                  displayDate(selectedDate) +
                  '.'
              : 'Nessuna giornata disponibile per la selezione.'}
          </p>
        </div>
      ) : null}
      <div
        className="table-wrap planning-table"
        tabIndex={0}
        role="region"
        aria-label={'Tabella ' + label}
      >
        <table>
          <thead>
            <tr>
              {planningFields[kind].map(([name, title]) => (
                <th
                  key={name}
                  scope="col"
                  aria-sort={
                    sort.field === name ? (sort.descending ? 'descending' : 'ascending') : undefined
                  }
                >
                  <button
                    type="button"
                    className="column-sort"
                    onClick={() => {
                      setSort({ field: name, descending: sort.field === name && !sort.descending });
                      setPage(0);
                    }}
                  >
                    {title}
                    {sort.field !== name ? (
                      <ArrowUpDown size={13} />
                    ) : sort.descending ? (
                      <ArrowDown size={13} />
                    ) : (
                      <ArrowUp size={13} />
                    )}
                  </button>
                </th>
              ))}
              <th scope="col">Azioni</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => (
              <tr
                key={row.id}
                ref={row.id === targetId ? selectedRow : undefined}
                data-today={kind === 'planning' && row.values.date === today}
                data-selected={kind === 'planning' && row.values.date === selectedDate}
              >
                {planningFields[kind].map(([name, title, type]) => (
                  <td
                    key={name}
                    data-label={title}
                    className={name === 'student' || name === 'date' ? 'primary-cell' : undefined}
                  >
                    {name === 'date' && row.values.date === today ? (
                      <span className="today-label">Oggi</span>
                    ) : null}
                    {kind === 'planning' && editing === row.id ? (
                      <input
                        ref={editingField === name ? focusEditControl : undefined}
                        aria-label={title + ' riga ' + row.id}
                        form={inlineFormId}
                        type={type}
                        enterKeyHint="done"
                        onKeyDown={type === 'date' ? submitDateOrTime : undefined}
                        disabled={busy}
                        required={name === 'date'}
                        maxLength={type === 'text' ? (name === 'notes' ? 2000 : 250) : undefined}
                        value={values[name] || ''}
                        onChange={(event) =>
                          setValues((old) => ({ ...old, [name]: event.target.value }))
                        }
                      />
                    ) : (
                      <button
                        type="button"
                        className="planning-cell"
                        disabled={editing !== null}
                        onClick={() => editRow(row, name)}
                      >
                        {name === 'lessonHour' && row.values[name]
                          ? row.values[name] + 'ª ora'
                          : row.values[name] || '—'}
                      </button>
                    )}
                  </td>
                ))}
                <td>
                  <div className="planning-row-actions">
                    {kind === 'students' ? (
                      <button
                        type="button"
                        className="table-action"
                        aria-label={'Modifica riga di ' + row.values.student}
                        onClick={() => editRow(row)}
                      >
                        <Pencil size={15} /> Modifica
                      </button>
                    ) : null}
                    {kind === 'planning' && editing === row.id ? (
                      <form id={inlineFormId} className="planning-form-actions" onSubmit={save}>
                        <button
                          type="submit"
                          className="table-action"
                          disabled={busy}
                          title="Salva (Invio)"
                        >
                          Salva
                        </button>
                        <button
                          type="button"
                          className="table-action"
                          disabled={busy}
                          onClick={() => setEditing(null)}
                        >
                          Annulla
                        </button>
                      </form>
                    ) : null}
                    {kind === 'planning' && remove === row.id ? (
                      <>
                        <button
                          type="button"
                          className="table-action"
                          disabled={busy}
                          onClick={() => deleteRow(row.id)}
                        >
                          Conferma eliminazione
                        </button>
                        <button
                          type="button"
                          className="table-action"
                          onClick={() => setRemove(null)}
                        >
                          Annulla
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="table-action"
                        aria-label={`Elimina riga ${row.id} ${label}`}
                        onClick={() => {
                          setMessage('');
                          setRemove(row.id);
                        }}
                      >
                        <Trash2 size={15} /> Elimina
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!filtered.length ? (
          <p className="empty-state">
            {rows.length ? 'Nessuna riga corrisponde ai filtri.' : 'Nessuna riga presente.'}
          </p>
        ) : null}
      </div>
      {filtered.length > pageSize ? (
        <nav className="planning-pagination" aria-label={`Pagine ${label}`}>
          <button
            type="button"
            className="button outline small"
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            Precedente
          </button>
          <span>
            Pagina {currentPage + 1} di {pages}
          </span>
          <button
            type="button"
            className="button outline small"
            disabled={currentPage >= pages - 1}
            onClick={() => setPage(currentPage + 1)}
          >
            Successiva
          </button>
        </nav>
      ) : null}
    </DataSection>
  );
}

function AnnualRosterImport({ reload }: { reload: () => Promise<void> }) {
  const [uploading, setUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState('');
  const [annual, setAnnual] = useState(false);
  const [annualPreview, setAnnualPreview] = useState<{
    file: File;
    graduating: { id: number; first_name: string; last_name: string; class_code: string }[];
  } | null>(null);
  async function importFile(file: File, preview: boolean, graduatingIds?: number[]) {
    const form = new FormData();
    form.set('kind', 'workbook');
    form.set('file', file);
    if (annual) form.set('annual', '1');
    if (preview) form.set('preview', '1');
    if (graduatingIds) form.set('graduatedIds', JSON.stringify(graduatingIds));
    setUploading(true);
    setUploadMessage('');
    try {
      const response = await fetch('/api/planning', { method: 'POST', body: form });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (preview) setAnnualPreview({ file, graduating: result.graduating });
      else {
        await reload();
        setAnnualPreview(null);
        setUploadMessage(
          `Importazione completata: ${result.counts.Planning} lezioni, ${result.counts.Studenti} studenti, ${result.counts.Ciurme} ciurme${annual ? `; ${result.counts.Rimossi} studenti di quinta rimossi` : ''}.`,
        );
      }
    } catch (error) {
      setUploadMessage((error as Error).message);
    } finally {
      setUploading(false);
    }
  }
  return (
    <details className="annual-roster">
      <summary>Passaggio all’anno scolastico successivo</summary>
      <div className="planning-import-all">
        <label className="planning-annual-option">
          <input
            type="checkbox"
            checked={annual}
            disabled={uploading}
            onChange={(event) => {
              setAnnual(event.target.checked);
              setAnnualPreview(null);
              setUploadMessage('');
            }}
          />{' '}
          Importazione annuale
        </label>
        <p>
          Il foglio Studenti aggiorna anche il registro. Le lezioni vengono aggiunte al Planning.
        </p>
        {annual ? (
          <p>
            Usa l’elenco completo del nuovo anno. Prima della conferma vedrai gli studenti di quinta
            assenti dal file i cui account, voti e dati saranno eliminati.
          </p>
        ) : null}
        <label className="button navy planning-upload">
          <FileUp size={16} /> Importa file Planning e Studenti
          <input
            type="file"
            accept=".xlsx"
            aria-label="Importa file Planning e Studenti"
            disabled={uploading || !annual}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) {
                setAnnualPreview(null);
                void importFile(file, annual);
              }
            }}
          />
        </label>
        {annualPreview ? (
          <section className="planning-annual-preview" aria-label="Anteprima importazione annuale">
            <h2>Controlla gli studenti da rimuovere</h2>
            {annualPreview.graduating.length ? (
              <>
                <p>
                  Questi studenti di quinta non compaiono nel foglio. Confermando, i loro account,
                  voti e dati saranno eliminati.
                </p>
                <ul>
                  {annualPreview.graduating.map((student) => (
                    <li key={student.id}>
                      {student.last_name} {student.first_name} · {student.class_code}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>Nessuno studente di quinta risulta da rimuovere.</p>
            )}
            <div className="planning-form-actions">
              <button
                type="button"
                className="button navy"
                disabled={uploading}
                onClick={() =>
                  importFile(
                    annualPreview.file,
                    false,
                    annualPreview.graduating.map((student) => student.id),
                  )
                }
              >
                Conferma importazione annuale
              </button>
              <button
                type="button"
                className="button outline"
                disabled={uploading}
                onClick={() => setAnnualPreview(null)}
              >
                Annulla
              </button>
            </div>
          </section>
        ) : null}
        {uploadMessage ? <p role="status">{uploadMessage}</p> : null}
      </div>
    </details>
  );
}

export function PlanningPage({ kind }: { kind: PlanningKind }) {
  const [rows, setRows] = useState<PlanningRow[] | null>(null);
  const [error, setError] = useState('');
  const label = kind === 'planning' ? 'Planning' : 'Studenti';
  const reload = useCallback(
    async (signal?: AbortSignal) => {
      const response = await fetch('/api/planning?kind=' + kind, { cache: 'no-store', signal });
      if (!response.ok) throw new Error('Impossibile caricare i dati.');
      const data = await response.json();
      if (!signal?.aborted) {
        setRows(data[kind]);
        setError('');
      }
    },
    [kind],
  );
  useEffect(() => {
    const controller = new AbortController();
    reload(controller.signal).catch((cause) => {
      if (!controller.signal.aborted) setError(cause.message);
    });
    return () => controller.abort();
  }, [reload]);
  return (
    <div className={'container page onepiece-page planning-page ' + kind + '-workspace'}>
      <header className="page-heading">
        <h1>{label}</h1>
        <p>
          {kind === 'planning'
            ? 'Calendario delle lezioni e attività per classe.'
            : 'Schede, ciurme e informazioni per il registro.'}
        </p>
      </header>
      {rows ? <PlanningTable kind={kind} rows={rows} reload={reload} /> : null}
      {error ? (
        <div className="empty-state" role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="button outline small"
            onClick={() => {
              setError('');
              void reload().catch((cause) => setError(cause.message));
            }}
          >
            Riprova
          </button>
        </div>
      ) : null}
      {!rows && !error ? (
        <div className="workspace-skeleton workspace-skeleton-table" role="status">
          <span className="sr-only">Caricamento…</span>
        </div>
      ) : null}
      {kind === 'students' && rows ? <AnnualRosterImport reload={reload} /> : null}
    </div>
  );
}
