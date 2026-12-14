import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useConnectionState,
  useRoomContext,
} from '@livekit/components-react';
import {
  ConnectionState,
  ParticipantKind,
  RoomEvent,
  Track,
  type TextStreamReader,
} from 'livekit-client';
import {
  ArrowDown,
  History,
  Info,
  MessageSquareText,
  Mic,
  MicOff,
  PhoneOff,
  PhoneOutgoing,
  Plus,
  Send,
  StickyNote,
  Volume2,
  type LucideIcon,
} from 'lucide-react';

import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { Input } from '../components/ui/Input';
import { Spinner } from '../components/ui/Spinner';
import { StatusDot, type StatusTone } from '../components/ui/StatusDot';
import { TranscriptLineView } from '../components/TranscriptLineView';
import { useToast } from '../components/ui/Toast';
import { cn } from '../lib/cn';
import { endCall } from '../lib/api';
import type { CallStatusEvent, CallToken, TranscriptLine } from '../lib/types';

const TRANSCRIPT_TOPIC = 'operator.transcript.en';
const CONTROL_TOPIC = 'operator.control';
const INSTRUCTION_AUDIO_TOPIC = 'operator.instruction.audio';
const INSTRUCTION_TEXT_TOPIC = 'operator.instruction.text';
const CALL_STATUS_TOPIC = 'operator.call.status';

/** Long enough for a sentence, short enough that a stuck key cannot run forever. */
const MAX_RECORD_MS = 20_000;
const TRANSCRIBE_TIMEOUT_MS = 15_000;

type InstructionMode = 'say' | 'note';

type Pending =
  | { kind: 'text'; text: string }
  | { kind: 'audio'; bytes: Uint8Array; mime: string; mode: InstructionMode };

type DisplayLine = TranscriptLine & { at: number };

const MODES: { value: InstructionMode; label: string; icon: LucideIcon }[] = [
  { value: 'say', label: 'Say', icon: Volume2 },
  { value: 'note', label: 'Note', icon: StickyNote },
];

/** Pick a container the browser can record and the agent can decode. */
function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
}

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return minutes > 0 ? `${minutes}m ${rest}s` : `${rest}s`;
}

/**
 * The operator joins the same room as the agent. In local testing they also
 * play the callee (the receptionist); in telephony a real phone participant is
 * the callee and the operator only observes and directs.
 */
export function LiveCall({
  call,
  ended,
  onEnded,
  onNewCall,
  onViewHistory,
}: {
  call: CallToken;
  ended: boolean;
  onEnded: () => void;
  onNewCall: () => void;
  onViewHistory: () => void;
}) {
  return (
    <LiveKitRoom
      serverUrl={call.url}
      token={call.token}
      connect
      // In telephony the operator is listen-only. Publishing the browser mic
      // here would put the operator's voice into the phone call.
      audio={call.callee_mode !== 'telephony'}
      video={false}
      onDisconnected={onEnded}
    >
      <CallContents
        call={call}
        ended={ended}
        onEnded={onEnded}
        onNewCall={onNewCall}
        onViewHistory={onViewHistory}
      />
    </LiveKitRoom>
  );
}

function CallContents({
  call,
  ended,
  onEnded,
  onNewCall,
  onViewHistory,
}: {
  call: CallToken;
  ended: boolean;
  onEnded: () => void;
  onNewCall: () => void;
  onViewHistory: () => void;
}) {
  const [recording, setRecording] = useState(false);
  return (
    <>
      {/* Muting playback during capture stops the agent's TTS leaking into the
          instruction transcript. It is local only: the callee still hears the
          agent normally. */}
      <RoomAudioRenderer muted={recording || ended} />
      <CallPanel
        call={call}
        ended={ended}
        recording={recording}
        setRecording={setRecording}
        onEnded={onEnded}
        onNewCall={onNewCall}
        onViewHistory={onViewHistory}
      />
    </>
  );
}

