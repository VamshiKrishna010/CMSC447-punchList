import { http, HttpResponse } from 'msw';
import { projectsFor } from './data';
import { planThumbnail } from './thumbnails';
import type { CurrentUser, Drawing, ProjectRole } from '../lib/types';
import { getMockItems, persistMockItemPin, setMockDrawingLookup } from './items';
import { demoDrawingPdf, restoreDemoDrawings, storeDemoDrawing } from './drawingStorage';
import { projectPermissions } from '../lib/permissions';
import { PIN_STATUSES } from '../features/drawings/viewerModel';
import { z } from 'zod';

// Demo-only drawing and pending-upload state for mock mode, mirroring the real
// upload-url -> PUT -> confirm flow in backend/app/routers/drawings.py and storage.py.
type Deps = {
  path: (route: string) => string;
  currentUser: (request: Request) => CurrentUser | undefined;
  error: (status: number, code: string, extra?: object) => Response;
  pause: (name?: string) => Promise<Response | null>;
};

const MAX_DRAWING_BYTES = 100 * 1024 * 1024;

let drawings = new Map<string, Drawing>();
let pendingUploads = new Map<string, { projectId: string }>();
let uploadedBytes = new Map<string, Uint8Array>();
let sequence = 0;
let files = new Map<string, Uint8Array>();
let fileTokens = new Map<string, string>();
let restoring: Promise<void> | undefined;

function seed() {
  drawings = new Map();
  pendingUploads = new Map();
  uploadedBytes = new Map();
  files = new Map();
  fileTokens = new Map();
  restoring = undefined;
  for (const item of getMockItems())
    if (item.drawing && !drawings.has(item.drawing.id)) {
      drawings.set(item.drawing?.id, {
        id: item.drawing?.id,
        project_id: item.project_id,
        name: item.drawing?.name,
        sheet_number: null,
        page_count: 2,
        file_size_bytes: 2048,
        upload_date: new Date().toISOString(),
        uploaded_by: item.created_by.name,
        is_archived: false,
        thumbnail_url: planThumbnail('0 0 1600 1000'),
        item_count: 0,
      });
    }
}
seed();
export const resetDrawingState = seed;
setMockDrawingLookup((id) => drawings.get(id));

const roleOf = (userId: string, projectId: string): ProjectRole | undefined =>
  projectsFor(userId).find((project) => project.id === projectId)?.my_role;

async function pageCountOf(bytes: Uint8Array): Promise<number | null> {
  try {
    const { PDFDocument } = await import('pdf-lib');
    return (await PDFDocument.load(bytes)).getPageCount();
  } catch {
    return null;
  }
}
async function restore() {
  restoring ??= restoreDemoDrawings().then((saved) => {
    for (const entry of saved) {
      drawings.set(entry.id, entry.drawing);
      files.set(entry.id, entry.bytes);
    }
  });
  await restoring;
}
function pinsFor(drawingId: string, userId?: string, all = true) {
  return getMockItems()
    .filter(
      (item) =>
        !!item.pin &&
        item.drawing?.id === drawingId &&
        !item.is_voided &&
        (all || item.assignee_id === userId),
    )
    .map((item) => {
      let location = {
        x: 0.2 + (item.item_number % 4) * 0.18,
        y: 0.3 + (item.item_number % 2) * 0.3,
        page_number: (item.item_number % 2) + 1,
      };
      if (item.pin) location = { x: item.pin.x, y: item.pin.y, page_number: item.pin.page_number };
      try {
        const saved: unknown = JSON.parse(
          sessionStorage.getItem(`punchlist-demo-pin:${item.id}`) ?? 'null',
        );
        const parsed = z
          .object({
            x: z.number().min(0).max(1),
            y: z.number().min(0).max(1),
            page_number: z.number().int().min(1),
          })
          .safeParse(saved);
        if (parsed.success) location = parsed.data;
      } catch {
        /* Optional demo session storage. */
      }
      return {
        id: item.pin!.id,
        drawing_id: drawingId,
        punch_item_id: item.id,
        item_number: item.item_number,
        ...location,
        status: item.status,
        color: PIN_STATUSES[item.status].color,
        is_overdue: item.is_overdue,
      };
    });
}

