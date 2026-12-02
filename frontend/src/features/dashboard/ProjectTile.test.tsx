import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { projectsFor } from '../../mocks/data';
import { ProjectTile } from './ProjectTile';

describe('Project tile', () => {
  it('does not mount drawing thumbnails without a read grant', () => {
    const project = {
      ...projectsFor('dana')[0],
      my_role: 'collaborator' as const,
      access: undefined,
      thumbnail_url: '/protected-drawing.png',
    };
    const { container } = render(
      <MemoryRouter>
        <ProjectTile project={project} />
      </MemoryRouter>,
    );
    expect(container.innerHTML).not.toContain('/protected-drawing.png');
    expect(screen.getByText('Project workspace')).toBeInTheDocument();
  });
  it('shows counts, role, caption and overdue square', () => {
    const { container } = render(
      <MemoryRouter>
        <ProjectTile project={projectsFor('dana')[0]} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Admin')).toBeInTheDocument();
    expect(screen.getByText('11 of 24 closed')).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAccessibleName(/9 open, 4 in progress, 3 overdue/);
    expect(container.querySelector('.hazard-fine')).toBeInTheDocument();
  });
  it('omits the square when not overdue and shows no items yet', () => {
    const project = projectsFor('dana')[3];
    project.counts = {
      open: 0,
      in_progress: 0,
      ready_for_review: 0,
      closed: 0,
      overdue: 0,
      total: 0,
    };
    const { container } = render(
      <MemoryRouter>
        <ProjectTile project={project} />
      </MemoryRouter>,
    );
    expect(screen.getByText('No items yet')).toBeInTheDocument();
    expect(screen.getByText('Project workspace')).toBeInTheDocument();
    expect(container.querySelector('.hazard-fine')).not.toBeInTheDocument();
  });
});
