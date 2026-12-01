import {
  PlusIcon,
  BuildingsIcon,
  ClipboardTextIcon,
  ClockIcon,
  WarningIcon,
  CalendarIcon,
  CheckCircleIcon,
} from '@phosphor-icons/react';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { ErrorState } from '../../components/ErrorState';
import { PageHeader } from '../../components/PageHeader';
import { Skeleton } from '../../components/Skeleton';
import { summarySentence } from '../../lib/dates';
import { useAuth } from '../auth/AuthContext';
import { cardLinks, useDashboard } from './api';
import type { Dashboard } from './api';
import { AttentionPanel } from './AttentionPanel';
import { RecentActivity } from './RecentActivity';
import { RecentProjects } from './RecentProjectsPanel';
import { SummaryCard } from './SummaryCard';
import { WorkTrendsPanel } from './WorkTrendsPanel';

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

export function SummaryCards({ summary }: { summary: Dashboard['summary'] }) {
  const links = cardLinks(summary);
  return (
    <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <SummaryCard
        label="Projects"
        value={summary.projects}
        detail={
          summary.archived_projects
            ? `Active projects you belong to, plus ${summary.archived_projects} archived`
            : 'Active projects you belong to'
        }
        to={links.projects}
        icon={BuildingsIcon}
      />
      <SummaryCard
        label="Open items"
        value={summary.open}
        detail="Open or in progress, across your projects"
        to={links.open}
        icon={ClipboardTextIcon}
      />
      <SummaryCard
        label="Assigned to me"
        value={summary.assigned_to_me}
        detail="Your unfinished items"
        to={links.assigned_to_me}
        icon={ClockIcon}
      />
      <SummaryCard
        label="Overdue"
        value={summary.overdue}
        detail="Past due and not completed"
        to={links.overdue}
        icon={WarningIcon}
      />
      <SummaryCard
        label="Due soon"
        value={summary.due_soon}
        detail="Due today or tomorrow"
        to={links.due_soon}
        icon={CalendarIcon}
      />
      <SummaryCard
        label="Completed this week"
        value={summary.completed_this_week}
        detail="Since Monday"
        to={links.completed_this_week}
        icon={CheckCircleIcon}
      />
    </div>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const query = useDashboard();
  const data = query.data;
  const noProjects = data?.summary.projects === 0;
  return (
    <div className="mx-auto max-w-[1360px] px-4 pt-5 pb-10 sm:px-6 sm:pt-7 sm:pb-12">
      <PageHeader
        kicker={new Date().toLocaleDateString('en-US', {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
        })}
        title="Dashboard"
        actions={
          user?.can_create_projects &&
          data &&
          !noProjects && (
            <Button
              variant="primary"
              to="/projects/new"
              icon={<PlusIcon size={20} weight="bold" aria-hidden />}
            >
              New project
            </Button>
          )
        }
      />
      <p className="t-body -mt-3 mb-2 text-graphite">
        Welcome back, {user?.first_name}. Here’s what’s happening across your projects.
      </p>
      {query.isPending ? (
        <div role="status" aria-label="Loading dashboard" className="grid gap-4">
          <Skeleton className="h-5 w-64" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((key) => (
              <Skeleton key={key} className="h-28" />
            ))}
          </div>
          <Skeleton className="h-72" />
        </div>
      ) : !data ? (
        <div className="rounded-tile border border-rule bg-paper">
          <ErrorState
            message="Couldn't load your dashboard. Check your connection and try again."
            refetch={query.refetch}
          />
        </div>
      ) : (
        <>
          <p className="t-meta mb-6 flex flex-wrap gap-x-3 text-graphite">
            <span>{summarySentence(data.summary.assigned_to_me, data.summary.my_overdue)}</span>
            {query.isRefetchError && (
              <span role="status" className="text-ink">
                Couldn’t refresh. Showing the last update.
              </span>
            )}
          </p>
          {noProjects ? (
            <div className="rounded-tile border border-rule bg-paper">
              <EmptyState
                title="You're not on any projects yet"
                description={
                  data.summary.archived_projects
                    ? `Your ${data.summary.archived_projects} ${plural(data.summary.archived_projects, 'project is', 'projects are')} archived. Active projects you join show up here.`
                    : user?.can_create_projects
                      ? 'Create a project to start tracking punch items.'
                      : 'When a project Admin adds you to a project, its items and activity show up here.'
                }
                action={
                  user?.can_create_projects && (
                    <Button variant="primary" to="/projects/new">
                      New project
                    </Button>
                  )
                }
              />
            </div>
          ) : (
            <>
              <SummaryCards summary={data.summary} />
              <WorkTrendsPanel points={data.trends} summary={data.summary} />
              <div className="grid gap-6 xl:grid-cols-[380px_1fr]">
                <AttentionPanel items={data.attention} total={data.attention_total} />
                <RecentProjects projects={data.recent_projects} />
              </div>
              <RecentActivity entries={data.activity} />
            </>
          )}
        </>
      )}
    </div>
  );
}
