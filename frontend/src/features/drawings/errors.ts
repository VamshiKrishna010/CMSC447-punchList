import { ApiError } from '../../lib/apiClient';

// The UI shows its own copy keyed by error code, never the server's message (spec 11.1).
const COPY: Record<string, string> = {
  file_type: 'Drawings must be PDF files.',
  file_too_large: 'File is larger than 100 MB.',
  upload_missing: 'Upload failed, retry?',
  upload_invalid: 'This upload no longer belongs to this project. Upload failed, retry?',
  forbidden: 'Your project role does not allow this action.',
  project_archived: 'This project is archived and read-only.',
  network: "Couldn't reach PunchList. Check your connection and try again.",
};

export function drawingErrorCopy(error: unknown): string {
  if (error instanceof ApiError) return COPY[error.code] ?? 'Upload failed, retry?';
  return 'Upload failed, retry?';
}
