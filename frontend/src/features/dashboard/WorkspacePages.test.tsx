import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderSignedIn } from '../../test/render';
import { AssignmentsPage, ProjectsPage } from './WorkspacePages';

describe('Workspace lists', () => {
  it('filters assignments by status and search text', async () => {
    await renderSignedIn(<AssignmentsPage />);
    await screen.findByText('Leaking sink trap under lab sink');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'in_progress');
    expect(screen.queryByText('Leaking sink trap under lab sink')).not.toBeInTheDocument();
    expect(screen.getByText('Water stain on ceiling tile')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Search assignments' }), 'carpet');
    expect(screen.getByText('Carpet seam lifting at study room door')).toBeInTheDocument();
    expect(screen.queryByText('Water stain on ceiling tile')).not.toBeInTheDocument();
  });
  it('explains unavailable review tracking instead of displaying invented counts', async () => {
    await renderSignedIn(<AssignmentsPage />, 'dana', '/my-items?status=pending_review');
    expect(screen.getByText('Pending review tracking is not available yet.')).toBeInTheDocument();
  });
  it('opens the projects summary destination with its open filter', async () => {
    await renderSignedIn(<ProjectsPage />, 'dana', '/projects?status=open');
    await screen.findByRole('link', {
      name: /ENG first floor lab renovation, Engineering Building/,
    });
    expect(
      screen.queryByRole('link', { name: /RAC locker room closeout/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Showing projects with open punch items.')).toBeInTheDocument();
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Project status' }),
      'archived',
    );
    expect(
      await screen.findByRole('link', { name: /RAC locker room closeout/ }),
    ).toBeInTheDocument();
  });
});
