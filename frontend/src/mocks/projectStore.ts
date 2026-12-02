import type { ProjectRole, ProjectSummary } from '../lib/types';

// Development-only persistence. Production membership always comes from the API.
type Entry = {
  ownerId?: string;
  project: ProjectSummary;
  created_date: string;
  activity: { id: number; action: string; timestamp: string }[];
};
const key = 'punchlist-demo-projects-v1';
const membershipKey = 'punchlist-demo-memberships-v1';

function memberships(): Record<string, ProjectRole | null> {
  try {
    return JSON.parse(sessionStorage.getItem(membershipKey) ?? '{}');
  } catch {
    return {};
  }
}

export function demoProjectRole(userId: string, projectId: string, initial?: ProjectRole) {
  const role = memberships()[`${projectId}:${userId}`];
  return role === null ? undefined : (role ?? initial);
}

export function setDemoProjectRole(userId: string, projectId: string, role: ProjectRole | null) {
  const entries = memberships();
  entries[`${projectId}:${userId}`] = role;
  sessionStorage.setItem(membershipKey, JSON.stringify(entries));
}
function read(): Record<string, Entry> {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? '{}');
  } catch {
    return {};
  }
}
export function resetProjectState() {
  try {
    sessionStorage.removeItem(key);
    sessionStorage.removeItem(membershipKey);
  } catch {
    /* isolated tests */
  }
}
export function storedProject(id: string) {
  return read()[id];
}
export function mergeProjects(userId: string, base: ProjectSummary[]): ProjectSummary[] {
  const entries = read();
  const result = base.map((project) =>
    entries[project.id]
      ? {
          ...project,
          name: entries[project.id].project.name,
          description: entries[project.id].project.description,
          location: entries[project.id].project.location,
          start_date: entries[project.id].project.start_date,
          end_date: entries[project.id].project.end_date,
          updated_at: entries[project.id].project.updated_at,
        }
      : project,
  );
  return [
    ...result,
    ...Object.values(entries)
      .filter((entry) => entry.ownerId)
      .flatMap(({ project, ownerId }) => {
        const role = demoProjectRole(userId, project.id, ownerId === userId ? 'admin' : undefined);
        if (!role) return [];
        return [
          {
            ...project,
            my_role: role,
            access: {
              can_view_drawings: role !== 'collaborator',
              can_read_reports: role === 'admin',
            },
          },
        ];
      }),
  ];
}
export function storeProject(project: ProjectSummary, ownerId?: string) {
  const entries = read();
  const previous = entries[project.id];
  entries[project.id] = {
    ownerId: previous?.ownerId ?? ownerId,
    project,
    created_date:
      previous?.created_date ?? (ownerId ? project.updated_at : '2026-01-01T00:00:00.000Z'),
    activity: [
      {
        id: Date.now(),
        action: ownerId ? 'ProjectCreated' : 'ProjectUpdated',
        timestamp: project.updated_at,
      },
      ...(previous?.activity ?? []),
    ],
  };
  sessionStorage.setItem(key, JSON.stringify(entries));
}
