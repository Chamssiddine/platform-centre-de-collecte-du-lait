import {
  createBackupSnapshot,
  downloadBackupRecord,
  formatBackupTimestamp,
  formatBytes,
  listBackups,
  restoreFromBackupId,
} from '../backup.js';
import { db } from '../db.js';
import { openGuidesMenuModal } from '../guides.js';
import { icon } from '../icons.js';
import { enterDemoMode, exitDemoMode, seedDemoData } from '../seed.js';
import { reloadSnapshot, state } from '../state.js';
import type { AppSnapshot, BackupRecord } from '../types.js';
import {
  checkForUpdates,
  downloadAndPrepareUpdate,
  installDownloadedUpdate,
  loadAvailableReleases,
  rollbackToVersion,
  updaterState,
} from '../updater.js';
import { esc, openImportExcelModal, openModal, showConfirm, showToast } from '../ui.js';

function openSafeResetModal(): void {
  const { overlay, close } = openModal(`
    <div class="modal-header">
      <span class="text-rose">${icon('alert', 16)} Réinitialisation Sécurisée de la Base</span>
      <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Fermer">${icon('x', 15)}</button>
    </div>
    <div class="modal-body">
      <div class="alert-item alert-warning" style="margin-bottom:14px">
        <span class="alert-ico">${icon('shield', 16)}</span>
        <div>
          <div class="alert-title">Sauvegarde de sécurité automatique incluse</div>
          <div class="alert-detail">Avant toute suppression, Horizon Lait crée automatiquement une sauvegarde complète dans votre coffre local afin que vous puissiez toujours restaurer vos données.</div>
        </div>
      </div>
      <p style="margin:0 0 10px;font-size:13px;color:var(--text-secondary)">
        Pour confirmer la suppression des collecteurs, producteurs, livraisons et bons de réception actuels, tapez exactement <strong>EFFACER</strong> ci-dessous :
      </p>
      <div class="field">
        <input type="text" id="confirmResetWord" placeholder="Tapez EFFACER" autocomplete="off" />
      </div>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-ghost" data-close-modal>Annuler</button>
      <button type="button" class="btn btn-danger" id="btnConfirmSafeReset" disabled>${icon('trash', 14)} Sauvegarder puis Réinitialiser</button>
    </div>
  `, 'sm');

  const input = overlay.querySelector('#confirmResetWord') as HTMLInputElement;
  const okBtn = overlay.querySelector('#btnConfirmSafeReset') as HTMLButtonElement;
  input.oninput = () => {
    okBtn.disabled = input.value.trim().toUpperCase() !== 'EFFACER';
  };
  okBtn.onclick = async () => {
    if (input.value.trim().toUpperCase() !== 'EFFACER') return;
    await createBackupSnapshot({ trigger: 'pre_reset', downloadFile: false });
    await db.clearAll();
    state.selectedCollectorId = null;
    state.profileClientId = null;
    state.profileProducerId = null;
    state.profileCollectorId = null;
    close();
    await reloadSnapshot();
    showToast('Sauvegarde de sécurité créée et base réinitialisée.');
  };
}

