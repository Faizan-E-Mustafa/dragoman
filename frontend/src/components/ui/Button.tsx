import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';

import { cn } from '../../lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'outline' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT: Record<ButtonVariant, string> = {
  primary:
    'bg-accent text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] hover:bg-accent-strong active:bg-accent',
  secondary:
    'border border-border bg-raised text-text hover:border-border-strong hover:bg-hover active:bg-raised',
  ghost: 'text-muted hover:bg-overlay hover:text-text',
  outline:
    'border border-border bg-transparent text-text hover:border-border-strong hover:bg-overlay',
  danger: 'bg-danger text-ink hover:brightness-110 active:brightness-95',
};

const SIZE: Record<ButtonSize, string> = {
  sm: 'h-8 gap-1.5 px-3 text-xs',
  md: 'h-9 gap-2 px-3.5 text-sm',
  lg: 'h-11 gap-2 px-5 text-sm',
};

const ICON_SIZE: Record<ButtonSize, string> = {
  sm: 'size-3.5',
  md: 'size-4',
  lg: 'size-4',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'secondary', size = 'md', loading = false, disabled, children, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      className={cn(
        'inline-flex select-none items-center justify-center whitespace-nowrap rounded-control font-medium transition-colors duration-150',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:ring-offset-2 focus-visible:ring-offset-bg',
        'disabled:pointer-events-none disabled:opacity-45',
        VARIANT[variant],
        SIZE[size],
        !loading &&
          (variant === 'primary' || variant === 'danger') &&
          'disabled:bg-border disabled:text-muted disabled:opacity-100',
        className,
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <Loader2 className={cn('animate-spin', ICON_SIZE[size])} aria-hidden />}
      {children}
    </button>
  );
});
