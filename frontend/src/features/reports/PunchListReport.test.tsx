/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { api } from '../../lib/apiClient';
import { getMockItems } from '../../mocks/items';
import { projectsFor } from '../../mocks/data';
import { renderSignedIn } from '../../test/render';
import { server } from '../../test/setup';
import { ProjectPage } from '../dashboard/WorkspacePages';
import { createPunchListPdf, punchListFilename } from './punchListPdf';
import { filterReportItems } from './punchListReportData';

const page = (
  <Routes>
    <Route path="/projects/:projectId/items" element={<ProjectPage section="Punch Items" />} />
  </Routes>
);
const png = Uint8Array.from(readFileSync('public/umbc-primary-logo.png'));
const options = {
  building: '',
  status: '',
  priority: '',
  assignee: '',
  from: '',
  to: '',
  photos: true,
  comments: true,
};

describe('Punch List Report', () => {
  it('filters by project, building, status, priority, assignee, date and selected items', () => {
    const project = projectsFor('dana').find((entry) => entry.id === 'P1')!;
    const example = getMockItems().find((item) => item.project_id === 'P1' && item.assignee_id)!;
    const match = {
      ...example,
      location: 'Building: Engineering; Floor 2; Room 201',
      created_at: '2026-01-10T17:00:00.000Z',
    };
    const other = { ...match, project_id: 'P2' };
    const otherBuilding = { ...match, location: 'Building: Library' };
    const otherAssignee = { ...match, assignee_id: null };
    const otherDate = { ...match, created_at: '2026-01-04T17:00:00.000Z' };
    const otherStatus = { ...match, status: 'closed' as const };
    const otherPriority = {
      ...match,
      priority: (match.priority === 'low' ? 'high' : 'low') as 'low' | 'high',
    };
    const notSelected = { ...match, id: 'another-item' };
    const result = filterReportItems(
      project,
      [
        match,
        other,
        otherBuilding,
        otherAssignee,
        otherDate,
        otherStatus,
        otherPriority,
        notSelected,
      ],
      {
        ...options,
        building: 'Engineering',
        status: match.status,
        priority: match.priority,
        assignee: match.assignee_id!,
        from: '2026-01-10',
        to: '2026-01-10',
        selected: new Set([match.id]),
      },
    );
    expect(result).toEqual([match]);
  });

  it('paginates long Letter reports and embeds photos where present', async () => {
    const project = projectsFor('dana').find((entry) => entry.id === 'P1')!;
    const item = getMockItems().find((entry) => entry.project_id === project.id)!;
    const photoUrl = '/api/punch-list-test-photo';
    server.use(
      http.get(photoUrl, () => new HttpResponse(png, { headers: { 'Content-Type': 'image/png' } })),
    );
    const entries = Array.from({ length: 8 }, (_, index) => ({
      ...item,
      id: String(index),
      item_number: index + 1,
      description: 'Document the condition of the wall, floor, and ceiling. '.repeat(
        index === 0 ? 100 : 4,
      ),
    }));
    const { bytes, missingPhotos } = await createPunchListPdf({
      project,
      building: project.location ?? '',
      generatedBy: 'Dana Whitfield',
      date: new Date(2026, 0, 10),
      entries,
      logo: png.buffer,
      loadItem: async (entry) => ({
        item: entry,
        comments: [],
        photos:
          entry.id === '0'
            ? [
                {
                  id: 'before',
                  media_type: 'image',
                  original_name: 'Before repair.png',
                  url: photoUrl,
                  content_type: 'image/png',
                  file_size_bytes: png.byteLength,
                  upload_date: '2026-01-10T12:00:00Z',
                  uploaded_by: item.created_by,
                },
                {
                  id: 'after',
                  media_type: 'image',
                  original_name: 'After repair.png',
                  url: photoUrl,
                  content_type: 'image/png',
                  file_size_bytes: png.byteLength,
                  upload_date: '2026-01-10T12:00:00Z',
                  uploaded_by: item.created_by,
                },
              ]
            : [],
      }),
    });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getTitle()).toBe('Punch List Report');
    expect(pdf.getAuthor()).toBe('Dana Whitfield');
    expect(pdf.getPageCount()).toBeGreaterThan(2);
    expect(
      pdf.getPages().every((sheet) => sheet.getWidth() === 612 && sheet.getHeight() === 792),
    ).toBe(true);
    const images = pdf
      .getPages()
      .flatMap(
        (sheet) =>
          sheet.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict)?.keys() ?? [],
      );
    expect(images).toHaveLength(3);
    expect(missingPhotos).toBe(0);
    expect(punchListFilename('North Annex / Labs', new Date(2026, 0, 10))).toBe(
      'Punch_List_North_Annex_Labs_2026-01-10.pdf',
    );
  });

  it('generates a filtered PDF after switching projects and excludes optional details', async () => {
    const setup = await renderSignedIn(null, 'dana');
    const project = await api<{ id: string }>('/projects', {
      method: 'POST',
      body: JSON.stringify({ name: 'North Annex', description: null, location: 'North Building' }),
    });
    // BR-01: every item is pinned, so the new project needs a drawing first.
    const sheet = await PDFDocument.create();
    sheet.addPage();
    const sheetBytes = await sheet.save();
    const sheetUpload = await api<{
      upload_url: string;
      headers: Record<string, string>;
      key: string;
    }>(`/projects/${project.id}/drawings/upload-url`, {
      method: 'POST',
      body: JSON.stringify({
        file_name: 'E-101.pdf',
        content_type: 'application/pdf',
        size_bytes: sheetBytes.length,
      }),
    });
    await fetch(sheetUpload.upload_url, {
      method: 'PUT',
      headers: sheetUpload.headers,
      body: Buffer.from(sheetBytes),
    });
    const drawing = await api<{ id: string }>(`/projects/${project.id}/drawings`, {
      method: 'POST',
      body: JSON.stringify({ key: sheetUpload.key, name: 'E-101' }),
    });
    const item = await api<{ id: string }>(`/projects/${project.id}/punch-items`, {
      method: 'POST',
      body: JSON.stringify({
        title: 'Replace damaged panel',
        category: 'electrical',
        priority: 'high',
        pin: { drawing_id: drawing.id, page_number: 1, x: 0.5, y: 0.5 },
      }),
    });
    await api(`/punch-items/${item.id}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body: 'Test comment excluded by the report options' }),
    });
    const upload = await api<{ upload_url: string; headers: Record<string, string>; key: string }>(
      `/punch-items/${item.id}/media/upload-url`,
      {
        method: 'POST',
        body: JSON.stringify({
          file_name: 'Before.png',
          size_bytes: png.length,
          content_type: 'image/png',
        }),
      },
    );
    expect(
      (await fetch(upload.upload_url, { method: 'PUT', headers: upload.headers, body: png })).ok,
    ).toBe(true);
    await api(`/punch-items/${item.id}/media`, {
      method: 'POST',
      body: JSON.stringify({ key: upload.key, file_name: 'Before.png' }),
    });
    const readDetails = vi.fn();
    server.use(
      http.get(`/api/punch-items/${item.id}`, () => {
        readDetails();
        return new HttpResponse(null, { status: 403 });
      }),
      http.get(`/api/punch-items/${item.id}/comments`, () => {
        readDetails();
        return new HttpResponse(null, { status: 403 });
      }),
    );
    setup.unmount();
    server.use(http.get('/umbc-primary-logo.png', () => new HttpResponse(png)));
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const originalUrl = URL;
    const createObjectURL = vi.fn(() => 'blob:report-test');
    vi.stubGlobal(
      'URL',
      class extends originalUrl {
        static createObjectURL = createObjectURL;
        static revokeObjectURL() {}
      },
    );

    try {
      await renderSignedIn(page, 'dana', '/projects/P1/items');
      await userEvent.click(await screen.findByRole('button', { name: 'Export Report' }));
      const dialog = screen.getByRole('dialog');
      await userEvent.selectOptions(within(dialog).getByLabelText('Project'), project.id);
      await userEvent.selectOptions(within(dialog).getByLabelText('Priority'), 'high');
      await userEvent.selectOptions(within(dialog).getByLabelText('Items'), 'selected');
      await userEvent.click(await within(dialog).findByLabelText(/Replace damaged panel/));
      await userEvent.click(within(dialog).getByLabelText('Include photographs'));
      await userEvent.click(within(dialog).getByLabelText('Include comments and resolution notes'));
      expect(within(dialog).getByText('1 item in report')).toBeInTheDocument();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Download PDF' }));
      expect(await within(dialog).findByText('Report downloaded.')).toBeInTheDocument();
      expect(createObjectURL).toHaveBeenCalledOnce();
      expect(readDetails).not.toHaveBeenCalled();
      expect((download.mock.contexts[0] as HTMLAnchorElement).download).toMatch(
        /^Punch_List_North_Annex_\d{4}-\d{2}-\d{2}\.pdf$/,
      );
    } finally {
      download.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('keeps export restricted to project admins', async () => {
    await renderSignedIn(page, 'priya', '/projects/P1/items');
    expect(await screen.findByRole('heading', { name: 'Punch Items' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export Report' })).not.toBeInTheDocument();
    await expect(api('/projects/P1/exports')).rejects.toMatchObject({ status: 403 });
  });
});
