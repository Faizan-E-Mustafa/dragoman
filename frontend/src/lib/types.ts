export type CalleeMode = 'local' | 'telephony';

export interface CallToken {
  call_id: string;
  room: string;
  url: string;
  token: string;
  /** `local` = the operator's mic is the callee; `telephony` = a phone participant. */
  callee_mode?: CalleeMode;
  target_language?: string;
  operator_language?: string;
}

export interface CallCreate {
  brief: string;
  caller_name: string;
  caller_phone?: string;
  company?: string;
  to_number?: string;
  target_language: string;
  operator_language: string;
  timezone?: string;
}

export interface Appointment {
  id: string;
  call_id: string | null;
  title: string;
  start_time: string;
  duration_min: number;
  timezone: string;
  attendee_name: string | null;
  status: string;
}

export interface TranscriptLine {
  id: string;
  role: 'agent' | 'callee' | 'operator';
  original: string;
  english: string;
}
