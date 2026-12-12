#!/usr/bin/env python3
"""Generate per-scene TTS with edge-tts (fr-FR-DeniseNeural), then assemble
voix.mp3 + sous-titres.srt with controlled gaps (for title/section cards).
Writes timeline.json with the exact start/end of each narration block."""
import json, re, subprocess, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
TTS = ROOT / "build" / "tts"
TTS.mkdir(parents=True, exist_ok=True)
VOICE = "fr-FR-DeniseNeural"

paras = [p.strip() for p in (ROOT / "script.txt").read_text(encoding="utf-8").split("\n\n") if p.strip()]
ids = ["intro", "overview", "analytics", "collecte", "history", "rapport", "quai",
       "clients", "profils", "settings", "recap", "cta"]
assert len(paras) == len(ids), (len(paras), len(ids))

# silence BEFORE each block (title card / section cards are shown in the gaps)
GAP_BEFORE = {"intro": 5.0, "overview": 0.8, "recap": 1.0, "cta": 0.8}
SECTION_GAP = 2.4  # section title card before each feature
TAIL = 4.0         # end card after last words

def dur(p):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                                          "-of", "csv=p=0", str(p)]).decode().strip())

def srt_ts(t):
    ms = int(round(t * 1000)); h, ms = divmod(ms, 3600000); m, ms = divmod(ms, 60000); s, ms = divmod(ms, 1000)
    return f"{h:02}:{m:02}:{s:02},{ms:03}"

def parse_srt(text):
    out = []
    for blk in re.split(r"\n\s*\n", text.strip()):
        lines = blk.strip().splitlines()
        if len(lines) < 3: continue
        a, b = lines[1].split(" --> ")
        f = lambda x: (lambda h, m, s: int(h) * 3600 + int(m) * 60 + float(s.replace(",", ".")))(*x.strip().split(":"))
        out.append((f(a), f(b), " ".join(lines[2:])))
    return out

timeline, cues, t, concat = [], [], 0.0, []
for i, (sid, text) in enumerate(zip(ids, paras)):
    mp3, srt = TTS / f"{i:02}-{sid}.mp3", TTS / f"{i:02}-{sid}.srt"
    if not mp3.exists():
        subprocess.check_call(["edge-tts", "-v", VOICE, "--rate", "+0%", "-t", text,
                               "--write-media", str(mp3), "--write-subtitles", str(srt)])
    wav = mp3.with_suffix(".wav")
    subprocess.check_call(["ffmpeg", "-y", "-loglevel", "error", "-i", str(mp3), "-ar", "48000", "-ac", "1",
                           "-c:a", "pcm_s16le", str(wav)])
    gap = GAP_BEFORE.get(sid, SECTION_GAP)
    sil = TTS / f"sil-{gap:.2f}.wav"
    if not sil.exists():
        subprocess.check_call(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i",
                               "anullsrc=r=48000:cl=mono", "-t", f"{gap}", "-c:a", "pcm_s16le", str(sil)])
    concat += [sil, wav]
    t += gap
    d = dur(wav)
    timeline.append({"id": sid, "start": round(t, 3), "end": round(t + d, 3), "gap_before": gap, "text": text})
    for a, b, c in parse_srt(srt.read_text(encoding="utf-8")):
        cues.append((t + a, t + b, c))
    t += d

tail = TTS / f"sil-{TAIL:.2f}.wav"
subprocess.check_call(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i",
                       "anullsrc=r=48000:cl=mono", "-t", f"{TAIL}", "-c:a", "pcm_s16le", str(tail)])
concat.append(tail)
total = t + TAIL

lst = TTS / "concat.txt"
lst.write_text("".join(f"file '{p}'\n" for p in concat))
subprocess.check_call(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(lst),
                       "-ar", "48000", "-ac", "1", "-c:a", "libmp3lame", "-b:a", "192k", str(ROOT / "voix.mp3")])

# Split edge-tts sentence cues into short captions (<= ~70 chars), timing proportional to length
MAXC = 70
merged = []
for a, b, c in cues:
    words, chunks, cur = c.split(), [], ""
    for w in words:
        if cur and len(cur) + 1 + len(w) > MAXC:
            chunks.append(cur); cur = w
        else:
            cur = (cur + " " + w).strip()
        if re.search(r"[,:;]$", w) and len(cur) > MAXC * 0.55:
            chunks.append(cur); cur = ""
    if cur: chunks.append(cur)
    # avoid tiny trailing chunk
    if len(chunks) > 1 and len(chunks[-1]) < 18:
        tail_c = chunks.pop(); chunks[-1] += " " + tail_c
    total_c = sum(len(x) for x in chunks); t0 = a
    for x in chunks:
        t1 = t0 + (b - a) * len(x) / total_c
        merged.append((t0, t1, x)); t0 = t1
# no overlaps
merged = [(a, min(b, merged[i + 1][0]) if i + 1 < len(merged) else b, c) for i, (a, b, c) in enumerate(merged)]
(ROOT / "sous-titres.srt").write_text(
    "\n".join(f"{i}\n{srt_ts(a)} --> {srt_ts(b)}\n{c}\n" for i, (a, b, c) in enumerate(merged, 1)), encoding="utf-8")

json.dump({"total": round(total, 3), "blocks": timeline,
           "cues": [{"start": round(a, 3), "end": round(b, 3), "text": c} for a, b, c in merged]},
          open(ROOT / "build" / "timeline.json", "w"), ensure_ascii=False, indent=1)
print(f"total {total:.2f}s")
for b in timeline: print(f"{b['id']:10} {b['start']:7.2f} -> {b['end']:7.2f}  ({b['end']-b['start']:.1f}s)")
