import type { ProjectSummary } from '../lib/types';

// Development-only persistence. Production membership always comes from the API.
type Entry = {
  ownerId?: string;
  project: ProjectSummary;
  created_date: string;
  activity: { id: number; action: string; timestamp: string }[];
};
const key = 'punchlist-demo-projects-v1';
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
          status: entries[project.id].project.status,
          updated_at: entries[project.id].project.updated_at,
        }
      : project,
  );
  return [
    ...result,
    ...Object.values(entries)
      .filter((entry) => entry.ownerId === userId && !base.some((p) => p.id === entry.project.id))
      .map((entry) => entry.project),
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
