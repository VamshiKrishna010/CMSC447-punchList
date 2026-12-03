import { pinSchema } from '../drawings/viewerModel';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/apiClient';
import { useAuth } from '../auth/AuthContext';
import type { ItemStatus, Priority, ProjectRole } from '../../lib/types';

const status = z.enum(['open', 'in_progress', 'ready_for_review', 'closed']);
const role = z.enum(['admin', 'power_collaborator', 'collaborator']);
export const categories = [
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
] as const;

export const personSchema = z.object({
  id: z.string(),
  member_id: z.string(),
  name: z.string(),
  company: z.string(),
  role,
});
export const itemSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  item_number: z.number().int(),
  title: z.string(),
  description: z.string().nullable(),
  category: z.enum(categories),
  location: z.string().nullable(),
  status,
  priority: z.enum(['low', 'medium', 'high', 'critical']),
  due_date: z.iso.date().nullable(),
  is_overdue: z.boolean(),
  assignee_id: z.string().nullable(),
  assignee: personSchema.nullable(),
  created_by: personSchema,
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
  submitted_at: z.iso.datetime().nullable().optional(),
  completed_at: z.iso.datetime().nullable(),
  closed_by: personSchema.nullable().optional(),
  version: z.number().int(),
  is_voided: z.boolean(),
  void_reason: z.string().nullable(),
  pin: pinSchema
    .pick({ id: true, drawing_id: true, page_number: true, x: true, y: true })
    .nullable()
    .optional(),
  drawing: z.object({ id: z.string(), name: z.string() }).nullable(),
  media_count: z.number().int(),
  comment_count: z.number().int(),
});
export const itemListSchema = z.object({ items: z.array(itemSchema), total: z.number().int() });
export const mediaSchema = z.object({
  id: z.string(),
  media_type: z.string(),
  content_type: z.string(),
  url: z.string(),
  original_name: z.string().nullable(),
  file_size_bytes: z.number(),
  upload_date: z.string(),
  uploaded_by: personSchema,
});
export type ItemMedia = z.infer<typeof mediaSchema>;
export const itemDetailSchema = itemSchema.extend({ media: z.array(mediaSchema).default([]) });
export const commentSchema = z.object({
  id: z.string(),
  author: personSchema,
  body: z.string(),
  created_at: z.iso.datetime(),
  is_edited: z.boolean(),
});
export const historySchema = z.object({
  id: z.number().int(),
  action: z.string(),
  actor: personSchema.nullable(),
  timestamp: z.iso.datetime(),
  details: z.record(z.string(), z.unknown()).nullable(),
});
export const memberSchema = z.object({
  id: z.string(),
  user_id: z.string(),
  first_name: z.string(),
  last_name: z.string(),
  email: z.string(),
  company: z.object({ id: z.string(), name: z.string(), type: z.string() }),
  role,
  is_active: z.boolean(),
  invitation_pending: z.boolean(),
});
export const exportSchema = z.object({
  id: z.string(),
  kind: z.enum(['drawing_pdf', 'summary', 'assignee_overdue']),
  format: z.enum(['pdf', 'csv']),
  status: z.enum(['queued', 'running', 'ready', 'failed']),
  item_count: z.number().int(),
  created_at: z.iso.datetime(),
  download_url: z.string().nullable(),
  file_name: z.string().nullable(),
  error: z.string().nullable(),
});
export type ExportJob = z.infer<typeof exportSchema>;
export type ItemHistoryEntry = z.infer<typeof historySchema>;

export type ItemFilters = {
  status?: string;
  category?: string;
  priority?: string;
  q?: string;
  overdue?: boolean;
  sort?: string;
};

export function useProjectItems(projectId: string, filters: ItemFilters) {
  const { user } = useAuth();
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== '' && value !== false) params.set(key, String(value));
  });
  return useQuery({
    queryKey: ['items', user?.id, projectId, params.toString()],
    enabled: !!user,
    queryFn: () => api(`/projects/${projectId}/punch-items?${params}`, {}, itemListSchema),
    refetchInterval: 5_000, // SRS 8.5.1: changes visible to other users within 5 seconds
  });
}

