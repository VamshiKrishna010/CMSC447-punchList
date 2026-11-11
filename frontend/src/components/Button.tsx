import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router-dom';

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'quiet';
  loading?: boolean;
  loadingLabel?: string;
  icon?: ReactNode;
  to?: string;
};

export function Button({
  variant = 'secondary',
  loading = false,
  loadingLabel,
  icon,
  to,
  children,
  className = '',
  onClick,
  disabled,
  ...props
}: Props) {
  const classes = `inline-flex min-w-11 shrink-0 items-center justify-center gap-2 rounded-control px-4 font-semibold ${
    variant === 'primary'
      ? 'h-13 border-2 border-ink bg-gold text-[1.0625rem] font-bold text-ink hover:bg-gold-hover active:translate-y-px'
      : variant === 'secondary'
        ? 'h-12 border-[1.5px] border-ink bg-paper text-ink hover:bg-hover'
        : 'min-h-11 px-1 text-ink underline underline-offset-[3px]'
  } ${className}`;
  const content = (
    <>
      {loading ? (
        <span
          aria-hidden
          className="size-4 animate-spin rounded-full border-2 border-ink border-t-gold"
        />
      ) : (
        icon
      )}
      {loading ? (loadingLabel ?? children) : children}
    </>
  );
  if (to)
    return (
      <Link to={to} className={classes}>
        {content}
      </Link>
    );
  return (
    <button
      {...props}
      type={props.type ?? 'button'}
      className={classes}
      aria-disabled={loading || disabled || undefined}
      onClick={(event) => {
        if (loading || disabled) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
    >
      {content}
    </button>
  );
}
