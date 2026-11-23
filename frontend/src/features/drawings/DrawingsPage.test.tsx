import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { renderSignedIn } from '../../test/render';
import { ProjectPage } from '../dashboard/WorkspacePages';

// jsdom's XHR does not serialize its File implementation as native browser XHR
// does. Adapt only the binary transport; keep presigning and confirmation real.
vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  uploadFileToUrl: async (
    url: string,
    file: File,
    headers: Record<string, string>,
    onProgress: (value: number) => void,
  ) => {
    const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = reject;
      reader.readAsArrayBuffer(file);
    });
    const response = await fetch(url, { method: 'PUT', headers, body: bytes });
    if (!response.ok) throw new Error('upload_failed');
    onProgress(100);
  },
}));

const projectRoute = (section: string) => (
  <Routes>
    <Route path="/projects/:projectId/*" element={<ProjectPage section={section} />} />
  </Routes>
);

async function pdfFile(name: string, pages = 1) {
  const { PDFDocument } = await import('pdf-lib');
  const document = await PDFDocument.create();
  for (let page = 0; page < pages; page++) document.addPage([600, 800]);
  const bytes = await document.save();
  return new File([bytes as Uint8Array<ArrayBuffer>], name, { type: 'application/pdf' });
}

describe('Drawings page', () => {
  it.each([
    ['dana', true],
    ['priya', false],
    ['marcus', false],
  ] as const)('shows the Upload Drawing button only to admins (%s)', async (userId, canUpload) => {
    await renderSignedIn(projectRoute('Drawings & Pins'), userId, '/projects/P1/drawings');
    await screen.findByRole('heading', { level: 1, name: 'Drawings & Pins' });
    expect(!!screen.queryByRole('button', { name: 'Upload Drawing' })).toBe(canUpload);
  });

  it('rejects a non-PDF file and saves nothing', async () => {
    await renderSignedIn(projectRoute('Drawings & Pins'), 'dana', '/projects/P1/drawings');
    const user = userEvent.setup({ applyAccept: false });
    await user.click(await screen.findByRole('button', { name: 'Upload Drawing' }));
    await user.upload(
      screen.getByLabelText('Choose drawing files'),
      new File(['not a pdf'], 'notes.txt', { type: 'text/plain' }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a PDF, PNG, or JPG drawing.');
    expect(screen.getByRole('button', { name: 'Upload' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('rejects a PDF larger than 100 MB', async () => {
    await renderSignedIn(projectRoute('Drawings & Pins'), 'dana', '/projects/P1/drawings');
    const user = userEvent.setup({ applyAccept: false });
    await user.click(await screen.findByRole('button', { name: 'Upload Drawing' }));
    const huge = await pdfFile('huge.pdf');
    Object.defineProperty(huge, 'size', { value: 100 * 1024 * 1024 + 1 });
    await user.upload(screen.getByLabelText('Choose drawing files'), huge);
    expect(screen.getByRole('alert')).toHaveTextContent('File is larger than 100 MB.');
    expect(screen.getByRole('button', { name: 'Upload' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('uploads a PDF with an edited name and lists it with a thumbnail and item count', async () => {
    await renderSignedIn(projectRoute('Drawings & Pins'), 'dana', '/projects/P1/drawings');
    const user = userEvent.setup({ applyAccept: false });
    await user.click(await screen.findByRole('button', { name: 'Upload Drawing' }));
    const file = await pdfFile('A-101 Plan.pdf');
    await user.upload(screen.getByLabelText('Choose drawing files'), file);
    const nameField = screen.getByLabelText(`Name for ${file.name}`);
    await user.clear(nameField);
    await user.type(nameField, 'First Floor Plan');
    await user.click(screen.getByRole('button', { name: 'Upload' }));
    expect(await screen.findByText('First Floor Plan')).toBeInTheDocument();
    expect(screen.getByText(/0 items/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows "Upload failed, retry?" on failure and recovers on retry', async () => {
    window.history.replaceState({}, '', '/?mockDelay=0&mockFail=drawing-confirm');
    await renderSignedIn(projectRoute('Drawings & Pins'), 'dana', '/projects/P1/drawings');
    const user = userEvent.setup({ applyAccept: false });
    await user.click(await screen.findByRole('button', { name: 'Upload Drawing' }));
    const file = await pdfFile('M-201.pdf');
    await user.upload(screen.getByLabelText('Choose drawing files'), file);
    await user.click(screen.getByRole('button', { name: 'Upload' }));
    expect(await screen.findByText('Upload failed, retry?')).toBeInTheDocument();
    expect(screen.queryByText('M-201')).not.toBeInTheDocument();
    window.history.replaceState({}, '', '/?mockDelay=0');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('M-201')).toBeInTheDocument();
  });
});
