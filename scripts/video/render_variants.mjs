/** Cards for the video cuts: telephony framing, speaker labels. */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const OUT = path.join(ROOT, 'video', 'out', 'cards-v2');
fs.mkdirSync(OUT, { recursive: true });

const inter = path.join(
  ROOT,
  'frontend/node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
);
const mono = path.join(
  ROOT,
  'frontend/node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
);
const faces = `
  @font-face { font-family: Inter; src: url("file://${inter}") format("woff2"); font-weight: 100 900; }
  @font-face { font-family: "JetBrains Mono"; src: url("file://${mono}") format("woff2"); font-weight: 100 800; }
`;

const mark = `
<svg viewBox="0 0 32 32" width="46" height="46" aria-hidden="true">
  <rect width="32" height="32" rx="8" fill="#171b24"/>
  <rect x=".75" y=".75" width="30.5" height="30.5" rx="7.25" fill="none" stroke="#5b8cff" stroke-opacity=".3"/>
  <circle cx="16" cy="16" r="10.5" fill="none" stroke="#5b8cff" stroke-opacity=".35" stroke-width="1.4"/>
  <path d="M16 5.5 20.6 16H16Z" fill="#5b8cff"/>
  <path d="M16 26.5 11.4 16H16Z" fill="#5b8cff" fill-opacity=".45"/>
  <path d="M16 5.5 11.4 16H16Z" fill="#5b8cff" fill-opacity=".75"/>
  <path d="M16 26.5 20.6 16H16Z" fill="#5b8cff" fill-opacity=".2"/>
  <circle cx="16" cy="16" r="1.5" fill="#0b0d12"/>
</svg>`;

const baseCss = `
  ${faces}
  * { box-sizing: border-box; margin: 0; }
  body {
    font-family: Inter, sans-serif; color: #e8ebf2; background: #0b0d12;
    -webkit-font-smoothing: antialiased; overflow: hidden; position: relative;
    background-image:
      radial-gradient(1000px 700px at 75% 8%, rgba(91,140,255,.12), transparent 65%),
      radial-gradient(800px 600px at 8% 92%, rgba(62,207,142,.05), transparent 70%),
      linear-gradient(rgba(255,255,255,.02) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255,255,255,.02) 1px, transparent 1px);
    background-size: auto, auto, 64px 64px, 64px 64px;
  }
  .brand { display: flex; align-items: center; gap: 14px; }
  .brand .name { font-size: 21px; font-weight: 650; letter-spacing: -.01em; line-height: 1.05; }
  .brand .sub { font-size: 10px; font-weight: 500; letter-spacing: .18em; color: #7a8398; text-transform: uppercase; }
  .eyebrow { color: #7ba3ff; font-size: 14px; font-weight: 600; letter-spacing: .18em; text-transform: uppercase; }
  h1 { font-weight: 620; letter-spacing: -.035em; }
  .accent { color: #7ba3ff; }
  .muted { color: #8b93a7; }
  .mono { font-family: "JetBrains Mono", monospace; }
  .chip { display: inline-flex; align-items: center; gap: 9px; border: 1px solid #262b36;
          background: #12151c; border-radius: 999px; padding: 8px 14px; font-size: 15px; color: #b6c0d4; }
  .dot { width: 9px; height: 9px; border-radius: 50%; }
  .foot { display: flex; align-items: center; justify-content: space-between; font-size: 16px; color: #6f7889; }
`;

