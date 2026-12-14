import { useEffect, useState } from 'react';
import { Info, Languages, Phone, Save, UserRound } from 'lucide-react';

import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardContent, CardHeader } from '../components/ui/Card';
import { Field } from '../components/ui/Field';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/Toast';
import { getHealth, getSettings, saveSettings } from '../lib/api';
import { formatDateTime } from '../lib/format';
import type { HealthInfo } from '../lib/types';

const LANGS = [
  { code: 'de', label: 'German' },
  { code: 'en', label: 'English' },
];

function browserTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin';
}

export function Settings() {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthInfo | null>(null);

  const [name, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [timezone, setTimezone] = useState(browserTimezone);
  const [targetLanguage, setTargetLanguage] = useState('de');
  const [operatorLanguage, setOperatorLanguage] = useState('en');

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [saved, info] = await Promise.all([getSettings(), getHealth()]);
        if (cancelled) return;
        setName(saved.caller_name);
        // Before the first save, start from this device's timezone.
        setTimezone(saved.updated_at ? saved.timezone : browserTimezone());
        setTargetLanguage(saved.target_language);
        setOperatorLanguage(saved.operator_language);
        setSavedAt(saved.updated_at ?? null);
        setHealth(info);
      } catch (e) {
        if (!cancelled) setError(String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async () => {
    if (!name.trim()) {
      setNameTouched(true);
      setError('Add your name: the agent uses it in the AI disclosure.');
      return;
    }
    if (!timezone.trim()) {
      setError('Add a timezone so relative dates like “next week” are interpreted.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const saved = await saveSettings({
        caller_name: name.trim(),
        timezone: timezone.trim(),
        target_language: targetLanguage,
        operator_language: operatorLanguage,
      });
      setName(saved.caller_name);
      setTimezone(saved.timezone);
      setSavedAt(saved.updated_at ?? null);
      toast({
        tone: 'success',
        title: 'Settings saved',
        description: 'Every call now uses this profile.',
      });
    } catch (e) {
      setError(String(e));
      toast({
        tone: 'error',
        title: 'Could not save settings',
        description: 'Check the backend is running and try again.',
      });
    } finally {
      setSaving(false);
    }
  };

  // A trunk can exist while calls still run locally. The badge follows the
  // effective mode (what a call will actually do), not the trunk alone.
  const telephonyActive = health?.callee_mode === 'telephony';
  const trunkConfigured = health?.telephony_implemented ?? false;
  const callerId = health?.caller_id || '';

  return (
    <div className="animate-in space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-[-0.02em] text-text">Settings</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          Saved once and reused for every call. The task is written per call; these
          details are not.
        </p>
      </div>

      {loading ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardContent className="space-y-4">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-9 w-full" />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-4">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </CardContent>
          </Card>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
          <Card>
            <CardHeader
              title={
                <span className="inline-flex items-center gap-2">
                  <UserRound className="size-4 text-faint" aria-hidden />
                  You
                </span>
              }
              description="Who the agent is calling for."
            />
            <CardContent className="space-y-4">
              <Field
                label="Your name"
                htmlFor="settings-name"
                hint="Used in the AI disclosure"
                error={
                  nameTouched && !name.trim()
                    ? 'Required before a call can start.'
                    : null
                }
              >
                <Input
                  id="settings-name"
                  value={name}
                  placeholder="e.g. Mustafa"
                  onChange={(e) => setName(e.target.value)}
                  onBlur={() => setNameTouched(true)}
                  disabled={saving}
                />
              </Field>
              <Field
                label="Timezone"
                htmlFor="settings-timezone"
                hint="For “next week” and the booking"
              >
                <Input
                  id="settings-timezone"
                  value={timezone}
                  placeholder="Europe/Berlin"
                  onChange={(e) => setTimezone(e.target.value)}
                  disabled={saving}
                />
              </Field>
            </CardContent>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHeader
                title={
                  <span className="inline-flex items-center gap-2">
                    <Languages className="size-4 text-faint" aria-hidden />
                    Languages
                  </span>
                }
                description="The agent speaks one; you write and read the other."
              />
              <CardContent className="space-y-4">
                <Field label="Agent speaks" htmlFor="settings-target-language">
                  <Select
                    id="settings-target-language"
                    value={targetLanguage}
                    onChange={(e) => setTargetLanguage(e.target.value)}
                    disabled={saving}
                  >
                    {LANGS.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="You read and write" htmlFor="settings-operator-language">
                  <Select
                    id="settings-operator-language"
                    value={operatorLanguage}
                    onChange={(e) => setOperatorLanguage(e.target.value)}
                    disabled={saving}
                  >
                    {LANGS.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.label}
                      </option>
                    ))}
                  </Select>
                </Field>
              </CardContent>
            </Card>

            <Card>
              <CardHeader
                title={
                  <span className="inline-flex items-center gap-2">
                    <Phone className="size-4 text-faint" aria-hidden />
                    Telephony
                  </span>
                }
                description="Provided by the phone trunk, not edited here."
              />
              <CardContent className="space-y-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted">Status</span>
                  <Badge
                    tone={telephonyActive ? 'success' : trunkConfigured ? 'warn' : 'neutral'}
                  >
                    {telephonyActive
                      ? 'Connected'
                      : trunkConfigured
                        ? 'Local mode'
                        : 'Not connected'}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted">Calling from</span>
                  <span className="font-mono text-xs text-text">
                    {callerId || 'Not configured'}
                  </span>
                </div>
                {!telephonyActive && trunkConfigured && (
                  <p className="flex items-start gap-2 rounded-control border border-warn/40 bg-warn/10 px-3 py-2.5 text-xs leading-relaxed text-warn">
                    <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                    <span>
                      A phone trunk is configured, but calls still run in local test
                      mode. Set{' '}
                      <code className="rounded bg-bg/70 px-1 py-0.5 font-mono text-[10px]">
                        DRAGOMAN_CALLEE_MODE=telephony
                      </code>{' '}
                      and restart the app to have a real phone answer.
                    </span>
                  </p>
                )}
                {!telephonyActive && !trunkConfigured && (
                  <p className="flex items-start gap-2 rounded-control border border-border bg-raised/50 px-3 py-2.5 text-xs leading-relaxed text-muted">
                    <Info className="mt-0.5 size-3.5 shrink-0 text-faint" aria-hidden />
                    <span>
                      Telephony isn't connected yet. Until then calls run in local
                      test mode, where your mic plays the receptionist.
                    </span>
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="min-w-0 text-xs text-faint">
            {error ? (
              <span className="text-danger">{error}</span>
            ) : savedAt ? (
              <span>Saved {formatDateTime(savedAt)}</span>
            ) : (
              <span>Not saved yet. Your name is required before the first call.</span>
            )}
          </div>
          <Button
            variant="primary"
            onClick={() => void save()}
            loading={saving}
            disabled={loading}
          >
            <Save className="size-4" aria-hidden />
            Save settings
          </Button>
        </div>
      </Card>
    </div>
  );
}
