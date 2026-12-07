import { db } from '../db.js';
import {
  computeProducerMonthStatement,
  daysInMonth,
  fmtL,
  fmtTnd,
  formatMonthLabel,
  getThreeDayBlocks,
  round2,
  round3,
} from '../engine.js';
import {
  buildMonthlyExcelXML,
  buildMonthlyStatementPDFHTML,
  openPdfPreview,
  triggerFileDownload,
} from '../export.js';
import { icon } from '../icons.js';
import {
  navigate,
  openProducerProfile,
  reloadSnapshot,
  state,
  type EntryMode,
} from '../state.js';
import type { Delivery, MilkShift, Producer } from '../types.js';
import {
  esc,
  openFeedAdvanceModal,
  openPayDebtModal,
  openProducerFormModal,
  showToast,
} from '../ui.js';

/** Upsert or delete a producer's delivery for an exact (producerId, date, shift) tuple. */
async function upsertShiftDelivery(opts: {
  producer: Producer;
  date: string;
  shift: MilkShift;
  liters: number;
  time?: string;
  temperature?: number;
  density?: number;
  note?: string;
}): Promise<void> {
  const all = await db.deliveries.getAll();
  const matches = all.filter(
    d => d.producerId === opts.producer.id && d.date === opts.date && d.shift === opts.shift
  );
  const cleanL = Math.max(0, round3(opts.liters));

  if (cleanL <= 0) {
    for (const m of matches) {
      if (m.id) await db.deliveries.delete(m.id);
    }
    return;
  }

  const defaultTime = opts.shift === 'matin' ? '07:45' : '17:30';
  if (matches.length > 0) {
    // Keep first record updated, delete any accidental duplicates for same slot
    const primary = matches[0];
    await db.deliveries.put({
      ...primary,
      collectorId: opts.producer.collectorId,
      liters: cleanL,
      time: opts.time ?? primary.time ?? defaultTime,
      temperature: opts.temperature !== undefined ? opts.temperature : primary.temperature,
      density: opts.density !== undefined ? opts.density : primary.density,
      note: opts.note !== undefined ? opts.note : primary.note,
      amountOverride: undefined,
    });
    for (let i = 1; i < matches.length; i++) {
      if (matches[i].id) await db.deliveries.delete(matches[i].id!);
    }
  } else {
    await db.deliveries.add({
      producerId: opts.producer.id!,
      collectorId: opts.producer.collectorId,
      date: opts.date,
      shift: opts.shift,
      time: opts.time || defaultTime,
      liters: cleanL,
      pricePerLiter: state.snapshot.settings.pricePerLiter,
      temperature: opts.temperature,
      density: opts.density,
      note: opts.note,
      createdAt: Date.now(),
    });
  }
}

function getSlotDelivery(
  deliveries: Delivery[],
  producerId: number,
  date: string,
  shift: MilkShift
): { liters: number; record?: Delivery } {
  let liters = 0;
  let first: Delivery | undefined;
  for (const d of deliveries) {
    if (d.producerId === producerId && d.date === date && d.shift === shift) {
      liters += d.liters || 0;
      if (!first) first = d;
    }
  }
  return { liters: round3(liters), record: first };
}