const shell16 = (body) => `<!doctype html><html><head><meta charset="utf-8"><style>
  ${baseCss}
  html, body { width: 1920px; height: 1080px; }
  .frame { position: absolute; inset: 0; padding: 72px 100px; display: flex; flex-direction: column; justify-content: space-between; }
  h1 { font-size: 88px; line-height: 1.05; margin-top: 16px; max-width: 1500px; }
  .lede { margin-top: 26px; font-size: 27px; line-height: 1.5; color: #8b93a7; max-width: 1150px; }
  .flow { display: flex; align-items: center; gap: 18px; margin-top: 40px; }
  .node { border: 1px solid #2f3745; background: #12151c; border-radius: 14px; padding: 18px 22px; min-width: 300px; }
  .node .k { font-size: 12px; letter-spacing: .15em; font-weight: 700; }
  .node .v { font-size: 17px; color: #8b93a7; margin-top: 4px; }
  .node.agent { border-color: rgba(91,140,255,.4); }
  .node.callee { border-color: rgba(62,207,142,.35); }
  .node.you { border-color: rgba(229,181,103,.35); margin-top: 18px; max-width: 480px; }
  .wire { flex: 1; height: 1px; background: linear-gradient(90deg, #2f3745, #5b8cff, #2f3745); position: relative; }
  .wire span { position: absolute; top: -28px; left: 50%; transform: translateX(-50%); font-size: 13px; color: #7a8398; white-space: nowrap; }
  .under { margin-top: 20px; font-size: 14px; letter-spacing: .12em; color: #7a8398; text-transform: uppercase; }
</style></head><body><div class="frame">
  <div class="brand">${mark}<div><div class="name">Dragoman</div><div class="sub">Operator console</div></div></div>
  ${body}
</div></body></html>`;

const background = shell16(`
  <div>
    <div class="eyebrow">How it works</div>
    <h1>The call runs<br><span class="accent">in the background.</span></h1>
    <p class="lede">You are not on the line.</p>
    <div class="flow">
      <div class="node agent"><div class="k" style="color:#7ba3ff">AGENT · SPEAKS GERMAN</div><div class="v">Calls the receptionist for you</div></div>
      <div class="wire"><span>German audio · phone line</span></div>
      <div class="node callee"><div class="k" style="color:#3ecf8e">RECEPTIONIST · GERMAN</div><div class="v">The business, on the phone</div></div>
    </div>
    <div class="under">English transcript · live &nbsp;·&nbsp; spoken instruction ↑</div>
    <div class="node you"><div class="k" style="color:#e5b567">YOU · WATCH AND STEER</div><div class="v">Type or hold to speak — in English</div><div style="font-size:14px; color:#7a8398; margin-top:6px">Only the agent hears you.</div></div>
  </div>
  <div class="foot"><span>Demo · local test mode</span><span class="mono">dragoman</span></div>
`);

const shell9 = (body) => `<!doctype html><html><head><meta charset="utf-8"><style>
  ${baseCss}
  html, body { width: 1080px; height: 1920px; }
  .frame { position: absolute; inset: 0; padding: 54px 56px; display: flex; flex-direction: column; }
  h1 { font-size: 82px; line-height: 1.05; }
  .lede { font-size: 27px; line-height: 1.5; color: #8b93a7; }
</style></head><body><div class="frame">${body}</div></body></html>`;

const vertHook = shell9(`
  <div class="brand">${mark}<div><div class="name">Dragoman</div><div class="sub">Operator console</div></div></div>
  <div style="flex:1; display:flex; flex-direction:column; justify-content:center">
    <div class="eyebrow">AI calls on your behalf</div>
    <h1 style="margin-top:20px">You don't<br>speak German.</h1>
    <h1 class="accent" style="margin-top:8px">The call still<br>happens.</h1>
    <p class="lede" style="margin-top:36px">Dragoman makes the call for you, in German, and translates every word live.</p>
  </div>
  <div style="margin-top:auto">
    <div class="chip"><span class="dot" style="background:#3ecf8e"></span>Demo · local test mode</div>
    <div class="foot" style="margin-top:22px"><span>German call · English transcript</span><span class="mono">dragoman</span></div>
  </div>
`);

