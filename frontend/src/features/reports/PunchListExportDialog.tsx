import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/ErrorState';
import { FormAlert } from '../../components/FormAlert';
import { api, ApiError } from '../../lib/apiClient';
import { PRIORITY_LABEL, STATUS_LABEL } from '../../lib/types';
import type { ProjectSummary } from '../../lib/types';
import { useAuth } from '../auth/AuthContext';
import { useProjects } from '../dashboard/api';
import { errorCopy } from '../items/errors';
import {
  fetchReportItems,
  filterReportItems,
  loadReportItem,
  reportBuilding,
} from './punchListReportData';
import type { ReportOptions } from './punchListReportData';

const field = 'min-h-11 w-full rounded-control border border-field bg-paper px-3';
const defaults: ReportOptions = {
  building: '',
  status: '',
  priority: '',
  assignee: '',
  from: '',
  to: '',
  photos: true,
  comments: true,
};

export function PunchListExportDialog({
  project,
  buttonLabel = 'Export Report',
}: {
  project: ProjectSummary;
  buttonLabel?: string;
}) {
  const { user } = useAuth();
  const projectsQuery = useProjects();
  const projects = projectsQuery.data?.filter((candidate) => candidate.my_role === 'admin') ?? [];
  const [open, setOpen] = useState(false);
  const [projectId, setProjectId] = useState(project.id);
  const [options, setOptions] = useState(defaults);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [result, setResult] = useState('');
  const controller = useRef<AbortController | null>(null);
  const active = projects.find((candidate) => candidate.id === projectId);
  const list = useQuery({
    queryKey: ['punch-list-export-items', user?.id, projectId],
    enabled: open && !!active,
    queryFn: ({ signal }) => fetchReportItems(projectId, signal),
  });

  useEffect(() => () => controller.current?.abort(), []);

  if (project.my_role !== 'admin') return null;
  const items = list.data ?? [];
  const buildings = active
    ? [...new Set(items.map((item) => reportBuilding(active, item)).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b),
      )
    : [];
  const assignees = new Map(
    items.flatMap((item) =>
      item.assignee_id && item.assignee
        ? [[item.assignee_id, `${item.assignee.name} / ${item.assignee.company}`] as const]
        : [],
    ),
  );
  const matching = active ? filterReportItems(active, items, options) : [];
  const count = selectedOnly
    ? matching.filter((item) => selected.has(item.id)).length
    : matching.length;
  const invalidDates = !!options.from && !!options.to && options.from > options.to;

  function update<K extends keyof ReportOptions>(key: K, value: ReportOptions[K]) {
    setOptions((previous) => ({ ...previous, [key]: value }));
    setResult('');
  }

  async function generate() {
    if (
      !active ||
      !user ||
      !list.isSuccess ||
      invalidDates ||
      controller.current ||
      (selectedOnly && !selected.size)
    )
      return;
    const job = new AbortController();
    controller.current = job;
    setBusy(true);
    setFailure('');
    setResult('');
    try {
      const settings = { ...options, selected: selectedOnly ? selected : undefined };
      // Authorize the export through the existing Admin-only endpoint before loading details.
      await api(`/projects/${active.id}/exports`, { signal: job.signal });
      const entries = filterReportItems(
        active,
        await fetchReportItems(active.id, job.signal),
        settings,
      );
      if (entries.length > 5000) throw new ApiError(422, 'too_many_items');
      const [layout, logoResponse] = await Promise.all([
        import('./punchListPdf'),
        fetch(`${import.meta.env.BASE_URL}umbc-primary-logo.png`, { signal: job.signal }),
      ]);
      if (!logoResponse.ok)
        throw new Error('The UMBC logo could not be loaded. Refresh and try again.');
      const includedBuildings = new Set(
        entries.map((item) => reportBuilding(active, item)).filter(Boolean),
      );
      const date = new Date();
      const { bytes, missingPhotos } = await layout.createPunchListPdf({
        project: active,
        building:
          options.building ||
          (includedBuildings.size > 1 ? 'Multiple buildings' : ([...includedBuildings][0] ?? '')),
        generatedBy: `${user.first_name} ${user.last_name}`,
        date,
        entries,
        loadItem: (item) => loadReportItem(item, settings, job.signal),
        logo: await logoResponse.arrayBuffer(),
        signal: job.signal,
      });
      job.signal.throwIfAborted();
      const url = URL.createObjectURL(
        new Blob([Uint8Array.from(bytes)], { type: 'application/pdf' }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = layout.punchListFilename(active.name, date);
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setResult(
        missingPhotos
          ? `Report downloaded. ${missingPhotos} ${missingPhotos === 1 ? 'photo could' : 'photos could'} not be embedded.`
          : 'Report downloaded.',
      );
    } catch (error) {
      if (!job.signal.aborted) {
        setFailure(
          error instanceof ApiError
            ? error.status === 404
              ? 'An item or project is no longer available. Refresh and try again.'
              : errorCopy(error)
            : 'The PDF could not be generated. Check your connection and try again.',
        );
      }
    } finally {
      controller.current = null;
      if (!job.signal.aborted) setBusy(false);
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setOpen(next);
        if (next) {
          setProjectId(project.id);
          setOptions(defaults);
          setSelected(new Set());
          setSelectedOnly(false);
          setFailure('');
          setResult('');
        }
      }}
    >
      <Dialog.Trigger asChild>
        <Button>{buttonLabel}</Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-30 bg-ink/40" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-40 max-h-[90vh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-tile border border-rule bg-paper p-5 shadow-lg">
          <Dialog.Title className="t-h2">Export Punch List Report</Dialog.Title>
          <Dialog.Description className="t-meta mb-4 text-graphite">
            Choose the items and details to include in the PDF.
          </Dialog.Description>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void generate();
            }}
          >
            <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                Project
                <select
                  className={field}
                  value={projectId}
                  onChange={(event) => {
                    setProjectId(event.target.value);
                    setSelected(new Set());
                    setOptions((previous) => ({ ...previous, building: '', assignee: '' }));
                    setResult('');
                  }}
                >
                  {projects.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                Building
                <select
                  className={field}
                  value={options.building}
                  onChange={(event) => update('building', event.target.value)}
                >
                  <option value="">All buildings</option>
                  {buildings.map((building) => (
                    <option key={building}>{building}</option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                Status
                <select
                  className={field}
                  value={options.status}
                  onChange={(event) => update('status', event.target.value)}
                >
                  <option value="">All statuses</option>
                  {Object.entries(STATUS_LABEL).map(([status, label]) => (
                    <option key={status} value={status}>
                      {label}
                    </option>
                  ))}
                  <option value="overdue">Overdue</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                Priority
                <select
                  className={field}
                  value={options.priority}
                  onChange={(event) => update('priority', event.target.value)}
                >
                  <option value="">All priorities</option>
                  {Object.entries(PRIORITY_LABEL).map(([priority, label]) => (
                    <option key={priority} value={priority}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                Assigned employee or contractor
                <select
                  className={field}
                  value={options.assignee}
                  onChange={(event) => update('assignee', event.target.value)}
                >
                  <option value="">All assignees</option>
                  <option value="unassigned">Unassigned</option>
                  {[...assignees].map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                Items
                <select
                  className={field}
                  value={selectedOnly ? 'selected' : 'all'}
                  onChange={(event) => setSelectedOnly(event.target.value === 'selected')}
                >
                  <option value="all">All matching items</option>
                  <option value="selected">Selected items</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                Created from
                <input
                  className={field}
                  type="date"
                  max={options.to || undefined}
                  value={options.from}
                  onChange={(event) => update('from', event.target.value)}
                />
              </label>
              <label className="grid gap-1 text-sm">
                Created through
                <input
                  className={field}
                  type="date"
                  min={options.from || undefined}
                  value={options.to}
                  onChange={(event) => update('to', event.target.value)}
                />
              </label>
              {selectedOnly && (
                <fieldset className="max-h-44 overflow-y-auto rounded-control border border-rule px-3 pb-2 sm:col-span-2">
                  <legend className="px-1 text-sm">Select punch items</legend>
                  {matching.map((item) => (
                    <label key={item.id} className="flex min-h-9 items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={selected.has(item.id)}
                        onChange={(event) => {
                          const next = new Set(selected);
                          if (event.target.checked) next.add(item.id);
                          else next.delete(item.id);
                          setSelected(next);
                        }}
                      />
                      #{item.item_number} {item.title}
                    </label>
                  ))}
                </fieldset>
              )}
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={options.photos}
                  onChange={(event) => update('photos', event.target.checked)}
                />{' '}
                Include photographs
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={options.comments}
                  onChange={(event) => update('comments', event.target.checked)}
                />{' '}
                Include comments and resolution notes
              </label>
            </fieldset>
            {list.isPending && active && (
              <p role="status" className="mt-3">
                Loading punch items…
              </p>
            )}
            {list.isError && (
              <ErrorState message="Could not load project punch items." refetch={list.refetch} />
            )}
            {invalidDates && <FormAlert>Choose an end date on or after the start date.</FormAlert>}
            {failure && <FormAlert>{failure}</FormAlert>}
            {result && (
              <p role="status" className="mt-3">
                {result}
              </p>
            )}
            <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
              {list.isSuccess && (
                <span className="mr-auto text-sm">
                  {count} {count === 1 ? 'item' : 'items'} in report
                </span>
              )}
              <Dialog.Close asChild>
                <Button disabled={busy}>Close</Button>
              </Dialog.Close>
              <Button
                type="submit"
                variant="primary"
                loading={busy}
                loadingLabel="Generating PDF…"
                disabled={
                  !active || !list.isSuccess || invalidDates || (selectedOnly && count === 0)
                }
              >
                Download PDF
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
