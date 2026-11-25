import { describe, expect, it } from 'vitest';
import { activityMessage } from './activityMessage';
import type { ActivityEntry } from './api';

const entry = (action: string, change: Record<string, unknown> = {}): ActivityEntry => ({
  id: 1,
  action,
  actor: { id: 'pat', name: 'Pat Power', company: 'UMBC', role: 'power_collaborator' },
  item: { id: 'i14', number: 14, title: 'Leaking sink trap' },
  project: { id: 'P1', name: 'ENG lab' },
  timestamp: '2026-11-25T12:00:00Z',
  change,
});

describe('Activity messages', () => {
  it.each([
    ['Created', {}, 'Pat Power created #14 Leaking sink trap'],
    [
      'Created',
      { assignee_to: 'Cal Collab' },
      'Pat Power created #14 Leaking sink trap and assigned it to Cal Collab',
    ],
    [
      'StatusChanged',
      { status_from: 'open', status_to: 'in_progress' },
      'Pat Power moved #14 Leaking sink trap to In progress',
    ],
    ['Reopened', { status_to: 'open' }, 'Pat Power reopened #14 Leaking sink trap'],
    [
      'Assigned',
      { assignee_from: null, assignee_to: 'Cal Collab' },
      'Pat Power assigned #14 Leaking sink trap to Cal Collab',
    ],
    [
      'Assigned',
      { assignee_from: 'Cal Collab', assignee_to: null },
      'Pat Power unassigned #14 Leaking sink trap',
    ],
    [
      'Assigned',
      { due_from: null, due_to: '2026-12-01' },
      'Pat Power set the due date of #14 Leaking sink trap to 2026-12-01',
    ],
    [
      'Edited',
      { fields: ['priority'], priority_to: 'high' },
      'Pat Power set the priority of #14 Leaking sink trap to High',
    ],
    [
      'Edited',
      { fields: ['location', 'title'] },
      'Pat Power edited #14 Leaking sink trap (location, title)',
    ],
    ['Commented', {}, 'Pat Power commented on #14 Leaking sink trap'],
    ['MediaAdded', { media_type: 'image' }, 'Pat Power added a photo to #14 Leaking sink trap'],
    ['MediaAdded', { media_type: 'video' }, 'Pat Power added a video to #14 Leaking sink trap'],
    ['Voided', {}, 'Pat Power voided #14 Leaking sink trap'],
    ['SomethingNew', {}, 'Pat Power updated #14 Leaking sink trap'],
  ])('%s %j', (action, change, expected) => {
    expect(activityMessage(entry(action, change))).toBe(expected);
  });
  it('names a missing actor', () => {
    expect(activityMessage({ ...entry('Created'), actor: null })).toBe(
      'Someone created #14 Leaking sink trap',
    );
  });
});
