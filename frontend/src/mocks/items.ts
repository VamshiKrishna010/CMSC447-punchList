import { http, HttpResponse } from 'msw';
import { assignedFor, projectsFor, users } from './data';
import type { CurrentUser, ItemStatus, Person, ProjectRole, PunchItem } from '../lib/types';
import { isOverdue, toISODate } from '../lib/dates';
import { createDemoReport } from './reports';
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

type MediaRecord = {
  id: string;
  media_type: 'image' | 'video';
  content_type: string;
  file_size_bytes: number;
  original_name: string | null;
  url: string;
  upload_date: string;
  uploaded_by: Person;
};
let items = new Map<string, PunchItem>();
// Demo-only media state, mirroring routers/items.py: upload-url -> PUT -> confirm.
let media = new Map<string, MediaRecord[]>();
let pendingMedia = new Map<string, { itemId: string; contentType: string; limit: number }>();
let storedMedia = new Map<string, { bytes: Uint8Array; contentType: string }>();
let comments = new Map<string, Comment[]>();
let history = new Map<string, HistoryEntry[]>();
let exports: Record<string, unknown>[] = [];
let sequence = 0;
let memberChanges = new Map<string, ProjectRole | null>();

const roleOf = (userId: string, projectId: string): ProjectRole | undefined => {
  const key = `${projectId}:${userId}`;
  if (memberChanges.has(key)) return memberChanges.get(key) ?? undefined;
  return projectsFor(userId).find((project) => project.id === projectId)?.my_role;
};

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
  memberChanges = new Map();
  items = new Map();
  media = new Map();
  pendingMedia = new Map();
  storedMedia = new Map();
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

const MB = 1024 * 1024;
const MEDIA_TYPES: Record<string, { type: 'image' | 'video'; extension: string; limit: number }> = {
  'image/jpeg': { type: 'image', extension: '.jpg', limit: 25 * MB },
  'image/png': { type: 'image', extension: '.png', limit: 25 * MB },
  'image/heic': { type: 'image', extension: '.heic', limit: 25 * MB },
  'image/heif': { type: 'image', extension: '.heic', limit: 25 * MB },
  'video/mp4': { type: 'video', extension: '.mp4', limit: 200 * MB },
  'video/quicktime': { type: 'video', extension: '.mov', limit: 200 * MB },
};
const CANONICAL: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.heic': 'image/heic',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
};
// Same signature checks as MAGIC in routers/items.py.
const MAGIC: Record<string, (bytes: Uint8Array) => boolean> = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v),
  'image/heic': (b) => String.fromCharCode(...b.slice(4, 8)) === 'ftyp',
  'video/mp4': (b) => String.fromCharCode(...b.slice(4, 8)) === 'ftyp',
  'video/quicktime': (b) =>
    ['ftyp', 'moov', 'wide', 'mdat', 'free'].includes(String.fromCharCode(...b.slice(4, 8))),
};
const MAX_PHOTOS = 10;
const photoCount = (itemId: string) =>
  (media.get(itemId) ?? []).filter((entry) => entry.media_type === 'image').length;

