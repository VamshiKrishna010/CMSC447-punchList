import type { ReactNode } from 'react';
import type { ItemAccess, ProjectPermission as Permission } from '../../lib/permissions';
import { useProjectAccess } from './useProjectAccess';

// Unauthorized children are never mounted. This does not authorize API requests.
export function ProjectPermission({
  projectId,
  permission,
  item,
  children,
  fallback = null,
}: {
  projectId: string;
  permission: Permission;
  item?: ItemAccess;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { permissions } = useProjectAccess(projectId, item);
  return permissions[permission] ? children : fallback;
}
