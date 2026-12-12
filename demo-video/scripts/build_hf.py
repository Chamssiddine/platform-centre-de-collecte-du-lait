#!/usr/bin/env python3
"""Build a HyperFrames composition for any combination of:
  --lang fr|ar   --variant long|short
Writes into demo-video/hf/ (ready for check, snapshot, and render).
"""
import argparse, html, json, pathlib, shutil, subprocess

ap = argparse.ArgumentParser()
ap.add_argument("--lang", choices=["fr", "ar"], default="fr")
ap.add_argument("--variant", choices=["long", "short"], default="long")
args = ap.parse_args()

LANG = args.lang
VARIANT = args.variant
IS_AR = LANG == "ar"
DIR = "rtl" if IS_AR else "ltr"

ROOT = pathlib.Path(__file__).resolve().parent.parent
HF = ROOT / "hf"
COMP = HF / "compositions"
CLIPS_DIR = HF / "assets" / "clips"
AUDIO_DIR = HF / "assets" / "audio"
COMP.mkdir(parents=True, exist_ok=True)
AUDIO_DIR.mkdir(parents=True, exist_ok=True)

# Clean old compositions before writing
for p in COMP.glob("*.html"):
    p.unlink()

tl = json.loads((ROOT / "build" / f"timeline-{LANG}-{VARIANT}.json").read_text(encoding="utf-8"))
hl = json.loads((ROOT / "build" / "highlights.json").read_text(encoding="utf-8"))

# Copy matching voiceover into hf/assets/audio/
audio_name = f"voix-{LANG}-{VARIANT}.mp3"
shutil.copy2(ROOT / audio_name, AUDIO_DIR / audio_name)

TOTAL = round(tl["total"], 3)
BLOCKS = {b["id"]: b for b in tl["blocks"]}

COPY = {
    "fr": {
        "title_main": "Logiciel de gestion du lait",
        "title_pill": "Démonstration Produit · 100 % Hors-Ligne",
        "intro_badge": "Gestion Centre de Collecte · Hors-Ligne",
        "sec_kicker": lambda num: f"Fonctionnalité {num} / 08",
        "benefits": [
            (1.0,  "100 % Hors-Ligne"),
            (6.0,  "PDF Arabe / Français"),
            (11.4, "Export Excel"),
            (14.0, "Sauvegardes auto"),
        ],
        "sections": [
            ("analytics", "01", "Tableau Analytique", "Volumes, écarts et alertes", "02-analytics"),
            ("collecte",  "02", "Saisie Collecte", "Grille Matin / Soir & Bilan", "03-collecte"),
            ("history",   "03", "Historique Unifié", "Filtres et exports rapides", "04-history"),
            ("rapport",   "04", "Rapport Mensuel & Paie", "Bilan Excel et émargement", "05-rapport"),
            ("quai",      "05", "Quai & Débitmètre", "Débitmètre vs volume déclaré", "06-quai"),
            ("clients",   "06", "Clients & Bons de Réception", "Usines, labo et bons PDF", "07-clients"),
            ("profils",   "07", "Producteurs & Collecteurs", "Historique complet et dettes", "08-profils"),
            ("settings",  "08", "Paramètres & Sécurité", "Tarifs, sauvegardes et mode démo", "09-settings"),
        ],
        "recap_title": "Tout votre centre en un coup d'œil",
        "recap_tag": "Collecte · Paie · Usines · 100 % Hors-Ligne",
        "recap_cards": [
            ("recap-analytics.jpg", "Tableau Analytique", "Volumes, marges & alertes"),
            ("recap-collecte.jpg",  "Saisie Collecte",    "Grille Matin / Soir & Bilan"),
            ("recap-rapport.jpg",   "Rapport & Paie",     "Bilan Excel & Émargement"),
            ("recap-clients.jpg",   "Clients Usines",     "Bons de réception & labo"),
        ],
        "end_company": "Horizon Pesage",
        "end_desc": "Spécialiste du Matériel de Pesage Industriel & Commercial",
        "end_services": "Vente • Maintenance • Étalonnage",
        "end_cta": "Contactez-nous pour une démonstration",
        "arrow_map": {},
    },
    "ar": {
        "title_main": "برنامج إدارة مراكز تجميع الحليب",
        "title_pill": "عرض تجريبي · يعمل 100 % دون إنترنت",
        "intro_badge": "إدارة مركز تجميع الحليب · دون إنترنت",
        "sec_kicker": lambda num: f"الميزة {num} / 08",
        "benefits": [
            (1.0,  "يعمل دون إنترنت"),
            (6.0,  "PDF عربي / فرنسي"),
            (11.4, "تصدير إكسل"),
            (14.0, "نسخ احتياطي يومي"),
        ],
        "sections": [
            ("analytics", "01", "لوحة التحليلات", "الكميات والفوارق والتنبيهات", "02-analytics"),
            ("collecte",  "02", "إدخال التجميع", "جدول الصباح والمساء والحصيلة", "03-collecte"),
            ("history",   "03", "السجل الشامل", "بحث سريع وتصدير فوري", "04-history"),
            ("rapport",   "04", "التقرير الشهري والخلاص", "جدول إكسل وورقة الإمضاء", "05-rapport"),
            ("quai",      "05", "الرصيف والعداد", "العداد مقابل الكمية المصرح بها", "06-quai"),
            ("clients",   "06", "مصانع الألبان", "المخبر ووصل الاستلام PDF", "07-clients"),
            ("profils",   "07", "المنتجون والمجمّعون", "السجل الكامل وترحيل الديون", "08-profils"),
            ("settings",  "08", "الإعدادات والأمان", "الأسعار والنسخ الاحتياطي", "09-settings"),
        ],
        "recap_title": "مركز التجميع بالكامل في شاشة واحدة",
        "recap_tag": "التجميع · الخلاص · المصانع · دون إنترنت",
        "recap_cards": [
            ("recap-analytics.jpg", "لوحة التحليلات", "الكميات والهوامش والتنبيهات"),
            ("recap-collecte.jpg",  "إدخال التجميع",  "جدول الصباح والمساء"),
            ("recap-rapport.jpg",   "التقرير والخلاص", "جدول إكسل وورقة الإمضاء"),
            ("recap-clients.jpg",   "مصانع الألبان",   "فحوصات المخبر والوصولات"),
        ],
        "end_company": "Horizon Pesage",
        "end_desc": "مختصون في معدات الوزن الصناعي والتجاري",
        "end_services": "بيع • صيانة • معايرة",
        "end_cta": "اتصل بنا للحصول على عرض تجريبي",
        "arrow_map": {
            "Report auto dettes M+1": "ترحيل تلقائي للديون",
            "Débitmètre vs Déclaré": "العداد مقابل المصرح به",
            "Crédits -> M+1": "الكريدي للشهر الموالي",
            "Écart instantané -20 L": "فارق فوري 20- لتر",
            "Dette reportée M+1": "دين مرحّل تلقائياً",
        },
    },
}[LANG]