// Mirrors backend/app/services/items.py (SCRUM-89/95): work moves forward to Ready for review;
// only an Admin approves (-> closed), rejects (-> in progress) or reopens a closed item.
const FORWARD: [ItemStatus, ItemStatus][] = [
  ['open', 'in_progress'],
  ['open', 'ready_for_review'],
  ['in_progress', 'ready_for_review'],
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
      return item && role
        ? HttpResponse.json({ ...item, media: media.get(item.id) ?? [] })
        : error(404, 'not_found');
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
      const reviewing = item.status === 'ready_for_review';
      const approving = reviewing && body.status === 'closed';
      const rejecting = reviewing && body.status === 'in_progress';
      const reopening = item.status === 'closed' && body.status === 'open';
      const managers = role === 'admin' || role === 'power_collaborator';
      const allowed =
        approving || rejecting || item.status === 'closed'
          ? role === 'admin'
          : managers || item.assignee_id === user.id;
      if (!allowed) return error(403, 'forbidden');
      if (body.version !== item.version) return error(409, 'version_conflict');
      if (
        !approving &&
        !rejecting &&
        !reopening &&
        !FORWARD.some(([from, to]) => from === item.status && to === body.status)
      )
        return error(422, 'invalid_transition');
      if ((rejecting || reopening) && !body.reason?.trim()) return error(422, 'reason_required');
      const actor = person(user.id, item.project_id);
      log(item, reopening ? 'Reopened' : 'StatusChanged', actor, {
        changes: { status: [item.status, body.status] },
      });
      const text = reopening
        ? `Reopened: ${body.reason}`
        : rejecting
          ? `Rejected: ${body.reason}`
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
      const now = new Date().toISOString();
      if (body.status === 'ready_for_review') item.submitted_at = now;
      else if (body.status !== 'closed') item.submitted_at = null;
      item.completed_at = body.status === 'closed' ? now : null;
      item.closed_by = body.status === 'closed' ? actor : null;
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
        title?: string;
        category?: Category;
        description?: string | null;
        location?: string | null;
        priority?: Priority;
        assignee_id?: string | null;
        due_date?: string | null;
      };
      if (body.version !== item.version) return error(409, 'version_conflict');
      if (item.status === 'closed') return error(409, 'item_closed');
      if ('title' in body && !body.title?.trim()) return error(422, 'validation');
      if (body.assignee_id && !roleOf(body.assignee_id, item.project_id))
        return error(422, 'assignee_not_member');
      if ('assignee_id' in body) {
        item.assignee_id = body.assignee_id ?? null;
        item.assignee = body.assignee_id ? person(body.assignee_id, item.project_id) : null;
      }
      if ('due_date' in body) item.due_date = body.due_date ?? null;
      for (const field of ['title', 'category', 'description', 'location', 'priority'] as const) {
        if (field in body && body[field] !== undefined)
          Object.assign(item, { [field]: body[field] });
      }
      item.is_overdue = isOverdue(item.due_date, item.status);
      item.version += 1;
      log(
        item,
        'title' in body ||
          'category' in body ||
          'description' in body ||
          'location' in body ||
          'priority' in body
          ? 'Edited'
          : 'Assigned',
        person(user.id, item.project_id),
        null,
      );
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
    // SRS 4.6.4: validate type, size, and the photo limit before issuing a 15-minute URL.
    http.post(path('/punch-items/:itemId/media/upload-url'), async ({ request, params }) => {
      const fail = await pause('media-upload-url');
      if (fail) return fail;
      const { item, user, role } = itemContext(request, String(params.itemId));
      if (!item || !user || !role) return error(404, 'not_found');
      if (projectsFor(user.id).find((p) => p.id === item.project_id)?.is_archived)
        return error(403, 'project_archived');
      const body = (await request.json()) as {
        file_name: string;
        content_type: string;
        size_bytes: number;
      };
      const spec = MEDIA_TYPES[body.content_type?.toLowerCase()];
      if (!spec)
        return error(422, 'file_type', {
          message: 'Photos must be JPEG, PNG, or HEIC. Videos must be MP4 or MOV.',
        });
      if (body.size_bytes > spec.limit)
        return error(422, 'file_too_large', {
          message:
            spec.type === 'image'
              ? 'Photos must be 25 MB or smaller.'
              : 'Videos must be 200 MB or smaller.',
        });
      if (spec.type === 'image' && photoCount(item.id) >= MAX_PHOTOS)
        return error(409, 'photo_limit', { message: 'Maximum of 10 photos per item.' });
      const key = `media/${item.project_id}/${item.id}/${++sequence}${spec.extension}`;
      const contentType = CANONICAL[spec.extension];
      pendingMedia.set(key, { itemId: item.id, contentType, limit: spec.limit });
      return HttpResponse.json({
        upload_url: path(`/mock-media-storage/${encodeURIComponent(key)}`),
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        key,
        expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      });
    }),
    http.put(path('/mock-media-storage/:key'), async ({ request, params }) => {
      const fail = await pause('media-put');
      if (fail) return fail;
      const key = decodeURIComponent(String(params.key));
      const pending = pendingMedia.get(key);
      if (!pending) return error(403, 'url_invalid');
      if (request.headers.get('Content-Type') !== pending.contentType)
        return error(415, 'content_type_mismatch');
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.byteLength > pending.limit) return error(413, 'file_too_large');
      if (!bytes.byteLength) return error(422, 'empty_file');
      storedMedia.set(key, { bytes, contentType: pending.contentType });
      return new HttpResponse(null, { status: 204 });
    }),
    // SRS 4.6.4, 8.2.3: the media record exists only after the upload is confirmed.
    http.post(path('/punch-items/:itemId/media'), async ({ request, params }) => {
      const fail = await pause('media-confirm');
      if (fail) return fail;
      const { item, user, role } = itemContext(request, String(params.itemId));
      if (!item || !user || !role) return error(404, 'not_found');
      const body = (await request.json()) as { key: string; file_name?: string | null };
      const pending = pendingMedia.get(body.key);
      if (!pending || pending.itemId !== item.id)
        return error(422, 'upload_invalid', {
          message: 'This upload does not belong to the item.',
        });
      const stored = storedMedia.get(body.key);
      if (!stored) return error(409, 'upload_missing', { message: 'Upload failed, retry?' });
      if (!MAGIC[stored.contentType](stored.bytes.slice(0, 16))) {
        storedMedia.delete(body.key);
        return error(422, 'file_type', {
          message: "The uploaded file doesn't match its type or is too large.",
        });
      }
      const type = MEDIA_TYPES[stored.contentType].type;
      if (type === 'image' && photoCount(item.id) >= MAX_PHOTOS)
        return error(409, 'photo_limit', { message: 'Maximum of 10 photos per item.' });
      const id = crypto.randomUUID();
      const record: MediaRecord = {
        id,
        media_type: type,
        content_type: stored.contentType,
        file_size_bytes: stored.bytes.byteLength,
        original_name: body.file_name ?? null,
        url: path(`/mock-media-files/${id}`),
        upload_date: new Date().toISOString(),
        uploaded_by: person(user.id, item.project_id),
      };
      storedMedia.set(id, stored);
      storedMedia.delete(body.key);
      pendingMedia.delete(body.key);
      media.set(item.id, [...(media.get(item.id) ?? []), record]);
      item.media_count += 1;
      item.updated_at = new Date().toISOString();
      log(item, 'MediaAdded', record.uploaded_by, {
        media_id: id,
        media_type: type,
        name: record.original_name,
      });
      return HttpResponse.json(record, { status: 201 });
    }),
    http.get(path('/mock-media-files/:mediaId'), ({ params }) => {
      const stored = storedMedia.get(String(params.mediaId));
      if (!stored) return error(404, 'not_found');
      return new HttpResponse(new Uint8Array(stored.bytes) as Uint8Array<ArrayBuffer>, {
        headers: { 'Content-Type': stored.contentType },
      });
    }),
    // SRS 4.6.5: the uploader or an Admin removes media; the removal is logged.
    http.delete(path('/media/:mediaId'), async ({ request, params }) => {
      const fail = await pause('media-remove');
      if (fail) return fail;
      const itemId = [...media.entries()].find(([, list]) =>
        list.some((entry) => entry.id === params.mediaId),
      )?.[0];
      if (!itemId) return error(404, 'not_found');
      const { item, user, role } = itemContext(request, itemId);
      if (!item || !user || !role) return error(404, 'not_found');
      if (projectsFor(user.id).find((p) => p.id === item.project_id)?.is_archived)
        return error(403, 'project_archived');
      const record = media.get(itemId)!.find((entry) => entry.id === params.mediaId)!;
      if (record.uploaded_by.id !== user.id && role !== 'admin') return error(403, 'forbidden');
      media.set(
        itemId,
        media.get(itemId)!.filter((entry) => entry.id !== record.id),
      );
      storedMedia.delete(record.id);
      item.media_count -= 1;
      log(item, 'MediaRemoved', person(user.id, item.project_id), {
        media_id: record.id,
        name: record.original_name,
      });
      return new HttpResponse(null, { status: 204 });
    }),
    http.get(path('/users'), async ({ request }) => {
      const user = currentUser(request);
      if (!user) return error(401, 'unauthorized');
      if (!user.can_create_projects) return error(403, 'forbidden');
      const q = new URL(request.url).searchParams.get('q')?.toLowerCase() ?? '';
      return HttpResponse.json(
        users
          .filter((candidate) =>
            `${candidate.first_name} ${candidate.last_name} ${candidate.email}`
              .toLowerCase()
              .includes(q),
          )
          .map((candidate) => ({ ...candidate, is_active: true })),
      );
    }),
    http.post(path('/projects/:projectId/members'), async ({ request, params }) => {
      const projectId = String(params.projectId);
      const { role } = context(request, projectId);
      if (role !== 'admin') return error(role ? 403 : 404, role ? 'forbidden' : 'not_found');
      const body = (await request.json()) as { user_id: string; role: ProjectRole };
      const target = users.find((candidate) => candidate.id === body.user_id);
      if (!target) return error(404, 'not_found');
      if (roleOf(target.id, projectId)) return error(409, 'member_exists');
      memberChanges.set(`${projectId}:${target.id}`, body.role);
      return HttpResponse.json(
        {
          id: `${projectId}-${target.id}`,
          user_id: target.id,
          first_name: target.first_name,
          last_name: target.last_name,
          email: target.email,
          company: target.company,
          role: body.role,
          is_active: true,
          invitation_pending: false,
        },
        { status: 201 },
      );
    }),
    http.delete(path('/projects/:projectId/members/:memberId'), async ({ request, params }) => {
      const projectId = String(params.projectId);
      const { role } = context(request, projectId);
      if (role !== 'admin') return error(role ? 403 : 404, role ? 'forbidden' : 'not_found');
      const memberId = String(params.memberId);
      const target = users.find((candidate) => `${projectId}-${candidate.id}` === memberId);
      if (!target || !roleOf(target.id, projectId)) return error(404, 'not_found');
      if (
        roleOf(target.id, projectId) === 'admin' &&
        users.filter((candidate) => roleOf(candidate.id, projectId) === 'admin').length <= 1
      )
        return error(409, 'last_admin');
      memberChanges.set(`${projectId}:${target.id}`, null);
      for (const item of items.values())
        if (
          item.project_id === projectId &&
          item.assignee_id === target.id &&
          item.status !== 'closed'
        ) {
          item.assignee_id = null;
          item.assignee = null;
          item.version += 1;
        }
      return new HttpResponse(null, { status: 204 });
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
      // Demo mode builds a real CSV/PDF in the browser so downloads open.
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
