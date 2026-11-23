import { Link } from 'react-router-dom';
import { useNotifications } from '../shell/api';
import { useProjects } from './api';
import { timeAgo } from '../../lib/timeAgo';
import { ErrorState } from '../../components/ErrorState';

export function RecentActivity() {
  const query = useNotifications();
  const projects = useProjects();
  const items = (query.data?.items ?? [])
    .filter(
      (item) => item.project_id && projects.data?.some((project) => project.id === item.project_id),
    )
    .slice(0, 5);
  return (
    <section
      className="mt-6 rounded-tile border border-rule bg-paper"
      aria-labelledby="activity-heading"
    >
      <div className="flex items-center justify-between gap-3 border-b border-rule px-5 py-4">
        <div>
          <h2 id="activity-heading" className="t-h2">
            Recent Activity
          </h2>
          <p className="t-meta mt-1 text-graphite">Project updates from your notifications</p>
        </div>
        <Link
          to="/notifications"
          className="flex min-h-11 items-center text-sm font-semibold text-navigation"
        >
          View all
        </Link>
      </div>
      {query.isPending || projects.isPending ? (
        <p role="status" className="p-5 text-graphite">
          Loading activity…
        </p>
      ) : query.isError || projects.isError ? (
        <ErrorState
          message="Couldn't load recent activity."
          refetch={() => {
            void query.refetch();
            void projects.refetch();
          }}
        />
      ) : !items.length ? (
        <p className="p-5 text-graphite">No recent project updates.</p>
      ) : (
        <ul>
          {items.map((item) => (
            <li key={item.id} className="border-b border-rule last:border-0">
              <Link
                className="flex min-h-11 flex-col gap-1 px-5 py-4 hover:bg-hover"
                to={
                  item.punch_item_id
                    ? `/projects/${item.project_id}/items/${item.punch_item_id}`
                    : `/projects/${item.project_id}`
                }
              >
                <span className="t-meta">{item.message}</span>
                <span className="t-label text-graphite">{timeAgo(item.created_at)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