const vertIntro = shell9(`
  <div class="brand">${mark}<div><div class="name">Dragoman</div><div class="sub">Operator console</div></div></div>
  <div style="flex:1; display:flex; flex-direction:column; justify-content:center">
    <div class="eyebrow">How it works</div>
    <h1 style="margin-top:20px">The call runs<br><span class="accent">in the background.</span></h1>
    <p class="lede" style="margin-top:30px">You are not on the line.</p>
    <div style="margin-top:56px; display:flex; flex-direction:column; gap:14px">
      <div class="node" style="border:1px solid rgba(91,140,255,.4); background:#12151c; border-radius:14px; padding:20px 22px">
        <div style="font-size:12px; letter-spacing:.15em; font-weight:700; color:#7ba3ff">AGENT · SPEAKS GERMAN</div>
        <div style="font-size:18px; color:#8b93a7; margin-top:4px">Calls the receptionist for you</div>
      </div>
      <div style="text-align:center; font-size:13px; letter-spacing:.14em; color:#7a8398">GERMAN AUDIO · PHONE LINE</div>
      <div class="node" style="border:1px solid rgba(62,207,142,.35); background:#12151c; border-radius:14px; padding:20px 22px">
        <div style="font-size:12px; letter-spacing:.15em; font-weight:700; color:#3ecf8e">RECEPTIONIST · GERMAN</div>
        <div style="font-size:18px; color:#8b93a7; margin-top:4px">The business, on the phone</div>
      </div>
      <div style="text-align:center; font-size:13px; letter-spacing:.14em; color:#7a8398">ENGLISH TRANSCRIPT · LIVE</div>
      <div class="node" style="border:1px solid rgba(229,181,103,.35); background:#12151c; border-radius:14px; padding:20px 22px">
        <div style="font-size:12px; letter-spacing:.15em; font-weight:700; color:#e5b567">YOU · WATCH AND STEER</div>
        <div style="font-size:18px; color:#8b93a7; margin-top:4px">Type or hold to speak — in English</div>
        <div style="font-size:15px; color:#7a8398; margin-top:6px">Only the agent hears you.</div>
      </div>
    </div>
  </div>
  <div class="foot" style="margin-top:auto"><span>Demo · local test mode</span><span class="mono">dragoman</span></div>
`);

const vertBooked = shell9(`
  <div class="brand">${mark}<div><div class="name">Dragoman</div><div class="sub">Operator console</div></div></div>
  <div style="flex:1; display:flex; flex-direction:column; justify-content:center">
    <div class="chip" style="align-self:flex-start; border-color:rgba(62,207,142,.45); color:#3ecf8e"><span class="dot" style="background:#3ecf8e"></span>Booked</div>
    <h1 style="margin-top:30px">Mon 21 Dec<br><span class="accent">09:15</span></h1>
    <p class="lede" style="margin-top:30px">Teeth cleaning + check-up · 60 min<br>Zahnarztpraxis Dr. Weber</p>
    <p class="lede" style="margin-top:18px; font-size:20px">Recorded from the call, saved to the dashboard.</p>
  </div>
  <div class="foot" style="margin-top:auto"><span>Demo · local test mode</span><span class="mono">dragoman</span></div>
`);

const vertEnd = shell9(`
  <div class="brand">${mark}<div><div class="name">Dragoman</div><div class="sub">Operator console</div></div></div>
  <div style="flex:1; display:flex; flex-direction:column; justify-content:center">
    <div class="eyebrow">AI calls on your behalf</div>
    <h1 style="margin-top:20px">You steer<br>English.</h1>
    <h1 class="accent" style="margin-top:8px">It speaks<br>German.</h1>
    <p class="lede" style="margin-top:36px">Tell it what you need. Watch the transcript. Steer by voice.</p>
    <p class="lede" style="margin-top:12px; font-size:22px; color:#7a8398">This demo is a dental practice. The same call works for a salon, a plumber, a hotel.</p>
  </div>
  <div style="margin-top:auto">
    <div class="mono" style="font-size:22px">github.com/Faizan-E-Mustafa/dragoman</div>
    <div class="chip" style="margin-top:22px"><span class="dot" style="background:#3ecf8e"></span>Open source · LiveKit + Deepgram</div>
  </div>
`);

