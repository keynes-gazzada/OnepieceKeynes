'use client';

import { useRef, useState, type ReactNode } from 'react';
import { FileUp } from 'lucide-react';
import type { SectionChanges } from '@/lib/section-import';

export function DataSection({
  className = 'planning-section',
  titleId,
  header,
  upload,
  children,
}: {
  className?: string;
  titleId: string;
  header: ReactNode;
  upload: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={className} aria-labelledby={titleId}>
      {header}
      {upload}
      {children}
    </section>
  );
}

export function SectionExcelUpload({
  label,
  endpoint,
  field,
  value,
  description,
  disabled,
  onImported,
  children,
}: {
  label: string;
  endpoint: string;
  field: 'kind' | 'mode';
  value: string;
  description: string;
  disabled?: boolean;
  onImported: () => void | Promise<void>;
  children?: ReactNode;
}) {
  const inFlight = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ confirmation: string; changes: SectionChanges } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<SectionChanges | null>(null);

  async function submit(workbook: File, confirmation?: string) {
    if (inFlight.current || disabled) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    const form = new FormData();
    form.set(field, value);
    form.set('file', workbook);
    if (confirmation) form.set('confirmation', confirmation);
    else form.set('preview', '1');
    try {
      const response = await fetch(endpoint, { method: 'POST', body: form });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Importazione non riuscita.');
      if (confirmation) {
        setPreview(null);
        setFile(null);
        setMessage('Importazione completata.');
        setSummary(result.changes);
        try {
          await onImported();
        } catch {
          setError('I dati sono stati salvati. Ricarica la pagina per vedere le modifiche.');
        }
      } else {
        setPreview(result);
      }
    } catch (cause) {
      setPreview(null);
      setError(cause instanceof Error ? cause.message : 'Importazione non riuscita.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function selectFile(next?: File) {
    if (!next || inFlight.current || disabled) return;
    setSummary(null);
    setMessage('');
    setFile(null);
    setPreview(null);
    if (!/\.xlsx$/i.test(next.name) || next.size > 8_000_000) {
      setError('Seleziona un file Excel .xlsx di massimo 8 MB.');
      return;
    }
    setFile(next);
    void submit(next);
  }

  return (
    <div className="section-excel-upload" aria-busy={busy}>
      <div className="planning-tools">
        {children}
        <label
          className="button outline small planning-upload"
          data-dragging={dragging}
          onDragOver={(event) => {
            event.preventDefault();
            if (!busy && !disabled) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            if (event.dataTransfer.files.length > 1 && !busy && !disabled) {
              setPreview(null);
              setError('Carica un solo file Excel alla volta.');
              return;
            }
            selectFile(event.dataTransfer.files[0]);
          }}
        >
          <FileUp size={16} aria-hidden="true" /> Importa Excel
          <input
            type="file"
            accept=".xlsx"
            aria-label={`Importa Excel ${label}`}
            disabled={busy || disabled}
            onChange={(event) => {
              const next = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              selectFile(next);
            }}
          />
        </label>
      </div>
      <details className="import-help">
        <summary>Come funziona l’importazione</summary>
        <p className="planning-hint">
          {description} Puoi anche trascinare il file su «Importa Excel».
        </p>
      </details>
      {busy ? (
        <p role="status">{preview ? 'Importazione in corso…' : 'Verifica del file…'}</p>
      ) : null}
      {error ? (
        <p role="alert" className="admin-message">
          {error}
        </p>
      ) : null}
      {message ? (
        <p role="status" className="admin-message">
          {message}
          {summary ? (
            <span className="import-summary">
              {' '}
              {summary.added} aggiunti · {summary.updated} aggiornati · {summary.unchanged}{' '}
              invariati · {summary.retained} conservati
            </span>
          ) : null}
        </p>
      ) : null}
      {preview && file ? (
        <section className="planning-annual-preview" aria-label={`Anteprima importazione ${label}`}>
          <p>
            <strong>{file.name}</strong>
          </p>
          <ul>
            <li>{preview.changes.added} da aggiungere</li>
            <li>{preview.changes.updated} da aggiornare</li>
            <li>{preview.changes.unchanged} già identiche</li>
            <li>{preview.changes.retained} righe fuori dal file conservate</li>
            <li>Nessun conflitto rilevato</li>
          </ul>
          {preview.changes.accounts ? (
            <p>
              Account studente: {preview.changes.accounts.added} da creare e{' '}
              {preview.changes.accounts.updated} da aggiornare.
            </p>
          ) : null}
          {preview.changes.rows?.length ? (
            <details className="import-preview-rows" open>
              <summary>
                Modifiche alle righe ({preview.changes.rows.length} di{' '}
                {preview.changes.added + preview.changes.updated})
              </summary>
              <ol>
                {preview.changes.rows.map((row, index) => (
                  <li key={row.label + index}>
                    <strong>{row.label}</strong> ·{' '}
                    {row.action === 'added' ? 'Nuova riga' : 'Aggiornamento'}
                    <dl>
                      {row.fields.map((field) => (
                        <div key={field.label}>
                          <dt>{field.label}</dt>
                          <dd>
                            {row.action === 'updated' ? (field.before || 'Vuoto') + ' → ' : ''}
                            {field.after || 'Vuoto'}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                ))}
              </ol>
            </details>
          ) : null}
          <div className="planning-tools">
            <button
              type="button"
              className="button navy small"
              disabled={busy || disabled}
              onClick={() => void submit(file, preview.confirmation)}
            >
              Conferma importazione
            </button>
            <button
              type="button"
              className="button outline small"
              disabled={busy}
              onClick={() => {
                setPreview(null);
                setFile(null);
              }}
            >
              Annulla
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
