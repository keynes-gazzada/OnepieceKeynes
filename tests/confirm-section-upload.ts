import type { APIRequestContext } from '@playwright/test';

type Multipart = NonNullable<NonNullable<Parameters<APIRequestContext['post']>[1]>['multipart']>;

export async function confirmSectionUpload(
  request: APIRequestContext,
  endpoint: string,
  multipart: Extract<Multipart, Record<string, unknown>>,
) {
  const preview = await request.post(endpoint, { multipart: { ...multipart, preview: '1' } });
  if (!preview.ok()) return preview;
  const { confirmation } = await preview.json();
  return request.post(endpoint, { multipart: { ...multipart, confirmation } });
}