export function renderSettingsScreen(container: HTMLElement): void {
  const s = state.snapshot.settings;
  const inDemo = db.isDemoMode();
  const hasElectronBackup = typeof window !== 'undefined' && !!(window as any).electronAPI?.chooseBackupFolder;

  container.innerHTML = `
    <div class="screen-scroll">
      <div class="screen-head">
        <div>
          <h1 class="screen-title">Paramètres, Sauvegardes & Démo</h1>
          <p class="screen-sub">Tarification du centre, sauvegardes quotidiennes / 1-clic, import Excel, guides et mode démo isolé</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="btnSettingsOpenGuides">
          ${icon('bookOpen', 14)} Guides étape par étape
        </button>
      </div>

      <div class="dashboard-2col">
        <!-- Left Column: Center & Tariffs -->
        <div class="card">
          <div class="card-head">
            <div>
              <h3>${icon('settings', 15)} Centre & Tarification</h3>
              <span class="card-sub">Les tarifs sont utilisés automatiquement dans les calculs mensuels et marges</span>
            </div>
          </div>
          <div class="form-grid">
            <div class="field">
              <label>Nom du Centre / Fournisseur</label>
              <input type="text" id="setCenterName" value="${esc(s.centerName)}" />
            </div>
            <div class="field">
              <label>Code Fournisseur par défaut (Code Frn)</label>
              <input type="text" id="setSupplierCode" value="${esc(s.supplierCode || '')}" placeholder="Ex: 5005774" />
            </div>
            <div class="field">
              <label>Adresse</label>
              <input type="text" id="setAddress" value="${esc(s.address)}" />
            </div>
            <div class="field">
              <label>Téléphone</label>
              <input type="text" id="setPhone" value="${esc(s.phone)}" />
            </div>

            <div class="field">
              <label>Prix Achat Lait Producteur (TND/L)</label>
              <input type="number" id="setBuyPrice" step="0.005" value="${s.pricePerLiter}" />
            </div>
            <div class="field">
              <label>Prix Vente Lait Usine (TND/L)</label>
              <input type="number" id="setSellPrice" step="0.005" value="${s.sellPricePerLiter}" />
            </div>

            <div class="field">
              <label>Prix Vente Sac 5N (TND)</label>
              <input type="number" id="setPrice5n" step="0.5" value="${s.priceBag5n}" />
            </div>
            <div class="field">
              <label>Prix Achat / Coût Sac 5N (TND)</label>
              <input type="number" id="setCost5n" step="0.5" value="${s.feedCost5n}" />
            </div>

            <div class="field">
              <label>Prix Vente Sac 7N (TND)</label>
              <input type="number" id="setPrice7n" step="0.5" value="${s.priceBag7n}" />
            </div>
            <div class="field">
              <label>Prix Achat / Coût Sac 7N (TND)</label>
              <input type="number" id="setCost7n" step="0.5" value="${s.feedCost7n}" />
            </div>

            <div class="field">
              <label>Capacité Cuve Réfrigérée (L)</label>
              <input type="number" id="setTankCap" step="100" value="${s.tankCapacity}" />
            </div>
            <div class="field">
              <label>Calibration Débitmètre (L / impulsion)</label>
              <input type="number" id="setCalib" step="0.00001" value="${s.pulseCalibrationFactor}" />
            </div>

            <div class="field field-full">
              <label>Langue par défaut des PDF & Exports Excel</label>
              <select id="setPdfLang">
                <option value="ar" ${s.defaultPdfLang === 'ar' ? 'selected' : ''}>العربية (Arabe RTL — format Excel client)</option>
                <option value="fr" ${s.defaultPdfLang === 'fr' ? 'selected' : ''}>Français (LTR)</option>
              </select>
            </div>
          </div>
          <div style="margin-top:16px;display:flex;justify-content:flex-end">
            <button type="button" class="btn btn-primary" id="btnSaveSettings">${icon('check', 15)} Enregistrer les Paramètres</button>
          </div>
        </div>

        <!-- Right Column: Import Excel + Isolated Demo Mode + Safe Danger Zone -->
        <div style="display:flex;flex-direction:column;gap:14px">
          <div class="card card-accent">
            <div class="card-head">
              <div>
                <h3>${icon('upload', 15)} Importer un Fichier Excel (.xlsx / .xls / .csv)</h3>
                <span class="card-sub">Compatible directement avec vos classeurs mensuels (ex: Novembre 2026-.xlsx)</span>
              </div>
            </div>
            <p style="margin:0 0 12px;color:var(--text-secondary);font-size:13px;line-height:1.5">
              Détecte automatiquement tous les onglets collecteurs, crée les fiches producteurs, importe les livraisons Matin/Soir, 5N/7N, Avances, Dettes et prépare le transfert des Crédits vers le mois suivant.
            </p>
            <button type="button" class="btn btn-primary" id="btnSettingsImportExcel">${icon('upload', 15)} Choisir un Fichier Excel</button>
          </div>

          <!-- Isolated Sandbox Demo Mode -->
          <div class="card" id="demoModeCard">
            <div class="card-head">
              <div>
                <h3>${icon('sparkles', 15)} Mode Démonstration Isolé (Bac à sable)</h3>
                <span class="card-sub">Explorez ou formez votre équipe sans jamais modifier ni effacer vos données réelles</span>
              </div>
              <span class="badge ${inDemo ? 'badge-amber' : 'badge-emerald'}">${inDemo ? 'Démo Active' : 'Données Réelles'}</span>
            </div>
            <p style="margin:0 0 12px;font-size:12.5px;color:var(--text-muted);line-height:1.5">
              Le mode démonstration s’exécute dans une base totalement séparée (<code>LaitCollecteDB_DEMO</code>).
              Vous pouvez tester toutes les fonctions puis revenir à vos vraies données en un clic.
            </p>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              ${inDemo ? `
                <button type="button" class="btn btn-primary" id="btnExitDemoMode">${icon('shield', 14)} Quitter le Mode Démo (Données réelles)</button>
                <button type="button" class="btn btn-secondary" id="btnResetDemoOnly">${icon('refresh', 14)} Recharger Données Démo</button>
              ` : `
                <button type="button" class="btn btn-secondary" id="btnEnterDemoMode">${icon('sparkles', 14)} Activer le Mode Démo (Sans risque)</button>
              `}
            </div>
          </div>

          <!-- Protected Danger Zone -->
          <div class="card danger-card">
            <div class="card-head">
              <div>
                <h3>${icon('shield', 15)} Zone de Maintenance</h3>
                <span class="card-sub">
                  Base active : <strong>${state.snapshot.collectors.length}</strong> collecteurs ·
                  <strong>${state.snapshot.producers.length}</strong> producteurs ·
                  <strong>${state.snapshot.clients.length}</strong> clients ·
                  <strong>${state.snapshot.deliveries.length}</strong> livraisons
                </span>
              </div>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
              <span style="font-size:12.5px;color:var(--text-muted)">
                ${inDemo
                  ? 'En mode démo, vos vraies données sont protégées.'
                  : 'La réinitialisation crée toujours une sauvegarde automatique et exige la saisie du mot EFFACER.'}
              </span>
              ${inDemo ? '' : `
                <button type="button" class="btn btn-ghost btn-sm text-rose" id="btnSettingsReset">
                  ${icon('trash', 14)} Réinitialiser la base...
                </button>
              `}
            </div>
          </div>
        </div>
      </div>

      <!-- Full-Width OTA Updates & Rollback Card -->
      <div class="card" id="otaUpdateCard" style="margin-bottom:16px">
        <div class="card-head">
          <div>
            <h3>${icon('download', 16)} Mises à jour (OTA) & Rollback de Version</h3>
            <span class="card-sub">
              Version installée : <strong>v${esc(updaterState.currentVersion)}</strong> ·
              Mise à jour automatique sur Internet et retour possible à toute version antérieure (sauvegarde auto avant chaque changement)
            </span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <span class="badge ${
              updaterState.status === 'available' ? 'badge-teal' :
              updaterState.status === 'downloaded' ? 'badge-emerald' :
              updaterState.status === 'error' ? 'badge-rose' :
              updaterState.status === 'downloading' || updaterState.status === 'rolling-back' ? 'badge-amber' :
              'badge-slate'
            }" id="otaStatusBadge">
              ${
                updaterState.status === 'available' ? `v${esc(updaterState.availableVersion)} disponible` :
                updaterState.status === 'downloaded' ? `v${esc(updaterState.availableVersion)} prête` :
                updaterState.status === 'downloading' ? `Téléchargement ${updaterState.percent}%` :
                updaterState.status === 'rolling-back' ? `Rollback ${updaterState.percent}%` :
                updaterState.status === 'checking' ? 'Vérification...' :
                updaterState.status === 'error' ? 'Erreur / Hors-ligne' :
                'À jour'
              }
            </span>
            ${updaterState.supported ? `
              <button type="button" class="btn btn-secondary btn-sm" id="btnCheckUpdates" ${updaterState.status === 'checking' ? 'disabled' : ''}>
                ${icon('refresh', 14)} Vérifier les mises à jour
              </button>
              ${updaterState.status === 'available' ? `
                <button type="button" class="btn btn-primary btn-sm" id="btnDownloadUpdate">
                  ${icon('download', 14)} Mettre à jour vers v${esc(updaterState.availableVersion)}
                </button>
              ` : ''}
              ${updaterState.status === 'downloaded' ? `
                <button type="button" class="btn btn-success btn-sm" id="btnInstallUpdate">
                  ${icon('refresh', 14)} Redémarrer & Installer v${esc(updaterState.availableVersion)}
                </button>
              ` : ''}
            ` : '<span class="badge badge-slate">Mode Navigateur (OTA actif sur Desktop Electron)</span>'}
          </div>
        </div>

        ${updaterState.message ? `
          <div style="margin-bottom:10px;font-size:12.5px;color:var(--text-secondary)" id="otaStatusMessage">${esc(updaterState.message)}</div>
        ` : ''}

        ${updaterState.status === 'downloading' || updaterState.status === 'rolling-back' ? `
          <div class="progress-track" style="margin-bottom:12px">
            <div class="progress-fill" style="width:${updaterState.percent}%"></div>
          </div>
        ` : ''}

        <div class="backup-schedule-bar" style="margin-bottom:12px">
          <label class="toggle-row">
            <input type="checkbox" id="setAutoUpdateCheck" ${s.autoUpdateCheck !== false ? 'checked' : ''} />
            <span><strong>Vérifier automatiquement les mises à jour au démarrage</strong></span>
          </label>
          <span class="sub-cell" style="margin-left:auto">
            ${icon('shield', 13)} Un rollback vers une version précédente est possible ci-dessous sans perte de données.
          </span>
          ${updaterState.supported ? `
            <button type="button" class="btn btn-ghost btn-sm" id="btnLoadReleases">
              ${icon('history', 14)} Charger l'historique des versions (Rollback)
            </button>
          ` : ''}
        </div>

        ${updaterState.supported ? `
          <div class="table-wrap">
            <table class="data-table compact" id="releasesRollbackTable">
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Date de publication</th>
                  <th>Statut</th>
                  <th class="num">Taille</th>
                  <th class="num" style="width:190px">Action</th>
                </tr>
              </thead>
              <tbody>
                ${!updaterState.releasesLoaded ? `
                  <tr><td colspan="5" class="empty-cell">Cliquez sur « Charger l'historique des versions (Rollback) » pour voir toutes les versions publiées et revenir en arrière si besoin.</td></tr>
                ` : updaterState.releasesError ? `
                  <tr><td colspan="5" class="empty-cell text-rose">${esc(updaterState.releasesError)}</td></tr>
                ` : updaterState.releases.length === 0 ? `
                  <tr><td colspan="5" class="empty-cell">Aucune version publiée trouvée sur GitHub Releases.</td></tr>
                ` : updaterState.releases.map((rel, idx) => {
                  const dateLabel = rel.publishedAt ? rel.publishedAt.slice(0, 10) : '—';
                  const relBadge =
                    rel.relation === 'current' ? '<span class="badge badge-emerald">Version installée</span>' :
                    rel.relation === 'newer' ? '<span class="badge badge-teal">Nouvelle version</span>' :
                    '<span class="badge badge-amber">Antérieure (Rollback)</span>';
                  return `
                    <tr>
                      <td><strong>${esc(rel.tag)}</strong></td>
                      <td class="muted">${esc(dateLabel)}</td>
                      <td>${relBadge}</td>
                      <td class="num muted">${rel.sizeBytes ? formatBytes(rel.sizeBytes) : '—'}</td>
                      <td class="num actions-cell">
                        ${rel.relation === 'current' ? '<span class="muted">Actuelle</span>' :
                          !rel.downloadUrl ? '<span class="muted">Sans .exe</span>' :
                          rel.relation === 'newer'
                            ? `<button type="button" class="btn btn-primary btn-xs" data-apply-release="${idx}">${icon('download', 12)} Mettre à jour</button>`
                            : `<button type="button" class="btn btn-secondary btn-xs" data-apply-release="${idx}">${icon('rotateCcw', 12)} Rollback v${esc(rel.version)}</button>`}
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        ` : ''}
      </div>

      <!-- Full-Width Scheduled Daily & 1-Click Backup Vault -->
      <div class="card" id="backupScheduleCard">
        <div class="card-head">
          <div>
            <h3>${icon('hardDrive', 16)} Sauvegardes Automatiques & 1-Clic</h3>
            <span class="card-sub">Programmez une sauvegarde quotidienne automatique ou lancez un instantané immédiat</span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-primary btn-sm" id="btnBackupNow">${icon('hardDrive', 14)} Sauvegarder Maintenant (1-Clic)</button>
            <label class="btn btn-secondary btn-sm" style="cursor:pointer">
              ${icon('upload', 14)} Restaurer Fichier JSON
              <input type="file" id="importJsonInput" accept=".json" style="display:none" />
            </label>
          </div>
        </div>

        <div class="backup-schedule-bar">
          <label class="toggle-row">
            <input type="checkbox" id="setAutoBackupEnabled" ${s.autoBackupEnabled !== false ? 'checked' : ''} />
            <span><strong>Sauvegarde automatique quotidienne</strong></span>
          </label>
          <div class="inline-setting">
            <label for="setAutoBackupTime">${icon('clock', 13, 'muted')} Heure :</label>
            <input type="time" id="setAutoBackupTime" value="${esc(s.autoBackupTime || '18:00')}" style="width:105px" />
          </div>
          <div class="inline-setting">
            <label for="setBackupRetention">Conserver :</label>
            <select id="setBackupRetention" style="width:146px">
              <option value="7" ${(s.backupRetentionDays ?? 14) === 7 ? 'selected' : ''}>7 sauvegardes</option>
              <option value="14" ${(s.backupRetentionDays ?? 14) === 14 ? 'selected' : ''}>14 sauvegardes</option>
              <option value="30" ${(s.backupRetentionDays ?? 14) === 30 ? 'selected' : ''}>30 sauvegardes</option>
            </select>
          </div>
          ${hasElectronBackup ? `
            <div class="inline-setting" style="flex:1;min-width:220px">
              <button type="button" class="btn btn-ghost btn-sm" id="btnChooseBackupFolder">${icon('folder', 14)} Dossier PC</button>
              <span class="sub-cell" id="backupFolderLabel" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.backupFolder || 'Documents\\HorizonLait-Backups')}</span>
            </div>
          ` : ''}
          <button type="button" class="btn btn-secondary btn-sm" id="btnSaveBackupSchedule" style="margin-left:auto">
            ${icon('check', 14)} Appliquer Planning
          </button>
        </div>

        <div class="table-wrap" style="margin-top:12px">
          <table class="data-table compact" id="backupHistoryTable">
            <thead>
              <tr>
                <th>Date & Heure</th>
                <th>Type</th>
                <th>Libellé</th>
                <th class="num">Contenu</th>
                <th class="num">Taille</th>
                <th class="num" style="width:200px">Actions</th>
              </tr>
            </thead>
            <tbody id="backupHistoryTbody">
              <tr><td colspan="6" class="empty-cell">Chargement du coffre de sauvegardes...</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  // Populate Backup Vault Table asynchronously
  const refreshBackupTable = async () => {
    const tbody = container.querySelector('#backupHistoryTbody');
    if (!tbody) return;
    const rows = await listBackups();
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">Aucune sauvegarde enregistrée pour le moment. Cliquez sur « Sauvegarder Maintenant » pour créer votre premier instantané.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.map((b: BackupRecord) => {
      const badge =
        b.trigger === 'daily_auto' ? '<span class="badge badge-teal">Auto Quotidien</span>' :
        b.trigger === 'pre_reset' ? '<span class="badge badge-amber">Sécurité</span>' :
        '<span class="badge badge-slate">Manuel (1-Clic)</span>';
      return `
        <tr>
          <td><strong>${esc(formatBackupTimestamp(b.createdAt))}</strong></td>
          <td>${badge}</td>
          <td>${esc(b.label)}</td>
          <td class="num muted">${b.producersCount} prod · ${b.deliveriesCount} livr · ${b.salesCount} bons</td>
          <td class="num muted">${formatBytes(b.sizeBytes)}</td>
          <td class="num actions-cell">
            <button type="button" class="btn btn-ghost btn-xs" data-dl-backup="${b.id}" title="Télécharger JSON">${icon('download', 12)} JSON</button>
            <button type="button" class="btn btn-secondary btn-xs" data-restore-backup="${b.id}">${icon('rotateCcw', 12)} Restaurer</button>
            <button type="button" class="btn btn-ghost btn-xs" data-del-backup="${b.id}" aria-label="Supprimer">${icon('trash', 12)}</button>
          </td>
        </tr>
      `;
    }).join('');

    const byId = new Map(rows.map(r => [r.id!, r]));
    tbody.querySelectorAll('[data-dl-backup]').forEach(btn => {
      (btn as HTMLElement).onclick = () => {
        const rec = byId.get(parseInt((btn as HTMLElement).dataset.dlBackup || '', 10));
        if (rec) {
          downloadBackupRecord(rec);
          showToast('Fichier JSON téléchargé.');
        }
      };
    });
    tbody.querySelectorAll('[data-restore-backup]').forEach(btn => {
      (btn as HTMLElement).onclick = async () => {
        const id = parseInt((btn as HTMLElement).dataset.restoreBackup || '', 10);
        const rec = byId.get(id);
        if (!rec) return;
        if (!await showConfirm('Restaurer cette sauvegarde', `Restaurer l’instantané du ${formatBackupTimestamp(rec.createdAt)} (${rec.producersCount} producteurs, ${rec.deliveriesCount} livraisons) ?`, 'Restaurer')) return;
        await restoreFromBackupId(id);
        await reloadSnapshot();
        showToast('Sauvegarde restaurée avec succès !');
      };
    });
    tbody.querySelectorAll('[data-del-backup]').forEach(btn => {
      (btn as HTMLElement).onclick = async () => {
        const id = parseInt((btn as HTMLElement).dataset.delBackup || '', 10);
        if (id && await showConfirm('Supprimer instantané', 'Supprimer cette sauvegarde du coffre local ?')) {
          await db.backups.delete(id);
          await refreshBackupTable();
          showToast('Instantané supprimé.');
        }
      };
    });
  };
  void refreshBackupTable();

  // Wire guides button
  (container.querySelector('#btnSettingsOpenGuides') as HTMLElement).onclick = () => openGuidesMenuModal();

  // Wire OTA Update & Rollback controls
  const autoUpdCb = container.querySelector('#setAutoUpdateCheck') as HTMLInputElement | null;
  if (autoUpdCb) {
    autoUpdCb.onchange = async () => {
      const cur = await db.settings.get();
      await db.settings.save({ ...cur, autoUpdateCheck: autoUpdCb.checked });
      await reloadSnapshot();
      showToast(autoUpdCb.checked ? 'Vérification auto des mises à jour activée.' : 'Vérification auto désactivée.', 'info');
    };
  }
  const chkBtn = container.querySelector('#btnCheckUpdates') as HTMLElement | null;
  if (chkBtn) chkBtn.onclick = () => { void checkForUpdates(); };

  const dlUpdBtn = container.querySelector('#btnDownloadUpdate') as HTMLElement | null;
  if (dlUpdBtn) {
    dlUpdBtn.onclick = async () => {
      const res = await downloadAndPrepareUpdate();
      if (!res.ok && res.error) showToast(res.error, 'error');
    };
  }
  const instUpdBtn = container.querySelector('#btnInstallUpdate') as HTMLElement | null;
  if (instUpdBtn) instUpdBtn.onclick = () => { void installDownloadedUpdate(); };

  const loadRelBtn = container.querySelector('#btnLoadReleases') as HTMLElement | null;
  if (loadRelBtn) {
    loadRelBtn.onclick = async () => {
      await loadAvailableReleases();
      showToast('Historique des versions actualisé.', 'info');
    };
  }
  container.querySelectorAll('[data-apply-release]').forEach(btn => {
    (btn as HTMLElement).onclick = async () => {
      const idx = parseInt((btn as HTMLElement).dataset.applyRelease || '-1', 10);
      const rel = updaterState.releases[idx];
      if (!rel) return;
      const isRollback = rel.relation === 'older';
      const title = isRollback ? `Rollback vers v${rel.version}` : `Mettre à jour vers v${rel.version}`;
      const msg = isRollback
        ? `Revenir à la version antérieure v${rel.version} ? Une sauvegarde automatique de vos données sera créée avant le redémarrage.`
        : `Installer la version v${rel.version} ? Une sauvegarde automatique de vos données sera créée avant le redémarrage.`;
      if (!await showConfirm(title, msg, isRollback ? `Rollback v${rel.version}` : `Installer v${rel.version}`)) return;
      const res = await rollbackToVersion(rel);
      if (res.ok) showToast(`Installation de v${rel.version} lancée...`, 'info');
      else if (res.error) showToast(res.error, 'error');
    };
  });

  // Save Center & Tariffs
  (container.querySelector('#btnSaveSettings') as HTMLElement).onclick = async () => {
    const cur = await db.settings.get();
    await db.settings.save({
      ...cur,
      id: 'main',
      centerName: (container.querySelector('#setCenterName') as HTMLInputElement).value.trim() || s.centerName,
      supplierCode: (container.querySelector('#setSupplierCode') as HTMLInputElement).value.trim(),
      address: (container.querySelector('#setAddress') as HTMLInputElement).value.trim(),
      phone: (container.querySelector('#setPhone') as HTMLInputElement).value.trim(),
      pricePerLiter: parseFloat((container.querySelector('#setBuyPrice') as HTMLInputElement).value) || 1.34,
      sellPricePerLiter: parseFloat((container.querySelector('#setSellPrice') as HTMLInputElement).value) || 1.48,
      priceBag5n: parseFloat((container.querySelector('#setPrice5n') as HTMLInputElement).value) || 68,
      feedCost5n: parseFloat((container.querySelector('#setCost5n') as HTMLInputElement).value) || 63,
      priceBag7n: parseFloat((container.querySelector('#setPrice7n') as HTMLInputElement).value) || 72,
      feedCost7n: parseFloat((container.querySelector('#setCost7n') as HTMLInputElement).value) || 67,
      tankCapacity: parseFloat((container.querySelector('#setTankCap') as HTMLInputElement).value) || 15000,
      pulseCalibrationFactor: parseFloat((container.querySelector('#setCalib') as HTMLInputElement).value) || 0.00238,
      defaultPdfLang: ((container.querySelector('#setPdfLang') as HTMLSelectElement).value as 'ar' | 'fr') || 'ar',
    });
    await reloadSnapshot();
    showToast('Paramètres enregistrés avec succès.');
  };

  // Backup actions
  (container.querySelector('#btnBackupNow') as HTMLElement).onclick = async () => {
    if (db.isDemoMode()) {
      showToast('Quittez le Mode Démo pour sauvegarder vos données réelles.', 'info');
      return;
    }
    const { diskPath } = await createBackupSnapshot({ trigger: 'manual', downloadFile: true });
    await refreshBackupTable();
    showToast(diskPath ? `Sauvegarde enregistrée : ${diskPath}` : 'Sauvegarde 1-clic enregistrée et téléchargée !');
  };

  (container.querySelector('#btnSaveBackupSchedule') as HTMLElement).onclick = async () => {
    const cur = await db.settings.get();
    await db.settings.save({
      ...cur,
      autoBackupEnabled: (container.querySelector('#setAutoBackupEnabled') as HTMLInputElement).checked,
      autoBackupTime: (container.querySelector('#setAutoBackupTime') as HTMLInputElement).value || '18:00',
      backupRetentionDays: parseInt((container.querySelector('#setBackupRetention') as HTMLSelectElement).value, 10) || 14,
    });
    await reloadSnapshot();
    showToast('Planning de sauvegarde quotidienne enregistré.');
  };

  const folderBtn = container.querySelector('#btnChooseBackupFolder') as HTMLElement | null;
  if (folderBtn) {
    folderBtn.onclick = async () => {
      const api = (window as any).electronAPI;
      const res = await api?.chooseBackupFolder?.();
      if (res?.chosen && res.folder) {
        const cur = await db.settings.get();
        await db.settings.save({ ...cur, backupFolder: res.folder });
        await reloadSnapshot();
        showToast(`Dossier de sauvegarde configuré : ${res.folder}`);
      }
    };
  }

  const jsonInput = container.querySelector('#importJsonInput') as HTMLInputElement;
  jsonInput.onchange = async () => {
    const f = jsonInput.files?.[0];
    if (!f) return;
    try {
      const snap = JSON.parse(await f.text()) as AppSnapshot;
      if (!snap || !Array.isArray(snap.producers)) throw new Error('Format JSON invalide');
      if (!await showConfirm('Restaurer fichier JSON', 'Remplacer les données actuelles par cette sauvegarde JSON ?', 'Restaurer')) return;
      await db.restoreSnapshot(snap);
      await reloadSnapshot();
      showToast('Sauvegarde JSON restaurée avec succès !');
    } catch (err: any) {
      showToast(`Erreur restauration : ${err?.message || err}`, 'error');
    }
  };

  (container.querySelector('#btnSettingsImportExcel') as HTMLElement).onclick = () => openImportExcelModal();

  // Isolated Demo Mode controls
  const enterDemoBtn = container.querySelector('#btnEnterDemoMode') as HTMLElement | null;
  if (enterDemoBtn) {
    enterDemoBtn.onclick = async () => {
      await enterDemoMode(state.month, true);
      state.selectedCollectorId = null;
      state.profileClientId = null;
      state.profileProducerId = null;
      state.profileCollectorId = null;
      await reloadSnapshot();
      showToast('Mode Démo activé — vos données réelles sont protégées.');
    };
  }

  const exitDemoBtn = container.querySelector('#btnExitDemoMode') as HTMLElement | null;
  if (exitDemoBtn) {
    exitDemoBtn.onclick = async () => {
      await exitDemoMode();
      state.selectedCollectorId = null;
      state.profileClientId = null;
      state.profileProducerId = null;
      state.profileCollectorId = null;
      await reloadSnapshot();
      showToast('Retour sur vos données réelles.');
    };
  }

  const resetDemoBtn = container.querySelector('#btnResetDemoOnly') as HTMLElement | null;
  if (resetDemoBtn) {
    resetDemoBtn.onclick = async () => {
      await seedDemoData(state.month);
      await reloadSnapshot();
      showToast('Jeu de données démo rechargé.');
    };
  }

  // Safe typed-confirmation reset
  const resetBtn = container.querySelector('#btnSettingsReset') as HTMLElement | null;
  if (resetBtn) {
    resetBtn.onclick = () => openSafeResetModal();
  }
}
