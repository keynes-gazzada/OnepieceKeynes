'use client';

import { useState, type ReactNode } from 'react';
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
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ confirmation: string; changes: SectionChanges } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function submit(workbook: File, confirmation?: string) {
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
        await onImported();
      } else {
        setPreview(result);
      }
    } catch (cause) {
      setPreview(null);
      setError(cause instanceof Error ? cause.message : 'Importazione non riuscita.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="section-excel-upload" aria-busy={busy}>
      <div className="planning-tools">
        {children}
        <label className="button outline small planning-upload">
          <FileUp size={16} aria-hidden="true" /> Importa Excel
          <input
            type="file"
            accept=".xlsx"
            aria-label={`Importa Excel ${label}`}
            disabled={busy || disabled}
            onChange={(event) => {
              const next = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!next) return;
              setFile(next);
              setPreview(null);
              void submit(next);
            }}
          />
        </label>
      </div>
      <p className="planning-hint">{description}</p>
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
          </ul>
          {preview.changes.accounts ? (
            <p>
              Account studente: {preview.changes.accounts.added} da creare e{' '}
              {preview.changes.accounts.updated} da aggiornare.
            </p>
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
