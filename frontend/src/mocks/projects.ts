import { http, HttpResponse } from 'msw';
import { projectFormSchema } from '../features/projects/api';
import { projectsFor } from './data';
import { storedProject, storeProject } from './projectStore';
import type { CurrentUser, ProjectSummary } from '../lib/types';
type Deps = {
  path: (route: string) => string;
  currentUser: (request: Request) => CurrentUser | undefined;
  error: (status: number, code: string) => Response;
  pause: (name?: string) => Promise<Response | null>;
};
const detail = (project: ProjectSummary) => ({
  ...project,
  companies: [],
  created_date: storedProject(project.id)?.created_date ?? '2026-01-01T00:00:00.000Z',
});
export function projectHandlers({ path, currentUser, error, pause }: Deps) {
  return [
    http.post(path('/projects'), async ({ request }) => {
      const failure = await pause('project-save');
      if (failure) return failure;
      const user = currentUser(request);
      if (!user) return error(401, 'unauthorized');
      if (!user.can_create_projects) return error(403, 'forbidden');
      const body = projectFormSchema.safeParse(await request.json());
      if (!body.success) return error(422, 'validation');
      const project: ProjectSummary = {
        ...body.data,
        id: crypto.randomUUID(),
        is_archived: false,
        status: body.data.status,
        my_role: 'admin',
        access: { can_view_drawings: true, can_read_reports: true },
        counts: { open: 0, in_progress: 0, ready_for_review: 0, closed: 0, overdue: 0, total: 0 },
        thumbnail_url: null,
        updated_at: new Date().toISOString(),
      };
      storeProject(project, user.id);
      return HttpResponse.json(detail(project), { status: 201 });
    }),
    http.get(path('/projects/:projectId'), async ({ request, params }) => {
      const failure = await pause('project-detail');
      if (failure) return failure;
      const user = currentUser(request);
      if (!user) return error(401, 'unauthorized');
      const project = projectsFor(user.id).find((p) => p.id === params.projectId);
      return project ? HttpResponse.json(detail(project)) : error(404, 'not_found');
    }),
    http.patch(path('/projects/:projectId'), async ({ request, params }) => {
      const failure = await pause('project-save');
      if (failure) return failure;
      const user = currentUser(request);
      if (!user) return error(401, 'unauthorized');
      const project = projectsFor(user.id).find((p) => p.id === params.projectId);
      if (!project) return error(404, 'not_found');
      if (project.my_role !== 'admin' || project.is_archived) return error(403, 'forbidden');
      const body = projectFormSchema.safeParse(await request.json());
      if (!body.success) return error(422, 'validation');
      const updated = { ...project, ...body.data, updated_at: new Date().toISOString() };
      storeProject(updated);
      return HttpResponse.json(detail(updated));
    }),
    http.get(path('/projects/:projectId/activity'), async ({ request, params }) => {
      const failure = await pause('project-activity');
      if (failure) return failure;
      const user = currentUser(request);
      if (!user) return error(401, 'unauthorized');
      const project = projectsFor(user.id).find((p) => p.id === params.projectId);
      if (!project || project.my_role !== 'admin') return error(403, 'forbidden');
      return HttpResponse.json(
        (storedProject(project.id)?.activity ?? []).slice(0, 10).map((entry) => ({
          ...entry,
          punch_item_id: null,
          item_number: null,
          actor: null,
          details: null,
        })),
      );
    }),
  ];
}
