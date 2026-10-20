import { http, HttpResponse } from 'msw';
import { projectsFor } from './data';
import { planThumbnail } from './thumbnails';
import type { CurrentUser, Drawing, ProjectRole } from '../lib/types';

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

function seed() {
  drawings = new Map();
  pendingUploads = new Map();
  uploadedBytes = new Map();
}
seed();
export const resetDrawingState = seed;

const roleOf = (userId: string, projectId: string): ProjectRole | undefined =>
  projectsFor(userId).find((project) => project.id === projectId)?.my_role;

function pageCountOf(bytes: Uint8Array): number {
  const text = new TextDecoder('latin1').decode(bytes);
  const matches = text.match(/\/Type\s*\/Page[^s]/g);
  return matches?.length ? matches.length : 1;
}

export function drawingHandlers({ path, currentUser, error, pause }: Deps) {
  const context = (request: Request, projectId: string) => {
    const user = currentUser(request);
    const role = user && roleOf(user.id, projectId);
    return { user, role };
  };

  return [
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
        return error(422, 'upload_invalid', { message: 'This upload does not belong to the project.' });
      const bytes = uploadedBytes.get(body.key);
      if (!bytes) return error(409, 'upload_missing', { message: 'Upload failed, retry?' });
      const drawing: Drawing = {
        id: `d${++sequence}`,
        project_id: projectId,
        name: body.name.trim() || 'Untitled',
        sheet_number: null,
        page_count: pageCountOf(bytes),
        file_size_bytes: bytes.byteLength,
        upload_date: new Date().toISOString(),
        uploaded_by: `${user.first_name} ${user.last_name}`,
        is_archived: false,
        thumbnail_url: planThumbnail('0 0 800 600'),
        item_count: 0,
      };
      drawings.set(drawing.id, drawing);
      pendingUploads.delete(body.key);
      uploadedBytes.delete(body.key);
      return HttpResponse.json(drawing, { status: 201 });
    }),
    http.get(path('/projects/:projectId/drawings'), async ({ request, params }) => {
      const fail = await pause('drawings');
      if (fail) return fail;
      const projectId = String(params.projectId);
      const { user, role } = context(request, projectId);
      if (!user) return error(401, 'unauthorized');
      if (!role) return error(404, 'not_found');
      return HttpResponse.json(
        [...drawings.values()].filter((drawing) => drawing.project_id === projectId && !drawing.is_archived),
      );
    }),
  ];
}
