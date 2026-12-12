// Re-record only 01-overview.mp4 and 08-profils.mp4 after updating producer full-history UI
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(process.cwd(), 'demo-video');
const CLIPS_DIR = path.join(ROOT, 'hf', 'assets', 'clips');
const FRAMES_TMP = path.join(ROOT, 'build', 'rec_tmp');
const META_OUT = path.join(ROOT, 'build', 'highlights.json');
const BASE = 'http://127.0.0.1:4175';

const INIT_SCRIPT = () => {
  const style = document.createElement('style');
  style.textContent = `
    #setSupplierCode, #setAddress, #setPhone,
    #producersDirTable .sub-cell, #salesHistoryTable .sub-cell, #bonsReceptionTable .sub-cell,
    .pii-blur { filter: blur(7px) !important; user-select: none !important; }
    #demo-cursor {
      position: fixed; left: 960px; top: 540px; width: 24px; height: 24px;
      pointer-events: none; z-index: 2147483647; transform: translate(-3px, -3px);
      transition: left 0.38s cubic-bezier(0.22, 1, 0.36, 1), top 0.38s cubic-bezier(0.22, 1, 0.36, 1), transform 0.12s ease;
      filter: drop-shadow(0 3px 6px rgba(0,0,0,0.35));
    }
    #demo-cursor.clicking { transform: translate(-3px, -3px) scale(0.84); }
    .demo-ripple {
      position: fixed; width: 46px; height: 46px; margin-left: -23px; margin-top: -23px;
      border-radius: 50%; border: 3px solid #0d7a66; background: rgba(13, 122, 102, 0.16);
      pointer-events: none; z-index: 2147483646; animation: demoRipple 0.65s ease-out forwards;
    }
    @keyframes demoRipple { 0% { transform: scale(0.35); opacity: 0.95; } 100% { transform: scale(1.75); opacity: 0; } }
  `;
  const mount = () => {
    if (!document.head) return;
    if (!document.getElementById('demo-style')) { style.id = 'demo-style'; document.head.appendChild(style); }
    if (!document.getElementById('demo-cursor') && document.body) {
      const c = document.createElement('div');
      c.id = 'demo-cursor';
      c.innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M4 2.5L19.5 11.5L12.2 13.3L9.2 20.5L4 2.5Z" fill="#0d7a66" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/></svg>`;
      document.body.appendChild(c);
    }
  };
  const PII_RE = /(\b\d{2}\s\d{3}\s\d{3}\b|\b\d{2,3}-TN-\d{3,4}\b|\b5005774\b|\b4002190\b|\b3008812\b|Sidi Ammar, Nord Tunisie|Bousalem|Soliman|Mahdia)/;
  const blurPii = () => {
    for (const el of document.querySelectorAll('.sub-cell, .profile-meta span, .profile-title-row .badge-slate, .collector-card .sub-cell, .collector-card strong')) {
      if (el.classList.contains('pii-blur') || el.querySelector('input,button')) continue;
      if (PII_RE.test(el.textContent || '')) el.classList.add('pii-blur');
    }
  };
  window.addEventListener('DOMContentLoaded', () => {
    mount(); blurPii();
    new MutationObserver(() => { mount(); blurPii(); }).observe(document.body, { childList: true, subtree: true });
  });
  window.__moveCursor = (x, y) => { const c = document.getElementById('demo-cursor'); if (c) { c.style.left = `${x}px`; c.style.top = `${y}px`; } };
  window.__clickFx = (x, y) => {
    const c = document.getElementById('demo-cursor');
    if (c) { c.classList.add('clicking'); setTimeout(() => c.classList.remove('clicking'), 150); }
    const r = document.createElement('div');
    r.className = 'demo-ripple'; r.style.left = `${x}px`; r.style.top = `${y}px`;
    document.body.appendChild(r); setTimeout(() => r.remove(), 700);
  };
};

