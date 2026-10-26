import { useState } from 'react';

import type { CallToken } from './lib/types';
import { Appointments } from './views/Appointments';
import { LiveCall } from './views/LiveCall';
import { NewCall } from './views/NewCall';

type Tab = 'new' | 'call' | 'appointments';

export default function App() {
  const [tab, setTab] = useState<Tab>('new');
  const [call, setCall] = useState<CallToken | null>(null);

  const startCall = (c: CallToken) => {
    setCall(c);
    setTab('call');
  };

  const callEnded = () => {
    setCall(null);
    setTab('appointments');
  };

  return (
    <div data-lk-theme="default" className="app">
      <nav className="tabs">
        <span className="brand">Behalf</span>
        <button
          className={tab === 'new' ? 'active' : ''}
          onClick={() => setTab('new')}
          disabled={!!call}
        >
          New call
        </button>
        <button
          className={tab === 'call' ? 'active' : ''}
          onClick={() => setTab('call')}
          disabled={!call}
        >
          Live{call ? '' : ' (none)'}
        </button>
        <button
          className={tab === 'appointments' ? 'active' : ''}
          onClick={() => setTab('appointments')}
          disabled={!!call}
        >
          Appointments
        </button>
      </nav>

      <main>
        {tab === 'new' && <NewCall onStart={startCall} />}
        {tab === 'call' && call && <LiveCall call={call} onEnded={callEnded} />}
        {tab === 'call' && !call && <p className="muted">No active call.</p>}
        {tab === 'appointments' && <Appointments />}
      </main>
    </div>
  );
}
