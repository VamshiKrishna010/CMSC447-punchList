import { http, HttpResponse } from 'msw';
import { getMockHistory, getMockItems } from './items';
import { projectsFor } from './data';
import { trendsFor } from './workTrends';
import { daysOverdue, isOverdue, toISODate } from '../lib/dates';
import { dashboardSchema } from '../features/dashboard/api';
import type { ActivityEntry, AttentionItem } from '../features/dashboard/api';
import type { CurrentUser, PunchItem } from '../lib/types';

// Mock-mode mirror of GET /me/dashboard, /me/activity and /punch-items. Same rules as the
// backend: active projects only; Collaborators see only items assigned to them.
type Deps = {
  path: (route: string) => string;
  currentUser: (request: Request) => CurrentUser | undefined;
  error: (status: number, code: string, extra?: object) => Response;
  pause: (name?: string) => Promise<Response | null>;
};

const unfinished = (item: PunchItem) => item.status === 'open' || item.status === 'in_progress';
const today = () => toISODate(new Date());
const tomorrow = () => {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return toISODate(date);
};
const dueSoon = (item: PunchItem) =>
  unfinished(item) && !!item.due_date && item.due_date >= today() && item.due_date <= tomorrow();
function weekStart() {
  const date = new Date();
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return toISODate(date);
}

function activeProjects(userId: string) {
  return projectsFor(userId).filter((project) => !project.is_archived);
}

export function visibleItems(userId: string) {
  const roles = new Map(activeProjects(userId).map((project) => [project.id, project]));
  return getMockItems().filter((item) => {
    const project = roles.get(item.project_id);
    if (!project || item.is_voided) return false;
    return project.my_role !== 'collaborator' || item.assignee_id === userId;
  });
}

// The same filter names as the backend list; the dashboard card links use them.
export function filterVisible(userId: string, query: URLSearchParams) {
  const statuses = query.get('status')?.split(',');
  const text = query.get('q')?.toLowerCase();
  const from = query.get('completed_from');
  return visibleItems(userId)
    .filter((item) => !statuses || statuses.includes(item.status))
    .filter((item) => query.get('assignee') !== 'me' || item.assignee_id === userId)
    .filter((item) => query.get('overdue') !== 'true' || isOverdue(item.due_date, item.status))
    .filter((item) => query.get('due') !== 'soon' || dueSoon(item))
    .filter(
      (item) =>
        !from ||
        (item.status === 'closed' && !!item.completed_at && item.completed_at.slice(0, 10) >= from),
    )
    .filter((item) => !query.get('project_id') || item.project_id === query.get('project_id'))
    .filter(
      (item) =>
        !text ||
        `#${item.item_number} ${item.title} ${item.location ?? ''}`.toLowerCase().includes(text),
    );
}

function activityFor(userId: string): ActivityEntry[] {
  const visible = new Map(visibleItems(userId).map((item) => [item.id, item]));
  const names = new Map(activeProjects(userId).map((project) => [project.id, project.name]));
  return getMockHistory()
    .filter((entry) => visible.has(entry.itemId))
    .sort((a, b) => b.id - a.id)
    .map((entry) => {
      const item = visible.get(entry.itemId)!;
      const changes = (entry.details?.changes ?? {}) as Record<string, unknown[]>;
      const change: Record<string, unknown> =
        changes.status && ['StatusChanged', 'Reopened'].includes(entry.action)
          ? { status_from: changes.status[0], status_to: changes.status[1] }
          : ['Created', 'Assigned'].includes(entry.action) && item.assignee
            ? { assignee_to: item.assignee.name }
            : {};
      return {
        id: entry.id,
        action: entry.action,
        actor: entry.actor,
        item: { id: item.id, number: item.item_number, title: item.title },
        project: { id: item.project_id, name: names.get(item.project_id) ?? '' },
        timestamp: entry.timestamp,
        change,
      };
    });
}

