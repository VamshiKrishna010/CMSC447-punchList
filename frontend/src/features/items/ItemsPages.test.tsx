/// <reference types="node" />
import { File as NodeFile } from 'node:buffer';
import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PDFDocument } from 'pdf-lib';
import { Route, Routes } from 'react-router-dom';
import { api } from '../../lib/apiClient';
import { renderSignedIn } from '../../test/render';
import { ProjectItemPage, ProjectPage } from '../dashboard/WorkspacePages';

const projectRoute = (section: string) => (
  <Routes>
    <Route path="/projects/:projectId/*" element={<ProjectPage section={section} />} />
  </Routes>
);
const itemRoute = (
  <Routes>
    <Route path="/projects/:projectId/items/:itemId" element={<ProjectItemPage />} />
  </Routes>
);

describe('Punch item pages', () => {
  it('lists project items and filters by status and search', async () => {
    await renderSignedIn(projectRoute('Punch Items'), 'dana', '/projects/P1/items');
    expect(await screen.findByText('Leaking sink trap under lab sink')).toBeInTheDocument();
    expect(screen.getByText('Loose diffuser grille in mechanical room')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'in_progress');
    expect(await screen.findByText('Water stain on ceiling tile')).toBeInTheDocument();
    expect(screen.queryByText('Leaking sink trap under lab sink')).not.toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Search items' }), 'zzz');
    expect(await screen.findByText('No items match')).toBeInTheDocument();
  });

  it('lets an assignee start work and records it in the history', async () => {
    await renderSignedIn(itemRoute, 'marcus', '/projects/P1/items/i9');
    await userEvent.click(await screen.findByRole('button', { name: 'Start work' }));
    const details = screen.getByRole('region', { name: 'Item details' });
    expect(await within(details).findByText('In progress')).toBeInTheDocument();
    const history = screen.getByRole('region', { name: 'History' });
    expect(await within(history).findByText(/changed the status/)).toBeInTheDocument();
  });

  it('saves a completion note as a comment', async () => {
    await renderSignedIn(itemRoute, 'dana', '/projects/P1/items/i7');
    await userEvent.click(await screen.findByRole('button', { name: 'Mark completed' }));
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Completion note (optional)' }),
      'Tile replaced',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Confirm completed' }));
    const comments = screen.getByRole('region', { name: 'Comments' });
    expect(await within(comments).findByText('Completion note: Tile replaced')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Reopen' })).toBeInTheDocument();
  });

  it('lets a manager reassign to a project member', async () => {
    await renderSignedIn(itemRoute, 'dana', '/projects/P1/items/i14');
    const assignment = await screen.findByRole('region', { name: 'Assignment' });
    await within(assignment).findByRole('option', { name: /Marcus Lee/ });
    await userEvent.selectOptions(
      within(assignment).getByRole('combobox', { name: 'Assignee' }),
      'marcus',
    );
    await userEvent.click(within(assignment).getByRole('button', { name: 'Save assignment' }));
    const details = screen.getByRole('region', { name: 'Item details' });
    expect(
      await within(details).findByText('Marcus Lee (Chesapeake Mechanical)'),
    ).toBeInTheDocument();
  });

  it('lets a collaborator attach a photo and an admin see it on the same item', async () => {
    const page = await renderSignedIn(itemRoute, 'marcus', '/projects/P1/items/i9');
    const png = Uint8Array.from(
      atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZkAAAAASUVORK5CYII=',
      ),
      (byte) => byte.charCodeAt(0),
    );
    // Use a native File so Node's fetch sends binary data from the jsdom file picker.
    const photo = new NodeFile([png], 'loose-grille.png', {
      type: 'image/png',
    }) as unknown as File;
    const picker = await screen.findByLabelText('Choose an issue photo');
    const openPicker = vi.spyOn(picker, 'click');
    await userEvent.click(screen.getByRole('button', { name: 'Attach photo' }));
    expect(openPicker).toHaveBeenCalledOnce();
    openPicker.mockRestore();
    await userEvent.upload(picker, photo);
    expect(
      await screen.findByRole('button', { name: photo.name }, { timeout: 2500 }),
    ).toBeInTheDocument();

    expect(screen.getByRole('button', { name: `Delete ${photo.name}` })).toBeInTheDocument();
    page.unmount();
    await renderSignedIn(itemRoute, 'dana', '/projects/P1/items/i9');
    const preview = await screen.findByRole('button', { name: photo.name }, { timeout: 2500 });
    const photoUrl = preview.querySelector('img')!.src;
    const response = await fetch(photoUrl);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(png);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      await userEvent.click(screen.getByRole('button', { name: `Delete ${photo.name}` }));
      expect(await screen.findByText('No photos yet.')).toBeInTheDocument();
      expect((await fetch(photoUrl)).status).toBe(404);
    } finally {
      confirm.mockRestore();
    }
  });

  it('posts a comment', async () => {
    await renderSignedIn(itemRoute, 'marcus', '/projects/P1/items/i9');
    await userEvent.type(
      await screen.findByRole('textbox', { name: 'Add a comment' }),
      'Grille ordered',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Post comment' }));
    expect(await screen.findByText('Grille ordered')).toBeInTheDocument();
  });
});

