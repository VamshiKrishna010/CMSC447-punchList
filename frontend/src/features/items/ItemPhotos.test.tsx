import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { renderSignedIn } from '../../test/render';
import { server } from '../../test/setup';
import { api, setAccessToken } from '../../lib/apiClient';
import { login } from '../auth/api';
import { users } from '../../mocks/data';
import { ProjectItemPage } from '../dashboard/WorkspacePages';
import { DrawingViewerPage } from '../drawings/DrawingViewer';
import type { Size } from '../drawings/viewerModel';
import { resetPhotoUploads } from './photoUploads';

// SRS 4.6.1, 4.6.3–4.6.5 / Use Case 5 / UC2 step 3: photo upload on items.

// jsdom's XHR can't send its File implementation, so the transport is adapted (as in
// DrawingsPage.test.tsx); presigning, the PUT to storage, and confirmation stay real.
vi.mock('../drawings/api', async (original) => ({
  ...(await original<typeof import('../drawings/api')>()),
  uploadFileToUrl: async (
    url: string,
    file: File,
    headers: Record<string, string>,
    onProgress: (value: number) => void,
  ) => {
    onProgress(40);
    await new Promise((resolve) => setTimeout(resolve, 30));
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

vi.mock('../drawings/DrawingSurface', () => ({
  DrawingSurface: ({
    onSize,
    onPages,
    onReady,
    page,
    scale,
  }: {
    onSize: (size: Size) => void;
    onPages: (pages: number) => void;
    onReady: (ready: boolean) => void;
    page: number;
    scale: number;
  }) => {
    useEffect(() => {
      onSize({ width: 1000, height: 700 });
      onPages(2);
      onReady(true);
    }, [onSize, onPages, onReady, page, scale]);
    return <div aria-label="Rendered PDF test surface" />;
  },
}));

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13];
const png = (name: string) => new File([new Uint8Array(PNG)], name, { type: 'image/png' });
const heic = (name: string) =>
  // ISO BMFF: 4-byte box size, then "ftyp". Browsers often give HEIC an empty type.
  new File([new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63])], name, {
    type: '',
  });

type Media = { id: string; original_name: string; content_type: string };
const itemMedia = async (itemId: string) =>
  (await api<{ media: Media[] }>(`/punch-items/${itemId}`)).media;

async function signInAs(userId: string) {
  const user = users.find((candidate) => candidate.id === userId)!;
  const payload = await login(user.email, 'Retrievers2026');
  setAccessToken(payload.access_token, payload.expires_in);
}

/** Add a photo through the real upload-url -> PUT -> confirm API, as the signed-in user. */
async function addPhotoViaApi(itemId: string, name: string) {
  const presign = await api<{ upload_url: string; headers: Record<string, string>; key: string }>(
    `/punch-items/${itemId}/media/upload-url`,
    {
      method: 'POST',
      body: JSON.stringify({ file_name: name, content_type: 'image/png', size_bytes: PNG.length }),
    },
  );
  const put = await fetch(presign.upload_url, {
    method: 'PUT',
    headers: presign.headers,
    body: new Uint8Array(PNG),
  });
  expect(put.ok).toBe(true);
  await api(`/punch-items/${itemId}/media`, {
    method: 'POST',
    body: JSON.stringify({ key: presign.key, file_name: name }),
  });
}

function trackUploadUrlRequests() {
  const bodies: { content_type: string; file_name: string }[] = [];
  server.events.on('request:start', async ({ request }) => {
    if (request.method === 'POST' && request.url.endsWith('/media/upload-url'))
      bodies.push(await request.clone().json());
  });
  return bodies;
}

async function openItem(itemId: string, userId = 'dana') {
  await renderSignedIn(
    <Routes>
      <Route path="/projects/:projectId/items/:itemId" element={<ProjectItemPage />} />
    </Routes>,
    userId,
    `/projects/P1/items/${itemId}`,
  );
  const photos = await screen.findByRole('region', { name: 'Photos' });
  await waitFor(() => expect(within(photos).queryByText('Loading photos…')).toBeNull());
  return photos;
}

async function openViewerAndPlace() {
  await renderSignedIn(
    <Routes>
      <Route path="/projects/:projectId/drawings/:drawingId" element={<DrawingViewerPage />} />
    </Routes>,
    'dana',
    '/projects/P1/drawings/d-a101',
  );
  await screen.findByRole('heading', { level: 1, name: 'A-101 First Floor Plan' });
  const canvas = await screen.findByRole('region', { name: 'Interactive drawing canvas' });
  await userEvent.click(screen.getByRole('button', { name: '+ Add Item' }));
  vi.spyOn(screen.getByTestId('drawing-content'), 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 1000,
    height: 700,
    x: 0,
    y: 0,
    right: 1000,
    bottom: 700,
    toJSON: () => ({}),
  });
  fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 300, clientY: 140 });
  fireEvent.pointerUp(canvas, { pointerId: 1, button: 0, clientX: 300, clientY: 140 });
  return screen.findByRole('complementary', { name: 'New punch item' });
}