export function dashboardFor(userId: string) {
  const items = visibleItems(userId);
  const projects = activeProjects(userId);
  const names = new Map(projects.map((project) => [project.id, project.name]));
  const count = (query: string) => filterVisible(userId, new URLSearchParams(query)).length;
  const monday = weekStart();
  const attention = items
    .filter((item) => isOverdue(item.due_date, item.status) || dueSoon(item))
    .sort(
      (a, b) =>
        Number(b.assignee_id === userId) - Number(a.assignee_id === userId) ||
        (a.due_date ?? '').localeCompare(b.due_date ?? '') ||
        a.item_number - b.item_number,
    );
  const toAttention = (item: PunchItem): AttentionItem => ({
    id: item.id,
    assignee_id: item.assignee_id,
    project_id: item.project_id,
    project_name: names.get(item.project_id) ?? '',
    item_number: item.item_number,
    title: item.title,
    status: item.status,
    priority: item.priority,
    category: item.category,
    location: item.location,
    due_date: item.due_date,
    drawing: item.drawing,
    is_mine: item.assignee_id === userId,
    is_overdue: isOverdue(item.due_date, item.status),
    days_overdue:
      isOverdue(item.due_date, item.status) && item.due_date ? daysOverdue(item.due_date) : 0,
    assignee_name: item.assignee?.name ?? null,
  });
  return dashboardSchema.parse({
    generated_at: new Date().toISOString(),
    today: today(),
    summary: {
      projects: projects.length,
      archived_projects: projectsFor(userId).length - projects.length,
      open: count('status=open,in_progress'),
      assigned_to_me: count('assignee=me&status=open,in_progress'),
      my_overdue: count('assignee=me&overdue=true'),
      overdue: count('overdue=true'),
      due_soon: count('due=soon'),
      completed_this_week: count(`status=closed&completed_from=${monday}`),
      week_start: monday,
    },
    attention: attention.slice(0, 10).map(toAttention),
    attention_total: attention.length,
    recent_projects: projects.map((project) => {
      const own = items.filter((item) => item.project_id === project.id);
      return {
        ...project,
        counts: {
          open: own.filter((item) => item.status === 'open').length,
          in_progress: own.filter((item) => item.status === 'in_progress').length,
          ready_for_review: own.filter((item) => item.status === 'ready_for_review').length,
          closed: own.filter((item) => item.status === 'closed').length,
          overdue: own.filter((item) => isOverdue(item.due_date, item.status)).length,
          total: own.length,
        },
      };
    }),
    trends: trendsFor(userId),
    activity: activityFor(userId).slice(0, 15),
  });
}

export function dashboardHandlers({ path, currentUser, error, pause }: Deps) {
  return [
    http.get(path('/me/dashboard'), async ({ request }) => {
      const fail = await pause('dashboard');
      if (fail) return fail;
      const user = currentUser(request);
      return user ? HttpResponse.json(dashboardFor(user.id)) : error(401, 'unauthorized');
    }),
    http.get(path('/me/activity'), async ({ request }) => {
      const fail = await pause('activity');
      if (fail) return fail;
      const user = currentUser(request);
      if (!user) return error(401, 'unauthorized');
      const query = new URL(request.url).searchParams;
      const limit = Math.min(100, Math.max(1, Number(query.get('limit') ?? 20)));
      const before = Number(query.get('before_id') ?? Infinity);
      const page = activityFor(user.id).filter((entry) => entry.id < before);
      const entries = page.slice(0, limit);
      return HttpResponse.json({
        entries,
        next_before_id: page.length > limit ? entries.at(-1)!.id : null,
      });
    }),
    http.get(path('/punch-items'), async ({ request }) => {
      const fail = await pause('items');
      if (fail) return fail;
      const user = currentUser(request);
      if (!user) return error(401, 'unauthorized');
      const query = new URL(request.url).searchParams;
      const names = new Map(projectsFor(user.id).map((project) => [project.id, project.name]));
      const list = filterVisible(user.id, query)
        .sort(
          (a, b) =>
            (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') ||
            a.item_number - b.item_number,
        )
        .map((item) => ({ ...item, project_name: names.get(item.project_id) ?? null }));
      const limit = Math.min(500, Math.max(1, Number(query.get('limit') ?? 100)));
      return HttpResponse.json({ items: list.slice(0, limit), total: list.length });
    }),
  ];
}
