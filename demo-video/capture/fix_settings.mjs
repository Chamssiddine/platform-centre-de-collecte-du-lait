import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(process.cwd(), 'demo-video');
const CLIPS_DIR = path.join(ROOT, 'hf', 'assets', 'clips');
const DIR = path.join(ROOT, 'build', 'rec_tmp', '09-settings-fix');
const META_OUT = path.join(ROOT, 'build', 'highlights.json');
fs.rmSync(DIR, { recursive: true, force: true });
fs.mkdirSync(DIR, { recursive: true });

const INIT_SCRIPT = () => {
  const style = document.createElement('style');
  style.textContent = `
    #setSupplierCode, #setAddress, #setPhone, .pii-blur { filter: blur(7px) !important; user-select: none !important; }
    #demo-cursor { position: fixed; left: 960px; top: 540px; width: 24px; height: 24px; pointer-events: none; z-index: 2147483647; transform: translate(-3px, -3px); transition: left 0.38s cubic-bezier(0.22, 1, 0.36, 1), top 0.38s cubic-bezier(0.22, 1, 0.36, 1), transform 0.12s ease; filter: drop-shadow(0 3px 6px rgba(0,0,0,0.35)); }
    #demo-cursor.clicking { transform: translate(-3px, -3px) scale(0.84); }
    .demo-ripple { position: fixed; width: 46px; height: 46px; margin-left: -23px; margin-top: -23px; border-radius: 50%; border: 3px solid #0d7a66; background: rgba(13, 122, 102, 0.16); pointer-events: none; z-index: 2147483646; animation: demoRipple 0.65s ease-out forwards; }
    @keyframes demoRipple { 0% { transform: scale(0.35); opacity: 0.95; } 100% { transform: scale(1.75); opacity: 0; } }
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
  window.addEventListener('DOMContentLoaded', () => { mount(); new MutationObserver(mount).observe(document.body, { childList: true, subtree: true }); });
  window.__moveCursor = (x, y) => { const c = document.getElementById('demo-cursor'); if (c) { c.style.left = `${x}px`; c.style.top = `${y}px`; } };
  window.__clickFx = (x, y) => { const c = document.getElementById('demo-cursor'); if (c) { c.classList.add('clicking'); setTimeout(() => c.classList.remove('clicking'), 150); } const r = document.createElement('div'); r.className = 'demo-ripple'; r.style.left = `${x}px`; r.style.top = `${y}px`; document.body.appendChild(r); setTimeout(() => r.remove(), 700); };
};

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
await context.addInitScript(INIT_SCRIPT);
const page = await context.newPage();
await page.goto('http://127.0.0.1:4175/?demo=1', { waitUntil: 'networkidle' });
await page.waitForTimeout(700);
await page.click('[data-nav="settings"]');
await page.waitForTimeout(700);

const cdp = await context.newCDPSession(page);
const frames = [];
const events = [];
const t0 = Date.now();
const now = () => (Date.now() - t0) / 1000;

const f0 = path.join(DIR, 'f00000.jpg');
fs.writeFileSync(f0, await page.screenshot({ type: 'jpeg', quality: 92 }));
frames.push({ file: f0, t: 0 });
cdp.on('Page.screencastFrame', async ({ data, sessionId }) => {
  const fp = path.join(DIR, `f${String(frames.length).padStart(5, '0')}.jpg`);
  fs.writeFileSync(fp, Buffer.from(data, 'base64'));
  frames.push({ file: fp, t: now() });
  try { await cdp.send('Page.screencastFrameAck', { sessionId }); } catch {}
});
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });

async function moveTo(sel, ms = 400) {
  const loc = page.locator(sel).first();
  await loc.scrollIntoViewIfNeeded();
  const box = await loc.boundingBox();
  const cx = Math.round(box.x + box.width / 2), cy = Math.round(box.y + box.height / 2);
  await page.evaluate(([x, y]) => window.__moveCursor(x, y), [cx, cy]);
  await page.waitForTimeout(ms);
  return { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height), cx, cy };
}
async function click(sel, label, after = 650) {
  const b = await moveTo(sel, 380);
  await page.evaluate(([x, y]) => window.__clickFx(x, y), [b.cx, b.cy]);
  events.push({ t: Number(now().toFixed(3)), kind: 'click', label, ...b });
  await page.locator(sel).first().click();
  await page.waitForTimeout(after);
}
async function waitUntil(s) { const r = s - now(); if (r > 0.05) await page.waitForTimeout(Math.round(r * 1000)); }

await waitUntil(3.2);
await click('#btnBackupNow', 'Sauvegarde 1-Clic', 900);
await waitUntil(7.0);
await click('#btnSettingsImportExcel', 'Importer Excel', 1600);
await click('[data-close-modal]', 'Fermer Import', 450);
await waitUntil(10.0);
const demoBox = await moveTo('#btnExitDemoMode', 450);
events.push({ t: Number(now().toFixed(3)), kind: 'circle', label: 'Mode Démo Isolé', ...demoBox });
await waitUntil(13.2);
await click('#btnHeaderGuide', 'Guides interactifs', 600);
await click('[data-start-guide="add-producer"]', 'Guide Étape 1/3', 900);
await waitUntil(17.2);

const fL = path.join(DIR, `f${String(frames.length).padStart(5, '0')}.jpg`);
fs.writeFileSync(fL, await page.screenshot({ type: 'jpeg', quality: 92 }));
frames.push({ file: fL, t: now() });
try { await cdp.send('Page.stopScreencast'); } catch {}

const targetDur = 17.3;
const lines = [];
for (let i = 0; i < frames.length; i++) {
  const cur = frames[i];
  const nextT = i + 1 < frames.length ? frames[i + 1].t : Math.max(targetDur, cur.t + 0.2);
  lines.push(`file '${cur.file}'`, `duration ${Math.max(0.033, nextT - cur.t).toFixed(4)}`);
}
lines.push(`file '${frames[frames.length - 1].file}'`);
fs.writeFileSync(path.join(DIR, 'frames.txt'), lines.join('\n') + '\n');
execFileSync('ffmpeg', [
  '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(DIR, 'frames.txt'),
  '-t', targetDur.toFixed(3), '-r', '30', '-vf', 'scale=1920:1080:flags=lanczos',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
  path.join(CLIPS_DIR, '09-settings.mp4'),
]);

const meta = JSON.parse(fs.readFileSync(META_OUT, 'utf-8'));
meta['09-settings'] = { id: '09-settings', duration: targetDur, events };
fs.writeFileSync(META_OUT, JSON.stringify(meta, null, 2));
await browser.close();
console.log(`Re-recorded 09-settings.mp4 (${frames.length} raw frames, ${events.length} events)`);
