import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../lib/apiClient';
import { useAuth } from '../auth/AuthContext';
import { useProjectAccess } from '../projects/useProjectAccess';
import { itemSchema, itemListSchema, personSchema } from '../items/api';
import { drawingSchema } from './api';
import { pinSchema } from './viewerModel';
import type { Point } from './viewerModel';
import type { ProjectSummary } from '../../lib/types';

export const drawingDetailSchema = drawingSchema.extend({
  file_url: z.string(),
  pins: z.array(pinSchema),
  content_type: z.string().optional(),
});
export type DrawingDetail = z.infer<typeof drawingDetailSchema>;

// Shared with project overviews: identical membership, ownership and pagination.
export function useProjectWork(project: ProjectSummary, enabled = true) {
  const { user } = useAuth();
  const access = useProjectAccess(project.id);
  return useQuery({
    queryKey: ['drawing-items', user?.id, project.id, project.my_role],
    enabled: !!user && access.permissions.canViewProject && enabled,
    queryFn: async () => {
      const items: z.infer<typeof itemSchema>[] = [];
      for (let offset = 0; ; offset += 500) {
        const params = new URLSearchParams({ limit: '500', offset: String(offset) });
        if (!access.permissions.canViewAllItems) params.set('assignee_id', user!.id);
        const result = await api(
          `/projects/${project.id}/punch-items?${params}`,
          {},
          itemListSchema,
        );
        items.push(
          ...result.items.filter(
            (item) =>
              item.project_id === project.id &&
              !item.is_voided &&
              (access.permissions.canViewAllItems || item.assignee_id === user?.id),
          ),
        );
        if (offset + result.items.length >= result.total) break;
        if (!result.items.length || offset >= 100_000)
          throw new ApiError(422, 'incomplete_item_list');
      }
      return items;
    },
    refetchInterval: 5_000,
  });
}

export function useDrawingItems(project: ProjectSummary) {
  const access = useProjectAccess(project.id);
  return useProjectWork(project, access.permissions.canViewDrawings);
}

export function useDrawing(projectId: string, drawingId: string) {
  const { user } = useAuth();
  const access = useProjectAccess(projectId);
  return useQuery({
    queryKey: ['drawing', user?.id, projectId, drawingId],
    enabled: !!user && access.permissions.canViewDrawings,
    queryFn: async () => {
      const drawing = await api(`/drawings/${drawingId}`, {}, drawingDetailSchema);
      if (drawing.project_id !== projectId || drawing.id !== drawingId)
        throw new ApiError(404, 'drawing_not_found');
      return drawing;
    },
    refetchInterval: 5_000,
  });
}

export function useMovePin(projectId: string) {
  const access = useProjectAccess(projectId);
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ pinId, point, page }: { pinId: string; point: Point; page: number }) => {
      if (!access.permissions.canRepositionPins || access.project?.is_archived)
        throw new ApiError(403, 'forbidden');
      const body = z
        .object({
          x: z.number().min(0).max(1),
          y: z.number().min(0).max(1),
          page_number: z.number().int().positive(),
        })
        .parse({ ...point, page_number: page });
      return api(`/pins/${pinId}`, { method: 'PATCH', body: JSON.stringify(body) }, pinSchema);
    },
    onSuccess: () =>
      Promise.all(
        [
          ['drawing'],
          ['drawings'],
          ['item'],
          ['items'],
          ['drawing-items'],
          ['item-history'],
          ['pin-item'],
          ['projects'],
          ['assigned'],
        ].map((queryKey) => client.invalidateQueries({ queryKey })),
      ),
  });
}

export function useLinkPin(projectId: string, drawingId: string) {
  const access = useProjectAccess(projectId);
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: {
      punch_item_id: string;
      page_number: number;
      x: number;
      y: number;
    }) => {
      if (!access.permissions.canPlacePins) throw new ApiError(403, 'forbidden');
      return api(
        `/drawings/${drawingId}/pins`,
        { method: 'POST', body: JSON.stringify(body) },
        pinSchema,
      );
    },
    onSuccess: () =>
      Promise.all(
        [
          'drawing',
          'drawings',
          'item',
          'items',
          'drawing-items',
          'pin-item',
          'item-history',
          'projects',
          'assigned',
        ].map((key) => client.invalidateQueries({ queryKey: [key] })),
      ),
  });
}

export function useRemovePin(projectId: string) {
  const access = useProjectAccess(projectId);
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (pinId: string) => {
      if (!access.permissions.canRemovePins) throw new ApiError(403, 'forbidden');
      return api(`/pins/${pinId}`, { method: 'DELETE' });
    },
    onSuccess: () =>
      Promise.all(
        [
          'drawing',
          'drawings',
          'item',
          'items',
          'drawing-items',
          'pin-item',
          'item-history',
          'projects',
          'assigned',
        ].map((key) => client.invalidateQueries({ queryKey: [key] })),
      ),
  });
}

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
export function usePinItemDetail(project: ProjectSummary, itemId: string) {
  const { user } = useAuth();
  const access = useProjectAccess(project.id);
  return useQuery({
    queryKey: ['pin-item', user?.id, project.id, itemId],
    enabled: access.permissions.canViewDrawings,
    queryFn: async () => {
      const item = await api(
        `/punch-items/${itemId}`,
        {},
        itemSchema.extend({ media: z.array(mediaSchema).default([]) }),
      );
      if (
        item.project_id !== project.id ||
        (!access.permissions.canViewAllItems && item.assignee_id !== user?.id)
      )
        throw new ApiError(404, 'item_not_found');
      return item;
    },
    refetchInterval: 5_000,
  });
}
