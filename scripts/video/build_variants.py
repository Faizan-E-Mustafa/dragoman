"""Two cuts of the same demo, differing only in frame and layout.

  video/dragoman-linkedin-v2.mp4       1920x1080, ~86 s
  video/dragoman-telephony-9x16.mp4    1080x1920, ~86 s

Both reuse the real captured call in video/out/ui.webm and the recorded agent /
callee audio. The dashboard's local-test badge stays visible in the widescreen
cut; the vertical cut crops to the transcript and labels the demo in the footer.
"""

from __future__ import annotations

import json
import re
import shlex
import subprocess
from pathlib import Path


def run(cmd: list[str]) -> None:
    print("$", " ".join(shlex.quote(c) for c in cmd)[:240], "...")
    subprocess.run(cmd, check=True)


def duration(path: Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "csv=p=0", str(path)],
        capture_output=True, text=True, check=True,
    )
    return float(out.stdout.strip())


def _ts(seconds: float) -> str:
    cs = int(round(seconds * 100))
    h, cs = divmod(cs, 360000)
    m, cs = divmod(cs, 6000)
    s, cs = divmod(cs, 100)
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "video" / "out"
CARDS = OUT / "cards-v2"
FONTS = OUT / "fonts"
MANIFEST = json.loads((ROOT / "video" / "audio" / "manifest.json").read_text())
SESSION = json.loads((OUT / "session.json").read_text())
META = json.loads((OUT / "observer" / "meta.json").read_text())

T0 = SESSION["videoStartWall"] / 1000.0
TRACKS = {t["kind"]: t for t in META["tracks"]}
AGENT = (ROOT / TRACKS["agent"]["file"], TRACKS["agent"]["start_wall"] - T0)
CALLEE = (ROOT / TRACKS["callee"]["file"], TRACKS["callee"]["start_wall"] - T0)
SRC_TOTAL = 95.4

# ASS colours are BGR.
SPEAKERS = {
    "AGENT": ("AGENT · GERMAN", "FFA37B"),
    "CALLEE": ("RECEPTIONIST · GERMAN", "8ECF3E"),
    "OPERATOR": ("YOU · ENGLISH", "67B5E5"),
    "NARRATOR": ("NARRATOR", "A7938B"),
}

# ---- shared call ----------------------------------------------------------

# ---- vertical --------------------------------------------------------------

# Complete turns, cut at sentence boundaries. The old plan was written against
# an earlier capture and sliced every turn in half.
S3 = [
    (15.1, 30.0),   # agent: greeting, request, availability question
    (34.2, 42.4),   # receptionist: offer
    (43.3, 53.7),   # agent: reads the slot back
    (53.7, 58.3),   # pause for the operator instruction
    (67.5, 73.1),   # agent: acknowledges, asks the check-up question
    (77.6, 84.5),   # receptionist: answers
    (89.2, 92.6),   # agent: goodbye
]

# Times are relative to the start of the call (S3).
C3 = [
    (0.15, 6.05, "AGENT", "Good day. I'm an AI assistant\\Ncalling on behalf of Mustafa."),
    (6.20, 12.20, "AGENT", "He'd like a dental cleaning next week,\\Npreferably in the morning."),
    (12.40, 14.45, "AGENT", "Do you have any availability?"),
    (15.05, 17.90, "CALLEE", "Dr. Weber's dental office, good morning."),
    (18.00, 22.60, "CALLEE", "Yes, I have an opening:\\NMonday the 21st, at 9:15."),
    (23.45, 24.90, "AGENT", "That works very well."),
    (25.20, 31.50, "AGENT", "Monday, 21 December at 9:15\\Nis perfect for Mustafa."),
    (31.50, 33.40, "AGENT", "Can we book that appointment?"),
    (33.80, 37.60, "OPERATOR", "Before you confirm, ask whether\\Nthe cleaning includes a check-up.\\N{\\fs20\\c&HA7938B&}(Only the agent hears this.)"),
    (38.30, 39.95, "AGENT", "That sounds good, thank you."),
    (40.25, 43.60, "AGENT", "Does the dental cleaning also\\Ninclude a check-up?"),
    (44.10, 46.55, "CALLEE", "Yes, the check-up is included\\Nin the price."),
    (46.60, 50.40, "CALLEE", "Monday at 9:15 works —\\Nplease book it."),
    (50.75, 53.90, "AGENT", "Thank you for the confirmation.\\NGoodbye."),
]