export function renderCollecteScreen(container: HTMLElement): void {
  const { snapshot, month, entryMode } = state;
  const collectors = snapshot.collectors;

  // In 3day or 1day entry mode, default to first collector if available & none selected
  let activeCollectorId = state.selectedCollectorId;
  if (activeCollectorId === null && collectors.length > 0 && entryMode !== 'month') {
    activeCollectorId = collectors[0].id!;
    state.selectedCollectorId = activeCollectorId;
  }

  const activeCollector = collectors.find(c => c.id === activeCollectorId) || null;
  const scopedProducers = activeCollectorId !== null
    ? snapshot.producers.filter(p => p.collectorId === activeCollectorId)
    : snapshot.producers;

  // Sort producers naturally by numeric code then name
  const sortedProducers = [...scopedProducers].sort((a, b) => {
    const na = parseInt(a.code || '', 10);
    const nb = parseInt(b.code || '', 10);
    if (!isNaN(na) && !isNaN(nb) && na !== nb) return na - nb;
    return a.name.localeCompare(b.name);
  });

  const blocks = getThreeDayBlocks(month);
  const currentBlock = blocks[state.blockIdx] || blocks[0];

  // Reconciliation banner figures scoped to active period (3-day block, 1-day, or full month)
  const periodDates = entryMode === '3day'
    ? new Set(currentBlock.dates)
    : entryMode === '1day'
      ? new Set([state.selectedDate])
      : null;

  const scopedProdIds = new Set(sortedProducers.map(p => p.id!));
  const periodDeliveries = snapshot.deliveries.filter(d => {
    if (!scopedProdIds.has(d.producerId)) return false;
    return periodDates ? periodDates.has(d.date) : d.date.startsWith(month);
  });
  const periodDocks = snapshot.dockMeasurements.filter(m => {
    if (activeCollectorId !== null && m.collectorId !== activeCollectorId) return false;
    return periodDates ? periodDates.has(m.date) : m.date.startsWith(month);
  });

  const prodSumL = round3(periodDeliveries.reduce((s, d) => s + (d.liters || 0), 0));
  const dockSumL = round3(periodDocks.reduce((s, m) => s + (m.flowmeterLiters || 0), 0));
  const declSumL = round3(periodDocks.reduce((s, m) => s + (m.collectorDeclaredLiters ?? 0), 0));
  const diffL = round3(dockSumL - prodSumL);
  const diffPct = dockSumL > 0 ? round2((diffL / dockSumL) * 100) : 0;
  const diffClass = Math.abs(diffPct) >= 5 ? 'badge-rose' : Math.abs(diffPct) >= 2 ? 'badge-amber' : 'badge-emerald';

  // Compute monthly statements once for quick reference & Bilan mode
  const statements = sortedProducers.map(p =>
    computeProducerMonthStatement(p, month, snapshot.deliveries, snapshot.txs, snapshot.settings)
  );
  const stmtByPid = new Map(statements.map(st => [st.producer.id!, st]));

  const periodLabel = entryMode === '3day'
    ? `${currentBlock.label} · ${formatMonthLabel(month)}`
    : entryMode === '1day'
      ? state.selectedDate
      : formatMonthLabel(month);

  container.innerHTML = `
    <div class="collecte-layout">
      <!-- Top Controls Bar -->
      <div class="collecte-toolbar">
        <div class="toolbar-row">
          <div class="pill-bar">
            ${collectors.map(c => {
              const cnt = snapshot.producers.filter(p => p.collectorId === c.id).length;
              return `<button type="button" class="pill ${activeCollectorId === c.id ? 'active' : ''}" data-col-pill="${c.id}">
                ${icon('truck', 13)} ${esc(c.name)} <span class="pill-cnt">${cnt}</span>
              </button>`;
            }).join('')}
            <button type="button" class="pill ${activeCollectorId === null ? 'active' : ''}" data-col-pill="all">
              Tous <span class="pill-cnt">${snapshot.producers.length}</span>
            </button>
          </div>

          <div class="toolbar-actions">
            <div class="segmented">
              <button type="button" class="seg-btn ${entryMode === '3day' ? 'active' : ''}" data-entry-mode="3day">${icon('calendar', 13)} Par 3 Jours</button>
              <button type="button" class="seg-btn ${entryMode === '1day' ? 'active' : ''}" data-entry-mode="1day">${icon('sun', 13)} Par Jour</button>
              <button type="button" class="seg-btn ${entryMode === 'month' ? 'active' : ''}" data-entry-mode="month">${icon('clipboard', 13)} Bilan Mois</button>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="btnAddProdCollecte">${icon('plus', 14)} Producteur</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btnPdfCollecte">${icon('printer', 14)} PDF (AR/FR)</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btnExcelCollecte">${icon('fileSpreadsheet', 14)} Excel</button>
          </div>
        </div>

        <!-- Secondary Period Switcher (3-day blocks OR 1-day date picker) -->
        ${entryMode === '3day' ? `
          <div class="block-bar">
            <span class="block-bar-title">Tranches 3 jours :</span>
            <div class="block-chips">
              ${blocks.map((b, idx) => {
                const bSet = new Set(b.dates);
                const bSum = round2(
                  snapshot.deliveries
                    .filter(d => scopedProdIds.has(d.producerId) && bSet.has(d.date))
                    .reduce((s, d) => s + (d.liters || 0), 0)
                );
                return `
                  <button type="button" class="block-chip ${idx === state.blockIdx ? 'active' : ''} ${bSum > 0 ? 'has-data' : ''}" data-block-idx="${idx}">
                    <span>${b.label}</span>
                    ${bSum > 0 ? `<small>${fmtL(bSum)}L</small>` : ''}
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        ` : entryMode === '1day' ? `
          <div class="day-bar">
            <button type="button" class="btn btn-ghost btn-sm" id="prevDayBtn">${icon('chevronLeft', 14)} Jour préc.</button>
            <input type="date" id="singleDayInput" value="${esc(state.selectedDate)}" class="date-input-inline" />
            <button type="button" class="btn btn-ghost btn-sm" id="nextDayBtn">Jour suiv. ${icon('chevronRight', 14)}</button>
            <span class="muted" style="margin-left:auto;font-size:12px">Saisie rapide Matin & Soir avec heure, température et densité</span>
          </div>
        ` : ''}

        <!-- Dock Reconciliation Strip -->
        <div class="reconcile-strip" id="collecteReconcileStrip">
          <div class="reconcile-item">
            <span class="rec-label">Période :</span>
            <strong>${esc(periodLabel)}</strong>
          </div>
          <div class="reconcile-item">
            ${icon('gauge', 13, 'muted')}
            <span class="rec-label">Débitmètre :</span>
            <strong id="recDockVal">${fmtL(dockSumL)} L</strong>
          </div>
          <div class="reconcile-item">
            <span class="rec-label">Déclaré :</span>
            <strong>${fmtL(declSumL)} L</strong>
          </div>
          <div class="reconcile-item">
            <span class="rec-label">Producteurs :</span>
            <strong id="recProdVal">${fmtL(prodSumL)} L</strong>
          </div>
          <div class="reconcile-item">
            <span class="rec-label">Écart :</span>
            ${dockSumL > 0
              ? `<span class="badge ${diffClass}" id="recDiffVal">${diffL >= 0 ? '+' : ''}${fmtL(diffL)} L (${diffPct}%)</span>`
              : `<span class="muted" id="recDiffVal">Aucune mesure quai</span>`}
          </div>
          <button type="button" class="btn btn-ghost btn-xs" id="btnGoQuaiFromCollecte" style="margin-left:auto">
            ${icon('gauge', 13)} Saisir Débitmètre ${icon('arrowRight', 12)}
          </button>
        </div>
      </div>

      <!-- Scrollable Grid Container -->
      <div class="collecte-grid-wrap">
        ${sortedProducers.length === 0 ? `
          <div class="empty-inline" style="padding:40px">
            Aucun producteur pour ce collecteur. Cliquez sur <strong>➕ Producteur</strong> pour en ajouter un.
          </div>
        ` : entryMode === '3day'
          ? renderThreeDayTable(sortedProducers, currentBlock, snapshot.deliveries, stmtByPid)
          : entryMode === '1day'
            ? renderOneDayTable(sortedProducers, state.selectedDate, snapshot.deliveries, stmtByPid)
            : renderMonthlyBilanTable(statements)}
      </div>
    </div>
  `;

  // Wire top controls
  container.querySelectorAll('[data-col-pill]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      const v = (btn as HTMLElement).dataset.colPill;
      state.selectedCollectorId = v === 'all' ? null : parseInt(v || '', 10);
      renderCollecteScreen(container);
    };
  });

  container.querySelectorAll('[data-entry-mode]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      state.entryMode = ((btn as HTMLElement).dataset.entryMode as EntryMode) || '3day';
      renderCollecteScreen(container);
    };
  });

  container.querySelectorAll('[data-block-idx]').forEach(btn => {
    (btn as HTMLElement).onclick = () => {
      state.blockIdx = parseInt((btn as HTMLElement).dataset.blockIdx || '0', 10);
      renderCollecteScreen(container);
    };
  });

  const dayInput = container.querySelector('#singleDayInput') as HTMLInputElement | null;
  if (dayInput) {
    dayInput.onchange = () => {
      if (dayInput.value) {
        state.selectedDate = dayInput.value;
        state.month = dayInput.value.slice(0, 7);
        renderCollecteScreen(container);
      }
    };
  }
  const shiftDay = (delta: number) => {
    const [y, m, d] = state.selectedDate.split('-').map(Number);
    const maxD = daysInMonth(state.month);
    const nextD = Math.max(1, Math.min(maxD, d + delta));
    state.selectedDate = `${y}-${String(m).padStart(2, '0')}-${String(nextD).padStart(2, '0')}`;
    renderCollecteScreen(container);
  };
  const prevBtn = container.querySelector('#prevDayBtn') as HTMLElement | null;
  if (prevBtn) prevBtn.onclick = () => shiftDay(-1);
  const nextBtn = container.querySelector('#nextDayBtn') as HTMLElement | null;
  if (nextBtn) nextBtn.onclick = () => shiftDay(1);

  (container.querySelector('#btnAddProdCollecte') as HTMLElement).onclick = () => {
    openProducerFormModal(undefined, activeCollectorId);
  };
  (container.querySelector('#btnGoQuaiFromCollecte') as HTMLElement).onclick = () => {
    navigate('quai');
  };
  (container.querySelector('#btnPdfCollecte') as HTMLElement).onclick = () => {
    const colName = activeCollector?.name;
    openPdfPreview(
      `Relevé Mensuel — ${colName || 'Tous'} (${formatMonthLabel(month)})`,
      `releve_${month}_${colName || 'tous'}.pdf`,
      (lang) => buildMonthlyStatementPDFHTML(statements, { month, collectorName: colName, settings: snapshot.settings, lang }),
      snapshot.settings.defaultPdfLang || 'ar'
    );
  };
  (container.querySelector('#btnExcelCollecte') as HTMLElement).onclick = () => {
    const colName = activeCollector?.name;
    const xml = buildMonthlyExcelXML(statements, { month, collectorName: colName, lang: snapshot.settings.defaultPdfLang || 'ar' });
    triggerFileDownload(xml, `collecte_lait_${month}_${colName || 'tous'}.xls`);
    showToast('Export Excel téléchargé.');
  };

  // Wire producer profile links and action buttons
  container.querySelectorAll('[data-open-prod]').forEach(el => {
    (el as HTMLElement).onclick = (e) => {
      e.preventDefault();
      const id = parseInt((el as HTMLElement).dataset.openProd || '', 10);
      if (id) openProducerProfile(id);
    };
  });
  container.querySelectorAll('[data-row-feed]').forEach(el => {
    (el as HTMLElement).onclick = () => {
      const id = parseInt((el as HTMLElement).dataset.rowFeed || '', 10);
      if (id) openFeedAdvanceModal(id, 'feed', month);
    };
  });
  container.querySelectorAll('[data-row-avance]').forEach(el => {
    (el as HTMLElement).onclick = () => {
      const id = parseInt((el as HTMLElement).dataset.rowAvance || '', 10);
      if (id) openFeedAdvanceModal(id, 'advance', month);
    };
  });
  container.querySelectorAll('[data-row-pay]').forEach(el => {
    (el as HTMLElement).onclick = () => {
      const id = parseInt((el as HTMLElement).dataset.rowPay || '', 10);
      if (id) openPayDebtModal(id, month);
    };
  });

  // Wire 3-day & 1-day auto-save inputs + keyboard navigation
  const prodById = new Map(sortedProducers.map(p => [p.id!, p]));

  if (entryMode === '3day') {
    const inputs = Array.from(container.querySelectorAll('.cell-3day')) as HTMLInputElement[];
    inputs.forEach(inp => {
      inp.onchange = async () => {
        const pid = parseInt(inp.dataset.pid || '', 10);
        const date = inp.dataset.date || '';
        const shift = (inp.dataset.shift as MilkShift) || 'matin';
        const prod = prodById.get(pid);
        if (!prod || !date) return;
        const val = parseFloat(inp.value || '0') || 0;
        inp.classList.add('cell-saving');
        await upsertShiftDelivery({ producer: prod, date, shift, liters: val });
        await reloadSnapshot(false);
        inp.classList.remove('cell-saving');
        inp.classList.add('cell-saved');
        setTimeout(() => inp.classList.remove('cell-saved'), 650);
        updateThreeDayTotalsInPlace(container, sortedProducers, currentBlock);
      };

      // Keyboard navigation: Enter / ArrowDown moves to same column next row; ArrowUp moves up
      inp.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const rowIdx = parseInt(inp.dataset.row || '0', 10);
          const colIdx = parseInt(inp.dataset.col || '0', 10);
          const nextRow = e.key === 'ArrowUp' ? rowIdx - 1 : rowIdx + 1;
          const target = container.querySelector(`.cell-3day[data-row="${nextRow}"][data-col="${colIdx}"]`) as HTMLInputElement | null;
          if (target) {
            target.focus();
            target.select();
          }
        }
      };
    });
  } else if (entryMode === '1day') {
    const saveOneDayRow = async (tr: HTMLTableRowElement) => {
      const pid = parseInt(tr.dataset.pid || '', 10);
      const prod = prodById.get(pid);
      if (!prod) return;
      const date = state.selectedDate;
      const mL = parseFloat((tr.querySelector('.d1-matin') as HTMLInputElement)?.value || '0') || 0;
      const mT = (tr.querySelector('.d1-matin-time') as HTMLInputElement)?.value || '07:45';
      const sL = parseFloat((tr.querySelector('.d1-soir') as HTMLInputElement)?.value || '0') || 0;
      const sT = (tr.querySelector('.d1-soir-time') as HTMLInputElement)?.value || '17:30';
      const tempRaw = (tr.querySelector('.d1-temp') as HTMLInputElement)?.value;
      const densRaw = (tr.querySelector('.d1-dens') as HTMLInputElement)?.value;
      const note = (tr.querySelector('.d1-note') as HTMLInputElement)?.value.trim() || '';
      const temperature = tempRaw ? parseFloat(tempRaw) : undefined;
      const density = densRaw ? parseFloat(densRaw) : undefined;

      await upsertShiftDelivery({ producer: prod, date, shift: 'matin', liters: mL, time: mT, temperature, density, note });
      await upsertShiftDelivery({ producer: prod, date, shift: 'soir', liters: sL, time: sT, temperature, density, note });
      await reloadSnapshot(false);

      const totCell = tr.querySelector('.d1-row-total');
      if (totCell) totCell.textContent = `${fmtL(mL + sL)} L`;
      tr.classList.add('row-flash');
      setTimeout(() => tr.classList.remove('row-flash'), 600);
    };

    container.querySelectorAll('tr[data-pid]').forEach(row => {
      const tr = row as HTMLTableRowElement;
      tr.querySelectorAll('input').forEach(inp => {
        inp.onchange = () => { void saveOneDayRow(tr); };
      });
    });
  }
}

function updateThreeDayTotalsInPlace(
  container: HTMLElement,
  producers: Producer[],
  block: { days: number[]; dates: string[] }
): void {
  const { snapshot, month } = state;
  let grandBlock = 0;
  let grandMonth = 0;

  for (const p of producers) {
    const tr = container.querySelector(`tr[data-pid="${p.id}"]`);
    if (!tr) continue;
    let pBlock = 0;
    for (const date of block.dates) {
      pBlock += getSlotDelivery(snapshot.deliveries, p.id!, date, 'matin').liters;
      pBlock += getSlotDelivery(snapshot.deliveries, p.id!, date, 'soir').liters;
    }
    const pMonth = snapshot.deliveries
      .filter(d => d.producerId === p.id && d.date.startsWith(month))
      .reduce((s, d) => s + (d.liters || 0), 0);

    grandBlock += pBlock;
    grandMonth += pMonth;

    const bCell = tr.querySelector('.col-block-sum');
    const mCell = tr.querySelector('.col-month-sum');
    if (bCell) bCell.textContent = fmtL(pBlock);
    if (mCell) mCell.textContent = fmtL(pMonth);
  }

  // Update footer per-column sums
  block.dates.forEach(date => {
    (['matin', 'soir'] as MilkShift[]).forEach(shift => {
      const sum = producers.reduce((s, p) => s + getSlotDelivery(snapshot.deliveries, p.id!, date, shift).liters, 0);
      const cell = container.querySelector(`[data-foot-slot="${date}_${shift}"]`);
      if (cell) cell.textContent = sum > 0 ? fmtL(sum) : '0';
    });
  });

  const footBlock = container.querySelector('#footBlockTotal');
  const footMonth = container.querySelector('#footMonthTotal');
  if (footBlock) footBlock.textContent = `${fmtL(grandBlock)} L`;
  if (footMonth) footMonth.textContent = `${fmtL(grandMonth)} L`;

  const recProd = container.querySelector('#recProdVal');
  if (recProd) recProd.textContent = `${fmtL(grandBlock)} L`;
}

function renderThreeDayTable(
  producers: Producer[],
  block: { label: string; days: number[]; dates: string[] },
  deliveries: Delivery[],
  stmtByPid: Map<number, ReturnType<typeof computeProducerMonthStatement>>
): string {
  const slotTotals = new Map<string, number>();
  let grandBlock = 0;
  let grandMonth = 0;

  const rowsHtml = producers.map((p, rIdx) => {
    let rowBlock = 0;
    let colIdx = 0;
    const cells = block.dates.map(date => {
      const mVal = getSlotDelivery(deliveries, p.id!, date, 'matin').liters;
      const sVal = getSlotDelivery(deliveries, p.id!, date, 'soir').liters;
      rowBlock += mVal + sVal;
      slotTotals.set(`${date}_matin`, (slotTotals.get(`${date}_matin`) || 0) + mVal);
      slotTotals.set(`${date}_soir`, (slotTotals.get(`${date}_soir`) || 0) + sVal);
      const cM = colIdx++;
      const cS = colIdx++;
      return `
        <td class="td-input td-matin">
          <input type="number" step="0.5" min="0" class="grid-input cell-3day"
            data-pid="${p.id}" data-date="${date}" data-shift="matin" data-row="${rIdx}" data-col="${cM}"
            value="${mVal > 0 ? mVal : ''}" placeholder="0" aria-label="${esc(p.name)} ${date} matin" />
        </td>
        <td class="td-input td-soir">
          <input type="number" step="0.5" min="0" class="grid-input cell-3day"
            data-pid="${p.id}" data-date="${date}" data-shift="soir" data-row="${rIdx}" data-col="${cS}"
            value="${sVal > 0 ? sVal : ''}" placeholder="0" aria-label="${esc(p.name)} ${date} soir" />
        </td>
      `;
    }).join('');

    const st = stmtByPid.get(p.id!);
    const mTotal = st?.liters || 0;
    grandBlock += rowBlock;
    grandMonth += mTotal;

    return `
      <tr data-pid="${p.id}">
        <td class="num muted">${esc(p.code || String(rIdx + 1))}</td>
        <td class="sticky-name">
          <a href="#" class="link-strong" data-open-prod="${p.id}">${esc(p.name)}</a>
          ${st && st.credit > 0 ? `<span class="tiny-debt" title="Crédit à reporter">-${fmtTnd(st.credit)}</span>` : ''}
        </td>
        ${cells}
        <td class="num strong-cell col-block-sum">${fmtL(rowBlock)}</td>
        <td class="num col-month-sum">${fmtL(mTotal)}</td>
        <td class="num actions-cell">
          <button type="button" class="btn btn-ghost btn-xs" data-row-feed="${p.id}" title="Ajouter 5N/7N ou Avance">+5N/7N</button>
          <button type="button" class="btn btn-success btn-xs" data-row-pay="${p.id}" title="Encaisser paiement dette" aria-label="Payer dette">${icon('wallet', 12)}</button>
        </td>
      </tr>
    `;
  }).join('');

  return `
    <table class="data-table spreadsheet-table" id="grid3DayTable">
      <thead>
        <tr>
          <th rowspan="2" class="num" style="width:62px">Code</th>
          <th rowspan="2" class="sticky-name" style="min-width:190px">Producteur</th>
          ${block.days.map(d => `<th colspan="2" class="day-group-th">Jour ${d}</th>`).join('')}
          <th rowspan="2" class="num" style="width:82px">Total ${block.label}</th>
          <th rowspan="2" class="num" style="width:82px">Total Mois</th>
          <th rowspan="2" class="num" style="width:110px">Actions</th>
        </tr>
        <tr>
          ${block.days.map(() => `<th class="th-matin">${icon('sun', 12)} Matin</th><th class="th-soir">${icon('moon', 12)} Soir</th>`).join('')}
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
      <tfoot>
        <tr>
          <td colspan="2" class="sticky-name"><strong>TOTAL (${producers.length})</strong></td>
          ${block.dates.map(date => `
            <td class="num" data-foot-slot="${date}_matin">${fmtL(slotTotals.get(`${date}_matin`) || 0)}</td>
            <td class="num" data-foot-slot="${date}_soir">${fmtL(slotTotals.get(`${date}_soir`) || 0)}</td>
          `).join('')}
          <td class="num" id="footBlockTotal"><strong>${fmtL(grandBlock)} L</strong></td>
          <td class="num" id="footMonthTotal"><strong>${fmtL(grandMonth)} L</strong></td>
          <td></td>
        </tr>
      </tfoot>
    </table>
  `;
}

function renderOneDayTable(
  producers: Producer[],
  date: string,
  deliveries: Delivery[],
  stmtByPid: Map<number, ReturnType<typeof computeProducerMonthStatement>>
): string {
  let sumM = 0;
  let sumS = 0;

  const rowsHtml = producers.map((p, idx) => {
    const m = getSlotDelivery(deliveries, p.id!, date, 'matin');
    const s = getSlotDelivery(deliveries, p.id!, date, 'soir');
    sumM += m.liters;
    sumS += s.liters;
    const temp = m.record?.temperature ?? s.record?.temperature ?? '';
    const dens = m.record?.density ?? s.record?.density ?? '';
    const note = m.record?.note || s.record?.note || '';
    const st = stmtByPid.get(p.id!);

    return `
      <tr data-pid="${p.id}">
        <td class="num muted">${esc(p.code || String(idx + 1))}</td>
        <td class="sticky-name">
          <a href="#" class="link-strong" data-open-prod="${p.id}">${esc(p.name)}</a>
          ${st && st.credit > 0 ? `<span class="tiny-debt">-${fmtTnd(st.credit)}</span>` : ''}
        </td>
        <td class="td-input td-matin"><input type="number" step="0.5" min="0" class="grid-input d1-matin" value="${m.liters > 0 ? m.liters : ''}" placeholder="0" /></td>
        <td class="td-input"><input type="time" class="grid-input grid-time d1-matin-time" value="${esc(m.record?.time || '07:45')}" /></td>
        <td class="td-input td-soir"><input type="number" step="0.5" min="0" class="grid-input d1-soir" value="${s.liters > 0 ? s.liters : ''}" placeholder="0" /></td>
        <td class="td-input"><input type="time" class="grid-input grid-time d1-soir-time" value="${esc(s.record?.time || '17:30')}" /></td>
        <td class="num strong-cell d1-row-total">${fmtL(m.liters + s.liters)} L</td>
        <td class="td-input"><input type="number" step="0.1" class="grid-input d1-temp" value="${temp}" placeholder="4.5" /></td>
        <td class="td-input"><input type="number" step="0.001" class="grid-input d1-dens" value="${dens}" placeholder="1.031" /></td>
        <td class="td-input"><input type="text" class="grid-input grid-text d1-note" value="${esc(note)}" placeholder="Note..." /></td>
        <td class="num actions-cell">
          <button type="button" class="btn btn-ghost btn-xs" data-row-feed="${p.id}">+5N/7N</button>
          <button type="button" class="btn btn-success btn-xs" data-row-pay="${p.id}" title="Encaisser dette">${icon('wallet', 12)}</button>
        </td>
      </tr>
    `;
  }).join('');

  return `
    <table class="data-table spreadsheet-table" id="grid1DayTable">
      <thead>
        <tr>
          <th class="num" style="width:62px">Code</th>
          <th class="sticky-name" style="min-width:185px">Producteur</th>
          <th class="th-matin">${icon('sun', 12)} Matin (L)</th>
          <th>Heure M</th>
          <th class="th-soir">${icon('moon', 12)} Soir (L)</th>
          <th>Heure S</th>
          <th class="num">Total Jour</th>
          <th>Temp °C</th>
          <th>Densité</th>
          <th>Note</th>
          <th class="num">Actions</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
      <tfoot>
        <tr>
          <td colspan="2" class="sticky-name"><strong>TOTAL (${producers.length})</strong></td>
          <td class="num"><strong>${fmtL(sumM)} L</strong></td>
          <td></td>
          <td class="num"><strong>${fmtL(sumS)} L</strong></td>
          <td></td>
          <td class="num"><strong>${fmtL(sumM + sumS)} L</strong></td>
          <td colspan="4"></td>
        </tr>
      </tfoot>
    </table>
  `;
}

function renderMonthlyBilanTable(statements: ReturnType<typeof computeProducerMonthStatement>[]): string {
  const totL = round3(statements.reduce((s, r) => s + r.liters, 0));
  const totAmt = round3(statements.reduce((s, r) => s + r.milkAmount, 0));
  const tot5 = statements.reduce((s, r) => s + r.bags5n, 0);
  const tot7 = statements.reduce((s, r) => s + r.bags7n, 0);
  const totAl = round3(statements.reduce((s, r) => s + r.alimentAmount, 0));
  const totAv = round3(statements.reduce((s, r) => s + r.avanceAmount, 0));
  const totDe = round3(statements.reduce((s, r) => s + r.effectiveDebt, 0));
  const totRe = round3(statements.reduce((s, r) => s + r.reste, 0));
  const totCr = round3(statements.reduce((s, r) => s + r.credit, 0));

  return `
    <table class="data-table spreadsheet-table" id="bilanMonthlyTable">
      <thead>
        <tr>
          <th class="num" style="width:62px">Code</th>
          <th class="sticky-name" style="min-width:190px">Producteur</th>
          <th class="num">Litres (L)</th>
          <th class="num">Montant (TND)</th>
          <th class="num">5N</th>
          <th class="num">7N</th>
          <th class="num">Aliment</th>
          <th class="num">Avance</th>
          <th class="num">Dette</th>
          <th class="num">Reste</th>
          <th class="num">Crédit → M+1</th>
          <th class="num" style="width:165px">Actions</th>
        </tr>
      </thead>
      <tbody>
        ${statements.map(st => `
          <tr data-bilan-pid="${st.producer.id}">
            <td class="num muted">${esc(st.producer.code || '—')}</td>
            <td class="sticky-name">
              <a href="#" class="link-strong" data-open-prod="${st.producer.id}">${esc(st.producer.name)}</a>
              <div class="sub-cell">${icon('sun', 11)} ${fmtL(st.matinLiters)} · ${icon('moon', 11)} ${fmtL(st.soirLiters)} L</div>
            </td>
            <td class="num"><strong>${fmtL(st.liters)}</strong></td>
            <td class="num">${fmtTnd(st.milkAmount)}</td>
            <td class="num">${st.bags5n || '—'}</td>
            <td class="num">${st.bags7n || '—'}</td>
            <td class="num">${st.alimentAmount > 0 ? fmtTnd(st.alimentAmount) : '—'}</td>
            <td class="num">${st.avanceAmount > 0 ? fmtTnd(st.avanceAmount) : '—'}</td>
            <td class="num text-amber">
              ${st.effectiveDebt > 0 ? fmtTnd(st.effectiveDebt) : '—'}
              ${st.paymentsAmount > 0 ? `<div class="sub-cell text-emerald">Payé: ${fmtTnd(st.paymentsAmount)}</div>` : ''}
            </td>
            <td class="num text-emerald"><strong>${st.reste > 0 ? fmtTnd(st.reste) : '—'}</strong></td>
            <td class="num ${st.credit > 0 ? 'cell-credit' : ''}">${st.credit > 0 ? fmtTnd(st.credit) : '—'}</td>
            <td class="num actions-cell">
              <button type="button" class="btn btn-ghost btn-xs" data-row-feed="${st.producer.id}">5N/7N</button>
              <button type="button" class="btn btn-ghost btn-xs" data-row-avance="${st.producer.id}">Avance</button>
              <button type="button" class="btn btn-success btn-xs" data-row-pay="${st.producer.id}">${icon('wallet', 12)} Payer</button>
            </td>
          </tr>
        `).join('')}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="2" class="sticky-name"><strong>TOTAL (${statements.length})</strong></td>
          <td class="num"><strong>${fmtL(totL)} L</strong></td>
          <td class="num"><strong>${fmtTnd(totAmt)}</strong></td>
          <td class="num"><strong>${tot5}</strong></td>
          <td class="num"><strong>${tot7}</strong></td>
          <td class="num"><strong>${fmtTnd(totAl)}</strong></td>
          <td class="num"><strong>${fmtTnd(totAv)}</strong></td>
          <td class="num text-amber"><strong>${fmtTnd(totDe)}</strong></td>
          <td class="num text-emerald"><strong>${fmtTnd(totRe)}</strong></td>
          <td class="num cell-credit"><strong>${totCr > 0 ? fmtTnd(totCr) : '0.000'}</strong></td>
          <td></td>
        </tr>
      </tfoot>
    </table>
  `;
}
