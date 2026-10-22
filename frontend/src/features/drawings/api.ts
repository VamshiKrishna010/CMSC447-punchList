import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/apiClient';
import { useAuth } from '../auth/AuthContext';

export const MAX_DRAWING_BYTES = 100 * 1024 * 1024; // BR-10, mirrors backend/app/routers/drawings.py

export const drawingSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  name: z.string(),
  sheet_number: z.string().nullable(),
  page_count: z.number().int(),
  file_size_bytes: z.number().int(),
  upload_date: z.iso.datetime(),
  uploaded_by: z.string(),
  is_archived: z.boolean(),
  thumbnail_url: z.string().nullable(),
  item_count: z.number().int(),
});
export type DrawingDTO = z.infer<typeof drawingSchema>;

const uploadUrlSchema = z.object({
  upload_url: z.string(),
  method: z.literal('PUT'),
  headers: z.record(z.string(), z.string()),
  key: z.string(),
  expires_at: z.iso.datetime(),
});

export function useDrawings(projectId: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['drawings', user?.id, projectId],
    enabled: !!user,
    queryFn: async () => {
      const drawings = await api(`/projects/${projectId}/drawings`, {}, z.array(drawingSchema));
      return drawings.filter((drawing) => drawing.project_id === projectId);
    },
    refetchInterval: 5_000, // SRS 8.5.1: changes visible to other users within 5 seconds
  });
}

export function useDrawingUploadUrl(projectId: string) {
  return useMutation({
    mutationFn: (body: { file_name: string; content_type: string; size_bytes: number }) =>
      api(
        `/projects/${projectId}/drawings/upload-url`,
        { method: 'POST', body: JSON.stringify(body) },
        uploadUrlSchema,
      ),
  });
}

export function useConfirmDrawing(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { key: string; name: string }) =>
      api(
        `/projects/${projectId}/drawings`,
        { method: 'POST', body: JSON.stringify(body) },
        drawingSchema,
      ),
    onSettled: () => client.invalidateQueries({ queryKey: ['drawings'] }),
  });
}

// Upload goes straight to storage via the presigned URL, so it bypasses the JSON-only
// apiClient wrapper. XHR (not fetch) is used because only its upload.onprogress event
// reports bytes sent, which drives the progress bar.
export function uploadFileToUrl(
  url: string,
  file: File,
  headers: Record<string, string>,
  onProgress: (percent: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    for (const [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error('upload_failed'));
    };
    xhr.onerror = () => reject(new Error('upload_failed'));
    xhr.send(file);
  });
}