def cut_plan(segments: list[tuple[float, float]]):
    starts, cursor = [], 0.0
    for a, b in segments:
        starts.append(cursor)
        cursor += b - a
    return starts, cursor


def ass_header(width: int, height: int, font: int, margin_v: int,
               margin_lr: int) -> str:
    pad = 7 if width > 1200 else 12
    return f"""[Script Info]
ScriptType: v4.00+
PlayResX: {width}
PlayResY: {height}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Caption,Inter,{font},&H00FFFFFF,&H00FFFFFF,&H90000000,&H70000000,0,0,0,0,100,100,0,0,3,{pad},0,2,{margin_lr},{margin_lr},{margin_v},1
Style: Overlay,Inter,20,&H00FFFFFF,&H00FFFFFF,&H99000000,&H99000000,0,0,0,0,100,100,0,0,1,3,1,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""


def caption_text(speaker: str, text: str, label_size: int) -> str:
    label, colour = SPEAKERS[speaker]
    return (
        f"{{\\fs{label_size}\\b1\\c&H{colour}&\\fsp2}}{label}{{\\r}}\\N{text}"
    )


def build_ass(path: Path, captions, width, height, font, margin_v, label_size,
              legend: str | None = None, legend_time: tuple[float, float] | None = None,
              banner=None, banner_pos=(56, 340), banner_label=13,
              banner_name=32) -> list[tuple[float, float, str, str]]:
    lines = []
    for start, end, speaker, text in captions:
        lines.append(
            f"Dialogue: 0,{_ts(start)},{_ts(end)},Caption,,0,0,0,,"
            f"{caption_text(speaker, text, label_size)}"
        )
    if legend and legend_time:
        a, b = legend_time
        lines.append(f"Dialogue: 0,{_ts(a)},{_ts(b)},Overlay,,0,0,0,,{legend}")
    if banner:
        for start, end, speaker in banner:
            _, colour = SPEAKERS[speaker]
            x, y = banner_pos
            text = (
                f"{{\\an7\\pos({x},{y})\\fad(120,120)\\fs{banner_label}\\b1\\c&H7A8398&}}"
                "NOW SPEAKING{\\r}\\N{\\fs" + str(banner_name) + "\\b1\\c&H" + colour + "&}● "
                + SPEAKERS[speaker][0]
            )
            lines.append(
                f"Dialogue: 0,{_ts(start)},{_ts(end)},Overlay,,0,0,0,,{text}"
            )
    path.write_text(ass_header(width, height, font, margin_v, 120 if width > 1200 else 40)
                    + "\n".join(lines) + "\n")
    return captions


def call_audio(segments, extras, out_path: Path) -> float:
    """Cut the recorded call bed and mix narration / instruction at UI times."""
    starts, total = cut_plan(segments)
    asplit = (f"asplit={len(segments)}"
              + "".join(f"[c{i}]" for i in range(len(segments))))
    cuts = "".join(
        f"[c{i}]atrim=start={a}:end={b},asetpts=PTS-STARTPTS[ac{i}];"
        for i, (a, b) in enumerate(segments)
    )
    labels = "".join(f"[ac{i}]" for i in range(len(segments)))
    extra_filters, extra_labels = "", ""
    for idx, (file, start, gain) in enumerate(extras, start=2):
        extra_filters += (
            f"[{idx}:a]aresample=48000,aformat=channel_layouts=stereo,"
            f"volume={gain},adelay={int(start * 1000)}:all=1,"
            f"apad=whole_dur={total},atrim=0:{total}[e{idx}];"
        )
        extra_labels += f"[e{idx}]"
    filt = (
        f"[0:a]aresample=48000,aformat=channel_layouts=stereo,"
        f"adelay={int(AGENT[1] * 1000)}:all=1,apad=whole_dur={SRC_TOTAL},"
        f"atrim=0:{SRC_TOTAL},asetpts=PTS-STARTPTS[ag];"
        f"[1:a]aresample=48000,aformat=channel_layouts=stereo,"
        f"adelay={int(CALLEE[1] * 1000)}:all=1,apad=whole_dur={SRC_TOTAL},"
        f"atrim=0:{SRC_TOTAL},asetpts=PTS-STARTPTS[ca];"
        f"[ag][ca]amix=inputs=2:normalize=0,{asplit};{cuts}"
        f"{labels}concat=n={len(segments)}:v=0:a=1[bed];"
        f"{extra_filters}"
        f"[bed]{extra_labels}amix=inputs={1 + len(extras)}:normalize=0,"
        f"alimiter=limit=0.95[out]"
    )
    cmd = ["ffmpeg", "-y", "-i", str(AGENT[0]), "-i", str(CALLEE[0])]
    for file, _, _ in extras:
        cmd += ["-i", str(ROOT / file if not Path(file).is_absolute() else file)]
    cmd += ["-filter_complex", filt, "-map", "[out]", "-ar", "48000", "-ac", "2",
            str(out_path)]
    run(cmd)
    return total


def cut_video(segments, out_path: Path, crop: tuple[int, int, int, int] | None,
              size: tuple[int, int]) -> None:
    split = (f"[0:v]fps=30,split={len(segments)}"
             + "".join(f"[v{i}]" for i in range(len(segments))))
    cuts, labels = "", ""
    for i, (a, b) in enumerate(segments):
        transform = ""
        if crop:
            x, y, w, h = crop
            transform = f"crop={w}:{h}:{x}:{y},"
        cuts += (
            f"[v{i}]trim=start={a}:end={b},setpts=PTS-STARTPTS,"
            f"{transform}scale={size[0]}:{size[1]}:flags=lanczos,"
            f"setsar=1[vc{i}];"
        )
        labels += f"[vc{i}]"
    filt = f"{split};{cuts}{labels}concat=n={len(segments)}:v=1:a=0,format=yuv420p[v]"
    run(["ffmpeg", "-y", "-i", str(OUT / "ui.webm"), "-filter_complex", filt,
         "-map", "[v]", "-an", "-r", "30", "-c:v", "libx264", "-preset", "fast",
         "-crf", "16", "-pix_fmt", "yuv420p", str(out_path)])


def card_clip(image: Path, voice: str, seconds: float, out_path: Path,
              size: tuple[int, int], fade_out: bool = False,
              ass: Path | None = None, fade_in: float = 0.0) -> None:
    vf = f"scale={size[0]}:{size[1]},format=yuv420p"
    if fade_in:
        vf += f",fade=t=in:st=0:d={fade_in}"
    if fade_out:
        vf += f",fade=t=out:st={seconds - 0.45}:d=0.45"
    if ass is not None:
        vf += f",ass={ass}:fontsdir={FONTS}"
    af = (f"[1:a]aresample=48000,aformat=channel_layouts=stereo,"
          f"adelay=200:all=1,apad=whole_dur={seconds},atrim=0:{seconds}[a]")
    run(["ffmpeg", "-y", "-loop", "1", "-framerate", "30", "-t", f"{seconds}",
         "-i", str(image), "-i", str(ROOT / MANIFEST[voice]["file"]),
         "-filter_complex", f"[0:v]{vf}[v];{af}",
         "-map", "[v]", "-map", "[a]", "-t", f"{seconds}", "-r", "30",
         "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-b:a", "192k", "-ar", "48000", str(out_path)])


def still_clip(src: Path, at: float, crop: tuple[int, int, int, int],
               size: tuple[int, int], seconds: float, out: Path) -> None:
    """Freeze one frame of the real dashboard for a turn the panel lags."""
    png = out.with_suffix(".png")
    x, y, w, h = crop
    run(["ffmpeg", "-y", "-ss", str(at), "-i", str(src), "-frames:v", "1",
         "-vf", f"crop={w}:{h}:{x}:{y},scale={size[0]}:{size[1]}:flags=lanczos",
         "-frames:v", "1", str(png)])
    run(["ffmpeg", "-y", "-loop", "1", "-framerate", "30", "-t", f"{seconds}",
         "-i", str(png), "-vf", "format=yuv420p", "-r", "30",
         "-c:v", "libx264", "-preset", "fast", "-crf", "16",
         "-pix_fmt", "yuv420p", str(out)])


def concat_video(parts: list[Path], out: Path) -> None:
    listing = OUT / f"{out.stem}-concat.txt"
    listing.write_text("\n".join(f"file '{p}'" for p in parts) + "\n")
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(listing),
         "-c:v", "libx264", "-preset", "fast", "-crf", "16",
         "-pix_fmt", "yuv420p", "-r", "30", str(out)])


def call_crop(crop: tuple[int, int, int, int], size: tuple[int, int],
              intro_s: float, goodbye_s: float, tag: str) -> Path:
    """Real transcript panel, with stills while the app is still finalising."""
    live = OUT / f"{tag}-live.mp4"
    cut_video([(43.6, 51.8), (55.6, 66.0), (66.4, 71.0), (73.8, 79.4),
               (85.8, 92.7)], live, crop, size)
    intro = OUT / f"{tag}-intro.mp4"
    still_clip(OUT / "ui.webm", 34.5, crop, size, intro_s, intro)
    bye = OUT / f"{tag}-bye.mp4"
    still_clip(OUT / "ui.webm", 93.5, crop, size, goodbye_s, bye)
    out = OUT / f"{tag}-crop.mp4"
    concat_video([intro, live, bye], out)
    return out


def mux_call(video: Path, audio: Path, ass: Path, out: Path) -> None:
    run(["ffmpeg", "-y", "-i", str(video), "-i", str(audio),
         "-vf", f"ass={ass}:fontsdir={FONTS}",
         "-map", "0:v", "-map", "1:a", "-r", "30",
         "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-shortest", str(out)])


def concat(parts: list[Path], out: Path) -> None:
    listing = OUT / f"{out.stem}-concat.txt"
    listing.write_text("\n".join(f"file '{p}'" for p in parts) + "\n")
    raw = OUT / f"{out.stem}-raw.mp4"
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(listing),
         "-c", "copy", str(raw)])
    run(["ffmpeg", "-y", "-i", str(raw), "-c:v", "copy",
         "-af", "loudnorm=I=-14:TP=-1.5:LRA=9,aresample=48000",
         "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
         "-movflags", "+faststart", str(out)])


def srt(path: Path, captions, offset: float) -> None:
    events = []
    for s, e, speaker, text in captions:
        plain = re.sub(r"\{[^}]*\}", "", text).replace(chr(92) + "N", chr(10))
        events.append((s + offset, e + offset, f"{SPEAKERS[speaker][0]}\n{plain}"))
    blocks = []
    for i, (a, b, text) in enumerate(events, 1):
        ms1 = int(round(a * 1000))
        ms2 = int(round(b * 1000))
        def stamp(ms):
            h, ms = divmod(ms, 3_600_000)
            m, ms = divmod(ms, 60_000)
            s, ms = divmod(ms, 1000)
            return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"
        blocks.append(f"{i}\n{stamp(ms1)} --> {stamp(ms2)}\n{text}\n")
    path.write_text("\n".join(blocks) + "\n")


def build_widescreen() -> None:
    starts, total = cut_plan(S3)
    print(f"widescreen call {total:.1f}s")
    audio = OUT / "v2-call.wav"
    call_audio(S3, [(MANIFEST["i1"]["file"], starts[3] + 0.3, 1.0)], audio)

    banner = [
        (starts[0], starts[1], "AGENT"),
        (starts[1], starts[2], "CALLEE"),
        (starts[2], starts[3], "AGENT"),
        (starts[3], starts[4], "OPERATOR"),
        (starts[4], starts[5], "AGENT"),
        (starts[5], starts[6], "CALLEE"),
        (starts[6], total, "AGENT"),
    ]
    ass = OUT / "v2-captions.ass"
    build_ass(ass, C3, 1920, 1080, 34, 80, 20, banner=banner,
              banner_pos=(56, 480), banner_label=14, banner_name=36)

    crop = call_crop((250, 290, 1100, 550), (1260, 630), 14.9, 3.4, "v2")

    wave = OUT / "v2-wave.mp4"
    run(["ffmpeg", "-y", "-i", str(audio), "-filter_complex",
         "[0:a]showwaves=s=1260x70:mode=cline:rate=30:"
         "colors=0x5b8cff|0x3ecf8e,format=yuv420p[v]",
         "-map", "[v]", "-t", f"{total}", "-r", "30",
         "-c:v", "libx264", "-preset", "fast", "-crf", "20", str(wave)])

    call_video = OUT / "v2-call.mp4"
    run(["ffmpeg", "-y", "-loop", "1", "-framerate", "30", "-t", f"{total}",
         "-i", str(CARDS / "base-16x9.png"), "-i", str(crop), "-i", str(wave),
         "-filter_complex",
         "[0:v][1:v]overlay=600:120:shortest=1,"
         "drawbox=x=600:y=120:w=1260:h=630:color=0x2a3040@1:t=2,"
         "format=rgb24[bg];"
         "[2:v]format=rgb24,colorkey=black:0.10:0.0,format=rgba[w];"
         "[bg][w]overlay=600:770:shortest=1[v]",
         "-map", "[v]", "-t", f"{total}", "-r", "30",
         "-c:v", "libx264", "-preset", "fast", "-crf", "16",
         "-pix_fmt", "yuv420p", str(call_video)])

    call_final = OUT / "v2-call-final.mp4"
    mux_call(call_video, audio, ass, call_final)

    hook = OUT / "v2-hook.mp4"
    brief = OUT / "v2-brief.mp4"
    bg = OUT / "v2-bg.mp4"
    steer = OUT / "v2-steer.mp4"
    booked = OUT / "v2-booked.mp4"
    end = OUT / "v2-end.mp4"
    card_clip(CARDS / "hook-16x9.png", "n1", 4.0, hook, (1920, 1080), fade_in=0.4)
    card_clip(CARDS / "brief-16x9.png", "n2", 7.4, brief, (1920, 1080))
    card_clip(CARDS / "background.png", "n7", 5.8, bg, (1920, 1080))
    card_clip(CARDS / "steer-16x9.png", "n9", 6.0, steer, (1920, 1080))
    card_clip(CARDS / "booked-16x9.png", "n5", 4.0, booked, (1920, 1080))
    card_clip(CARDS / "end-16x9.png", "n6", 4.2, end, (1920, 1080), fade_out=True)

    final = ROOT / "video" / "dragoman-linkedin-v2.mp4"
    concat([hook, brief, bg, steer, call_final, booked, end], final)

    offset = 4.0 + 7.4 + 5.8 + 6.0
    events = [
        (0.2, 3.8, "NARRATOR", "You need to book a dentist in Berlin, and you don't speak German."),
        (4.1, 11.2, "NARRATOR", "So Dragoman makes the call for you. Any business. The brief is simply what you want, in English."),
        (11.5, 17.0, "NARRATOR", "The call happens in the background. You watch the English transcript, and steer."),
        (17.3, 22.6, "NARRATOR", "The agent runs the call on its own. You hear it in English and can step in when needed."),
        *[(s + offset, e + offset, sp, t) for s, e, sp, t in C3],
        (offset + total + 0.2, offset + total + 3.60, "NARRATOR",
         "It confirms the time,\\Nand saves the booking to your dashboard."),
        (offset + total + 4.2, offset + total + 7.90, "NARRATOR",
         "Dragoman. You write English. It speaks German."),
    ]
    srt(ROOT / "video" / "dragoman-linkedin-v2.srt", events, 0.0)
    print(f"WIDESCREEN {final} {duration(final):.2f}s")


def build_vertical() -> None:
    starts, total = cut_plan(S3)
    print(f"vertical call {total:.1f}s")
    audio = OUT / "v3-call.wav"
    call_audio(S3, [(MANIFEST["i1"]["file"], starts[3] + 0.3, 1.0)], audio)

    banner = [
        (starts[0], starts[1], "AGENT"),
        (starts[1], starts[2], "CALLEE"),
        (starts[2], starts[3], "AGENT"),
        (starts[3], starts[4], "OPERATOR"),
        (starts[4], starts[5], "AGENT"),
        (starts[5], starts[6], "CALLEE"),
        (starts[6], total, "AGENT"),
    ]
    ass = OUT / "v3-captions.ass"
    build_ass(ass, C3, 1080, 1920, 42, 250, 23, banner=banner,
              banner_pos=(56, 340), banner_label=13, banner_name=32)

    crop = call_crop((250, 290, 1100, 550), (1080, 540), 14.9, 3.4, "v3")

    wave = OUT / "v3-wave.mp4"
    run(["ffmpeg", "-y", "-i", str(audio), "-filter_complex",
         "[0:a]showwaves=s=1040x180:mode=cline:rate=30:"
         "colors=0x5b8cff|0x3ecf8e,format=yuv420p[v]",
         "-map", "[v]", "-t", f"{total}", "-r", "30",
         "-c:v", "libx264", "-preset", "fast", "-crf", "20", str(wave)])

    call_video = OUT / "v3-call.mp4"
    run(["ffmpeg", "-y", "-loop", "1", "-framerate", "30", "-t", f"{total}",
         "-i", str(CARDS / "base-9x16.png"), "-i", str(crop), "-i", str(wave),
         "-filter_complex",
         f"[0:v][1:v]overlay=0:530:shortest=1,"
         f"drawbox=x=0:y=530:w=1080:h=540:color=0x2a3040@1:t=2,"
         f"format=rgb24[bg];"
         f"[2:v]format=rgb24,colorkey=black:0.10:0.0,format=rgba[w];"
         f"[bg][w]overlay=20:1150:shortest=1[v]",
         "-map", "[v]", "-t", f"{total}", "-r", "30",
         "-c:v", "libx264", "-preset", "fast", "-crf", "16",
         "-pix_fmt", "yuv420p", str(call_video)])

    call_final = OUT / "v3-call-final.mp4"
    mux_call(call_video, audio, OUT / "v3-captions.ass", call_final)

    hook = OUT / "v3-hook.mp4"
    brief = OUT / "v3-brief.mp4"
    intro = OUT / "v3-intro.mp4"
    steer = OUT / "v3-steer.mp4"
    booked = OUT / "v3-booked.mp4"
    end = OUT / "v3-end.mp4"
    card_clip(CARDS / "hook-9x16.png", "n1", 4.0, hook, (1080, 1920), fade_in=0.4)
    card_clip(CARDS / "brief-9x16.png", "n2", 7.4, brief, (1080, 1920))
    card_clip(CARDS / "intro-9x16.png", "n7", 5.8, intro, (1080, 1920))
    card_clip(CARDS / "steer-9x16.png", "n9", 6.0, steer, (1080, 1920))
    card_clip(CARDS / "booked-9x16.png", "n5", 4.0, booked, (1080, 1920))
    card_clip(CARDS / "end-9x16.png", "n6", 4.2, end, (1080, 1920), fade_out=True)

    final = ROOT / "video" / "dragoman-telephony-9x16.mp4"
    concat([hook, brief, intro, steer, call_final, booked, end], final)

    offset = 4.0 + 7.4 + 5.8 + 6.0
    events = [
        (0.2, 3.8, "NARRATOR", "You need to book a dentist in Berlin, and you don't speak German."),
        (4.1, 11.2, "NARRATOR", "So Dragoman makes the call for you. Any business. The brief is simply what you want, in English."),
        (11.5, 17.0, "NARRATOR", "The call happens in the background. You watch the English transcript, and steer."),
        (17.3, 22.6, "NARRATOR", "The agent runs the call on its own. You hear it in English and can step in when needed."),
        *[(s + offset, e + offset, sp, t) for s, e, sp, t in C3],
        (offset + total + 0.2, offset + total + 3.60, "NARRATOR",
         "It confirms the time,\\Nand saves the booking to your dashboard."),
        (offset + total + 4.2, offset + total + 7.90, "NARRATOR",
         "Dragoman. You write English. It speaks German."),
    ]
    srt(ROOT / "video" / "dragoman-telephony-9x16.srt", events, 0.0)
    print(f"VERTICAL {final} {duration(final):.2f}s")


def build_srts() -> None:
    # Both build_* functions write their own SRTs; kept as a convenience hook.
    return


if __name__ == "__main__":
    build_widescreen()
    build_vertical()
