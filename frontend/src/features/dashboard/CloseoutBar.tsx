import type { ProjectSummary } from '../../lib/types';

export function CloseoutBar({ counts }: { counts: ProjectSummary['counts'] }) {
  const segments = [
    { count: counts.closed, color: 'bg-closed' },
    { count: counts.ready_for_review, color: 'bg-review' },
    { count: counts.in_progress, color: 'bg-progress' },
    { count: counts.open, color: 'bg-open' },
  ];
  return (
    <div className="border-t border-rule p-3">
      {counts.total > 0 && (
        <div aria-hidden className="mb-2 flex h-1.5 gap-0.5">
          {segments
            .filter((segment) => segment.count > 0)
            .map((segment) => (
              <span
                key={segment.color}
                className={segment.color}
                style={{ flexGrow: segment.count, flexBasis: 0 }}
              />
            ))}
        </div>
      )}
      <p className="t-label text-graphite">
        {counts.total ? `${counts.closed} of ${counts.total} closed` : 'No items yet'}
      </p>
    </div>
  );
}
