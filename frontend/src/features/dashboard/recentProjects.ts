// Optional, per-user visit history; project membership always comes from the API.
export function recentProjectIds(userId: string): string[] {
  try {
    const value: unknown = JSON.parse(
      sessionStorage.getItem(`punchlist-recent-projects:${userId}`) ?? '[]',
    );
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberProject(userId: string, projectId: string) {
  try {
    const ids = [projectId, ...recentProjectIds(userId).filter((id) => id !== projectId)].slice(
      0,
      20,
    );
    sessionStorage.setItem(`punchlist-recent-projects:${userId}`, JSON.stringify(ids));
  } catch {
    // The workspace remains usable when browser storage is disabled.
  }
}
