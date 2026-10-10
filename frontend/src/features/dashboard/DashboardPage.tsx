import { PlusIcon } from '@phosphor-icons/react';
import { Button } from '../../components/Button';
import { PageHeader } from '../../components/PageHeader';
import { isOverdue, summarySentence } from '../../lib/dates';
import { useAuth } from '../auth/AuthContext';
import { useAssigned, useProjects } from './api';
import { AssignedPanel } from './AssignedPanel';
import { ProjectGrid } from './ProjectGrid';
import { WorkTrendsPanel } from './WorkTrendsPanel';

export function DashboardPage() {
  const { user } = useAuth();
  const assigned = useAssigned();
  const projects = useProjects();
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
        title={title}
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
      <WorkTrendsPanel />
      <div className="grid gap-6 lg:grid-cols-[380px_1fr] xl:grid-cols-[420px_1fr]">
        <AssignedPanel />
        <ProjectGrid />
      </div>
    </div>
  );
}