def clip_duration(mp4_path):
    return float(subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(mp4_path)]
    ).decode().strip())


def ensure_clip_length(clip_key, needed_dur):
    """If the clip is shorter than needed_dur (e.g., Arabic narration is longer),
    pad the last frame cleanly so HyperFrames never warns video_slot_outlasts_source."""
    p = CLIPS_DIR / f"{clip_key}.mp4"
    cur = clip_duration(p)
    if cur + 0.05 < needed_dur:
        pad = needed_dur - cur + 0.6
        tmp = CLIPS_DIR / f"{clip_key}.pad.mp4"
        subprocess.check_call([
            "ffmpeg", "-y", "-loglevel", "error", "-i", str(p),
            "-vf", f"tpad=stop_mode=clone:stop_duration={pad:.2f}",
            "-t", f"{needed_dur + 0.2:.3f}",
            "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p",
            str(tmp)
        ])
        tmp.replace(p)


def cam_xy(cx, cy, scale):
    x = 960 - cx * scale
    y = 540 - cy * scale
    x = max(1920 - 1920 * scale, min(0, x))
    y = max(1080 - 1080 * scale, min(0, y))
    return round(x, 1), round(y, 1)


def write_title_card(dur):
    # First page: logo + "Logiciel de gestion pour les centres de collecte du lait" (no Horizon Lait!)
    title_font = "84px" if not IS_AR else "76px"
    content = f"""<template>
  <style>
    #root {{
      position: absolute;
      inset: 0;
      background: linear-gradient(135deg, #071915 0%, #0d2e26 52%, #0a201b 100%);
      font-family: 'Outfit', 'Inter', sans-serif;
      color: #ffffff;
      overflow: hidden;
      direction: {DIR};
    }}
    .tc-glow {{
      position: absolute;
      width: 900px; height: 900px;
      left: 510px; top: 90px;
      border-radius: 50%;
      background: radial-gradient(circle, rgba(16, 185, 129, 0.22) 0%, rgba(16, 185, 129, 0) 68%);
    }}
    .tc-grid {{
      position: absolute;
      inset: 0;
      background-image:
        linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px),
        linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px);
      background-size: 64px 64px;
    }}
    .tc-wrap {{
      position: absolute;
      inset: 110px 192px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      gap: 32px;
    }}
    .tc-logo-card {{
      background: #ffffff;
      padding: 20px 36px;
      border-radius: 22px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.42);
      display: flex;
      align-items: center;
      justify-content: center;
    }}
    .tc-logo-card img {{
      height: 118px;
      width: auto;
      display: block;
    }}
    .tc-title {{
      font-size: {title_font};
      font-weight: 800;
      letter-spacing: {'0' if IS_AR else '-0.025em'};
      line-height: 1.18;
      color: #ffffff;
      max-width: 1380px;
    }}
    .tc-bar {{
      width: 150px;
      height: 6px;
      border-radius: 3px;
      background: linear-gradient(90deg, #10b981, #34d399);
    }}
    .tc-pill {{
      font-family: 'Inter', sans-serif;
      font-size: 28px;
      font-weight: 600;
      letter-spacing: {'0' if IS_AR else '0.05em'};
      text-transform: {'none' if IS_AR else 'uppercase'};
      color: #6ee7b7;
      background: rgba(16, 185, 129, 0.14);
      border: 1px solid rgba(110, 231, 183, 0.35);
      padding: 12px 28px;
      border-radius: 999px;
    }}
  </style>
  <div id="root" data-composition-id="title-card" data-width="1920" data-height="1080">
    <div class="tc-grid" data-layout-ignore></div>
    <div class="tc-glow" id="tc-glow" data-layout-ignore></div>
    <div class="tc-wrap">
      <div class="tc-logo-card" id="tc-logo">
        <img src="assets/images/horizon.png" alt="Horizon Pesage" />
      </div>
      <div class="tc-title" id="tc-title">{html.escape(COPY['title_main'])}</div>
      <div class="tc-bar" id="tc-bar"></div>
      <div class="tc-pill" id="tc-pill">{html.escape(COPY['title_pill'])}</div>
    </div>
  </div>
  <script>
    const tl = gsap.timeline({{ paused: true }});
    tl.fromTo("#tc-glow", {{ scale: 0.9, opacity: 0.65 }}, {{ scale: 1.12, opacity: 0.95, duration: {dur - 0.3:.2f}, ease: "sine.inOut" }}, 0);
    tl.fromTo("#tc-logo", {{ opacity: 1, y: 0, scale: 0.96 }}, {{ opacity: 1, y: 0, scale: 1, duration: 0.65, ease: "power3.out" }}, 0);
    tl.fromTo("#tc-title", {{ opacity: 1, y: 0, scale: 0.98 }}, {{ opacity: 1, y: 0, scale: 1, duration: 0.6, ease: "power3.out" }}, 0);
    tl.fromTo("#tc-bar", {{ scaleX: 0.3, opacity: 1 }}, {{ scaleX: 1, opacity: 1, duration: 0.5, ease: "power3.out" }}, 0.15);
    tl.fromTo("#tc-pill", {{ opacity: 0, y: 12 }}, {{ opacity: 1, y: 0, duration: 0.45, ease: "power3.out" }}, 0.4);
    tl.to(["#tc-logo", "#tc-title", "#tc-bar", "#tc-pill"], {{ opacity: 0, y: -16, duration: 0.35, ease: "power2.in" }}, {dur - 0.42:.2f});
    window.__timelines["title-card"] = tl;
  </script>
</template>
"""
    (COMP / "title-card.html").write_text(content, encoding="utf-8")


