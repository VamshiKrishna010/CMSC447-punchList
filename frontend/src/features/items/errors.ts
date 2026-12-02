import { ApiError } from '../../lib/apiClient';

// The UI shows its own copy keyed by error code, never the server's message (spec 11.1).
const COPY: Record<string, string> = {
  version_conflict: 'Someone else changed this item. The latest version is shown. Try again.',
  invalid_transition: "That status change isn't allowed from the item's current status.",
  reason_required: 'Enter a reason for reopening the item.',
  due_date_past: 'Due date cannot be in the past.',
  assignee_not_member: 'Choose an assignee who is a member of this project.',
  item_completed: 'Reopen the item before reassigning it.',
  item_voided: 'This item is voided and can’t be changed.',
  project_archived: 'This project is archived and read-only.',
  forbidden: 'Your project role does not allow this action.',
  file_type: 'Choose a valid JPEG or PNG photo.',
  file_too_large: 'Choose a photo that is 25 MB or smaller.',
  photo_limit: 'This item has reached the 10-photo limit.',
  upload_missing: 'The photo upload could not be confirmed. Try again.',
  already_member: 'This person is already on the project.',
  user_deactivated: 'This account is deactivated.',
  last_admin: 'A project needs at least one Admin.',
  no_items: 'No items to export.',
  too_many_items: 'More than 5,000 items match. Use CSV or narrow the filters.',
  network: "Couldn't reach PunchList. Check your connection and try again.",
};

export function errorCopy(error: unknown): string {
  if (error instanceof Error && error.message === 'upload_failed')
    return 'Photo upload failed. Try again.';
  if (error instanceof ApiError) return COPY[error.code] ?? 'Something went wrong. Try again.';
  return 'Something went wrong. Try again.';
}
