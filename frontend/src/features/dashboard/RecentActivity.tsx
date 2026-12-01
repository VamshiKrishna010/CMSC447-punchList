import { Link } from 'react-router-dom';
import { timeAgo } from '../../lib/timeAgo';
import { activityMessage, activityParts } from './activityMessage';
import type { ActivityEntry } from './api';

// Latest item changes across my projects, from activity history (SRS 4.13), newest first.
export function RecentActivity({ entries }: { entries: ActivityEntry[] }) {
  return (
    <section
      className="mt-6 rounded-tile border border-rule bg-paper"
      aria-labelledby="activity-heading"
    >
      <div className="border-b border-rule px-5 py-4">
        <h2 id="activity-heading" className="t-h2">
          Recent Activity
        </h2>
        <p className="t-meta mt-1 text-graphite">Latest changes across your projects</p>
      </div>
      {!entries.length ? (
        <p className="p-5 text-graphite">No changes in your projects yet.</p>
      ) : (
        <ul>
          {entries.map((entry) => {
            const { verb, suffix } = activityParts(entry);
            return (
              <li key={entry.id} className="border-b border-rule last:border-0">
                <Link
                  className="flex min-h-11 flex-col gap-1 px-5 py-4 hover:bg-hover"
                  to={`/projects/${entry.project.id}/items/${entry.item.id}`}
                  aria-label={`${activityMessage(entry)}, ${entry.project.name}, ${timeAgo(entry.timestamp)}`}
                >
                  <span className="t-meta">
                    <strong className="font-semibold">{entry.actor?.name ?? 'Someone'}</strong>{' '}
                    {verb}{' '}
                    <strong className="font-semibold">
                      #{entry.item.number} {entry.item.title}
                    </strong>
                    {suffix ? ` ${suffix}` : ''}
                  </span>
                  <span className="t-label text-graphite">
                    {entry.project.name} · {timeAgo(entry.timestamp)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
