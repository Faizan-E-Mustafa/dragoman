import { useState } from 'react';

import { createCall } from '../lib/api';
import type { CallToken } from '../lib/types';

const LANGS = [
  { code: 'de', label: 'German' },
  { code: 'en', label: 'English' },
];

const SAMPLE =
  "Call a dental practice and book a teeth-cleaning appointment for next week, " +
  'preferably in the morning. My name is Mustafa.';

export function NewCall({ onStart }: { onStart: (call: CallToken) => void }) {
  const [brief, setBrief] = useState(SAMPLE);
  const [callerName, setCallerName] = useState('Mustafa');
  const [callerPhone, setCallerPhone] = useState('+49 170 0000000');
  const [company, setCompany] = useState('Zahnarztpraxis');
  const [toNumber, setToNumber] = useState('');
  const [targetLanguage, setTargetLanguage] = useState('de');
  const [operatorLanguage, setOperatorLanguage] = useState('en');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const call = await createCall({
        brief,
        caller_name: callerName,
        caller_phone: callerPhone,
        company,
        to_number: toNumber,
        target_language: targetLanguage,
        operator_language: operatorLanguage,
      });
      onStart(call);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <h2>New call</h2>
      <p className="muted">
        Write the brief in your language. The agent brings it to the call in{' '}
        <em>its</em> language and speaks it natively.
      </p>

      <label>
        Brief (what should the agent do?)
        <textarea rows={4} value={brief} onChange={(e) => setBrief(e.target.value)} />
      </label>

      <div className="grid2">
        <label>
          Your name
          <input value={callerName} onChange={(e) => setCallerName(e.target.value)} />
        </label>
        <label>
          Your phone
          <input value={callerPhone} onChange={(e) => setCallerPhone(e.target.value)} />
        </label>
        <label>
          Who is being called
          <input value={company} onChange={(e) => setCompany(e.target.value)} />
        </label>
        <label>
          Number (optional)
          <input value={toNumber} onChange={(e) => setToNumber(e.target.value)} />
        </label>
        <label>
          Language on the call
          <select value={targetLanguage} onChange={(e) => setTargetLanguage(e.target.value)}>
            {LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Your language
          <select value={operatorLanguage} onChange={(e) => setOperatorLanguage(e.target.value)}>
            {LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && <div className="error">{error}</div>}

      <button className="primary" disabled={busy || brief.trim().length < 3} onClick={submit}>
        {busy ? 'Connecting…' : 'Start call'}
      </button>
    </div>
  );
}
