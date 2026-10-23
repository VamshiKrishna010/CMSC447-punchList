import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { FormAlert } from '../../components/FormAlert';
import { PageHeader } from '../../components/PageHeader';
import { ErrorState } from '../../components/ErrorState';
import { useAuth } from '../auth/AuthContext';
import { PlaceholderPage } from '../placeholders/PlaceholderPage';
import { useProjectDetail, useSaveProject, projectFormSchema } from './api';
import type { ProjectSummary } from '../../lib/types';

const inputClass = 'min-h-11 w-full rounded-control border border-field bg-paper px-3 py-2';
export function ProjectForm({ project }: { project?: ProjectSummary }) {
  const [name, setName] = useState(project?.name ?? '');
  const [description, setDescription] = useState(project?.description ?? '');
  const [location, setLocation] = useState(project?.location ?? '');
  const [startDate, setStartDate] = useState(project?.start_date ?? '');
  const [endDate, setEndDate] = useState(project?.end_date ?? '');
  const [feedback, setFeedback] = useState('');
  const [success, setSuccess] = useState(false);
  const busy = useRef(false);
  const save = useSaveProject(project?.id);
  const navigate = useNavigate();
  return (
    <form
      className="project-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy.current) return;
        setSuccess(false);
        const result = projectFormSchema.safeParse({
          name,
          description: description.trim() || null,
          location: location.trim() || null,
          start_date: startDate || null,
          end_date: endDate || null,
        });
        if (!result.success) {
          setFeedback(result.error.issues[0].message);
          return;
        }
        busy.current = true;
        setFeedback('');
        try {
          const saved = await save.mutateAsync(result.data);
          if (!project) navigate(`/projects/${saved.id}`, { state: { projectCreated: true } });
          else {
            setFeedback('Project changes saved.');
            setSuccess(true);
          }
        } catch {
          setFeedback(
            'Could not save the project. Check your access and connection, then try again.',
          );
        } finally {
          busy.current = false;
        }
      }}
    >
      {feedback && <FormAlert tone={success ? 'info' : 'error'}>{feedback}</FormAlert>}
      <label className="grid gap-2 font-semibold">
        Project Name
        <input
          className={inputClass}
          required
          maxLength={120}
          value={name}
          disabled={save.isPending || project?.is_archived}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className="grid gap-2 font-semibold">
        Description
        <textarea
          className={`${inputClass} min-h-28`}
          maxLength={2000}
          value={description}
          disabled={save.isPending || project?.is_archived}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <label className="grid gap-2 font-semibold">
        Location
        <input
          className={inputClass}
          maxLength={255}
          value={location}
          disabled={save.isPending || project?.is_archived}
          onChange={(e) => setLocation(e.target.value)}
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-2 text-sm">
          Start Date
          <input
            className={inputClass}
            type="date"
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
            disabled={save.isPending || project?.is_archived}
          />
        </label>
        <label className="grid gap-2 text-sm">
          Expected End Date
          <input
            className={inputClass}
            type="date"
            value={endDate}
            min={startDate || undefined}
            onChange={(event) => setEndDate(event.target.value)}
            disabled={save.isPending || project?.is_archived}
          />
        </label>
      </div>
      <label className="grid gap-2 text-sm">
        Status
        <select
          className={inputClass}
          disabled
          value={project?.is_archived ? 'archived' : 'active'}
          aria-describedby="project-schedule-note"
        >
          <option value="active">Active</option>
          <option value="planned">Planned (unavailable)</option>
          <option value="on_hold">On Hold (unavailable)</option>
          <option value="completed">Completed (unavailable)</option>
          <option value="archived">Archived</option>
        </select>
      </label>
      <p id="project-schedule-note" className="t-meta text-graphite">
        Dates are optional. Projects currently support Active or Archived; new projects start
        Active.
      </p>
      {project?.is_archived && (
        <FormAlert tone="info">This archived project is read-only.</FormAlert>
      )}
      <div className="flex flex-wrap gap-3">
        <Button
          type="submit"
          variant="primary"
          loading={save.isPending}
          disabled={!!project?.is_archived}
        >
          {project ? 'Save Changes' : 'Create Project'}
        </Button>
        {!save.isPending && (
          <Button to={project ? `/projects/${project.id}` : '/projects'}>Cancel</Button>
        )}
      </div>
    </form>
  );
}
export function NewProjectPage() {
  const { user } = useAuth();
  if (!user?.can_create_projects)
    return (
      <PlaceholderPage
        title="Access restricted"
        description="Your account cannot create projects."
      />
    );
  return (
    <div className="project-page">
      <PageHeader title="Create Project" kicker="My Projects" />
      <ProjectForm />
    </div>
  );
}
export function ProjectSettings({ project }: { project: ProjectSummary }) {
  const query = useProjectDetail(project.id);
  if (query.isPending)
    return (
      <p role="status" className="p-6">
        Loading project settings…
      </p>
    );
  if (query.isError)
    return <ErrorState message="Couldn't load project settings." refetch={query.refetch} />;
  return (
    <div className="project-page">
      <PageHeader title="Project Settings" kicker={project.name} />
      <ProjectForm key={project.id} project={{ ...query.data, my_role: project.my_role }} />
      <section className="project-panel mt-6">
        <h2 className="t-h2">Members and permissions</h2>
        <p className="my-3 text-graphite">Manage memberships and roles for this project.</p>
        <Button to={`/projects/${project.id}/members`}>Manage Project Members</Button>
      </section>
    </div>
  );
}
