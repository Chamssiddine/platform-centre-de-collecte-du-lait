#!/usr/bin/env python3
"""Generate FR & AR per-scene TTS with edge-tts, then assemble 4 audio/subtitle/timeline sets:
  - fr-long (also copied to voix.mp3 & sous-titres.srt)
  - fr-short (Title + Intro + Overview + Recap + CTA)
  - ar-long
  - ar-short
"""
import json, re, shutil, subprocess, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
IDS = ["intro", "overview", "analytics", "collecte", "history", "rapport", "quai",
       "clients", "profils", "settings", "recap", "cta"]
SHORT_IDS = ["intro", "overview", "recap", "cta"]

GAP_BEFORE_LONG = {"intro": 5.0, "overview": 0.8, "recap": 1.0, "cta": 0.8}
GAP_BEFORE_SHORT = {"intro": 4.5, "overview": 0.8, "recap": 0.8, "cta": 0.8}
SECTION_GAP = 2.4
TAIL = 4.0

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

def make_silence(tts_dir, gap):
    sil = tts_dir / f"sil-{gap:.2f}.wav"
    if not sil.exists():
        subprocess.check_call(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i",
                               "anullsrc=r=48000:cl=mono", "-t", f"{gap}", "-c:a", "pcm_s16le", str(sil)])
    return sil

def split_captions(cues, max_chars=70):
    merged = []
    for a, b, c in cues:
        words, chunks, cur = c.split(), [], ""
        for w in words:
            if cur and len(cur) + 1 + len(w) > max_chars:
                chunks.append(cur); cur = w
            else:
                cur = (cur + " " + w).strip()
            if re.search(r"[,:;،؛]$", w) and len(cur) > max_chars * 0.55:
                chunks.append(cur); cur = ""
        if cur: chunks.append(cur)
        if len(chunks) > 1 and len(chunks[-1]) < 16:
            tail_c = chunks.pop()
            chunks[-1] += " " + tail_c
        total_c = max(1, sum(len(x) for x in chunks))
        t0 = a
        for x in chunks:
            t1 = t0 + (b - a) * len(x) / total_c
            merged.append((t0, t1, x)); t0 = t1
    return [(a, min(b, merged[i + 1][0]) if i + 1 < len(merged) else b, c) for i, (a, b, c) in enumerate(merged)]

def build_lang(lang, script_file, voice, max_chars=70):
    tts_dir = ROOT / "build" / f"tts_{lang}"
    tts_dir.mkdir(parents=True, exist_ok=True)
    paras = [p.strip() for p in (ROOT / script_file).read_text(encoding="utf-8").split("\n\n") if p.strip()]
    assert len(paras) == len(IDS), (lang, len(paras), len(IDS))

    # Generate per-block WAV + SRT (cache by text hash so edits regenerate cleanly)
    items = {}
    for i, (sid, text) in enumerate(zip(IDS, paras)):
        mp3 = tts_dir / f"{i:02}-{sid}.mp3"
        wav = tts_dir / f"{i:02}-{sid}.wav"
        srt = tts_dir / f"{i:02}-{sid}.srt"
        txt_cache = tts_dir / f"{i:02}-{sid}.txt"
        need = not (wav.exists() and srt.exists() and txt_cache.exists() and txt_cache.read_text(encoding="utf-8") == text)
        if need:
            subprocess.check_call(["edge-tts", "-v", voice, "--rate", "+0%", "-t", text,
                                   "--write-media", str(mp3), "--write-subtitles", str(srt)])
            subprocess.check_call(["ffmpeg", "-y", "-loglevel", "error", "-i", str(mp3),
                                   "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", str(wav)])
            txt_cache.write_text(text, encoding="utf-8")
        items[sid] = (wav, srt, dur(wav), text)

    for variant, seq, gaps in [("long", IDS, GAP_BEFORE_LONG), ("short", SHORT_IDS, GAP_BEFORE_SHORT)]:
        timeline, cues, t, concat = [], [], 0.0, []
        for sid in seq:
            wav, srt, d, text = items[sid]
            gap = gaps.get(sid, SECTION_GAP)
            concat += [make_silence(tts_dir, gap), wav]
            t += gap
            timeline.append({"id": sid, "start": round(t, 3), "end": round(t + d, 3), "gap_before": gap, "text": text})
            for a, b, c in parse_srt(srt.read_text(encoding="utf-8")):
                cues.append((t + a, t + b, c))
            t += d

        concat.append(make_silence(tts_dir, TAIL))
        total = t + TAIL

        lst = tts_dir / f"concat-{variant}.txt"
        lst.write_text("".join(f"file '{p}'\n" for p in concat))
        out_mp3 = ROOT / f"voix-{lang}-{variant}.mp3"
        out_srt = ROOT / f"sous-titres-{lang}-{variant}.srt"
        out_json = ROOT / "build" / f"timeline-{lang}-{variant}.json"

        subprocess.check_call(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(lst),
                               "-ar", "48000", "-ac", "1", "-c:a", "libmp3lame", "-b:a", "192k", str(out_mp3)])
        merged = split_captions(cues, max_chars=max_chars)
        out_srt.write_text(
            "\n".join(f"{i}\n{srt_ts(a)} --> {srt_ts(b)}\n{c}\n" for i, (a, b, c) in enumerate(merged, 1)),
            encoding="utf-8"
        )
        json.dump({
            "lang": lang, "variant": variant, "total": round(total, 3),
            "blocks": timeline,
            "cues": [{"start": round(a, 3), "end": round(b, 3), "text": c} for a, b, c in merged]
        }, open(out_json, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(f"[{lang}-{variant}] total={total:.2f}s ({len(timeline)} blocks, {len(merged)} cues)")

build_lang("fr", "script.txt", "fr-FR-DeniseNeural", max_chars=70)
build_lang("ar", "script-ar.txt", "ar-TN-ReemNeural", max_chars=66)

# Keep default voix.mp3 and sous-titres.srt pointing to fr-long
shutil.copy2(ROOT / "voix-fr-long.mp3", ROOT / "voix.mp3")
shutil.copy2(ROOT / "sous-titres-fr-long.srt", ROOT / "sous-titres.srt")
