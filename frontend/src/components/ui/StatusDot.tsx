import { cn } from '../../lib/cn';

export type StatusTone = 'ok' | 'warn' | 'danger' | 'idle';

const COLOR: Record<StatusTone, string> = {
  ok: 'bg-success',
  warn: 'bg-warn',
  danger: 'bg-danger',
  idle: 'bg-faint',
};

export function StatusDot({
  tone = 'idle',
  pulse = false,
  className,
}: {
  tone?: StatusTone;
  pulse?: boolean;
  className?: string;
}) {
  return (
    <span className={cn('relative inline-flex size-2 shrink-0', className)} aria-hidden>
      {pulse && (
        <span
          className={cn('absolute inline-flex h-full w-full animate-ping rounded-full opacity-60', COLOR[tone])}
        />
      )}
      <span className={cn('relative inline-flex size-2 rounded-full', COLOR[tone])} />
    </span>
  );
}
