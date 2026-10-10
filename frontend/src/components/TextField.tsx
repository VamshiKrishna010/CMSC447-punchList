import { useId } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import { WarningCircleIcon } from '@phosphor-icons/react';

export type TextFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string;
  error?: string;
  trailing?: ReactNode;
};

export function TextField({
  label,
  hint,
  error,
  trailing,
  className = '',
  id,
  ...props
}: TextFieldProps) {
  const generated = useId();
  const fieldId = id ?? generated;
  return (
    <div className="grid gap-2">
      <label htmlFor={fieldId} className="t-strong text-[0.9375rem]">
        {label}
      </label>
      <div className="relative">
        <input
          {...props}
          id={fieldId}
          aria-invalid={!!error}
          aria-describedby={error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined}
          className={`t-body h-12 w-full min-w-0 rounded-control bg-paper px-3.5 focus:border-ink ${error ? 'border-2 border-ink' : 'border-[1.5px] border-field'} ${trailing ? 'pr-19' : ''} ${className}`}
        />
        {trailing}
      </div>
      {hint && !error && (
        <p id={`${fieldId}-hint`} className="t-meta text-graphite">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${fieldId}-error`} className="t-meta flex items-start gap-1.5 text-ink">
          <WarningCircleIcon size={16} weight="bold" aria-hidden className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}
