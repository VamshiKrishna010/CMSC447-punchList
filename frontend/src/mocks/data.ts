import type {
  AppNotification,
  AssignedItem,
  CurrentUser,
  ProjectRole,
  ProjectSummary,
} from '../lib/types';
import { toISODate } from '../lib/dates';
import { planThumbnail } from './thumbnails';
import { mergeProjects } from './projectStore';

export const users: CurrentUser[] = [
  {
    id: 'dana',
    first_name: 'Dana',
    last_name: 'Whitfield',
    email: 'dana.whitfield@umbc.test',
    company: { id: 'umbc', name: 'UMBC Facilities', type: 'facilities' },
    can_create_projects: true,
  },
  {
    id: 'marcus',
    first_name: 'Marcus',
    last_name: 'Lee',
    email: 'marcus.lee@chesapeakemech.test',
    company: { id: 'chesapeake', name: 'Chesapeake Mechanical', type: 'subcontractor' },
    can_create_projects: false,
  },
];
// Development-only Power Collaborator account; no role selector exists in the UI.
users.push({
  id: 'priya',
  first_name: 'Priya',
  last_name: 'Shah',
  email: 'priya.shah@umbc.test',
  company: { id: 'umbc', name: 'UMBC Facilities', type: 'facilities' },
  can_create_projects: false,
});
// Development-only account with no project memberships (dashboard empty state).
users.push({
  id: 'nora',
  first_name: 'Nora',
  last_name: 'Quinn',
  email: 'nora.quinn@umbc.test',
  company: { id: 'umbc', name: 'UMBC Facilities', type: 'facilities' },
  can_create_projects: false,
});
const seeds = [
  [
    'P1',
    'ENG first floor lab renovation',
    'Engineering Building',
    false,
    9,
    4,
    11,
    3,
    '120 120 1360 800',
  ],
  [
    'P2',
    'Kuhn Library study room refresh',
    'Albin O. Kuhn Library',
    false,
    5,
    2,
    18,
    1,
    '400 100 900 560',
  ],
  [
    'P3',
    'ITE elevator lobby closeout',
    'Information Technology/Engineering',
    false,
    2,
    1,
    30,
    0,
    '650 380 860 540',
  ],
  ['P4', 'Sherman Hall classroom AV', 'Sherman Hall', false, 7, 0, 0, 0, null],
  [
    'P5',
    'RAC locker room closeout',
    'Retriever Activities Center',
    true,
    0,
    0,
    41,
    0,
    '0 0 1600 1000',
  ],
] as const;
export function projectsFor(userId: string): ProjectSummary[] {
  const membership: Record<string, Record<string, ProjectRole>> = {
    priya: { P1: 'power_collaborator', P2: 'power_collaborator' },
    dana: {
      P1: 'admin',
      P2: 'power_collaborator',
      P3: 'collaborator',
      P4: 'collaborator',
      P5: 'admin',
    },
    marcus: { P1: 'collaborator', P2: 'collaborator' },
  };
  const base = seeds.flatMap(
    ([id, name, location, is_archived, open, in_progress, completed, overdue, box], index) => {
      const my_role = membership[userId]?.[id];
      if (!my_role) return [];
      const own = assignedFor(userId).filter((item) => item.project_id === id);
      const visibleCounts =
        my_role === 'collaborator'
          ? {
              open: own.filter((item) => item.status === 'open').length,
              in_progress: own.filter((item) => item.status === 'in_progress').length,
              ready_for_review: own.filter((item) => item.status === 'ready_for_review').length,
              closed: own.filter((item) => item.status === 'closed').length,
              overdue: own.filter(
                (item) =>
                  item.due_date &&
                  item.due_date < toISODate(new Date()) &&
                  (item.status === 'open' || item.status === 'in_progress'),
              ).length,
              total: own.length,
            }
          : {
              open,
              in_progress,
              ready_for_review: 0,
              closed: completed,
              overdue,
              total: open + in_progress + completed,
            };
      return [
        {
          id,
          name,
          description: [
            'Lab upgrades and trade coordination on the first floor.',
            'Finish repairs and improvements to student study spaces.',
            'Final inspections and remaining elevator lobby work.',
            'Classroom audiovisual installation and finishing work.',
            'Completed locker room improvements and closeout.',
          ][index],
          location,
          is_archived,
          status: 'active' as const,
          my_role,
          access: {
            can_view_drawings: my_role !== 'collaborator' || (userId === 'marcus' && id === 'P1'),
            can_read_reports:
              my_role === 'admin' || (my_role === 'power_collaborator' && id === 'P2'),
          },
          counts: visibleCounts,
          thumbnail_url:
            box && (my_role !== 'collaborator' || (userId === 'marcus' && id === 'P1'))
              ? planThumbnail(box)
              : null,
          updated_at: new Date(Date.now() - index * 86_400_000).toISOString(),
        },
      ];
    },
  );
  return mergeProjects(userId, base);
}
export function relativeDate(offset: number) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return toISODate(date);
}
export function assignedFor(userId: string): AssignedItem[] {
  const make = (
    number: number,
    title: string,
    status: AssignedItem['status'],
    priority: AssignedItem['priority'],
    category: AssignedItem['category'],
    location: string,
    project_id: string,
    offset: number | null,
  ): AssignedItem => ({
    id: `i${number}`,
    assignee_id: userId,
    project_id,
    project_name: seeds.find((p) => p[0] === project_id)![1],
    item_number: number,
    title,
    status,
    priority,
    category,
    location,
    due_date: offset === null ? null : relativeDate(offset),
    drawing:
      project_id === 'P1'
        ? { id: 'd-a101', name: 'A-101 First Floor Plan' }
        : project_id === 'P2'
          ? { id: 'd-a301', name: 'A-301 Third Floor Plan' }
          : { id: 'd-l201', name: 'L-201 Lobby Plan' },
  });
  if (userId === 'dana')
    return [
      make(14, 'Leaking sink trap under lab sink', 'open', 'high', 'plumbing', 'ENG 105', 'P1', -3),
      make(
        22,
        'Carpet seam lifting at study room door',
        'in_progress',
        'medium',
        'finishes',
        'Library 312',
        'P2',
        -1,
      ),
      make(
        7,
        'Water stain on ceiling tile',
        'in_progress',
        'medium',
        'finishes',
        'Corridor 100',
        'P1',
        0,
      ),
      make(
        31,
        'Missing outlet cover plate',
        'open',
        'low',
        'electrical',
        'ITE 2nd floor lobby',
        'P3',
        5,
      ),
      make(3, 'Paint touch-up at door frame', 'open', 'low', 'finishes', 'ENG 104', 'P1', null),
    ];
  if (userId === 'marcus')
    return [
      make(
        9,
        'Loose diffuser grille in mechanical room',
        'open',
        'high',
        'mechanical_hvac',
        'ENG 106',
        'P1',
        -2,
      ),
      make(
        18,
        'Thermostat not reading correctly',
        'in_progress',
        'medium',
        'mechanical_hvac',
        'Library 210',
        'P2',
        2,
      ),
      make(
        19,
        'Missing access panel screws',
        'open',
        'low',
        'mechanical_hvac',
        'Library 210',
        'P2',
        null,
      ),
    ];
  return [];
}
export function notificationsFor(userId: string): AppNotification[] {
  if (userId !== 'dana') return [];
  const notification = (
    id: string,
    type: AppNotification['type'],
    is_read: boolean,
    message: string,
    minutes: number,
    project_id: string,
    punch_item_id: string | null,
  ): AppNotification => ({
    id,
    type,
    is_read,
    message,
    created_at: new Date(Date.now() - minutes * 60_000).toISOString(),
    project_id,
    punch_item_id,
  });
  return [
    notification(
      'n1',
      'overdue',
      false,
      '#14 Leaking sink trap under lab sink is overdue.',
      12,
      'P1',
      'i14',
    ),
    notification(
      'n2',
      'commented',
      false,
      'Marcus Lee commented on #22 Carpet seam lifting at study room door.',
      120,
      'P2',
      'i22',
    ),
    notification(
      'n3',
      'status_changed',
      false,
      'Marcus Lee marked #30 Exposed wire nut at lobby ceiling Completed.',
      300,
      'P1',
      'i30',
    ),
    notification(
      'n4',
      'assigned',
      true,
      'Jordan Ellis assigned you #7 Water stain on ceiling tile.',
      1440,
      'P1',
      'i7',
    ),
    notification(
      'n5',
      'export_ready',
      true,
      'Your punch list summary report for ENG first floor lab renovation is ready.',
      4320,
      'P1',
      null,
    ),
  ];
}
