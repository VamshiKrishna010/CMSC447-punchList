import { useState } from 'react';
import type { ReactNode } from 'react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/ErrorState';
import { FormAlert } from '../../components/FormAlert';
import { StatusChip } from '../../components/StatusChip';
import { OverdueTag } from '../../components/OverdueTag';
import { CATEGORY_LABEL, PRIORITY_LABEL } from '../../lib/types';
import type { ProjectSummary, PunchItem } from '../../lib/types';
import { daysOverdue, dueLabel, toISODate } from '../../lib/dates';
import { timeAgo } from '../../lib/timeAgo';
import { ItemActions } from '../projects/ProjectActions';
import { useProjectAccess } from '../projects/useProjectAccess';
import {
  useAddComment,
  useItem,
  useItemComments,
  useItemHistory,
  useMembers,
  useUpdateItem,
} from './api';
import type { ItemHistoryEntry } from './api';
import { errorCopy } from './errors';
import { ItemPhotos } from './ItemPhotos';

const inputClass = 'min-h-11 rounded-control border-[1.5px] border-field bg-paper px-3';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="t-meta text-graphite">{label}</dt>
      <dd className="mt-1">{children}</dd>
    </div>
  );
}

export function ItemDetail({ project, itemId }: { project: ProjectSummary; itemId: string }) {
  const query = useItem(itemId);
  if (query.isPending)
    return (
      <p role="status" className="p-6">
        Loading item…
      </p>
    );
  if (query.isError || query.data.project_id !== project.id)
    return <ErrorState message="Couldn't load this punch item." refetch={query.refetch} />;
  const item = query.data;
  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 sm:px-6">
      <PageHeader kicker={project.name} title={`#${item.item_number} ${item.title}`} />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="grid content-start gap-6">
          <section
            aria-label="Item details"
            className="rounded-tile border border-rule bg-paper p-5"
          >
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Fact label="Status">
                <StatusChip status={item.status} />
              </Fact>
              <Fact label="Due">
                {item.is_overdue && item.due_date ? (
                  <OverdueTag days={daysOverdue(item.due_date)} />
                ) : (
                  dueLabel(item.due_date, item.status)
                )}
              </Fact>
              <Fact label="Priority">{PRIORITY_LABEL[item.priority]}</Fact>
              <Fact label="Category">{CATEGORY_LABEL[item.category]}</Fact>
              <Fact label="Location">{item.location ?? 'Not set'}</Fact>
              <Fact label="Drawing">{item.drawing?.name ?? 'No drawing pin'}</Fact>
              <Fact label="Assignee">
                {item.assignee ? `${item.assignee.name} (${item.assignee.company})` : 'Unassigned'}
              </Fact>
              <Fact label="Created by">{item.created_by.name}</Fact>
              <Fact label="Photos and videos">{item.media_count}</Fact>
            </dl>
            {item.description && <p className="mt-5 whitespace-pre-line">{item.description}</p>}
            <ItemActions projectId={project.id} item={item} />
            {item.pin && <ViewOnDrawing project={project} item={item} />}
          </section>
          <ItemPhotos
            key={item.id}
            itemId={item.id}
            photos={item.media.filter((entry) => entry.media_type === 'image')}
            canUpload={!item.is_voided && !project.is_archived}
            canModerate={project.my_role === 'admin' && !project.is_archived}
            readOnly={project.is_archived}
          />
          <AssignPanel project={project} item={item} />
          <Comments item={item} />
        </div>
        <History itemId={item.id} />
      </div>
    </div>
  );
}

function ViewOnDrawing({ project, item }: { project: ProjectSummary; item: PunchItem }) {
  const access = useProjectAccess(project.id, item);
  if (!item.pin || !access.permissions.canViewDrawings) return null;
  return (
    <Button
      to={`/projects/${project.id}/drawings/${item.pin.drawing_id}?page=${item.pin.page_number}&pin=${encodeURIComponent(item.pin.id)}`}
    >
      View on Drawing
    </Button>
  );
}

