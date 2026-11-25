import { http, HttpResponse } from 'msw';
import { assignedFor, projectsFor, users } from './data';
import type { CurrentUser, ItemStatus, Person, ProjectRole, PunchItem } from '../lib/types';
import { isOverdue, toISODate } from '../lib/dates';
import type { Category, Priority } from '../lib/types';

// Demo-only item, member, comment, history, and export state for mock mode.
// The real rules live in the backend; these handlers mirror its main responses.
type Deps = {
  path: (route: string) => string;
  currentUser: (request: Request) => CurrentUser | undefined;
  error: (status: number, code: string, extra?: object) => Response;
  pause: (name?: string) => Promise<Response | null>;
};
type Comment = { id: string; author: Person; body: string; created_at: string; is_edited: boolean };
type HistoryEntry = {
  id: number;
  action: string;
  actor: Person | null;
  timestamp: string;
  details: Record<string, unknown> | null;
};

let items = new Map<string, PunchItem>();
let comments = new Map<string, Comment[]>();
let history = new Map<string, HistoryEntry[]>();
let exports: Record<string, unknown>[] = [];
let sequence = 0;

const roleOf = (userId: string, projectId: string): ProjectRole | undefined =>
  projectsFor(userId).find((project) => project.id === projectId)?.my_role;

function person(userId: string, projectId: string): Person {
  const user = users.find((candidate) => candidate.id === userId)!;
  return {
    id: user.id,
    member_id: `${projectId}-${user.id}`,
    name: `${user.first_name} ${user.last_name}`,
    company: user.company.name,
    role: roleOf(userId, projectId) ?? 'collaborator',
  };
}

function seed() {
  items = new Map();
  comments = new Map();
  history = new Map();
  exports = [];
  for (const userId of ['dana', 'marcus']) {
    for (const assigned of assignedFor(userId)) {
      const creatorId = roleOf('dana', assigned.project_id) === 'admin' ? 'dana' : 'priya';
      const item: PunchItem = {
        ...assigned,
        pin: assigned.drawing
          ? {
              id: `pin-${assigned.id}`,
              drawing_id: assigned.drawing.id,
              page_number: (assigned.item_number % 2) + 1,
              x: 0.2 + (assigned.item_number % 4) * 0.18,
              y: 0.3 + (assigned.item_number % 2) * 0.3,
            }
          : null,
        assignee_id: userId,
        description: `Observed during the walkthrough in ${assigned.location}.`,
        is_overdue: isOverdue(assigned.due_date, assigned.status),
        assignee: person(userId, assigned.project_id),
        created_by: person(creatorId, assigned.project_id),
        created_at: new Date(Date.now() - 5 * 86_400_000).toISOString(),
        updated_at: new Date().toISOString(),
        completed_at: null,
        version: 1,
        is_voided: false,
        void_reason: null,
        media_count: 0,
        comment_count: 0,
      };
      items.set(item.id, item);
      history.set(item.id, [
        {
          id: ++sequence,
          action: 'Created',
          actor: item.created_by,
          timestamp: item.created_at,
          details: null,
        },
      ]);
    }
  }
  try {
    for (const item of JSON.parse(sessionStorage.getItem('punchlist-demo-created-items') ?? '[]'))
      items.set(item.id, item);
  } catch {
    /* development storage */
  }
}
seed();
export const resetItemState = seed;
export function getMockItems() {
  for (const item of items.values()) {
    try {
      const saved = JSON.parse(
        sessionStorage.getItem(`punchlist-demo-pin-link:${item.id}`) ?? 'null',
      );
      if (saved) {
        item.pin = saved.pin;
        item.drawing = saved.drawing;
      }
    } catch {
      /* development storage */
    }
  }
  return [...items.values()];
}
export function getMockHistory() {
  return [...history.entries()].flatMap(([itemId, entries]) =>
    entries.map((entry) => ({ ...entry, itemId })),
  );
}
export function persistMockItemPin(
  item: PunchItem,
  pin: PunchItem['pin'],
  drawing: PunchItem['drawing'],
) {
  sessionStorage.setItem(`punchlist-demo-pin-link:${item.id}`, JSON.stringify({ pin, drawing }));
  sessionStorage.removeItem(`punchlist-demo-pin:${item.id}`);
  item.pin = pin;
  item.drawing = drawing;
  item.version++;
  item.updated_at = new Date().toISOString();
}