class ClipRecorder {
  constructor(page, id, targetDuration) {
    this.page = page; this.id = id; this.targetDuration = targetDuration;
    this.dir = path.join(FRAMES_TMP, `${id}-v2`);
    this.frames = []; this.events = [];
  }
  now() { return (Date.now() - this.t0) / 1000; }
  async start() {
    fs.rmSync(this.dir, { recursive: true, force: true });
    fs.mkdirSync(this.dir, { recursive: true });
    this.cdp = await this.page.context().newCDPSession(this.page);
    this.t0 = Date.now();
    const f0 = path.join(this.dir, 'f00000.jpg');
    fs.writeFileSync(f0, await this.page.screenshot({ type: 'jpeg', quality: 92 }));
    this.frames.push({ file: f0, t: 0 });
    this.cdp.on('Page.screencastFrame', async ({ data, sessionId }) => {
      const fp = path.join(this.dir, `f${String(this.frames.length).padStart(5, '0')}.jpg`);
      fs.writeFileSync(fp, Buffer.from(data, 'base64'));
      this.frames.push({ file: fp, t: this.now() });
      try { await this.cdp.send('Page.screencastFrameAck', { sessionId }); } catch {}
    });
    await this.cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  }
  async recordBox(sel, kind, label = '') {
    const box = await this.page.locator(sel).first().boundingBox();
    if (!box) return;
    this.events.push({ t: Number(this.now().toFixed(3)), kind, label, x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height), cx: Math.round(box.x + box.width / 2), cy: Math.round(box.y + box.height / 2) });
  }
  async moveTo(sel, ms = 420) {
    const loc = this.page.locator(sel).first();
    await loc.scrollIntoViewIfNeeded().catch(() => {});
    const box = await loc.boundingBox();
    if (!box) return null;
    const cx = Math.round(box.x + box.width / 2), cy = Math.round(box.y + box.height / 2);
    await this.page.evaluate(([x, y]) => window.__moveCursor && window.__moveCursor(x, y), [cx, cy]);
    await this.page.waitForTimeout(ms);
    return { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height), cx, cy };
  }
  async click(sel, label = '', afterMs = 650) {
    const box = await this.moveTo(sel, 380);
    if (!box) return;
    await this.page.evaluate(([x, y]) => window.__clickFx && window.__clickFx(x, y), [box.cx, box.cy]);
    this.events.push({ t: Number(this.now().toFixed(3)), kind: 'click', label, ...box });
    await this.page.locator(sel).first().click();
    await this.page.waitForTimeout(afterMs);
  }
  async waitUntil(s) { const r = s - this.now(); if (r > 0.05) await this.page.waitForTimeout(Math.round(r * 1000)); }
  async stop() {
    const fL = path.join(this.dir, `f${String(this.frames.length).padStart(5, '0')}.jpg`);
    fs.writeFileSync(fL, await this.page.screenshot({ type: 'jpeg', quality: 92 }));
    this.frames.push({ file: fL, t: this.now() });
    try { await this.cdp.send('Page.stopScreencast'); } catch {}
    try { await this.cdp.detach(); } catch {}
    const listPath = path.join(this.dir, 'frames.txt');
    const lines = [];
    for (let i = 0; i < this.frames.length; i++) {
      const cur = this.frames[i];
      const nextT = i + 1 < this.frames.length ? this.frames[i + 1].t : Math.max(this.targetDuration, cur.t + 0.2);
      lines.push(`file '${cur.file}'`, `duration ${Math.max(0.033, nextT - cur.t).toFixed(4)}`);
    }
    lines.push(`file '${this.frames[this.frames.length - 1].file}'`);
    fs.writeFileSync(listPath, lines.join('\n') + '\n');
    execFileSync('ffmpeg', [
      '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listPath,
      '-t', this.targetDuration.toFixed(3), '-r', '30', '-vf', 'scale=1920:1080:flags=lanczos',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
      path.join(CLIPS_DIR, `${this.id}.mp4`),
    ]);
    console.log(`Re-recorded ${this.id}.mp4 (${this.frames.length} raw frames, ${this.events.length} events)`);
    return { id: this.id, duration: this.targetDuration, events: this.events };
  }
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
await context.addInitScript(INIT_SCRIPT);
const meta = JSON.parse(fs.readFileSync(META_OUT, 'utf-8'));

// 01-overview
{
  const page = await context.newPage();
  await page.goto(`${BASE}/?demo=1`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const rec = new ClipRecorder(page, '01-overview', 19.5);
  await rec.start();
  await rec.recordBox('.side-nav', 'focus', 'Navigation');
  await rec.waitUntil(2.6);
  await rec.click('[data-nav="analytics"]', 'Tableau Analytique', 500);
  await rec.waitUntil(4.2);
  await rec.click('[data-nav="collecte"]', 'Saisie Collecte', 500);
  await rec.waitUntil(5.6);
  await rec.click('[data-nav="history"]', 'Historique', 500);
  await rec.waitUntil(6.8);
  await rec.click('[data-nav="rapport"]', 'Rapport Mensuel', 500);
  await rec.waitUntil(8.1);
  await rec.click('[data-nav="quai"]', 'Quai & Débitmètre', 500);
  await rec.waitUntil(9.3);
  await rec.click('[data-nav="clients"]', 'Clients & Ventes', 500);
  await rec.waitUntil(10.5);
  await rec.click('[data-nav="producers"]', 'Producteurs', 500);
  await rec.waitUntil(11.7);
  await rec.click('[data-nav="rapport"]', 'Exports PDF/Excel', 500);
  await rec.moveTo('#btnRapportPdf', 400);
  await rec.recordBox('#btnRapportPdf', 'circle', 'PDF AR/FR');
  await rec.waitUntil(14.5);
  await rec.moveTo('#btnHeaderBackup', 450);
  await rec.recordBox('#btnHeaderBackup', 'circle', 'Sauvegarde 1-clic');
  await rec.waitUntil(19.2);
  meta['01-overview'] = await rec.stop();
  await page.close();
}

// 08-profils (now shows "Historique Financier Complet" with all history preserved!)
{
  const page = await context.newPage();
  await page.goto(`${BASE}/?demo=1`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  await page.click('[data-nav="producers"]');
  await page.waitForTimeout(500);
  await page.fill('#prodSearchInput', 'محمد بن الهادي');
  await page.waitForTimeout(400);
  const rec = new ClipRecorder(page, '08-profils', 19.0);
  await rec.start();
  await rec.click('#producersDirTable a:has-text("محمد بن الهادي")', 'Ouvrir Profil Producteur', 800);
  await rec.recordBox('#profileTimelineTable', 'focus', 'Historique complet');
  await rec.waitUntil(4.5);
  await rec.recordBox('#profileCarriedDebt', 'arrow', 'Dette reportée M+1');
  await rec.waitUntil(7.2);
  await rec.click('#profPayBtn', 'Encaisser Dette', 450);
  await rec.click('[data-pay-amt="100"]', '100 TND', 350);
  await rec.click('#paySaveBtn', 'Valider paiement', 600);
  await rec.waitUntil(11.0);
  await rec.click('#profGoCollector', 'Profil Collecteur Kaled', 800);
  await rec.click('#colProfRouteBtn', 'Feuille Route 3J', 1000);
  await rec.waitUntil(18.6);
  meta['08-profils'] = await rec.stop();
  await page.close();
}

fs.writeFileSync(META_OUT, JSON.stringify(meta, null, 2));
await browser.close();
