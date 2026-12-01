import { projectPermissions } from '../../lib/permissions';
import type { ProjectSummary } from '../../lib/types';

// SRS 4.6.1 / Use Case 5. Mirrors MEDIA_TYPES and MAX_PHOTOS in backend/app/routers/items.py.
export const MAX_PHOTO_BYTES = 25 * 1024 * 1024;
export const MAX_PHOTOS = 10;
export const PHOTO_ACCEPT =
  'image/jpeg,image/png,image/heic,image/heif,.jpg,.jpeg,.png,.heic,.heif';
export const PHOTO_RULES = 'Photos must be JPEG, PNG, or HEIC, up to 25 MB each.';
export const PHOTO_LIMIT = 'Maximum of 10 photos per item';

const BY_TYPE: Record<string, string> = {
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/png': 'image/png',
  'image/heic': 'image/heic',
  'image/heif': 'image/heic',
};
const BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  heic: 'image/heic',
  heif: 'image/heic',
};

/** The content type to declare, or null when the file isn't an allowed photo. Browsers
 * often report HEIC files with an empty type, so the extension is the fallback. */
export function photoContentType(file: File): string | null {
  const byType = BY_TYPE[file.type.toLowerCase()];
  if (byType) return byType;
  if (file.type && file.type !== 'application/octet-stream') return null;
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  return BY_EXTENSION[extension] ?? null;
}

/** UC5 alt flow 2a: the reason a file can't be added, or null when it's fine. */
export function validatePhoto(file: File): string | null {
  if (!photoContentType(file)) return `${file.name} can't be added. ${PHOTO_RULES}`;
  if (file.size > MAX_PHOTO_BYTES) return `${file.name} is larger than 25 MB. ${PHOTO_RULES}`;
  if (file.size === 0) return `${file.name} is empty. ${PHOTO_RULES}`;
  return null;
}

/** Only Safari decodes HEIC, so other browsers show a placeholder tile instead. */
export function isHeic(contentType: string) {
  return contentType === 'image/heic' || contentType === 'image/heif';
}

// Table 4.1: every project member adds photos to items they can see. lib/permissions.ts is a
// verbatim appendix file, so these media rules build on it here instead of changing it.
type Membership = Pick<ProjectSummary, 'id' | 'my_role'> &
  Partial<Pick<ProjectSummary, 'is_archived' | 'access'>>;
export function canAddMedia(project?: Membership) {
  return projectPermissions(project).canViewProject && !project?.is_archived;
}

// SRS 4.6.5: only the uploader or a project Admin removes a photo.
export function canRemoveMedia(
  project: Membership | undefined,
  userId: string | undefined,
  uploaderId: string,
) {
  return (
    canAddMedia(project) && !!userId && (uploaderId === userId || project?.my_role === 'admin')
  );
}
