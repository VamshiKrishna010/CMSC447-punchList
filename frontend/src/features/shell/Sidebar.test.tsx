import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderSignedIn } from '../../test/render';
import { Sidebar } from './Sidebar';
import { MobileNavigation } from './MobileNavigation';
import { TopBar } from './TopBar';
import { ProjectPage } from '../dashboard/WorkspacePages';
import { Route, Routes } from 'react-router-dom';

describe('Workspace navigation', () => {
  it('switches from home to project navigation and back', async () => {
    await renderSignedIn(<Sidebar />);
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page');
    await userEvent.click(screen.getByRole('link', { name: 'My Projects' }));
    expect(screen.getByRole('link', { name: 'My Projects' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
  it('shows reports and settings to a project admin', async () => {
    await renderSignedIn(<Sidebar />, 'dana', '/projects/P1');
    expect(await screen.findByRole('link', { name: 'Project Settings' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Reports' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Back to Home' }));
    expect(screen.getByRole('navigation', { name: 'Home navigation' })).toBeInTheDocument();
  });
  it('hides management and reports from a collaborator', async () => {
    await renderSignedIn(<Sidebar />, 'marcus', '/projects/P1');
    await screen.findByText('ENG first floor lab renovation');
    expect(screen.queryByRole('link', { name: 'Project Settings' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Reports' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'My Assigned Items' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Punch Items' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Project Members' })).not.toBeInTheDocument();
    // Every role that can view drawings keeps the link, even collaborators (SRS 4.4.3).
    expect(screen.getByRole('link', { name: 'Drawings & Pins' })).toBeInTheDocument();
  });
  it('blocks direct access to project settings for a collaborator', async () => {
    await renderSignedIn(
      <Routes>
        <Route
          path="/projects/:projectId/settings"
          element={<ProjectPage section="Project Settings" description="Settings" />}
        />
      </Routes>,
      'marcus',
      '/projects/P1/settings',
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Access restricted' }),
    ).toBeInTheDocument();
  });
  it('closes the navigation drawer after navigation and returns focus', async () => {
    await renderSignedIn(<MobileNavigation />);
    const trigger = screen.getByRole('button', { name: 'Open navigation' });
    expect(trigger).not.toHaveClass('md:hidden');
    await userEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Navigation' });
    await userEvent.click(within(dialog).getByRole('link', { name: 'My Projects' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
  it('shows a back button away from the dashboard', async () => {
    await renderSignedIn(<TopBar />, 'dana', '/projects');
    expect(screen.getByRole('button', { name: 'Go back' })).toBeInTheDocument();
  });
  it('does not show a back button on the dashboard', async () => {
    await renderSignedIn(<TopBar />);
    expect(screen.queryByRole('button', { name: 'Go back' })).not.toBeInTheDocument();
  });
});
