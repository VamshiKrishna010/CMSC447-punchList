import { XIcon } from '@phosphor-icons/react';
import { useRef, useState } from 'react';
import { Button } from '../../components/Button';
import { FormAlert } from '../../components/FormAlert';
import { PHOTO_COUNT_LIMIT, PHOTO_SIZE_LIMIT, PHOTO_TYPES } from '../../lib/itemPhotos';
import { useAuth } from '../auth/AuthContext';
import { useAttachPhoto, useRemovePhoto } from './api';
import { errorCopy } from './errors';

type Photo = {
  id: string;
  url: string;
  original_name: string | null;
  uploaded_by?: { id: string } | null;
};

export function ItemPhotos({
  itemId,
  photos,
  canUpload,
  canModerate,
  readOnly,
}: {
  itemId: string;
  photos: Photo[];
  canUpload: boolean;
  canModerate: boolean;
  readOnly: boolean;
}) {
  const { user } = useAuth();
  const upload = useAttachPhoto(itemId);
  const remove = useRemovePhoto(itemId);
  const input = useRef<HTMLInputElement>(null);
  const [validation, setValidation] = useState('');
  const [expandedPhotoId, setExpandedPhotoId] = useState<string>();

  return (
    <section aria-label="Issue photos" className="rounded-tile border border-rule bg-paper p-5">
      <h2 className="t-strong mb-3">Issue photos</h2>
      {photos.length === 0 ? (
        <p className="t-meta text-graphite">No photos yet.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((photo) => {
            const name = photo.original_name ?? 'Issue photo';
            const expanded = expandedPhotoId === photo.id;
            return (
              <li
                key={photo.id}
                className={expanded ? 'relative col-span-full min-w-0' : 'relative min-w-0'}
              >
                <button
                  type="button"
                  className="block w-full text-left underline"
                  aria-expanded={expanded}
                  onClick={() => setExpandedPhotoId(expanded ? undefined : photo.id)}
                >
                  <img
                    className={`w-full rounded-control bg-paper object-contain ${expanded ? 'max-h-[65vh]' : 'aspect-square'}`}
                    src={photo.url}
                    alt=""
                    loading="lazy"
                  />
                  <span className="block truncate">{name}</span>
                </button>
                {!readOnly && (canModerate || (user && photo.uploaded_by?.id === user.id)) && (
                  <button
                    type="button"
                    aria-label={`Delete ${name}`}
                    className="absolute right-1 top-1 grid size-11 place-items-center rounded-control border border-rule bg-paper text-[#e00000] dark:text-[#ff6262]"
                    disabled={remove.isPending}
                    onClick={() => {
                      if (window.confirm(`Delete ${name} from this punch item?`))
                        remove.mutate(photo.id);
                    }}
                  >
                    <XIcon size={24} weight="bold" aria-hidden />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {remove.isError && <FormAlert>{errorCopy(remove.error)}</FormAlert>}
      {canUpload && photos.length >= PHOTO_COUNT_LIMIT && (
        <p className="t-meta mt-3">This item has reached the 10-photo limit.</p>
      )}
      {canUpload && photos.length < PHOTO_COUNT_LIMIT && (
        <div className="mt-4 grid gap-2">
          <input
            ref={input}
            type="file"
            hidden
            aria-label="Choose an issue photo"
            accept={PHOTO_TYPES.join(',')}
            onChange={(event) => {
              const selected = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!selected || upload.isPending) return;
              upload.reset();
              setValidation('');
              if (!PHOTO_TYPES.includes(selected.type)) {
                setValidation('Choose a JPEG or PNG photo.');
              } else if (!selected.size || selected.size > PHOTO_SIZE_LIMIT) {
                setValidation('Choose a nonempty photo that is 25 MB or smaller.');
              } else {
                upload.mutate(selected);
              }
            }}
          />
          <div>
            <Button
              loading={upload.isPending}
              loadingLabel="Attaching photo?"
              onClick={() => input.current?.click()}
            >
              Attach photo
            </Button>
          </div>
          <p className="t-meta text-graphite">JPEG or PNG, up to 25 MB.</p>
          {validation && <FormAlert>{validation}</FormAlert>}
          {upload.isError && (
            <div className="grid justify-items-start gap-2">
              <FormAlert>{errorCopy(upload.error)}</FormAlert>
              <Button variant="quiet" onClick={() => upload.mutate(upload.variables)}>
                Retry upload
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
