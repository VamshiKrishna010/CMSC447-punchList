import { describe, expect, it } from 'vitest';
import { can } from './permissions';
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
  ['item.reopen', true, true, false],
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
