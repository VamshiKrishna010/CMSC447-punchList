import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/apiClient';
import { useAuth } from '../auth/AuthContext';
import { useAssigned, useProjects } from '../dashboard/api';
import { canViewAllItems } from '../../lib/permissions';

export const notificationSchema = z.object({
  id: z.string(),
  type: z.enum([
    'assigned',
    'reassigned',
    'status_changed',
    'commented',
    'mentioned',
    'due_soon',
    'overdue',
    'export_ready',
  ]),
  is_read: z.boolean(),
  created_at: z.iso.datetime(),
  message: z.string(),
  project_id: z.string().nullable(),
  punch_item_id: z.string().nullable(),
});
export const notificationsSchema = z.object({
  items: z.array(notificationSchema),
  unread_count: z.number().int().nonnegative(),
});
export function useNotifications() {
  const { user } = useAuth();
  const projects = useProjects();
  const assigned = useAssigned();
  const membershipKey = projects.isSuccess
    ? projects.data
        .map((project) => `${project.id}:${project.my_role}`)
        .sort()
        .join(',')
    : '';
  const assignmentKey = (assigned.data ?? [])
    .map((item) => `${item.project_id}:${item.id}`)
    .sort()
    .join(',');
  const query = useQuery({
    queryKey: ['notifications', user?.id, membershipKey, assignmentKey],
    enabled: !!user && projects.isSuccess && assigned.isSuccess,
    queryFn: async () => {
      const response = await api('/notifications?limit=20', {}, notificationsSchema);
      const items = response.items.filter((notification) => {
        if (!notification.project_id) return !notification.punch_item_id; // Account notifications are user-scoped by this endpoint.
        const project = projects.data?.find(
          (candidate) => candidate.id === notification.project_id,
        );
        if (!project) return false;
        return (
          !notification.punch_item_id ||
          canViewAllItems(project) ||
          assigned.data?.some(
            (item) => item.project_id === project.id && item.id === notification.punch_item_id,
          )
        );
      });
      const rejectedUnread = response.items.filter(
        (item) => !item.is_read && !items.includes(item),
      ).length;
      return { items, unread_count: Math.max(0, response.unread_count - rejectedUnread) };
    },
    refetchInterval: () => (document.visibilityState === 'visible' ? 10_000 : false),
    refetchIntervalInBackground: false,
  });
  return {
    ...query,
    data: projects.isSuccess && assigned.isSuccess ? query.data : undefined,
    isPending:
      projects.isPending ||
      assigned.isPending ||
      (projects.isSuccess && assigned.isSuccess && query.isPending),
    isError: projects.isError || assigned.isError || query.isError,
    refetch: async () => {
      await projects.refetch();
      await assigned.refetch();
      return query.refetch();
    },
  };
}
export function useReadNotification() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<void>(`/notifications/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_read: true }),
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['notifications'] }),
  });
}
export function useReadAll() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/notifications/read-all', { method: 'POST' }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['notifications'] }),
  });
}
