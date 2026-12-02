import { describe, it, expect } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { renderSignedIn } from '../../test/render';
import { server } from '../../test/setup';
import { api } from '../../lib/apiClient';
import { ProjectsPage } from './ProjectsPage';
import { NewProjectPage } from './ProjectForm';
import { ProjectPage, ProjectItemPage } from '../dashboard/WorkspacePages';
import { projectsFor } from '../../mocks/data';

const routes = (
  <Routes>
    <Route path="/projects" element={<ProjectsPage />} />
    <Route path="/projects/new" element={<NewProjectPage />} />
    <Route path="/projects/:projectId" element={<ProjectPage />} />
    <Route
      path="/projects/:projectId/settings"
      element={<ProjectPage section="Project Settings" />}
    />
  </Routes>
);
describe('Integrated projects', () => {
  it('blocks a punch item paired with another project even for a manager', async () => {
    await renderSignedIn(
      <Routes>
        <Route path="/projects/:projectId/items/:itemId" element={<ProjectItemPage />} />
      </Routes>,
      'dana',
      '/projects/P2/items/i14',
    );
    expect(
      await screen.findByRole('heading', { name: 'Item unavailable', level: 1 }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Leaking sink trap under lab sink')).not.toBeInTheDocument();
  });
  it('searches authorized projects and filters archived projects', async () => {
    await renderSignedIn(routes, 'dana', '/projects');
    await screen.findByRole('link', { name: /ENG first floor lab renovation, Engineering/ });
    await userEvent.type(screen.getByRole('textbox', { name: 'Search projects' }), 'Kuhn');
    expect(
      screen.queryByRole('link', { name: /ENG first floor lab renovation, Engineering/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Kuhn Library study room refresh, Albin/ }),
    ).toBeInTheDocument();
    await userEvent.clear(screen.getByRole('textbox', { name: 'Search projects' }));
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Project status' }),
      'archived',
    );
    expect(screen.getByRole('link', { name: /RAC locker room closeout/ })).toBeInTheDocument();
  });
  it('creates a project and uses its returned ID for drawings and members', async () => {
    await renderSignedIn(routes, 'dana', '/projects/new');
    await userEvent.type(screen.getByRole('textbox', { name: 'Project Name' }), 'North Wing');
    await userEvent.type(screen.getByRole('textbox', { name: 'Location' }), 'Building 6');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'planned');
    fireEvent.change(screen.getByLabelText('Start Date'), { target: { value: '2026-10-23' } });
    fireEvent.change(screen.getByLabelText('Expected End Date'), {
      target: { value: '2026-12-31' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Create Project' }));
    await screen.findByRole('heading', { name: 'Project Overview' });
    const project = (await api<{ id: string; name: string }[]>('/projects')).find(
      (p) => p.name === 'North Wing',
    )!;
    expect(project.id).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Drawings & Pins' })).toHaveAttribute(
      'href',
      `/projects/${project.id}/drawings`,
    );
    expect(screen.getByRole('link', { name: 'View Project Members' })).toHaveAttribute(
      'href',
      `/projects/${project.id}/members`,
    );
    expect((await api<{ name: string }>(`/projects/${project.id}`)).name).toBe('North Wing');
    expect(await api(`/projects/${project.id}`)).toMatchObject({
      start_date: '2026-10-23',
      end_date: '2026-12-31',
      status: 'planned',
    });
    expect(await api(`/projects/${project.id}/drawings`)).toEqual([]);
    expect((await api<unknown[]>(`/projects/${project.id}/members`)).length).toBe(1);
  });
  it('edits supported fields through the real project contract and reads them back', async () => {
    await renderSignedIn(routes, 'dana', '/projects/P1/settings');
    const name = await screen.findByRole('textbox', { name: 'Project Name' });
    await userEvent.clear(name);
    await userEvent.type(name, 'Updated Engineering');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'on_hold');
    fireEvent.change(screen.getByLabelText('Start Date'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('Expected End Date'), {
      target: { value: '2026-12-01' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await screen.findByText('Project changes saved.');
    expect((await api<{ name: string }>('/projects/P1')).name).toBe('Updated Engineering');
    expect(await api('/projects/P1')).toMatchObject({
      start_date: '2026-11-01',
      end_date: '2026-12-01',
      status: 'on_hold',
    });
    expect(
      (await api<{ id: string; name: string }[]>('/projects')).find((p) => p.id === 'P1')?.name,
    ).toBe('Updated Engineering');
    expect(screen.getByLabelText('Start Date')).toBeEnabled();
  });
  it.each(['marcus', 'priya'])(
    'prevents project creation and settings edits for %s',
    async (user) => {
      await renderSignedIn(routes, user, '/projects/P1/settings');
      await screen.findByRole('heading', { name: 'Access restricted', level: 1 });
      expect(screen.queryByRole('textbox', { name: 'Project Name' })).not.toBeInTheDocument();
      await expect(
        api('/projects', {
          method: 'POST',
          body: JSON.stringify({ name: 'Unauthorized', description: null, location: null }),
        }),
      ).rejects.toMatchObject({ status: 403 });
    },
  );
  it('keeps failed creation retryable without navigating to a fictional project', async () => {
    window.history.replaceState({}, '', '/?mockDelay=0&mockFail=project-save');
    await renderSignedIn(routes, 'dana', '/projects/new');
    await userEvent.type(screen.getByRole('textbox', { name: 'Project Name' }), 'Retry project');
    await userEvent.click(screen.getByRole('button', { name: 'Create Project' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
    expect(
      (await api<{ name: string }[]>('/projects')).some((p) => p.name === 'Retry project'),
    ).toBe(false);
  });
  it('scopes overview counts and links to the same permitted project items as drawings', async () => {
    await renderSignedIn(routes, 'marcus', '/projects/P1');
    await screen.findByRole('link', { name: /Loose diffuser grille in mechanical room/ });
    expect(screen.queryByText('Leaking sink trap under lab sink')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Project Members' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Drawings & Pins' })).toHaveAttribute(
      'href',
      '/projects/P1/drawings',
    );
    const card = screen.getByRole('heading', { name: 'Total Punch Items' }).parentElement!;
    expect(within(card).getByText('1')).toBeInTheDocument();
  });
  it('rejects a project detail returned with another project ID', async () => {
    server.use(
      http.get('*/projects/P1', () =>
        HttpResponse.json({
          ...projectsFor('dana')[1],
          companies: [],
          created_date: new Date().toISOString(),
        }),
      ),
    );
    await renderSignedIn(routes, 'dana', '/projects/P1/settings');
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load project settings");
    expect(screen.queryByRole('textbox', { name: 'Project Name' })).not.toBeInTheDocument();
  });
});
