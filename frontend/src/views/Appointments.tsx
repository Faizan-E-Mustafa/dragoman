import { useEffect, useState } from 'react';

import { listAppointments } from '../lib/api';
import type { Appointment } from '../lib/types';

function fmt(iso: string) {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export function Appointments() {
  const [rows, setRows] = useState<Appointment[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      setRows(await listAppointments());
    } catch (e) {
      setError(String(e));
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="panel">
      <div className="row space-between">
        <h2>Appointments</h2>
        <button onClick={load}>Refresh</button>
      </div>
      {error && <div className="error">{error}</div>}
      {rows.length === 0 ? (
        <p className="muted">No bookings yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Title</th>
              <th>Attendee</th>
              <th>Call</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{fmt(r.start_time)}</td>
                <td>{r.title}</td>
                <td>{r.attendee_name || '—'}</td>
                <td className="muted small">{r.call_id || '—'}</td>
                <td>{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