def write_section_card(comp_id, num, title, sub, dur):
    bg_pos = "left: 120px;" if IS_AR else "right: 120px;"
    bar_origin = "right center" if IS_AR else "left center"
    content = f"""<template>
  <style>
    #root {{
      position: absolute;
      inset: 0;
      background: linear-gradient(135deg, #071915 0%, #0d3229 100%);
      font-family: 'Outfit', 'Inter', sans-serif;
      color: #ffffff;
      overflow: hidden;
      direction: {DIR};
    }}
    .sc-bg-num {{
      position: absolute;
      {bg_pos}
      bottom: -40px;
      font-size: 420px;
      font-weight: 800;
      color: rgba(16, 185, 129, 0.07);
      line-height: 1;
      pointer-events: none;
    }}
    .sc-inner {{
      position: absolute;
      left: 210px;
      right: 210px;
      top: 0;
      bottom: 0;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 22px;
    }}
    .sc-kicker {{
      display: inline-flex;
      align-items: center;
      gap: 14px;
      font-family: 'Inter', sans-serif;
      font-size: 28px;
      font-weight: 700;
      letter-spacing: {'0' if IS_AR else '0.14em'};
      text-transform: {'none' if IS_AR else 'uppercase'};
      color: #34d399;
    }}
    .sc-kicker-dot {{
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #10b981;
    }}
    .sc-title {{
      font-size: 84px;
      font-weight: 800;
      letter-spacing: {'0' if IS_AR else '-0.025em'};
      line-height: 1.12;
      color: #ffffff;
    }}
    .sc-line {{
      width: 130px;
      height: 6px;
      border-radius: 3px;
      background: #10b981;
    }}
    .sc-sub {{
      font-family: 'Inter', sans-serif;
      font-size: 36px;
      font-weight: 400;
      color: #cde7df;
      max-width: 1260px;
      line-height: 1.38;
    }}
  </style>
  <div id="root" data-composition-id="{comp_id}" data-width="1920" data-height="1080">
    <div class="sc-bg-num" id="{comp_id}-bg" data-layout-ignore>{num}</div>
    <div class="sc-inner">
      <div class="sc-kicker" id="{comp_id}-k"><span class="sc-kicker-dot"></span>{html.escape(COPY['sec_kicker'](num))}</div>
      <div class="sc-title" id="{comp_id}-t">{html.escape(title)}</div>
      <div class="sc-line" id="{comp_id}-l"></div>
      <div class="sc-sub" id="{comp_id}-s">{html.escape(sub)}</div>
    </div>
  </div>
  <script>
    const tl = gsap.timeline({{ paused: true }});
    tl.fromTo("#{comp_id}-bg", {{ opacity: 0, x: {-40 if IS_AR else 40} }}, {{ opacity: 1, x: 0, duration: 0.45, ease: "power3.out" }}, 0.02);
    tl.fromTo("#{comp_id}-k", {{ opacity: 0, y: 14 }}, {{ opacity: 1, y: 0, duration: 0.32, ease: "power4.out" }}, 0.04);
    tl.fromTo("#{comp_id}-t", {{ opacity: 0, y: 20 }}, {{ opacity: 1, y: 0, duration: 0.38, ease: "power4.out" }}, 0.08);
    tl.fromTo("#{comp_id}-l", {{ scaleX: 0, opacity: 0 }}, {{ scaleX: 1, opacity: 1, duration: 0.35, ease: "power3.out", transformOrigin: "{bar_origin}" }}, 0.14);
    tl.fromTo("#{comp_id}-s", {{ opacity: 0, y: 12 }}, {{ opacity: 1, y: 0, duration: 0.32, ease: "power3.out" }}, 0.14);
    tl.to(["#{comp_id}-k", "#{comp_id}-t", "#{comp_id}-l", "#{comp_id}-s", "#{comp_id}-bg"], {{ opacity: 0, y: -12, duration: 0.24, ease: "power2.in" }}, {dur - 0.26:.2f});
    window.__timelines["{comp_id}"] = tl;
  </script>
</template>
"""
    (COMP / f"{comp_id}.html").write_text(content, encoding="utf-8")


