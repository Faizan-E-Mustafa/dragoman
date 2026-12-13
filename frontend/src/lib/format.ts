export function parseDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTime(iso: string): string {
  const date = parseDate(iso);
  if (!date) return iso;
  return date.toLocaleString(undefined, {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDate(iso: string): string {
  const date = parseDate(iso);
  if (!date) return iso;
  return date.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatRelative(iso: string): string {
  const date = parseDate(iso);
  if (!date) return '';
  const diff = date.getTime() - Date.now();
  const abs = Math.abs(diff);
  const unit =
    abs < 60_000
      ? 'second'
      : abs < 3_600_000
        ? 'minute'
        : abs < 86_400_000
          ? 'hour'
          : 'day';
  const divisor =
    unit === 'second'
      ? 1000
      : unit === 'minute'
        ? 60_000
        : unit === 'hour'
          ? 3_600_000
          : 86_400_000;
  return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(
    Math.round(diff / divisor),
    unit,
  );
}

/** When a call saved at `createdAt` disappears, or null when retention is off. */
export function formatExpiry(createdAt: string, retentionDays: number): string | null {
  const date = parseDate(createdAt);
  if (!date || retentionDays <= 0) return null;
  const expires = new Date(date.getTime() + retentionDays * 86_400_000);
  return formatDate(expires.toISOString());
}
