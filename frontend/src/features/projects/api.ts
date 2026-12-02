import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../lib/apiClient';
import { projectSchema } from '../dashboard/api';
import { useAuth } from '../auth/AuthContext';
import { useProjectAccess } from './useProjectAccess';
import { historySchema } from '../items/api';

export const projectFormSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter a project name.').max(120),
    description: z.string().max(2000).nullable(),
    location: z.string().max(255).nullable(),
    start_date: z.iso.date().nullable().optional(),
    end_date: z.iso.date().nullable().optional(),
    status: z.enum(['planned', 'active', 'on_hold', 'completed']).default('active'),
  })
  .refine((value) => !value.start_date || !value.end_date || value.end_date >= value.start_date, {
    message: 'Expected end date must be on or after the start date.',
    path: ['end_date'],
  });
export type ProjectInput = z.infer<typeof projectFormSchema>;
export const projectDetailSchema = projectSchema.extend({
  companies: z.array(z.object({ id: z.string(), name: z.string(), type: z.string() })),
  created_date: z.iso.datetime(),
});
export function useProjectDetail(projectId: string) {
  const { user } = useAuth();
  const access = useProjectAccess(projectId);
  return useQuery({
    queryKey: ['project-detail', user?.id, projectId, access.project?.my_role],
    enabled: !!access.project,
    queryFn: async () => {
      const detail = await api(`/projects/${projectId}`, {}, projectDetailSchema);
      if (detail.id !== projectId) throw new ApiError(404, 'project_not_found');
      return detail;
    },
    refetchInterval: 30_000,
  });
}
export function useSaveProject(projectId?: string) {
  const { user } = useAuth();
  const access = useProjectAccess(projectId);
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: ProjectInput) => {
      if (
        projectId
          ? !access.permissions.canManagePermissions || access.project?.is_archived
          : !user?.can_create_projects
      )
        throw new ApiError(403, 'forbidden');
      const detail = await api(
        projectId ? `/projects/${projectId}` : '/projects',
        {
          method: projectId ? 'PATCH' : 'POST',
          body: JSON.stringify(projectFormSchema.parse(input)),
        },
        projectDetailSchema,
      );
      if (projectId && detail.id !== projectId) throw new ApiError(422, 'project_mismatch');
      return detail;
    },
    onSuccess: async () => {
      await Promise.all(
        [
          'projects',
          'project-detail',
          'project-activity',
          'assigned',
          'items',
          'drawing-items',
          'drawings',
        ].map((key) => client.invalidateQueries({ queryKey: [key] })),
      );
    },
  });
}
export function useProjectActivity(projectId: string) {
  const { user } = useAuth();
  const access = useProjectAccess(projectId);
  return useQuery({
    queryKey: ['project-activity', user?.id, projectId],
    enabled: access.permissions.canManagePermissions,
    queryFn: () =>
      api(
        `/projects/${projectId}/activity?limit=10`,
        {},
        z.array(
          historySchema.extend({
            punch_item_id: z.string().nullable(),
            item_number: z.number().nullable(),
          }),
        ),
      ),
    refetchInterval: 30_000,
  });
}
