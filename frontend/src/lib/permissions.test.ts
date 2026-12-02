import { describe, expect, it } from 'vitest';
import { can, projectPermissions } from './permissions';
import type { Action } from './permissions';
import type { ProjectRole } from './types';

const cases: [Action, boolean, boolean, boolean][] = [
  ['project.manage', true, false, false],
  ['drawing.manage', true, false, false],
  ['project.view', true, true, true],
  ['item.create', true, true, false],
  ['item.assign', true, true, false],
  ['item.status.any', true, true, false],
  ['item.status.assigned', true, true, true],
  ['item.reopen', true, false, false],
  ['item.media_comment', true, true, true],
  ['markup.create', true, true, false],
  ['item.void', true, false, false],
  ['export.run', true, false, false],
  ['account.manage', true, true, true],
];
const roles: ProjectRole[] = ['admin', 'power_collaborator', 'collaborator'];
describe('SRS Table 4.1', () => {
  for (const [action, ...expected] of cases)
    roles.forEach((role, index) => {
      it(`${role}: ${action}`, () => {
        expect(can(role, action)).toBe(expected[index]);
      });
    });
});

describe('Project and item authorization', () => {
  const membership = (role: ProjectRole) => ({ id: 'P1', my_role: role });
  const own = { project_id: 'P1', assignee_id: 'marcus' };
  it('denies every capability without a verified membership', () => {
    expect(Object.values(projectPermissions(undefined, 'marcus', own))).toEqual(
      expect.arrayContaining([false]),
    );
    expect(
      Object.values(projectPermissions(undefined, 'marcus', own)).every((value) => !value),
    ).toBe(true);
  });
  it('allows only admins to close items and manage permissions', () => {
    for (const role of roles) {
      const permissions = projectPermissions(membership(role), 'marcus', own);
      expect(permissions.canCloseItems).toBe(role === 'admin');
      expect(permissions.canManagePermissions).toBe(role === 'admin');
      expect(permissions.canCreateItems).toBe(role !== 'collaborator');
      expect(permissions.canAssignItems).toBe(role !== 'collaborator');
    }
  });
  it('limits collaborator access and updates to their own assigned work', () => {
    expect(projectPermissions(membership('collaborator'), 'marcus', own)).toMatchObject({
      canViewItem: true,
      canUpdateAssignedItems: true,
      canUpdateItems: true,
      canMarkReadyForReview: true,
      canViewAllItems: false,
    });
    expect(projectPermissions(membership('collaborator'), 'dana', own)).toMatchObject({
      canViewItem: false,
      canUpdateAssignedItems: false,
      canUpdateItems: false,
      canMarkReadyForReview: false,
    });
    expect(
      projectPermissions(membership('collaborator'), 'marcus', { project_id: 'P1' }).canUpdateItems,
    ).toBe(false);
  });
  it('denies cross-project items even to an admin on another project', () => {
    expect(
      Object.values(
        projectPermissions(membership('admin'), 'marcus', { ...own, project_id: 'P2' }),
      ).every((value) => !value),
    ).toBe(true);
  });
  it('requires explicit conditional read grants', () => {
    expect(projectPermissions(membership('collaborator')).canViewDrawings).toBe(false);
    expect(
      projectPermissions({ ...membership('collaborator'), access: { can_view_drawings: true } })
        .canViewDrawings,
    ).toBe(true);
    expect(projectPermissions(membership('power_collaborator')).canReadReports).toBe(false);
    expect(
      projectPermissions({
        ...membership('power_collaborator'),
        access: { can_read_reports: true },
      }).canReadReports,
    ).toBe(true);
    expect(
      projectPermissions({ ...membership('collaborator'), access: { can_read_reports: true } })
        .canReadReports,
    ).toBe(false);
  });
});
