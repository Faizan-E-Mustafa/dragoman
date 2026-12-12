import { useEffect, useRef, useState } from 'react';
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

import { endCall } from '../lib/api';
import type { CallToken, TranscriptLine } from '../lib/types';

const TRANSCRIPT_TOPIC = 'operator.transcript.en';
const CONTROL_TOPIC = 'operator.control';
const INSTRUCTION_AUDIO_TOPIC = 'operator.instruction.audio';
const INSTRUCTION_TEXT_TOPIC = 'operator.instruction.text';

/** Long enough for a sentence, short enough that a stuck key cannot run forever. */
const MAX_RECORD_MS = 20_000;
const TRANSCRIBE_TIMEOUT_MS = 15_000;

type InstructionMode = 'say' | 'note';

type Pending =
  | { kind: 'text'; text: string }
  | { kind: 'audio'; bytes: Uint8Array; mime: string; mode: InstructionMode };

const ROLE_LABEL: Record<TranscriptLine['role'], string> = {
  agent: 'Agent',
  callee: 'Callee',
  operator: 'You',
};

/** Pick a container the browser can record and the agent can decode. */
function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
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
}: {
  call: CallToken;
  ended: boolean;
  onEnded: () => void;
  onNewCall: () => void;
}) {
  return (
    <LiveKitRoom
      serverUrl={call.url}
      token={call.token}
      connect
      audio
      video={false}
      onDisconnected={onEnded}
    >
      <CallContents
        call={call}
        ended={ended}
        onEnded={onEnded}
        onNewCall={onNewCall}
      />
    </LiveKitRoom>
  );
}

