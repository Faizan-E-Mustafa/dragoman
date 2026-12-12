import { useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  PhoneOutgoing,
  Sparkles,
  Wand2,
} from 'lucide-react';

import { Button } from '../components/ui/Button';
import { Card, CardContent, CardHeader } from '../components/ui/Card';
import { Field } from '../components/ui/Field';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Textarea } from '../components/ui/Textarea';
import { useToast } from '../components/ui/Toast';
import { createCall } from '../lib/api';
import type { CallToken } from '../lib/types';

const LANGS = [
  { code: 'de', label: 'German' },
  { code: 'en', label: 'English' },
];

const SAMPLE =
  'Call a dental practice and book a teeth-cleaning appointment for next week, ' +
  'preferably in the morning. My name is Mustafa.';

const MAX_BRIEF = 1200;

export function NewCall({ onStart }: { onStart: (call: CallToken) => void }) {
  const toast = useToast();
  const [brief, setBrief] = useState('');
  const [callerName, setCallerName] = useState('');
  const [callerPhone, setCallerPhone] = useState('');
  const [company, setCompany] = useState('');
  const [toNumber, setToNumber] = useState('');
  const [targetLanguage, setTargetLanguage] = useState('de');
  const [operatorLanguage, setOperatorLanguage] = useState('en');
  const [timezone, setTimezone] = useState(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin',
  );
  const [advanced, setAdvanced] = useState(false);
  const [briefTouched, setBriefTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const briefValid = brief.trim().length >= 3;
  const targetLabel = LANGS.find((l) => l.code === targetLanguage)?.label ?? targetLanguage;
  const operatorLabel =
    LANGS.find((l) => l.code === operatorLanguage)?.label ?? operatorLanguage;

  const swapLanguages = () => {
    setTargetLanguage(operatorLanguage);
    setOperatorLanguage(targetLanguage);
  };

  const submit = async () => {
    if (!briefValid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const call = await createCall({
        brief: brief.trim(),
        caller_name: callerName.trim() || 'the caller',
        caller_phone: callerPhone.trim(),
        company: company.trim(),
        to_number: toNumber.trim(),
        target_language: targetLanguage,
        operator_language: operatorLanguage,
        timezone,
      });
      onStart(call);
    } catch (e) {
      const message = String(e);
      setError(message);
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
            Write the brief in your language. The agent delivers it on the call in its
            language and speaks natively.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-border bg-raised px-3 py-1 text-xs text-muted">
          <Sparkles className="size-3.5 text-accent" aria-hidden />
          Brief → native call → English transcript
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:items-start">
        <Card>
          <CardHeader
            title="Brief"
            description="What should the agent accomplish? Goals, names, times, and anything it should avoid."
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
              title="Your details"
              description="Used for the AI disclosure and the booking."
            />
            <CardContent className="space-y-4">
              <Field label="Your name" htmlFor="caller-name">
                <Input
                  id="caller-name"
                  value={callerName}
                  placeholder="e.g. Mustafa"
                  onChange={(e) => setCallerName(e.target.value)}
                  disabled={busy}
                />
              </Field>
              <Field label="Your phone" htmlFor="caller-phone" hint="Optional">
                <Input
                  id="caller-phone"
                  value={callerPhone}
                  placeholder="e.g. +49 170 0000000"
                  onChange={(e) => setCallerPhone(e.target.value)}
                  disabled={busy}
                />
              </Field>
              <Field label="Who is being called" htmlFor="company">
                <Input
                  id="company"
                  value={company}
                  placeholder="e.g. Zahnarztpraxis Müller"
                  onChange={(e) => setCompany(e.target.value)}
                  disabled={busy}
                />
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader
              title="Call languages"
              description="The agent speaks one; you read the transcript in the other."
            />
            <CardContent>
              <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                <Field label="Agent speaks" htmlFor="target-language">
                  <Select
                    id="target-language"
                    value={targetLanguage}
                    onChange={(e) => setTargetLanguage(e.target.value)}
                    disabled={busy}
                  >
                    {LANGS.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Button
                  variant="ghost"
                  size="sm"
                  className="mb-0.5 size-9 px-0"
                  onClick={swapLanguages}
                  disabled={busy}
                  aria-label="Swap languages"
                  title="Swap languages"
                >
                  <ArrowLeftRight className="size-4" aria-hidden />
                </Button>
                <Field label="You read" htmlFor="operator-language">
                  <Select
                    id="operator-language"
                    value={operatorLanguage}
                    onChange={(e) => setOperatorLanguage(e.target.value)}
                    disabled={busy}
                  >
                    {LANGS.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            </CardContent>
          </Card>

          <Card>
            <button
              type="button"
              onClick={() => setAdvanced((value) => !value)}
              className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
              aria-expanded={advanced}
            >
              <div>
                <div className="text-[15px] font-semibold tracking-[-0.01em]">Advanced</div>
                <div className="mt-0.5 text-[13px] text-muted">
                  Direct dial number and timezone.
                </div>
              </div>
              <ChevronDown
                className={`size-4 shrink-0 text-faint transition-transform ${
                  advanced ? 'rotate-180' : ''
                }`}
                aria-hidden
              />
            </button>
            {advanced && (
              <CardContent className="space-y-4 border-t border-border pt-4">
                <Field label="Phone number" htmlFor="to-number" hint="Optional">
                  <Input
                    id="to-number"
                    value={toNumber}
                    placeholder="e.g. +49 30 123456"
                    onChange={(e) => setToNumber(e.target.value)}
                    disabled={busy}
                  />
                </Field>
                <Field label="Timezone" htmlFor="timezone">
                  <Input
                    id="timezone"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    disabled={busy}
                  />
                </Field>
              </CardContent>
            )}
          </Card>
        </div>
      </div>

      <Card className="z-30 border-border-strong bg-surface/95 shadow-[0_10px_30px_rgba(0,0,0,0.35)] backdrop-blur lg:sticky lg:bottom-4">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="min-w-0">
            <p className="text-sm text-text">
              The agent will call{' '}
              <strong className="font-medium">{company.trim() || 'the business'}</strong> in{' '}
              <strong className="font-medium">{targetLabel}</strong>.
            </p>
            <p className="mt-0.5 text-xs text-faint">
              You will read the transcript in {operatorLabel}. You can steer the agent
              once it is live.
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
              disabled={!briefValid}
              onClick={() => void submit()}
            >
              {busy ? 'Connecting…' : 'Start call'}
              {!busy && <ArrowRight className="size-4" aria-hidden />}
            </Button>
          </div>
        </div>
      </Card>

      <p className="flex items-center gap-1.5 text-[11px] text-faint">
        <PhoneOutgoing className="size-3.5" aria-hidden />
        Telephony is not connected yet: this joins a local test room, where your mic plays
        the callee.
      </p>
    </div>
  );
}