const transparentBase = shell9(`
  <div style="display:flex; align-items:flex-start; justify-content:space-between">
    <div class="brand">${mark}<div><div class="name">Dragoman</div><div class="sub">Operator console</div></div></div>
    <div class="chip" style="border-color:rgba(62,207,142,.4)"><span class="dot" style="background:#3ecf8e"></span>German line · live</div>
  </div>
  <div style="margin-top:34px">
    <div class="eyebrow">A call in the background</div>
    <h1 style="font-size:56px; margin-top:12px">You watch. In English.</h1>
  </div>
  <div style="margin-top:26px; display:flex; gap:10px; flex-wrap:wrap">
    <div class="chip" style="border-color:rgba(91,140,255,.4); color:#cfe0ff"><span class="dot" style="background:#7ba3ff"></span>Agent · German</div>
    <div class="chip" style="border-color:rgba(62,207,142,.35); color:#c9f0dd"><span class="dot" style="background:#3ecf8e"></span>Receptionist · German</div>
    <div class="chip" style="border-color:rgba(229,181,103,.35); color:#f2dfc0"><span class="dot" style="background:#e5b567"></span>You · English</div>
  </div>
  <div style="margin-top:26px; font-size:12px; letter-spacing:.16em; color:#7a8398; font-weight:600">LIVE ENGLISH TRANSCRIPT</div>
  <div style="margin-top:8px; height:604px; border:1px solid #2a3040; border-radius:16px; background:#0d1016"></div>
  <div style="margin-top:auto; display:flex; align-items:center; justify-content:space-between; font-size:15px; color:#6f7889">
    <span>Demo · scripted receptionist · local test mode</span><span class="mono">dragoman</span>
  </div>
`);

const transparentBaseNoFrame = shell9(`
  <div style="display:flex; align-items:flex-start; justify-content:space-between">
    <div class="brand">${mark}<div><div class="name">Dragoman</div><div class="sub">Operator console</div></div></div>
    <div class="chip" style="border-color:rgba(62,207,142,.4)"><span class="dot" style="background:#3ecf8e"></span>German line · live</div>
  </div>
  <div style="margin-top:34px">
    <div class="eyebrow">A call in the background</div>
    <h1 style="font-size:56px; margin-top:12px">You watch. In English.</h1>
  </div>
  <div style="margin-top:26px; display:flex; gap:10px; flex-wrap:wrap">
    <div class="chip" style="border-color:rgba(91,140,255,.4); color:#cfe0ff"><span class="dot" style="background:#7ba3ff"></span>Agent · German</div>
    <div class="chip" style="border-color:rgba(62,207,142,.35); color:#c9f0dd"><span class="dot" style="background:#3ecf8e"></span>Receptionist · German</div>
    <div class="chip" style="border-color:rgba(229,181,103,.35); color:#f2dfc0"><span class="dot" style="background:#e5b567"></span>You · English</div>
  </div>
  <div style="margin-top:150px; font-size:12px; letter-spacing:.16em; color:#7a8398; font-weight:600">LIVE ENGLISH TRANSCRIPT</div>
  <div style="margin-top:8px; height:540px"></div>
  <div style="margin-top:22px; font-size:12px; letter-spacing:.16em; color:#7a8398; font-weight:600">LIVE AUDIO · GERMAN LINE</div>
  <div style="margin-top:8px; height:180px"></div>
  <div style="margin-top:auto; display:flex; align-items:center; justify-content:space-between; font-size:15px; color:#6f7889">
    <span>Demo · scripted receptionist · local test mode</span><span class="mono">dragoman</span>
  </div>
`);


const shell45 = (body) => `<!doctype html><html><head><meta charset="utf-8"><style>
  ${baseCss}
  html, body { width: 1080px; height: 1350px; }
  .frame { position: absolute; inset: 0; padding: 52px 56px; display: flex; flex-direction: column; }
  h1 { font-size: 74px; line-height: 1.04; }
  .lede { font-size: 26px; line-height: 1.5; color: #8b93a7; }
</style></head><body><div class="frame">${body}</div></body></html>`;

const briefText = "Call a dental practice in Berlin and book a teeth-cleaning appointment for next week, preferably in the morning.";

const brief16 = shell16(`
  <div style="display:flex; gap:56px; align-items:center">
    <div style="flex:1">
      <div class="eyebrow">What you want · in English</div>
      <h1 style="font-size:76px; margin-top:16px">This is all<br>the agent needs.</h1>
      <p class="lede" style="margin-top:22px">Tell the agent what you need, in plain English.</p>
    </div>
    <div style="flex:1; border:1px solid #2f3745; background:#12151c; border-radius:16px; padding:30px 34px">
      <div style="font-size:12px; letter-spacing:.16em; color:#7a8398; font-weight:600">INSTRUCTION</div>
      <div style="font-size:29px; line-height:1.42; margin-top:12px">${briefText}</div>
      <div style="height:1px; background:#262b36; margin:22px 0"></div>
      <div style="font-size:17px; color:#8b93a7">Calling <span style="color:#e8ebf2">Zahnarztpraxis Dr. Weber</span></div>
      <div style="font-size:15px; color:#8b93a7; margin-top:6px">German call · English transcript</div>
      <div style="font-size:14px; color:#7a8398; margin-top:12px">Example: a dentist appointment in Berlin. Salons, plumbers, hotels — same call.</div>
      <div style="margin-top:18px"><span class="chip" style="border-color:rgba(91,140,255,.45); color:#cfe0ff">Start call →</span></div>
    </div>
  </div>
  <div class="foot"><span>Demo · local test mode</span><span class="mono">dragoman</span></div>
`);