// Registered by mocks/drawings.ts, which already imports this module (avoids a cycle).
type MockDrawing = {
  id: string;
  name: string;
  project_id: string;
  page_count: number;
  is_archived: boolean;
};
let drawingLookup: (id: string) => MockDrawing | undefined = () => undefined;
export function setMockDrawingLookup(lookup: typeof drawingLookup) {
  drawingLookup = lookup;
}

const FORWARD: [ItemStatus, ItemStatus][] = [
  ['open', 'in_progress'],
  ['in_progress', 'completed'],
  ['open', 'completed'],
];

export function itemHandlers({ path, currentUser, error, pause }: Deps) {
  const context = (request: Request, projectId: string) => {
    const user = currentUser(request);
    const role = user && roleOf(user.id, projectId);
    return { user, role };
  };
  const itemContext = (request: Request, itemId: string) => {
    const item = getMockItems().find((item) => item.id === itemId);
    const scope = item ? context(request, item.project_id) : undefined;
    if (scope?.role === 'collaborator' && item?.assignee_id !== scope.user?.id)
      return { item: undefined, user: scope.user, role: scope.role };
    return {
      item,
      ...(item ? context(request, item.project_id) : { user: undefined, role: undefined }),
    };
  };
  const log = (
    item: PunchItem,
    action: string,
    actor: Person,
    details: Record<string, unknown> | null,
  ) =>
    history
      .get(item.id)!
      .unshift({ id: ++sequence, action, actor, timestamp: new Date().toISOString(), details });

  return [
    http.post(path('/projects/:projectId/punch-items'), async ({ request, params }) => {
      const fail = await pause('item-create');
      if (fail) return fail;
      const projectId = String(params.projectId);
      const { user, role } = context(request, projectId);
      if (!user || !role) return error(404, 'not_found');
      if (
        role === 'collaborator' ||
        projectsFor(user.id).find((p) => p.id === projectId)?.is_archived
      )
        return error(403, 'forbidden');
      // Mirrors ItemCreateIn and services/items.py create_item: the item and its required pin (BR-01).
      const body = (await request.json()) as {
        title?: string;
        category?: Category;
        description?: string | null;
        location?: string | null;
        priority?: Priority;
        due_date?: string | null;
        assignee_id?: string | null;
        pin?: { drawing_id: string; page_number?: number; x: number; y: number } | null;
      };
      if (!body.pin)
        return error(422, 'validation', {
          message: 'Check the highlighted fields.',
          errors: [{ loc: ['body', 'pin'], msg: 'Field required', type: 'missing' }],
        });
      const title = body.title?.trim() ?? '';
      if (
        !title ||
        title.length > 100 ||
        !body.category ||
        (body.description?.length ?? 0) > 2000 ||
        (body.location?.length ?? 0) > 120
      )
        return error(422, 'validation');
      const pin = body.pin;
      const drawing = drawingLookup(pin.drawing_id);
      const page = pin.page_number ?? 1;
      if (!drawing || drawing.project_id !== projectId) return error(422, 'validation');
      if (drawing.is_archived) return error(409, 'drawing_archived');
      if (
        page < 1 ||
        page > drawing.page_count ||
        ![pin.x, pin.y].every((value) => value >= 0 && value <= 1)
      )
        return error(422, 'validation');
      if (body.due_date && body.due_date < toISODate(new Date()))
        return error(422, 'due_date_past');
      if (body.assignee_id && !roleOf(body.assignee_id, projectId))
        return error(422, 'assignee_not_member');
      const due = body.due_date ?? null;
      const item: PunchItem = {
        id: crypto.randomUUID(),
        project_id: projectId,
        item_number:
          Math.max(
            0,
            ...getMockItems()
              .filter((i) => i.project_id === projectId)
              .map((i) => i.item_number),
          ) + 1,
        title,
        category: body.category,
        description: body.description?.trim() || null,
        location: body.location?.trim() || null,
        status: 'open',
        priority: body.priority ?? 'medium',
        due_date: due,
        is_overdue: isOverdue(due, 'open'),
        assignee_id: body.assignee_id ?? null,
        assignee: body.assignee_id ? person(body.assignee_id, projectId) : null,
        created_by: person(user.id, projectId),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        completed_at: null,
        version: 1,
        is_voided: false,
        void_reason: null,
        pin: {
          id: crypto.randomUUID(),
          drawing_id: drawing.id,
          page_number: page,
          x: pin.x,
          y: pin.y,
        },
        drawing: { id: drawing.id, name: drawing.name },
        media_count: 0,
        comment_count: 0,
      };
      const saved = JSON.parse(sessionStorage.getItem('punchlist-demo-created-items') ?? '[]');
      saved.push(item);
      sessionStorage.setItem('punchlist-demo-created-items', JSON.stringify(saved));
      items.set(item.id, item);
      history.set(item.id, []);
      log(item, 'Created', item.created_by, {
        values: { item_number: item.item_number, title: item.title, pin: item.pin },
      });
      return HttpResponse.json(item, { status: 201 });
    }),
    http.get(path('/projects/:projectId/punch-items'), async ({ request, params }) => {
      const fail = await pause('items');
      if (fail) return fail;
      const { user, role } = context(request, String(params.projectId));
      if (!user) return error(401, 'unauthorized');
      if (!role) return error(404, 'not_found');
      const query = new URL(request.url).searchParams;
      const statuses = query.get('status')?.split(',');
      const text = query.get('q')?.toLowerCase();
      const list = getMockItems()
        .filter((item) => item.project_id === params.projectId && !item.is_voided)
        .filter((item) => role !== 'collaborator' || item.assignee_id === user?.id)
        .filter((item) => !query.get('drawing_id') || item.drawing?.id === query.get('drawing_id'))
        .filter(
          (item) => !query.get('assignee_id') || item.assignee_id === query.get('assignee_id'),
        )
        .filter((item) => !statuses || statuses.includes(item.status))
        .filter((item) => !query.get('category') || query.get('category') === item.category)
        .filter((item) => !query.get('priority') || query.get('priority') === item.priority)
        .filter((item) => query.get('overdue') !== 'true' || item.is_overdue)
        .filter(
          (item) =>
            !text ||
            `#${item.item_number} ${item.title} ${item.location ?? ''}`
              .toLowerCase()
              .includes(text),
        )
        .sort((a, b) => a.item_number - b.item_number);
      const offset = Math.max(0, Number(query.get('offset') ?? 0));
      const limit = Math.min(500, Math.max(1, Number(query.get('limit') ?? 100)));
      return HttpResponse.json({ items: list.slice(offset, offset + limit), total: list.length });
    }),
    http.get(path('/punch-items/:itemId'), async ({ request, params }) => {
      await pause();
      const { item, user, role } = itemContext(request, String(params.itemId));
      if (!user && item) return error(401, 'unauthorized');
      return item && role ? HttpResponse.json(item) : error(404, 'not_found');
    }),
    http.patch(path('/punch-items/:itemId/status'), async ({ request, params }) => {
      await pause();
      const { item, user, role } = itemContext(request, String(params.itemId));
      if (!item || !user || !role) return error(404, 'not_found');
      const body = (await request.json()) as {
        version: number;
        status: ItemStatus;
        reason?: string;
        note?: string;
      };
      const reopening = item.status === 'completed' && body.status === 'open';
      const managers = role === 'admin' || role === 'power_collaborator';
      if (reopening ? !managers : !managers && item.assignee_id !== user.id)
        return error(403, 'forbidden');
      if (body.version !== item.version) return error(409, 'version_conflict');
      if (!reopening && !FORWARD.some(([from, to]) => from === item.status && to === body.status))
        return error(422, 'invalid_transition');
      if (reopening && !body.reason?.trim()) return error(422, 'reason_required');
      const actor = person(user.id, item.project_id);
      log(item, reopening ? 'Reopened' : 'StatusChanged', actor, {
        changes: { status: [item.status, body.status] },
      });
      const text = reopening
        ? `Reopened: ${body.reason}`
        : body.note
          ? `Completion note: ${body.note}`
          : null;
      if (text) {
        const thread = comments.get(item.id) ?? [];
        thread.push({
          id: `c${++sequence}`,
          author: actor,
          body: text,
          created_at: new Date().toISOString(),
          is_edited: false,
        });
        comments.set(item.id, thread);
        item.comment_count = thread.length;
      }
      item.status = body.status;
      item.completed_at = body.status === 'completed' ? new Date().toISOString() : null;
      item.is_overdue = isOverdue(item.due_date, item.status);
      item.version += 1;
      return HttpResponse.json(item);
    }),
    http.patch(path('/punch-items/:itemId'), async ({ request, params }) => {
      await pause();
      const { item, user, role } = itemContext(request, String(params.itemId));
      if (!item || !user || !role) return error(404, 'not_found');
      if (role === 'collaborator') return error(403, 'forbidden');
      const body = (await request.json()) as {
        version: number;
        assignee_id?: string | null;
        due_date?: string | null;
      };
      if (body.version !== item.version) return error(409, 'version_conflict');
      if (body.assignee_id && !roleOf(body.assignee_id, item.project_id))
        return error(422, 'assignee_not_member');
      if ('assignee_id' in body) {
        item.assignee_id = body.assignee_id ?? null;
        item.assignee = body.assignee_id ? person(body.assignee_id, item.project_id) : null;
      }
      if ('due_date' in body) item.due_date = body.due_date ?? null;
      item.is_overdue = isOverdue(item.due_date, item.status);
      item.version += 1;
      log(item, 'Assigned', person(user.id, item.project_id), null);
      return HttpResponse.json(item);
    }),
    http.get(path('/punch-items/:itemId/comments'), async ({ request, params }) => {
      await pause();
      const { item, role } = itemContext(request, String(params.itemId));
      return item && role
        ? HttpResponse.json(comments.get(item.id) ?? [])
        : error(404, 'not_found');
    }),
    http.post(path('/punch-items/:itemId/comments'), async ({ request, params }) => {
      await pause();
      const { item, user, role } = itemContext(request, String(params.itemId));
      if (!item || !user || !role) return error(404, 'not_found');
      const body = (await request.json()) as { body: string };
      const comment = {
        id: `c${++sequence}`,
        author: person(user.id, item.project_id),
        body: body.body,
        created_at: new Date().toISOString(),
        is_edited: false,
      };
      comments.set(item.id, [...(comments.get(item.id) ?? []), comment]);
      item.comment_count += 1;
      log(item, 'Commented', comment.author, null);
      return HttpResponse.json(comment, { status: 201 });
    }),
    http.get(path('/punch-items/:itemId/history'), async ({ request, params }) => {
      await pause();
      const { item, role } = itemContext(request, String(params.itemId));
      return item && role ? HttpResponse.json(history.get(item.id) ?? []) : error(404, 'not_found');
    }),
    http.get(path('/projects/:projectId/members'), async ({ request, params }) => {
      await pause();
      const projectId = String(params.projectId);
      const { user, role } = context(request, projectId);
      if (!user || !role) return error(404, 'not_found');
      return HttpResponse.json(
        users
          .filter((candidate) => roleOf(candidate.id, projectId))
          .map((candidate) => ({
            id: `${projectId}-${candidate.id}`,
            user_id: candidate.id,
            first_name: candidate.first_name,
            last_name: candidate.last_name,
            email: candidate.email,
            company: candidate.company,
            role: roleOf(candidate.id, projectId),
            is_active: true,
            invitation_pending: false,
          })),
      );
    }),
    http.get(path('/projects/:projectId/exports'), async ({ request, params }) => {
      await pause();
      const { role } = context(request, String(params.projectId));
      if (role !== 'admin') return error(role ? 403 : 404, role ? 'forbidden' : 'not_found');
      return HttpResponse.json(exports.filter((job) => job.project_id === params.projectId));
    }),
    http.post(path('/projects/:projectId/exports'), async ({ request, params }) => {
      await pause();
      const { role } = context(request, String(params.projectId));
      if (role !== 'admin') return error(role ? 403 : 404, role ? 'forbidden' : 'not_found');
      const body = (await request.json()) as { kind: string; format: string };
      const job = {
        id: `x${++sequence}`,
        project_id: params.projectId,
        kind: body.kind,
        format: body.format ?? 'pdf',
        status: 'ready',
        item_count: [...items.values()].filter((item) => item.project_id === params.projectId)
          .length,
        created_at: new Date().toISOString(),
        download_url: `data:text/plain,${encodeURIComponent('Mock export. Run the backend for real files.')}`,
        file_name: `${body.kind}.${body.format ?? 'pdf'}`,
        error: null,
      };
      exports.unshift(job);
      return HttpResponse.json(job, { status: 202 });
    }),
  ];
}
