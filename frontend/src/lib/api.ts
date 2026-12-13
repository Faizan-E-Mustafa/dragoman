import type {
  Appointment,
  CallCreate,
  CallToken,
  HealthInfo,
  SavedCall,
  SavedCallDetail,
} from './types';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  if (!res.ok) {
    throw new Error(`${res.status} ${await res.text()}`);
  }
  return (await res.json()) as T;
}

export function createCall(body: CallCreate): Promise<CallToken> {
  return request<CallToken>('/api/calls', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function endCall(callId: string): Promise<unknown> {
  return request(`/api/calls/${callId}/end`, { method: 'POST' });
}

export function listAppointments(): Promise<Appointment[]> {
  return request<Appointment[]>('/api/appointments');
}

export function getHealth(): Promise<HealthInfo> {
  return request<HealthInfo>('/api/health');
}

export function listCalls(): Promise<SavedCall[]> {
  return request<SavedCall[]>('/api/calls');
}

export function getCall(callId: string): Promise<SavedCallDetail> {
  return request<SavedCallDetail>(`/api/calls/${encodeURIComponent(callId)}`);
}
