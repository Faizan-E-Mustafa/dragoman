import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ArrowRight,
  CalendarCheck,
  Check,
  Headphones,
  Languages,
  MessageSquareText,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  X,
  type LucideIcon,
} from 'lucide-react';

import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { Spinner } from '../components/ui/Spinner';
import { useToast } from '../components/ui/Toast';
import { TranscriptLineView } from '../components/TranscriptLineView';
import { cn } from '../lib/cn';
import type { DemoData, TranscriptLine } from '../lib/types';

const ROLE: Record<TranscriptLine['role'], { label: string; dot: string }> = {
  agent: { label: 'Agent', dot: 'bg-accent' },
  callee: { label: 'Receptionist', dot: 'bg-muted' },
  operator: { label: 'You', dot: 'bg-warn' },
};

type Phase = 'intro' | 'call' | 'booked';

function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function bookingDate(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function Feature({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex gap-3">
      <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-raised text-faint">
        <Icon className="size-4" aria-hidden />
      </div>
      <div className="min-w-0">
        <p className="text-sm font-medium text-text">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted">{children}</p>
      </div>
    </div>
  );
}

function RecapItem({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <Check className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden />
      <span>{children}</span>
    </li>
  );
}

/**
 * A recorded call replayed in the real Live panel: the request, the German audio,
 * the English turns, the steering beat and the resulting booking. No
 * microphone, LiveKit or backend call is involved.
 */
const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
const DEMO_JSON = `${BASE}/demo/demo.json`;
const DEMO_AUDIO = `${BASE}/demo/call.opus`;

export function DemoCall({
  onClose,
  onStartCall,
  standalone = false,
  startLabel = 'Start a real call',
}: {
  onClose: () => void;
  onStartCall: () => void;
  /** Public demo page: hide Close and use a different primary CTA. */
  standalone?: boolean;
  startLabel?: string;
}) {
  const toast = useToast();
  const audioRef = useRef<HTMLAudioElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const steeredRef = useRef(false);
  const waitingRef = useRef(false);

  const [data, setData] = useState<DemoData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('intro');
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const [steered, setSteered] = useState(false);
  const [skipped, setSkipped] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch(DEMO_JSON, { cache: 'no-cache' });
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      setData((await response.json()) as DemoData);
    } catch (error) {
      setLoadError(String(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    steeredRef.current = steered;
  }, [steered]);

  useEffect(() => {
    waitingRef.current = waiting;
  }, [waiting]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  // The call is linear, except for the steering beat. When the agent asks to
  // book, stop and wait for the operator instead of playing the instruction.
  useEffect(() => {
    if (!playing || !data) return;
    let frame = 0;
    const tick = () => {
      const audio = audioRef.current;
      if (!audio) return;
      const current = audio.currentTime;
      setTime(current);
      if (!steeredRef.current && !waitingRef.current && current >= data.steer_at) {
        audio.pause();
        setPlaying(false);
        setWaiting(true);
        waitingRef.current = true;
        return;
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [playing, data]);

  const visibleTurns = useMemo(() => {
    if (!data) return [];
    return data.turns.filter(
      (turn) =>
        turn.start <= time + 0.02 &&
        !(turn.role === 'operator' && (!steered || skipped)),
    );
  }, [data, time, steered, skipped]);

  useEffect(() => {
    if (phase !== 'call') return;
    const element = scrollRef.current;
    if (element) {
      element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' });
    }
  }, [phase, visibleTurns.length]);

  const activeTurn = visibleTurns.length
    ? visibleTurns[visibleTurns.length - 1]
    : null;

  const duration = data?.duration ?? 0;
  const progress = duration > 0 ? Math.min(100, (time / duration) * 100) : 0;

  const playAudio = () => {
    const audio = audioRef.current;
    if (!audio) return;
    void audio
      .play()
      .then(() => setPlaying(true))
      .catch(() => setPlaying(false));
  };

  const resetCall = () => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = 0;
    setTime(0);
    setPlaying(false);
    setWaiting(false);
    waitingRef.current = false;
    setSteered(false);
    steeredRef.current = false;
    setSkipped(false);
  };

  const start = () => {
    resetCall();
    setPhase('call');
    playAudio();
  };

  const replay = () => {
    resetCall();
    setPhase('call');
    playAudio();
  };

  const togglePause = () => {
    const audio = audioRef.current;
    if (!audio || waiting) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      playAudio();
    }
  };

  const sendInstruction = () => {
    setWaiting(false);
    waitingRef.current = false;
    setSteered(true);
    steeredRef.current = true;
    playAudio();
  };

  const skipInstruction = () => {
    const audio = audioRef.current;
    if (!audio || !data) return;
    setWaiting(false);
    waitingRef.current = false;
    setSteered(true);
    steeredRef.current = true;
    setSkipped(true);
    audio.currentTime = data.resume_at;
    setTime(data.resume_at);
    playAudio();
  };

  const finish = () => {
    setPlaying(false);
    setPhase('booked');
    if (data) setTime(data.duration);
  };

  const close = () => {
    audioRef.current?.pause();
    onClose();
  };

  return (
    <div className="animate-in">
      <Card className="overflow-hidden">
        <header className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[15px] font-semibold tracking-[-0.01em] text-text">
                Demo call
              </h1>
              <Badge tone="neutral">
                <Headphones className="size-3" aria-hidden />
                Recorded
              </Badge>
              {data && (
                <span className="max-w-56 truncate text-xs text-muted">{data.company}</span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5">
                <Languages className="size-3.5 text-faint" aria-hidden />
                German call
              </span>
              <span className="text-faint">·</span>
              <span className="inline-flex items-center gap-1.5">
                <MessageSquareText className="size-3.5 text-faint" aria-hidden />
                English transcript
              </span>
              {data && phase === 'call' && (
                <>
                  <span className="text-faint">·</span>
                  <span className="font-mono text-[11px] tabular-nums text-faint">
                    {clock(time)} / {clock(duration)}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {phase === 'call' && (
              <Button
                variant="secondary"
                size="sm"
                onClick={togglePause}
                disabled={waiting}
                aria-label={playing ? 'Pause the demo' : 'Resume the demo'}
              >
                {playing ? (
                  <Pause className="size-3.5" aria-hidden />
                ) : (
                  <Play className="size-3.5" aria-hidden />
                )}
                {playing ? 'Pause' : 'Resume'}
              </Button>
            )}
            {!standalone && (
              <Button variant="ghost" size="sm" onClick={close}>
                <X className="size-3.5" aria-hidden />
                Close
              </Button>
            )}
          </div>
        </header>

        <audio
          ref={audioRef}
          src={DEMO_AUDIO}
          preload="auto"
          onEnded={finish}
          onError={() =>
            toast({
              tone: 'error',
              title: 'Could not load the demo audio',
              description: 'Check that /demo/call.opus is available and try again.',
            })
          }
          className="hidden"
        />

        {loading ? (
          <div className="flex h-72 flex-col items-center justify-center gap-2 text-sm text-muted">
            <Spinner className="size-5" />
            Loading the recorded call…
          </div>
        ) : loadError ? (
          <EmptyState
            icon={Headphones}
            title="Could not load the demo"
            description="The demo files are missing. Rebuild them with python scripts/video/build_demo_assets.py."
            action={
              <Button variant="secondary" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        ) : data ? (
          <>
            {phase === 'intro' && (
              <div className="px-4 py-6 sm:px-6 sm:py-8">
                <div className="max-w-2xl">
                  <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                    A one-minute walkthrough
                  </p>
                  <h2 className="mt-1 text-xl font-semibold tracking-[-0.02em] text-text sm:text-2xl">
                    A real call, from request to booking
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-muted">
                    You write English. The agent calls the business in German. You read every
                    turn in English and can step in mid-call.
                  </p>
                </div>

                <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:items-start">
                  <div className="rounded-card border border-border bg-bg/40 p-4">
                    <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                      What you want
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-text">{data.brief}</p>
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <Badge tone="neutral">{data.company}</Badge>
                      <Badge tone="accent">German call</Badge>
                      <Badge tone="neutral">English transcript</Badge>
                    </div>
                    <p className="mt-4 text-xs leading-relaxed text-faint">
                      This is the instruction you give the agent. The dentist is the example; the
                      same call works for a salon, a plumber or a hotel.
                    </p>
                  </div>

                  <div className="space-y-4">
                    <Feature icon={Languages} title="Other businesses">
                      The dentist is the example. The same call works for a salon, a plumber
                      or a hotel.
                    </Feature>
                    <Feature icon={MessageSquareText} title="Live English transcript">
                      Every turn is translated as the call happens, so you can follow a
                      language you do not speak.
                    </Feature>
                    <Feature icon={Mic} title="Steer mid-call">
                      Send an instruction in English. Only the agent hears it; the
                      receptionist never does.
                    </Feature>
                  </div>
                </div>

                <div className="mt-6 flex flex-col gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
                  <Button size="lg" onClick={start}>
                    <Play className="size-4" aria-hidden />
                    Play the call
                  </Button>
                  <p className="max-w-md text-xs leading-relaxed text-faint">
                    Recorded from the real agent. Telephony is not connected yet, so this
                    replay is the demo.
                  </p>
                </div>
              </div>
            )}

            {phase !== 'intro' && (
              <>
                <div className="flex items-center justify-between gap-3 border-b border-border bg-raised/30 px-4 py-2.5 sm:px-5">
                  <div className="flex min-w-0 items-center gap-2 text-xs">
                    {phase === 'booked' ? (
                      <>
                        <Check className="size-3.5 shrink-0 text-success" aria-hidden />
                        <span className="font-medium text-success">Call ended</span>
                        <span className="text-faint">·</span>
                        <span className="truncate text-muted">
                          the booking is on the dashboard
                        </span>
                      </>
                    ) : activeTurn ? (
                      <>
                        <span
                          className={cn(
                            'size-2 shrink-0 rounded-full',
                            ROLE[activeTurn.role].dot,
                          )}
                          aria-hidden
                        />
                        <span className="font-medium text-text">
                          {ROLE[activeTurn.role].label}
                        </span>
                        <span className="text-faint">·</span>
                        <span className="truncate text-muted">{activeTurn.note}</span>
                      </>
                    ) : (
                      <span className="text-muted">Starting the call…</span>
                    )}
                  </div>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-faint">
                    {visibleTurns.length} {visibleTurns.length === 1 ? 'line' : 'lines'}
                  </span>
                </div>

                <div
                  ref={scrollRef}
                  role="log"
                  aria-live="polite"
                  aria-label="Demo call transcript"
                  tabIndex={0}
                  className="h-[340px] space-y-4 overflow-y-auto px-4 py-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 sm:h-[420px] sm:px-5"
                >
                  {visibleTurns.map((turn, index) => (
                    <TranscriptLineView
                      key={`${turn.start}-${turn.role}-${index}`}
                      role={turn.role}
                      original={turn.original}
                      english={turn.english}
                    />
                  ))}
                </div>

                {phase === 'call' && waiting && (
                  <div className="border-t border-warn/35 bg-warn/[0.045] px-4 py-4 sm:px-5">
                    <div className="flex items-start gap-3">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-full border border-warn/40 bg-warn/10 text-warn">
                        <Mic className="size-4" aria-hidden />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-warn">
                          Your turn
                        </p>
                        <p className="mt-1 text-sm text-text">
                          The call is paused. Send the instruction you would give the agent.
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-muted">
                          The agent says it in German. Only the agent hears you; the
                          receptionist never does.
                        </p>
                        <blockquote className="mt-3 rounded-control border border-warn/30 bg-warn/[0.06] px-3 py-2 text-sm leading-relaxed text-text">
                          “{data.instruction}”
                        </blockquote>
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <Button variant="primary" onClick={sendInstruction}>
                            <Volume2 className="size-4" aria-hidden />
                            Send instruction
                          </Button>
                          <Button variant="ghost" onClick={skipInstruction}>
                            Skip
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {phase === 'call' && !waiting && (
                  <div className="border-t border-border px-4 py-3 sm:px-5">
                    <div className="flex items-center gap-3">
                      <span className="w-9 shrink-0 text-right font-mono text-[11px] tabular-nums text-faint">
                        {clock(time)}
                      </span>
                      <div
                        className="h-1 flex-1 overflow-hidden rounded-full bg-border"
                        role="progressbar"
                        aria-label="Demo call progress"
                        aria-valuemin={0}
                        aria-valuemax={Math.round(duration)}
                        aria-valuenow={Math.round(time)}
                      >
                        <div
                          className="h-full rounded-full bg-accent transition-[width] duration-150"
                          style={{ width: `${progress}%` }}
                        />
                      </div>
                      <span className="w-9 shrink-0 font-mono text-[11px] tabular-nums text-faint">
                        {clock(duration)}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-3">
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-faint">
                        <Headphones className="size-3.5" aria-hidden />
                        Recorded demo · no microphone
                      </span>
                      <span className="text-[11px] text-faint">
                        Telephony not connected yet
                      </span>
                    </div>
                  </div>
                )}

                {phase === 'booked' && (
                  <div className="border-t border-success/35 bg-success/[0.045] px-4 py-4 sm:px-5">
                    <div className="flex flex-col gap-4">
                      <div className="flex items-start gap-3">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-full border border-success/40 bg-success/10 text-success">
                          <CalendarCheck className="size-4" aria-hidden />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-success">
                            Booked
                          </p>
                          <p className="mt-0.5 text-sm font-medium text-text">
                            {data.booking.title}
                          </p>
                          <p className="mt-0.5 text-xs text-muted">
                            {data.booking.title_en} ·{' '}
                            {bookingDate(data.booking.start_time, data.booking.timezone)} ·{' '}
                            {data.booking.duration_min} min
                          </p>
                          <p className="mt-0.5 text-[11px] text-faint">
                            {data.booking.timezone} · saved to your dashboard
                          </p>
                        </div>
                        <Badge tone="success">{data.booking.status}</Badge>
                      </div>

                      <ul className="grid gap-1.5 text-xs text-muted sm:grid-cols-2">
                        <RecapItem>Wrote what you wanted in English</RecapItem>
                        <RecapItem>
                          The agent called in German and disclosed it is an AI
                        </RecapItem>
                        <RecapItem>Read every turn in English</RecapItem>
                        {skipped ? (
                          <RecapItem>The agent ran the call on its own</RecapItem>
                        ) : (
                          <RecapItem>Steered mid-call; only the agent heard you</RecapItem>
                        )}
                        <RecapItem>
                          Booked {bookingDate(data.booking.start_time, data.booking.timezone)}
                        </RecapItem>
                      </ul>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button variant="primary" onClick={onStartCall}>
                          <ArrowRight className="size-4" aria-hidden />
                          {startLabel}
                        </Button>
                        <Button variant="secondary" onClick={replay}>
                          <RotateCcw className="size-4" aria-hidden />
                          Replay
                        </Button>
                      </div>
                      <p className="text-[11px] leading-relaxed text-faint">
                        The demo is a recording. A real call runs in local test mode until
                        telephony is connected: you answer as the receptionist.
                      </p>
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        ) : null}
      </Card>
    </div>
  );
}
