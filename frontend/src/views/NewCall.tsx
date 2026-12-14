import { useEffect, useState } from 'react';
import { ArrowRight, Info, Play, Sparkles, UserRound, Wand2 } from 'lucide-react';

import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardContent, CardHeader } from '../components/ui/Card';
import { Field } from '../components/ui/Field';
import { Input } from '../components/ui/Input';
import { Textarea } from '../components/ui/Textarea';
import { useToast } from '../components/ui/Toast';
import { createCall, getHealth, getSettings } from '../lib/api';
import type { CallToken, HealthInfo, OperatorSettings } from '../lib/types';

const LANGS = [
  { code: 'de', label: 'German' },
  { code: 'en', label: 'English' },
];

const SAMPLE =
  'Call a dental practice and book a teeth-cleaning appointment for next week, ' +
  'preferably in the morning.';

const MAX_BRIEF = 1200;

export function NewCall({
  onStart,
  onOpenSettings,
  onOpenDemo,
}: {
  onStart: (call: CallToken) => void;
  onOpenSettings: () => void;
  onOpenDemo: () => void;
}) {
  const toast = useToast();
  const [brief, setBrief] = useState('');
  const [company, setCompany] = useState('');
  const [toNumber, setToNumber] = useState('');
  const [briefTouched, setBriefTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [settings, setSettings] = useState<OperatorSettings | null>(null);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [healthLoaded, setHealthLoaded] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [saved, info] = await Promise.all([getSettings(), getHealth()]);
        if (cancelled) return;
        setSettings(saved);
        setHealth(info);
      } catch (e) {
        if (!cancelled) setSettingsError(String(e));
      } finally {
        if (!cancelled) {
          setLoadingSettings(false);
          setHealthLoaded(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const briefValid = brief.trim().length >= 3;
  const callerName = settings?.caller_name?.trim() ?? '';
  const telephony = health?.telephony_implemented ?? false;
  const telephonyActive = health?.callee_mode === 'telephony';
  const callerId = health?.caller_id || '';
  const targetLanguage = settings?.target_language ?? 'de';
  const operatorLanguage = settings?.operator_language ?? 'en';
  const targetLabel =
    LANGS.find((l) => l.code === targetLanguage)?.label ?? targetLanguage;
  const operatorLabel =
    LANGS.find((l) => l.code === operatorLanguage)?.label ?? operatorLanguage;

  // The number is only needed when the active mode actually dials it.
  const numberValid = !telephonyActive || toNumber.trim().length > 0;
  const canStart = briefValid && !!callerName && numberValid && !busy;

  const submit = async () => {
    if (!canStart) return;
    setBusy(true);
    setError(null);
    try {
      const call = await createCall({
        brief: brief.trim(),
        company: company.trim(),
        to_number: toNumber.trim(),
      });
      onStart(call);
    } catch (e) {
      setError(String(e));
      toast({
        tone: 'error',
        title: 'Could not start the call',
        description: 'Check the backend is running and try again.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="animate-in space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-[-0.02em] text-text">New call</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Write what you want in {operatorLabel}. The agent makes the call in{' '}
            {targetLabel}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onOpenDemo}
            className="inline-flex items-center gap-1.5 text-xs text-muted transition-colors hover:text-text"
          >
            <Play className="size-3.5" aria-hidden />
            Watch the recorded call
          </button>
          <div className="flex items-center gap-2 rounded-full border border-border bg-raised px-3 py-1 text-xs text-muted">
            <Sparkles className="size-3.5 text-accent" aria-hidden />
            What you want → call → transcript
          </div>
        </div>
      </div>

      {!loadingSettings && !callerName && (
      <Card className="overflow-hidden border-accent/30 bg-accent/[0.035]">
        <div className="grid sm:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <button
            type="button"
            onClick={onOpenDemo}
            aria-label="Watch the recorded demo"
            className="group relative block aspect-video w-full overflow-hidden bg-bg sm:aspect-auto"
          >
            <img
              src={`${import.meta.env.BASE_URL}demo/call.png`}
              alt=""
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
            />
            <span className="absolute inset-0 flex items-center justify-center bg-bg/25">
              <span className="flex size-14 items-center justify-center rounded-full bg-accent text-ink shadow-lg transition-transform duration-200 group-hover:scale-105">
                <Play className="size-6" aria-hidden />
              </span>
            </span>
          </button>
          <div className="flex flex-col justify-center gap-2 p-5 sm:p-6">
            <Badge tone="accent" className="self-start">Recorded demo</Badge>
            <h2 className="text-lg font-semibold tracking-[-0.01em] text-text">
              See how a call works
            </h2>
            <p className="text-sm leading-relaxed text-muted">
              A one-minute recorded call: the request, the German call, the English
              transcript and the booking. No setup.
            </p>
            <div className="mt-2">
              <Button variant="primary" onClick={onOpenDemo}>
                <Play className="size-4" aria-hidden />
                Watch the recorded call
              </Button>
            </div>
          </div>
        </div>
      </Card>
      )}

      {healthLoaded && !telephony && (
        <div className="flex items-start gap-2.5 rounded-card border border-border bg-raised/50 px-4 py-3 text-xs leading-relaxed text-muted">
          <Info className="mt-0.5 size-4 shrink-0 text-faint" aria-hidden />
          <p>
            <strong className="font-medium text-text">Telephony isn't connected yet.</strong>{' '}
            Calls run in local test mode — you play the receptionist. The practice number
            and calling line are already part of the flow for when the trunk lands.
          </p>
        </div>
      )}

      {healthLoaded && telephony && !telephonyActive && (
        <div className="flex items-start gap-2.5 rounded-card border border-warn/40 bg-warn/10 px-4 py-3 text-xs leading-relaxed text-warn">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>
            <strong className="font-medium">A phone trunk is ready, but calls are still local.</strong>{' '}
            Set{' '}
            <code className="rounded bg-bg/70 px-1 py-0.5 font-mono text-[10px]">
              DRAGOMAN_CALLEE_MODE=telephony
            </code>{' '}
            and restart the app to have a real phone answer instead of your mic.
          </p>
        </div>
      )}

      {!loadingSettings && !callerName && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-warn/40 bg-warn/10 px-4 py-3 text-xs leading-relaxed text-warn">
          <span className="flex items-start gap-2">
            <UserRound className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>
              {settingsError
                ? 'Could not load your settings. Check the backend, then open Settings.'
                : 'Add your name once in Settings — it is used for the AI disclosure.'}
            </span>
          </span>
          <Button variant="secondary" size="sm" onClick={onOpenSettings}>
            Open Settings
          </Button>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:items-start">
        <Card>
          <CardHeader
            title="What you want"
            description="Tell the agent what you need. Goals, preferences and constraints — not your name or the phone number."
            actions={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setBrief(SAMPLE)}
                disabled={busy}
              >
                <Wand2 className="size-3.5" aria-hidden />
                Use example
              </Button>
            }
          />
          <CardContent className="space-y-2">
            <Field
              label="What should the agent do?"
              htmlFor="brief"
              hint={`${brief.length} / ${MAX_BRIEF}`}
              error={
                briefTouched && !briefValid
                  ? 'Add at least a sentence so the agent knows what to achieve.'
                  : null
              }
            >
              <Textarea
                id="brief"
                rows={9}
                value={brief}
                maxLength={MAX_BRIEF}
                placeholder={SAMPLE}
                onChange={(e) => setBrief(e.target.value)}
                onBlur={() => setBriefTouched(true)}
                disabled={busy}
              />
            </Field>
            <p className="text-xs leading-relaxed text-faint">
              The agent opens by disclosing that it is an AI calling on your behalf.
              Anything agreed is written to your appointments list.
            </p>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Who to call"
              description="The business the agent dials."
            />
            <CardContent className="space-y-4">
              <Field label="Business name" htmlFor="company">
                <Input
                  id="company"
                  value={company}
                  placeholder="e.g. Zahnarztpraxis Müller"
                  onChange={(e) => setCompany(e.target.value)}
                  disabled={busy}
                />
              </Field>
              <Field
                label="Practice phone"
                htmlFor="to-number"
                hint={telephonyActive ? undefined : 'Optional until telephony is connected'}
                error={
                  telephonyActive && !toNumber.trim()
                    ? 'A number is required to dial the business.'
                    : null
                }
              >
                <Input
                  id="to-number"
                  value={toNumber}
                  placeholder="e.g. +49 30 123456"
                  inputMode="tel"
                  onChange={(e) => setToNumber(e.target.value)}
                  disabled={busy}
                />
              </Field>
              <div className="flex items-center justify-between gap-3 rounded-control border border-border bg-bg/40 px-3 py-2.5">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                    Calling from
                  </div>
                  <div className="truncate text-sm text-text">
                    {telephonyActive ? callerId || 'Not configured' : 'Not connected'}
                  </div>
                </div>
                <Badge tone={telephonyActive ? 'success' : 'neutral'}>
                  {telephonyActive ? 'Telephony' : 'Local test'}
                </Badge>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex items-center justify-between gap-3 py-3.5">
              <div className="min-w-0">
                <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                  Calling as
                </div>
                <div className="truncate text-sm text-text">
                  {callerName || 'Not set'}
                </div>
                <div className="mt-0.5 text-xs text-faint">
                  {targetLabel} call · {operatorLabel} transcript
                </div>
              </div>
              <Button variant="ghost" size="sm" onClick={onOpenSettings}>
                Edit
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card className="z-30 border-border-strong bg-surface/95 shadow-lg backdrop-blur lg:sticky lg:bottom-4">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="min-w-0">
            <p className="text-sm text-text">
              The agent will call{' '}
              <strong className="font-medium">{company.trim() || 'the business'}</strong>
              {toNumber.trim() && (
                <>
                  {' at '}
                  <strong className="font-medium">{toNumber.trim()}</strong>
                </>
              )}{' '}
              in <strong className="font-medium">{targetLabel}</strong>.
            </p>
            <p className="mt-0.5 text-xs text-faint">
              {telephonyActive
                ? `You will read the transcript in ${operatorLabel}. You can steer the agent once it is live.`
                : 'Local test: your mic plays the receptionist. You can steer the agent once it is live.'}
            </p>
          </div>
          <div className="flex w-full flex-wrap items-center justify-between gap-3 sm:w-auto sm:flex-nowrap sm:justify-end">
            {error && (
              <span className="max-w-56 truncate text-xs text-danger" title={error}>
                {error}
              </span>
            )}
            <Button
              variant="primary"
              size="lg"
              className="w-full sm:w-auto"
              loading={busy}
              disabled={!canStart}
              onClick={() => void submit()}
            >
              {busy ? 'Connecting…' : 'Start call'}
              {!busy && <ArrowRight className="size-4" aria-hidden />}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