describe('Members and reports', () => {
  it('shows role controls to project admins', async () => {
    await renderSignedIn(projectRoute('Project Members'), 'dana', '/projects/P1/members');
    expect(await screen.findByRole('combobox', { name: 'Role for Marcus Lee' })).toHaveValue(
      'collaborator',
    );
  });

  it('adds and removes an existing account on a newly created project', async () => {
    const login = await renderSignedIn(null, 'dana');
    const project = await api<{ id: string }>('/projects', {
      method: 'POST',
      body: JSON.stringify({
        name: 'New renovation',
        description: null,
        location: null,
        start_date: null,
        end_date: null,
      }),
    });
    login.unmount();
    const route = `/projects/${project.id}/members`;
    await renderSignedIn(projectRoute('Project Members'), 'dana', route);
    const roster = await screen.findByRole('region', { name: 'Members' });
    expect(await within(roster).findByText('Dana Whitfield')).toBeInTheDocument();
    expect(within(roster).queryByRole('button', { name: 'Remove Dana Whitfield' })).toBeNull();
    const person = await screen.findByRole('combobox', { name: 'Person' });
    await within(person).findByRole('option', { name: /Marcus Lee/ });
    await userEvent.selectOptions(person, 'marcus');
    await userEvent.click(screen.getByRole('button', { name: 'Add member' }));
    const remove = await within(roster).findByRole('button', { name: 'Remove Marcus Lee' });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      await userEvent.click(remove);
      await waitFor(() => expect(within(roster).queryByText('Marcus Lee')).not.toBeInTheDocument());
    } finally {
      confirm.mockRestore();
    }
  });

  it('shows a read-only roster to power collaborators', async () => {
    await renderSignedIn(projectRoute('Project Members'), 'priya', '/projects/P1/members');
    expect(await screen.findByText('Marcus Lee')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('generates a report and offers the download', async () => {
    await renderSignedIn(projectRoute('Reports'), 'dana', '/projects/P1/reports');
    await userEvent.click(await screen.findByRole('radio', { name: 'CSV' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Generate CSV' })[0]);
    const csvLink = await screen.findByRole('link', { name: 'Download' });
    expect(csvLink).toHaveAttribute('download', 'summary.csv');
    const csvUrl = csvLink.getAttribute('href')!;
    expect(csvUrl).toMatch(/^data:text\/csv/);
    const csv = decodeURIComponent(csvUrl.slice(csvUrl.indexOf(',') + 1));
    expect(csv).toContain('Leaking sink trap under lab sink');
    expect(csv).toContain('Percent completed');
    expect(csv).not.toContain('Mock export');
    expect(screen.getByText('Punch List Summary (CSV)')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('radio', { name: 'PDF' }));
    const overdue = screen.getByRole('heading', { name: 'Assignee / Overdue' }).closest('section')!;
    await userEvent.click(within(overdue).getByRole('button', { name: 'Generate PDF' }));
    const pdfRow = (await screen.findByText('Assignee / Overdue (PDF)')).closest('li')!;
    const pdfLink = within(pdfRow).getByRole('link', { name: 'Download' });
    expect(pdfLink).toHaveAttribute('download', 'assignee_overdue.pdf');
    const pdfUrl = pdfLink.getAttribute('href')!;
    expect(pdfUrl).toMatch(/^data:application\/pdf;base64,/);
    const pdf = await PDFDocument.load(pdfUrl);
    expect(pdf.getTitle()).toBe('Assignee / Overdue');
    expect(pdf.getPageCount()).toBeGreaterThan(0);
  });
});