function CallPanel({
  call,
  ended,
  recording,
  setRecording,
  onEnded,
  onNewCall,
  onViewHistory,
}: {
  call: CallToken;
  ended: boolean;
  recording: boolean;
  setRecording: (value: boolean) => void;
  onEnded: () => void;
  onNewCall: () => void;
  onViewHistory: () => void;
}) {
  const room = useRoomContext();
  const connectionState = useConnectionState();
  const calleeMode = call.callee_mode ?? 'local';
  const listenOnly = calleeMode === 'telephony';
  const toast = useToast();

  const [lines, setLines] = useState<DisplayLine[]>([]);
  const [input, setInput] = useState('');
  const [micOn, setMicOn] = useState(true);
  const [callStatus, setCallStatus] = useState<CallStatusEvent | null>(null);
  const [agentReady, setAgentReady] = useState(false);
  const [agentSpeaking, setAgentSpeaking] = useState(false);
  const [instructionMode, setInstructionMode] = useState<InstructionMode>('say');
  const [transcribing, setTranscribing] = useState(false);
  const [pinned, setPinned] = useState(true);
  const [endedAt, setEndedAt] = useState<number | null>(null);

  const counter = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const startedAt = useRef(Date.now());

  // Lines/audio typed or spoken before the agent has joined the room. LiveKit
  // does not buffer streams for a participant that is not there yet, so hold
  // them and flush on join.
  const pending = useRef<Pending[]>([]);

  // Hold-to-talk machinery. Refs (not state) because pointer events fire faster
  // than React renders and the cleanup must be idempotent.
  const holding = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const stopTimerRef = useRef<number | null>(null);
  const transcribeTimerRef = useRef<number | null>(null);
  const micWasLiveRef = useRef(false);
  const modeRef = useRef<InstructionMode>('say');
  // `finishHold` fires from a MediaRecorder callback created in an earlier
  // render, so it cannot read the `ended` prop directly.
  const endedRef = useRef(ended);
  const onEndedRef = useRef(onEnded);
  const agentSeen = useRef(false);

  const notifyError = useCallback(
    (message: string) => {
      toast({
        tone: 'error',
        title: 'Something went wrong',
        description: message,
      });
    },
    [toast],
  );

  useEffect(() => {
    endedRef.current = ended;
  }, [ended]);

  useEffect(() => {
    if (ended) setEndedAt((value) => value ?? Date.now());
  }, [ended]);

  useEffect(() => {
    onEndedRef.current = onEnded;
  }, [onEnded]);

  // Track whether the agent itself is producing audio, so the transcript can
  // show a live "speaking" cue without guessing from text arrival.
  useEffect(() => {
    const update = () => {
      setAgentSpeaking(
        room.activeSpeakers.some((participant) => participant.kind === ParticipantKind.AGENT),
      );
    };
    room.on(RoomEvent.ActiveSpeakersChanged, update);
    update();
    return () => {
      room.off(RoomEvent.ActiveSpeakersChanged, update);
    };
  }, [room]);

  const sendControl = async (text: string) => {
    // Never `lk.chat`: that channel is the callee's. Use our own topic.
    await room.localParticipant.sendText(text, { topic: CONTROL_TOPIC });
  };

  const sendInstruction = async (bytes: Uint8Array, mime: string, mode: InstructionMode) => {
    await room.localParticipant.sendBytes(bytes, {
      topic: INSTRUCTION_AUDIO_TOPIC,
      attributes: { mode },
      mimeType: mime,
    });
  };

  // The agent takes a moment to join the room. Anything typed/spoken in that
  // window would vanish, so hold it and send it once the agent is present.
  useEffect(() => {
    const hasAgent = () =>
      [...room.remoteParticipants.values()].some((p) => p.kind === ParticipantKind.AGENT);
    const sync = async () => {
      const present = hasAgent();
      setAgentReady(present);
      if (present) {
        agentSeen.current = true;
      } else if (agentSeen.current) {
        // The agent hung up first. The room can stay open, so move the panel
        // into its ended state instead of showing an idle live call.
        onEndedRef.current();
      }
      if (!present) return;
      const queued = pending.current;
      pending.current = [];
      for (const item of queued) {
        try {
          if (item.kind === 'text') await sendControl(item.text);
          else await sendInstruction(item.bytes, item.mime, item.mode);
        } catch (e) {
          notifyError(String(e));
        }
      }
    };
    room.on(RoomEvent.ParticipantConnected, sync);
    room.on(RoomEvent.ParticipantDisconnected, sync);
    void sync();
    return () => {
      room.off(RoomEvent.ParticipantConnected, sync);
      room.off(RoomEvent.ParticipantDisconnected, sync);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room]);

  // English transcript arrives as JSON on a custom text-stream topic.
  useEffect(() => {
    const handler = async (reader: TextStreamReader) => {
      try {
        const data = JSON.parse(await reader.readAll()) as Omit<TranscriptLine, 'id'>;
        counter.current += 1;
        setLines((prev) => [
          ...prev,
          { ...data, id: String(counter.current), at: Date.now() },
        ]);
      } catch {
        /* ignore malformed frames */
      }
    };
    room.registerTextStreamHandler(TRANSCRIPT_TOPIC, handler);
    return () => room.unregisterTextStreamHandler(TRANSCRIPT_TOPIC);
  }, [room]);

  // Dial lifecycle from the agent. A failed dial must be visible, not silent.
  useEffect(() => {
    const handler = async (reader: TextStreamReader) => {
      try {
        const data = JSON.parse(await reader.readAll()) as CallStatusEvent;
        setCallStatus(data);
        if (data.state === 'failed') {
          notifyError(data.detail || 'The call could not be connected.');
        }
      } catch {
        /* ignore malformed frames */
      }
    };
    room.registerTextStreamHandler(CALL_STATUS_TOPIC, handler);
    return () => room.unregisterTextStreamHandler(CALL_STATUS_TOPIC);
  }, [room, notifyError]);

  // The agent echoes what it heard from a spoken instruction, or an error.
  useEffect(() => {
    const handler = async (reader: TextStreamReader) => {
      try {
        const data = JSON.parse(await reader.readAll()) as {
          text?: string;
          error?: string;
          mode?: InstructionMode;
        };
        if (transcribeTimerRef.current !== null) {
          window.clearTimeout(transcribeTimerRef.current);
          transcribeTimerRef.current = null;
        }
        setTranscribing(false);
        if (data.error) {
          notifyError(data.error);
          return;
        }
        const text = (data.text ?? '').trim();
        if (!text) return;
        // Echo what was actually heard, so the operator can see any mistake.
        counter.current += 1;
        setLines((prev) => [
          ...prev,
          {
            id: String(counter.current),
            role: 'operator',
            original: text,
            english: text,
            at: Date.now(),
          },
        ]);
      } catch {
        setTranscribing(false);
      }
    };
    room.registerTextStreamHandler(INSTRUCTION_TEXT_TOPIC, handler);
    return () => room.unregisterTextStreamHandler(INSTRUCTION_TEXT_TOPIC);
  }, [room, notifyError]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTo({ top: element.scrollHeight, behavior });
  }, []);

  useEffect(() => {
    if (pinned) scrollToBottom(lines.length > 1 ? 'smooth' : 'auto');
  }, [lines, pinned, scrollToBottom]);

  const onTranscriptScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    setPinned(distance < 80);
  };

  // Stop any capture if the panel unmounts (call ended, tab closed).
  useEffect(
    () => () => {
      holding.current = false;
      if (stopTimerRef.current !== null) window.clearTimeout(stopTimerRef.current);
      if (transcribeTimerRef.current !== null) {
        window.clearTimeout(transcribeTimerRef.current);
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  // If the call ends mid-recording, discard the clip and release the mic.
  useEffect(() => {
    if (!ended) return;
    holding.current = false;
    if (stopTimerRef.current !== null) {
      window.clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    setRecording(false);
    streamRef.current?.getTracks().forEach((track) => track.stop());

    // Never leave the published mic open in a room where the agent has gone.
    const published = room.localParticipant.getTrackPublication(
      Track.Source.Microphone,
    )?.track;
    if (published && !published.isMuted) {
      void published.mute();
    }
    setMicOn(false);
  }, [ended, room, setRecording]);

  const restoreMic = async () => {
    if (!micWasLiveRef.current) return;
    const track = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track;
    try {
      await track?.unmute();
    } catch {
      /* the room may already be closing */
    }
  };

  const cleanupCapture = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    recorderRef.current = null;
  };

  const finishHold = async (mime: string) => {
    cleanupCapture();
    await restoreMic();
    if (endedRef.current) return;

    const chunks = chunksRef.current;
    chunksRef.current = [];
    const type = chunks[0]?.type || mime || 'audio/webm';
    const blob = new Blob(chunks, { type });
    if (blob.size < 512) {
      notifyError('That was too short — hold the button while you speak.');
      return;
    }

    const bytes = new Uint8Array(await blob.arrayBuffer());
    const mode = modeRef.current;
    setTranscribing(true);
    if (transcribeTimerRef.current !== null) {
      window.clearTimeout(transcribeTimerRef.current);
    }
    transcribeTimerRef.current = window.setTimeout(
      () => setTranscribing(false),
      TRANSCRIBE_TIMEOUT_MS,
    );

    if (!agentReady) {
      pending.current.push({ kind: 'audio', bytes, mime: type, mode });
      return;
    }
    try {
      await sendInstruction(bytes, type, mode);
    } catch (e) {
      setTranscribing(false);
      notifyError(String(e));
    }
  };

  const stopRecording = () => {
    if (stopTimerRef.current !== null) {
      window.clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    setRecording(false);
    // Unmute immediately; the capture stream is separate, so the published mic
    // does not need to wait for the recorder to flush.
    void restoreMic();
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      // `onstop` flushes the last chunk and calls `finishHold`.
      recorder.stop();
    } else {
      cleanupCapture();
    }
  };

  const releaseHold = () => {
    holding.current = false;
    stopRecording();
  };

  const beginCapture = async () => {
    if (endedRef.current || holding.current || transcribing) return;

    holding.current = true;
    // Mute playback immediately, even while the permission prompt is open.
    setRecording(true);

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (e) {
      holding.current = false;
      setRecording(false);
      notifyError(`Microphone unavailable: ${String(e)}`);
      return;
    }

    if (!holding.current) {
      stream.getTracks().forEach((track) => track.stop());
      setRecording(false);
      return;
    }

    // In local testing the published mic *is* the callee. Mute it while the
    // instruction is captured so the agent does not answer the operator as if
    // they were the receptionist. Telephony does the same for consistency.
    const micTrack = room.localParticipant.getTrackPublication(
      Track.Source.Microphone,
    )?.track;
    micWasLiveRef.current = !!micTrack && !micTrack.isMuted;
    if (micTrack && !micTrack.isMuted) {
      try {
        await micTrack.mute();
      } catch {
        /* not fatal: the instruction path does not depend on it */
      }
    }

    const mime = pickMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    } catch (e) {
      stream.getTracks().forEach((track) => track.stop());
      await restoreMic();
      setRecording(false);
      holding.current = false;
      notifyError(`Recorder unavailable: ${String(e)}`);
      return;
    }

    chunksRef.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunksRef.current.push(event.data);
    };
    recorder.onstop = () => {
      void finishHold(recorder.mimeType || mime);
    };

    recorderRef.current = recorder;
    streamRef.current = stream;
    recorder.start();
    stopTimerRef.current = window.setTimeout(stopRecording, MAX_RECORD_MS);
  };

  const startHold = async (event: React.PointerEvent<HTMLButtonElement>) => {
    if (ended || event.button !== 0) return;
    if (holding.current || transcribing) return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* older browsers: pointerup on the button is enough */
    }
    await beginCapture();
  };

  const onTalkKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    if (event.repeat) return;
    event.preventDefault();
    void beginCapture();
  };

  const onTalkKeyUp = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (holding.current) releaseHold();
  };

  const inject = async () => {
    if (ended) return;
    const text = input.trim();
    if (!text) return;
    setInput('');
    // Echo straight away so the operator can see it landed, instead of
    // wondering while the agent finishes whatever it was saying.
    counter.current += 1;
    setLines((prev) => [
      ...prev,
      {
        id: String(counter.current),
        role: 'operator',
        original: text,
        english: text,
        at: Date.now(),
      },
    ]);
    if (!agentReady) {
      pending.current.push({ kind: 'text', text });
      return;
    }
    try {
      await sendControl(text);
    } catch (e) {
      notifyError(String(e));
    }
  };

  const toggleMic = async () => {
    if (ended) return;
    try {
      await room.localParticipant.setMicrophoneEnabled(!micOn);
      setMicOn((value) => !value);
    } catch (e) {
      notifyError(String(e));
    }
  };

  const hangUp = async () => {
    if (ended) return;
    try {
      await endCall(call.call_id);
    } catch {
      /* the record may already be closed */
    }
    await room.disconnect();
  };

  const dialFailed = callStatus?.state === 'failed';
  const dialing = callStatus?.state === 'dialing';
  const statusTone: StatusTone = ended || dialFailed
    ? dialFailed
      ? 'danger'
      : 'idle'
    : connectionState === ConnectionState.Connected
      ? 'ok'
      : connectionState === ConnectionState.Disconnected
        ? 'danger'
        : 'warn';
  const callStateLabel = dialFailed
    ? 'Call failed'
    : ended
      ? 'Call ended'
      : dialing
        ? 'Dialing…'
        : listenOnly && callStatus?.state === 'active'
          ? 'In call'
          : connectionState;

  const duration =
    endedAt !== null
      ? formatDuration(Math.max(0, Math.floor((endedAt - startedAt.current) / 1000)))
      : null;

  return (
    <Card className="animate-in overflow-hidden">
      <header className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[15px] font-semibold tracking-[-0.01em] text-text">
              Live call
            </h1>
            <Badge tone={calleeMode === 'telephony' ? 'accent' : 'neutral'}>
              {calleeMode === 'telephony' ? 'Telephony' : 'Local test'}
            </Badge>
            <span
              className="max-w-48 truncate font-mono text-[11px] text-faint sm:max-w-none"
              title={call.room}
            >
              {call.room}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted">
            {(call.company || call.to_number) && (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <PhoneOutgoing className="size-3.5 text-faint" aria-hidden />
                  <span className="max-w-52 truncate text-text">
                    {call.company || 'the business'}
                  </span>
                  {call.to_number && (
                    <span className="font-mono text-[11px] text-faint">
                      {call.to_number}
                    </span>
                  )}
                </span>
                <span className="text-faint">·</span>
              </>
            )}
            <span className="inline-flex items-center gap-1.5">
              <StatusDot tone={statusTone} pulse={!ended && agentSpeaking} />
              <span className={!ended ? 'capitalize' : undefined}>
                {callStateLabel}
              </span>
            </span>
            <span className="text-faint">·</span>
            <span>{agentReady ? 'Agent in room' : 'Waiting for the agent'}</span>
            {!ended && agentSpeaking && (
              <>
                <span className="text-faint">·</span>
                <span className="text-accent">Agent speaking</span>
              </>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {listenOnly ? (
            <span className="inline-flex h-8 items-center gap-1.5 rounded-control border border-border bg-raised px-2.5 text-xs text-muted">
              <MicOff className="size-3.5" aria-hidden />
              Listen only
            </span>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              onClick={toggleMic}
              disabled={recording || ended}
              aria-pressed={micOn}
              className={!micOn ? 'text-warn' : undefined}
            >
              {micOn ? (
                <Mic className="size-3.5" aria-hidden />
              ) : (
                <MicOff className="size-3.5" aria-hidden />
              )}
              {micOn ? 'Mic on' : 'Mic off'}
            </Button>
          )}
          {ended ? (
            <Button variant="primary" size="sm" onClick={onNewCall}>
              <Plus className="size-3.5" aria-hidden />
              New call
            </Button>
          ) : (
            <Button variant="danger" size="sm" onClick={() => void hangUp()}>
              <PhoneOff className="size-3.5" aria-hidden />
              End call
            </Button>
          )}
        </div>
      </header>

      {!ended && (
        <div className="flex items-start gap-2.5 border-b border-border bg-raised/40 px-4 py-2.5 text-xs leading-relaxed text-muted sm:px-5">
          <Info className="mt-0.5 size-3.5 shrink-0 text-faint" aria-hidden />
          {calleeMode === 'telephony' ? (
            <p>
              <strong className="font-medium text-text">Telephony.</strong>{' '}
              {dialFailed ? (
                <>
                  The call failed
                  {callStatus?.detail ? `: ${callStatus.detail}` : ''}. You can try
                  again from New call.
                </>
              ) : dialing ? (
                <>Dialing {call.to_number || 'the practice'} — the phone is ringing.</>
              ) : callStatus?.state === 'active' ? (
                <>
                  Connected. The receptionist is a real phone participant and hears
                  only the agent. Hold <em>Talk</em> to steer it; your voice never
                  reaches the receptionist.
                </>
              ) : (
                <>
                  The receptionist is a real phone participant and hears only the
                  agent. Hold <em>Talk</em> to steer it; your voice never reaches the
                  receptionist.
                </>
              )}
            </p>
          ) : (
            <p>
              <strong className="font-medium text-text">Local test.</strong> Telephony
              isn't connected yet, so you play the receptionist: answer out loud, or hold{' '}
              <em>Talk</em> to direct the agent. While you hold, the agent cannot hear
              you.
            </p>
          )}
        </div>
      )}

      <div className="flex items-center justify-between border-b border-border px-4 py-2 sm:px-5">
        <div className="flex items-center gap-2 text-xs text-muted">
          <MessageSquareText className="size-3.5 text-faint" aria-hidden />
          English transcript
        </div>
        <span className="text-[11px] text-faint">
          {lines.length} {lines.length === 1 ? 'line' : 'lines'}
        </span>
      </div>

      <div className="relative">
        <div
          ref={scrollRef}
          onScroll={onTranscriptScroll}
          role="log"
          aria-live="polite"
          aria-label="Live transcript"
          tabIndex={0}
          className="h-[360px] space-y-4 overflow-y-auto px-4 py-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 sm:h-[440px] sm:px-5"
        >
          {lines.length === 0 ? (
            <EmptyState
              icon={MessageSquareText}
              title={ended ? 'No transcript was captured' : 'Waiting for the agent to start…'}
              description={
                ended
                  ? 'This call ended before any translated lines arrived.'
                  : calleeMode === 'telephony'
                    ? 'The receptionist joins from the phone. The transcript appears as they speak.'
                    : 'Answer out loud as if you were the receptionist. The transcript appears as you speak.'
              }
            />
          ) : (
            lines.map((line) => (
              <TranscriptLineView
                key={line.id}
                role={line.role}
                original={line.original}
                english={line.english}
                at={line.at}
              />
            ))
          )}
        </div>

        {!pinned && lines.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setPinned(true);
              scrollToBottom();
            }}
            className="absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-border-strong bg-raised px-3 py-1 text-xs text-text shadow-lg transition-colors hover:bg-hover"
          >
            <ArrowDown className="size-3.5" aria-hidden />
            Jump to latest
          </button>
        )}
      </div>

      {!ended ? (
        <div className="border-t border-border px-4 py-4 sm:px-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Voice instruction mode"
              className="inline-flex rounded-control border border-border bg-bg/60 p-0.5"
            >
              {MODES.map(({ value, label, icon: Icon }) => {
                const active = instructionMode === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={active}
                    disabled={recording || transcribing}
                    onClick={() => {
                      modeRef.current = value;
                      setInstructionMode(value);
                    }}
                    className={cn(
                      'inline-flex h-7 items-center gap-1.5 rounded-[6px] px-2.5 text-xs font-medium transition-colors disabled:opacity-50',
                      active
                        ? 'bg-raised text-text shadow-sm'
                        : 'text-muted hover:text-text',
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden />
                    {label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-faint">
              {instructionMode === 'say'
                ? 'The agent says it on the call, in the call language.'
                : 'Silent context: the agent does not say it out loud.'}
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              className={cn(
                'inline-flex h-12 select-none items-center justify-center gap-2 rounded-control border px-5 text-sm font-medium transition-colors touch-none',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:ring-offset-2 focus-visible:ring-offset-surface',
                'disabled:cursor-progress disabled:opacity-60 sm:w-60 sm:shrink-0',
                recording
                  ? 'border-danger/60 bg-danger/15 text-danger'
                  : transcribing
                    ? 'border-border bg-raised text-muted'
                    : 'border-accent/50 bg-accent/10 text-accent-strong hover:bg-accent/15 active:bg-accent/20',
              )}
              onPointerDown={startHold}
              onPointerUp={releaseHold}
              onPointerCancel={releaseHold}
              onLostPointerCapture={releaseHold}
              onKeyDown={onTalkKeyDown}
              onKeyUp={onTalkKeyUp}
              onContextMenu={(event) => event.preventDefault()}
              disabled={transcribing}
              aria-label="Hold to speak an instruction"
            >
              {recording ? (
                <>
                  <StatusDot tone="danger" pulse />
                  <span>Listening — release to send</span>
                </>
              ) : transcribing ? (
                <>
                  <Spinner className="size-4" />
                  <span>Transcribing…</span>
                </>
              ) : (
                <>
                  <Mic className="size-4" aria-hidden />
                  <span>Hold to speak</span>
                </>
              )}
            </button>

            <div className="flex flex-1 gap-2">
              <Input
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void inject();
                }}
                placeholder="Or type what the agent should say…"
                aria-label="Typed instruction"
                className="h-12"
                disabled={ended}
              />
              <Button
                variant="primary"
                className="h-12 shrink-0 px-4"
                onClick={() => void inject()}
                disabled={!input.trim()}
                aria-label="Send instruction"
              >
                <Send className="size-4" aria-hidden />
                <span className="hidden sm:inline">Send</span>
              </Button>
            </div>
          </div>

          <p className="mt-2.5 text-[11px] leading-relaxed text-faint">
            {agentReady ? (
              <>
                Typed and spoken lines both queue behind the agent's current sentence.{' '}
                <code className="rounded bg-bg/70 px-1 py-0.5 font-mono text-[10px]">
                  /note …
                </code>{' '}
                is silent context.{' '}
                <code className="rounded bg-bg/70 px-1 py-0.5 font-mono text-[10px]">
                  /end
                </code>{' '}
                hangs up.
              </>
            ) : (
              <>Connecting the agent — anything you type or say now is sent the moment it joins.</>
            )}
          </p>
        </div>
      ) : (
        <div className="border-t border-border px-4 py-4 sm:px-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-full border border-border bg-raised text-muted">
                <PhoneOff className="size-4" aria-hidden />
              </div>
              <div>
                <p className="text-sm font-medium text-text">
                  {dialFailed ? 'Call failed' : 'Call ended'}
                </p>
                <p className="text-xs text-muted">
                  {dialFailed && callStatus?.detail
                    ? callStatus.detail
                    : `${duration ? `${duration} · ` : ''}${lines.length} transcript ${
                        lines.length === 1 ? 'line' : 'lines'
                      }`}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" onClick={onViewHistory}>
                <History className="size-4" aria-hidden />
                View history
              </Button>
              <Button variant="primary" onClick={onNewCall}>
                <Plus className="size-4" aria-hidden />
                New call
              </Button>
            </div>
          </div>
          <p className="mt-3 text-[11px] text-faint">
            The full transcript is saved to History for later.
          </p>
        </div>
      )}
    </Card>
  );
}
