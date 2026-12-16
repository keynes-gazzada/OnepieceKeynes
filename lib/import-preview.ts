export const importPreviewLimit = 20;

export type ImportPreviewRow = {
  label: string;
  action: 'added' | 'updated';
  fields: { label: string; before: string; after: string }[];
};

export function describeImportRow(
  label: string,
  previous: Record<string, unknown> | undefined,
  next: Record<string, unknown>,
  fields: ReadonlyArray<readonly [string, string, ...unknown[]]>,
): ImportPreviewRow {
  return {
    label,
    action: previous ? 'updated' : 'added',
    fields: fields.flatMap(([field, label]) => {
      const before = String(previous?.[field] ?? '');
      const after = String(next[field] ?? '');
      return before === after ? [] : [{ label, before, after }];
    }),
  };
}
