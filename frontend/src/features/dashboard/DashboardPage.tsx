import {
  PlusIcon,
  BuildingsIcon,
  ClipboardTextIcon,
  ClockIcon,
  CheckCircleIcon,
} from '@phosphor-icons/react';
import { Button } from '../../components/Button';
import { PageHeader } from '../../components/PageHeader';
import { isOverdue, summarySentence } from '../../lib/dates';
import { useAuth } from '../auth/AuthContext';
import { useAssigned, useVisibleProjects } from './api';
import { AssignedPanel } from './AssignedPanel';
import { ProjectGrid } from './ProjectGrid';
import { WorkTrendsPanel } from './WorkTrendsPanel';
import { SummaryCard } from './SummaryCard';
import { RecentActivity } from './RecentActivity';

export function DashboardPage() {
  const { user } = useAuth();
  const assigned = useAssigned();
  const projects = useVisibleProjects();
  const active = (assigned.data ?? []).filter((item) => item.status !== 'completed');
  const title = assigned.isPending
    ? 'Loading your assigned items…'
    : assigned.isError
      ? 'Your projects'
      : summarySentence(
          active.length,
          active.filter((item) => isOverdue(item.due_date, item.status)).length,
        );
  const emptyProjects = projects.isSuccess && projects.data.length === 0;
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
          !emptyProjects && (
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
      <p className="t-meta mb-6 text-graphite">{title}</p>
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="Total Projects"
          value={projects.isSuccess ? projects.data.length : '—'}
          detail="Projects you belong to"
          to="/projects"
          icon={BuildingsIcon}
        />
        <SummaryCard
          label="Open Punch Items"
          value={
            projects.isSuccess
              ? projects.data.reduce((total, project) => total + project.counts.open, 0)
              : '—'
          }
          detail="Across your projects"
          to="/projects?status=open"
          icon={ClipboardTextIcon}
        />
        <SummaryCard
          label="My Assigned Items"
          value={assigned.isSuccess ? active.length : '—'}
          detail="Your unfinished work"
          to="/my-items"
          icon={ClockIcon}
        />
        <SummaryCard
          label="Items Pending Review"
          value="—"
          detail="Review data is not available yet"
          to="/my-items?status=pending_review"
          icon={CheckCircleIcon}
        />
      </div>
      <WorkTrendsPanel />
      <div className="grid gap-6 xl:grid-cols-[340px_1fr]">
        <AssignedPanel />
        <ProjectGrid recent />
      </div>
      <RecentActivity />
    </div>
  );
}
