import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Link, Route, Routes } from 'react-router-dom';
import { renderSignedIn } from '../../test/render';
import { server } from '../../test/setup';
import { assignedFor, notificationsFor, projectsFor } from '../../mocks/data';
import { ProjectPermission } from './ProjectPermission';
import { Sidebar } from '../shell/Sidebar';
import { ProjectPage, ProjectItemPage, AssignmentsPage } from '../dashboard/WorkspacePages';
import { NotificationList } from '../shell/NotificationList';
import { DashboardPage } from '../dashboard/DashboardPage';
import { ItemActions } from './ProjectActions';
import type { PunchItem } from '../../lib/types';

const demoItem = (): PunchItem => ({
  id: 'i14',
  project_id: 'P1',
  item_number: 14,
  title: 'Leaking sink trap under lab sink',
  description: null,
  category: 'plumbing',
  location: 'ENG 105',
  status: 'open',
  priority: 'high',
  due_date: null,
  is_overdue: false,
  assignee_id: 'dana',
  assignee: null,
  created_by: {
    id: 'dana',
    member_id: 'm1',
    name: 'Dana Whitfield',
    company: 'UMBC Facilities',
    role: 'admin',
  },
  created_at: '2026-10-01T12:00:00Z',
  updated_at: '2026-10-01T12:00:00Z',
  completed_at: null,
  version: 1,
  is_voided: false,
  void_reason: null,
  drawing: { id: 'd-a101', name: 'A-101 First Floor Plan' },
  media_count: 0,
  comment_count: 0,
});

