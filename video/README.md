# Dragoman demo videos

Three cuts of the same captured call. No human microphone is used.

| File | Format | Length | Use |
|---|---|---|---|
| `video/dragoman-linkedin-v2.mp4` | 1920x1080 | 80 s | Desktop / LinkedIn |
| `video/dragoman-telephony-9x16.mp4` | 1080x1920 | 80 s | Phone, Stories, Shorts |
| `video/dragoman-linkedin-4x5.mp4` | 1080x1350 | 80 s | LinkedIn mobile feed |

Each has a matching `.srt`; `video/dragoman-thumbnail.png` is the hook card.

All three cuts are the same edit, same cards, audio, captions and timing; only the frame size and layout change. They follow the same story:

1. **What you want** — shown on screen as the instruction you give the agent;
   the exact English text, the business, the languages and *Start call*.
2. **The background call** — the agent and the receptionist talk in German; the
   operator is not on the line.
3. **Steering** — the agent runs the call autonomously, but you can still take
   over: hold to speak in English, the agent says it in German, only the agent
   hears it.
4. **The call** — greeting, offer, spoken instruction, check-up question,
   booking.
5. **The result** — the appointment on the dashboard.

## Roles

The dashboard uses **Agent**, **Receptionist**, **You**. The videos use the
same words, colour-coded:

- **AGENT · GERMAN** — blue, the AI caller.
- **RECEPTIONIST · GERMAN** — green, the business answering the phone.
- **YOU · ENGLISH** — amber, the operator. This is a side channel: only the
  agent hears it, never the receptionist.
- **NARRATOR** — grey, the voiceover.

All cuts show the Agent / Receptionist / You chips and a live **NOW SPEAKING**
banner that changes per turn. All put the local-test disclosure in the footer.

## Voices

| Part | Voice |
|---|---|
| Narration | `aura-2-thalia-en` |
| Receptionist | `aura-2-julius-de` |
| Spoken operator instruction | `aura-2-arcas-en` |
| Agent on the call | the product's own `aura-2-viktoria-de` |

## How it is made

1. **Script** — `video/script.json` holds the narration, the German receptionist
   lines, and the spoken instruction.
2. **Voices** — Deepgram Aura-2 via the project's `DEEPGRAM_API_KEY`:

   ```bash
   python scripts/video/generate_audio.py
   ```

   Writes `video/audio/*.wav` (48 kHz linear16) and `video/audio/manifest.json`
   (durations). Full-band WAV keeps plosives like the “k” in “book” clear.

3. **Call capture** — `scripts/video/capture_demo.mjs` starts Chromium through
   Playwright, replaces the microphone with an in-page `AudioContext`, and plays
   the receptionist lines into it. The dashboard joins the LiveKit room, the real
   agent answers in German, and the script holds *Hold to speak* while the
   operator instruction plays. `observer.py` joins with its own identity and
   records the agent and receptionist audio plus the transcript.

   ```bash
   cd scripts/video && npm install        # once
   cd ../.. && node scripts/video/capture_demo.mjs
   ```

   Writes `video/out/ui.webm`, `session.json`, `shots/*.png`, and `observer/`.

4. **Cards** — `node scripts/video/render_variants.mjs` renders every card used
   in the final cuts: hook, what you want, background call, booked and end,
   in 16:9, 9:16 and 4:5.

5. **Edit** — `python scripts/video/build_variants.py` builds all three cuts
   (pass `16x9`, `9x16` or `4x5` to build only some):

   - `build_widescreen()` — 16:9, role panel, cropped transcript, banner,
     waveform.
   - `build_vertical()` — 9:16, cropped transcript, banner, waveform.
   - `build_portrait()` — 4:5, full-width transcript, banner, waveform,
     captions.
   - The call is cut as complete turns at sentence boundaries, so the German
     conversation is not sliced mid-word. A still of the populated transcript
     covers the first turn, while the dashboard is still finalising it.
   - Each writes its own `.srt`.

Subtitling the call matters: the dashboard only publishes a translation after a
turn ends, so the edit burns in the line being spoken and keeps the panel for
the app's own turn-by-turn record.

## Tuning

- Lines and voices: edit `video/script.json` and `VOICE` in
  `generate_audio.py`, then regenerate.
- Pacing: `S3` in `build_variants.py` is the call timeline in `ui.webm`; cut on
  sentence boundaries, not mid-turn. The matching panel windows live in
  `call_crop()`.
- Captions: `C3` and the ASS styles in `build_variants.py`.
- Role colours and labels: `SPEAKERS` in `build_variants.py`.
- Card copy and layout: `render_variants.mjs`.

Before recording, the local test rows in `dragoman.db` were backed up to
`video/out/backup/` and cleared so the booking screen shows a single
appointment.

## In-app demo

`scripts/video/build_demo_assets.py` turns the same captured call into the
static assets used by the dashboard's **Watch the recorded call** player:

- `frontend/public/demo/call.opus` — the call bed with the instruction.
- `frontend/public/demo/demo.json` — turns, timings, notes and the booking.

It needs the local capture and the demo call in `dragoman.db`; the committed
files are what the app reads. The player itself is documented in the main
README.

## Previous cut

The capture used for the first cut is kept in `video/out.before-agent-fix/`
(gitignored). To rebuild that cut, copy it back to `video/out` and use
`scripts/video/build_variants.py` from commit `3aaf8d8`: its `S3`, `C3`,
`SRC_TOTAL` and `call_crop()` still describe the original recording. The current
`video/out` is the re-recorded call, where the agent answers the operator
instruction directly instead of adding an acknowledgement first.

The 84.8 s cut used the current `video/out` capture, `build_variants.py` from
commit `a46df96`, and the cards in `video/out.before-agent-fix/cards-v2/`; its
narration is kept in `video/audio.before-opening/` (gitignored). Restore those
and the old script to rebuild it.
