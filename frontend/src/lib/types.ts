export type CalleeMode = 'local' | 'telephony';

/** Lifecycle of the phone leg, published by the agent on `operator.call.status`. */
export type CallState = 'dialing' | 'active' | 'failed' | 'ended';

export interface CallStatusEvent {
  state: CallState;
  outcome?: string;
  detail?: string;
  ts?: number;
}

export interface OperatorSettings {
  caller_name: string;
  timezone: string;
  operator_language: string;
  target_language: string;
  updated_at?: string | null;
}

export interface CallToken {
  call_id: string;
  room: string;
  url: string;
  token: string;
  /** `local` = the operator's mic is the callee; `telephony` = a phone participant. */
  callee_mode?: CalleeMode;
  target_language?: string;
  operator_language?: string;
  company?: string;
  to_number?: string;
  caller_id?: string;
  telephony_implemented?: boolean;
}

export interface CallCreate {
  brief: string;
  company?: string;
  to_number?: string;
  direction?: string;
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

export interface SavedCall {
  id: string;
  created_at: string;
  direction: string;
  to_number: string | null;
  company: string | null;
  target_language: string;
  operator_language: string;
  brief: string;
  caller_name: string | null;
  timezone: string;
  room_name: string;
  status: 'ready' | 'active' | 'ended' | string;
  outcome: string | null;
  ended_at: string | null;
  line_count: number;
}

export interface SavedTranscriptLine {
  id: string;
  role: TranscriptLine['role'];
  original: string;
  english: string;
  created_at: string;
}

export interface SavedCallDetail {
  call: SavedCall;
  lines: SavedTranscriptLine[];
  appointments: Appointment[];
}

export interface HealthInfo {
  ok: boolean;
  profile: string;
  callee_mode: CalleeMode;
  call_retention_days: number;
  telephony_implemented: boolean;
  caller_id: string;
}

/** Static files in `frontend/public/demo`, produced by build_demo_assets.py. */
export interface DemoTurn {
  start: number;
  end: number;
  role: TranscriptLine['role'];
  original: string;
  english: string;
  note: string;
}

export interface DemoBooking {
  title: string;
  title_en: string;
  start_time: string;
  duration_min: number;
  timezone: string;
  attendee_name: string | null;
  status: string;
}

export interface DemoData {
  call_id: string;
  company: string;
  brief: string;
  caller_name: string | null;
  target_language: string;
  operator_language: string;
  duration: number;
  steer_at: number;
  instruction_at: number;
  resume_at: number;
  instruction: string;
  turns: DemoTurn[];
  booking: DemoBooking;
}