function CallContents({
  call,
  ended,
  onEnded,
  onNewCall,
}: {
  call: CallToken;
  ended: boolean;
  onEnded: () => void;
  onNewCall: () => void;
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
}: {
  call: CallToken;
  ended: boolean;
  recording: boolean;
  setRecording: (value: boolean) => void;
  onEnded: () => void;
  onNewCall: () => void;
}) {
  const room = useRoomContext();
  const connectionState = useConnectionState();
  const calleeMode = call.callee_mode ?? 'local';

  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [input, setInput] = useState('');
  const [micOn, setMicOn] = useState(true);
  const [agentReady, setAgentReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [instructionMode, setInstructionMode] = useState<InstructionMode>('say');
  const [transcribing, setTranscribing] = useState(false);

  const counter = useRef(0);
  const bottomRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    endedRef.current = ended;
  }, [ended]);

  useEffect(() => {
    onEndedRef.current = onEnded;
  }, [onEnded]);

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
          setError(String(e));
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
        setLines((prev) => [...prev, { ...data, id: String(counter.current) }]);
      } catch {
        /* ignore malformed frames */
      }
    };
    room.registerTextStreamHandler(TRANSCRIPT_TOPIC, handler);
    return () => room.unregisterTextStreamHandler(TRANSCRIPT_TOPIC);
  }, [room]);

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
          setError(data.error);
          return;
        }
        const text = (data.text ?? '').trim();
        if (!text) return;
        // Echo what was actually heard, so the operator can see any mistake.
        counter.current += 1;
        setLines((prev) => [
          ...prev,
          { id: String(counter.current), role: 'operator', original: text, english: text },
        ]);
      } catch {
        setTranscribing(false);
      }
    };
    room.registerTextStreamHandler(INSTRUCTION_TEXT_TOPIC, handler);
    return () => room.unregisterTextStreamHandler(INSTRUCTION_TEXT_TOPIC);
  }, [room]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [lines]);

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
      setError('That was too short — hold the button while you speak.');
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
      setError(String(e));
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

  const startHold = async (event: React.PointerEvent<HTMLButtonElement>) => {
    if (ended) return;
    if (event.button !== 0) return;
    if (holding.current || transcribing) return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* older browsers: pointerup on the button is enough */
    }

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
      setError(`Microphone unavailable: ${String(e)}`);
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
      setError(`Recorder unavailable: ${String(e)}`);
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
      { id: String(counter.current), role: 'operator', original: text, english: text },
    ]);
    if (!agentReady) {
      pending.current.push({ kind: 'text', text });
      return;
    }
    try {
      await sendControl(text);
    } catch (e) {
      setError(String(e));
    }
  };

  const toggleMic = async () => {
    if (ended) return;
    try {
      await room.localParticipant.setMicrophoneEnabled(!micOn);
      setMicOn((value) => !value);
    } catch (e) {
      setError(String(e));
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

  return (
    <div className="panel">
      <header className="panel-header">
        <div>
          <strong>Live call</strong> <span className="muted">{call.room}</span>{' '}
          <span className={`badge ${calleeMode}`}>
            {calleeMode === 'telephony' ? 'Telephony' : 'Local test'}
          </span>
        </div>
        <div className="row">
          <span className={`dot ${connectionState === ConnectionState.Connected ? 'ok' : ''}`} />
          <span className="muted">{ended ? 'Call ended' : connectionState}</span>
          <button
            onClick={toggleMic}
            className={micOn ? '' : 'warn'}
            disabled={recording || ended}
          >
            {micOn ? 'Mic on' : 'Mic off'}
          </button>
          {ended ? (
            <button onClick={onNewCall}>New call</button>
          ) : (
            <button className="danger" onClick={hangUp}>
              End call
            </button>
          )}
        </div>
      </header>

      {ended ? (
        <div className="notice ended">
          <strong>Call ended.</strong> The transcript stays on this tab until you start
          another call or reload. Appointments are in the <strong>Appointments</strong>{' '}
          tab.
        </div>
      ) : (
        <div className={`notice ${calleeMode}`}>
          {calleeMode === 'telephony' ? (
            <>
              <strong>Telephony.</strong> The callee is a real phone participant: they
              hear only the agent, and you observe and direct. Hold <em>Speak</em> to
              steer the agent — your voice never reaches the callee. SIP is Phase 2, so
              until a phone leg is connected the agent waits after its greeting.
            </>
          ) : (
            <>
              <strong>Local test.</strong> You are the callee: answer out loud as the
              receptionist, or hold <em>Speak</em> to direct the agent. While you hold, the
              agent cannot hear you — release to send.
            </>
          )}
        </div>
      )}

      {error && <div className="error">{error}</div>}

      <div className="transcript">
        {lines.length === 0 && (
          <p className="muted">
            {ended ? (
              'No transcript was captured for this call.'
            ) : (
              <>
                Waiting for the agent to start…{' '}
                {calleeMode === 'telephony'
                  ? 'The callee joins from the phone.'
                  : 'Answer out loud as if you were the receptionist.'}
              </>
            )}
          </p>
        )}
        {lines.map((line) => (
          <div key={line.id} className={`line ${line.role}`}>
            <span className="role">{ROLE_LABEL[line.role]}</span>
            <div>
              <div className="english">{line.english || line.original}</div>
              {line.english && line.english !== line.original && (
                <div className="original">{line.original}</div>
              )}
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {!ended && (
        <>
          <div className="instruction-row">
            <select
              aria-label="Voice instruction mode"
              value={instructionMode}
              disabled={recording || transcribing}
              onChange={(event) => {
                const mode = event.target.value as InstructionMode;
                modeRef.current = mode;
                setInstructionMode(mode);
              }}
            >
              <option value="say">Say</option>
              <option value="note">Note</option>
            </select>
            <button
              type="button"
              className={`speak ${recording ? 'recording' : ''}`}
              onPointerDown={startHold}
              onPointerUp={releaseHold}
              onPointerCancel={releaseHold}
              onLostPointerCapture={releaseHold}
              onContextMenu={(event) => event.preventDefault()}
              disabled={transcribing}
            >
              {recording
                ? '● Listening — release to send'
                : transcribing
                  ? 'Transcribing…'
                  : 'Hold to speak'}
            </button>
            <span className="muted small">
              {instructionMode === 'say'
                ? 'The agent says it on the call, in the call language.'
                : 'Silent context: the agent does not say it out loud.'}
            </span>
          </div>

          <div className="composer">
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void inject();
              }}
              placeholder="Or type what the agent should say…  (or /note, /end)"
            />
            <button onClick={inject}>Send</button>
          </div>
          <p className="muted small">
            {agentReady ? (
              <>
                Typed and spoken lines both queue behind the agent's current sentence.{' '}
                <code>/note …</code> is silent context. <code>/end</code> hangs up.
              </>
            ) : (
              <>Connecting the agent — anything you type or say now is sent the moment it joins.</>
            )}
          </p>
        </>
      )}
      {ended && (
        <p className="muted small">
          The transcript is kept in memory only. Starting another call or reloading the
          page clears it.
        </p>
      )}
    </div>
  );
}
