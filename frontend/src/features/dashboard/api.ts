import { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/apiClient';
import { workTrendsSchema } from './workTrends';
import { useAuth } from '../auth/AuthContext';
import { canViewAllItems } from '../../lib/permissions';
import { isOverdue } from '../../lib/dates';

export const projectSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  start_date: z.iso.date().nullable().optional(),
  end_date: z.iso.date().nullable().optional(),
  location: z.string().nullable(),
  is_archived: z.boolean(),
  my_role: z.enum(['admin', 'power_collaborator', 'collaborator']),
  access: z
    .object({
      can_view_drawings: z.boolean().optional(),
      can_read_reports: z.boolean().optional(),
      can_upload_drawings: z.boolean().optional(),
      can_reposition_pins: z.boolean().optional(),
    })
    .optional(),
  counts: z.object({
    open: z.number().int().nonnegative(),
    in_progress: z.number().int().nonnegative(),
    completed: z.number().int().nonnegative(),
    overdue: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
  }),
  thumbnail_url: z.string().nullable(),
  updated_at: z.iso.datetime(),
});
export const assignedSchema = z.object({
  id: z.string(),
  assignee_id: z.string().nullable().optional(),
  project_id: z.string(),
  project_name: z.string(),
  item_number: z.number().int(),
  title: z.string(),
  status: z.enum(['open', 'in_progress', 'completed']),
  priority: z.enum(['low', 'medium', 'high', 'critical']),
  category: z.enum([
    'architectural',
    'structural',
    'mechanical_hvac',
    'electrical',
    'plumbing',
    'fire_protection',
    'finishes',
    'furniture_equipment',
    'site',
    'other',
  ]),
  location: z.string().nullable(),
  due_date: z.iso.date().nullable(),
  drawing: z.object({ id: z.string(), name: z.string() }).nullable(),
});
export const useProjects = () => {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['projects', user?.id],
    enabled: !!user,
    queryFn: () => api('/projects', {}, z.array(projectSchema)),
    refetchInterval: 30_000,
  });
};
export const useAssigned = () => {
  const { user } = useAuth();
  const projects = useProjects();
  const membershipIds = (projects.isSuccess ? projects.data : [])
    .map((project) => project.id)
    .sort();
  const query = useQuery({
    queryKey: ['assigned', user?.id, membershipIds.join(',')],
    enabled: !!user && projects.isSuccess,
    queryFn: async () => {
      const items = await api(
        '/me/punch-items?status=open,in_progress',
        {},
        z.array(assignedSchema),
      );
      // /me/punch-items is the existing own-assignment endpoint. Older responses
      // omit assignee_id; only this endpoint may supply that documented default.
      return items
        .filter(
          (item) =>
            membershipIds.includes(item.project_id) &&
            (item.assignee_id === undefined || item.assignee_id === user?.id),
        )
        .map((item) => ({
          ...item,
          assignee_id: item.assignee_id === undefined ? user!.id : item.assignee_id,
        }));
    },
    refetchInterval: 30_000,
  });
  return {
    ...query,
    data: projects.isSuccess ? query.data : undefined,
    isPending: projects.isPending || (projects.isSuccess && query.isPending),
    isError: projects.isError || query.isError,
    isSuccess: projects.isSuccess && query.isSuccess,
    refetch: async () => {
      await projects.refetch();
      return query.refetch();
    },
  };
};

export const useWorkTrends = () => {
  const { user } = useAuth();
  const projects = useProjects();
  const membershipKey = projects.isSuccess
    ? projects.data
        .map((project) => project.id)
        .sort()
        .join(',')
    : '';
  const query = useQuery({
    queryKey: ['work-trends', user?.id, membershipKey, 14],
    enabled: !!user && projects.isSuccess,
    queryFn: () => api('/me/work-trends?days=14', {}, workTrendsSchema),
    refetchInterval: 30_000,
  });
  return {
    ...query,
    data: projects.isSuccess ? query.data : undefined,
    isPending: projects.isPending || (projects.isSuccess && query.isPending),
    isError: projects.isError || query.isError,
    refetch: async () => {
      await projects.refetch();
      return query.refetch();
    },
  };
};

// The membership response identifies projects; it does not expand a collaborator's
// item visibility. Until permitted-item reads exist, summaries use own assignments.
export function useVisibleProjects() {
  const projects = useProjects();
  const assigned = useAssigned();
  const ready = projects.isSuccess && assigned.isSuccess;
  const data = ready
    ? projects.data.map((project) => {
        if (canViewAllItems(project)) return project;
        const items = (assigned.data ?? []).filter((item) => item.project_id === project.id);
        return {
          ...project,
          counts: {
            open: items.filter((item) => item.status === 'open').length,
            in_progress: items.filter((item) => item.status === 'in_progress').length,
            completed: items.filter((item) => item.status === 'completed').length,
            overdue: items.filter((item) => isOverdue(item.due_date, item.status)).length,
            total: items.length,
          },
        };
      })
    : [];
  return {
    ...projects,
    data,
    isSuccess: ready,
    isPending: projects.isPending || assigned.isPending,
    isError: projects.isError || assigned.isError,
    refetch: async () => {
      await projects.refetch();
      return assigned.refetch();
    },
  };
}
