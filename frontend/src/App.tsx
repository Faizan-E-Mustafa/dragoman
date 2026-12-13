import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  History as HistoryIcon,
  PhoneIncoming,
  PhoneOutgoing,
  Play,
  Radio,
  Settings2,
} from 'lucide-react';

import { BrandMark } from './components/BrandMark';
import { ThemeToggle } from './components/ThemeToggle';
import { Badge } from './components/ui/Badge';
import { Button } from './components/ui/Button';
import { StatusDot } from './components/ui/StatusDot';
import { Tabs, type TabItem } from './components/ui/Tabs';
import { ToastProvider } from './components/ui/Toast';
import { TooltipProvider } from './components/ui/Tooltip';
import { EmptyState } from './components/ui/EmptyState';
import { Card } from './components/ui/Card';
import type { CallToken } from './lib/types';
import { Appointments } from './views/Appointments';
import { DemoCall } from './views/DemoCall';
import { History } from './views/History';
import { LiveCall } from './views/LiveCall';
import { NewCall } from './views/NewCall';
import { Settings } from './views/Settings';

type Tab = 'new' | 'call' | 'history' | 'appointments' | 'settings';

function formatElapsed(seconds: number) {
  const safe = Math.max(0, seconds);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

function useElapsed(startedAt: number | null, endedAt: number | null) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (startedAt === null || endedAt !== null) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [startedAt, endedAt]);

  if (startedAt === null) return null;
  return formatElapsed(Math.floor(((endedAt ?? now) - startedAt) / 1000));
}