const brief9 = shell9(`
  <div class="brand">${mark}<div><div class="name">Dragoman</div><div class="sub">Operator console</div></div></div>
  <div style="flex:1; display:flex; flex-direction:column; justify-content:center">
    <div class="eyebrow">What you want · in English</div>
    <h1 style="font-size:64px; margin-top:14px">This is all<br>the agent needs.</h1>
    <p class="lede" style="margin-top:20px; font-size:24px">Tell the agent what you need, in plain English.</p>
    <div style="margin-top:28px; border:1px solid #2f3745; background:#12151c; border-radius:16px; padding:26px 28px">
      <div style="font-size:11px; letter-spacing:.16em; color:#7a8398; font-weight:600">INSTRUCTION</div>
      <div style="font-size:30px; line-height:1.45; margin-top:12px">${briefText}</div>
      <div style="height:1px; background:#262b36; margin:22px 0"></div>
      <div style="font-size:18px; color:#8b93a7">Calling <span style="color:#e8ebf2">Zahnarztpraxis Dr. Weber</span></div>
      <div style="font-size:16px; color:#8b93a7; margin-top:6px">German call · English transcript</div>
      <div style="font-size:15px; color:#7a8398; margin-top:12px">Example: a dentist appointment in Berlin. Salons, plumbers, hotels — same call.</div>
      <div style="margin-top:18px"><span class="chip" style="border-color:rgba(91,140,255,.45); color:#cfe0ff">Start call →</span></div>
    </div>
  </div>
  <div class="foot"><span>Demo · local test mode</span><span class="mono">dragoman</span></div>
`);

const brief45 = shell45(`
  <div class="brand">${mark}<div><div class="name">Dragoman</div><div class="sub">Operator console</div></div></div>
  <div style="flex:1; display:flex; flex-direction:column; justify-content:center">
    <div class="eyebrow">What you want · in English</div>
    <h1 style="font-size:66px; margin-top:16px">This is all<br>the agent needs.</h1>
    <p class="lede" style="margin-top:22px; font-size:25px">Tell the agent what you need, in plain English.</p>
    <div style="margin-top:30px; border:1px solid #2f3745; background:#12151c; border-radius:16px; padding:28px 30px">
      <div style="font-size:12px; letter-spacing:.16em; color:#7a8398; font-weight:600">INSTRUCTION</div>
      <div style="font-size:30px; line-height:1.45; margin-top:12px">${briefText}</div>
      <div style="height:1px; background:#262b36; margin:22px 0"></div>
      <div style="font-size:18px; color:#8b93a7">Calling <span style="color:#e8ebf2">Zahnarztpraxis Dr. Weber</span></div>
      <div style="font-size:16px; color:#8b93a7; margin-top:6px">German call · English transcript</div>
      <div style="font-size:15px; color:#7a8398; margin-top:12px">Example: a dentist appointment in Berlin. Salons, plumbers, hotels — same call.</div>
      <div style="margin-top:18px"><span class="chip" style="border-color:rgba(91,140,255,.45); color:#cfe0ff">Start call →</span></div>
    </div>
  </div>
  <div class="foot"><span>Demo · local test mode</span><span class="mono">dragoman</span></div>
`);

