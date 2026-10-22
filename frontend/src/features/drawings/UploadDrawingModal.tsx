import { useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { FilePdfIcon, UploadSimpleIcon, XIcon } from '@phosphor-icons/react';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { FormAlert } from '../../components/FormAlert';
import { TextField } from '../../components/TextField';
import { uploadFileToUrl, useConfirmDrawing, useDrawingUploadUrl } from './api';
import { drawingErrorCopy } from './errors';
import { prepareDrawing, validateDrawing } from './prepareDrawing';

type UploadStatus = 'pending' | 'uploading' | 'confirming' | 'done' | 'failed';
interface UploadRow {
  id: string;
  file: File;
  name: string;
  status: UploadStatus;
  progress: number;
  error: string;
}

const nameWithoutExtension = (fileName: string) => fileName.replace(/\.(pdf|png|jpe?g)$/i, '');

// SRS 4.4.1-4.4.3 / Use Case 1: pick PDFs, name each, upload straight to storage via a
// presigned URL with a progress bar, and create the drawing record only once that upload
// is confirmed.
export function UploadDrawingModal({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<UploadRow[]>([]);
  const [rejections, setRejections] = useState<string[]>([]);
  const nextId = useRef(0);
  const inFlight = useRef(new Set<string>());
  const inputId = useId();
  const uploadUrl = useDrawingUploadUrl(projectId);
  const confirmDrawing = useConfirmDrawing(projectId);

  useEffect(() => {
    if (!open) {
      setRows([]);
      setRejections([]);
    }
  }, [open]);

  useEffect(() => {
    if (rows.length > 0 && rows.every((row) => row.status === 'done')) setOpen(false);
  }, [rows]);

  function updateRow(id: string, patch: Partial<UploadRow>) {
    setRows((previous) => previous.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  async function processRow(id: string) {
    const row = rows.find((candidate) => candidate.id === id);
    if (!row || inFlight.current.has(id) || row.status === 'done') return;
    inFlight.current.add(id);
    updateRow(id, { status: 'uploading', progress: 0, error: '' });
    try {
      const file = await prepareDrawing(row.file);
      const presign = await uploadUrl.mutateAsync({
        file_name: file.name,
        content_type: file.type,
        size_bytes: file.size,
      });
      await uploadFileToUrl(presign.upload_url, file, presign.headers, (percent) =>
        updateRow(id, { progress: percent }),
      );
      updateRow(id, { status: 'confirming' });
      await confirmDrawing.mutateAsync({
        key: presign.key,
        name: row.name.trim() || row.file.name,
      });
      updateRow(id, { status: 'done', progress: 100 });
    } catch (error) {
      updateRow(id, { status: 'failed', error: drawingErrorCopy(error) });
    } finally {
      inFlight.current.delete(id);
    }
  }

  function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    const accepted: UploadRow[] = [];
    const nextRejections: string[] = [];
    for (const file of files) {
      const reason = validateDrawing(file);
      if (reason) {
        nextRejections.push(`${file.name}: ${reason}`);
        continue;
      }
      accepted.push({
        id: String(nextId.current++),
        file,
        name: nameWithoutExtension(file.name),
        status: 'pending',
        progress: 0,
        error: '',
      });
    }
    setRejections(nextRejections);
    if (accepted.length) setRows((previous) => [...previous, ...accepted]);
  }

  const pending = rows.filter((row) => row.status === 'pending');
  const busy = rows.some((row) => row.status === 'uploading' || row.status === 'confirming');

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!inFlight.current.size) setOpen(value);
      }}
    >
      <Dialog.Trigger asChild>
        <Button variant="primary" icon={<UploadSimpleIcon size={20} weight="bold" aria-hidden />}>
          Upload Drawing
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-30 bg-ink/40" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-40 max-h-[85vh] w-[min(560px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-tile border border-rule bg-paper p-6 shadow-overlay"
        >
          <div className="mb-5 flex items-center justify-between gap-3">
            <Dialog.Title className="t-h2">Upload Drawing</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton label="Close upload drawing dialog">
                <XIcon size={22} weight="bold" aria-hidden />
              </IconButton>
            </Dialog.Close>
          </div>
          <label htmlFor={inputId} className="t-strong block cursor-pointer">
            Choose drawing files
          </label>
          <input
            id={inputId}
            type="file"
            accept="application/pdf,image/png,image/jpeg"
            multiple
            className="mt-2 w-full"
            onChange={handleFiles}
          />
          <p className="t-meta mt-2 text-graphite">
            PDF, PNG, or JPG. Up to 100 MB per file. Images are converted to PDF before upload.
          </p>
          {rejections.length > 0 && (
            <div className="mt-3">
              <FormAlert>
                {rejections.map((message) => (
                  <p key={message}>{message}</p>
                ))}
              </FormAlert>
            </div>
          )}
          {rows.length > 0 && (
            <ul className="mt-4 grid gap-4">
              {rows.map((row) => (
                <li key={row.id} className="rounded-control border border-rule p-3.5">
                  <div className="flex items-start gap-3">
                    <FilePdfIcon size={24} weight="bold" aria-hidden className="mt-1.5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <TextField
                        label={`Name for ${row.file.name}`}
                        value={row.name}
                        disabled={
                          row.status === 'uploading' ||
                          row.status === 'confirming' ||
                          row.status === 'done'
                        }
                        onChange={(event) => updateRow(row.id, { name: event.target.value })}
                      />
                      {(row.status === 'uploading' || row.status === 'confirming') && (
                        <div className="mt-2.5">
                          <progress
                            aria-label={`Upload progress for ${row.file.name}`}
                            className="h-2 w-full"
                            value={row.status === 'confirming' ? 100 : row.progress}
                            max={100}
                          />
                          <p className="t-meta mt-1 text-graphite">
                            {row.status === 'confirming' ? 'Saving…' : `${row.progress}%`}
                          </p>
                        </div>
                      )}
                      {row.status === 'done' && (
                        <p role="status" className="t-meta mt-2 text-graphite">
                          Uploaded
                        </p>
                      )}
                      {row.status === 'failed' && (
                        <div className="mt-2.5">
                          <FormAlert>{row.error}</FormAlert>
                          <Button className="mt-2" onClick={() => void processRow(row.id)}>
                            Retry
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-5 flex justify-end gap-3">
            <Dialog.Close asChild>
              <Button variant="quiet">Cancel</Button>
            </Dialog.Close>
            <Button
              variant="primary"
              disabled={!pending.length}
              loading={busy}
              loadingLabel="Uploading…"
              onClick={() => pending.forEach((row) => void processRow(row.id))}
            >
              Upload
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
