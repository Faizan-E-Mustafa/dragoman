import type { LucideIcon } from 'lucide-react';
import { useRef, type KeyboardEvent, type ReactNode } from 'react';

import { cn } from '../../lib/cn';
import { Tooltip } from './Tooltip';

export interface TabItem {
  value: string;
  label: string;
  icon?: LucideIcon;
  disabled?: boolean;
  disabledReason?: string;
  badge?: ReactNode;
}

export function Tabs({
  items,
  value,
  onChange,
  className,
  ariaLabel = 'Sections',
}: {
  items: TabItem[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
  ariaLabel?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const move = (event: KeyboardEvent<HTMLDivElement>, from: number) => {
    const enabled = items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => !item.disabled);
    if (enabled.length === 0) return;

    const current = enabled.findIndex(({ index }) => index === from);
    let next = current;
    if (event.key === 'ArrowRight') next = (current + 1) % enabled.length;
    else if (event.key === 'ArrowLeft') next = (current - 1 + enabled.length) % enabled.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = enabled.length - 1;
    else return;

    event.preventDefault();
    refs.current[enabled[next].index]?.focus();
    onChange(items[enabled[next].index].value);
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn('-mb-px flex items-center gap-1 overflow-x-auto', className)}
      onKeyDown={(event) => {
        const from = refs.current.findIndex((node) => node === document.activeElement);
        if (from >= 0) move(event, from);
      }}
    >
      {items.map((item, index) => {
        const active = item.value === value;
        const Icon = item.icon;

        const button = (
          <button
            key={item.value}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            aria-disabled={item.disabled || undefined}
            tabIndex={active ? 0 : -1}
            onClick={() => {
              if (!item.disabled) onChange(item.value);
            }}
            className={cn(
              'relative -mb-px flex h-10 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-medium transition-colors',
              active
                ? 'border-accent text-text'
                : 'border-transparent text-muted hover:text-text',
              item.disabled && 'cursor-not-allowed text-faint hover:text-faint',
            )}
          >
            {Icon && <Icon className="hidden size-4 sm:block" aria-hidden />}
            <span>{item.label}</span>
            {item.badge}
          </button>
        );

        if (item.disabled && item.disabledReason) {
          return (
            <Tooltip key={item.value} content={item.disabledReason}>
              {button}
            </Tooltip>
          );
        }
        return button;
      })}
    </div>
  );
}