// GET /punch-items: items across every active project I belong to, with the same
// visibility as each project's list. The dashboard cards link here with matching filters.
export const visibleItemListSchema = z.object({
  items: z.array(itemSchema.extend({ project_name: z.string().nullable().optional() })),
  total: z.number().int(),
});
export const VISIBLE_ITEM_FILTERS = [
  'status',
  'category',
  'priority',
  'assignee',
  'overdue',
  'due',
  'completed_from',
  'q',
  'sort',
] as const;

export function useVisibleItems(search: URLSearchParams) {
  const { user } = useAuth();
  const params = new URLSearchParams();
  for (const key of VISIBLE_ITEM_FILTERS) {
    const value = search.get(key);
    if (value) params.set(key, value);
  }
  params.set('limit', '200');
  return useQuery({
    queryKey: ['visible-items', user?.id, params.toString()],
    enabled: !!user,
    queryFn: () => api(`/punch-items?${params}`, {}, visibleItemListSchema),
    refetchInterval: 5_000,
  });
}

export type CreateItemBody = {
  title: string;
  category: (typeof categories)[number];
  description: string | null;
  location?: string | null;
  priority?: Priority;
  due_date?: string | null;
  assignee_id?: string | null; // user id of a project member (BR-06)
  // SRS 4.5.1 / BR-01: every item is created together with its one pin.
  pin: { drawing_id: string; page_number: number; x: number; y: number };
};

export function useCreateItem(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateItemBody) =>
      api(
        `/projects/${projectId}/punch-items`,
        { method: 'POST', body: JSON.stringify(body) },
        itemSchema,
      ),
    onSuccess: () =>
      Promise.all(
        ['items', 'drawing-items', 'drawing', 'drawings', 'pin-item', 'assigned', 'projects'].map(
          (key) => client.invalidateQueries({ queryKey: [key] }),
        ),
      ),
  });
}

export function useItem(itemId: string | undefined, enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['item', user?.id, itemId],
    enabled: !!user && !!itemId && enabled,
    queryFn: () => api(`/punch-items/${itemId}`, {}, itemSchema),
    refetchInterval: 5_000,
  });
}

// SRS 4.6.3: media comes with the item detail (ItemDetailOut.media), oldest first.
export function useItemMedia(itemId: string, enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['item-media', user?.id, itemId],
    enabled: !!user && enabled,
    queryFn: async () =>
      (
        await api(
          `/punch-items/${itemId}`,
          {},
          itemSchema.extend({ media: z.array(mediaSchema).default([]) }),
        )
      ).media,
    refetchInterval: 5_000,
  });
}

export const MEDIA_QUERY_KEYS = [
  'item-media',
  'item',
  'items',
  'pin-item',
  'item-history',
  'drawing-items',
  'assigned',
];

// SRS 4.6.5: the uploader or an Admin removes media; the backend logs MediaRemoved.
export function useRemoveMedia() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (mediaId: string) => api(`/media/${mediaId}`, { method: 'DELETE' }),
    onSettled: () =>
      Promise.all(MEDIA_QUERY_KEYS.map((key) => client.invalidateQueries({ queryKey: [key] }))),
  });
}

export function useItemComments(itemId: string, enabled = true) {
  return useQuery({
    queryKey: ['item-comments', itemId],
    enabled,
    queryFn: () => api(`/punch-items/${itemId}/comments`, {}, z.array(commentSchema)),
    refetchInterval: 10_000,
  });
}

export function useItemHistory(itemId: string, enabled = true) {
  return useQuery({
    queryKey: ['item-history', itemId],
    enabled,
    queryFn: () => api(`/punch-items/${itemId}/history`, {}, z.array(historySchema)),
  });
}