export function drawingHandlers({ path, currentUser, error, pause }: Deps) {
  const context = (request: Request, projectId: string) => {
    const user = currentUser(request);
    const role = user && roleOf(user.id, projectId);
    const project = user && projectsFor(user.id).find((candidate) => candidate.id === projectId);
    return { user, role, project, permissions: projectPermissions(project) };
  };

  return [
    http.post(path('/drawings/:drawingId/pins'), async ({ request, params }) => {
      const fail = await pause('pin-save');
      if (fail) return fail;
      await restore();
      const drawing = drawings.get(String(params.drawingId));
      if (!drawing) return error(404, 'not_found');
      const { permissions } = context(request, drawing.project_id);
      if (!permissions.canPlacePins) return error(403, 'forbidden');
      if (drawing.is_archived) return error(409, 'drawing_archived');
      const parsed = z
        .object({
          punch_item_id: z.string(),
          page_number: z.number().int().min(1).max(drawing.page_count),
          x: z.number().min(0).max(1),
          y: z.number().min(0).max(1),
        })
        .safeParse(await request.json());
      if (!parsed.success) return error(422, 'validation');
      const item = getMockItems().find(
        (i) =>
          i.id === parsed.data.punch_item_id && i.project_id === drawing.project_id && !i.is_voided,
      );
      if (!item) return error(422, 'pin_item_project');
      if (item.pin) {
        if (
          item.pin.drawing_id === drawing.id &&
          item.pin.page_number === parsed.data.page_number &&
          Math.abs(item.pin.x - parsed.data.x) < 0.000001 &&
          Math.abs(item.pin.y - parsed.data.y) < 0.000001
        )
          return HttpResponse.json(pinsFor(drawing.id).find((p) => p.punch_item_id === item.id));
        return error(409, 'pin_exists');
      }
      persistMockItemPin(
        item,
        {
          id: crypto.randomUUID(),
          drawing_id: drawing.id,
          page_number: parsed.data.page_number,
          x: parsed.data.x,
          y: parsed.data.y,
        },
        { id: drawing.id, name: drawing.name },
      );
      return HttpResponse.json(
        pinsFor(drawing.id).find((p) => p.punch_item_id === item.id),
        { status: 201 },
      );
    }),
    http.delete(path('/pins/:pinId'), async ({ request, params }) => {
      const fail = await pause('pin-remove');
      if (fail) return fail;
      const item = getMockItems().find((i) => i.pin?.id === params.pinId);
      if (!item) return error(404, 'not_found');
      const { permissions } = context(request, item.project_id);
      if (!permissions.canRemovePins) return error(403, 'forbidden');
      const drawing = drawings.get(item.pin!.drawing_id);
      if (drawing?.is_archived || item.is_voided) return error(409, 'drawing_archived');
      persistMockItemPin(item, null, null);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get(path('/drawings/:drawingId'), async ({ request, params }) => {
      const fail = await pause('drawing');
      if (fail) return fail;
      await restore();
      const drawing = drawings.get(String(params.drawingId));
      if (!drawing) return error(404, 'not_found');
      const { user, permissions } = context(request, drawing.project_id);
      if (!user) return error(401, 'unauthorized');
      if (!permissions.canViewDrawings) return error(404, 'not_found');
      const token = fileTokens.get(drawing.id) ?? crypto.randomUUID();
      fileTokens.set(drawing.id, token);
      const pins = pinsFor(drawing.id, user.id, permissions.canViewAllItems);
      return HttpResponse.json({
        ...drawing,
        item_count: pins.length,
        file_url: path(`/mock-drawing-files/${drawing.id}?token=${token}`),
        pins,
        content_type: 'application/pdf',
      });
    }),
    http.get(path('/mock-drawing-files/:drawingId'), async ({ request, params }) => {
      const drawing = drawings.get(String(params.drawingId));
      if (!drawing || fileTokens.get(drawing.id) !== new URL(request.url).searchParams.get('token'))
        return error(403, 'forbidden');
      if (!files.has(drawing.id)) files.set(drawing.id, await demoDrawingPdf(drawing.name));
      return new HttpResponse(new Uint8Array(files.get(drawing.id)!) as Uint8Array<ArrayBuffer>, {
        headers: { 'Content-Type': 'application/pdf' },
      });
    }),
    http.patch(path('/pins/:pinId'), async ({ request, params }) => {
      const fail = await pause('pin-save');
      if (fail) return fail;
      const item = getMockItems().find((candidate) => candidate.pin?.id === params.pinId);
      if (!item) return error(404, 'not_found');
      const { user, permissions, project } = context(request, item.project_id);
      if (!user) return error(401, 'unauthorized');
      if (!permissions.canRepositionPins || project?.is_archived) return error(403, 'forbidden');
      await restore();
      const drawing = item.drawing && drawings.get(item.drawing.id);
      if (!drawing || drawing.is_archived) return error(409, 'archived');
      const parsed = z
        .object({
          x: z.number().min(0).max(1),
          y: z.number().min(0).max(1),
          page_number: z.number().int().min(1).max(drawing.page_count),
        })
        .safeParse(await request.json());
      if (!parsed.success) return error(422, 'validation');
      try {
        sessionStorage.setItem(`punchlist-demo-pin:${item.id}`, JSON.stringify(parsed.data));
      } catch {
        return error(503, 'demo_storage_unavailable');
      }
      persistMockItemPin(item, { ...item.pin!, ...parsed.data }, item.drawing);
      return HttpResponse.json(pinsFor(drawing.id).find((pin) => pin.punch_item_id === item.id));
    }),
    http.post(path('/projects/:projectId/drawings/upload-url'), async ({ request, params }) => {
      const fail = await pause('drawing-upload-url');
      if (fail) return fail;
      const projectId = String(params.projectId);
      const { user, role } = context(request, projectId);
      if (!user) return error(401, 'unauthorized');
      if (!role) return error(404, 'not_found');
      if (role !== 'admin') return error(403, 'forbidden');
      const body = (await request.json()) as {
        file_name: string;
        content_type: string;
        size_bytes: number;
      };
      if (body.content_type !== 'application/pdf' || !body.file_name.toLowerCase().endsWith('.pdf'))
        return error(422, 'file_type', { message: 'Drawings must be PDF files.' });
      if (body.size_bytes > MAX_DRAWING_BYTES)
        return error(422, 'file_too_large', { message: 'File is larger than 100 MB.' });
      const key = `drawings/${projectId}/${++sequence}.pdf`;
      pendingUploads.set(key, { projectId });
      return HttpResponse.json({
        upload_url: path(`/mock-storage/${encodeURIComponent(key)}`),
        method: 'PUT',
        headers: { 'Content-Type': 'application/pdf' },
        key,
        expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      });
    }),
    http.put(path('/mock-storage/:key'), async ({ request, params }) => {
      const fail = await pause('drawing-put');
      if (fail) return fail;
      const key = decodeURIComponent(String(params.key));
      if (!pendingUploads.has(key)) return error(404, 'not_found');
      if (request.headers.get('Content-Type') !== 'application/pdf')
        return error(415, 'wrong_content_type');
      const buffer = new Uint8Array(await request.arrayBuffer());
      if (buffer.byteLength > MAX_DRAWING_BYTES) return error(413, 'too_large');
      uploadedBytes.set(key, buffer);
      return new HttpResponse(null, { status: 200 });
    }),
    http.post(path('/projects/:projectId/drawings'), async ({ request, params }) => {
      const fail = await pause('drawing-confirm');
      if (fail) return fail;
      const projectId = String(params.projectId);
      const { user, role } = context(request, projectId);
      if (!user) return error(401, 'unauthorized');
      if (!role) return error(404, 'not_found');
      if (role !== 'admin') return error(403, 'forbidden');
      const body = (await request.json()) as { key: string; name: string };
      const pending = pendingUploads.get(body.key);
      if (!pending || pending.projectId !== projectId)
        return error(422, 'upload_invalid', {
          message: 'This upload does not belong to the project.',
        });
      const bytes = uploadedBytes.get(body.key);
      if (!bytes) return error(409, 'upload_missing', { message: 'Upload failed, retry?' });
      const pages = await pageCountOf(bytes);
      if (!pages) return error(422, 'file_type');
      const drawing: Drawing = {
        id: `d-${crypto.randomUUID()}`,
        project_id: projectId,
        name: body.name.trim() || 'Untitled',
        sheet_number: null,
        page_count: pages,
        file_size_bytes: bytes.byteLength,
        upload_date: new Date().toISOString(),
        uploaded_by: `${user.first_name} ${user.last_name}`,
        is_archived: false,
        thumbnail_url: null,
        item_count: 0,
      };
      await storeDemoDrawing({ id: drawing.id, drawing, bytes });
      drawings.set(drawing.id, drawing);
      files.set(drawing.id, bytes);
      pendingUploads.delete(body.key);
      uploadedBytes.delete(body.key);
      return HttpResponse.json(drawing, { status: 201 });
    }),
    http.get(path('/projects/:projectId/drawings'), async ({ request, params }) => {
      const fail = await pause('drawings');
      if (fail) return fail;
      const projectId = String(params.projectId);
      await restore();
      const { user, role, permissions } = context(request, projectId);
      if (!user) return error(401, 'unauthorized');
      if (!role) return error(404, 'not_found');
      if (!permissions.canViewDrawings) return error(404, 'not_found');
      return HttpResponse.json(
        [...drawings.values()]
          .filter((drawing) => drawing.project_id === projectId && !drawing.is_archived)
          .map((drawing) => ({
            ...drawing,
            item_count: pinsFor(drawing.id, user.id, permissions.canViewAllItems).length,
          })),
      );
    }),
  ];
}