describe('Item photos', () => {
  // The upload queue is module state; start each test with it empty.
  beforeEach(() => resetPhotoUploads());
  afterEach(() => {
    server.events.removeAllListeners();
    vi.restoreAllMocks();
  });

  it('rejects other file types and files over 25 MB, naming the rules, and sends nothing (UC5 2a)', async () => {
    const photos = await openItem('i14');
    const requests = trackUploadUrlRequests();
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(
      within(photos).getByLabelText('Choose from Library'),
      new File(['GIF89a'], 'sketch.gif', { type: 'image/gif' }),
    );
    expect(within(photos).getByRole('alert')).toHaveTextContent(
      "sketch.gif can't be added. Photos must be JPEG, PNG, or HEIC, up to 25 MB each.",
    );
    const huge = png('huge.png');
    Object.defineProperty(huge, 'size', { value: 25 * 1024 * 1024 + 1 });
    await user.upload(within(photos).getByLabelText('Choose from Library'), huge);
    expect(within(photos).getByRole('alert')).toHaveTextContent(
      'huge.png is larger than 25 MB. Photos must be JPEG, PNG, or HEIC, up to 25 MB each.',
    );
    expect(requests).toHaveLength(0);
    expect(await itemMedia('i14')).toHaveLength(0);
  });

  it('disables adding at 10 photos and says why (UC5 2b)', async () => {
    await signInAs('dana');
    for (let index = 0; index < 10; index++) await addPhotoViaApi('i14', `photo-${index}.png`);
    const photos = await openItem('i14');
    await within(photos).findByRole('button', { name: 'Open photo photo-9.png' });
    expect(within(photos).getByRole('button', { name: '+ Take Photo' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(within(photos).getByRole('button', { name: '+ Choose from Library' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(within(photos).getByText('Maximum of 10 photos per item')).toBeInTheDocument();
    expect(within(photos).getByLabelText('Take Photo')).toBeDisabled();
  });

  it('offers the camera and the library, and caps a multi-pick at 10', async () => {
    await signInAs('dana');
    for (let index = 0; index < 8; index++) await addPhotoViaApi('i14', `photo-${index}.png`);
    const photos = await openItem('i14');
    await within(photos).findByRole('button', { name: 'Open photo photo-7.png' });
    const camera = within(photos).getByLabelText('Take Photo');
    expect(camera).toHaveAttribute('capture', 'environment');
    expect(camera).toHaveAttribute('accept', expect.stringContaining('image/heic'));
    await userEvent.upload(within(photos).getByLabelText('Choose from Library'), [
      png('a.png'),
      png('b.png'),
      png('c.png'),
    ]);
    expect(within(photos).getByRole('alert')).toHaveTextContent(
      "c.png wasn't added. Maximum of 10 photos per item.",
    );
    await within(photos).findByRole('button', { name: 'Open photo b.png' });
    expect(await itemMedia('i14')).toHaveLength(10);
  });

  it('uploads with a progress bar, shows the thumbnail and full size, and logs Media added', async () => {
    const photos = await openItem('i14');
    await userEvent.upload(within(photos).getByLabelText('Choose from Library'), png('site.png'));
    expect(
      await within(photos).findByRole('progressbar', { name: 'Uploading site.png' }),
    ).toBeInTheDocument();
    const tile = await within(photos).findByRole('button', { name: 'Open photo site.png' });
    expect(within(tile).getByRole('img', { name: 'site.png' })).toHaveAttribute(
      'src',
      expect.stringContaining('/mock-media-files/'),
    );
    expect(within(photos).queryByRole('progressbar')).not.toBeInTheDocument();
    const history = screen.getByRole('region', { name: 'History' });
    expect(await within(history).findByText('added a photo or video')).toBeInTheDocument();

    await userEvent.click(tile);
    const viewer = await screen.findByRole('dialog', { name: 'site.png' });
    expect(within(viewer).getByText(/Added by Dana Whitfield/)).toBeInTheDocument();
    expect(within(viewer).getByRole('link', { name: 'Open original' })).toHaveAttribute(
      'href',
      expect.stringContaining('/mock-media-files/'),
    );
  });

  it('saves nothing when an upload fails, and Retry adds the photo (UC5 3a)', async () => {
    window.history.replaceState({}, '', '/?mockDelay=0&mockFail=media-confirm');
    const photos = await openItem('i14');
    await userEvent.upload(within(photos).getByLabelText('Choose from Library'), png('leak.png'));
    const failed = await within(photos).findByRole('group', { name: 'leak.png failed' });
    expect(within(failed).getByRole('alert')).toHaveTextContent('Upload failed. Retry?');
    expect(await itemMedia('i14')).toHaveLength(0);

    window.history.replaceState({}, '', '/?mockDelay=0');
    await userEvent.click(within(failed).getByRole('button', { name: 'Retry leak.png' }));
    await within(photos).findByRole('button', { name: 'Open photo leak.png' });
    expect((await itemMedia('i14')).map((entry) => entry.original_name)).toEqual(['leak.png']);
  });

  it('accepts a HEIC photo with no browser type, uploads it as image/heic, and shows a placeholder', async () => {
    const photos = await openItem('i14');
    const requests = trackUploadUrlRequests();
    await userEvent.upload(
      within(photos).getByLabelText('Choose from Library'),
      heic('IMG_1.heic'),
    );
    const tile = await within(photos).findByRole('button', { name: 'Open photo IMG_1.heic' });
    expect(within(tile).getByText('HEIC photo')).toBeInTheDocument();
    expect(requests[0]).toMatchObject({ file_name: 'IMG_1.heic', content_type: 'image/heic' });
    expect((await itemMedia('i14'))[0].content_type).toBe('image/heic');
  });

  it.each([
    ['marcus', true], // the uploader
    ['dana', true], // an Admin
    ['priya', false], // a Power Collaborator who didn't upload it
  ])(
    'shows Remove to %s only when they uploaded it or are an Admin (4.6.5)',
    async (userId, can) => {
      await signInAs('marcus');
      await addPhotoViaApi('i9', 'diffuser.png');
      const photos = await openItem('i9', userId);
      await userEvent.click(
        await within(photos).findByRole('button', { name: 'Open photo diffuser.png' }),
      );
      const viewer = await screen.findByRole('dialog', { name: 'diffuser.png' });
      expect(!!within(viewer).queryByRole('button', { name: 'Remove photo' })).toBe(can);
      if (userId !== 'priya') return;
      // The server refuses too.
      const [photo] = await itemMedia('i9');
      await expect(api(`/media/${photo.id}`, { method: 'DELETE' })).rejects.toMatchObject({
        status: 403,
      });
    },
  );

  it('lets an Admin remove a photo and logs the removal', async () => {
    await signInAs('marcus');
    await addPhotoViaApi('i9', 'diffuser.png');
    const photos = await openItem('i9', 'dana');
    await userEvent.click(
      await within(photos).findByRole('button', { name: 'Open photo diffuser.png' }),
    );
    const viewer = await screen.findByRole('dialog', { name: 'diffuser.png' });
    await userEvent.click(within(viewer).getByRole('button', { name: 'Remove photo' }));
    await userEvent.click(within(viewer).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await within(photos).findByText('No photos yet.')).toBeInTheDocument();
    const history = screen.getByRole('region', { name: 'History' });
    expect(await within(history).findByText('removed a photo or video')).toBeInTheDocument();
  });

  it('uploads photos picked in the create form right after the item saves (UC2 step 3)', async () => {
    const form = await openViewerAndPlace();
    const user = userEvent.setup();
    await user.type(within(form).getByLabelText('Title (required)'), 'Cracked tile');
    await user.selectOptions(within(form).getByLabelText('Category (required)'), 'finishes');
    const photos = within(form).getByRole('region', { name: 'Photos' });
    await user.upload(within(photos).getByLabelText('Choose from Library'), [
      png('north.png'),
      png('south.png'),
    ]);
    expect(within(photos).getByRole('img', { name: 'Preview of north.png' })).toBeInTheDocument();
    await user.click(within(photos).getByRole('button', { name: 'Remove south.png' }));
    await user.upload(within(photos).getByLabelText('Choose from Library'), png('east.png'));
    await user.click(within(form).getByRole('button', { name: 'Save Item' }));

    expect(
      await screen.findByText(/Punch item #\d+ created\. Uploading 2 photos…/),
    ).toBeInTheDocument();
    const details = await screen.findByRole('complementary', { name: 'Selected punch item' });
    await within(details).findByRole('button', { name: 'Open photo north.png' });
    await within(details).findByRole('button', { name: 'Open photo east.png' });
    const { items } = await api<{ items: { id: string; title: string }[] }>(
      '/projects/P1/punch-items?limit=500',
    );
    const created = items.find((item) => item.title === 'Cracked tile')!;
    expect((await itemMedia(created.id)).map((entry) => entry.original_name)).toEqual([
      'north.png',
      'east.png',
    ]);
  });

  it('keeps the item and the other photos when one upload fails, with Retry on the item', async () => {
    let failedOnce = false;
    server.use(
      http.post('*/punch-items/:itemId/media', async ({ request }) => {
        const body = (await request.clone().json()) as { file_name: string };
        if (body.file_name !== 'bad.png' || failedOnce) return undefined;
        failedOnce = true;
        return HttpResponse.json({ detail: { code: 'mock_failure' } }, { status: 500 });
      }),
    );
    const form = await openViewerAndPlace();
    const user = userEvent.setup();
    await user.type(within(form).getByLabelText('Title (required)'), 'Scuffed door');
    await user.selectOptions(within(form).getByLabelText('Category (required)'), 'finishes');
    await user.upload(within(form).getByLabelText('Choose from Library'), [
      png('good.png'),
      png('bad.png'),
    ]);
    await user.click(within(form).getByRole('button', { name: 'Save Item' }));

    const details = await screen.findByRole('complementary', { name: 'Selected punch item' });
    await within(details).findByRole('button', { name: 'Open photo good.png' });
    const failed = await within(details).findByRole('group', { name: 'bad.png failed' });
    const { items } = await api<{ items: { id: string; title: string }[] }>(
      '/projects/P1/punch-items?limit=500',
    );
    const created = items.find((item) => item.title === 'Scuffed door');
    expect(created).toBeDefined();
    expect((await itemMedia(created!.id)).map((entry) => entry.original_name)).toEqual([
      'good.png',
    ]);

    await user.click(within(failed).getByRole('button', { name: 'Retry bad.png' }));
    await within(details).findByRole('button', { name: 'Open photo bad.png' });
    expect((await itemMedia(created!.id)).map((entry) => entry.original_name)).toEqual([
      'good.png',
      'bad.png',
    ]);
  });

  it('caps photos picked in the create form at 10', async () => {
    const form = await openViewerAndPlace();
    const photos = within(form).getByRole('region', { name: 'Photos' });
    await userEvent.upload(
      within(photos).getByLabelText('Choose from Library'),
      Array.from({ length: 10 }, (_, index) => png(`p${index}.png`)),
    );
    expect(within(photos).getByText('Maximum of 10 photos per item')).toBeInTheDocument();
    expect(within(photos).getByRole('button', { name: '+ Choose from Library' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });
});
