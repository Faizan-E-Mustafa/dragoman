import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CalendarCheck,
  CalendarClock,
  ChevronRight,
  Eye,
  History as HistoryIcon,
  PhoneOutgoing,
  RefreshCw,
  X,
} from 'lucide-react';

import { Badge, type BadgeTone } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardHeader } from '../components/ui/Card';
import { DialogContent, Dialog } from '../components/ui/Dialog';
import { EmptyState } from '../components/ui/EmptyState';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/Toast';
import { TranscriptLineView } from '../components/TranscriptLineView';
import { getCall, getHealth, listCalls } from '../lib/api';
import { formatDateTime, formatExpiry, formatRelative } from '../lib/format';
import type { SavedCall, SavedCallDetail } from '../lib/types';

const LANGUAGE: Record<string, string> = {
  de: 'German',
  en: 'English',
};

function language(code: string) {
  return LANGUAGE[code] ?? code.toUpperCase();
}

function statusTone(status: string): BadgeTone {
  if (status === 'active') return 'success';
  if (status === 'ready') return 'accent';
  if (status === 'failed' || status === 'error') return 'danger';
  return 'neutral';
}

function statusLabel(status: string) {
  if (status === 'active') return 'Live';
  if (status === 'ready') return 'Ready';
  if (status === 'dialing') return 'Dialing';
  if (status === 'failed') return 'Failed';
  if (status === 'ended') return 'Ended';
  return status;
}

function retentionText(days: number | null) {
  if (days === null || !Number.isFinite(days)) return null;
  return days === 0 ? 'Kept indefinitely' : `Deleted after ${days} days`;
}