export function useMembers(projectId: string, enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['members', user?.id, projectId],
    enabled: !!user && enabled,
    queryFn: () => api(`/projects/${projectId}/members`, {}, z.array(memberSchema)),
  });
}

function useItemMutation<T>(itemId: string, request: (body: T) => Promise<unknown>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSettled: () =>
      Promise.all(
        [
          ['item'],
          ['items'],
          ['item-comments', itemId],
          ['item-history', itemId],
          ['assigned'],
          ['projects'],
          ['drawing-items'],
          ['drawing'],
          ['pin-item'],
        ].map((queryKey) => client.invalidateQueries({ queryKey })),
      ),
  });
}

export function useChangeStatus(itemId: string) {
  return useItemMutation(
    itemId,
    (body: { version: number; status: ItemStatus; reason?: string; note?: string }) =>
      api(
        `/punch-items/${itemId}/status`,
        { method: 'PATCH', body: JSON.stringify(body) },
        itemSchema,
      ),
  );
}

export function useUpdateItem(itemId: string) {
  return useItemMutation(
    itemId,
    (body: {
      version: number;
      title?: string;
      category?: (typeof categories)[number];
      description?: string | null;
      location?: string | null;
      priority?: Priority;
      assignee_id?: string | null;
      due_date?: string | null;
    }) =>
      api(`/punch-items/${itemId}`, { method: 'PATCH', body: JSON.stringify(body) }, itemSchema),
  );
}

export function useAddComment(itemId: string) {
  return useItemMutation(itemId, (body: { body: string }) =>
    api(
      `/punch-items/${itemId}/comments`,
      { method: 'POST', body: JSON.stringify(body) },
      commentSchema,
    ),
  );
}

export function useChangeRole(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ memberId, role }: { memberId: string; role: ProjectRole }) =>
      api(`/projects/${projectId}/members/${memberId}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      }),
    onSettled: () => client.invalidateQueries({ queryKey: ['members'] }),
  });
}

const directoryUserSchema = z.object({
  id: z.string(),
  first_name: z.string(),
  last_name: z.string(),
  email: z.string(),
  company: z.object({ id: z.string(), name: z.string(), type: z.string() }),
  is_active: z.boolean(),
});
export function useUserDirectory(query: string, enabled: boolean) {
  return useQuery({
    queryKey: ['user-directory', query],
    enabled,
    queryFn: () => api(`/users?q=${encodeURIComponent(query)}`, {}, z.array(directoryUserSchema)),
  });
}
export function useAddMember(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { user_id: string; role: ProjectRole }) =>
      api(
        `/projects/${projectId}/members`,
        { method: 'POST', body: JSON.stringify(body) },
        memberSchema,
      ),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['members'] }),
        client.invalidateQueries({ queryKey: ['projects'] }),
      ]),
  });
}
export function useRemoveMember(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (memberId: string) =>
      api(`/projects/${projectId}/members/${memberId}`, { method: 'DELETE' }),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['members'] }),
        client.invalidateQueries({ queryKey: ['projects'] }),
        client.invalidateQueries({ queryKey: ['items'] }),
      ]),
  });
}

export function useExports(projectId: string) {
  return useQuery({
    queryKey: ['exports', projectId],
    queryFn: () => api(`/projects/${projectId}/exports`, {}, z.array(exportSchema)),
    // Poll while a background job is still running (SRS 4.14.5).
    refetchInterval: (query) =>
      query.state.data?.some((job) => job.status === 'queued' || job.status === 'running')
        ? 2_000
        : false,
  });
}

export function useStartExport(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { kind: ExportJob['kind']; format: ExportJob['format'] }) =>
      api(
        `/projects/${projectId}/exports`,
        { method: 'POST', body: JSON.stringify(body) },
        exportSchema,
      ),
    onSettled: () => client.invalidateQueries({ queryKey: ['exports', projectId] }),
  });
}
