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

// SRS 4.9: Open -> In progress -> Completed (or Open -> Completed). Reopen needs a reason.
// The server enforces every rule; these controls only hide what the role can't do.
export function ItemActions({ projectId, item }: { projectId: string; item: PunchItem }) {
  const { permissions } = useProjectAccess(projectId, item);
  const change = useChangeStatus(item.id);
  const [mode, setMode] = useState<'complete' | 'reopen' | null>(null);
  const [text, setText] = useState('');
  const [missing, setMissing] = useState(false);
  if (item.is_voided)
    return <p className="t-meta my-5 text-graphite">Voided: {item.void_reason}</p>;
  const submit = (status: PunchItem['status'], extra: { note?: string; reason?: string } = {}) =>
    change.mutate(
      { version: item.version, status, ...extra },
      {
        onSuccess: () => {
          setMode(null);
          setText('');
        },
      },
    );
  return (
    <div className="my-5 grid gap-3">
      <div className="flex flex-wrap gap-3">
        {permissions.canUpdateItems && item.status === 'open' && (
          <Button loading={change.isPending} onClick={() => submit('in_progress')}>
            Start work
          </Button>
        )}
        {permissions.canUpdateItems && item.status !== 'completed' && (
          <Button variant="primary" onClick={() => setMode('complete')}>
            Mark completed
          </Button>
        )}
        {permissions.canReopenItems && item.status === 'completed' && (
          <Button onClick={() => setMode('reopen')}>Reopen</Button>
        )}
      </div>
      {mode === 'complete' && (
        <form
          className="grid max-w-xl gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            submit('completed', text.trim() ? { note: text.trim() } : {});
          }}
        >
          <label className="t-strong grid gap-2">
            Completion note (optional)
            <textarea
              className={fieldClass}
              maxLength={1000}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <div className="flex gap-3">
            <Button type="submit" variant="primary" loading={change.isPending}>
              Confirm completed
            </Button>
            <Button variant="quiet" onClick={() => setMode(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {mode === 'reopen' && (
        <form
          className="grid max-w-xl gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setMissing(!text.trim());
            if (text.trim()) submit('open', { reason: text.trim() });
          }}
        >
          <label className="t-strong grid gap-2">
            Reason for reopening
            <textarea
              className={fieldClass}
              maxLength={1000}
              aria-invalid={missing}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          {missing && <p className="t-meta">Enter a reason for reopening the item.</p>}
          <div className="flex gap-3">
            <Button type="submit" variant="primary" loading={change.isPending}>
              Confirm reopen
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