const hook45 = shell45(`
  <div class="brand">${mark}<div><div class="name">Dragoman</div><div class="sub">Operator console</div></div></div>
  <div style="flex:1; display:flex; flex-direction:column; justify-content:center">
    <div class="eyebrow">AI calls on your behalf</div>
    <h1 style="margin-top:22px">You don't<br>speak German.</h1>
    <h1 class="accent" style="margin-top:10px">The call still<br>happens.</h1>
    <p class="lede" style="margin-top:36px">Dragoman makes the call for you, in German, and translates every word live.</p>
  </div>
  <div style="margin-top:auto">
    <div class="chip"><span class="dot" style="background:#3ecf8e"></span>Demo · local test mode</div>
    <div class="foot" style="margin-top:20px"><span>German call · English transcript</span><span class="mono">dragoman</span></div>
  </div>
`);

const background45 = shell45(`
  <div class="brand">${mark}<div><div class="name">Dragoman</div><div class="sub">Operator console</div></div></div>
  <div style="flex:1; display:flex; flex-direction:column; justify-content:center">
    <div class="eyebrow">How it works</div>
    <h1 style="font-size:62px; margin-top:16px">The call runs<br><span class="accent">in the background.</span></h1>
    <p class="lede" style="margin-top:20px; font-size:24px">You are not on the line.</p>
    <div style="margin-top:38px; display:flex; flex-direction:column; gap:12px">
      <div style="border:1px solid rgba(91,140,255,.4); background:#12151c; border-radius:14px; padding:18px 22px">
        <div style="font-size:12px; letter-spacing:.15em; font-weight:700; color:#7ba3ff">AGENT · SPEAKS GERMAN</div>
        <div style="font-size:18px; color:#8b93a7; margin-top:4px">Calls the receptionist for you</div>
      </div>
      <div style="text-align:center; font-size:12px; letter-spacing:.14em; color:#7a8398">GERMAN AUDIO · PHONE LINE</div>
      <div style="border:1px solid rgba(62,207,142,.35); background:#12151c; border-radius:14px; padding:18px 22px">
        <div style="font-size:12px; letter-spacing:.15em; font-weight:700; color:#3ecf8e">RECEPTIONIST · GERMAN</div>
        <div style="font-size:18px; color:#8b93a7; margin-top:4px">The business, on the phone</div>
      </div>
      <div style="text-align:center; font-size:12px; letter-spacing:.14em; color:#7a8398">ENGLISH TRANSCRIPT · LIVE</div>
      <div style="border:1px solid rgba(229,181,103,.35); background:#12151c; border-radius:14px; padding:18px 22px">
        <div style="font-size:12px; letter-spacing:.15em; font-weight:700; color:#e5b567">YOU · WATCH AND STEER</div>
        <div style="font-size:18px; color:#8b93a7; margin-top:4px">Type or hold to speak — in English</div>
        <div style="font-size:14px; color:#7a8398; margin-top:4px">Only the agent hears you.</div>
      </div>
    </div>
  </div>
  <div class="foot"><span>Demo · local test mode</span><span class="mono">dragoman</span></div>
`);

const booked45 = shell45(`
  <div class="brand">${mark}<div><div class="name">Dragoman</div><div class="sub">Operator console</div></div></div>
  <div style="flex:1; display:flex; flex-direction:column; justify-content:center; align-items:flex-start">
    <div class="chip" style="align-self:flex-start; border-color:rgba(62,207,142,.45); color:#3ecf8e"><span class="dot" style="background:#3ecf8e"></span>Booked</div>
    <h1 style="margin-top:28px; font-size:92px">Mon 21 Dec<br><span class="accent">09:15</span></h1>
    <p class="lede" style="margin-top:28px">Teeth cleaning + check-up · 60 min<br>Zahnarztpraxis Dr. Weber</p>
    <p class="lede" style="margin-top:16px; font-size:20px">Recorded from the call, saved to the dashboard.</p>
  </div>
  <div class="foot"><span>Demo · scripted receptionist · local test mode</span><span class="mono">dragoman</span></div>
`);

