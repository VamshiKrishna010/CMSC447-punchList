import {
  ChatCircleIcon,
  CircleHalfIcon,
  ClockCountdownIcon,
  FileArrowDownIcon,
  UserPlusIcon,
} from '@phosphor-icons/react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/ErrorState';
import { FormAlert } from '../../components/FormAlert';
import { Skeleton } from '../../components/Skeleton';
import { timeAgo } from '../../lib/timeAgo';
import { useNotifications, useReadAll, useReadNotification } from './api';

const icons = {
  assigned: UserPlusIcon,
  reassigned: UserPlusIcon,
  status_changed: CircleHalfIcon,
  commented: ChatCircleIcon,
  mentioned: ChatCircleIcon,
  due_soon: ClockCountdownIcon,
  overdue: ClockCountdownIcon,
  export_ready: FileArrowDownIcon,
};
export function NotificationList({ onNavigate }: { onNavigate: () => void }) {
  const query = useNotifications();
  const items = query.data?.items ?? [];
  const read = useReadNotification();
  const readAll = useReadAll();
  const navigate = useNavigate();
  return (
    <section aria-label="Notifications">
      <div className="flex items-center justify-between gap-2 border-b border-rule px-4 py-2">
        <h2 className="t-h2">Notifications</h2>
        {!!query.data?.unread_count && (
          <Button variant="quiet" loading={readAll.isPending} onClick={() => readAll.mutate()}>
            Mark all as read
          </Button>
        )}
      </div>
      {(read.isError || readAll.isError) && (
        <div className="p-3">
          <FormAlert>Couldn't mark the notification as read. Try again.</FormAlert>
        </div>
      )}
      {query.isPending ? (
        <div role="status" aria-label="Loading notifications" className="grid gap-3 p-4">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : query.isError ? (
        <ErrorState
          message="Couldn't load notifications. Check your connection and try again."
          refetch={query.refetch}
        />
      ) : !items.length ? (
        <p className="t-meta p-4 text-graphite">
          You're all caught up. Updates about items you created or are assigned to show up here.
        </p>
      ) : (
        <ul>
          {items.map((item) => {
            const Icon = icons[item.type];
            return (
              <li key={item.id} className="border-b border-rule last:border-0">
                <button
                  type="button"
                  aria-disabled={read.isPending}
                  className="grid min-h-11 w-full grid-cols-[24px_1fr] gap-3 p-4 text-left hover:bg-hover"
                  onClick={async () => {
                    if (read.isPending) return;
                    try {
                      await read.mutateAsync(item.id);
                      if (item.punch_item_id && item.project_id) {
                        navigate(`/projects/${item.project_id}/items/${item.punch_item_id}`);
                        onNavigate();
                      }
                    } catch {
                      /* The inline alert provides a retry instruction. */
                    }
                  }}
                >
                  <Icon size={24} weight="bold" aria-hidden />
                  <span className="min-w-0">
                    <span className={`t-body block ${item.is_read ? '' : 'font-semibold'}`}>
                      {!item.is_read && (
                        <>
                          <span
                            aria-hidden
                            className="mr-2 inline-block size-2 rounded-full bg-ink"
                          />
                          <span className="sr-only">Unread. </span>
                        </>
                      )}
                      {item.message}
                    </span>
                    <span className="t-meta mt-1 block text-graphite">
                      {timeAgo(item.created_at)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
