// Record crisp 1920x1080 30fps MP4 clips of Horizon Lait in Demo Mode
// using Playwright + CDP screencast, with automatic PII blurring and exact event timestamps.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(process.cwd(), 'demo-video');
const CLIPS_DIR = path.join(ROOT, 'hf', 'assets', 'clips');
const FRAMES_TMP = path.join(ROOT, 'build', 'rec_tmp');
const META_OUT = path.join(ROOT, 'build', 'highlights.json');
fs.mkdirSync(CLIPS_DIR, { recursive: true });
fs.mkdirSync(FRAMES_TMP, { recursive: true });

const BASE = 'http://127.0.0.1:4175';

// Injected into every page: PII blur (phones, plates, supplier codes, address) + virtual cursor
const INIT_SCRIPT = () => {
  const style = document.createElement('style');
  style.textContent = `
    #setSupplierCode, #setAddress, #setPhone,
    #producersDirTable .sub-cell,
    #salesHistoryTable .sub-cell,
    #bonsReceptionTable .sub-cell,
    .pii-blur {
      filter: blur(7px) !important;
      user-select: none !important;
    }
    #demo-cursor {
      position: fixed;
      left: 960px; top: 540px;
      width: 24px; height: 24px;
      pointer-events: none;
      z-index: 2147483647;
      transform: translate(-3px, -3px);
      transition: left 0.38s cubic-bezier(0.22, 1, 0.36, 1), top 0.38s cubic-bezier(0.22, 1, 0.36, 1), transform 0.12s ease;
      filter: drop-shadow(0 3px 6px rgba(0,0,0,0.35));
    }
    #demo-cursor.clicking {
      transform: translate(-3px, -3px) scale(0.84);
    }
    .demo-ripple {
      position: fixed;
      width: 46px; height: 46px;
      margin-left: -23px; margin-top: -23px;
      border-radius: 50%;
      border: 3px solid #0d7a66;
      background: rgba(13, 122, 102, 0.16);
      pointer-events: none;
      z-index: 2147483646;
      animation: demoRipple 0.65s ease-out forwards;
    }
    @keyframes demoRipple {
      0% { transform: scale(0.35); opacity: 0.95; }
      100% { transform: scale(1.75); opacity: 0; }
    }
  `;
  const mount = () => {
    if (!document.head) return;
    document.head.appendChild(style);
    if (!document.getElementById('demo-cursor') && document.body) {
      const c = document.createElement('div');
      c.id = 'demo-cursor';
      c.innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M4 2.5L19.5 11.5L12.2 13.3L9.2 20.5L4 2.5Z" fill="#0d7a66" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/></svg>`;
      document.body.appendChild(c);
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }

  const PII_RE = /(\b\d{2}\s\d{3}\s\d{3}\b|\b\d{2,3}-TN-\d{3,4}\b|\b5005774\b|\b4002190\b|\b3008812\b|Sidi Ammar, Nord Tunisie|Bousalem|Soliman|Mahdia)/;
  const blurPii = () => {
    const els = document.querySelectorAll('.sub-cell, .profile-meta span, .profile-title-row .badge-slate, .collector-card .sub-cell, .collector-card strong, .kpi-sub, .brand-sub');
    for (const el of els) {
      if (el.classList.contains('pii-blur')) continue;
      if (el.querySelector && el.querySelector('input,button')) continue;
      const txt = el.textContent || '';
      if (PII_RE.test(txt)) {
        el.classList.add('pii-blur');
      }
    }
  };
  const mo = new MutationObserver(() => { mount(); blurPii(); });
  window.addEventListener('DOMContentLoaded', () => {
    mount(); blurPii();
    mo.observe(document.body, { childList: true, subtree: true });
  });

  window.__moveCursor = (x, y) => {
    const c = document.getElementById('demo-cursor');
    if (c) { c.style.left = `${x}px`; c.style.top = `${y}px`; }
  };
  window.__clickFx = (x, y) => {
    const c = document.getElementById('demo-cursor');
    if (c) {
      c.classList.add('clicking');
      setTimeout(() => c.classList.remove('clicking'), 150);
    }
    const r = document.createElement('div');
    r.className = 'demo-ripple';
    r.style.left = `${x}px`; r.style.top = `${y}px`;
    document.body.appendChild(r);
    setTimeout(() => r.remove(), 700);
  };
};

class ClipRecorder {
  constructor(page, id, targetDuration) {
    this.page = page;
    this.id = id;
    this.targetDuration = targetDuration;
    this.dir = path.join(FRAMES_TMP, id);
    this.frames = [];
    this.events = [];
    this.t0 = 0;
    this.cdp = null;
  }

  now() {
    return (Date.now() - this.t0) / 1000;
  }

  async start() {
    fs.rmSync(this.dir, { recursive: true, force: true });
    fs.mkdirSync(this.dir, { recursive: true });
    this.cdp = await this.page.context().newCDPSession(this.page);
    this.t0 = Date.now();

    // Capture initial frame immediately
    const initBuf = await this.page.screenshot({ type: 'jpeg', quality: 92 });
    const f0 = path.join(this.dir, 'f00000.jpg');
    fs.writeFileSync(f0, initBuf);
    this.frames.push({ file: f0, t: 0 });

    this.cdp.on('Page.screencastFrame', async ({ data, sessionId }) => {
      const t = this.now();
      const idx = this.frames.length;
      const fp = path.join(this.dir, `f${String(idx).padStart(5, '0')}.jpg`);
      fs.writeFileSync(fp, Buffer.from(data, 'base64'));
      this.frames.push({ file: fp, t });
      try {
        await this.cdp.send('Page.screencastFrameAck', { sessionId });
      } catch {}
    });

    await this.cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 92,
      maxWidth: 1920,
      maxHeight: 1080,
      everyNthFrame: 1,
    });
  }

  async recordBox(selector, kind, label = '') {
    const loc = typeof selector === 'string' ? this.page.locator(selector).first() : selector;
    const box = await loc.boundingBox();
    if (!box) return null;
    const ev = {
      t: Number(this.now().toFixed(3)),
      kind,
      label,
      x: Math.round(box.x),
      y: Math.round(box.y),
      w: Math.round(box.width),
      h: Math.round(box.height),
      cx: Math.round(box.x + box.width / 2),
      cy: Math.round(box.y + box.height / 2),
    };
    this.events.push(ev);
    return ev;
  }

  async moveTo(selector, pauseMs = 450) {
    const loc = typeof selector === 'string' ? this.page.locator(selector).first() : selector;
    await loc.scrollIntoViewIfNeeded().catch(() => {});
    const box = await loc.boundingBox();
    if (!box) return null;
    const cx = Math.round(box.x + box.width / 2);
    const cy = Math.round(box.y + box.height / 2);
    await this.page.evaluate(([x, y]) => window.__moveCursor && window.__moveCursor(x, y), [cx, cy]);
    await this.page.waitForTimeout(pauseMs);
    return { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height), cx, cy };
  }

  async click(selector, label = '', afterMs = 700) {
    const box = await this.moveTo(selector, 420);
    if (!box) return null;
    await this.page.evaluate(([x, y]) => window.__clickFx && window.__clickFx(x, y), [box.cx, box.cy]);
    const ev = { t: Number(this.now().toFixed(3)), kind: 'click', label, ...box };
    this.events.push(ev);
    const loc = typeof selector === 'string' ? this.page.locator(selector).first() : selector;
    await loc.click();
    await this.page.waitForTimeout(afterMs);
    return ev;
  }

  async waitUntil(targetSec) {
    const rem = targetSec - this.now();
    if (rem > 0.05) {
      await this.page.waitForTimeout(Math.round(rem * 1000));
    }
  }

  async stop() {
    // Capture a clean final frame
    const finalT = this.now();
    const lastBuf = await this.page.screenshot({ type: 'jpeg', quality: 92 });
    const fLast = path.join(this.dir, `f${String(this.frames.length).padStart(5, '0')}.jpg`);
    fs.writeFileSync(fLast, lastBuf);
    this.frames.push({ file: fLast, t: finalT });

    try { await this.cdp.send('Page.stopScreencast'); } catch {}
    try { await this.cdp.detach(); } catch {}

    // Build ffmpeg concat list with exact per-frame durations, padded/trimmed to targetDuration
    const listPath = path.join(this.dir, 'frames.txt');
    const lines = [];
    for (let i = 0; i < this.frames.length; i++) {
      const cur = this.frames[i];
      const nextT = i + 1 < this.frames.length ? this.frames[i + 1].t : Math.max(this.targetDuration, cur.t + 0.2);
      const dur = Math.max(0.033, nextT - cur.t);
      lines.push(`file '${cur.file}'`);
      lines.push(`duration ${dur.toFixed(4)}`);
    }
    lines.push(`file '${this.frames[this.frames.length - 1].file}'`);
    fs.writeFileSync(listPath, lines.join('\n') + '\n');

    const outMp4 = path.join(CLIPS_DIR, `${this.id}.mp4`);
    execFileSync('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-f', 'concat', '-safe', '0', '-i', listPath,
      '-t', this.targetDuration.toFixed(3),
      '-r', '30',
      '-vf', 'scale=1920:1080:flags=lanczos',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
      outMp4,
    ]);
    console.log(`Recorded ${this.id}.mp4 (${this.frames.length} raw frames -> ${this.targetDuration.toFixed(2)}s, ${this.events.length} events)`);
    return { id: this.id, duration: this.targetDuration, events: this.events };
  }
}

