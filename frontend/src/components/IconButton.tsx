import { forwardRef } from 'react';
import type { ButtonHTMLAttributes } from 'react';

export const IconButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { label: string; tone?: 'light' | 'dark' }
>(function IconButton({ label, tone = 'light', className = '', ...props }, ref) {
  return (
    <button
      {...props}
      ref={ref}
      type="button"
      aria-label={label}
      className={`inline-flex size-11 shrink-0 items-center justify-center rounded-full ${tone === 'dark' ? 'on-dark text-white' : 'text-ink hover:bg-hover'} ${className}`}
    />
  );
});
