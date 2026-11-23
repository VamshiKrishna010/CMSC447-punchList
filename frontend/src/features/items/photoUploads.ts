import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import type { QueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../lib/apiClient';
import { uploadFileToUrl } from '../drawings/api';
import { MEDIA_QUERY_KEYS, mediaSchema } from './api';
import { PHOTO_LIMIT, PHOTO_RULES, photoContentType } from './photoRules';

// SRS 4.6.4 / UC5 step 3: each photo goes straight to storage through a pre-signed URL and
// becomes part of the item only once the upload is confirmed. Uploads live in this module
// rather than a component, so photos picked in the create form keep uploading after the
// form closes and their progress or failure shows wherever the item is open.

export type PhotoUploadStatus = 'queued' | 'uploading' | 'confirming' | 'failed';
export interface PhotoUpload {
  id: string;
  itemId: string;
  file: File;
  status: PhotoUploadStatus;
  progress: number;
  error: string;
}

const uploadUrlSchema = z.object({
  upload_url: z.string(),
  headers: z.record(z.string(), z.string()),
  key: z.string(),
  expires_at: z.iso.datetime(),
});

let uploads: PhotoUpload[] = [];
let sequence = 0;
const running = new Set<string>();
const listeners = new Set<() => void>();

function emit(next: PhotoUpload[]) {
  uploads = next;
  listeners.forEach((listener) => listener());
}
function update(id: string, patch: Partial<PhotoUpload>) {
  emit(uploads.map((upload) => (upload.id === id ? { ...upload, ...patch } : upload)));
}

function failureCopy(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === 'file_type' || error.code === 'file_too_large') return PHOTO_RULES;
    if (error.code === 'photo_limit') return `${PHOTO_LIMIT}.`;
    if (error.code === 'forbidden') return 'Your project role does not allow adding photos here.';
  }
  return 'Upload failed. Retry?';
}

async function upload(client: QueryClient, row: PhotoUpload) {
  update(row.id, { status: 'uploading', progress: 0, error: '' });
  try {
    const contentType = photoContentType(row.file) ?? row.file.type;
    const presign = await api(
      `/punch-items/${row.itemId}/media/upload-url`,
      {
        method: 'POST',
        body: JSON.stringify({
          file_name: row.file.name,
          content_type: contentType,
          size_bytes: row.file.size,
        }),
      },
      uploadUrlSchema,
    );
    await uploadFileToUrl(presign.upload_url, row.file, presign.headers, (progress) =>
      update(row.id, { progress }),
    );
    update(row.id, { status: 'confirming', progress: 100 });
    await api(
      `/punch-items/${row.itemId}/media`,
      { method: 'POST', body: JSON.stringify({ key: presign.key, file_name: row.file.name }) },
      mediaSchema,
    );
    // Refresh first so the saved thumbnail replaces the progress tile without a gap.
    await Promise.all(MEDIA_QUERY_KEYS.map((key) => client.invalidateQueries({ queryKey: [key] })));
    emit(uploads.filter((candidate) => candidate.id !== row.id));
  } catch (error) {
    // Nothing is saved: the media record only exists after a successful confirm (UC5 3a).
    update(row.id, { status: 'failed', error: failureCopy(error) });
  }
}

async function pump(client: QueryClient, itemId: string) {
  if (running.has(itemId)) return;
  running.add(itemId);
  try {
    for (;;) {
      const next = uploads.find((row) => row.itemId === itemId && row.status === 'queued');
      if (!next) break;
      await upload(client, next);
    }
  } finally {
    running.delete(itemId);
  }
}

export function queuePhotoUploads(client: QueryClient, itemId: string, files: File[]) {
  if (!files.length) return;
  emit([
    ...uploads,
    ...files.map((file) => ({
      id: `photo-${++sequence}`,
      itemId,
      file,
      status: 'queued' as const,
      progress: 0,
      error: '',
    })),
  ]);
  void pump(client, itemId);
}

export function retryPhotoUpload(client: QueryClient, id: string) {
  const row = uploads.find((candidate) => candidate.id === id);
  if (!row || row.status !== 'failed') return;
  update(id, { status: 'queued', error: '', progress: 0 });
  void pump(client, row.itemId);
}

export function dismissPhotoUpload(id: string) {
  emit(uploads.filter((row) => row.id !== id || row.status !== 'failed'));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function usePhotoUploads(itemId: string) {
  const all = useSyncExternalStore(subscribe, () => uploads);
  return all.filter((row) => row.itemId === itemId);
}

/** Tests start from an empty queue. */
export function resetPhotoUploads() {
  uploads = [];
  running.clear();
  listeners.forEach((listener) => listener());
}
