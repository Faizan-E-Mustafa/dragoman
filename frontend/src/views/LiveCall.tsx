import { useEffect, useRef, useState } from 'react';
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useConnectionState,
  useRoomContext,
} from '@livekit/components-react';
import { ConnectionState, ParticipantKind, RoomEvent, type TextStreamReader } from 'livekit-client';

import { endCall } from '../lib/api';
import type { CallToken, TranscriptLine } from '../lib/types';

const TRANSCRIPT_TOPIC = 'operator.transcript.en';
const CONTROL_TOPIC = 'operator.control';

const ROLE_LABEL: Record<TranscriptLine['role'], string> = {
  agent: 'Agent',
  callee: 'Callee',
  operator: 'You',
};

/**
 * The operator joins the same room as the agent as a muted-or-live participant.
 * They play the "callee" (the receptionist) by speaking into the mic, and can
 * watch an English translation while typing corrections.
 */
export function LiveCall({ call, onEnded }: { call: CallToken; onEnded: () => void }) {
  return (
    <LiveKitRoom
      serverUrl={call.url}
      token={call.token}
      connect
      audio
      video={false}
      onDisconnected={onEnded}
    >
      <RoomAudioRenderer />
      <CallPanel call={call} />
    </LiveKitRoom>
  );
}

function CallPanel({ call }: { call: CallToken }) {
  const room = useRoomContext();
  const connectionState = useConnectionState();

  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [input, setInput] = useState('');
  const [micOn, setMicOn] = useState(true);
  const [agentReady, setAgentReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const counter = useRef(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  // Lines typed before the agent has joined the room. LiveKit does not buffer
  // text streams, so sending now would drop them; we hold them and flush on join.
  const pending = useRef<string[]>([]);

  const sendControl = async (text: string) => {
    try {
      // Never `lk.chat`: that channel is the callee's. Use our own topic.
      await room.localParticipant.sendText(text, { topic: CONTROL_TOPIC });
    } catch (e) {
      setError(String(e));
    }
  };

  // The agent takes a moment to join the room, and LiveKit does not buffer text
  // streams for a participant that is not there yet. Anything typed in that
  // window would vanish, so hold those lines and send them once it joins.
  useEffect(() => {
    const hasAgent = () =>
      [...room.remoteParticipants.values()].some((p) => p.kind === ParticipantKind.AGENT);
    const sync = async () => {
      const present = hasAgent();
      setAgentReady(present);
      if (!present) return;
      const queued = pending.current;
      pending.current = [];
      for (const text of queued) await sendControl(text);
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

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [lines]);

  const inject = async () => {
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
      pending.current.push(text);
      return;
    }
    await sendControl(text);
  };

  const toggleMic = async () => {
    try {
      await room.localParticipant.setMicrophoneEnabled(!micOn);
      setMicOn((v) => !v);
    } catch (e) {
      setError(String(e));
    }
  };

  const hangUp = async () => {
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
          <strong>Live call</strong> <span className="muted">{call.room}</span>
        </div>
        <div className="row">
          <span className={`dot ${connectionState === ConnectionState.Connected ? 'ok' : ''}`} />
          <span className="muted">{connectionState}</span>
          <button onClick={toggleMic} className={micOn ? '' : 'warn'}>
            {micOn ? 'Mic on' : 'Mic off'}
          </button>
          <button className="danger" onClick={hangUp}>
            End call
          </button>
        </div>
      </header>

      {error && <div className="error">{error}</div>}

      <div className="transcript">
        {lines.length === 0 && (
          <p className="muted">
            Waiting for the agent to start… You are the callee here: answer out loud as
            if you were the receptionist.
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

      <div className="composer">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void inject();
          }}
          placeholder="Type what the agent should say…  (or /note, /end)"
        />
        <button onClick={inject}>Send</button>
      </div>
      <p className="muted small">
        {agentReady ? (
          <>
            Bare text is spoken by the agent in the call language, once it has finished
            its current sentence. <code>/note …</code> is silent context.{' '}
            <code>/end</code> hangs up.
          </>
        ) : (
          <>Connecting the agent — anything you type now is sent the moment it joins.</>
        )}
      </p>
    </div>
  );
}