def write_feature_scene(comp_id, clip_key, dur, badge_text="", extra_pills=None, zooms=None):
    ensure_clip_length(clip_key, dur)
    events = hl.get(clip_key, {}).get("events", [])
    svg_items, tweens = [], []

    for idx, ev in enumerate(events):
        t = float(ev["t"])
        if t < 0 or t > dur - 0.5:
            continue
        eid = f"{comp_id}-ev-{idx}"
        kind = ev["kind"]
        x, y, w, h, cx, cy = ev["x"], ev["y"], ev["w"], ev["h"], ev["cx"], ev["cy"]
        raw_lbl = ev.get("label", "")
        label = html.escape(COPY["arrow_map"].get(raw_lbl, raw_lbl))

        if kind == "click":
            r = max(24, min(46, int(max(w, h) * 0.42)))
            svg_items.append(
                f'<g id="{eid}" opacity="0">'
                f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="rgba(16,185,129,0.14)" stroke="#0d7a66" stroke-width="5"/>'
                f'<circle cx="{cx}" cy="{cy}" r="{r + 12}" fill="none" stroke="#10b981" stroke-width="3" stroke-dasharray="10 8"/>'
                f'</g>'
            )
            t_in = max(0.05, t - 0.18)
            t_out = min(dur - 0.15, t + 1.15)
            tweens.append(f'tl.fromTo("#{eid}", {{ opacity: 0, scale: 0.72, transformOrigin: "{cx}px {cy}px" }}, {{ opacity: 1, scale: 1, duration: 0.24, ease: "back.out(1.6)" }}, {t_in:.3f});')
            tweens.append(f'tl.to("#{eid}", {{ opacity: 0, scale: 1.15, duration: 0.25, ease: "power2.in" }}, {t_out:.3f});')

        elif kind in ("circle", "focus"):
            pad = 10
            rx, ry, rw, rh = max(4, x - pad), max(4, y - pad), w + pad * 2, h + pad * 2
            stroke = "#f59e0b" if kind == "circle" else "#10b981"
            fill = "rgba(245,158,11,0.09)" if kind == "circle" else "rgba(16,185,129,0.07)"
            svg_items.append(
                f'<g id="{eid}" opacity="0">'
                f'<rect x="{rx}" y="{ry}" width="{rw}" height="{rh}" rx="16" fill="{fill}" stroke="{stroke}" stroke-width="5"/>'
                f'</g>'
            )
            t_in = max(0.05, t - 0.1)
            t_out = min(dur - 0.2, t + 2.3)
            tweens.append(f'tl.fromTo("#{eid}", {{ opacity: 0, scale: 0.96, transformOrigin: "{cx}px {cy}px" }}, {{ opacity: 1, scale: 1, duration: 0.3, ease: "power3.out" }}, {t_in:.3f});')
            tweens.append(f'tl.to("#{eid}", {{ opacity: 0, duration: 0.3, ease: "power2.in" }}, {t_out:.3f});')

        elif kind == "arrow":
            pad = 8
            rx, ry, rw, rh = max(4, x - pad), max(4, y - pad), w + pad * 2, h + pad * 2
            above = y > 220
            ay1 = ry - 72 if above else ry + rh + 72
            ay2 = ry - 10 if above else ry + rh + 10
            ax = max(260, min(1660, cx))
            pill_y = ay1 - 46 if above else ay1 + 8
            pill_w = max(240, min(480, len(label) * 15 + 54))
            pill_x = max(140, min(1920 - 140 - pill_w, ax - pill_w // 2))
            svg_items.append(
                f'<g id="{eid}" opacity="0">'
                f'<rect x="{rx}" y="{ry}" width="{rw}" height="{rh}" rx="14" fill="rgba(245,158,11,0.12)" stroke="#f59e0b" stroke-width="5"/>'
                f'<line x1="{ax}" y1="{ay1}" x2="{ax}" y2="{ay2}" stroke="#f59e0b" stroke-width="6" stroke-linecap="round"/>'
                f'<polygon points="{ax},{ay2 + (8 if above else -8)} {ax - 13},{ay2 + (-10 if above else 10)} {ax + 13},{ay2 + (-10 if above else 10)}" fill="#f59e0b"/>'
                f'<rect x="{pill_x}" y="{pill_y}" width="{pill_w}" height="48" rx="24" fill="#0c241f" stroke="#f59e0b" stroke-width="2.5"/>'
                f'<text x="{pill_x + pill_w // 2}" y="{pill_y + 32}" text-anchor="middle" fill="#ffffff" font-family="Inter, sans-serif" font-size="24" font-weight="700">{label}</text>'
                f'</g>'
            )
            t_in = max(0.05, t - 0.1)
            t_out = min(dur - 0.2, t + 2.6)
            tweens.append(f'tl.fromTo("#{eid}", {{ opacity: 0, y: {12 if above else -12} }}, {{ opacity: 1, y: 0, duration: 0.34, ease: "power3.out" }}, {t_in:.3f});')
            tweens.append(f'tl.to("#{eid}", {{ opacity: 0, duration: 0.28, ease: "power2.in" }}, {t_out:.3f});')

    cam_tweens = []
    if zooms:
        cam_tweens.append(f'tl.set("#{comp_id}-cam", {{ x: 0, y: 0, scale: 1, transformOrigin: "0px 0px" }}, 0);')
        for (z_start, z_end, z_cx, z_cy, z_scale) in zooms:
            if z_start >= dur - 0.6:
                continue
            z_end = min(z_end, dur - 0.35)
            tx, ty = cam_xy(z_cx, z_cy, z_scale)
            cam_tweens.append(f'tl.to("#{comp_id}-cam", {{ x: {tx}, y: {ty}, scale: {z_scale}, duration: 0.65, ease: "power2.inOut" }}, {z_start:.3f});')
            cam_tweens.append(f'tl.to("#{comp_id}-cam", {{ x: 0, y: 0, scale: 1, duration: 0.6, ease: "power2.inOut" }}, {z_end:.3f});')

    badge_html = ""
    if badge_text:
        badge_html = f'<div class="scene-badge" id="{comp_id}-badge">{html.escape(badge_text)}</div>'
        tweens.append(f'tl.fromTo("#{comp_id}-badge", {{ opacity: 0, y: -14 }}, {{ opacity: 1, y: 0, duration: 0.4, ease: "power3.out" }}, 0.15);')

    pills_html = ""
    if extra_pills:
        items = "".join(
            f'<div class="benefit-pill" id="{comp_id}-p-{i}"><span class="bp-check">✓</span>{html.escape(txt)}</div>'
            for i, (_, txt) in enumerate(extra_pills)
        )
        pills_html = f'<div class="benefits-bar">{items}</div>'
        for i, (pt, _) in enumerate(extra_pills):
            tweens.append(f'tl.fromTo("#{comp_id}-p-{i}", {{ opacity: 0, y: 16, scale: 0.94 }}, {{ opacity: 1, y: 0, scale: 1, duration: 0.38, ease: "power3.out" }}, {pt:.3f});')

    content = f"""<template>
  <style>
    #root {{
      position: absolute;
      inset: 0;
      background: #0c241f;
      overflow: hidden;
      font-family: 'Inter', sans-serif;
    }}
    .cam-wrap {{
      position: absolute;
      left: 0; top: 0;
      width: 1920px; height: 1080px;
      will-change: transform;
    }}
    .cam-wrap video {{
      position: absolute;
      left: 0; top: 0;
      width: 1920px; height: 1080px;
      object-fit: cover;
      display: block;
    }}
    .hl-svg {{
      position: absolute;
      left: 0; top: 0;
      width: 1920px; height: 1080px;
      pointer-events: none;
    }}
    .scene-badge {{
      position: absolute;
      top: 22px;
      right: 26px;
      padding: 10px 22px;
      border-radius: 999px;
      background: rgba(12, 36, 31, 0.92);
      border: 1.5px solid rgba(52, 211, 153, 0.55);
      color: #ffffff;
      font-family: 'Outfit', 'Inter', sans-serif;
      font-size: 28px;
      font-weight: 700;
      direction: {DIR};
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28);
      z-index: 20;
    }}
    .benefits-bar {{
      position: absolute;
      top: 18px;
      left: 36px;
      right: 36px;
      display: flex;
      justify-content: center;
      flex-wrap: nowrap;
      gap: 12px;
      direction: {DIR};
      z-index: 20;
      pointer-events: none;
    }}
    .benefit-pill {{
      display: inline-flex;
      align-items: center;
      white-space: nowrap;
      gap: 8px;
      padding: 8px 18px;
      border-radius: 999px;
      background: rgba(12, 36, 31, 0.92);
      border: 1.5px solid rgba(52, 211, 153, 0.55);
      color: #ffffff;
      font-size: 28px;
      font-weight: 600;
      box-shadow: 0 10px 26px rgba(0, 0, 0, 0.28);
    }}
    .bp-check {{
      color: #34d399;
      font-weight: 800;
    }}
  </style>
  <div id="root" data-composition-id="{comp_id}" data-width="1920" data-height="1080">
    <div id="{comp_id}-cam" class="cam-wrap" data-layout-allow-overflow>
      <video id="{comp_id}-vid" class="clip" src="assets/clips/{clip_key}.mp4" muted playsinline data-start="0" data-duration="{dur:.3f}" data-track-index="0"></video>
      <svg class="hl-svg" viewBox="0 0 1920 1080" data-layout-ignore>
        {''.join(svg_items)}
      </svg>
    </div>
    {badge_html}
    {pills_html}
  </div>
  <script>
    const tl = gsap.timeline({{ paused: true }});
    {chr(10).join('    ' + t for t in cam_tweens)}
    {chr(10).join('    ' + t for t in tweens)}
    window.__timelines["{comp_id}"] = tl;
  </script>
</template>
"""
    (COMP / f"{comp_id}.html").write_text(content, encoding="utf-8")


def write_recap(dur):
    cards_html, tweens = "", []
    for i, (img, title, sub) in enumerate(COPY["recap_cards"]):
        cid = f"rc-card-{i}"
        cards_html += f"""
      <div class="rc-card" id="{cid}">
        <img src="assets/stills/{img}" alt="{html.escape(title)}" />
        <div class="rc-cap">
          <div class="rc-cap-t">{html.escape(title)}</div>
          <div class="rc-cap-s">{html.escape(sub)}</div>
        </div>
      </div>"""
        t_in = 0.25 + i * 0.42
        tweens.append(f'tl.fromTo("#{cid}", {{ opacity: 0, y: 28, scale: 0.94 }}, {{ opacity: 1, y: 0, scale: 1, duration: 0.5, ease: "power4.out" }}, {t_in:.2f});')

    content = f"""<template>
  <style>
    #root {{
      position: absolute;
      inset: 0;
      background: linear-gradient(135deg, #071915 0%, #0d2e26 100%);
      font-family: 'Outfit', 'Inter', sans-serif;
      color: #ffffff;
      overflow: hidden;
      direction: {DIR};
    }}
    .rc-header {{
      position: absolute;
      top: 56px;
      left: 140px;
      right: 140px;
      display: flex;
      align-items: baseline;
      justify-content: space-between;
    }}
    .rc-h1 {{
      font-size: 52px;
      font-weight: 800;
      letter-spacing: {'0' if IS_AR else '-0.02em'};
    }}
    .rc-tag {{
      font-family: 'Inter', sans-serif;
      font-size: 28px;
      font-weight: 600;
      color: #6ee7b7;
      background: rgba(16, 185, 129, 0.14);
      border: 1px solid rgba(110, 231, 183, 0.35);
      padding: 8px 22px;
      border-radius: 999px;
    }}
    .rc-grid {{
      position: absolute;
      top: 152px;
      left: 140px;
      right: 140px;
      bottom: 185px;
      display: grid;
      grid-template-columns: 1fr 1fr;
      grid-template-rows: 1fr 1fr;
      gap: 28px;
    }}
    .rc-card {{
      position: relative;
      border-radius: 18px;
      overflow: hidden;
      border: 2px solid rgba(52, 211, 153, 0.32);
      background: #0c241f;
      box-shadow: 0 20px 44px rgba(0,0,0,0.38);
    }}
    .rc-card img {{
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: top left;
      display: block;
    }}
    .rc-cap {{
      position: absolute;
      left: 0; right: 0; bottom: 0;
      padding: 16px 22px;
      background: linear-gradient(180deg, rgba(7,25,21,0) 0%, rgba(7,25,21,0.92) 45%);
      display: flex;
      align-items: baseline;
      justify-content: space-between;
    }}
    .rc-cap-t {{
      font-size: 30px;
      font-weight: 700;
      color: #ffffff;
    }}
    .rc-cap-s {{
      font-family: 'Inter', sans-serif;
      font-size: 28px;
      color: #a7f3d0;
    }}
  </style>
  <div id="root" data-composition-id="scene-recap" data-width="1920" data-height="1080">
    <div class="rc-header" id="rc-header">
      <div class="rc-h1">{html.escape(COPY['recap_title'])}</div>
      <div class="rc-tag">{html.escape(COPY['recap_tag'])}</div>
    </div>
    <div class="rc-grid">
      {cards_html}
    </div>
  </div>
  <script>
    const tl = gsap.timeline({{ paused: true }});
    tl.fromTo("#rc-header", {{ opacity: 0, y: -16 }}, {{ opacity: 1, y: 0, duration: 0.45, ease: "power3.out" }}, 0.05);
    {chr(10).join('    ' + t for t in tweens)}
    tl.to(["#rc-header", "#rc-card-0", "#rc-card-1", "#rc-card-2", "#rc-card-3"], {{ opacity: 0, duration: 0.35, ease: "power2.in" }}, {dur - 0.4:.2f});
    window.__timelines["scene-recap"] = tl;
  </script>
</template>
"""
    (COMP / "scene-recap.html").write_text(content, encoding="utf-8")


def write_end_card(dur):
    content = f"""<template>
  <style>
    #root {{
      position: absolute;
      inset: 0;
      background: linear-gradient(135deg, #071915 0%, #0d2e26 55%, #071915 100%);
      font-family: 'Outfit', 'Inter', sans-serif;
      color: #ffffff;
      overflow: hidden;
      direction: {DIR};
    }}
    .ec-glow {{
      position: absolute;
      width: 960px; height: 960px;
      left: 480px; top: 60px;
      border-radius: 50%;
      background: radial-gradient(circle, rgba(16, 185, 129, 0.2) 0%, rgba(16, 185, 129, 0) 68%);
    }}
    .ec-wrap {{
      position: absolute;
      inset: 95px 192px 150px 192px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      gap: 22px;
    }}
    .ec-logo {{
      background: #ffffff;
      padding: 18px 34px;
      border-radius: 20px;
      box-shadow: 0 22px 54px rgba(0,0,0,0.4);
    }}
    .ec-logo img {{
      height: 112px;
      width: auto;
      display: block;
    }}
    .ec-company {{
      font-size: 64px;
      font-weight: 800;
      letter-spacing: -0.02em;
    }}
    .ec-desc {{
      font-family: 'Inter', sans-serif;
      font-size: 30px;
      font-weight: 500;
      color: #cde7df;
    }}
    .ec-services {{
      font-family: 'Inter', sans-serif;
      font-size: 28px;
      font-weight: 700;
      letter-spacing: {'0' if IS_AR else '0.1em'};
      text-transform: {'none' if IS_AR else 'uppercase'};
      color: #34d399;
    }}
    .ec-contacts {{
      display: flex;
      gap: 28px;
      margin-top: 12px;
      direction: ltr;
    }}
    .ec-box {{
      font-family: 'Inter', sans-serif;
      background: rgba(255,255,255,0.08);
      border: 1.5px solid rgba(52, 211, 153, 0.45);
      border-radius: 16px;
      padding: 18px 34px;
      font-size: 28px;
      font-weight: 700;
      color: #ffffff;
    }}
    .ec-cta {{
      margin-top: 10px;
      font-family: 'Inter', sans-serif;
      font-size: 28px;
      font-weight: 700;
      color: #071915;
      background: #34d399;
      padding: 14px 36px;
      border-radius: 999px;
      box-shadow: 0 12px 30px rgba(16, 185, 129, 0.35);
    }}
  </style>
  <div id="root" data-composition-id="end-card" data-width="1920" data-height="1080">
    <div class="ec-glow" id="ec-glow" data-layout-ignore></div>
    <div class="ec-wrap">
      <div class="ec-logo" id="ec-logo">
        <img src="assets/images/horizon.png" alt="Horizon Pesage" />
      </div>
      <div class="ec-company" id="ec-company">{html.escape(COPY['end_company'])}</div>
      <div class="ec-desc" id="ec-desc">{html.escape(COPY['end_desc'])}</div>
      <div class="ec-services" id="ec-services">{html.escape(COPY['end_services'])}</div>
      <div class="ec-contacts" id="ec-contacts">
        <div class="ec-box">☎ 97 026 430 / 28 299 990</div>
        <div class="ec-box">✉ horizonpesage@outlook.com</div>
      </div>
      <div class="ec-cta" id="ec-cta">{html.escape(COPY['end_cta'])}</div>
    </div>
  </div>
  <script>
    const tl = gsap.timeline({{ paused: true }});
    tl.fromTo("#ec-glow", {{ opacity: 0.4, scale: 0.9 }}, {{ opacity: 0.9, scale: 1.08, duration: {dur - 0.2:.2f}, ease: "sine.inOut" }}, 0);
    tl.fromTo("#ec-logo", {{ opacity: 0, y: 24, scale: 0.92 }}, {{ opacity: 1, y: 0, scale: 1, duration: 0.55, ease: "power4.out" }}, 0.1);
    tl.fromTo("#ec-company", {{ opacity: 0, y: 20 }}, {{ opacity: 1, y: 0, duration: 0.45, ease: "power4.out" }}, 0.26);
    tl.fromTo("#ec-desc", {{ opacity: 0, y: 16 }}, {{ opacity: 1, y: 0, duration: 0.42, ease: "power3.out" }}, 0.4);
    tl.fromTo("#ec-services", {{ opacity: 0, y: 14 }}, {{ opacity: 1, y: 0, duration: 0.4, ease: "power3.out" }}, 0.52);
    tl.fromTo("#ec-contacts", {{ opacity: 0, y: 18 }}, {{ opacity: 1, y: 0, duration: 0.48, ease: "power3.out" }}, 0.66);
    tl.fromTo("#ec-cta", {{ opacity: 0, scale: 0.92 }}, {{ opacity: 1, scale: 1, duration: 0.45, ease: "back.out(1.5)" }}, 0.88);
    window.__timelines["end-card"] = tl;
  </script>
</template>
"""
    (COMP / "end-card.html").write_text(content, encoding="utf-8")


def write_captions():
    cues_html, tweens = [], []
    for i, c in enumerate(tl["cues"]):
        cid = f"cap-{i}"
        s, e = float(c["start"]), float(c["end"])
        txt = html.escape(c["text"])
        cues_html.append(f'    <div class="cap-line" id="{cid}"><span>{txt}</span></div>')
        tweens.append(f'tl.set("#{cid}", {{ visibility: "visible", opacity: 0 }}, {max(0.05, s):.3f});')
        tweens.append(f'tl.to("#{cid}", {{ opacity: 1, duration: 0.12, ease: "power2.out" }}, {max(0.05, s):.3f});')
        tweens.append(f'tl.to("#{cid}", {{ opacity: 0, duration: 0.12, ease: "power2.in" }}, {max(s + 0.12, e - 0.12):.3f});')
        tweens.append(f'tl.set("#{cid}", {{ opacity: 0, visibility: "hidden" }}, {e:.3f});')

    content = f"""<template>
  <style>
    #root {{
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: visible;
    }}
    .cap-line {{
      position: absolute;
      left: 192px;
      right: 192px;
      bottom: 68px;
      text-align: center;
      visibility: hidden;
      opacity: 0;
      font-family: 'Inter', sans-serif;
      direction: {DIR};
      overflow: visible;
    }}
    .cap-line span {{
      display: inline-block;
      background: rgba(7, 25, 21, 0.88);
      color: #ffffff;
      font-size: {'34px' if IS_AR else '32px'};
      font-weight: 600;
      line-height: 1.38;
      padding: 12px 26px;
      border-radius: 14px;
      border: 1px solid rgba(52, 211, 153, 0.28);
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35);
      max-width: 1480px;
    }}
  </style>
  <div id="root" data-composition-id="captions" data-width="1920" data-height="1080" data-layout-allow-caption-zone>
{chr(10).join(cues_html)}
  </div>
  <script>
    const tl = gsap.timeline({{ paused: true }});
    {chr(10).join('    ' + t for t in tweens)}
    window.__timelines["captions"] = tl;
  </script>
</template>
"""
    (COMP / "captions.html").write_text(content, encoding="utf-8")


def pick_zooms(clip_key, dur, custom=None):
    if custom is not None:
        return custom
    evs = hl.get(clip_key, {}).get("events", [])
    preferred = [e for e in evs if e["kind"] in ("arrow", "circle")]
    if not preferred:
        preferred = [e for e in evs if e["kind"] == "click"]
    out, last_end = [], -5.0
    for e in preferred:
        t = float(e["t"])
        if t - last_end < 3.5 or t > dur - 2.6:
            continue
        z_start = max(0.4, t - 0.35)
        z_end = min(dur - 0.65, t + 2.5)
        out.append((z_start, z_end, e["cx"], e["cy"], 1.24))
        last_end = z_end
        if len(out) >= 2:
            break
    return out


# Build scene list
scenes = []

# 0. Title card
t_intro_start = BLOCKS["intro"]["start"]
write_title_card(t_intro_start)
scenes.append(("title-card", 0.0, t_intro_start, "graphics"))

# 1. Intro
t_ov_start = BLOCKS["overview"]["start"]
intro_dur = round(t_ov_start - t_intro_start, 3)
write_feature_scene(
    "scene-intro", "00-intro", intro_dur,
    badge_text=COPY["intro_badge"],
    zooms=pick_zooms("00-intro", intro_dur, [
        (5.5, 13.4, 1080, 380, 1.28),
        (15.2, 20.8, 1520, 360, 1.22),
    ])
)
scenes.append(("scene-intro", t_intro_start, intro_dur, "graphics"))

# 2. Overview
if VARIANT == "long":
    t_after_ov = round(BLOCKS["analytics"]["start"] - BLOCKS["analytics"]["gap_before"], 3)
else:
    t_after_ov = round(BLOCKS["recap"]["start"] - BLOCKS["recap"]["gap_before"], 3)
ov_dur = round(t_after_ov - t_ov_start, 3)
write_feature_scene(
    "scene-overview", "01-overview", ov_dur,
    extra_pills=COPY["benefits"],
    zooms=[(0.5, 9.5, 140, 290, 1.18)]
)
scenes.append(("scene-overview", t_ov_start, ov_dur, "graphics"))

# 3. Eight tutorial sections (long variant only)
if VARIANT == "long":
    sections = COPY["sections"]
    for idx, (bid, num, title, sub, clip_key) in enumerate(sections):
        b = BLOCKS[bid]
        sec_start = round(b["start"] - b["gap_before"], 3)
        sec_dur = round(b["gap_before"], 3)
        sec_id = f"sec-{idx + 1}"
        write_section_card(sec_id, num, title, sub, sec_dur)
        scenes.append((sec_id, sec_start, sec_dur, "graphics"))

        if idx + 1 < len(sections):
            nxt = BLOCKS[sections[idx + 1][0]]
            feat_end = round(nxt["start"] - nxt["gap_before"], 3)
        else:
            feat_end = round(BLOCKS["recap"]["start"] - BLOCKS["recap"]["gap_before"], 3)
        feat_start = b["start"]
        feat_dur = round(feat_end - feat_start, 3)
        scene_id = f"scene-{bid}"
        write_feature_scene(
            scene_id, clip_key, feat_dur,
            badge_text=f"{num} · {title}",
            zooms=pick_zooms(clip_key, feat_dur)
        )
        scenes.append((scene_id, feat_start, feat_dur, "graphics"))

# 4. Recap
t_recap_start = round(BLOCKS["recap"]["start"] - BLOCKS["recap"]["gap_before"], 3)
t_end_start = round(BLOCKS["cta"]["start"] - 0.4, 3)
recap_dur = round(t_end_start - t_recap_start, 3)
write_recap(recap_dur)
scenes.append(("scene-recap", t_recap_start, recap_dur, "graphics"))

# 5. End card
end_dur = round(TOTAL - t_end_start, 3)
write_end_card(end_dur)
scenes.append(("end-card", t_end_start, end_dur, "graphics"))

# 6. Captions
write_captions()

# Root index.html
hosts_html = []
for sid, st, du, kind in scenes:
    hosts_html.append(
        f'      <div id="{sid}" data-composition-id="{sid}" data-composition-src="compositions/{sid}.html" '
        f'data-start="{st:.3f}" data-duration="{du:.3f}" data-track-index="0" data-track-kind="{kind}" '
        f'data-width="1920" data-height="1080" style="z-index:1;"></div>'
    )
hosts_html.append(
    f'      <div id="captions" data-composition-id="captions" data-composition-src="compositions/captions.html" '
    f'data-start="0" data-duration="{TOTAL:.3f}" data-track-index="1" data-track-kind="captions" '
    f'data-width="1920" data-height="1080" style="z-index:10;"></div>'
)
hosts_html.append(
    f'      <audio id="voiceover" class="clip" src="assets/audio/{audio_name}" '
    f'data-start="0" data-duration="{TOTAL:.3f}" data-track-index="2" data-volume="1"></audio>'
)

index_html = f"""<!doctype html>
<html lang="{LANG}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * {{ margin: 0; padding: 0; box-sizing: border-box; }}
      html, body {{ margin: 0; width: 1920px; height: 1080px; overflow: hidden; background: #071915; }}
      #root {{ position: relative; width: 1920px; height: 1080px; overflow: hidden; }}
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="{TOTAL:.3f}" data-width="1920" data-height="1080">
{chr(10).join(hosts_html)}
    </div>
    <script>
      window.__timelines["main"] = gsap.timeline({{ paused: true }});
    </script>
  </body>
</html>
"""
(HF / "index.html").write_text(index_html, encoding="utf-8")
print(f"Built [{LANG}-{VARIANT}]: {len(scenes)} scenes + captions + voiceover, total={TOTAL:.3f}s")
