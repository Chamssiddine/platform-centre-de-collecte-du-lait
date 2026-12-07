import { createBackupSnapshot, startDailyBackupScheduler } from './backup.js';
import { db } from './db.js';
import { formatMonthLabel, shiftMonth } from './engine.js';
import { openGuidesMenuModal } from './guides.js';
import { icon, type IconName } from './icons.js';
import { enterDemoMode, exitDemoMode } from './seed.js';
import {
  navigate,
  reloadSnapshot,
  setMonth,
  state,
  subscribe,
  type ScreenId,
} from './state.js';
import { renderAnalyticsScreen } from './screens/analytics.js';
import { renderCollecteScreen } from './screens/collecte.js';
import { renderHistoryScreen } from './screens/history.js';
import { renderRapportScreen } from './screens/rapport.js';
import { renderQuaiScreen } from './screens/quai.js';
import { renderClientsScreen } from './screens/clients.js';
import { renderProducersScreen } from './screens/producers.js';
import { renderCollectorsScreen } from './screens/collectors.js';
import { renderSettingsScreen } from './screens/settings.js';
import {
  downloadAndPrepareUpdate,
  initUpdater,
  installDownloadedUpdate,
  updaterState,
} from './updater.js';
import { esc, openImportExcelModal, showToast } from './ui.js';

const NAV_ITEMS: Array<{ id: ScreenId; ico: IconName; label: string }> = [
  { id: 'analytics', ico: 'chart', label: 'Tableau Analytique' },
  { id: 'collecte', ico: 'clipboard', label: 'Saisie Collecte' },
  { id: 'history', ico: 'history', label: 'Historique' },
  { id: 'rapport', ico: 'fileText', label: 'Rapport Mensuel' },
  { id: 'quai', ico: 'gauge', label: 'Quai & Débitmètre' },
  { id: 'clients', ico: 'factory', label: 'Clients & Ventes' },
  { id: 'producers', ico: 'users', label: 'Producteurs' },
  { id: 'collectors', ico: 'truck', label: 'Collecteurs' },
  { id: 'settings', ico: 'settings', label: 'Paramètres & Import' },
];

