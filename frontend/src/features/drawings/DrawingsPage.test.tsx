import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { renderSignedIn } from '../../test/render';
import { ProjectPage } from '../dashboard/WorkspacePages';

const projectRoute = (section: string) => (
  <Routes>
    <Route path="/projects/:projectId/*" element={<ProjectPage section={section} />} />
  </Routes>
);

function pdfFile(name: string, pages = 1) {
  const body = `%PDF-1.4\n${'/Type /Page\n'.repeat(pages)}`;
  return new File([body], name, { type: 'application/pdf' });
}

describe('Drawings page', () => {
  it.each([
    ['dana', true],
    ['priya', false],
    ['marcus', false],
  ] as const)('shows the Upload Drawing button only to admins (%s)', async (userId, canUpload) => {
    await renderSignedIn(projectRoute('Drawings & Pins'), userId, '/projects/P1/drawings');
    await screen.findByRole('heading', { level: 1, name: 'Drawings' });
    expect(!!screen.queryByRole('button', { name: 'Upload Drawing' })).toBe(canUpload);
  });

  it('rejects a non-PDF file and saves nothing', async () => {
    await renderSignedIn(projectRoute('Drawings & Pins'), 'dana', '/projects/P1/drawings');
    const user = userEvent.setup({ applyAccept: false });
    await user.click(await screen.findByRole('button', { name: 'Upload Drawing' }));
    await user.upload(
      screen.getByLabelText('Choose PDF files'),
      new File(['not a pdf'], 'notes.txt', { type: 'text/plain' }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Drawings must be PDF files.');
    expect(screen.getByRole('button', { name: 'Upload' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('rejects a PDF larger than 100 MB', async () => {
    await renderSignedIn(projectRoute('Drawings & Pins'), 'dana', '/projects/P1/drawings');
    const user = userEvent.setup({ applyAccept: false });
    await user.click(await screen.findByRole('button', { name: 'Upload Drawing' }));
    const huge = pdfFile('huge.pdf');
    Object.defineProperty(huge, 'size', { value: 100 * 1024 * 1024 + 1 });
    await user.upload(screen.getByLabelText('Choose PDF files'), huge);
    expect(screen.getByRole('alert')).toHaveTextContent('File is larger than 100 MB.');
    expect(screen.getByRole('button', { name: 'Upload' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('uploads a PDF with an edited name and lists it with a thumbnail and item count', async () => {
    await renderSignedIn(projectRoute('Drawings & Pins'), 'dana', '/projects/P1/drawings');
    const user = userEvent.setup({ applyAccept: false });
    await user.click(await screen.findByRole('button', { name: 'Upload Drawing' }));
    const file = pdfFile('A-101 Plan.pdf');
    await user.upload(screen.getByLabelText('Choose PDF files'), file);
    const nameField = screen.getByLabelText(`Name for ${file.name}`);
    await user.clear(nameField);
    await user.type(nameField, 'First Floor Plan');
    await user.click(screen.getByRole('button', { name: 'Upload' }));
    expect(await screen.findByText('First Floor Plan')).toBeInTheDocument();
    expect(screen.getByText('0 items')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows "Upload failed, retry?" on failure and recovers on retry', async () => {
    window.history.replaceState({}, '', '/?mockDelay=0&mockFail=drawing-confirm');
    await renderSignedIn(projectRoute('Drawings & Pins'), 'dana', '/projects/P1/drawings');
    const user = userEvent.setup({ applyAccept: false });
    await user.click(await screen.findByRole('button', { name: 'Upload Drawing' }));
    const file = pdfFile('M-201.pdf');
    await user.upload(screen.getByLabelText('Choose PDF files'), file);
    await user.click(screen.getByRole('button', { name: 'Upload' }));
    expect(await screen.findByText('Upload failed, retry?')).toBeInTheDocument();
    expect(screen.queryByText('M-201')).not.toBeInTheDocument();
    window.history.replaceState({}, '', '/?mockDelay=0');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('M-201')).toBeInTheDocument();
  });
});
