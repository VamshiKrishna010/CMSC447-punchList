import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PDFDocument } from 'pdf-lib';
import { Route, Routes } from 'react-router-dom';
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
  it('edits item details and shows the saved title', async () => {
    await renderSignedIn(itemRoute, 'dana', '/projects/P1/items/i14');
    await userEvent.click(await screen.findByRole('button', { name: 'Edit item details' }));
    const form = screen.getByRole('form', { name: 'Edit item details' });
    const title = within(form).getByRole('textbox', { name: 'Title' });
    await userEvent.clear(title);
    await userEvent.type(title, 'Replaced sink trap');
    await userEvent.selectOptions(within(form).getByRole('combobox', { name: 'Priority' }), 'high');
    await userEvent.click(within(form).getByRole('button', { name: 'Save item details' }));
    expect(await screen.findByRole('heading', { name: /Replaced sink trap/ })).toBeInTheDocument();
    expect(screen.getByText('High')).toBeInTheDocument();
  });
  it.each(['dana', 'priya'])(
    'sends %s to the Drawings page to add items, since every item needs a pin (BR-01)',
    async (userId) => {
      await renderSignedIn(projectRoute('Punch Items'), userId, '/projects/P1/items');
      const link = await screen.findByRole('link', { name: 'Add Items on a Drawing' });
      expect(link).toHaveAttribute('href', '/projects/P1/drawings');
      expect(screen.getByText('Open a drawing and use + Add Item.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Create Punch Item' })).not.toBeInTheDocument();
    },
  );

  it('does not offer item creation to Collaborators', async () => {
    await renderSignedIn(projectRoute('Punch Items'), 'marcus', '/projects/P1/items');
    // Collaborators can't open the project-wide list at all; they work from their assigned items.
    await screen.findByRole('heading', { name: 'Access restricted', level: 1 });
    expect(screen.queryByRole('link', { name: 'Add Items on a Drawing' })).not.toBeInTheDocument();
  });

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

  it.each([
    ['dana', true],
    ['priya', false],
  ] as const)('shows the Pending Review filter only to an Admin (%s)', async (userId, isAdmin) => {
    await renderSignedIn(projectRoute('Punch Items'), userId, '/projects/P1/items');
    await screen.findByText('Leaking sink trap under lab sink');
    const pending = screen.queryByRole('button', { name: /Pending Review/ });
    expect(!!pending).toBe(isAdmin);
    if (!pending) return;
    await userEvent.click(pending);
    expect(screen.getByRole('combobox', { name: 'Status' })).toHaveValue('ready_for_review');
    expect(pending).toHaveAttribute('aria-pressed', 'true');
  });

  it('lets an assignee start work and records it in the history', async () => {
    await renderSignedIn(itemRoute, 'marcus', '/projects/P1/items/i9');
    await userEvent.click(await screen.findByRole('button', { name: 'Start work' }));
    const details = screen.getByRole('region', { name: 'Item details' });
    expect(await within(details).findByText('In progress')).toBeInTheDocument();
    const history = screen.getByRole('region', { name: 'History' });
    expect(await within(history).findByText(/changed the status/)).toBeInTheDocument();
  });

  it('submits for review with a note, then an Admin approves, closes and reopens it', async () => {
    await renderSignedIn(itemRoute, 'dana', '/projects/P1/items/i7');
    await userEvent.click(await screen.findByRole('button', { name: 'Submit for Review' }));
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Completion note (optional)' }),
      'Tile replaced',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Confirm submit for review' }));
    const comments = screen.getByRole('region', { name: 'Comments' });
    expect(await within(comments).findByText('Completion note: Tile replaced')).toBeInTheDocument();
    const details = screen.getByRole('region', { name: 'Item details' });
    expect(await within(details).findByText('Ready for review')).toBeInTheDocument();

    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm approve' }));
    expect(await within(details).findByText('Closed')).toBeInTheDocument();
    expect(await screen.findByText(/Closed by Dana Whitfield/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Assignment' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Reopen' }));
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Reason for reopening' }),
      'Grout still cracked',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Confirm reopen' }));
    expect(await within(details).findByText('Open')).toBeInTheDocument();
    expect(await within(comments).findByText('Reopened: Grout still cracked')).toBeInTheDocument();
  });

  it('sends a rejected item back to In progress with the reason as a comment', async () => {
    await renderSignedIn(itemRoute, 'dana', '/projects/P1/items/i14');
    await userEvent.click(await screen.findByRole('button', { name: 'Submit for Review' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm submit for review' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Reason for rejecting' }),
      'Trap still drips',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Confirm reject' }));
    const details = screen.getByRole('region', { name: 'Item details' });
    expect(await within(details).findByText('In progress')).toBeInTheDocument();
    const comments = screen.getByRole('region', { name: 'Comments' });
    expect(await within(comments).findByText('Rejected: Trap still drips')).toBeInTheDocument();
  });

  it('tells a collaborator their submitted item is waiting for an Admin', async () => {
    await renderSignedIn(itemRoute, 'marcus', '/projects/P1/items/i9');
    await userEvent.click(await screen.findByRole('button', { name: 'Submit for Review' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm submit for review' }));
    expect(
      await screen.findByText('Waiting for an Admin to review this item.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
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
  it('adds and removes an existing member with confirmation', async () => {
    await renderSignedIn(projectRoute('Project Members'), 'dana', '/projects/P1/members');
    await screen.findByText('Marcus Lee');
    const form = screen.getByRole('form', { name: 'Add project member' });
    await userEvent.type(within(form).getByRole('textbox', { name: 'Search people' }), 'nora');
    await within(form).findByRole('option', { name: /Nora Quinn/ });
    await userEvent.selectOptions(within(form).getByRole('combobox', { name: 'Person' }), 'nora');
    await userEvent.click(within(form).getByRole('button', { name: 'Add member' }));
    expect(await screen.findByText('Nora Quinn')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Remove' }).at(-1)!);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm remove' }));
    await waitFor(() => expect(screen.queryByText('Nora Quinn')).not.toBeInTheDocument());
  });
  it('shows role controls to project admins', async () => {
    await renderSignedIn(projectRoute('Project Members'), 'dana', '/projects/P1/members');
    expect(await screen.findByRole('combobox', { name: 'Role for Marcus Lee' })).toHaveValue(
      'collaborator',
    );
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
    expect(csv).toContain('Percent closed');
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