function renderApp(): void {
  const root = document.getElementById('app');
  if (!root) return;

  const { snapshot, screen, month } = state;
  const inDemo = db.isDemoMode();

  root.innerHTML = `
    <div class="sidebar-backdrop" id="sidebarBackdrop"></div>
    <aside class="sidebar" id="appSidebar">
      <div class="brand">
        <div class="brand-logo">${icon('milk', 20)}</div>
        <div class="brand-text">
          <div class="brand-name">Horizon Lait</div>
          <div class="brand-sub" title="${esc(snapshot.settings.centerName)}">${esc(snapshot.settings.centerName)}</div>
        </div>
      </div>

      <nav class="side-nav" aria-label="Navigation principale">
        ${NAV_ITEMS.map(item => {
          const badge =
            item.id === 'clients' ? snapshot.clients.length :
            item.id === 'producers' ? snapshot.producers.length :
            item.id === 'collectors' ? snapshot.collectors.length :
            null;
          return `
            <button type="button" class="nav-btn ${screen === item.id ? 'active' : ''}" data-nav="${item.id}">
              <span class="nav-icon">${icon(item.ico, 16)}</span>
              <span class="nav-label">${item.label}</span>
              ${badge !== null ? `<span class="nav-count">${badge}</span>` : ''}
            </button>
          `;
        }).join('')}
      </nav>

      <div class="sidebar-footer">
        <button type="button" class="btn btn-primary btn-block" id="sideImportBtn">
          ${icon('upload', 15)} Importer Excel
        </button>
        <div class="sidebar-tariff">
          Lait <strong>${snapshot.settings.pricePerLiter.toFixed(3)}</strong> · 5N <strong>${snapshot.settings.priceBag5n}</strong> · 7N <strong>${snapshot.settings.priceBag7n}</strong>
        </div>
      </div>
    </aside>

    <div class="main-column">
      <header class="topbar">
        <div class="topbar-left">
          <button type="button" class="btn btn-ghost btn-sm mobile-menu-btn" id="btnMobileMenu" aria-label="Menu">
            ${icon('menu', 18)}
          </button>
          <div class="month-stepper">
            <button type="button" class="btn btn-ghost btn-icon-only" id="btnPrevMonth" title="Mois précédent" aria-label="Mois précédent">
              ${icon('chevronLeft', 16)}
            </button>
            <div class="month-picker-wrap" title="Changer de mois">
              ${icon('calendar', 14, 'muted')}
              <span class="month-label-display" id="monthLabelDisplay">${esc(formatMonthLabel(month))}</span>
              <input type="month" id="globalMonthInput" value="${esc(month)}" aria-label="Sélectionner le mois" />
            </div>
            <button type="button" class="btn btn-ghost btn-icon-only" id="btnNextMonth" title="Mois suivant" aria-label="Mois suivant">
              ${icon('chevronRight', 16)}
            </button>
          </div>
        </div>

        <div class="topbar-actions">
          ${updaterState.status === 'available' ? `
            <button type="button" class="btn btn-primary btn-sm" id="btnHeaderUpdate" title="Télécharger la nouvelle version v${esc(updaterState.availableVersion)}">
              ${icon('download', 14)} Mettre à jour v${esc(updaterState.availableVersion)}
            </button>
          ` : updaterState.status === 'downloading' || updaterState.status === 'rolling-back' ? `
            <button type="button" class="btn btn-secondary btn-sm" id="btnHeaderUpdate" disabled>
              ${icon('download', 14)} ${updaterState.status === 'rolling-back' ? 'Rollback' : 'Mise à jour'} ${updaterState.percent}%
            </button>
          ` : updaterState.status === 'downloaded' ? `
            <button type="button" class="btn btn-success btn-sm" id="btnHeaderUpdate" title="Redémarrer pour installer v${esc(updaterState.availableVersion)}">
              ${icon('refresh', 14)} Redémarrer (v${esc(updaterState.availableVersion)})
            </button>
          ` : ''}
          <button type="button" class="btn btn-ghost btn-sm" id="btnHeaderGuide" title="Guides interactifs étape par étape">
            ${icon('bookOpen', 14)} Guide
          </button>
          <button type="button" class="btn btn-secondary btn-sm" id="btnHeaderBackup" title="Sauvegarde rapide en 1 clic (coffre local + fichier JSON)">
            ${icon('hardDrive', 14)} Sauvegarder
          </button>
          <button type="button" class="btn btn-ghost btn-sm" id="btnHeaderRefresh" title="Actualiser">
            ${icon('refresh', 14)} Actualiser
          </button>
        </div>
      </header>

      ${inDemo ? `
        <div class="demo-banner" id="demoModeBanner" role="status">
          <div class="demo-banner-text">
            ${icon('shield', 15)}
            <span><strong>Mode Démonstration actif</strong> — Espace de test isolé : vos données réelles sont protégées et intactes.</span>
          </div>
          <button type="button" class="btn btn-secondary btn-xs" id="btnExitDemoBanner">
            Quitter le Mode Démo
          </button>
        </div>
      ` : ''}

      <main class="screen-host" id="screenHost"></main>
    </div>
  `;

  // Mobile sidebar drawer
  const sidebar = root.querySelector('#appSidebar') as HTMLElement;
  const backdrop = root.querySelector('#sidebarBackdrop') as HTMLElement;
  const closeDrawer = () => {
    sidebar.classList.remove('open');
    backdrop.classList.remove('open');
  };
  (root.querySelector('#btnMobileMenu') as HTMLElement).onclick = () => {
    sidebar.classList.toggle('open');
    backdrop.classList.toggle('open');
  };
  backdrop.onclick = closeDrawer;

  // Wire navigation
  root.querySelectorAll('[data-nav]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      closeDrawer();
      const target = (btn as HTMLElement).dataset.nav as ScreenId;
      if (target === 'clients') state.profileClientId = null;
      if (target === 'producers') state.profileProducerId = null;
      if (target === 'collectors') state.profileCollectorId = null;
      navigate(target);
    };
  });

  (root.querySelector('#sideImportBtn') as HTMLElement).onclick = () => {
    closeDrawer();
    openImportExcelModal();
  };

  (root.querySelector('#btnPrevMonth') as HTMLElement).onclick = () => setMonth(shiftMonth(state.month, -1));
  (root.querySelector('#btnNextMonth') as HTMLElement).onclick = () => setMonth(shiftMonth(state.month, 1));
  const monthInput = root.querySelector('#globalMonthInput') as HTMLInputElement;
  monthInput.onchange = () => {
    if (monthInput.value) setMonth(monthInput.value);
  };

  const headerUpdateBtn = root.querySelector('#btnHeaderUpdate') as HTMLElement | null;
  if (headerUpdateBtn) {
    headerUpdateBtn.onclick = async () => {
      if (updaterState.status === 'available') {
        const res = await downloadAndPrepareUpdate();
        if (!res.ok && res.error) showToast(res.error, 'error');
        else showToast(`Téléchargement de la version v${updaterState.availableVersion} lancé.`, 'info');
      } else if (updaterState.status === 'downloaded') {
        await installDownloadedUpdate();
      }
    };
  }

  (root.querySelector('#btnHeaderGuide') as HTMLElement).onclick = () => openGuidesMenuModal();

  (root.querySelector('#btnHeaderBackup') as HTMLElement).onclick = async () => {
    if (db.isDemoMode()) {
      showToast('Quittez le Mode Démo pour sauvegarder vos données réelles.', 'info');
      return;
    }
    const { diskPath } = await createBackupSnapshot({ trigger: 'manual', downloadFile: true });
    showToast(diskPath ? `Sauvegarde enregistrée : ${diskPath}` : 'Sauvegarde créée dans le coffre local et téléchargée !');
    if (state.screen === 'settings') renderApp();
  };

  (root.querySelector('#btnHeaderRefresh') as HTMLElement).onclick = async () => {
    await reloadSnapshot();
    showToast('Données actualisées.', 'info');
  };

  const exitBannerBtn = root.querySelector('#btnExitDemoBanner') as HTMLElement | null;
  if (exitBannerBtn) {
    exitBannerBtn.onclick = async () => {
      await exitDemoMode();
      state.selectedCollectorId = null;
      state.profileClientId = null;
      state.profileProducerId = null;
      state.profileCollectorId = null;
      await reloadSnapshot();
      showToast('Retour sur vos données réelles.');
    };
  }

  // Mount active screen
  const host = root.querySelector('#screenHost') as HTMLElement;
  if (screen === 'analytics') renderAnalyticsScreen(host);
  else if (screen === 'collecte') renderCollecteScreen(host);
  else if (screen === 'history') renderHistoryScreen(host);
  else if (screen === 'rapport') renderRapportScreen(host);
  else if (screen === 'quai') renderQuaiScreen(host);
  else if (screen === 'clients') renderClientsScreen(host);
  else if (screen === 'producers') renderProducersScreen(host);
  else if (screen === 'collectors') renderCollectorsScreen(host);
  else if (screen === 'settings') renderSettingsScreen(host);
}

async function boot(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  if (params.get('demo') === '1') {
    await enterDemoMode(state.month, false);
  } else {
    await db.init();
  }

  subscribe(renderApp);
  await reloadSnapshot(false);
  renderApp();

  // Start daily automatic backup scheduler (silently protects real production data once per day)
  startDailyBackupScheduler((rec) => {
    showToast(`Sauvegarde quotidienne automatique effectuée (${rec.dateKey}).`, 'info');
  });

  // Initialize OTA updater (checks GitHub Releases silently on Electron desktop)
  await initUpdater(state.snapshot.settings.autoUpdateCheck !== false);
}

void boot();