describe('Project access boundaries', () => {
  it('uses own-work counts instead of project-wide counts for a collaborator', async () => {
    server.use(
      http.get('*/projects', () =>
        HttpResponse.json(
          projectsFor('marcus').map((project) => ({
            ...project,
            counts: {
              open: 999,
              in_progress: 999,
              ready_for_review: 0,
              closed: 999,
              overdue: 999,
              total: 2997,
            },
          })),
        ),
      ),
    );
    await renderSignedIn(<DashboardPage />, 'marcus');
    await screen.findByText('3 items need you. 1 is overdue.');
    // Dashboard counts come from the server-scoped /me/dashboard, never /projects totals.
    await waitFor(() =>
      expect(screen.getByRole('link', { name: /Open items/ })).toHaveTextContent('3'),
    );
    expect(screen.queryByText('999')).not.toBeInTheDocument();
    expect(screen.queryByText('1998')).not.toBeInTheDocument();
  });
  it.each([
    ['dana', true],
    ['priya', true],
    ['marcus', false],
  ] as const)(
    'shows status controls for another person’s item only to managers (%s)',
    async (userId, canUpdate) => {
      const item = { ...demoItem(), assignee_id: 'another-user', assignee: null };
      await renderSignedIn(
        <>
          <ProjectPermission projectId="P1" permission="canViewProject">
            <p>Membership loaded</p>
          </ProjectPermission>
          <ItemActions projectId="P1" item={item} />
        </>,
        userId,
      );
      await screen.findByText('Membership loaded');
      expect(!!screen.queryByRole('button', { name: 'Start work' })).toBe(canUpdate);
      expect(!!screen.queryByRole('button', { name: 'Submit for Review' })).toBe(canUpdate);
      // Nobody can close an open item directly; it has to go through review.
      expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    },
  );
  it.each([
    ['dana', true],
    ['priya', false],
  ] as const)(
    'shows Approve / Reject on a Ready for review item only to an Admin (%s)',
    async (userId, isAdmin) => {
      const item = { ...demoItem(), status: 'ready_for_review' as const };
      await renderSignedIn(
        <>
          <ProjectPermission projectId="P1" permission="canViewProject">
            <p>Membership loaded</p>
          </ProjectPermission>
          <ItemActions projectId="P1" item={item} />
        </>,
        userId,
      );
      await screen.findByText('Membership loaded');
      expect(!!screen.queryByRole('button', { name: 'Approve' })).toBe(isAdmin);
      expect(!!screen.queryByRole('button', { name: 'Reject' })).toBe(isAdmin);
      expect(!!screen.queryByText('Waiting for an Admin to review this item.')).toBe(!isAdmin);
    },
  );
  it('requires a reason to reject an item', async () => {
    const item = { ...demoItem(), status: 'ready_for_review' as const };
    await renderSignedIn(<ItemActions projectId="P1" item={item} />, 'dana');
    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm reject' }));
    expect(screen.getByText('Enter a reason for rejecting the item.')).toBeInTheDocument();
  });
  it('lets only an Admin reopen a closed item, with a required reason', async () => {
    const item = { ...demoItem(), status: 'closed' as const };
    await renderSignedIn(<ItemActions projectId="P1" item={item} />, 'dana');
    await userEvent.click(await screen.findByRole('button', { name: 'Reopen' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm reopen' }));
    expect(screen.getByText('Enter a reason for reopening the item.')).toBeInTheDocument();
  });
  it('locks a closed item for a Power Collaborator', async () => {
    const item = { ...demoItem(), status: 'closed' as const };
    await renderSignedIn(
      <>
        <ProjectPermission projectId="P1" permission="canViewProject">
          <p>Membership loaded</p>
        </ProjectPermission>
        <ItemActions projectId="P1" item={item} />
      </>,
      'priya',
    );
    await screen.findByText('Membership loaded');
    expect(screen.queryByRole('button', { name: 'Reopen' })).not.toBeInTheDocument();
    expect(screen.getByText(/only an Admin can reopen it/)).toBeInTheDocument();
  });
  it('does not mount unauthorized children', async () => {
    const child = vi.fn(() => <div>Protected content</div>);
    const Protected = child;
    await renderSignedIn(
      <>
        <ProjectPermission projectId="P1" permission="canManagePermissions">
          <Protected />
        </ProjectPermission>
        <ProjectPermission projectId="P1" permission="canViewProject">
          <p>Membership loaded</p>
        </ProjectPermission>
      </>,
      'marcus',
    );
    await screen.findByText('Membership loaded');
    expect(child).not.toHaveBeenCalled();
    expect(screen.queryByText('Protected content')).not.toBeInTheDocument();
  });
  it('switches permissions with the selected project for the same user', async () => {
    await renderSignedIn(
      <>
        <Sidebar />
        <Link to="/projects/P2">Switch project</Link>
        <Link to="/projects/P3">Switch again</Link>
      </>,
      'dana',
      '/projects/P1',
    );
    await screen.findByRole('link', { name: 'Project Settings' });
    await userEvent.click(screen.getByRole('link', { name: 'Switch project' }));
    expect(await screen.findByRole('link', { name: 'Reports' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Project Settings' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Switch again' }));
    expect(await screen.findByRole('link', { name: 'My Assigned Items' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Project Members' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Drawings & Pins' })).not.toBeInTheDocument();
  });
  it.each(['dana', 'priya', 'marcus'] as const)(
    'shows a Drawings link from Project Overview to every role (%s)',
    async (userId) => {
      await renderSignedIn(
        <Routes>
          <Route path="/projects/:projectId" element={<ProjectPage />} />
        </Routes>,
        userId,
        '/projects/P1',
      );
      expect(await screen.findByRole('link', { name: 'Drawings' })).toHaveAttribute(
        'href',
        '/projects/P1/drawings',
      );
    },
  );
  it('allows power-collaborator reports only with the server read grant', async () => {
    await renderSignedIn(<Sidebar />, 'priya', '/projects/P2');
    expect(await screen.findByRole('link', { name: 'Reports' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Punch Items' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Project Members' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Project Settings' })).not.toBeInTheDocument();
  });
  it.each(['Punch Items', 'Project Members', 'Reports', 'Project Settings', 'Drawings & Pins'])(
    'blocks direct collaborator access to %s',
    async (section) => {
      await renderSignedIn(
        <Routes>
          <Route
            path="/projects/:projectId"
            element={<ProjectPage section={section} description="Protected page" />}
          />
        </Routes>,
        'marcus',
        '/projects/P2',
      );
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Access restricted' }),
      ).toBeInTheDocument();
      expect(screen.queryByText(/Protected page/)).not.toBeInTheDocument();
    },
  );
  it('denies a project that is not in the authenticated membership list', async () => {
    await renderSignedIn(
      <Routes>
        <Route path="/projects/:projectId" element={<ProjectPage />} />
      </Routes>,
      'marcus',
      '/projects/P5',
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Project unavailable' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('RAC locker room closeout')).not.toBeInTheDocument();
  });
  it('blocks an unassigned item without mounting item actions', async () => {
    await renderSignedIn(
      <Routes>
        <Route path="/projects/:projectId/items/:itemId" element={<ProjectItemPage />} />
      </Routes>,
      'marcus',
      '/projects/P1/items/i14',
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Item unavailable' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start work' })).not.toBeInTheDocument();
  });
  it('shows own-work status actions but no assignment or reopen for a collaborator', async () => {
    await renderSignedIn(
      <Routes>
        <Route path="/projects/:projectId/items/:itemId" element={<ProjectItemPage />} />
      </Routes>,
      'marcus',
      '/projects/P1/items/i9',
    );
    expect(await screen.findByRole('button', { name: 'Start work' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Submit for Review' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reopen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Assignment' })).not.toBeInTheDocument();
  });
  it('filters assignments outside membership and explicit other assignees before rendering', async () => {
    server.use(
      http.get('*/me/punch-items', () =>
        HttpResponse.json([
          ...assignedFor('marcus'),
          {
            ...assignedFor('dana')[0],
            id: 'secret',
            project_id: 'P5',
            title: 'Forbidden project item',
          },
          { ...assignedFor('dana')[0], title: 'Someone else’s work' },
        ]),
      ),
    );
    await renderSignedIn(<AssignmentsPage />, 'marcus');
    await screen.findByText('Loose diffuser grille in mechanical room');
    expect(screen.queryByText('Forbidden project item')).not.toBeInTheDocument();
    expect(screen.queryByText('Someone else’s work')).not.toBeInTheDocument();
  });
  it('filters project and item notification messages before rendering', async () => {
    server.use(
      http.get('*/notifications', () =>
        HttpResponse.json({
          items: notificationsFor('dana').map((item) => ({
            ...item,
            message: 'Forbidden activity',
            project_id: 'P5',
          })),
          unread_count: 3,
        }),
      ),
    );
    await renderSignedIn(<NotificationList onNavigate={() => {}} />, 'marcus');
    await screen.findByText(/You're all caught up/);
    expect(screen.queryByText('Forbidden activity')).not.toBeInTheDocument();
  });
  it('does not retain project controls when membership refresh fails', async () => {
    const result = await renderSignedIn(<Sidebar />, 'dana', '/projects/P1');
    await screen.findByRole('link', { name: 'Project Settings' });
    server.use(http.get('*/projects', () => new HttpResponse(null, { status: 503 })));
    await result.client.refetchQueries({ queryKey: ['projects'] });
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Project Settings' })).not.toBeInTheDocument(),
    );
  });
  it('does not show another project even when a role value is stored in browser storage', async () => {
    sessionStorage.setItem('role', 'admin');
    localStorage.setItem('role', 'admin');
    await renderSignedIn(<DashboardPage />, 'marcus');
    await screen.findByText('3 items need you. 1 is overdue.');
    expect(screen.queryByRole('link', { name: 'New project' })).not.toBeInTheDocument();
    expect(screen.queryByText('RAC locker room closeout')).not.toBeInTheDocument();
    localStorage.removeItem('role');
  });
});
