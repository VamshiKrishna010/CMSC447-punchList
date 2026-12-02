import { http, HttpResponse } from 'msw';
import { assignedFor, projectsFor, users } from './data';
import type {
  Category,
  CurrentUser,
  ItemStatus,
  Person,
  Priority,
  ProjectRole,
  PunchItem,
} from '../lib/types';
import { isOverdue, toISODate } from '../lib/dates';
import { setDemoProjectRole } from './projectStore';
import { createDemoReport } from './reports';
import { PHOTO_COUNT_LIMIT, PHOTO_SIZE_LIMIT, PHOTO_TYPES } from '../lib/itemPhotos';
import {
  deleteDemoPhoto,
  demoPhotoCounts,
  getDemoPhoto,
  photosForItem,
  resetDemoPhotos,
  storeDemoPhoto,
} from './itemPhotoStorage';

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

const assignmentsKey = 'punchlist-demo-assignments';

function savedAssignments(): Record<string, string | null> {
  return JSON.parse(sessionStorage.getItem(assignmentsKey) ?? '{}');
}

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
  resetDemoPhotos();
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
    for (const [id, assignee] of Object.entries(savedAssignments())) {
      const item = items.get(id);
      if (item) {
        item.assignee_id = assignee;
        item.assignee = assignee ? person(assignee, item.project_id) : null;
      }
    }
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
    history.set(item.id, [
      { id: ++sequence, action, actor, timestamp: new Date().toISOString(), details },
      ...(history.get(item.id) ?? []),
    ]);

  const pendingPhotos = new Map<
    string,
    {
      itemId: string;
      userId: string;
      type: string;
      size: number;
      expiresAt: number;
      bytes?: ArrayBuffer;
    }
  >();
  const photoResponse = (id: string, name: string, projectId: string, uploaderId?: string) => ({
    id,
    media_type: 'image',
    original_name: name,
    uploaded_by: uploaderId ? person(uploaderId, projectId) : null,
    url: path(`/mock-item-photos/${id}`),
  });

  const memberResponse = (candidate: CurrentUser, projectId: string, role: ProjectRole) => ({
    ...candidate,
    id: `${projectId}-${candidate.id}`,
    user_id: candidate.id,
    role,
    is_active: true,
    invitation_pending: false,
  });
  const roster = (projectId: string) =>
    users.flatMap((candidate) => {
      const role = roleOf(candidate.id, projectId);
      return role ? [memberResponse(candidate, projectId, role)] : [];
    });
  const memberAdmin = (request: Request, projectId: string) => {
    const user = currentUser(request);
    const project = user && projectsFor(user.id).find((entry) => entry.id === projectId);
    if (!project) return error(404, 'not_found');
    if (project.my_role !== 'admin') return error(403, 'forbidden');
    if (project.is_archived) return error(409, 'project_archived');
    return undefined;
  };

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
      // Mirrors ItemCreateIn and services/items.py create_item: item and optional pin together.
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
      const title = body.title?.trim() ?? '';
      if (
        !title ||
        title.length > 100 ||
        !body.category ||
        (body.description?.length ?? 0) > 2000 ||
        (body.location?.length ?? 0) > 120
      )
        return error(422, 'validation');
      const drawing = body.pin ? drawingLookup(body.pin.drawing_id) : undefined;
      if (body.pin) {
        const page = body.pin.page_number ?? 1;
        if (!drawing || drawing.project_id !== projectId) return error(422, 'validation');
        if (drawing.is_archived) return error(409, 'drawing_archived');
        if (
          page < 1 ||
          page > drawing.page_count ||
          ![body.pin.x, body.pin.y].every((value) => value >= 0 && value <= 1)
        )
          return error(422, 'validation');
      }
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
        pin:
          body.pin && drawing
            ? {
                id: crypto.randomUUID(),
                drawing_id: drawing.id,
                page_number: body.pin.page_number ?? 1,
                x: body.pin.x,
                y: body.pin.y,
              }
            : null,
        drawing: drawing ? { id: drawing.id, name: drawing.name } : null,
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
      const page = list.slice(offset, offset + limit);
      const photoCounts = await demoPhotoCounts(page.map((item) => item.id));
      const items = page.map((item, index) => ({ ...item, media_count: photoCounts[index] }));
      return HttpResponse.json({ items, total: list.length });
    }),
    http.get(path('/punch-items/:itemId'), async ({ request, params }) => {
      await pause();
      const { item, user, role } = itemContext(request, String(params.itemId));
      if (!user && item) return error(401, 'unauthorized');
      if (!item || !role) return error(404, 'not_found');
      const photos = await photosForItem(item.id);
      return HttpResponse.json({
        ...item,
        media_count: photos.length,
        media: photos.map((photo) =>
          photoResponse(photo.id, photo.name, item.project_id, photo.uploaderId),
        ),
      });
    }),
    http.post(path('/punch-items/:itemId/media/upload-url'), async ({ request, params }) => {
      const { item, user, role } = itemContext(request, String(params.itemId));
      if (!item || !user || !role) return error(404, 'not_found');
      if (item.is_voided) return error(409, 'item_voided');
      if (projectsFor(user.id).find((project) => project.id === item.project_id)?.is_archived)
        return error(409, 'project_archived');
      const { content_type, size_bytes } = (await request.json()) as {
        content_type: string;
        size_bytes: number;
      };
      if (!PHOTO_TYPES.includes(content_type)) return error(422, 'file_type');
      if (!Number.isInteger(size_bytes) || size_bytes < 1 || size_bytes > PHOTO_SIZE_LIMIT)
        return error(422, 'file_too_large');
      if ((await photosForItem(item.id)).length >= PHOTO_COUNT_LIMIT)
        return error(409, 'photo_limit');
      const now = Date.now();
      for (const [key, upload] of pendingPhotos) {
        if (upload.expiresAt <= now) pendingPhotos.delete(key);
      }
      const key = crypto.randomUUID();
      const expiresAt = now + 15 * 60_000;
      pendingPhotos.set(key, {
        itemId: item.id,
        userId: user.id,
        type: content_type,
        size: size_bytes,
        expiresAt,
      });
      return HttpResponse.json({
        upload_url: path(`/mock-item-photos/${key}`),
        headers: { 'Content-Type': content_type },
        key,
      });
    }),
    http.put(path('/mock-item-photos/:key'), async ({ request, params }) => {
      const upload = pendingPhotos.get(String(params.key));
      if (!upload || upload.expiresAt <= Date.now()) return error(404, 'not_found');
      if (request.headers.get('Content-Type') !== upload.type) return error(422, 'file_type');
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength !== upload.size) return error(422, 'file_type');
      const header = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 8));
      const signature =
        upload.type === 'image/png' ? [137, 80, 78, 71, 13, 10, 26, 10] : [255, 216, 255];
      if (!signature.every((byte, index) => header[index] === byte)) return error(422, 'file_type');
      upload.bytes = bytes;
      return new HttpResponse(null, { status: 204 });
    }),
    http.post(path('/punch-items/:itemId/media'), async ({ request, params }) => {
      const { item, user, role } = itemContext(request, String(params.itemId));
      if (!item || !user || !role) return error(404, 'not_found');
      if (item.is_voided) return error(409, 'item_voided');
      if (projectsFor(user.id).find((project) => project.id === item.project_id)?.is_archived)
        return error(409, 'project_archived');
      const { key, file_name } = (await request.json()) as { key: string; file_name: string };
      const upload = pendingPhotos.get(key);
      if (
        !upload?.bytes ||
        upload.expiresAt <= Date.now() ||
        upload.itemId !== item.id ||
        upload.userId !== user.id
      )
        return error(409, 'upload_missing');
      pendingPhotos.delete(key);
      if (
        !(await storeDemoPhoto(
          {
            id: key,
            itemId: item.id,
            name: file_name,
            uploaderId: user.id,
            type: upload.type,
            bytes: upload.bytes,
          },
          PHOTO_COUNT_LIMIT,
        ))
      )
        return error(409, 'photo_limit');
      item.media_count = (await photosForItem(item.id)).length;
      log(item, 'MediaAdded', person(user.id, item.project_id), { name: file_name });
      return HttpResponse.json(photoResponse(key, file_name, item.project_id, user.id), {
        status: 201,
      });
    }),
    http.get(path('/mock-item-photos/:key'), async ({ params }) => {
      const photo = await getDemoPhoto(String(params.key));
      if (!photo) return error(404, 'not_found');
      return new HttpResponse(photo.bytes, {
        headers: { 'Content-Type': photo.type },
      });
    }),
    http.delete(path('/media/:mediaId'), async ({ request, params }) => {
      const photo = await getDemoPhoto(String(params.mediaId));
      if (!photo) return error(404, 'not_found');
      const { item, user, role } = itemContext(request, photo.itemId);
      if (!item || !user || !role) return error(404, 'not_found');
      if (projectsFor(user.id).find((project) => project.id === item.project_id)?.is_archived)
        return error(409, 'project_archived');
      if (role !== 'admin' && photo.uploaderId !== user.id) return error(403, 'forbidden');
      await deleteDemoPhoto(photo.id);
      item.media_count = (await photosForItem(item.id)).length;
      log(item, 'MediaRemoved', person(user.id, item.project_id), {
        media_id: photo.id,
        name: photo.name,
      });
      return new HttpResponse(null, { status: 204 });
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
        sessionStorage.setItem(
          assignmentsKey,
          JSON.stringify({
            ...savedAssignments(),
            [item.id]: item.assignee_id,
          }),
        );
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
      return HttpResponse.json(roster(projectId));
    }),
    http.get(path('/users'), async ({ request }) => {
      const user = currentUser(request);
      if (!user) return error(401, 'unauthorized');
      if (
        !user.can_create_projects &&
        !projectsFor(user.id).some((project) => project.my_role === 'admin')
      )
        return error(403, 'forbidden');
      const query = new URL(request.url).searchParams.get('q')?.trim().toLowerCase() ?? '';
      return HttpResponse.json(
        users
          .filter((entry) =>
            `${entry.first_name} ${entry.last_name} ${entry.email}`.toLowerCase().includes(query),
          )
          .map((entry) => ({ ...entry, is_active: true })),
      );
    }),
    http.post(path('/projects/:projectId/members'), async ({ request, params }) => {
      const projectId = String(params.projectId);
      const denied = memberAdmin(request, projectId);
      if (denied) return denied;
      const { user_id, role } = (await request.json()) as { user_id: string; role: ProjectRole };
      if (!['admin', 'power_collaborator', 'collaborator'].includes(role))
        return error(422, 'validation');
      const candidate = users.find((entry) => entry.id === user_id);
      if (!candidate) return error(404, 'not_found');
      if (roleOf(candidate.id, projectId)) return error(409, 'already_member');
      setDemoProjectRole(candidate.id, projectId, role);
      return HttpResponse.json(memberResponse(candidate, projectId, role), { status: 201 });
    }),
    http.patch(path('/projects/:projectId/members/:memberId'), async ({ request, params }) => {
      const projectId = String(params.projectId);
      const denied = memberAdmin(request, projectId);
      if (denied) return denied;
      const { role } = (await request.json()) as { role: ProjectRole };
      if (!['admin', 'power_collaborator', 'collaborator'].includes(role))
        return error(422, 'validation');
      const members = roster(projectId);
      const member = members.find((entry) => entry.id === params.memberId);
      if (!member) return error(404, 'not_found');
      if (
        role !== 'admin' &&
        member.role === 'admin' &&
        members.filter((entry) => entry.role === 'admin').length === 1
      )
        return error(409, 'last_admin');
      setDemoProjectRole(member.user_id, projectId, role);
      return HttpResponse.json({ ...member, role });
    }),
    http.delete(path('/projects/:projectId/members/:memberId'), ({ request, params }) => {
      const projectId = String(params.projectId);
      const denied = memberAdmin(request, projectId);
      if (denied) return denied;
      const members = roster(projectId);
      const member = members.find((entry) => entry.id === params.memberId);
      if (!member) return error(404, 'not_found');
      if (member.role === 'admin' && members.filter((entry) => entry.role === 'admin').length === 1)
        return error(409, 'last_admin');
      const assignments = savedAssignments();
      for (const item of getMockItems()) {
        if (
          item.project_id !== projectId ||
          item.assignee_id !== member.user_id ||
          item.status === 'completed'
        )
          continue;
        item.assignee_id = null;
        item.assignee = null;
        item.version++;
        item.updated_at = new Date().toISOString();
        assignments[item.id] = null;
      }
      sessionStorage.setItem(assignmentsKey, JSON.stringify(assignments));
      setDemoProjectRole(member.user_id, projectId, null);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get(path('/projects/:projectId/exports'), async ({ request, params }) => {
      await pause();
      const { role } = context(request, String(params.projectId));
      if (role !== 'admin') return error(role ? 403 : 404, role ? 'forbidden' : 'not_found');
      return HttpResponse.json(exports.filter((job) => job.project_id === params.projectId));
    }),
    http.post(path('/projects/:projectId/exports'), async ({ request, params }) => {
      await pause();
      const projectId = String(params.projectId);
      const { user, role } = context(request, projectId);
      if (!user || !role) return error(404, 'not_found');
      if (role !== 'admin') return error(403, 'forbidden');
      const project = projectsFor(user.id).find((entry) => entry.id === projectId)!;
      const body = (await request.json()) as { kind: string; format: string };
      const { kind, format = 'pdf' } = body;
      if (
        (kind !== 'summary' && kind !== 'assignee_overdue') ||
        (format !== 'pdf' && format !== 'csv')
      )
        return error(422, 'validation');
      const projectItems = getMockItems().filter((item) => item.project_id === projectId);
      if (!projectItems.length) return error(422, 'no_items');
      if (projectItems.length > 5000) return error(422, 'too_many_items');
      const createdAt = new Date().toISOString();
      const job = {
        id: `x${++sequence}`,
        project_id: projectId,
        kind,
        format,
        status: 'ready',
        item_count: projectItems.length,
        created_at: createdAt,
        download_url: await createDemoReport(project, projectItems, kind, format, createdAt),
        file_name: `${kind}.${format}`,
        error: null,
      };
      exports.unshift(job);
      return HttpResponse.json(job, { status: 202 });
    }),
  ];
}
