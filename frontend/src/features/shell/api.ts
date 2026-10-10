import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/apiClient';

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
  return useQuery({
    queryKey: ['notifications'],
    queryFn: () => api('/notifications?limit=20', {}, notificationsSchema),
    refetchInterval: () => (document.visibilityState === 'visible' ? 10_000 : false),
    refetchIntervalInBackground: false,
  });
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
