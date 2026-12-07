import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

test.describe('Horizon Lait (Standalone Milk App) — Full E2E Suite', () => {
  test('1. Onboarding -> Demo Load -> Analytics Dashboard KPIs, Chart, Reconciliation & Alerts', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.empty-hero h2')).toContainText('Horizon Lait');

    // Load demo data
    await page.click('#heroDemoBtn');
    await expect(page.locator('#kpiTotalLiters')).toContainText('L');
    await expect(page.locator('#kpiDockLiters')).toContainText('L');
    await expect(page.locator('#kpiSoldLiters')).toContainText('2750 L');
    await expect(page.locator('#kpiCreditNext')).toContainText('TND');

    // Verify daily SVG chart, Owner Executive Analytics & business alerts rendered
    await expect(page.locator('.analytics-svg rect')).not.toHaveCount(0);
    await expect(page.locator('#ownerProfitCard')).toBeVisible();
    await expect(page.locator('#kpiOwnerNetProfit')).toContainText('TND');
    await expect(page.locator('#kpiOwnerDailyAvg')).toContainText('L/j');
    await expect(page.locator('#topProducersCard tbody tr')).toHaveCount(5);
    await expect(page.locator('#analyticsAlertsList')).toContainText('Kaled');
    await expect(page.locator('#analyticsAlertsList')).toContainText('inactif');

    // Filter analytics by collector Walid
    await page.click('[data-an-col]:has-text("Walid")');
    await expect(page.locator('#kpiTotalLiters')).toContainText('L');
  });

  test('2. 3-Day Matin/Soir Entry Grid, Reload Persistence, 1-Day Mode & Bilan Mensuel PDF/Excel', async ({ page }) => {
    await page.goto('/?demo=1');
    await page.click('[data-nav="collecte"]');
    await expect(page.locator('#grid3DayTable')).toBeVisible();

    // Switch to block J10–12 (empty block in demo) and enter Matin=45 and Soir=30 for first producer
    await page.click('.block-chip:has-text("J10–12")');
    const firstRow = page.locator('#grid3DayTable tbody tr').first();
    const firstMatin = firstRow.locator('input.cell-3day[data-shift="matin"]').first();
    const firstSoir = firstRow.locator('input.cell-3day[data-shift="soir"]').first();

    await firstMatin.fill('45');
    await firstMatin.press('Tab');
    await firstSoir.fill('30');
    await firstSoir.blur();

    await expect(firstRow.locator('.col-block-sum')).toHaveText('75');

    // Reload page and confirm persistence in IndexedDB
    await page.reload();
    await page.click('[data-nav="collecte"]');
    await page.click('.block-chip:has-text("J10–12")');
    const persistedRow = page.locator('#grid3DayTable tbody tr').first();
    await expect(persistedRow.locator('input.cell-3day[data-shift="matin"]').first()).toHaveValue('45');
    await expect(persistedRow.locator('input.cell-3day[data-shift="soir"]').first()).toHaveValue('30');
    await expect(persistedRow.locator('.col-block-sum')).toHaveText('75');

    // Switch to 1-Day mode
    await page.click('[data-entry-mode="1day"]');
    await expect(page.locator('#grid1DayTable')).toBeVisible();

    // Switch to Bilan Mensuel (11 columns) and test Arabic & French PDF preview
    await page.click('[data-entry-mode="month"]');
    await expect(page.locator('#bilanMonthlyTable')).toBeVisible();
    await page.click('#btnPdfCollecte');
    await expect(page.locator('.pdf-preview-overlay')).toBeVisible();
    const frame = page.frameLocator('#pdfFrame');
    await expect(frame.locator('body')).toContainText('كشف جمع الحليب الشهري');
    await page.click('.pdf-preview-overlay .seg-btn[data-lang="fr"]');
    await expect(frame.locator('body')).toContainText('Relevé Mensuel de Collecte de Lait');
    await page.click('#pdfCloseBtn');
  });

  test('3. Quai & Débitmètre: Flowmeter vs Collector-Declared Variance & Dairy Factory Milk Sale', async ({ page }) => {
    await page.goto('/?demo=1');
    await page.click('[data-nav="quai"]');

    // Record a dock receipt with Flowmeter = 500 L vs Collector-Declared = 520 L (-20 L / -3.85%)
    await page.fill('#dockFlowLiters', '500');
    await page.fill('#dockDeclaredLiters', '520');
    await expect(page.locator('#dockLiveDiff')).toContainText('-20 L');
    await page.fill('#dockTemp', '4.2');
    await page.fill('#dockDens', '1.031');
    await page.fill('#dockNote', 'Test Quai E2E');
    await page.click('#btnSaveDock');
    await expect(page.locator('#dockHistoryTable')).toContainText('Test Quai E2E');

    // Record a Dairy Factory Milk Sale
    await page.fill('#saleBuyer', 'Natilait E2E');
    await page.fill('#saleLiters', '500');
    await page.fill('#salePrice', '1.520');
    await expect(page.locator('#saleTotalPreview')).toContainText('760.000 TND');
    await page.click('#btnSaveSale');
    await expect(page.locator('#salesHistoryTable')).toContainText('Natilait E2E');

    // Verify Analytics reflects the updated sold liters (2750 + 500 = 3250 L)
    await page.click('[data-nav="analytics"]');
    await expect(page.locator('#kpiSoldLiters')).toContainText('3250 L');
  });

  test('4. Producer Profile 6-Month Rollover, 1-Click Debt Payment & Collector Profile Route Sheet', async ({ page }) => {
    await page.goto('/?demo=1');

    // Navigate to Producers -> Open profile of محمد بن الهادي (carries 386.960 TND debt from previous month!)
    await page.click('[data-nav="producers"]');
    await page.fill('#prodSearchInput', 'محمد بن الهادي');
    await page.click('#producersDirTable a:has-text("محمد بن الهادي")');

    await expect(page.locator('#profileProdName')).toContainText('محمد بن الهادي');
    await expect(page.locator('#profileCarriedDebt')).toContainText('386.960 TND');
    await expect(page.locator('#profileTimelineTable tbody tr')).toHaveCount(6);

    const beforeNextDebtText = await page.locator('#profileNextMonthDebt').textContent();
    const beforeNextDebt = parseFloat((beforeNextDebtText || '0').replace(/[^\d.]/g, ''));
    expect(beforeNextDebt).toBeGreaterThan(100);

    // 1-Click Cash Payment of 100 TND
    await page.click('#profPayBtn');
    await page.click('[data-pay-amt="100"]');
    await page.click('#paySaveBtn');

    // Next month debt immediately drops by exactly 100 TND!
    await expect(page.locator('#profileNextMonthDebt')).toContainText((beforeNextDebt - 100).toFixed(3));

    // Jump to Collector Profile from badge inside Producer Profile
    await page.click('#profGoCollector');
    await expect(page.locator('#profileColName')).toContainText('Kaled');

    // Open 3-Day Route Sheet PDF preview
    await page.click('#colProfRouteBtn');
    await expect(page.locator('.pdf-preview-overlay')).toBeVisible();
    await expect(page.frameLocator('#pdfFrame').locator('body')).toContainText('Kaled');
    await page.click('#pdfCloseBtn');
  });

  test('5. Excel Import (Novembre 2026-.xlsx or CSV) imports collectors/producers and rolls Crédit to next month', async ({ page }) => {
    await page.goto('/');
    await page.click('#heroImportBtn');

    // Prefer the real Novembre 2026-.xlsx workbook if present, otherwise use a synthetic CSV fixture
    const realXlsx = path.resolve(process.cwd(), 'Novembre 2026-.xlsx');
    const realXlsxParent = path.resolve(process.cwd(), '..', 'Novembre 2026-.xlsx');
    const xlsxFile = fs.existsSync(realXlsx) ? realXlsx : (fs.existsSync(realXlsxParent) ? realXlsxParent : null);

    if (xlsxFile) {
      await page.setInputFiles('#excelFileInput', xlsxFile);
      await expect(page.locator('#excelTargetMonth')).toHaveValue('2026-11');
      await expect(page.locator('#excelSheetsTbody tr')).not.toHaveCount(0);
    } else {
      const csv = [
        'Producteur;Code;Litres;Montant;5N;7N;Aliment;Avance;Dette;Reste;Crédit',
        'Test Fermier;999;100;134.000;0;4;288.000;0;50.000;0;204.000',
      ].join('\n');
      await page.setInputFiles('#excelFileInput', {
        name: 'Novembre 2026.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(csv, 'utf-8'),
      });
      await expect(page.locator('#excelTargetMonth')).toHaveValue('2026-11');
    }

    await page.click('#excelConfirmBtn');

    // App automatically switches to Novembre 2026 with imported analytics
    await expect(page.locator('#monthLabelDisplay')).toContainText('Novembre 2026');
    const novCreditText = await page.locator('#kpiCreditNext').textContent();
    const novCredit = parseFloat((novCreditText || '0').replace(/[^\d.]/g, ''));
    expect(novCredit).toBeGreaterThan(0);

    // Click Next Month (Décembre 2026) -> verify Crédit rolled over automatically as carried Debt!
    await page.click('#btnNextMonth');
    await expect(page.locator('#monthLabelDisplay')).toContainText('Décembre 2026');
    await expect(page.locator('#kpiCreditNext')).toContainText(novCredit.toFixed(3));
  });

  test('6. Clients & Bons de Réception Lait Frais: Full CLN Receipt, Lab Quality (DS/MG/H2O), PDF & Client Payment', async ({ page }) => {
    await page.goto('/?demo=1');
    await page.click('[data-nav="clients"]');
    await expect(page.locator('#bonsReceptionTable')).toBeVisible();

    // Create a new Client (Dairy Company)
    await page.click('#btnNewClient');
    await page.fill('#clName', 'Laiterie Sidi Bouzid');
    await page.fill('#clShort', 'LSB');
    await page.fill('#clSupCode', '5009999');
    await page.fill('#clPrice', '1.500');
    await page.click('#clSaveBtn');

    // Open the new Client Profile
    await page.click('.collector-card:has-text("Laiterie Sidi Bouzid")');
    await expect(page.locator('#profileClientName')).toContainText('Laiterie Sidi Bouzid');

    // Create a full Bon de Réception Lait Frais matching the real CLN paper slip fields
    await page.click('#clProfNewBonBtn');
    await expect(page.locator('#brSupCode')).toHaveValue('5009999');
    await page.fill('#brBonNum', '2');
    await page.fill('#brOlNum', '26008507');
    await page.fill('#brStart', '23:10');
    await page.fill('#brEnd', '23:40');
    await page.fill('#brLiters', '15017');
    await page.fill('#brRejected', '120');
    await page.fill('#brTank', 'USINE');
    await page.fill('#brDens', '1.0255');
    await page.selectOption('#brDensSt', 'F');
    await page.fill('#brFat', '35.25');
    await page.selectOption('#brFatSt', 'P');
    await page.fill('#brWater', '10.57');
    await page.selectOption('#brWaterSt', 'P');
    await page.selectOption('#brDockBay', '1');
    await page.selectOption('#brFillLevel', 'P');
    await page.check('#brClean');
    await page.check('#brRinse');
    await page.click('#brSaveBtn');

    // Verify Bon appears with exact quantities, lab badges, and receivable balance (15017 * 1.5 = 22525.500 TND)
    await expect(page.locator('#clientProfileBonsTable')).toContainText('26008507');
    await expect(page.locator('#clientProfileBonsTable')).toContainText('15017 L');
    await expect(page.locator('#clientProfileBonsTable')).toContainText('120 L');
    await expect(page.locator('#profileClientReceivable')).toContainText('22525.500 TND');

    // Preview official Bon de Réception PDF (French + Arabic)
    await page.click('#clientProfileBonsTable [data-print-bon]');
    await expect(page.locator('.pdf-preview-overlay')).toBeVisible();
    const frame = page.frameLocator('#pdfFrame');
    await expect(frame.locator('body')).toContainText('BON DE RECEPTION LAIT FRAIS');
    await expect(frame.locator('body')).toContainText('26008507');
    await expect(frame.locator('body')).toContainText('15017');
    await page.click('.pdf-preview-overlay .seg-btn[data-lang="ar"]');
    await expect(frame.locator('body')).toContainText('وصل استلام حليب طازج');
    await page.click('#pdfCloseBtn');

    // Record a 10,000 TND client wire payment -> receivable balance drops to 12,525.500 TND
    await page.click('#clProfPayBtn');
    await page.fill('#cpAmount', '10000');
    await page.fill('#cpRef', 'VIR-LSB-001');
    await page.click('#cpSaveBtn');
    await expect(page.locator('#profileClientReceivable')).toContainText('12525.500 TND');
  });

  test('7. Demo in Settings (Non-Destructive Sandbox), 1-Click/Daily Backup, Safe Reset & Step-by-Step Guides', async ({ page }) => {
    await page.goto('/');

    // 1. Demo button is NOT in the topbar
    await expect(page.locator('#btnHeaderDemo')).toHaveCount(0);

    // 2. Add a REAL producer in production DB
    await page.click('[data-nav="producers"]');
    await page.click('#btnNewProducerDir');
    await page.fill('#prodCode', '888');
    await page.fill('#prodName', 'Producteur Réel Protégé');
    await page.click('#prodSaveBtn');
    await expect(page.locator('#producersDirTable')).toContainText('Producteur Réel Protégé');

    // 3. Create a 1-Click Backup from the topbar & verify it appears in Settings Vault + schedule config
    await page.click('#btnHeaderBackup');
    await page.click('[data-nav="settings"]');
    await expect(page.locator('#backupHistoryTable')).toContainText('Manuel (1-Clic)');
    await expect(page.locator('#backupHistoryTable')).toContainText('1 prod');

    await page.fill('#setAutoBackupTime', '19:30');
    await page.selectOption('#setBackupRetention', '30');
    await page.click('#btnSaveBackupSchedule');

    // 4. Enter Isolated Demo Mode from Settings -> Demo banner appears, real data stays untouched!
    await page.click('#btnEnterDemoMode');
    await expect(page.locator('#demoModeBanner')).toBeVisible();
    await page.click('[data-nav="producers"]');
    await expect(page.locator('#producersDirTable')).toContainText('فوزي بن احمد');
    await expect(page.locator('#producersDirTable')).not.toContainText('Producteur Réel Protégé');

    // 5. Exit Demo Mode via Banner -> Real producer is 100% intact!
    await page.click('#btnExitDemoBanner');
    await expect(page.locator('#demoModeBanner')).toHaveCount(0);
    await expect(page.locator('#producersDirTable')).toContainText('Producteur Réel Protégé');

    // 6. Verify Safe Reset requires typing "EFFACER" before unlocking
    await page.click('[data-nav="settings"]');
    await page.click('#btnSettingsReset');
    await expect(page.locator('#btnConfirmSafeReset')).toBeDisabled();
    await page.fill('#confirmResetWord', 'NON');
    await expect(page.locator('#btnConfirmSafeReset')).toBeDisabled();
    await page.fill('#confirmResetWord', 'EFFACER');
    await expect(page.locator('#btnConfirmSafeReset')).toBeEnabled();
    await page.click('[data-close-modal]');

    // 7. Launch Interactive Step-by-Step Guide from Topbar
    await page.click('#btnHeaderGuide');
    await expect(page.locator('#guidesMenuList')).toBeVisible();
    await page.click('[data-start-guide="add-producer"]');
    await expect(page.locator('#guideFloatingCard')).toBeVisible();
    await expect(page.locator('#guideFloatingCard')).toContainText('Étape 1 / 3');
    await page.click('#guideNextBtn');
    await expect(page.locator('#guideFloatingCard')).toContainText('Étape 2 / 3');
    await page.click('#guideCloseBtn');
    await expect(page.locator('#guideFloatingCard')).toHaveCount(0);
  });

  test('8. Improved Historique (Presets, Shift/Category Filters, PDF) & Rapport Mensuel (Excel Style Bilan)', async ({ page }) => {
    await page.goto('/?demo=1');

    // 1. Historique: verify unified table, shift filter (Matin vs Soir), category filter & PDF export
    await page.click('[data-nav="history"]');
    await expect(page.locator('#historyTable')).toBeVisible();
    await expect(page.locator('#histSumMilk')).not.toHaveText('0 L');

    await page.selectOption('#hfShift', 'matin');
    await expect(page.locator('#historyTable tbody')).not.toContainText('Soir');

    await page.click('#hPresetClear');
    await page.selectOption('#hfCategory', 'sale');
    await expect(page.locator('#historyTable tbody')).toContainText('Centrale Laitière du Nord');

    await page.click('#btnHistPdf');
    await expect(page.locator('.pdf-preview-overlay')).toBeVisible();
    await expect(page.frameLocator('#pdfFrame').locator('body')).toContainText('Centrale Laitière du Nord');
    await page.click('#pdfCloseBtn');

    // 2. Rapport Mensuel: verify Excel-style RTL Arabic Bilan (cyan Code, yellow Dette, red Crédit), collector tabs & PDF preview
    await page.click('[data-nav="rapport"]');
    await expect(page.locator('#excelBilanTable')).toBeVisible();
    await expect(page.locator('#excelBilanTable')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('#excelBilanTable thead .ex-hdr-dette')).toContainText('الدين');
    await expect(page.locator('#excelBilanTable thead .ex-hdr-credit')).toContainText('الكريدي');
    await expect(page.locator('#excelBilanTable tbody .ex-code-cell').first()).toBeVisible();
    await expect(page.locator('#excelBilanTable tbody .ex-credit-cell').first()).toBeVisible();

    // Filter to collector Walid sheet
    await page.click('[data-rap-col]:has-text("Walid")');
    await expect(page.locator('#excelBilanTable tbody')).toContainText('جيلاني النهدي');

    // Switch sheet view to French LTR
    await page.click('[data-rap-lang="fr"]');
    await expect(page.locator('#excelBilanTable')).toHaveAttribute('dir', 'ltr');
    await expect(page.locator('#excelBilanTable thead .ex-hdr-credit')).toContainText('Crédit');

    // Preview Excel-style PDF
    await page.click('#btnRapportPdf');
    await expect(page.locator('.pdf-preview-overlay')).toBeVisible();
    await expect(page.frameLocator('#pdfFrame').locator('body')).toContainText('Walid');
    await page.click('#pdfCloseBtn');
  });

  test('9. Clôture & Paie Mensuelle: Partial/Full Payout, Batch Payout & Printable Feuille d’Émargement PDF', async ({ page }) => {
    await page.goto('/?demo=1');
    await page.click('[data-nav="rapport"]');
    await page.click('[data-rap-tab="paie"]');
    await expect(page.locator('#paieTable')).toBeVisible();

    // Filter to collector Walid
    await page.click('[data-rap-col]:has-text("Walid")');
    const firstRow = page.locator('#paieTable tbody tr').first();
    await expect(firstRow).toContainText('À payer');

    // Partial payout of 50 TND by check -> status becomes "Partiel"
    await firstRow.locator('[data-pay-reste]').click();
    await page.fill('#poAmount', '50');
    await page.selectOption('#poMethod', 'cheque');
    await page.fill('#poRef', 'CHQ-505');
    await page.click('#poSaveBtn');
    await expect(page.locator('#paieTable tbody tr').first()).toContainText('Partiel');
    await expect(page.locator('#paieTable tbody tr').first()).toContainText('CHQ-505');

    // Batch payout remaining producers for Walid -> Reste en Caisse drops to 0.000 TND!
    await page.click('#btnBatchPayout');
    await page.click('#bpConfirmBtn');
    await expect(page.locator('#paieTotalUnpaid')).toContainText('0.000 TND');

    // Preview printable Feuille d'Émargement PDF (Arabic RTL + French LTR)
    await page.click('#btnEmargementPdf');
    await expect(page.locator('.pdf-preview-overlay')).toBeVisible();
    const frame = page.frameLocator('#pdfFrame');
    await expect(frame.locator('body')).toContainText('الإمضاء');
    await expect(frame.locator('body')).toContainText('Walid');
    await page.click('.pdf-preview-overlay .seg-btn[data-lang="fr"]');
    await expect(frame.locator('body')).toContainText("Feuille d'Émargement");
    await expect(frame.locator('body')).toContainText('Signature');
    await page.click('#pdfCloseBtn');
  });

  test('10. OTA Auto-Updates (Topbar Update Button) & 1-Click Version Rollback with Safety Backup', async ({ page }) => {
    await page.addInitScript(() => {
      let statusCb: ((p: any) => void) | null = null;
      const calls: { download: number; install: number; rollback: any[] } = {
        download: 0,
        install: 0,
        rollback: [],
      };
      (window as any).__otaCalls = calls;
      (window as any).__emitUpdateStatus = (payload: any) => {
        if (statusCb) statusCb(payload);
      };
      (window as any).electronAPI = {
        getAppVersion: async () => '1.0.1',
        checkForUpdates: async () => {
          if (statusCb) {
            statusCb({
              status: 'available',
              availableVersion: '1.0.2',
              message: 'Nouvelle version v1.0.2 disponible !',
            });
          }
          return { ok: true };
        },
        downloadUpdate: async () => {
          calls.download += 1;
          if (statusCb) {
            statusCb({
              status: 'downloading',
              availableVersion: '1.0.2',
              percent: 65,
              message: 'Téléchargement 65%...',
            });
          }
          return { ok: true };
        },
        installUpdateNow: async () => {
          calls.install += 1;
          return { ok: true };
        },
        listReleases: async () => ({
          ok: true,
          currentVersion: '1.0.1',
          releases: [
            {
              tag: 'v1.0.2',
              version: '1.0.2',
              name: 'Horizon Lait v1.0.2',
              publishedAt: '2026-12-10T10:00:00Z',
              notes: 'New features',
              downloadUrl: 'https://example.com/Horizon-Lait-Setup-1.0.2.exe',
              filename: 'Horizon-Lait-Setup-1.0.2.exe',
              sizeBytes: 85_000_000,
              relation: 'newer',
            },
            {
              tag: 'v1.0.1',
              version: '1.0.1',
              name: 'Horizon Lait v1.0.1',
              publishedAt: '2026-12-08T10:00:00Z',
              notes: 'Current version',
              downloadUrl: 'https://example.com/Horizon-Lait-Setup-1.0.1.exe',
              filename: 'Horizon-Lait-Setup-1.0.1.exe',
              sizeBytes: 84_000_000,
              relation: 'current',
            },
            {
              tag: 'v1.0.0',
              version: '1.0.0',
              name: 'Horizon Lait v1.0.0',
              publishedAt: '2026-12-01T10:00:00Z',
              notes: 'Initial release',
              downloadUrl: 'https://example.com/Horizon-Lait-Setup-1.0.0.exe',
              filename: 'Horizon-Lait-Setup-1.0.0.exe',
              sizeBytes: 83_000_000,
              relation: 'older',
            },
          ],
        }),
        rollbackToRelease: async (payload: any) => {
          calls.rollback.push(payload);
          return { ok: true };
        },
        onUpdateStatus: (cb: (p: any) => void) => {
          statusCb = cb;
          (window as any).__otaListenerReady = true;
          return () => { statusCb = null; };
        },
      };
    });

    await page.goto('/');
    await expect(page.locator('.topbar')).toBeVisible();
    await page.waitForFunction(() => (window as any).__otaListenerReady === true);

    // Initially no topbar update button until update is detected
    await expect(page.locator('#btnHeaderUpdate')).toHaveCount(0);

    // Trigger available update event -> Topbar Update button appears immediately
    await page.evaluate(() => {
      (window as any).__emitUpdateStatus({
        status: 'available',
        availableVersion: '1.0.2',
        message: 'Nouvelle version v1.0.2 disponible !',
      });
    });
    await expect(page.locator('#btnHeaderUpdate')).toBeVisible();
    await expect(page.locator('#btnHeaderUpdate')).toContainText('Mettre à jour v1.0.2');

    // Click topbar Update button -> starts download & shows progress %
    await page.click('#btnHeaderUpdate');
    await expect(page.locator('#btnHeaderUpdate')).toContainText('Mise à jour 65%');

    // Simulate download finished -> button turns green "Redémarrer (v1.0.2)"
    await page.evaluate(() => {
      (window as any).__emitUpdateStatus({
        status: 'downloaded',
        availableVersion: '1.0.2',
        percent: 100,
        message: 'Mise à jour v1.0.2 prête !',
      });
    });
    await expect(page.locator('#btnHeaderUpdate')).toContainText('Redémarrer (v1.0.2)');
    await page.click('#btnHeaderUpdate');
    await expect.poll(async () => page.evaluate(() => (window as any).__otaCalls.install)).toBe(1);

    // Navigate to Settings -> verify OTA & Rollback panel shows v1.0.1 and release history
    await page.click('[data-nav="settings"]');
    await expect(page.locator('#otaUpdateCard')).toContainText('v1.0.1');
    await expect(page.locator('#otaUpdateCard')).toContainText('rollback');

    await page.click('#btnLoadReleases');
    await expect(page.locator('#releasesRollbackTable')).toContainText('v1.0.2');
    await expect(page.locator('#releasesRollbackTable')).toContainText('v1.0.1');
    await expect(page.locator('#releasesRollbackTable')).toContainText('Antérieure (Rollback)');

    // Click Rollback v1.0.0 and confirm -> creates a safety backup in IndexedDB, then invokes rollbackToRelease
    await page.click('#releasesRollbackTable button:has-text("Rollback v1.0.0")');
    await page.click('#confirmOk');

    // Wait for async safety backup + rollbackToRelease IPC call to complete
    await expect(page.locator('#otaStatusBadge')).toContainText('Rollback');
    await expect.poll(async () => page.evaluate(() => (window as any).__otaCalls.rollback.length)).toBe(1);

    const calls = await page.evaluate(() => (window as any).__otaCalls);
    expect(calls.download).toBe(1);
    expect(calls.install).toBe(1);
    expect(calls.rollback).toHaveLength(1);
    expect(calls.rollback[0].version).toBe('1.0.0');

    // Safety backups were automatically created in Backup Vault
    await expect(page.locator('#backupHistoryTable')).toContainText('Sécurité avant mise à jour v1.0.2');
    await expect(page.locator('#backupHistoryTable')).toContainText('Sécurité avant rollback vers v1.0.0');
  });
});
