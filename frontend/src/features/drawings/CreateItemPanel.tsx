import { useId, useRef, useState } from 'react';
import { WarningCircleIcon, XIcon } from '@phosphor-icons/react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/Button';
import { FormAlert } from '../../components/FormAlert';
import { IconButton } from '../../components/IconButton';
import { TextField } from '../../components/TextField';
import { ApiError } from '../../lib/apiClient';
import { toISODate } from '../../lib/dates';
import { CATEGORY_LABEL, PRIORITY_LABEL } from '../../lib/types';
import type { Category, Priority, ProjectSummary } from '../../lib/types';
import { categories, useCreateItem, useMembers } from '../items/api';
import { errorCopy } from '../items/errors';
import { ItemPhotos } from '../items/ItemPhotos';
import { queuePhotoUploads } from '../items/photoUploads';
import type { DrawingDetail } from './viewerApi';
import type { Point } from './viewerModel';

type Field = 'title' | 'category' | 'description' | 'location' | 'due_date';
const FIELD_ORDER: Field[] = ['title', 'category', 'description', 'location', 'due_date'];
const inputClass = 'min-h-11 w-full rounded-control bg-paper px-3';
const border = (error?: string) => (error ? 'border-2 border-ink' : 'border-[1.5px] border-field');

// SRS 4.5.2 / Use Case 2 step 4: the item form opens beside the drawing once a pin is placed.
export function CreateItemPanel({
  project,
  drawing,
  draft,
  onCancel,
  onSaved,
}: {
  project: ProjectSummary;
  drawing: DrawingDetail;
  draft: { point: Point; page: number };
  onCancel: () => void;
  onSaved: (item: { item_number: number; pin?: { id: string } | null }, photoCount: number) => void;
}) {
  const id = useId();
  const [values, setValues] = useState({
    title: '',
    category: '' as Category | '',
    description: '',
    location: '',
    priority: 'medium' as Priority,
    due_date: '',
    assignee_id: '',
  });
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({});
  const [message, setMessage] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);
  const client = useQueryClient();
  const submitting = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const create = useCreateItem(project.id);
  const members = useMembers(project.id);
  const today = toISODate(new Date());

  const errors: Partial<Record<Field, string>> = {};
  if (!values.title.trim()) errors.title = 'Enter a title.';
  else if (values.title.trim().length > 100)
    errors.title = 'Title must be 100 characters or fewer.';
  if (!values.category) errors.category = 'Choose a category.';
  if (values.description.length > 2000)
    errors.description = 'Description must be 2,000 characters or fewer.';
  if (values.location.length > 120) errors.location = 'Location must be 120 characters or fewer.';
  if (values.due_date && values.due_date < today)
    errors.due_date = 'Due date cannot be in the past.';
  const shown = (field: Field) => (touched[field] ? errors[field] : undefined);

  const set = (field: keyof typeof values, value: string, validate = true) => {
    setValues((current) => ({ ...current, [field]: value }));
    // Validate as the user types (UC2 step 4).
    if (validate) setTouched((current) => ({ ...current, [field]: true }));
  };
  const blur = (field: Field) => setTouched((current) => ({ ...current, [field]: true }));

  return (
    <aside aria-label="New punch item" className="drawing-details">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="t-h2">New punch item</h2>
        <IconButton label="Cancel new punch item" onClick={onCancel}>
          <XIcon size={22} aria-hidden />
        </IconButton>
      </div>
      <p className="t-meta text-graphite">
        {drawing.name} · Page {draft.page} · {(draft.point.x * 100).toFixed(1)}% across,{' '}
        {(draft.point.y * 100).toFixed(1)}% down
      </p>
      <p className="t-meta mt-1 text-graphite">Tap the drawing again to move the temporary pin.</p>
      <form
        ref={form}
        noValidate
        className="mt-5 grid gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          if (submitting.current) return;
          const invalid = FIELD_ORDER.filter((field) => errors[field]);
          if (invalid.length) {
            // Alt flow 4a: highlight missing fields and do not save.
            setTouched(Object.fromEntries(FIELD_ORDER.map((field) => [field, true])));
            form.current?.querySelector<HTMLElement>(`[name="${invalid[0]}"]`)?.focus();
            return;
          }
          submitting.current = true;
          setMessage('');
          try {
            const item = await create.mutateAsync({
              title: values.title.trim(),
              category: values.category as Category,
              description: values.description.trim() || null,
              location: values.location.trim() || null,
              priority: values.priority,
              due_date: values.due_date || null,
              assignee_id: values.assignee_id || null,
              pin: {
                drawing_id: drawing.id,
                page_number: draft.page,
                x: draft.point.x,
                y: draft.point.y,
              },
            });
            // UC2 step 3: the item now exists, so its photos can upload. They keep going after
            // this form closes; a failed photo shows Retry on the item and never undoes the item.
            queuePhotoUploads(client, item.id, photos);
            onSaved(item, photos.length);
          } catch (error) {
            // Alt flow 6a: the form and temporary pin stay so the user can retry.
            setMessage(
              error instanceof ApiError && error.status >= 400 && error.status < 500
                ? errorCopy(error)
                : "Couldn't save the item. Your entries and pin are kept. Check your connection and try again.",
            );
          } finally {
            submitting.current = false;
          }
        }}
      >
        <TextField
          label="Title (required)"
          name="title"
          maxLength={100}
          value={values.title}
          error={shown('title')}
          disabled={create.isPending}
          onChange={(event) => set('title', event.target.value)}
          onBlur={() => blur('title')}
        />
        <SelectField
          id={`${id}-category`}
          label="Category (required)"
          name="category"
          value={values.category}
          error={shown('category')}
          disabled={create.isPending}
          onChange={(value) => set('category', value)}
          onBlur={() => blur('category')}
          options={[
            ['', 'Select a category'],
            ...categories.map((value) => [value, CATEGORY_LABEL[value]] as const),
          ]}
        />
        <div className="grid gap-2">
          <label htmlFor={`${id}-description`} className="t-strong text-[0.9375rem]">
            Description
          </label>
          <textarea
            id={`${id}-description`}
            name="description"
            className={`min-h-24 rounded-control bg-paper p-3 ${border(shown('description'))}`}
            maxLength={2000}
            value={values.description}
            aria-invalid={!!shown('description')}
            aria-describedby={shown('description') ? `${id}-description-error` : undefined}
            disabled={create.isPending}
            onChange={(event) => set('description', event.target.value)}
          />
          <FieldError id={`${id}-description-error`} error={shown('description')} />
        </div>
        <TextField
          label="Location"
          name="location"
          hint="For example, Room 214, north wall"
          maxLength={120}
          value={values.location}
          error={shown('location')}
          disabled={create.isPending}
          onChange={(event) => set('location', event.target.value)}
        />
        <SelectField
          id={`${id}-priority`}
          label="Priority"
          name="priority"
          value={values.priority}
          disabled={create.isPending}
          onChange={(value) => set('priority', value, false)}
          options={Object.entries(PRIORITY_LABEL)}
        />
        <div className="grid gap-2">
          <label htmlFor={`${id}-due`} className="t-strong text-[0.9375rem]">
            Due date
          </label>
          <input
            id={`${id}-due`}
            name="due_date"
            type="date"
            min={today}
            className={`${inputClass} ${border(shown('due_date'))}`}
            value={values.due_date}
            aria-invalid={!!shown('due_date')}
            aria-describedby={shown('due_date') ? `${id}-due-error` : undefined}
            disabled={create.isPending}
            onChange={(event) => set('due_date', event.target.value)}
          />
          <FieldError id={`${id}-due-error`} error={shown('due_date')} />
        </div>
        <SelectField
          id={`${id}-assignee`}
          label="Assignee"
          name="assignee_id"
          value={values.assignee_id}
          disabled={create.isPending || members.isPending}
          onChange={(value) => set('assignee_id', value, false)}
          options={[
            ['', members.isError ? 'Unassigned (members could not be loaded)' : 'Unassigned'],
            // BR-06: only current project members can be assigned.
            ...(members.data ?? [])
              .filter((member) => member.is_active && !member.invitation_pending)
              .map(
                (member) =>
                  [
                    member.user_id,
                    `${member.first_name} ${member.last_name} · ${member.company.name}`,
                  ] as const,
              ),
          ]}
        />
        <ItemPhotos
          project={project}
          files={photos}
          onFilesChange={setPhotos}
          disabled={create.isPending}
        />
        {message && <FormAlert focus>{message}</FormAlert>}
        <div className="flex flex-wrap justify-end gap-3">
          <Button disabled={create.isPending} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={create.isPending}
            loadingLabel="Saving item…"
          >
            Save Item
          </Button>
        </div>
      </form>
    </aside>
  );
}

function FieldError({ id, error }: { id: string; error?: string }) {
  if (!error) return null;
  return (
    <p id={id} className="t-meta flex items-start gap-1.5 text-ink">
      <WarningCircleIcon size={16} weight="bold" aria-hidden className="mt-0.5 shrink-0" />
      {error}
    </p>
  );
}

function SelectField({
  id,
  label,
  name,
  value,
  error,
  disabled,
  options,
  onChange,
  onBlur,
}: {
  id: string;
  label: string;
  name: string;
  value: string;
  error?: string;
  disabled?: boolean;
  options: readonly (readonly [string, string])[];
  onChange: (value: string) => void;
  onBlur?: () => void;
}) {
  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="t-strong text-[0.9375rem]">
        {label}
      </label>
      <select
        id={id}
        name={name}
        className={`${inputClass} ${border(error)}`}
        value={value}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
      >
        {options.map(([optionValue, optionLabel]) => (
          <option key={optionValue} value={optionValue}>
            {optionLabel}
          </option>
        ))}
      </select>
      <FieldError id={`${id}-error`} error={error} />
    </div>
  );
}
