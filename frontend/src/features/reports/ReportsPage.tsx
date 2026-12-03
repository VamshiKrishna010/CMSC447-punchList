import { useState } from 'react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/ErrorState';
import { FormAlert } from '../../components/FormAlert';
import type { ProjectSummary } from '../../lib/types';
import { useExports, useStartExport } from '../items/api';
import type { ExportJob } from '../items/api';
import { errorCopy } from '../items/errors';
import { PunchListExportDialog } from './PunchListExportDialog';

const REPORTS: Record<
  Exclude<ExportJob['kind'], 'drawing_pdf'>,
  { title: string; description: string }
> = {
  summary: {
    title: 'Punch List Summary',
    description:
      'Counts by status and category, percent completed, overdue items, and every item by number.',
  },
  assignee_overdue: {
    title: 'Assignee / Overdue',
    description:
      'Open and in-progress work per assignee and company, with overdue items, most overdue first.',
  },
};
const KIND_LABEL: Record<ExportJob['kind'], string> = {
  summary: 'Punch List Summary',
  assignee_overdue: 'Assignee / Overdue',
  drawing_pdf: 'Annotated drawing',
};

// SRS 4.14.4 / Use Case 7: generate in the background, then download within 24 hours.
export function ReportsPage({ project }: { project: ProjectSummary }) {
  const jobs = useExports(project.id);
  const start = useStartExport(project.id);
  const [format, setFormat] = useState<ExportJob['format']>('pdf');
  return (
    <div className="mx-auto max-w-[1000px] px-4 py-6 sm:px-6">
      <PageHeader kicker={project.name} title="Reports" />
      <fieldset className="mb-4 flex flex-wrap items-center gap-4">
        <legend className="t-strong mb-2">Format</legend>
        {(['pdf', 'csv'] as const).map((value) => (
          <label key={value} className="flex min-h-11 items-center gap-2">
            <input
              type="radio"
              name="format"
              className="size-5"
              checked={format === value}
              onChange={() => setFormat(value)}
            />
            {value.toUpperCase()}
          </label>
        ))}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        {Object.entries(REPORTS).map(([kind, report]) => (
          <section key={kind} className="rounded-tile border border-rule bg-paper p-5">
            <h2 className="t-strong">{report.title}</h2>
            <p className="t-meta mt-2 mb-4 text-graphite">{report.description}</p>
            {kind === 'summary' && format === 'pdf' && project.my_role === 'admin' ? (
              <PunchListExportDialog project={project} buttonLabel="Generate PDF" />
            ) : (
              <Button
                loading={start.isPending && start.variables?.kind === kind}
                onClick={() => start.mutate({ kind: kind as ExportJob['kind'], format })}
              >
                Generate {format.toUpperCase()}
              </Button>
            )}
          </section>
        ))}
      </div>
      {start.isError && (
        <div className="mt-4">
          <FormAlert>{errorCopy(start.error)}</FormAlert>
        </div>
      )}
      <h2 className="t-strong mt-8 mb-3">Recent exports</h2>
      <section aria-label="Recent exports" className="rounded-tile border border-rule bg-paper">
        {jobs.isError ? (
          <ErrorState message="Couldn't load exports." refetch={jobs.refetch} />
        ) : !jobs.data?.length ? (
          <p className="t-meta p-5 text-graphite">
            {jobs.isPending ? 'Loading exports…' : 'No exports yet.'}
          </p>
        ) : (
          <ul>
            {jobs.data.map((job) => (
              <li
                key={job.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-5 py-3.5 last:border-0"
              >
                <div>
                  <p className="t-strong">
                    {KIND_LABEL[job.kind]} ({job.format.toUpperCase()})
                  </p>
                  <p className="t-meta text-graphite">
                    {new Date(job.created_at).toLocaleString()} · {job.item_count} items
                  </p>
                </div>
                {job.status === 'ready' && job.download_url ? (
                  <a
                    className="font-semibold underline underline-offset-[3px]"
                    href={job.download_url}
                    download={job.file_name ?? undefined}
                  >
                    Download
                  </a>
                ) : job.status === 'ready' ? (
                  <span className="t-meta text-graphite">Expired</span>
                ) : job.status === 'failed' ? (
                  <span className="t-meta">Export failed</span>
                ) : (
                  <span role="status" className="t-meta text-graphite">
                    Preparing your file…
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