const end45 = shell45(`
  <div class="brand">${mark}<div><div class="name">Dragoman</div><div class="sub">Operator console</div></div></div>
  <div style="flex:1; display:flex; flex-direction:column; justify-content:center">
    <div class="eyebrow">AI calls on your behalf</div>
    <h1 style="margin-top:18px">You steer<br>English.</h1>
    <h1 class="accent" style="margin-top:10px">It speaks<br>German.</h1>
    <p class="lede" style="margin-top:34px">Tell it what you need. Watch the transcript. Steer by voice.</p>
    <p class="lede" style="margin-top:12px; font-size:21px; color:#7a8398">This demo is a dental practice. The same call works for a salon, a plumber, a hotel.</p>
  </div>
  <div style="margin-top:auto">
    <div class="mono" style="font-size:22px">github.com/Faizan-E-Mustafa/dragoman</div>
    <div class="chip" style="margin-top:20px"><span class="dot" style="background:#3ecf8e"></span>Open source · LiveKit + Deepgram</div>
  </div>
`);

const base45 = `<!doctype html><html><head><meta charset="utf-8"><style>
  ${baseCss}
  html, body { width: 1080px; height: 1350px; }
  .abs { position: absolute; }
</style></head><body>
  <div class="abs" style="left:48px; top:40px">
    <div class="brand">${mark}<div><div class="name">Dragoman</div><div class="sub">Operator console</div></div></div>
  </div>
  <div class="abs" style="right:48px; top:42px"><div class="chip" style="padding:6px 12px; font-size:13px; border-color:rgba(62,207,142,.4)"><span class="dot" style="width:8px;height:8px;background:#3ecf8e"></span>German line · live</div></div>
  <div class="abs" style="left:48px; top:100px">
    <div class="eyebrow" style="font-size:13px">A call in the background</div>
    <div style="font-size:54px; font-weight:620; letter-spacing:-.03em; line-height:1.04; margin-top:10px">You watch. In English.</div>
  </div>
  <div class="abs" style="left:48px; top:188px; display:flex; gap:8px">
    <div class="chip" style="padding:6px 12px; font-size:14px; border-color:rgba(91,140,255,.4); color:#cfe0ff"><span class="dot" style="background:#7ba3ff"></span>Agent · German</div>
    <div class="chip" style="padding:6px 12px; font-size:14px; border-color:rgba(62,207,142,.35); color:#c9f0dd"><span class="dot" style="background:#3ecf8e"></span>Receptionist · German</div>
    <div class="chip" style="padding:6px 12px; font-size:14px; border-color:rgba(229,181,103,.35); color:#f2dfc0"><span class="dot" style="background:#e5b567"></span>You · English</div>
  </div>
  <div class="abs" style="left:48px; top:236px; font-size:11px; letter-spacing:.15em; color:#7a8398; font-weight:600">LIVE ENGLISH TRANSCRIPT</div>
  <div class="abs" style="left:48px; top:816px; font-size:11px; letter-spacing:.15em; color:#7a8398; font-weight:600">LIVE AUDIO · GERMAN LINE</div>
  <div class="abs" style="left:48px; bottom:26px; font-size:13px; color:#6f7889">Demo · scripted receptionist · local test mode</div>
  <div class="abs mono" style="right:48px; bottom:26px; font-size:13px; color:#6f7889">dragoman</div>
</body></html>`;

const hook16 = shell16(`
  <div>
    <div class="eyebrow">AI calls on your behalf</div>
    <h1 style="font-size:86px; margin-top:16px">You don't speak German.<br><span class="accent">The call still happens.</span></h1>
    <p class="lede" style="margin-top:24px">Dragoman makes the call for you, in German, and translates every word live.</p>
  </div>
  <div class="foot"><span>Demo · local test mode</span><span>German call · English transcript</span></div>
`);

const booked16 = shell16(`
  <div>
    <div class="chip" style="border-color:rgba(62,207,142,.45); color:#3ecf8e"><span class="dot" style="background:#3ecf8e"></span>Booked</div>
    <h1 style="font-size:96px; margin-top:26px">Mon 21 Dec <span class="accent">09:15</span></h1>
    <p class="lede" style="margin-top:26px">Teeth cleaning + check-up · 60 min · Zahnarztpraxis Dr. Weber</p>
    <p class="lede" style="margin-top:14px; font-size:20px">Recorded from the call, saved to the dashboard.</p>
  </div>
  <div class="foot"><span>Demo · local test mode</span><span class="mono">dragoman</span></div>
`);

