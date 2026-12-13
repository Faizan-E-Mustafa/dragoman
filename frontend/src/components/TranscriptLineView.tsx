import { Bot, Hand, Volume2, type LucideIcon } from 'lucide-react';

import { cn } from '../lib/cn';
import type { TranscriptLine } from '../lib/types';

const ROLE: Record<
  TranscriptLine['role'],
  { label: string; icon: LucideIcon; color: string; border: string; bg: string }
> = {
  agent: {
    label: 'Agent',
    icon: Bot,
    color: 'text-accent',
    border: 'border-accent/45',
    bg: 'bg-accent/[0.045]',
  },
  callee: {
    label: 'Receptionist',
    icon: Hand,
    color: 'text-muted',
    border: 'border-border-strong',
    bg: 'bg-overlay',
  },
  operator: {
    label: 'You',
    icon: Volume2,
    color: 'text-warn',
    border: 'border-warn/45',
    bg: 'bg-warn/[0.045]',
  },
};

function clock(at: number | string): string | null {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function TranscriptLineView({
  role,
  original,
  english,
  at,
}: {
  role: TranscriptLine['role'];
  original: string;
  english: string;
  at?: number | string;
}) {
  const meta = ROLE[role];
  const Icon = meta.icon;
  const time = at === undefined ? null : clock(at);

  return (
    <div className="flex gap-3">
      <div
        className={cn(
          'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-raised',
          meta.color,
        )}
      >
        <Icon className="size-3.5" aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className={cn('text-xs font-medium', meta.color)}>{meta.label}</span>
          {time && <time className="font-mono text-[10px] text-faint">{time}</time>}
        </div>
        <div
          className={cn(
            'mt-1 rounded-control border-l-2 py-1.5 pl-3 pr-2',
            meta.border,
            meta.bg,
          )}
        >
          <p className="text-sm leading-relaxed text-text">{english || original}</p>
          {english && english !== original && (
            <p className="mt-1 text-[13px] italic leading-relaxed text-muted">
              {original}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
