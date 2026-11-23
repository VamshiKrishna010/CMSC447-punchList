import type { ProjectRole, ProjectSummary } from './types';

// SRS v1.0 Table 4.1. The UI only hides controls; the server is the source of truth (SRS 4.2.3).
export type Action =
  | 'project.manage'        // create, edit, archive projects; manage members and roles
  | 'drawing.manage'        // upload, rename, replace, archive drawings
  | 'project.view'
  | 'item.create'           // create items and pins, edit details, move pins
  | 'item.assign'           // assign, reassign, set due dates
  | 'item.status.any'       // update work; verification/closing requires item.close
  | 'item.status.assigned'  // role-level eligibility; additionally check item ownership
  | 'item.close'
  | 'item.reopen'
  | 'item.media_comment'    // add photos, videos, comments
  | 'markup.create'
  | 'item.void'
  | 'export.run'
  | 'account.manage';

export function can(role: ProjectRole, action: Action): boolean {
  // Compatibility for existing role-only checks. Contextual checks below are
  // required for item ownership and server-granted drawing/report access.
  const configuration = ROLE_PERMISSIONS[role];
  switch (action) {
    case 'project.manage': case 'drawing.manage': case 'item.void': case 'export.run': return configuration.canManagePermissions;
    case 'item.create': case 'markup.create': return configuration.canCreateItems;
    case 'item.assign': return configuration.canAssignItems;
    case 'item.status.any': case 'item.reopen': return configuration.canUpdateAllItems;
    case 'item.close': return configuration.canCloseItems;
    case 'project.view': case 'item.status.assigned': case 'item.media_comment': case 'account.manage': return true;
    default: return false;
  }
}

// Project roles come exclusively from the authenticated membership response.
// A project Admin is not a workspace-wide Admin and cannot see other projects.
export const ROLE_PERMISSIONS = {
  admin: { canViewAllItems: true, canCreateItems: true, canAssignItems: true, canUpdateAllItems: true, canCloseItems: true, canManagePermissions: true, canViewMembers: true },
  power_collaborator: { canViewAllItems: true, canCreateItems: true, canAssignItems: true, canUpdateAllItems: true, canCloseItems: false, canManagePermissions: false, canViewMembers: true },
  collaborator: { canViewAllItems: false, canCreateItems: false, canAssignItems: false, canUpdateAllItems: false, canCloseItems: false, canManagePermissions: false, canViewMembers: false },
} as const;

type Membership = Pick<ProjectSummary, 'id' | 'my_role' | 'access'> & Partial<Pick<ProjectSummary, 'is_archived'>>;
export type ItemAccess = { project_id: string; assignee_id?: string | null };
const roleAllows = (project: Membership | undefined, capability: keyof typeof ROLE_PERMISSIONS.admin) => !!project && ROLE_PERMISSIONS[project.my_role][capability];
export const canViewAllItems = (project?: Membership) => roleAllows(project, 'canViewAllItems');
export const canCreateItems = (project?: Membership) => roleAllows(project, 'canCreateItems');
export const canAssignItems = (project?: Membership) => roleAllows(project, 'canAssignItems');
export const canCloseItems = (project?: Membership) => roleAllows(project, 'canCloseItems');
export const canManagePermissions = (project?: Membership) => roleAllows(project, 'canManagePermissions');
export function canUpdateAssignedItems(project: Membership | undefined, userId: string | undefined, item?: ItemAccess) {
  return !!project && !!userId && !!item && item.project_id === project.id && item.assignee_id === userId;
}
export function projectPermissions(project?: Membership, userId?: string, item?: ItemAccess) {
  if (item && item.project_id !== project?.id) project = undefined;
  const ownItem = canUpdateAssignedItems(project, userId, item);
  const itemInProject = !!item && !!project && item.project_id === project.id;
  return {
    canViewProject: !!project,
    canViewAllItems: canViewAllItems(project),
    canCreateItems: canCreateItems(project),
    canAssignItems: canAssignItems(project),
    canUpdateAssignedItems: ownItem,
    canUpdateItems: itemInProject && (roleAllows(project, 'canUpdateAllItems') || ownItem),
    canViewItem: itemInProject && (canViewAllItems(project) || ownItem),
    canMarkReadyForReview: ownItem,
    canCloseItems: canCloseItems(project),
    // SRS 4.9.4: only Power Collaborators and Admins reopen Completed items.
    canReopenItems: itemInProject && roleAllows(project, 'canUpdateAllItems'),
    canManagePermissions: canManagePermissions(project),
    canViewMembers: roleAllows(project, 'canViewMembers'),
    canViewDrawings: !!project && (project.my_role !== 'collaborator' || project.access?.can_view_drawings === true),
    // SRS 4.4.1: only Admins upload, rename, or archive drawings (backend Perm.drawing_manage).
    canManageDrawings: canManagePermissions(project) || (!!project && project.my_role === 'power_collaborator' && project.access?.can_upload_drawings === true),
    canPlacePins: canCreateItems(project) && !project?.is_archived,
    canRemovePins: canCreateItems(project) && !project?.is_archived && project?.access?.can_reposition_pins !== false,
    canRepositionPins: canCreateItems(project) && !project?.is_archived && project?.access?.can_reposition_pins !== false,
    canReadReports: !!project && (project.my_role === 'admin' || (project.my_role === 'power_collaborator' && project.access?.can_read_reports === true)),
  };
}
export type ProjectPermission = keyof ReturnType<typeof projectPermissions>;
