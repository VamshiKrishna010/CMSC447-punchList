import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ProjectTile } from './ProjectTile';
import { recentProjectIds } from './recentProjects';
import type { Dashboard } from './api';

// Up to three active projects: the user's recent visits first, then the latest updated.
// Counts come from the server, scoped to the items this member may see (SRS 4.3.4).
export function RecentProjects({ projects }: { projects: Dashboard['recent_projects'] }) {
  const { user } = useAuth();
  const visits = user ? recentProjectIds(user.id) : [];
  const rank = (id: string) => (visits.includes(id) ? visits.indexOf(id) : visits.length);
  const visible = [...projects]
    .sort((a, b) => rank(a.id) - rank(b.id) || b.updated_at.localeCompare(a.updated_at))
    .slice(0, 3);
  return (
    <section aria-labelledby="projects-heading" className="min-w-0">
      <div className="mb-3 flex min-h-11 items-center justify-between gap-2">
        <h2 id="projects-heading" className="t-h2">
          Recent Projects <span className="font-medium text-graphite">{visible.length}</span>
        </h2>
      </div>
      <div className="t-meta mb-3 flex items-center justify-between gap-3 text-graphite">
        <span>
          {visits.length ? 'Your recent visits, then latest updates' : 'Most recently updated'}
        </span>
        <Link to="/projects" className="flex min-h-11 items-center font-semibold text-navigation">
          View all projects
        </Link>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
        {visible.map((project) => (
          <ProjectTile key={project.id} project={project} />
        ))}
      </div>
    </section>
  );
}
