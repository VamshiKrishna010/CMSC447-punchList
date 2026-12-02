import { pinSchema } from '../drawings/viewerModel';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/apiClient';
import { useAuth } from '../auth/AuthContext';
import type { ItemStatus, Priority, ProjectRole } from '../../lib/types';

const status = z.enum(['open', 'in_progress', 'completed']);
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
  completed_at: z.iso.datetime().nullable(),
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
export const itemPhotoSchema = z.object({
  id: z.string(),
  media_type: z.enum(['image', 'video']),
  original_name: z.string().nullable(),
  caption: z.string().nullish(),
  uploaded_by: personSchema.nullable().optional(),
  url: z.string(),
});
export const itemDetailSchema = itemSchema.extend({ media: z.array(itemPhotoSchema).default([]) });
const uploadUrlSchema = z.object({
  upload_url: z.string(),
  headers: z.record(z.string(), z.string()),
  key: z.string(),
});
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

export type CreateItemBody = {
  title: string;
  category: (typeof categories)[number];
  description: string | null;
  location?: string | null;
  priority?: Priority;
  due_date?: string | null;
  assignee_id?: string | null; // user id of a project member (BR-06)
  // SRS 4.5.1: item and pin are created together in one request.
  pin?: { drawing_id: string; page_number: number; x: number; y: number } | null;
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
    queryFn: () => api(`/punch-items/${itemId}`, {}, itemDetailSchema),
    refetchInterval: 5_000,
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
    (body: { version: number; assignee_id?: string | null; due_date?: string | null }) =>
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

export function useAttachPhoto(itemId: string) {
  return useItemMutation(itemId, async (file: File) => {
    const route = `/punch-items/${itemId}/media`;
    const upload = await api(
      `${route}/upload-url`,
      {
        method: 'POST',
        body: JSON.stringify({
          file_name: file.name,
          content_type: file.type,
          size_bytes: file.size,
        }),
      },
      uploadUrlSchema,
    );
    const response = await fetch(upload.upload_url, {
      method: 'PUT',
      headers: upload.headers,
      body: file,
    }).catch(() => {
      throw new Error('upload_failed');
    });
    if (!response.ok) throw new Error('upload_failed');
    return api(
      route,
      { method: 'POST', body: JSON.stringify({ key: upload.key, file_name: file.name }) },
      itemPhotoSchema,
    );
  });
}

export function useRemovePhoto(itemId: string) {
  return useItemMutation(itemId, (photoId: string) =>
    api(`/media/${photoId}`, { method: 'DELETE' }),
  );
}

const directoryUserSchema = memberSchema
  .pick({ first_name: true, last_name: true, email: true, is_active: true })
  .extend({ id: z.string() });

export function useMemberDirectory(search: string) {
  const { user } = useAuth();
  const params = new URLSearchParams({ q: search, limit: '50' });
  return useQuery({
    queryKey: ['member-directory', user?.id, search],
    enabled: !!user,
    queryFn: ({ signal }) => api(`/users?${params}`, { signal }, z.array(directoryUserSchema)),
  });
}

function useMembershipMutation<T>(request: (value: T) => Promise<unknown>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: () =>
      Promise.all(
        [
          'members',
          'projects',
          'project-detail',
          'project-activity',
          'items',
          'item',
          'assigned',
          'item-history',
          'drawing-items',
          'pin-item',
        ].map((key) => client.invalidateQueries({ queryKey: [key] })),
      ),
  });
}

export function useAddMember(projectId: string) {
  return useMembershipMutation((body: { user_id: string; role: ProjectRole }) =>
    api(
      `/projects/${projectId}/members`,
      { method: 'POST', body: JSON.stringify(body) },
      memberSchema,
    ),
  );
}

export function useRemoveMember(projectId: string) {
  return useMembershipMutation((memberId: string) =>
    api(`/projects/${projectId}/members/${memberId}`, { method: 'DELETE' }),
  );
}

export function useChangeRole(projectId: string) {
  return useMembershipMutation(({ memberId, role }: { memberId: string; role: ProjectRole }) =>
    api(
      `/projects/${projectId}/members/${memberId}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      },
      memberSchema,
    ),
  );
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