// SRS 4.8 / Use Case 3: pick a project member and a due date of today or later.
function AssignPanel({ project, item }: { project: ProjectSummary; item: PunchItem }) {
  const { permissions } = useProjectAccess(project.id, item);
  const allowed = permissions.canAssignItems && !item.is_voided && item.status !== 'completed';
  const members = useMembers(project.id, allowed);
  const update = useUpdateItem(item.id);
  const [assignee, setAssignee] = useState(item.assignee_id ?? '');
  const [due, setDue] = useState(item.due_date ?? '');
  if (!allowed) return null;
  const today = toISODate(new Date());
  const pastDue = !!due && due !== item.due_date && due < today;
  return (
    <section aria-label="Assignment" className="rounded-tile border border-rule bg-paper p-5">
      <h2 className="t-strong mb-3">Assignment</h2>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (pastDue) return;
          update.mutate({
            version: item.version,
            assignee_id: assignee || null,
            due_date: due || null,
          });
        }}
      >
        <label className="grid gap-1 text-sm">
          Assignee
          <select
            className={inputClass}
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
          >
            <option value="">Unassigned</option>
            {(members.data ?? []).map((member) => (
              <option key={member.user_id} value={member.user_id}>
                {member.first_name} {member.last_name} · {member.company.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Due date
          <input
            type="date"
            className={inputClass}
            min={due === item.due_date ? undefined : today}
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
        </label>
        <Button type="submit" loading={update.isPending}>
          Save assignment
        </Button>
      </form>
      {pastDue && <p className="t-meta mt-2">Due date cannot be in the past.</p>}
      {update.isError && (
        <div className="mt-3">
          <FormAlert>{errorCopy(update.error)}</FormAlert>
        </div>
      )}
    </section>
  );
}

// SRS 4.10: discussion thread in time order; any project member may comment.
function Comments({ item }: { item: PunchItem }) {
  const comments = useItemComments(item.id);
  const add = useAddComment(item.id);
  const [body, setBody] = useState('');
  return (
    <section aria-label="Comments" className="rounded-tile border border-rule bg-paper p-5">
      <h2 className="t-strong mb-3">Comments</h2>
      {comments.isError ? (
        <ErrorState message="Couldn't load comments." refetch={comments.refetch} />
      ) : !comments.data?.length ? (
        <p className="t-meta text-graphite">
          {comments.isPending ? 'Loading comments…' : 'No comments yet.'}
        </p>
      ) : (
        <ul className="grid gap-3">
          {comments.data.map((comment) => (
            <li key={comment.id} className="border-b border-rule pb-3 last:border-0">
              <p className="t-meta text-graphite">
                <span className="font-semibold text-ink">{comment.author.name}</span> ·{' '}
                {timeAgo(comment.created_at)}
                {comment.is_edited && ' · edited'}
              </p>
              <p className="mt-1 whitespace-pre-line">{comment.body}</p>
            </li>
          ))}
        </ul>
      )}
      {!item.is_voided && (
        <form
          className="mt-4 grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (body.trim()) add.mutate({ body: body.trim() }, { onSuccess: () => setBody('') });
          }}
        >
          <label className="t-strong grid gap-2">
            Add a comment
            <textarea
              className="min-h-20 rounded-control border-[1.5px] border-field bg-paper p-3"
              maxLength={1000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </label>
          <div>
            <Button type="submit" loading={add.isPending} disabled={!body.trim()}>
              Post comment
            </Button>
          </div>
          {add.isError && <FormAlert>{errorCopy(add.error)}</FormAlert>}
        </form>
      )}
    </section>
  );
}

const ACTION_LABEL: Record<string, string> = {
  Created: 'created the item',
  Edited: 'edited details',
  Assigned: 'changed the assignment',
  StatusChanged: 'changed the status',
  Reopened: 'reopened the item',
  Commented: 'commented',
  CommentEdited: 'edited a comment',
  MediaAdded: 'added a photo or video',
  MediaRemoved: 'removed a photo or video',
  MarkupAdded: 'added a markup',
  PinMoved: 'moved the pin',
  Voided: 'voided the item',
};

function describeChanges(entry: ItemHistoryEntry) {
  const changes = entry.details?.changes as Record<string, [unknown, unknown]> | undefined;
  if (!changes) return null;
  return Object.entries(changes)
    .filter(([field]) => field !== 'assignee_id')
    .map(
      ([field, [from, to]]) =>
        `${field.replace('_', ' ')}: ${String(from ?? 'none')} → ${String(to ?? 'none')}`,
    )
    .join('; ');
}

// SRS 4.13.2: the item's history as a timeline, newest first.
function History({ itemId }: { itemId: string }) {
  const history = useItemHistory(itemId);
  return (
    <section aria-label="History" className="h-fit rounded-tile border border-rule bg-paper p-5">
      <h2 className="t-strong mb-3">History</h2>
      {history.isError ? (
        <ErrorState message="Couldn't load the history." refetch={history.refetch} />
      ) : history.isPending ? (
        <p className="t-meta text-graphite">Loading history…</p>
      ) : (
        <ol className="grid gap-3">
          {history.data.map((entry) => (
            <li key={entry.id} className="border-l-2 border-rule pl-3">
              <p>
                <span className="font-semibold">{entry.actor?.name ?? 'PunchList'}</span>{' '}
                {ACTION_LABEL[entry.action] ?? entry.action}
              </p>
              {describeChanges(entry) && (
                <p className="t-meta text-graphite">{describeChanges(entry)}</p>
              )}
              <p className="t-meta text-graphite">
                <time dateTime={entry.timestamp}>{new Date(entry.timestamp).toLocaleString()}</time>
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