const end16 = shell16(`
  <div>
    <div class="eyebrow">AI calls on your behalf</div>
    <h1 style="font-size:86px; margin-top:16px">You steer in English.<br><span class="accent">It speaks German.</span></h1>
    <p class="lede" style="margin-top:24px">Tell it what you need. Watch the transcript. Steer by voice.</p>
    <p class="lede" style="margin-top:12px; font-size:18px; color:#7a8398">This demo is a dental practice. The same call works for a salon, a plumber, a hotel.</p>
  </div>
  <div class="foot"><span class="mono">github.com/Faizan-E-Mustafa/dragoman</span><span class="chip" style="border-color:rgba(62,207,142,.4)"><span class="dot" style="background:#3ecf8e"></span>Open source · LiveKit + Deepgram</span></div>
`);

const base16 = `<!doctype html><html><head><meta charset="utf-8"><style>
  ${baseCss}
  html, body { width: 1920px; height: 1080px; }
  .abs { position: absolute; }
</style></head><body>
  <div class="abs" style="left:56px; top:50px; display:flex; align-items:center; gap:14px">
    <div class="brand">${mark}<div><div class="name">Dragoman</div><div class="sub">Operator console</div></div></div>
  </div>
  <div class="abs" style="right:56px; top:54px"><div class="chip" style="border-color:rgba(62,207,142,.4)"><span class="dot" style="background:#3ecf8e"></span>German line · live</div></div>
  <div class="abs" style="left:56px; top:106px">
    <div class="eyebrow" style="font-size:14px">A call in the background</div>
    <div style="font-size:62px; font-weight:620; letter-spacing:-.03em; line-height:1.06; margin-top:10px">You watch.<br>In English.</div>
  </div>
  <div class="abs" style="left:56px; top:300px; display:flex; flex-direction:column; gap:12px">
    <div class="chip" style="align-self:flex-start; font-size:18px; padding:10px 18px; border-color:rgba(91,140,255,.4); color:#cfe0ff"><span class="dot" style="background:#7ba3ff"></span>Agent · German</div>
    <div class="chip" style="align-self:flex-start; font-size:18px; padding:10px 18px; border-color:rgba(62,207,142,.35); color:#c9f0dd"><span class="dot" style="background:#3ecf8e"></span>Receptionist · German</div>
    <div class="chip" style="align-self:flex-start; font-size:18px; padding:10px 18px; border-color:rgba(229,181,103,.35); color:#f2dfc0"><span class="dot" style="background:#e5b567"></span>You · English</div>
  </div>
  <div class="abs" style="left:600px; top:88px; font-size:11px; letter-spacing:.16em; color:#7a8398; font-weight:600">LIVE ENGLISH TRANSCRIPT</div>
  <div class="abs" style="left:600px; top:748px; font-size:11px; letter-spacing:.16em; color:#7a8398; font-weight:600">LIVE AUDIO · GERMAN LINE</div>
  <div class="abs" style="left:56px; bottom:34px; font-size:14px; color:#6f7889">Demo · scripted receptionist · local test mode</div>
  <div class="abs" style="right:56px; bottom:34px; font-size:14px; color:#6f7889" class="mono">dragoman</div>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
for (const [name, html, w, h] of [
  ['background', background, 1920, 1080],
  ['hook-9x16', vertHook, 1080, 1920],
  ['intro-9x16', vertIntro, 1080, 1920],
  ['booked-9x16', vertBooked, 1080, 1920],
  ['end-9x16', vertEnd, 1080, 1920],
  ['base-9x16', transparentBaseNoFrame, 1080, 1920],
  ['hook-4x5', hook45, 1080, 1350],
  ['brief-4x5', brief45, 1080, 1350],
  ['background-4x5', background45, 1080, 1350],
  ['booked-4x5', booked45, 1080, 1350],
  ['end-4x5', end45, 1080, 1350],
  ['base-4x5', base45, 1080, 1350],
  ['brief-16x9', brief16, 1920, 1080],
  ['brief-9x16', brief9, 1080, 1920],
  ['hook-16x9', hook16, 1920, 1080],
  ['booked-16x9', booked16, 1920, 1080],
  ['end-16x9', end16, 1920, 1080],
  ['base-16x9', base16, 1920, 1080],
]) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(220);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  console.log(path.join(OUT, `${name}.png`));
}
await browser.close();
