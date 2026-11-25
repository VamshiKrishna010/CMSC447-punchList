import type { ActivityEntry } from './api';
import { PRIORITY_LABEL, STATUS_LABEL } from '../../lib/types';
import type { ItemStatus, Priority } from '../../lib/types';

type Parts = { verb: string; suffix?: string };

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);
const statusLabel = (value: unknown) =>
  STATUS_LABEL[value as ItemStatus] ?? text(value) ?? 'a new status';

/** The phrase around the item: "{actor} {verb} #14 Title {suffix}". */
export function activityParts(entry: Pick<ActivityEntry, 'action' | 'change'>): Parts {
  const change = entry.change;
  switch (entry.action) {
    case 'Created':
      return text(change.assignee_to)
        ? { verb: 'created', suffix: `and assigned it to ${change.assignee_to}` }
        : { verb: 'created' };
    case 'StatusChanged':
      return { verb: 'moved', suffix: `to ${statusLabel(change.status_to)}` };
    case 'Reopened':
      return { verb: 'reopened' };
    case 'Assigned':
      if ('assignee_to' in change || 'assignee_from' in change)
        return text(change.assignee_to)
          ? { verb: 'assigned', suffix: `to ${change.assignee_to}` }
          : { verb: 'unassigned' };
      if ('due_to' in change)
        return text(change.due_to)
          ? { verb: 'set the due date of', suffix: `to ${change.due_to}` }
          : { verb: 'cleared the due date of' };
      return { verb: 'updated the assignment of' };
    case 'Edited': {
      const priority = text(change.priority_to);
      if (priority)
        return {
          verb: 'set the priority of',
          suffix: `to ${PRIORITY_LABEL[priority as Priority] ?? priority}`,
        };
      const fields = Array.isArray(change.fields) ? change.fields.map(String) : [];
      return fields.length
        ? { verb: 'edited', suffix: `(${fields.join(', ').replaceAll('_', ' ')})` }
        : { verb: 'edited' };
    }
    case 'Commented':
      return { verb: 'commented on' };
    case 'CommentEdited':
      return { verb: 'edited a comment on' };
    case 'MediaAdded':
      return { verb: change.media_type === 'video' ? 'added a video to' : 'added a photo to' };
    case 'MediaRemoved':
      return {
        verb: change.media_type === 'video' ? 'removed a video from' : 'removed a photo from',
      };
    case 'MarkupAdded':
    case 'MarkupChanged':
    case 'MarkupRemoved':
      return { verb: 'updated markup on' };
    case 'PinMoved':
      return { verb: 'moved the pin for' };
    case 'Voided':
      return { verb: 'voided' };
    default:
      return { verb: 'updated' };
  }
}

/** e.g. "Pat Power moved #14 Leaking sink trap to Completed". */
export function activityMessage(entry: ActivityEntry): string {
  const { verb, suffix } = activityParts(entry);
  const who = entry.actor?.name ?? 'Someone';
  return `${who} ${verb} #${entry.item.number} ${entry.item.title}${suffix ? ` ${suffix}` : ''}`;
}