export function History({
  onStartCall,
  focusCallId,
  onFocusHandled,
}: {
  onStartCall: () => void;
  focusCallId?: string | null;
  onFocusHandled?: () => void;
}) {
  const toast = useToast();
  const [calls, setCalls] = useState<SavedCall[]>([]);
  const [retentionDays, setRetentionDays] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SavedCallDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const handledFocus = useRef<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setCalls(await listCalls());
    } catch (e) {
      const message = String(e);
      setError(message);
      toast({
        tone: 'error',
        title: 'Could not load call history',
        description: 'Check the backend is running and try again.',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
    getHealth()
      .then((health) =>
        setRetentionDays(
          Number.isFinite(health.call_retention_days)
            ? health.call_retention_days
            : null,
        ),
      )
      .catch(() => {
        /* history still works without the retention badge */
      });
  }, [load]);

  const openCall = async (callId: string) => {
    setSelectedId(callId);
    setDetail(null);
    setDetailLoading(true);
    try {
      setDetail(await getCall(callId));
    } catch {
      toast({
        tone: 'error',
        title: 'Could not open that call',
        description: 'It may have expired. Refreshing the list.',
      });
      setSelectedId(null);
      void load();
    } finally {
      setDetailLoading(false);
    }
  };

  const close = () => {
    setSelectedId(null);
    setDetail(null);
  };

  // Opened from an appointment ("View call") or the ended-call summary.
  useEffect(() => {
    if (!focusCallId || handledFocus.current === focusCallId) return;
    handledFocus.current = focusCallId;
    void openCall(focusCallId);
    onFocusHandled?.();
    // `openCall` is intentionally omitted: the parent clears the focus after
    // this runs, so it must only fire when focusCallId changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusCallId, onFocusHandled]);

  const toneCount = calls.filter((call) => call.status === 'active').length;

  return (
    <div className="animate-in space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-[-0.02em] text-text">
            Call history
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Every saved call and its transcript. {retentionText(retentionDays) ?? 'Calls expire automatically.'}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted">
          <HistoryIcon className="size-4 text-faint" aria-hidden />
          {calls.length === 0 ? 'No saved calls' : `${calls.length} saved`}
          {toneCount > 0 && (
            <Badge tone="success" className="ml-1">
              {toneCount} live
            </Badge>
          )}
        </div>
      </div>

      <Card className="overflow-hidden">
        <CardHeader
          className="pb-5"
          title="Saved calls"
          description="Open a call to read its saved English transcript."
          actions={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void load()}
              loading={loading}
            >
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

          {loading && calls.length === 0 ? (
            <div className="space-y-3 p-5" aria-label="Loading saved calls">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="flex items-center gap-4">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-4 flex-1" />
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-4 w-16" />
                </div>
              ))}
            </div>
          ) : calls.length === 0 ? (
            <EmptyState
              icon={CalendarClock}
              title="No saved calls yet"
              description="Start a call and its transcript will appear here, until the retention window expires."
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
                      <th className="px-5 py-2.5 font-medium">Started</th>
                      <th className="px-5 py-2.5 font-medium">Called</th>
                      <th className="px-5 py-2.5 font-medium">Languages</th>
                      <th className="px-5 py-2.5 font-medium">Status</th>
                      <th className="px-5 py-2.5 text-right font-medium">Lines</th>
                      <th className="px-5 py-2.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {calls.map((call) => (
                      <tr
                        key={call.id}
                        className="border-b border-border/70 transition-colors last:border-0 hover:bg-overlay"
                      >
                        <td className="whitespace-nowrap px-5 py-3.5">
                          <div className="text-text">{formatDateTime(call.created_at)}</div>
                          <div className="mt-0.5 text-xs text-faint">
                            {formatRelative(call.created_at)}
                          </div>
                        </td>
                        <td className="max-w-64 px-5 py-3.5">
                          <div className="truncate text-text">
                            {call.company || call.to_number || '—'}
                          </div>
                          <div className="mt-0.5 truncate text-xs text-faint">
                            {call.brief}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-muted">
                          {language(call.target_language)} →{' '}
                          {language(call.operator_language)}
                        </td>
                        <td className="px-5 py-3.5">
                          <Badge tone={statusTone(call.status)}>
                            {statusLabel(call.status)}
                          </Badge>
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono text-xs text-muted">
                          {call.line_count}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void openCall(call.id)}
                            aria-label={`Open transcript for ${
                              call.company || call.to_number || call.id
                            }`}
                          >
                            <Eye className="size-3.5" aria-hidden />
                            View
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <ul className="divide-y divide-border/70 md:hidden">
                {calls.map((call) => (
                  <li key={call.id}>
                    <button
                      type="button"
                      onClick={() => void openCall(call.id)}
                      aria-label={`Open transcript for ${
                        call.company || call.to_number || call.id
                      }`}
                      className="w-full space-y-2 px-5 py-4 text-left transition-colors hover:bg-overlay"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-text">
                            {call.company || call.to_number || 'Call'}
                          </div>
                          <div className="mt-0.5 text-xs text-muted">
                            {formatDateTime(call.created_at)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge tone={statusTone(call.status)}>
                            {statusLabel(call.status)}
                          </Badge>
                          <ChevronRight className="size-4 text-faint" aria-hidden />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-faint">
                        <span>
                          {language(call.target_language)} →{' '}
                          {language(call.operator_language)}
                        </span>
                        <span>{call.line_count} lines</span>
                        <span>{formatRelative(call.created_at)}</span>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </Card>

      <Dialog
        open={selectedId !== null}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <DialogContent
          title={
            detail?.call.company ||
            detail?.call.to_number ||
            'Saved call transcript'
          }
          description={
            detail
              ? `${formatDateTime(detail.call.created_at)} · ${detail.lines.length} ${
                  detail.lines.length === 1 ? 'line' : 'lines'
                }`
              : 'Loading transcript…'
          }
          footer={
            detail
              ? retentionDays === 0
                ? 'This call is kept indefinitely.'
                : retentionDays !== null
                  ? `This call is deleted on ${formatExpiry(
                      detail.call.created_at,
                      retentionDays,
                    )}.`
                  : 'Saved calls expire automatically.'
              : undefined
          }
        >
          <div className="space-y-4 px-5 py-4">
            {detailLoading && (
              <div className="space-y-3" aria-label="Loading transcript">
                <Skeleton className="h-16 w-full" />
              </div>
            )}

            {detail && (
              <>
                <div className="rounded-control border border-border bg-raised/50 px-3.5 py-3">
                  <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                    What you asked for
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed text-muted">
                    {detail.call.brief}
                  </p>
                </div>

                {detail.appointments.length > 0 ? (
                  <div className="rounded-control border border-success/30 bg-success/[0.06] px-3.5 py-3">
                    <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-success">
                      <CalendarCheck className="size-3.5" aria-hidden />
                      {detail.appointments.length === 1
                        ? 'Booked appointment'
                        : `Booked appointments (${detail.appointments.length})`}
                    </div>
                    <ul className="mt-2.5 space-y-2.5">
                      {detail.appointments.map((appointment) => (
                        <li
                          key={appointment.id}
                          className="flex flex-wrap items-baseline justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-sm text-text">{appointment.title}</div>
                            <div className="mt-0.5 text-xs text-muted">
                              {formatDateTime(appointment.start_time)}
                              {appointment.duration_min
                                ? ` · ${appointment.duration_min} min`
                                : ''}
                              {appointment.attendee_name
                                ? ` · ${appointment.attendee_name}`
                                : ''}
                            </div>
                          </div>
                          <Badge tone="success">{appointment.status}</Badge>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="flex items-center gap-2 text-xs text-faint">
                    <CalendarCheck className="size-3.5" aria-hidden />
                    {detail.call.status === 'ended'
                      ? 'No appointment was booked on this call.'
                      : 'No appointment booked yet.'}
                  </p>
                )}

                {detail.lines.length === 0 ? (
                  <EmptyState
                    icon={HistoryIcon}
                    title="No transcript was captured"
                    description="This call ended before any translated lines arrived."
                  />
                ) : (
                  <div className="space-y-4">
                    {detail.lines.map((line) => (
                      <TranscriptLineView
                        key={line.id}
                        role={line.role}
                        original={line.original}
                        english={line.english}
                        at={line.created_at}
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
