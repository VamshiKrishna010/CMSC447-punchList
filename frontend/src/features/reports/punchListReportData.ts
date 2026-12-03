import { api } from '../../lib/apiClient';
import { toISODate } from '../../lib/dates';
import type { ProjectSummary, PunchItem } from '../../lib/types';
import { commentSchema, itemDetailSchema, itemListSchema } from '../items/api';
import type { ItemMedia } from '../items/api';
import { z } from 'zod';

export type ReportOptions = {
  building: string;
  status: string;
  priority: string;
  assignee: string;
  from: string;
  to: string;
  selected?: ReadonlySet<string>;
  photos: boolean;
  comments: boolean;
};

export type ReportItem = {
  item: PunchItem;
  photos: ItemMedia[];
  comments: z.infer<typeof commentSchema>[];
};

export function reportBuilding(project: ProjectSummary, item: PunchItem) {
  return (
    item.location?.match(/(?:^|[;,])\s*building\s*:\s*([^;,]+)/i)?.[1]?.trim() ||
    project.location ||
    ''
  );
}

export function filterReportItems(
  project: ProjectSummary,
  items: PunchItem[],
  options: ReportOptions,
) {
  return items.filter((item) => {
    const created = toISODate(new Date(item.created_at));
    return (
      item.project_id === project.id &&
      !item.is_voided &&
      (!options.selected || options.selected.has(item.id)) &&
      (!options.building || reportBuilding(project, item) === options.building) &&
      (!options.status ||
        (options.status === 'overdue' ? item.is_overdue : item.status === options.status)) &&
      (!options.priority || item.priority === options.priority) &&
      (!options.assignee ||
        (options.assignee === 'unassigned'
          ? !item.assignee_id
          : item.assignee_id === options.assignee)) &&
      (!options.from || created >= options.from) &&
      (!options.to || created <= options.to)
    );
  });
}

export async function fetchReportItems(projectId: string, signal?: AbortSignal) {
  const items = new Map<string, PunchItem>();
  const limit = 500;
  for (let offset = 0; ; offset += limit) {
    const page = await api(
      `/projects/${projectId}/punch-items?sort=item_number&limit=${limit}&offset=${offset}`,
      { signal },
      itemListSchema,
    );
    for (const item of page.items) {
      if (item.project_id === projectId) items.set(item.id, item);
    }
    if (offset + page.items.length >= page.total || page.items.length < limit)
      return [...items.values()];
  }
}

export function loadReportItem(
  item: PunchItem,
  options: ReportOptions,
  signal?: AbortSignal,
): Promise<ReportItem> {
  return Promise.all([
    options.photos && item.media_count
      ? api(`/punch-items/${item.id}`, { signal }, itemDetailSchema)
      : undefined,
    options.comments && item.comment_count
      ? api(`/punch-items/${item.id}/comments`, { signal }, z.array(commentSchema))
      : [],
  ]).then(([detail, comments]) => {
    if (detail && (detail.id !== item.id || detail.project_id !== item.project_id)) {
      throw new Error('The item details did not match the selected project.');
    }
    return {
      item: detail ?? item,
      photos: detail?.media.filter((photo) => photo.media_type === 'image') ?? [],
      comments,
    };
  });
}
