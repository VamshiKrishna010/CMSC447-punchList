import { useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Button } from '../../components/Button';
import { FormAlert } from '../../components/FormAlert';
import { CATEGORY_LABEL } from '../../lib/types';
import { categories, useCreateItem } from './api';

export function CreateItemDialog({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<(typeof categories)[number]>('other');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const busy = useRef(false);
  const create = useCreateItem(projectId);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!busy.current) setOpen(value);
      }}
    >
      <Dialog.Trigger asChild>
        <Button variant="primary">Create Punch Item</Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-30 bg-ink/40" />
        <Dialog.Content className="pin-placement-dialog">
          <Dialog.Title className="t-h2">Create Punch Item</Dialog.Title>
          <Dialog.Description className="my-4 text-sm">
            Create the item first, then link its location from Drawings & Pins.
          </Dialog.Description>
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy.current) return;
              if (!title.trim()) {
                setError('Enter a title.');
                return;
              }
              busy.current = true;
              setError('');
              try {
                await create.mutateAsync({
                  title: title.trim(),
                  category,
                  description: description.trim() || null,
                });
                setOpen(false);
                setTitle('');
                setDescription('');
              } catch {
                setError('Could not create the item. Your entries are preserved. Try again.');
              } finally {
                busy.current = false;
              }
            }}
          >
            <label className="grid gap-2">
              Title
              <input
                className="min-h-11 rounded-control border border-field bg-paper px-3"
                required
                maxLength={100}
                value={title}
                disabled={create.isPending}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label className="grid gap-2">
              Category
              <select
                className="min-h-11 rounded-control border border-field bg-paper px-3"
                value={category}
                disabled={create.isPending}
                onChange={(e) => setCategory(e.target.value as typeof category)}
              >
                {categories.map((value) => (
                  <option key={value} value={value}>
                    {CATEGORY_LABEL[value]}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-2">
              Description
              <textarea
                className="min-h-24 rounded-control border border-field bg-paper p-3"
                maxLength={2000}
                value={description}
                disabled={create.isPending}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            {error && <FormAlert>{error}</FormAlert>}
            <div className="flex gap-3">
              <Button disabled={create.isPending} onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={create.isPending}>
                Create Item
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
