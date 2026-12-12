// Exploration: full-page screenshots of every screen in Demo Mode
import { chromium } from '@playwright/test';
const out = process.argv[2];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.goto('http://127.0.0.1:4175/');
await p.waitForTimeout(800);
await p.screenshot({ path: `${out}/00-onboarding.png` });
await p.goto('http://127.0.0.1:4175/?demo=1');
await p.waitForTimeout(1500);
for (const id of ['analytics','collecte','history','rapport','quai','clients','producers','collectors','settings']) {
  await p.click(`[data-nav="${id}"]`);
  await p.waitForTimeout(900);
  await p.screenshot({ path: `${out}/${id}.png` });
  await p.screenshot({ path: `${out}/${id}-full.png`, fullPage: true });
}
await b.close();