async function run() {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  await context.addInitScript(INIT_SCRIPT);
  const meta = {};

  // Helper to get a fresh page in Demo Mode
  async function freshDemoPage(navId = null) {
    const page = await context.newPage();
    await page.goto(`${BASE}/?demo=1`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(700);
    if (navId) {
      await page.click(`[data-nav="${navId}"]`);
      await page.waitForTimeout(600);
    }
    return page;
  }

  // 1. INTRO (22.9s): Onboarding -> hover Importer Excel & Mode Démo -> click Mode Démo -> Dashboard overview
  {
    const page = await context.newPage();
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    const rec = new ClipRecorder(page, '00-intro', 23.2);
    await rec.start();
    await rec.waitUntil(2.0);
    await rec.recordBox('.empty-hero', 'focus', 'Bienvenue');
    await rec.waitUntil(6.0);
    await rec.moveTo('#heroImportBtn', 600);
    await rec.recordBox('#heroImportBtn', 'circle', 'Importer Excel');
    await rec.waitUntil(11.0);
    await rec.moveTo('#heroDemoBtn', 600);
    await rec.recordBox('#heroDemoBtn', 'circle', 'Mode Démo');
    await rec.waitUntil(14.0);
    await rec.click('#heroDemoBtn', 'Essayer le Mode Démo', 1200);
    await rec.recordBox('#kpiCreditNext', 'arrow', 'Report auto dettes M+1');
    await rec.waitUntil(18.5);
    await rec.recordBox('.analytics-svg', 'focus', 'Analyses claires');
    await rec.waitUntil(23.0);
    meta['00-intro'] = await rec.stop();
    await page.close();
  }

  // 2. OVERVIEW (17.3s): Sidebar tour across all modules + export & backup buttons
  {
    const page = await freshDemoPage('analytics');
    const rec = new ClipRecorder(page, '01-overview', 17.6);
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
    await rec.waitUntil(17.4);
    meta['01-overview'] = await rec.stop();
    await page.close();
  }

  // 3. ANALYTICS (23.2s): 6 KPIs, arrow on Débitmètre vs Déclaré, circle on Alerts, filter Walid
  {
    const page = await freshDemoPage('analytics');
    const rec = new ClipRecorder(page, '02-analytics', 23.5);
    await rec.start();
    await rec.waitUntil(2.8);
    await rec.moveTo('#kpiTotalLiters', 400);
    await rec.recordBox('#kpiTotalLiters', 'focus', 'Lait Collecté');
    await rec.waitUntil(5.0);
    await rec.moveTo('#kpiDockLiters', 400);
    await rec.recordBox('#kpiDockLiters', 'arrow', 'Débitmètre vs Déclaré');
    await rec.waitUntil(7.4);
    await rec.moveTo('#kpiSoldLiters', 400);
    await rec.recordBox('#kpiSoldLiters', 'focus', 'Lait Vendu Usines');
    await rec.waitUntil(10.5);
    await rec.moveTo('#kpiCreditNext', 400);
    await rec.recordBox('#kpiCreditNext', 'arrow', 'Crédits -> M+1');
    await rec.waitUntil(13.6);
    await rec.moveTo('#analyticsAlertsList', 450);
    await rec.recordBox('#analyticsAlertsList', 'circle', 'Alertes Métier');
    await rec.waitUntil(20.0);
    await rec.click('[data-an-col]:has-text("Walid")', 'Filtre Collecteur Walid', 900);
    await rec.waitUntil(23.3);
    meta['02-analytics'] = await rec.stop();
    await page.close();
  }

  // 4. COLLECTE (19.25s): J10-12 -> 45 / 30 -> total 75 -> Par Jour -> Bilan Mois -> PDF AR/FR -> FR
  {
    const page = await freshDemoPage('collecte');
    const rec = new ClipRecorder(page, '03-collecte', 19.6);
    await rec.start();
    await rec.waitUntil(3.8);
    await rec.click('.block-chip:has-text("J10–12")', 'Tranche J10-12', 450);
    const firstRow = page.locator('#grid3DayTable tbody tr').first();
    const matin = firstRow.locator('input.cell-3day[data-shift="matin"]').first();
    const soir = firstRow.locator('input.cell-3day[data-shift="soir"]').first();
    await rec.click(matin, 'Saisie Matin', 200);
    await matin.fill('45');
    await page.waitForTimeout(300);
    await rec.click(soir, 'Saisie Soir', 200);
    await soir.fill('30');
    await soir.blur();
    await page.waitForTimeout(400);
    await rec.recordBox(firstRow.locator('.col-block-sum'), 'circle', 'Total 75 L');
    await rec.waitUntil(12.5);
    await rec.click('[data-entry-mode="1day"]', 'Par Jour', 900);
    await rec.waitUntil(14.4);
    await rec.click('[data-entry-mode="month"]', 'Bilan Mois', 900);
    await rec.waitUntil(16.2);
    await rec.click('#btnPdfCollecte', 'PDF AR/FR', 900);
    await rec.click('.pdf-preview-overlay .seg-btn[data-lang="fr"]', 'Version Français', 900);
    await rec.waitUntil(19.4);
    meta['03-collecte'] = await rec.stop();
    await page.close();
  }

  // 5. HISTORY (19.13s): Unified list -> Ce Matin -> Tout effacer -> Type Vente Usine -> highlight PDF/Excel/CSV
  {
    const page = await freshDemoPage('history');
    const rec = new ClipRecorder(page, '04-history', 19.4);
    await rec.start();
    await rec.waitUntil(2.5);
    await rec.recordBox('#historyTable', 'focus', 'Journal unifié');
    await rec.waitUntil(6.8);
    await rec.click('button:has-text("Ce Matin")', 'Raccourci Ce Matin', 900);
    await rec.waitUntil(10.0);
    await rec.click('#hPresetClear', 'Tout effacer', 450);
    await rec.moveTo('#hfCategory', 350);
    await rec.recordBox('#hfCategory', 'circle', 'Filtre Type');
    await page.selectOption('#hfCategory', 'sale');
    await page.waitForTimeout(900);
    await rec.waitUntil(15.8);
    await rec.moveTo('#btnHistPdf', 400);
    await rec.recordBox('#btnHistPdf', 'circle', 'Export PDF/Excel/CSV');
    await rec.waitUntil(19.2);
    meta['04-history'] = await rec.stop();
    await page.close();
  }

  // 6. RAPPORT & PAIE (17.95s): Excel RTL -> Français -> Paie & Émargement -> 50 TND Partiel -> Feuille d'Émargement PDF
  {
    const page = await freshDemoPage('rapport');
    const rec = new ClipRecorder(page, '05-rapport', 18.3);
    await rec.start();
    await rec.waitUntil(3.4);
    await rec.recordBox('#excelBilanTable', 'focus', 'Bilan Style Excel');
    await rec.waitUntil(6.4);
    await rec.click('[data-rap-lang="fr"]', 'Basculer Français', 800);
    await rec.waitUntil(8.2);
    await rec.click('[data-rap-tab="paie"]', 'Onglet Paie & Émargement', 700);
    const firstRow = page.locator('#paieTable tbody tr').first();
    await rec.click(firstRow.locator('[data-pay-reste]'), 'Payer producteur', 500);
    await page.fill('#poAmount', '50');
    await page.selectOption('#poMethod', 'cheque');
    await page.fill('#poRef', 'CHQ-505');
    await rec.click('#poSaveBtn', 'Enregistrer paiement', 700);
    await rec.recordBox(page.locator('#paieTable tbody tr').first(), 'circle', 'Statut Partiel');
    await rec.waitUntil(13.8);
    await rec.click('#btnEmargementPdf', 'Feuille d\'Émargement PDF', 1100);
    await rec.click('.pdf-preview-overlay .seg-btn[data-lang="fr"]', 'Émargement FR', 900);
    await rec.waitUntil(18.1);
    meta['05-rapport'] = await rec.stop();
    await page.close();
  }

  // 7. QUAI & DÉBITMÈTRE (12.84s): Simuler Pompe -> stop -> fill 500 / 520 -> live diff -20 L -> Enregistrer
  {
    const page = await freshDemoPage('quai');
    const rec = new ClipRecorder(page, '06-quai', 13.2);
    await rec.start();
    await rec.waitUntil(2.5);
    await rec.click('#btnSimPump', 'Simuler Pompe', 2200);
    await rec.click('#btnSimPump', 'Arrêter Pompe', 450);
    await rec.moveTo('#dockFlowLiters', 300);
    await page.fill('#dockFlowLiters', '500');
    await page.waitForTimeout(350);
    await rec.moveTo('#dockDeclaredLiters', 300);
    await page.fill('#dockDeclaredLiters', '520');
    await page.waitForTimeout(450);
    await rec.recordBox('#dockLiveDiff', 'arrow', 'Écart instantané -20 L');
    await rec.waitUntil(10.8);
    await rec.click('#btnSaveDock', 'Enregistrer Réception Quai', 800);
    await rec.waitUntil(13.0);
    meta['06-quai'] = await rec.stop();
    await page.close();
  }

  // 8. CLIENTS & BONS DE RÉCEPTION (16.08s): Factory cards -> lab badges -> print Bon PDF -> highlight Encaisser
  {
    const page = await freshDemoPage('clients');
    const rec = new ClipRecorder(page, '07-clients', 16.4);
    await rec.start();
    await rec.waitUntil(2.4);
    await rec.recordBox('.collector-card', 'focus', 'Clients Usines');
    await rec.waitUntil(6.8);
    await rec.moveTo('#bonsReceptionTable tbody tr:nth-child(3)', 450);
    await rec.recordBox('#bonsReceptionTable tbody tr:nth-child(3)', 'circle', 'Contrôles Labo DS/MG/H2O');
    await rec.waitUntil(11.8);
    await rec.click('#bonsReceptionTable [data-print-bon]', 'Imprimer Bon de Réception', 1300);
    await rec.waitUntil(16.2);
    meta['07-clients'] = await rec.stop();
    await page.close();
  }

  // 9. PROFILS PRODUCTEURS & COLLECTEURS (14.38s): Producer profile -> 1-click payment 100 TND -> Collector profile -> Feuille Route 3J
  {
    const page = await freshDemoPage('producers');
    await page.fill('#prodSearchInput', 'محمد بن الهادي');
    await page.waitForTimeout(400);
    const rec = new ClipRecorder(page, '08-profils', 14.7);
    await rec.start();
    await rec.click('#producersDirTable a:has-text("محمد بن الهادي")', 'Ouvrir Profil Producteur', 800);
    await rec.recordBox('#profileTimelineTable', 'focus', 'Historique 6 mois');
    await rec.waitUntil(4.2);
    await rec.recordBox('#profileCarriedDebt', 'arrow', 'Dette reportée M+1');
    await rec.waitUntil(6.4);
    await rec.click('#profPayBtn', 'Encaisser Dette', 450);
    await rec.click('[data-pay-amt="100"]', '100 TND', 350);
    await rec.click('#paySaveBtn', 'Valider paiement', 600);
    await rec.waitUntil(9.8);
    await rec.click('#profGoCollector', 'Profil Collecteur Kaled', 800);
    await rec.click('#colProfRouteBtn', 'Feuille Route 3J', 1000);
    await rec.waitUntil(14.5);
    meta['08-profils'] = await rec.stop();
    await page.close();
  }

  // 10. PARAMÈTRES & SÉCURITÉ (16.99s): Tarifs (PII blurred) -> 1-click backup -> Excel import modal -> Mode Démo -> Guide
  {
    const page = await freshDemoPage('settings');
    const rec = new ClipRecorder(page, '09-settings', 17.3);
    await rec.start();
    await rec.waitUntil(2.8);
    await rec.moveTo('#btnBackupNow', 400);
    await rec.click('#btnBackupNow', 'Sauvegarder Maintenant (1-Clic)', 900);
    await rec.waitUntil(6.8);
    await rec.click('#btnSettingsImportExcel', 'Importer Excel', 1500);
    await rec.click('[data-close-modal]', 'Fermer Import', 500);
    await rec.waitUntil(10.0);
    await rec.moveTo('#btnReloadDemo', 400).catch(() => {});
    await rec.recordBox('.settings-card:has-text("Mode Démonstration")', 'circle', 'Mode Démo Isolé').catch(() => {});
    await rec.waitUntil(13.0);
    await rec.click('#btnHeaderGuide', 'Guides interactifs', 600);
    await rec.click('[data-start-guide="add-producer"]', 'Guide Étape 1/3', 900);
    await rec.waitUntil(17.1);
    meta['09-settings'] = await rec.stop();
    await page.close();
  }

  // Also save 4 clean blurred still screenshots for the Recap montage!
  const stillsDir = path.join(ROOT, 'hf', 'assets', 'stills');
  fs.mkdirSync(stillsDir, { recursive: true });
  {
    const page = await freshDemoPage('analytics');
    await page.evaluate(() => { const c = document.getElementById('demo-cursor'); if (c) c.style.display = 'none'; });
    await page.screenshot({ path: path.join(stillsDir, 'recap-analytics.jpg'), type: 'jpeg', quality: 92 });
    await page.click('[data-nav="collecte"]'); await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(stillsDir, 'recap-collecte.jpg'), type: 'jpeg', quality: 92 });
    await page.click('[data-nav="rapport"]'); await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(stillsDir, 'recap-rapport.jpg'), type: 'jpeg', quality: 92 });
    await page.click('[data-nav="clients"]'); await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(stillsDir, 'recap-clients.jpg'), type: 'jpeg', quality: 92 });
    await page.close();
  }

  fs.writeFileSync(META_OUT, JSON.stringify(meta, null, 2));
  await browser.close();
  console.log('ALL CLIPS RECORDED SUCCESSFULLY.');
}

run().catch((e) => { console.error(e); process.exit(1); });
