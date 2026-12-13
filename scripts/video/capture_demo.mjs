/**
 * Record the Dragoman dashboard while a scripted call runs.
 *
 * - Chromium's microphone is replaced by an in-page AudioContext, so the
 *   "receptionist" is Deepgram TTS (aura-2-julius-de) and the spoken operator
 *   instruction is Thalia. No human microphone is used.
 * - Playwright records the dashboard at 1600x900.
 * - A Python observer joins the same LiveKit room and records the real agent
 *   audio plus the transcript.
 *
 *   cd scripts/video && npm install
 *   node capture_demo.mjs
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const OUT = path.join(ROOT, 'video', 'out');
const SHOTS = path.join(OUT, 'shots');
const RAW = path.join(OUT, 'raw');
const MANIFEST = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'video', 'audio', 'manifest.json'), 'utf8'),
);

const APP = 'http://localhost:5173';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const timeline = [];
const log = (name, extra = {}) => {
  const entry = { name, wall: Date.now(), ...extra };
  timeline.push(entry);
  console.log(`[capture] ${name}${extra.note ? ` (${extra.note})` : ''}`);
  return entry;
};

function resetOut() {
  for (const dir of [RAW, SHOTS, path.join(OUT, 'observer')]) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  }
}

const audioB64 = (id) =>
  fs.readFileSync(path.join(ROOT, MANIFEST[id].file)).toString('base64');

async function main() {
  resetOut();
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--autoplay-policy=no-user-gesture-required',
      '--disable-features=WebRtcHideLocalIpsWithMdns',
      '--lang=en-US',
    ],
  });
  const context = await browser.newContext({
    viewport: { width: 1600, height: 900 },
    deviceScaleFactor: 1,
    locale: 'en-US',
    recordVideo: { dir: RAW, size: { width: 1600, height: 900 } },
  });

  // Dark theme, and a microphone that we can feed with TTS.
  await context.addInitScript(() => {
    try {
      localStorage.setItem('dragoman-theme', 'dark');
    } catch {
      /* ignore */
    }

    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx({ sampleRate: 48000 });
    const dest = ctx.createMediaStreamDestination();
    window.__micCtx = ctx;
    window.__micDest = dest;

    // A fresh clone each call: the app stops tracks it is done with, and
    // stopping a clone must not silence the shared destination.
    const cloneStream = () =>
      new MediaStream(dest.stream.getAudioTracks().map((track) => track.clone()));

    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      if (constraints && constraints.audio) {
        await ctx.resume().catch(() => {});
        return cloneStream();
      }
      return original(constraints);
    };

    window.__playLine = (b64) =>
      new Promise(async (resolve, reject) => {
        try {
          await ctx.resume();
          const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const buffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.connect(dest);
          source.onended = () => resolve(buffer.duration);
          source.start();
        } catch (error) {
          reject(error);
        }
      });
  });

  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (error) => console.error('[pageerror]', String(error)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error('[console.error]', msg.text());
  });

  const video = page.video();
  const videoStartWall = Date.now();

  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Start call/ }).waitFor();
  log('app_ready', { videoStartWall });

  // ---- New call -----------------------------------------------------------
  const brief =
    'Call a dental practice in Berlin and book a teeth-cleaning appointment ' +
    'for next week, preferably in the morning.';
  await page.locator('#brief').click();
  await page.locator('#brief').pressSequentially(brief, { delay: 38 });
  await page.locator('#company').click();
  await page.locator('#company').pressSequentially('Zahnarztpraxis Dr. Weber', {
    delay: 45,
  });
  await sleep(700);
  await page.screenshot({ path: path.join(SHOTS, '01-new-call.png') });
  log('brief_filled');

  // ---- Start the real call ------------------------------------------------
  const responsePromise = page.waitForResponse(
    (r) => r.url().endsWith('/api/calls') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: /Start call/ }).click();
  const response = await responsePromise;
  if (!response.ok()) throw new Error(`create call failed: ${response.status()}`);
  const call = await response.json();
  fs.writeFileSync(path.join(OUT, 'call.json'), JSON.stringify(call, null, 2));
  log('call_created', { call_id: call.call_id, room: call.room });

  // Observer joins with its own identity and records the agent + callee audio.
  const observerLog = fs.openSync(path.join(OUT, 'observer.log'), 'w');
  const observer = spawn(
    path.join(ROOT, 'agent', '.venv', 'bin', 'python'),
    [path.join(HERE, 'observer.py')],
    {
      cwd: ROOT,
      stdio: ['ignore', observerLog, observerLog],
    },
  );
  observer.on('exit', (code) =>
    console.log(`[capture] observer exited with ${code}`),
  );

  await page.getByText('Live call').waitFor();
  await page.getByText('Agent in room').waitFor({ timeout: 30000 });
  log('agent_in_room');

  const ui = () =>
    page.evaluate(() => {
      const text = document.body.innerText;
      const lines = text.match(/(\d+)\s+lines?/);
      return {
        speaking: text.includes('Agent speaking'),
        ended: text.includes('Call ended'),
        transcribing: text.includes('Transcribing…'),
        lines: lines ? Number(lines[1]) : 0,
      };
    });

  /** Wait until the agent has spoken and then stayed quiet for a while. */
  async function waitTurnEnd(maxMs = 40000) {
    const start = Date.now();
    let sawSpeaking = false;
    let quietSince = null;
    while (Date.now() - start < maxMs) {
      const s = await ui();
      if (s.ended) return 'ended';
      if (s.speaking) {
        sawSpeaking = true;
        quietSince = null;
      } else if (sawSpeaking) {
        quietSince ??= Date.now();
        // Long enough to clear the pause between two sentences of one turn.
        if (Date.now() - quietSince > 2600) {
          await sleep(400);
          const again = await ui();
          if (!again.speaking && !again.ended) return 'ok';
        }
      }
      await sleep(180);
    }
    log('turn_timeout', { note: `after ${maxMs}ms` });
    return 'timeout';
  }

  async function play(id) {
    log(`play_${id}`, { audio: MANIFEST[id].file });
    const duration = await page.evaluate(
      (b64) => window.__playLine(b64),
      audioB64(id),
    );
    log(`played_${id}`, { seconds: duration });
    return duration;
  }

  async function holdToSpeak(id) {
    const button = page.getByRole('button', {
      name: 'Hold to speak an instruction',
    });
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    log('instruction_start');
    await sleep(450);
    const duration = await play(id);
    await sleep(450);
    await page.mouse.up();
    log('instruction_end', { seconds: duration });
    await sleep(400);
  }

  // ---- The conversation ---------------------------------------------------
  await waitTurnEnd();
  await play('c1');
  await page.screenshot({ path: path.join(SHOTS, '02-live-offer.png') });

  await waitTurnEnd();
  await holdToSpeak('i1');
  await page.screenshot({ path: path.join(SHOTS, '03-spoken-instruction.png') });

  await waitTurnEnd();
  // The shorter, direct reply after an instruction can finish while the
  // dashboard is still publishing the turn. Give it a beat before the callee
  // answers, and make sure the hold-to-speak release left the mic live.
  await sleep(2500);
  if ((await ui()).ended) throw new Error('call ended before the confirmation');
  if (await page.getByRole('button', { name: 'Mic off' }).count()) {
    log('mic_was_off');
    await page.getByRole('button', { name: 'Mic off' }).click();
    await sleep(600);
  }
  await play('c3');
  await page.screenshot({ path: path.join(SHOTS, '04-live-confirm.png') });

  // ---- End ----------------------------------------------------------------
  // The agent normally books and hangs up on its own. If it stalls waiting for
  // one more confirmation, answer it once; otherwise force the end.
  async function waitEnded(ms) {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      if ((await ui()).ended) return true;
      await sleep(250);
    }
    return false;
  }

  let ended = await waitEnded(24000);
  if (!ended && !(await ui()).speaking) {
    log('confirm_nudge');
    await play('c4');
    ended = await waitEnded(12000);
  }
  if (!ended) {
    log('forcing_end');
    await page.getByRole('button', { name: /End call/ }).click().catch(() => {});
    await sleep(1500);
  }
  log('call_ended');

  await sleep(2200);
  await page.screenshot({ path: path.join(SHOTS, '05-ended.png') });

  // ---- Booking + history --------------------------------------------------
  // These screenshots are for review; the final cuts use rendered cards. Never
  // let a stale appointments fetch stop the video from being saved.
  try {
    await page.getByRole('tab', { name: /Appointments/ }).click();
    await page
      .getByText(/Call a dental practice/)
      .filter({ visible: true })
      .first()
      .waitFor({ timeout: 10000 });
    await sleep(1200);
    const booking = page
      .getByText(/Call a dental practice in Berlin/)
      .filter({ visible: true })
      .first();
    await booking.scrollIntoViewIfNeeded();
    await sleep(1800);
    await page.screenshot({ path: path.join(SHOTS, '06-appointment.png') });
    log('appointment_view');
  } catch (error) {
    console.warn('[capture] appointment screenshot skipped:', String(error));
  }

  try {
    await page.getByRole('tab', { name: /History/ }).click();
    await page
      .getByText(/Zahnarztpraxis Dr\. Weber/)
      .filter({ visible: true })
      .first()
      .waitFor({ timeout: 10000 });
    await sleep(2200);
    await page.screenshot({ path: path.join(SHOTS, '07-history.png') });
    log('history_view');
  } catch (error) {
    console.warn('[capture] history screenshot skipped:', String(error));
  }

  // ---- Finish -------------------------------------------------------------
  await page.close();
  const videoPath = path.join(OUT, 'ui.webm');
  await video.saveAs(videoPath);
  await context.close();
  await browser.close();
  log('video_saved', { file: 'video/out/ui.webm' });

  fs.writeFileSync(path.join(OUT, 'observer', 'stop'), 'stop');
  await Promise.race([
    new Promise((resolve) => observer.once('exit', resolve)),
    sleep(6000),
  ]);
  if (observer.exitCode === null) observer.kill('SIGTERM');
  fs.closeSync(observerLog);

  fs.writeFileSync(
    path.join(OUT, 'session.json'),
    JSON.stringify({ call, videoStartWall, timeline }, null, 2),
  );
  console.log('[capture] done');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
