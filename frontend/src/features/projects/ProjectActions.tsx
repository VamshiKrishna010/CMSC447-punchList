import { useState } from 'react';
import { Button } from '../../components/Button';
import { FormAlert } from '../../components/FormAlert';
import { ProjectPermission } from './ProjectPermission';
import { useProjectAccess } from './useProjectAccess';
import { useChangeStatus } from '../items/api';
import { errorCopy } from '../items/errors';
import type { PunchItem } from '../../lib/types';

export function ProjectActions({ projectId }: { projectId: string }) {
  return (
    <div className="my-5 flex flex-wrap gap-3">
      <ProjectPermission projectId={projectId} permission="canViewAllItems">
        <Button to={`/projects/${projectId}/items`}>Punch Items</Button>
      </ProjectPermission>
      <ProjectPermission projectId={projectId} permission="canViewDrawings">
        <Button to={`/projects/${projectId}/drawings`}>Drawings</Button>
      </ProjectPermission>
      <ProjectPermission projectId={projectId} permission="canManagePermissions">
        <Button to={`/projects/${projectId}/members`}>Manage Permissions</Button>
      </ProjectPermission>
    </div>
  );
}

const fieldClass = 'min-h-24 w-full rounded-control border-[1.5px] border-field bg-paper p-3';

type Mode = 'submit' | 'approve' | 'reject' | 'reopen';

const FORM: Record<
  Mode,
  {
    status: PunchItem['status'];
    confirm: string;
    field?: { label: string; required: boolean; missing?: string };
    prompt?: (item: PunchItem) => string;
  }
> = {
  submit: {
    status: 'ready_for_review',
    confirm: 'Confirm submit for review',
    // SRS 4.9.3: an optional completion note goes with the finished work.
    field: { label: 'Completion note (optional)', required: false },
  },
  approve: {
    status: 'closed',
    confirm: 'Confirm approve',
    prompt: (item) => `Approve #${item.item_number} and close it?`,
  },
  reject: {
    status: 'in_progress',
    confirm: 'Confirm reject',
    field: {
      label: 'Reason for rejecting',
      required: true,
      missing: 'Enter a reason for rejecting the item.',
    },
  },
  reopen: {
    status: 'open',
    confirm: 'Confirm reopen',
    field: {
      label: 'Reason for reopening',
      required: true,
      missing: 'Enter a reason for reopening the item.',
    },
  },
};

// SCRUM-89 / SCRUM-95: Open -> In progress -> Ready for review -> Closed. The assignee, a Power
// Collaborator, or an Admin starts work and submits it for review; only an Admin approves,
// rejects (with a reason), or reopens a Closed item (with a reason). The server enforces every
// rule; these controls only hide what the role can't do.
export function ItemActions({ projectId, item }: { projectId: string; item: PunchItem }) {
  const { permissions } = useProjectAccess(projectId, item);
  const change = useChangeStatus(item.id);
  const [mode, setMode] = useState<Mode | null>(null);
  const [text, setText] = useState('');
  const [missing, setMissing] = useState(false);
  if (item.is_voided)
    return <p className="t-meta my-5 text-graphite">Voided: {item.void_reason}</p>;
  const open = (next: Mode) => {
    change.reset();
    setMode(next);
    setText('');
    setMissing(false);
  };
  const form = mode ? FORM[mode] : null;
  const canWork = permissions.canUpdateItems;
  const review = permissions.canReviewItems && item.status === 'ready_for_review';
  return (
    <div className="my-5 grid gap-3">
      <div className="flex flex-wrap gap-3">
        {canWork && item.status === 'open' && (
          <Button
            loading={change.isPending && !mode}
            onClick={() =>
              change.mutate(
                { version: item.version, status: 'in_progress' },
                { onSuccess: () => setMode(null) },
              )
            }
          >
            Start work
          </Button>
        )}
        {canWork && (item.status === 'open' || item.status === 'in_progress') && (
          <Button variant="primary" onClick={() => open('submit')}>
            Submit for Review
          </Button>
        )}
        {review && (
          <>
            <Button variant="primary" onClick={() => open('approve')}>
              Approve
            </Button>
            <Button onClick={() => open('reject')}>Reject</Button>
          </>
        )}
        {permissions.canReopenItems && item.status === 'closed' && (
          <Button onClick={() => open('reopen')}>Reopen</Button>
        )}
      </div>
      {item.status === 'ready_for_review' && !permissions.canReviewItems && (
        <p className="t-meta text-graphite">Waiting for an Admin to review this item.</p>
      )}
      {item.status === 'closed' && (
        <p className="t-meta text-graphite">
          Closed{item.closed_by ? ` by ${item.closed_by.name}` : ''}
          {item.completed_at ? ` on ${new Date(item.completed_at).toLocaleDateString()}` : ''}.
          {!permissions.canReopenItems &&
            ' Status changes are locked; only an Admin can reopen it.'}
        </p>
      )}
      {mode && form && (
        <form
          aria-label={form.confirm.replace('Confirm ', '')}
          className="grid max-w-xl gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const value = text.trim();
            if (form.field?.required && !value) {
              setMissing(true);
              return;
            }
            const extra =
              mode === 'submit' ? (value ? { note: value } : {}) : value ? { reason: value } : {};
            change.mutate(
              { version: item.version, status: form.status, ...extra },
              {
                onSuccess: () => {
                  setMode(null);
                  setText('');
                },
              },
            );
          }}
        >
          {form.prompt && <p className="t-strong">{form.prompt(item)}</p>}
          {form.field && (
            <label className="t-strong grid gap-2">
              {form.field.label}
              <textarea
                className={fieldClass}
                maxLength={1000}
                aria-invalid={missing}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setMissing(false);
                }}
              />
            </label>
          )}
          {missing && form.field?.missing && <p className="t-meta">{form.field.missing}</p>}
          <div className="flex gap-3">
            <Button type="submit" variant="primary" loading={change.isPending}>
              {form.confirm}
            </Button>
            <Button variant="quiet" onClick={() => setMode(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {change.isError && <FormAlert>{errorCopy(change.error)}</FormAlert>}
    </div>
  );
}
