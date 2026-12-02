import { z } from 'zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../../lib/apiClient';
import { trendPointsSchema } from './workTrends';
import { useAuth } from '../auth/AuthContext';

export const projectSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  start_date: z.iso.date().nullable().optional(),
  end_date: z.iso.date().nullable().optional(),
  location: z.string().nullable(),
  is_archived: z.boolean(),
  status: z.enum(['planned', 'active', 'on_hold', 'completed']).default('active'),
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
    ready_for_review: z.number().int().nonnegative(),
    closed: z.number().int().nonnegative(),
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
  status: z.enum(['open', 'in_progress', 'ready_for_review', 'closed']),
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

// /projects counts are scoped by the server to what the member may see (Collaborators:
// their assigned items), so no client-side recount is needed.
export const useVisibleProjects = useProjects;

const roleSchema = z.enum(['admin', 'power_collaborator', 'collaborator']);
const timestamp = z.iso.datetime({ offset: true });

export const activityEntrySchema = z.object({
  id: z.number().int(),
  action: z.string(),
  actor: z
    .object({ id: z.string(), name: z.string(), company: z.string(), role: roleSchema })
    .nullable(),
  item: z.object({ id: z.string(), number: z.number().int(), title: z.string() }),
  project: z.object({ id: z.string(), name: z.string() }),
  timestamp,
  change: z.record(z.string(), z.unknown()),
});
export type ActivityEntry = z.infer<typeof activityEntrySchema>;

export const attentionItemSchema = assignedSchema.extend({
  is_mine: z.boolean(),
  is_overdue: z.boolean(),
  days_overdue: z.number().int().nonnegative(),
  assignee_name: z.string().nullable(),
});
export type AttentionItem = z.infer<typeof attentionItemSchema>;

const count = z.number().int().nonnegative();
export const dashboardSchema = z.object({
  generated_at: timestamp,
  today: z.iso.date(),
  // Each count equals the total of GET /punch-items with the card's filter (see cardLinks).
  summary: z.object({
    projects: count,
    archived_projects: count,
    open: count,
    assigned_to_me: count,
    my_overdue: count,
    overdue: count,
    due_soon: count,
    completed_this_week: count,
    week_start: z.iso.date(),
  }),
  attention: z.array(attentionItemSchema),
  attention_total: count,
  recent_projects: z.array(projectSchema.extend({ updated_at: timestamp })),
  trends: trendPointsSchema,
  activity: z.array(activityEntrySchema),
});
export type Dashboard = z.infer<typeof dashboardSchema>;

export const DASHBOARD_REFRESH_MS = 5_000; // SRS 7.4.4 / 8.5.1

// One request for the whole page. Polls while the tab is visible and on window focus;
// background refetches keep the previous data on screen, so nothing flickers.
export function useDashboard() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['dashboard', user?.id],
    enabled: !!user,
    queryFn: () => api('/me/dashboard', {}, dashboardSchema),
    refetchInterval: () => (document.visibilityState === 'visible' ? DASHBOARD_REFRESH_MS : false),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
}

// The cross-project item list each card opens; the filters match the summary counts.
export function cardLinks(summary: Dashboard['summary']) {
  return {
    projects: '/projects',
    open: '/items?status=open,in_progress',
    assigned_to_me: '/items?assignee=me&status=open,in_progress',
    overdue: '/items?overdue=true',
    due_soon: '/items?due=soon',
    completed_this_week: `/items?status=closed&completed_from=${summary.week_start}`,
  };
}