export default function App() {
  const [tab, setTab] = useState<Tab>('new');
  const [call, setCall] = useState<CallToken | null>(null);
  const [ended, setEnded] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [endedAt, setEndedAt] = useState<number | null>(null);
  const [historyFocus, setHistoryFocus] = useState<string | null>(null);
  const [demoOpen, setDemoOpen] = useState(
    () => new URLSearchParams(window.location.search).get('demo') === '1',
  );
  // Callbacks from an unmounting LiveKitRoom can arrive after a new call has
  // started; compare against the ref so a stale disconnect cannot end it.
  const callRef = useRef<CallToken | null>(null);

  const openDemo = () => {
    if (demoOpen) return;
    setDemoOpen(true);
    const url = new URL(window.location.href);
    url.searchParams.set('demo', '1');
    window.history.pushState({}, '', url);
  };

  const closeDemo = () => {
    setDemoOpen(false);
    const url = new URL(window.location.href);
    url.searchParams.delete('demo');
    window.history.replaceState({}, '', url);
  };

  useEffect(() => {
    const sync = () =>
      setDemoOpen(new URLSearchParams(window.location.search).get('demo') === '1');
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  // `call` stays set after a call ends so the transcript is still readable.
  // It is only replaced when the operator starts a new call.
  const active = !!call && !ended;
  const elapsed = useElapsed(startedAt, endedAt);

  const startCall = (c: CallToken) => {
    callRef.current = c;
    setCall(c);
    setEnded(false);
    setStartedAt(Date.now());
    setEndedAt(null);
    closeDemo();
    setTab('call');
  };

  const callEnded = (callId: string) => {
    if (callRef.current?.call_id !== callId) return;
    setEnded(true);
    setEndedAt((value) => value ?? Date.now());
    // Stay on the live view: the transcript is the reason the operator is here.
    setTab('call');
  };

  const openInHistory = (callId: string) => {
    setHistoryFocus(callId);
    setTab('history');
  };

  useEffect(() => {
    callRef.current = call;
  }, [call]);

  const tabs = useMemo<TabItem[]>(
    () => [
      {
        value: 'new',
        label: 'New call',
        icon: PhoneOutgoing,
        disabled: active,
        disabledReason: 'End the current call before starting another.',
      },
      {
        value: 'call',
        label: 'Live',
        icon: Radio,
        badge: call ? (
          <span className="ml-0.5 inline-flex items-center gap-1">
            <StatusDot tone={ended ? 'idle' : 'ok'} pulse={active} />
          </span>
        ) : undefined,
      },
      {
        value: 'history',
        label: 'History',
        icon: HistoryIcon,
      },
      {
        value: 'appointments',
        label: 'Appointments',
        icon: CalendarDays,
        disabled: active,
        disabledReason: 'End the current call before reviewing appointments.',
      },
      {
        value: 'settings',
        label: 'Settings',
        icon: Settings2,
      },
    ],
    [active, call, ended],
  );

  return (
    <TooltipProvider delayDuration={200}>
      <ToastProvider>
        <div className="min-h-screen bg-bg">
          <header className="sticky top-0 z-40 border-b border-border bg-bg/85 backdrop-blur">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
              <div className="flex h-14 items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-2.5">
                  <BrandMark className="size-8 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold leading-tight tracking-[-0.01em]">
                      Dragoman
                    </div>
                    <div className="text-[10px] font-medium uppercase leading-tight tracking-[0.16em] text-faint">
                      Operator console
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  {call ? (
                    <button
                      type="button"
                      onClick={() => setTab('call')}
                      className="group flex items-center gap-2 rounded-full border border-border bg-raised px-3 py-1 text-xs text-muted transition-colors hover:border-border-strong hover:text-text"
                    >
                      <StatusDot tone={ended ? 'idle' : 'ok'} pulse={active} />
                      <span>{ended ? 'Call ended' : 'On call'}</span>
                      {elapsed && (
                        <span className="font-mono text-[11px] tabular-nums text-faint group-hover:text-muted">
                          {elapsed}
                        </span>
                      )}
                    </button>
                  ) : (
                    <div className="hidden items-center gap-2 text-xs text-faint sm:flex">
                      <StatusDot tone="idle" />
                      Ready
                    </div>
                  )}
                  <ThemeToggle />
                </div>
              </div>

              {!demoOpen && (
                <Tabs
                  items={tabs}
                  value={tab}
                  onChange={(next) => {
                    closeDemo();
                    setTab(next as Tab);
                  }}
                  ariaLabel="Dragoman sections"
                />
              )}
            </div>
          </header>

          <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
            {demoOpen && (
              <DemoCall
                onClose={closeDemo}
                onStartCall={() => {
                  closeDemo();
                  setTab('new');
                }}
              />
            )}

            {!demoOpen && tab === 'new' && (
              <NewCall
                onStart={startCall}
                onOpenSettings={() => setTab('settings')}
                onOpenDemo={openDemo}
              />
            )}

            {call && (
              // Kept mounted while another tab is open so the transcript survives
              // the trip to Appointments and back. A new call gets a new key.
              <div hidden={demoOpen || tab !== 'call'}>
                <LiveCall
                  key={call.call_id}
                  call={call}
                  ended={ended}
                  onEnded={() => callEnded(call.call_id)}
                  onNewCall={() => setTab('new')}
                  onViewHistory={() => openInHistory(call.call_id)}
                />
              </div>
            )}

            {!demoOpen && tab === 'call' && !call && (
              <Card>
                <EmptyState
                  icon={PhoneIncoming}
                  title="No active call"
                  description="Start a call to see the live English transcript and steer the agent while it speaks."
                  action={
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <Button variant="primary" onClick={() => setTab('new')}>
                        <PhoneOutgoing className="size-4" aria-hidden />
                        Start a call
                      </Button>
                      <Button variant="secondary" onClick={openDemo}>
                        <Play className="size-4" aria-hidden />
                        Watch the recorded call
                      </Button>
                    </div>
                  }
                />
              </Card>
            )}

            {!demoOpen && tab === 'history' && (
              <History
                onStartCall={() => setTab('new')}
                focusCallId={historyFocus}
                onFocusHandled={() => setHistoryFocus(null)}
              />
            )}

            {!demoOpen && tab === 'appointments' && (
              <Appointments
                onStartCall={() => setTab('new')}
                onOpenCall={openInHistory}
              />
            )}

            {!demoOpen && tab === 'settings' && <Settings />}

            <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4 text-[11px] text-faint">
              <span>AI calls on your behalf · operator dashboard</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={openDemo}
                  className="inline-flex items-center gap-1.5 transition-colors hover:text-text"
                >
                  <Play className="size-3" aria-hidden />
                  Watch the recorded call
                </button>
                <Badge tone="neutral">Local testing</Badge>
              </div>
            </footer>
          </main>
        </div>
      </ToastProvider>
    </TooltipProvider>
  );
}
