import { useAuth } from '../auth/AuthContext';
import { useProjects } from '../dashboard/api';
import { projectPermissions } from '../../lib/permissions';
import type { ItemAccess } from '../../lib/permissions';

export function useProjectAccess(projectId?: string, item?: ItemAccess) {
  const { user } = useAuth();
  const query = useProjects();
  // Do not reuse stale authorization after a failed membership refresh.
  const project =
    user && query.isSuccess
      ? query.data.find((candidate) => candidate.id === projectId)
      : undefined;
  return {
    project,
    permissions: projectPermissions(project, user?.id, item),
    isPending: query.isPending,
    isError: query.isError,
    refetch: query.refetch,
  };
}
