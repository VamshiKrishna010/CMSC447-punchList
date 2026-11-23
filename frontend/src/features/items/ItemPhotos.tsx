import { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { CameraIcon, ImageIcon, XIcon } from '@phosphor-icons/react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/Button';
import { FormAlert } from '../../components/FormAlert';
import { IconButton } from '../../components/IconButton';
import type { ProjectSummary } from '../../lib/types';
import { useAuth } from '../auth/AuthContext';
import { useItemMedia, useRemoveMedia } from './api';
import type { ItemMedia } from './api';
import { errorCopy } from './errors';
import {
  MAX_PHOTOS,
  PHOTO_ACCEPT,
  PHOTO_LIMIT,
  canAddMedia,
  canRemoveMedia,
  isHeic,
  photoContentType,
  validatePhoto,
} from './photoRules';
import {
  dismissPhotoUpload,
  queuePhotoUploads,
  retryPhotoUpload,
  usePhotoUploads,
} from './photoUploads';
import type { PhotoUpload } from './photoUploads';

// SRS 4.6.1, 4.6.3–4.6.5 / Use Case 5. One component, two modes:
// - draft: photos picked in the create-item form before the item exists (UC2 step 3);
//   the form uploads them right after the item is saved.
// - item: photos of an existing item, uploaded as soon as they are picked.
// Videos (4.6.2, a Could) are not offered; they'd reuse this upload flow with their own
// limits, a <video> tile, and no 10-photo cap.
type Props =
  | { project: ProjectSummary; itemId: string; readOnly?: boolean }
  | {
      project: ProjectSummary;
      files: File[];
      onFilesChange: (files: File[]) => void;
      disabled?: boolean;
    };

export function ItemPhotos(props: Props) {
  return 'itemId' in props ? <SavedPhotos {...props} /> : <DraftPhotos {...props} />;
}

const tileClass =
  'relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-control border border-rule bg-hover';

function DraftPhotos({
  files,
  onFilesChange,
  disabled,
}: {
  files: File[];
  onFilesChange: (files: File[]) => void;
  disabled?: boolean;
}) {
  const [rejections, setRejections] = useState<string[]>([]);
  return (
    <section aria-label="Photos" className="grid gap-3">
      <h3 className="t-strong text-[0.9375rem]">Photos</h3>
      <p className="t-meta text-graphite">Photos upload as soon as the item is saved.</p>
      {files.length > 0 && (
        <ul className="grid grid-cols-3 gap-2">
          {files.map((file, index) => (
            <li key={`${file.name}-${index}`} className="grid gap-1">
              <LocalPreview file={file} />
              <Button
                variant="quiet"
                disabled={disabled}
                aria-label={`Remove ${file.name}`}
                onClick={() => onFilesChange(files.filter((_, other) => other !== index))}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <AddPhotoControls
        count={files.length}
        disabled={disabled}
        onPick={(picked) => {
          const { accepted, rejected } = screenFiles(picked, files.length);
          setRejections(rejected);
          if (accepted.length) onFilesChange([...files, ...accepted]);
        }}
      />
      {rejections.length > 0 && <Rejections messages={rejections} />}
    </section>
  );
}

function SavedPhotos({
  project,
  itemId,
  readOnly,
}: {
  project: ProjectSummary;
  itemId: string;
  readOnly?: boolean;
}) {
  const client = useQueryClient();
  const { user } = useAuth();
  const media = useItemMedia(itemId);
  const uploads = usePhotoUploads(itemId);
  const [rejections, setRejections] = useState<string[]>([]);
  const [open, setOpen] = useState<ItemMedia>();
  const photos = (media.data ?? []).filter((entry) => entry.media_type === 'image');
  const count = photos.length + uploads.length;
  const canAdd = canAddMedia(project) && !readOnly;
  return (
    <section aria-label="Photos" className="grid gap-3">
      <h3 className="t-strong">Photos</h3>
      {media.isError && <FormAlert>Couldn't load this item's photos.</FormAlert>}
      {media.isPending ? (
        <p className="t-meta text-graphite">Loading photos…</p>
      ) : (
        !photos.length && !uploads.length && <p className="t-meta text-graphite">No photos yet.</p>
      )}
      {(photos.length > 0 || uploads.length > 0) && (
        <ul className="grid grid-cols-3 gap-2">
          {photos.map((photo) => (
            <li key={photo.id}>
              <button
                type="button"
                className={tileClass}
                aria-label={`Open photo ${photo.original_name ?? 'photo'}`}
                onClick={() => setOpen(photo)}
              >
                <PhotoImage photo={photo} />
              </button>
            </li>
          ))}
          {uploads.map((upload) => (
            <li key={upload.id}>
              <UploadTile upload={upload} onRetry={() => retryPhotoUpload(client, upload.id)} />
            </li>
          ))}
        </ul>
      )}
      {canAdd && (
        <AddPhotoControls
          count={count}
          onPick={(picked) => {
            const { accepted, rejected } = screenFiles(picked, count);
            setRejections(rejected);
            queuePhotoUploads(client, itemId, accepted);
          }}
        />
      )}
      {rejections.length > 0 && <Rejections messages={rejections} />}
      {open && (
        <PhotoViewer
          photo={open}
          canRemove={canRemoveMedia(project, user?.id, open.uploaded_by.id)}
          onClose={() => setOpen(undefined)}
        />
      )}
    </section>
  );
}

/** UC5 2a/2b: accept allowed photos up to the per-item limit; explain every rejection. */
function screenFiles(picked: File[], existing: number) {
  const accepted: File[] = [];
  const rejected: string[] = [];
  for (const file of picked) {
    const problem = validatePhoto(file);
    if (problem) rejected.push(problem);
    else if (existing + accepted.length >= MAX_PHOTOS)
      rejected.push(`${file.name} wasn't added. ${PHOTO_LIMIT}.`);
    else accepted.push(file);
  }
  return { accepted, rejected };
}

function Rejections({ messages }: { messages: string[] }) {
  return (
    <FormAlert>
      <ul>
        {messages.map((message, index) => (
          <li key={index}>{message}</li>
        ))}
      </ul>
    </FormAlert>
  );
}

// SRS 4.6.1: "Take Photo" opens the device camera (capture); "Choose from Library" opens
// the photo library or file picker. Both are disabled at 10 photos (UC5 2b).
function AddPhotoControls({
  count,
  disabled,
  onPick,
}: {
  count: number;
  disabled?: boolean;
  onPick: (files: File[]) => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const full = count >= MAX_PHOTOS;
  const pick = (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])];
    input.value = '';
    if (files.length) onPick(files);
  };
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          icon={<CameraIcon size={18} aria-hidden />}
          disabled={disabled || full}
          onClick={() => camera.current?.click()}
        >
          + Take Photo
        </Button>
        <Button
          icon={<ImageIcon size={18} aria-hidden />}
          disabled={disabled || full}
          onClick={() => library.current?.click()}
        >
          + Choose from Library
        </Button>
        <input
          ref={camera}
          type="file"
          accept={PHOTO_ACCEPT}
          capture="environment"
          aria-label="Take Photo"
          className="sr-only"
          tabIndex={-1}
          disabled={disabled || full}
          onChange={(event) => pick(event.currentTarget)}
        />
        <input
          ref={library}
          type="file"
          accept={PHOTO_ACCEPT}
          multiple
          aria-label="Choose from Library"
          className="sr-only"
          tabIndex={-1}
          disabled={disabled || full}
          onChange={(event) => pick(event.currentTarget)}
        />
      </div>
      <p className="t-meta text-graphite">
        {full
          ? PHOTO_LIMIT
          : `JPEG, PNG, or HEIC, up to 25 MB each. ${count} of ${MAX_PHOTOS} photos.`}
      </p>
    </div>
  );
}

function HeicPlaceholder({ name }: { name: string }) {
  return (
    <span className="grid place-items-center gap-1 p-2 text-center text-xs">
      <ImageIcon size={24} aria-hidden />
      <span>HEIC photo</span>
      <span className="line-clamp-2 break-all text-graphite">{name}</span>
    </span>
  );
}

// Only Safari decodes HEIC, and the backend makes no thumbnails, so other browsers get a
// labelled placeholder; the full-size link still downloads the original.
function PhotoImage({ photo, full = false }: { photo: ItemMedia; full?: boolean }) {
  const [broken, setBroken] = useState(false);
  const name = photo.original_name ?? 'Punch item photo';
  if (broken || isHeic(photo.content_type)) return <HeicPlaceholder name={name} />;
  return (
    <img
      src={photo.url}
      alt={name}
      loading="lazy"
      className={full ? 'max-h-[70dvh] w-full object-contain' : 'h-full w-full object-cover'}
      onError={() => setBroken(true)}
    />
  );
}

function LocalPreview({ file }: { file: File }) {
  const heic = isHeic(photoContentType(file) ?? '');
  const url = useMemo(
    () => (!heic && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null),
    [file, heic],
  );
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  const [broken, setBroken] = useState(false);
  return (
    <span className={tileClass}>
      {url && !broken ? (
        <img
          src={url}
          alt={`Preview of ${file.name}`}
          className="h-full w-full object-cover"
          onError={() => setBroken(true)}
        />
      ) : (
        <span role="img" aria-label={`Preview of ${file.name}`}>
          <HeicPlaceholder name={file.name} />
        </span>
      )}
    </span>
  );
}

function UploadTile({ upload, onRetry }: { upload: PhotoUpload; onRetry: () => void }) {
  if (upload.status === 'failed')
    return (
      <div
        className={`${tileClass} flex-col gap-1 p-2 text-center text-xs`}
        role="group"
        aria-label={`${upload.file.name} failed`}
      >
        <span className="break-all font-semibold">{upload.file.name}</span>
        <span role="alert">{upload.error}</span>
        <span className="flex gap-1">
          <Button variant="quiet" aria-label={`Retry ${upload.file.name}`} onClick={onRetry}>
            Retry
          </Button>
          <Button
            variant="quiet"
            aria-label={`Dismiss ${upload.file.name}`}
            onClick={() => dismissPhotoUpload(upload.id)}
          >
            Dismiss
          </Button>
        </span>
      </div>
    );
  return (
    <div className={`${tileClass} flex-col gap-2 p-2 text-xs`}>
      <span className="break-all">{upload.file.name}</span>
      <div
        role="progressbar"
        aria-label={`Uploading ${upload.file.name}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={upload.progress}
        className="h-2 w-full overflow-hidden rounded-full bg-paper"
      >
        <div className="h-full bg-ink" style={{ width: `${upload.progress}%` }} />
      </div>
      <span className="text-graphite">
        {upload.status === 'confirming' ? 'Saving…' : `${upload.progress}%`}
      </span>
    </div>
  );
}

// SRS 4.6.3: tap a thumbnail to see the full-size photo. SRS 4.6.5: remove (uploader or Admin).
function PhotoViewer({
  photo,
  canRemove,
  onClose,
}: {
  photo: ItemMedia;
  canRemove: boolean;
  onClose: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const remove = useRemoveMedia();
  const name = photo.original_name ?? 'Punch item photo';
  return (
    <Dialog.Root
      open
      onOpenChange={(value) => {
        if (!value && !remove.isPending) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-30 bg-ink/60" />
        <Dialog.Content className="pin-placement-dialog grid gap-4" aria-describedby={undefined}>
          <div className="flex items-start justify-between gap-3">
            <Dialog.Title className="t-h2 break-all">{name}</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton label="Close photo">
                <XIcon size={22} aria-hidden />
              </IconButton>
            </Dialog.Close>
          </div>
          <div className="flex justify-center rounded-control bg-hover">
            <PhotoImage photo={photo} full />
          </div>
          <p className="t-meta text-graphite">
            Added by {photo.uploaded_by.name} · {new Date(photo.upload_date).toLocaleString()}
          </p>
          <div className="flex flex-wrap gap-3">
            <a
              href={photo.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-12 items-center rounded-control border-[1.5px] border-ink bg-paper px-4 font-semibold hover:bg-hover"
            >
              Open original
            </a>
            {canRemove && !confirming && (
              <Button onClick={() => setConfirming(true)}>Remove photo</Button>
            )}
          </div>
          {confirming && (
            <div className="grid gap-3 rounded-control border border-rule p-3">
              <p className="text-sm">
                Remove this photo from the item? The removal is recorded in the item's history.
              </p>
              {remove.isError && <FormAlert>{errorCopy(remove.error)}</FormAlert>}
              <div className="flex gap-3">
                <Button disabled={remove.isPending} onClick={() => setConfirming(false)}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  loading={remove.isPending}
                  onClick={async () => {
                    try {
                      await remove.mutateAsync(photo.id);
                      onClose();
                    } catch {
                      /* The alert above explains the failure; the photo is kept. */
                    }
                  }}
                >
                  Remove
                </Button>
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
