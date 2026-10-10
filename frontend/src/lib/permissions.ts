import type { ProjectRole } from './types';

// SRS v1.0 Table 4.1. The UI only hides controls; the server is the source of truth (SRS 4.2.3).
export type Action =
  | 'project.manage'        // create, edit, archive projects; manage members and roles
  | 'drawing.manage'        // upload, rename, replace, archive drawings
  | 'project.view'
  | 'item.create'           // create items and pins, edit details, move pins
  | 'item.assign'           // assign, reassign, set due dates
  | 'item.status.any'       // change status of any item
  | 'item.status.assigned'  // change status of items assigned to me
  | 'item.reopen'
  | 'item.media_comment'    // add photos, videos, comments
  | 'markup.create'
  | 'item.void'
  | 'export.run'
  | 'account.manage';

const MATRIX: Record<Action, readonly ProjectRole[]> = {
  'project.manage':       ['admin'],
  'drawing.manage':       ['admin'],
  'project.view':         ['admin', 'power_collaborator', 'collaborator'],
  'item.create':          ['admin', 'power_collaborator'],
  'item.assign':          ['admin', 'power_collaborator'],
  'item.status.any':      ['admin', 'power_collaborator'],
  'item.status.assigned': ['admin', 'power_collaborator', 'collaborator'],
  'item.reopen':          ['admin', 'power_collaborator'],
  'item.media_comment':   ['admin', 'power_collaborator', 'collaborator'],
  'markup.create':        ['admin', 'power_collaborator'],
  'item.void':            ['admin'],
  'export.run':           ['admin'],
  'account.manage':       ['admin', 'power_collaborator', 'collaborator'],
};

export function can(role: ProjectRole, action: Action): boolean {
  return MATRIX[action].includes(role);
}
