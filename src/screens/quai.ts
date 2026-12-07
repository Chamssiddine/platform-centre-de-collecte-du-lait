import { db } from '../db.js';
import {
  fmtL,
  fmtTnd,
  formatMonthLabel,
  round2,
  round3,
} from '../engine.js';
import { icon } from '../icons.js';
import { navigate, openCollectorProfile, reloadSnapshot, state } from '../state.js';
import type { MilkShift } from '../types.js';
import { esc, openBonReceptionModal, showConfirm, showToast } from '../ui.js';

// Module-level live pump simulator / serial flowmeter state
let liveLiters = 0;
let liveRateLpm = 0;
let pumpTimer: number | null = null;
let serialPort: any = null;
let serialActive = false;

function stopSimulation(): void {
  if (pumpTimer !== null) {
    window.clearInterval(pumpTimer);
    pumpTimer = null;
  }
  liveRateLpm = 0;
}

export function renderQuaiScreen(container: HTMLElement): void {
  const { snapshot, month } = state;
  const cols = snapshot.collectors;
  const defaultDate = state.selectedDate.startsWith(month) ? state.selectedDate : `${month}-01`;

  const monthDocks = snapshot.dockMeasurements
    .filter(m => m.date.startsWith(month))
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));

  const monthSales = snapshot.sales
    .filter(s => s.date.startsWith(month))
    .sort((a, b) => b.date.localeCompare(a.date));

  const totalDockL = round3(monthDocks.reduce((s, m) => s + (m.flowmeterLiters || 0), 0));
  const totalDeclL = round3(monthDocks.reduce((s, m) => s + (m.collectorDeclaredLiters ?? 0), 0));
  const totalSoldL = round3(monthSales.reduce((s, x) => s + (x.liters || 0), 0));
  const totalSoldAmt = round3(monthSales.reduce((s, x) => s + (x.totalAmount || x.liters * x.pricePerLiter), 0));
  const colNameById = new Map(cols.map(c => [c.id!, c.name]));

  container.innerHTML = `
    <div class="screen-scroll">
      <div class="screen-head">
        <div>
          <h1 class="screen-title">Quai, Débitmètre & Ventes Usines</h1>
          <p class="screen-sub">${esc(formatMonthLabel(month))} · Réception citerne collecteurs & expéditions laiteries</p>
        </div>
        <div class="mini-kpi-inline">
          <span>${icon('gauge', 14, 'muted')} Mesuré : <strong>${fmtL(totalDockL)} L</strong></span>
          <span>${icon('clipboard', 14, 'muted')} Déclaré : <strong>${fmtL(totalDeclL)} L</strong></span>
          <span>${icon('factory', 14, 'text-emerald')} Vendu : <strong class="text-emerald">${fmtL(totalSoldL)} L (${fmtTnd(totalSoldAmt)} TND)</strong></span>
        </div>
      </div>

      <div class="dashboard-2col">
        <!-- Left: Flowmeter & Collector Dock Receipt (fixed zero-overflow form layout!) -->
        <div class="card">
          <div class="card-head">
            <div>
              <h3>${icon('gauge', 16)} Réception Collecteur au Quai</h3>
              <span class="card-sub">Comparez le volume réel du débitmètre face au volume déclaré par le collecteur</span>
            </div>
            <span class="badge ${pumpTimer || serialActive ? 'badge-emerald' : 'badge-slate'}" id="meterStatusBadge">
              ${serialActive ? 'Série Connecté' : pumpTimer ? 'Pompe Active' : 'Veille'}
            </span>
          </div>

          <div class="meter-console">
            <div class="meter-readout">
              <div class="meter-digits" id="liveMeterDigits">${liveLiters.toFixed(1)} <small>L</small></div>
              <div class="meter-rate" id="liveMeterRate">Débit : ${liveRateLpm.toFixed(1)} L/min · Calib: ${snapshot.settings.pulseCalibrationFactor} L/imp</div>
            </div>
            <div class="meter-controls">
              <button type="button" class="btn btn-primary btn-sm" id="btnSimPump">${pumpTimer ? `${icon('square', 13)} Arrêter Pompe` : `${icon('play', 13)} Simuler Pompe`}</button>
              <button type="button" class="btn btn-console btn-sm" id="btnConnectSerial">${icon('usb', 13)} USB</button>
              <button type="button" class="btn btn-console btn-sm" id="btnResetMeter" title="Remettre à zéro">${icon('rotateCcw', 13)} 0.0</button>
              <button type="button" class="btn btn-success btn-sm" id="btnCopyMeter">${icon('copy', 13)} Copier</button>
            </div>
          </div>

          <div class="form-grid" style="margin-top:14px">
            <div class="field">
              <label>Collecteur *</label>
              <select id="dockCollector">
                ${cols.length === 0 ? '<option value="">— Aucun collecteur —</option>' : cols.map(c => `
                  <option value="${c.id}" ${c.id === state.selectedCollectorId ? 'selected' : ''}>${esc(c.name)}${c.truckPlate ? ` (${esc(c.truckPlate)})` : ''}</option>
                `).join('')}
              </select>
            </div>
            <div class="field">
              <label>Date de réception</label>
              <input type="date" id="dockDate" value="${esc(defaultDate)}" />
            </div>
            <div class="field">
              <label>Créneau (Matin / Soir)</label>
              <select id="dockShift">
                <option value="matin">Matin</option>
                <option value="soir">Soir</option>
              </select>
            </div>
            <div class="field">
              <label>Heure</label>
              <input type="time" id="dockTime" value="08:00" />
            </div>
            <div class="field">
              <label>Volume Débitmètre (L) *</label>
              <input type="number" id="dockFlowLiters" step="0.1" min="0" placeholder="Ex: 420.5" />
            </div>
            <div class="field">
              <label>Volume Déclaré Collecteur (L)</label>
              <input type="number" id="dockDeclaredLiters" step="0.1" min="0" placeholder="Ex: 430.0" />
            </div>
            <div class="field">
              <label>Température (°C) & Densité</label>
              <div class="inline-fields">
                <input type="number" id="dockTemp" step="0.1" placeholder="4.4 °C" style="flex:1" />
                <input type="number" id="dockDens" step="0.001" placeholder="1.031" style="flex:1" />
              </div>
            </div>
            <div class="field">
              <label>Écart instantané</label>
              <div id="dockLiveDiff" class="live-diff-box muted">Saisissez Débitmètre & Déclaré</div>
            </div>
            <div class="field field-full">
              <label>Note / Observation</label>
              <input type="text" id="dockNote" placeholder="Ex: Contrôle conforme, citerne propre" />
            </div>
          </div>
          <div style="margin-top:12px;display:flex;justify-content:flex-end">
            <button type="button" class="btn btn-primary" id="btnSaveDock">${icon('check', 15)} Enregistrer Réception Quai</button>
          </div>
        </div>

        <!-- Right: Milk Sales to Dairy Factories -->
        <div class="card">
          <div class="card-head">
            <div>
              <h3>${icon('factory', 16)} Expéditions & Ventes Usines</h3>
              <span class="card-sub">Saisie rapide ou Bon de Réception complet (DS / MG / H2O, N° OL, Dépotage)</span>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="btnQuaiFullBon">${icon('receipt', 14)} Bon Complet</button>
          </div>
          <div class="form-grid">
            <div class="field">
              <label>Acheteur / Laiterie *</label>
              <input type="text" id="saleBuyer" list="buyersDatalist" placeholder="Ex: Centrale Laitière du Nord" />
              <datalist id="buyersDatalist">
                ${snapshot.clients.map(c => `<option value="${esc(c.name)}"></option>`).join('')}
                <option value="Centrale Laitière du Nord"></option>
                <option value="Centrale Laitière Vitalait"></option>
                <option value="Délice Danone"></option>
                <option value="Natilait"></option>
              </datalist>
            </div>
            <div class="field">
              <label>Date de vente</label>
              <input type="date" id="saleDate" value="${esc(defaultDate)}" />
            </div>
            <div class="field">
              <label>Litres vendus (L) *</label>
              <input type="number" id="saleLiters" step="1" min="0" placeholder="Ex: 1200" />
            </div>
            <div class="field">
              <label>Prix vente (TND/L)</label>
              <input type="number" id="salePrice" step="0.005" min="0" value="${snapshot.settings.sellPricePerLiter.toFixed(3)}" />
            </div>
            <div class="field">
              <label>Matricule Citerne Usine</label>
              <input type="text" id="salePlate" placeholder="Ex: 167-TN-3102" />
            </div>
            <div class="field">
              <label>Montant Total Estimé</label>
              <div id="saleTotalPreview" class="live-diff-box text-emerald">0.000 TND</div>
            </div>
            <div class="field field-full">
              <label>Note (MG %, bon de livraison...)</label>
              <input type="text" id="saleNote" placeholder="Ex: BL #412 · MG 3.8%" />
            </div>
          </div>
          <div style="margin-top:12px;display:flex;justify-content:flex-end">
            <button type="button" class="btn btn-success" id="btnSaveSale">${icon('check', 15)} Enregistrer Vente Usine</button>
          </div>

          <div class="table-wrap" style="margin-top:16px;max-height:240px">
            <table class="data-table compact" id="salesHistoryTable">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Usine</th>
                  <th class="num">Litres</th>
                  <th class="num">Prix/L</th>
                  <th class="num">Total (TND)</th>
                  <th class="num"></th>
                </tr>
              </thead>
              <tbody>
                ${monthSales.length === 0 ? `
                  <tr><td colspan="6" class="empty-cell">Aucune vente enregistrée sur ce mois.</td></tr>
                ` : monthSales.map(s => `
                  <tr>
                    <td>${esc(s.date)}</td>
                    <td><strong>${esc(s.buyerName)}</strong>${s.truckPlate ? `<div class="sub-cell">${esc(s.truckPlate)}</div>` : ''}</td>
                    <td class="num">${fmtL(s.liters)} L</td>
                    <td class="num">${s.pricePerLiter.toFixed(3)}</td>
                    <td class="num text-emerald"><strong>${fmtTnd(s.totalAmount)}</strong></td>
                    <td class="num"><button type="button" class="btn btn-ghost btn-xs" data-del-sale="${s.id}" title="Supprimer" aria-label="Supprimer">${icon('trash', 13)}</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Dock Receipts History Table -->
      <div class="card" style="margin-top:16px">
        <div class="card-head">
          <div>
            <h3>Historique Réceptions Quai (${monthDocks.length})</h3>
            <span class="card-sub">Contrôle Débitmètre vs Déclaré Collecteur sur ${esc(formatMonthLabel(month))}</span>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table" id="dockHistoryTable">
            <thead>
              <tr>
                <th>Date</th>
                <th>Créneau</th>
                <th>Collecteur</th>
                <th class="num">Débitmètre (L)</th>
                <th class="num">Déclaré (L)</th>
                <th class="num">Écart</th>
                <th class="num">Temp / Densité</th>
                <th>Note</th>
                <th class="num"></th>
              </tr>
            </thead>
            <tbody>
              ${monthDocks.length === 0 ? `
                <tr><td colspan="9" class="empty-cell">Aucune mesure au quai sur ce mois.</td></tr>
              ` : monthDocks.map(m => {
                const diff = m.collectorDeclaredLiters !== undefined ? round2(m.flowmeterLiters - m.collectorDeclaredLiters) : null;
                const pct = diff !== null && m.collectorDeclaredLiters ? round2((diff / m.collectorDeclaredLiters) * 100) : 0;
                const cls = diff === null ? '' : Math.abs(pct) >= 5 ? 'badge-rose' : Math.abs(pct) >= 2 ? 'badge-amber' : 'badge-emerald';
                return `
                  <tr>
                    <td>${esc(m.date)} <span class="muted">${esc(m.time)}</span></td>
                    <td><span class="badge ${m.shift === 'matin' ? 'badge-amber' : 'badge-indigo'}">${icon(m.shift === 'matin' ? 'sun' : 'moon', 12)} ${m.shift === 'matin' ? 'Matin' : 'Soir'}</span></td>
                    <td><a href="#" class="link-strong" data-dock-col="${m.collectorId}">${esc(colNameById.get(m.collectorId) || `#${m.collectorId}`)}</a></td>
                    <td class="num"><strong>${fmtL(m.flowmeterLiters)} L</strong></td>
                    <td class="num">${m.collectorDeclaredLiters !== undefined ? `${fmtL(m.collectorDeclaredLiters)} L` : '—'}</td>
                    <td class="num">${diff !== null ? `<span class="badge ${cls}">${diff >= 0 ? '+' : ''}${fmtL(diff)} L (${pct}%)</span>` : '—'}</td>
                    <td class="num muted">${m.temperature ? `${m.temperature}°C` : '—'} ${m.density ? `· ${m.density}` : ''}</td>
                    <td class="muted">${esc(m.note || '')}</td>
                    <td class="num"><button type="button" class="btn btn-ghost btn-xs" data-del-dock="${m.id}" title="Supprimer" aria-label="Supprimer">${icon('trash', 13)}</button></td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  // Wire flowmeter simulator & live readout
  const updateMeterUI = () => {
    const dig = container.querySelector('#liveMeterDigits');
    const rate = container.querySelector('#liveMeterRate');
    const badge = container.querySelector('#meterStatusBadge');
    const btnSim = container.querySelector('#btnSimPump');
    if (dig) dig.innerHTML = `${liveLiters.toFixed(1)} <small>L</small>`;
    if (rate) rate.textContent = `Débit : ${liveRateLpm.toFixed(1)} L/min · Calib: ${snapshot.settings.pulseCalibrationFactor} L/imp`;
    if (badge) {
      badge.className = `badge ${pumpTimer || serialActive ? 'badge-emerald' : 'badge-slate'}`;
      badge.textContent = serialActive ? 'Série Connecté' : pumpTimer ? 'Pompe Active' : 'Veille';
    }
    if (btnSim) btnSim.innerHTML = pumpTimer ? `${icon('square', 13)} Arrêter Pompe` : `${icon('play', 13)} Simuler Pompe`;
  };

  (container.querySelector('#btnSimPump') as HTMLElement).onclick = () => {
    if (pumpTimer !== null) {
      stopSimulation();
      updateMeterUI();
    } else {
      liveRateLpm = 145;
      pumpTimer = window.setInterval(() => {
        liveLiters = round2(liveLiters + 4.8);
        liveRateLpm = round2(140 + Math.random() * 12);
        updateMeterUI();
      }, 250);
      updateMeterUI();
    }
  };

  (container.querySelector('#btnResetMeter') as HTMLElement).onclick = () => {
    liveLiters = 0;
    updateMeterUI();
  };

  const flowInput = container.querySelector('#dockFlowLiters') as HTMLInputElement;
  const declInput = container.querySelector('#dockDeclaredLiters') as HTMLInputElement;
  const diffBox = container.querySelector('#dockLiveDiff') as HTMLElement;

  const updateDockDiff = () => {
    const f = parseFloat(flowInput.value || '');
    const d = parseFloat(declInput.value || '');
    if (isFinite(f) && isFinite(d) && d > 0) {
      const diff = round2(f - d);
      const pct = round2((diff / d) * 100);
      const cls = Math.abs(pct) >= 5 ? 'text-rose' : Math.abs(pct) >= 2 ? 'text-amber' : 'text-emerald';
      diffBox.innerHTML = `<span class="${cls}" style="font-weight:700">${diff >= 0 ? '+' : ''}${fmtL(diff)} L (${pct}%)</span>`;
    } else {
      diffBox.textContent = 'Saisissez Débitmètre & Déclaré';
    }
  };
  flowInput.oninput = updateDockDiff;
  declInput.oninput = updateDockDiff;

  (container.querySelector('#btnCopyMeter') as HTMLElement).onclick = () => {
    flowInput.value = liveLiters.toFixed(1);
    updateDockDiff();
    showToast(`${liveLiters.toFixed(1)} L copiés dans le formulaire.`);
  };

  (container.querySelector('#btnConnectSerial') as HTMLElement).onclick = async () => {
    const navSerial = (navigator as any).serial;
    if (!navSerial) {
      showToast('Web Serial non disponible dans ce navigateur — utilisez le simulateur ou la saisie manuelle.', 'info');
      return;
    }
    try {
      serialPort = await navSerial.requestPort();
      await serialPort.open({ baudRate: 9600 });
      serialActive = true;
      updateMeterUI();
      showToast('Débitmètre série connecté !');
      const decoder = new TextDecoderStream();
      serialPort.readable.pipeTo(decoder.writable);
      const reader = decoder.readable.getReader();
      let buf = '';
      while (serialActive) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value || '';
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() || '';
        for (const line of lines) {
          const m = line.match(/([0-9]+(?:\.[0-9]+)?)/);
          if (m) {
            const rawVal = parseFloat(m[1]);
            liveLiters = line.toLowerCase().includes('p')
              ? round2(rawVal * snapshot.settings.pulseCalibrationFactor)
              : round2(rawVal);
            updateMeterUI();
          }
        }
      }
    } catch (err: any) {
      serialActive = false;
      updateMeterUI();
      showToast(`Débitmètre série : ${err?.message || 'connexion annulée'}`, 'info');
    }
  };

  // Shift auto-time helper
  const shiftSel = container.querySelector('#dockShift') as HTMLSelectElement;
  const timeInp = container.querySelector('#dockTime') as HTMLInputElement;
  shiftSel.onchange = () => {
    timeInp.value = shiftSel.value === 'matin' ? '08:00' : '18:00';
  };

  (container.querySelector('#btnSaveDock') as HTMLElement).onclick = async () => {
    const colId = parseInt((container.querySelector('#dockCollector') as HTMLSelectElement).value || '', 10);
    const date = (container.querySelector('#dockDate') as HTMLInputElement).value || defaultDate;
    const shift = (shiftSel.value as MilkShift) || 'matin';
    const time = timeInp.value || '08:00';
    const flowmeterLiters = round3(parseFloat(flowInput.value || '0'));
    const declRaw = declInput.value.trim();
    const collectorDeclaredLiters = declRaw ? round3(parseFloat(declRaw)) : undefined;
    const tempRaw = (container.querySelector('#dockTemp') as HTMLInputElement).value.trim();
    const densRaw = (container.querySelector('#dockDens') as HTMLInputElement).value.trim();
    const note = (container.querySelector('#dockNote') as HTMLInputElement).value.trim();

    if (!colId) { showToast('Sélectionnez un collecteur.', 'error'); return; }
    if (!flowmeterLiters || flowmeterLiters <= 0) { showToast('Saisissez un volume Débitmètre > 0.', 'error'); return; }

    await db.dockMeasurements.add({
      collectorId: colId,
      date,
      shift,
      time,
      flowmeterLiters,
      collectorDeclaredLiters,
      temperature: tempRaw ? parseFloat(tempRaw) : undefined,
      density: densRaw ? parseFloat(densRaw) : undefined,
      source: serialActive || pumpTimer ? 'flowmeter' : 'manual',
      note,
      createdAt: Date.now(),
    });
    await reloadSnapshot();
    showToast(`Réception quai (${fmtL(flowmeterLiters)} L) enregistrée.`);
  };

  // Milk sale form live preview & save
  const sLiters = container.querySelector('#saleLiters') as HTMLInputElement;
  const sPrice = container.querySelector('#salePrice') as HTMLInputElement;
  const sPreview = container.querySelector('#saleTotalPreview') as HTMLElement;
  const updateSalePreview = () => {
    const l = parseFloat(sLiters.value || '0') || 0;
    const p = parseFloat(sPrice.value || '0') || 0;
    sPreview.textContent = `${fmtTnd(l * p)} TND`;
  };
  sLiters.oninput = updateSalePreview;
  sPrice.oninput = updateSalePreview;

  (container.querySelector('#btnQuaiFullBon') as HTMLElement).onclick = () => openBonReceptionModal();

  (container.querySelector('#btnSaveSale') as HTMLElement).onclick = async () => {
    const buyerName = (container.querySelector('#saleBuyer') as HTMLInputElement).value.trim();
    const date = (container.querySelector('#saleDate') as HTMLInputElement).value || defaultDate;
    const liters = round3(parseFloat(sLiters.value || '0'));
    const pricePerLiter = round3(parseFloat(sPrice.value || '0'));
    const truckPlate = (container.querySelector('#salePlate') as HTMLInputElement).value.trim();
    const note = (container.querySelector('#saleNote') as HTMLInputElement).value.trim();

    if (!buyerName) { showToast('Indiquez le nom de la laiterie / acheteur.', 'error'); return; }
    if (!liters || liters <= 0) { showToast('Saisissez une quantité en litres > 0.', 'error'); return; }

    const matchedClient = snapshot.clients.find(c => c.name.trim().toLowerCase() === buyerName.toLowerCase());
    await db.sales.add({
      clientId: matchedClient?.id ?? null,
      buyerName,
      supplierCode: matchedClient?.supplierCode || snapshot.settings.supplierCode,
      supplierName: snapshot.settings.centerName,
      date,
      liters,
      pricePerLiter,
      totalAmount: round3(liters * pricePerLiter),
      truckPlate,
      note,
      createdAt: Date.now(),
    });
    await reloadSnapshot();
    showToast(`Vente de ${fmtL(liters)} L à ${buyerName} enregistrée.`);
  };
  void navigate;

  // Delete handlers & collector links
  container.querySelectorAll('[data-del-dock]').forEach(btn => {
    (btn as HTMLElement).onclick = async () => {
      const id = parseInt((btn as HTMLElement).dataset.delDock || '', 10);
      if (id && await showConfirm('Supprimer réception', 'Supprimer cette mesure au quai ?')) {
        await db.dockMeasurements.delete(id);
        await reloadSnapshot();
        showToast('Mesure supprimée.');
      }
    };
  });

  container.querySelectorAll('[data-del-sale]').forEach(btn => {
    (btn as HTMLElement).onclick = async () => {
      const id = parseInt((btn as HTMLElement).dataset.delSale || '', 10);
      if (id && await showConfirm('Supprimer vente', 'Supprimer cette vente usine ?')) {
        await db.sales.delete(id);
        await reloadSnapshot();
        showToast('Vente supprimée.');
      }
    };
  });

  container.querySelectorAll('[data-dock-col]').forEach(el => {
    (el as HTMLElement).onclick = (e) => {
      e.preventDefault();
      const id = parseInt((el as HTMLElement).dataset.dockCol || '', 10);
      if (id) openCollectorProfile(id);
    };
  });
}
