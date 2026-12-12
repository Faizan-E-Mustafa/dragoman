import { useEffect, useRef, useState } from 'react';

import type { CallToken } from './lib/types';
import { Appointments } from './views/Appointments';
import { LiveCall } from './views/LiveCall';
import { NewCall } from './views/NewCall';

type Tab = 'new' | 'call' | 'appointments';

export default function App() {
  const [tab, setTab] = useState<Tab>('new');
  const [call, setCall] = useState<CallToken | null>(null);
  const [ended, setEnded] = useState(false);
  // Callbacks from an unmounting LiveKitRoom can arrive after a new call has
  // started; compare against the ref so a stale disconnect cannot end it.
  const callRef = useRef<CallToken | null>(null);

  // `call` stays set after a call ends so the transcript is still readable.
  // It is only replaced when the operator starts a new call.
  const active = !!call && !ended;

  const startCall = (c: CallToken) => {
    callRef.current = c;
    setCall(c);
    setEnded(false);
    setTab('call');
  };

  const callEnded = (callId: string) => {
    if (callRef.current?.call_id !== callId) return;
    setEnded(true);
    // Stay on the live view: the transcript is the reason the operator is here.
    setTab('call');
  };

  useEffect(() => {
    callRef.current = call;
  }, [call]);

  return (
    <div data-lk-theme="default" className="app">
      <nav className="tabs">
        <span className="brand">Dragoman</span>
        <button
          className={tab === 'new' ? 'active' : ''}
          onClick={() => setTab('new')}
          disabled={active}
        >
          New call
        </button>
        <button
          className={tab === 'call' ? 'active' : ''}
          onClick={() => setTab('call')}
        >
          Live{ended ? ' (ended)' : ''}
        </button>
        <button
          className={tab === 'appointments' ? 'active' : ''}
          onClick={() => setTab('appointments')}
          disabled={active}
        >
          Appointments
        </button>
      </nav>

      <main>
        {tab === 'new' && <NewCall onStart={startCall} />}
        {call && (
          // Kept mounted while another tab is open so the transcript survives
          // the trip to Appointments and back. A new call gets a new key.
          <div hidden={tab !== 'call'}>
            <LiveCall
              key={call.call_id}
              call={call}
              ended={ended}
              onEnded={() => callEnded(call.call_id)}
              onNewCall={() => setTab('new')}
            />
          </div>
        )}
        {tab === 'call' && !call && (
          <div className="panel">
            <h2>Live</h2>
            <p className="muted">
              No active call. Start one from <strong>New call</strong>.
            </p>
          </div>
        )}
        {tab === 'appointments' && <Appointments />}
      </main>
    </div>
  );
}
