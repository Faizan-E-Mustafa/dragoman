import { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CalendarDays,
  CalendarPlus,
  Clock,
  PhoneOutgoing,
  RefreshCw,
  X,
} from 'lucide-react';

import { Badge, type BadgeTone } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardHeader } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/Toast';
import { listAppointments } from '../lib/api';
import { formatDateTime, formatRelative, parseDate } from '../lib/format';
import type { Appointment } from '../lib/types';

function statusTone(status: string): BadgeTone {
  const value = status.toLowerCase();
  if (['confirmed', 'booked', 'scheduled', 'accepted'].includes(value)) return 'success';
  if (['cancelled', 'canceled', 'declined', 'no-show'].includes(value)) return 'danger';
  if (['pending', 'tentative', 'rescheduling'].includes(value)) return 'warn';
  return 'neutral';
}

function sortRows(rows: Appointment[]) {
  const now = Date.now();
  return [...rows].sort((a, b) => {
    const left = parseDate(a.start_time)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const right = parseDate(b.start_time)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const leftUpcoming = left >= now;
    const rightUpcoming = right >= now;
    if (leftUpcoming !== rightUpcoming) return leftUpcoming ? -1 : 1;
    return leftUpcoming ? left - right : right - left;
  });
}

export function Appointments({
  onStartCall,
  onOpenCall,
}: {
  onStartCall: () => void;
  onOpenCall: (callId: string) => void;
}) {
  const toast = useToast();
  const [rows, setRows] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRows(sortRows(await listAppointments()));
    } catch (e) {
      const message = String(e);
      setError(message);
      toast({
        tone: 'error',
        title: 'Could not load appointments',
        description: 'Check the backend is running and try again.',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const upcoming = rows.filter((row) => {
    const date = parseDate(row.start_time);
    return date ? date.getTime() >= Date.now() : true;
  }).length;

  return (
    <div className="animate-in space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-[-0.02em] text-text">Appointments</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Everything the agent booked on your behalf, straight from the local calendar.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted">
          <CalendarDays className="size-4 text-faint" aria-hidden />
          {rows.length === 0
            ? 'No bookings'
            : `${upcoming} upcoming · ${rows.length} total`}
        </div>
      </div>

      <Card className="overflow-hidden">
        <CardHeader
          className="pb-5"
          title="Booked calls"
          description="Upcoming first, then most recent. Times are in your local timezone."
          actions={
            <Button variant="secondary" size="sm" onClick={() => void load()} loading={loading}>
              {!loading && <RefreshCw className="size-3.5" aria-hidden />}
              Refresh
            </Button>
          }
        />

        <div className="border-t border-border">
          {error && (
            <div className="m-4 flex items-start gap-3 rounded-control border border-danger/35 bg-danger/10 px-3.5 py-3 text-[13px] text-danger">
              <span className="min-w-0 flex-1 break-words">{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="rounded p-0.5 transition-colors hover:bg-danger/15"
                aria-label="Dismiss error"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
          )}

          {loading && rows.length === 0 ? (
            <div className="space-y-3 p-5" aria-label="Loading appointments">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="flex items-center gap-4">
                  <Skeleton className="h-4 w-38" />
                  <Skeleton className="h-4 flex-1" />
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-4 w-16" />
                </div>
              ))}
            </div>
          ) : rows.length === 0 ? (
            <EmptyState
              icon={CalendarPlus}
              title="No bookings yet"
              description="When the agent agrees a time on a call, the appointment appears here automatically."
              action={
                <Button variant="primary" onClick={onStartCall}>
                  <PhoneOutgoing className="size-4" aria-hidden />
                  Start a call
                </Button>
              }
            />
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs text-faint">
                      <th className="px-5 py-2.5 font-medium">When</th>
                      <th className="px-5 py-2.5 font-medium">Title</th>
                      <th className="px-5 py-2.5 font-medium">Attendee</th>
                      <th className="px-5 py-2.5 font-medium">Call</th>
                      <th className="px-5 py-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr
                        key={row.id}
                        className="border-b border-border/70 transition-colors last:border-0 hover:bg-overlay"
                      >
                        <td className="whitespace-nowrap px-5 py-3.5">
                          <div className="text-text">{formatDateTime(row.start_time)}</div>
                          <div className="mt-0.5 text-xs text-faint">
                            {formatRelative(row.start_time)}
                            {row.duration_min ? ` · ${row.duration_min} min` : ''}
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-text">{row.title}</td>
                        <td className="px-5 py-3.5 text-muted">{row.attendee_name || '—'}</td>
                        <td className="px-5 py-3.5">
                          {row.call_id ? (
                            <button
                              type="button"
                              onClick={() => onOpenCall(row.call_id!)}
                              aria-label={`Open saved call ${row.call_id}`}
                              title={`Open saved call ${row.call_id}`}
                              className="group flex max-w-32 items-center gap-1 text-left font-mono text-xs text-faint transition-colors hover:text-accent"
                            >
                              <span className="truncate">{row.call_id}</span>
                              <ArrowUpRight
                                className="size-3 shrink-0 opacity-60 transition-opacity group-hover:opacity-100"
                                aria-hidden
                              />
                            </button>
                          ) : (
                            <span className="text-faint">—</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <Badge tone={statusTone(row.status)}>{row.status}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <ul className="divide-y divide-border/70 md:hidden">
                {rows.map((row) => (
                  <li key={row.id} className="space-y-2 px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-text">{row.title}</div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                          <Clock className="size-3.5 shrink-0 text-faint" aria-hidden />
                          {formatDateTime(row.start_time)}
                          {row.duration_min ? ` · ${row.duration_min} min` : ''}
                        </div>
                      </div>
                      <Badge tone={statusTone(row.status)}>{row.status}</Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-faint">
                      {row.attendee_name && <span>{row.attendee_name}</span>}
                      <span>{formatRelative(row.start_time)}</span>
                      {row.call_id && (
                        <button
                          type="button"
                          onClick={() => onOpenCall(row.call_id!)}
                          aria-label={`Open saved call ${row.call_id}`}
                          className="inline-flex items-center gap-1 font-mono transition-colors hover:text-accent"
                        >
                          {row.call_id}
                          <ArrowUpRight className="size-3 shrink-0" aria-hidden />
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
