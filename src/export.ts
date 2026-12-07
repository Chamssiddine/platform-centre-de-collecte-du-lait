import type { AppSettings, Client, ClientPayment, Collector, MilkSale, Producer, ProducerMonthStatement, ProducerPayout } from './types.js';
import { fmtL, fmtTnd, formatMonthLabel, round3 } from './engine.js';

function esc(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildMonthlyStatementPDFHTML(
  rows: ProducerMonthStatement[],
  opts: {
    month: string;
    collectorName?: string;
    settings: AppSettings;
    lang: 'ar' | 'fr';
  }
): string {
  const isAr = opts.lang === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const periodLabel = formatMonthLabel(opts.month, opts.lang);
  const title = isAr ? 'كشف جمع الحليب الشهري' : 'Relevé Mensuel de Collecte de Lait';

  const sumLiters = round3(rows.reduce((s, r) => s + r.liters, 0));
  const sumAmount = round3(rows.reduce((s, r) => s + r.milkAmount, 0));
  const sum5n = rows.reduce((s, r) => s + r.bags5n, 0);
  const sum7n = rows.reduce((s, r) => s + r.bags7n, 0);
  const sumAliment = round3(rows.reduce((s, r) => s + r.alimentAmount, 0));
  const sumAvance = round3(rows.reduce((s, r) => s + r.avanceAmount, 0));
  const sumDette = round3(rows.reduce((s, r) => s + r.effectiveDebt, 0));
  const sumReste = round3(rows.reduce((s, r) => s + r.reste, 0));
  const sumCredit = round3(rows.reduce((s, r) => s + r.credit, 0));

  const headers = isAr
    ? ['الاسم و اللقب', 'الرّمز', 'الكمية الجملية (ل)', 'المبلغ الجملي (د)', '5N', '7N', 'العلف (د)', 'السلفة (د)', 'الدين (د)', 'الباقي (د)', 'الكريدي']
    : ['Producteur', 'Code', 'Litres (L)', 'Montant (TND)', '5N', '7N', 'Aliment', 'Avance', 'Dette', 'Reste', 'Crédit'];

  const bodyRows = rows.map(r => `
    <tr>
      <td class="col-name">${esc(r.producer.name)}</td>
      <td class="col-code">${esc(r.producer.code)}</td>
      <td class="num">${r.liters ? fmtL(r.liters) : '0'}</td>
      <td class="num">${r.milkAmount > 0 ? fmtTnd(r.milkAmount) : '0'}</td>
      <td class="num">${r.bags5n || ''}</td>
      <td class="num">${r.bags7n || ''}</td>
      <td class="num">${r.alimentAmount > 0 ? fmtTnd(r.alimentAmount) : '0'}</td>
      <td class="num">${r.avanceAmount > 0 ? fmtTnd(r.avanceAmount) : ''}</td>
      <td class="num dette">${r.effectiveDebt > 0 ? fmtTnd(r.effectiveDebt) : ''}</td>
      <td class="num reste">${r.reste > 0 ? fmtTnd(r.reste) : ''}</td>
      <td class="num ${r.credit > 0 ? 'credit' : ''}">${r.credit > 0 ? fmtTnd(r.credit) : ''}</td>
    </tr>
  `).join('');

  return `<!DOCTYPE html>
<html lang="${opts.lang}" dir="${dir}">
<head>
<meta charset="UTF-8" />
<style>
  @page { size: A4 portrait; margin: 9mm; }
  body { font-family: "Segoe UI", Tahoma, Arial, sans-serif; color: #0F172A; font-size: 10px; margin: 0; }
  .sheet-head { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0F172A; padding-bottom: 6px; margin-bottom: 8px; }
  .sheet-head h1 { margin: 0; font-size: 14.5px; color: #0D6E64; }
  .sheet-sub { font-size: 11px; margin-top: 2px; color: #334155; }
  .month-banner { font-size: 13px; font-weight: 800; padding: 3px 14px; border: 1.5px solid #0F172A; background: #F8FAFC; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #1E293B; padding: 3.5px 5px; }
  thead th { background: #F1F5F9; color: #0F172A; font-size: 10px; font-weight: 800; text-align: center; }
  thead th.th-code { background: #E0F2FE; }
  thead th.th-dette { background: #FFFF00; color: #0F172A; }
  thead th.th-credit { background: #FF0000; color: #FFFFFF; }
  td.col-name { font-weight: 600; text-align: ${isAr ? 'right' : 'left'}; }
  td.col-code { background: #00B0F0; color: #0F172A; font-weight: 800; text-align: center; font-variant-numeric: tabular-nums; width: 48px; }
  td.num { text-align: center; font-variant-numeric: tabular-nums; }
  td.dette { font-weight: 700; color: #92400E; }
  td.reste { font-weight: 700; color: #047857; }
  td.credit { background: #FF0000; font-weight: 800; color: #FFFFFF; }
  tfoot td { background: #E2E8F0; font-weight: 800; border-top: 2px solid #0F172A; font-size: 10.5px; }
  tfoot td.credit { background: #FF0000; color: #FFFFFF; }
  .sign-row { display: flex; justify-content: space-between; margin-top: 18px; font-size: 10.5px; font-weight: 700; color: #334155; }
</style>
</head>
<body>
  <div class="sheet-head">
    <div>
      <h1>${esc(opts.settings.centerName)}</h1>
      <div class="sheet-sub">${esc(title)}${opts.collectorName ? ` — <strong>${esc(opts.collectorName)}</strong>` : ''}</div>
    </div>
    <div class="month-banner">${esc(periodLabel)}</div>
  </div>
  <table>
    <thead>
      <tr>
        <th>${headers[0]}</th>
        <th class="th-code">${headers[1]}</th>
        <th>${headers[2]}</th>
        <th>${headers[3]}</th>
        <th>${headers[4]}</th>
        <th>${headers[5]}</th>
        <th>${headers[6]}</th>
        <th>${headers[7]}</th>
        <th class="th-dette">${headers[8]}</th>
        <th>${headers[9]}</th>
        <th class="th-credit">${headers[10]}</th>
      </tr>
    </thead>
    <tbody>${bodyRows}</tbody>
    <tfoot>
      <tr>
        <td colspan="2">${isAr ? 'المجموع' : 'TOTAL'} (${rows.length})</td>
        <td class="num">${fmtL(sumLiters)}</td>
        <td class="num">${fmtTnd(sumAmount)}</td>
        <td class="num">${sum5n || ''}</td>
        <td class="num">${sum7n || ''}</td>
        <td class="num">${fmtTnd(sumAliment)}</td>
        <td class="num">${fmtTnd(sumAvance)}</td>
        <td class="num dette">${fmtTnd(sumDette)}</td>
        <td class="num reste">${fmtTnd(sumReste)}</td>
        <td class="num ${sumCredit > 0 ? 'credit' : ''}">${sumCredit > 0 ? fmtTnd(sumCredit) : ''}</td>
      </tr>
    </tfoot>
  </table>
  <div class="sign-row">
    <span>${isAr ? 'إمضاء المجمّع : .........................' : 'Signature Collecteur : .........................'}</span>
    <span>${isAr ? 'تأشيرة المركز : .........................' : 'Visa Centre : .........................'}</span>
  </div>
</body>
</html>`;
}

export function buildEmargementPDFHTML(
  rows: ProducerMonthStatement[],
  opts: {
    month: string;
    collectorName?: string;
    settings: AppSettings;
    payouts?: ProducerPayout[];
    lang: 'ar' | 'fr';
  }
): string {
  const isAr = opts.lang === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const periodLabel = formatMonthLabel(opts.month, opts.lang);
  const title = isAr ? 'ورقة إمضاء و دفع الفلاحين (الباقي)' : "Feuille d'Émargement & Paie Producteurs";
  const payableRows = rows.filter(r => r.reste > 0.005);

  const sumLiters = round3(payableRows.reduce((s, r) => s + r.liters, 0));
  const sumReste = round3(payableRows.reduce((s, r) => s + r.reste, 0));
  const sumPaid = round3(payableRows.reduce((s, r) => s + Math.min(r.reste, r.payoutsPaid), 0));
  const sumUnpaid = round3(payableRows.reduce((s, r) => s + r.resteUnpaid, 0));

  const payoutsByProd = new Map<number, ProducerPayout[]>();
  for (const po of opts.payouts || []) {
    if (po.month !== opts.month) continue;
    const arr = payoutsByProd.get(po.producerId) || [];
    arr.push(po);
    payoutsByProd.set(po.producerId, arr);
  }

  const bodyRows = payableRows.map((r, i) => {
    const ded = round3(r.alimentAmount + r.avanceAmount + r.effectiveDebt);
    const pList = payoutsByProd.get(r.producer.id!) || [];
    const lastPo = pList[pList.length - 1];
    const statusText =
      r.payoutStatus === 'paid'
        ? (isAr ? `مدفوع ✓ (${lastPo?.date || ''})` : `Payé ✓ (${lastPo?.date || ''})`)
        : r.payoutStatus === 'partial'
          ? (isAr ? `جزئي: ${fmtTnd(r.payoutsPaid)}` : `Partiel: ${fmtTnd(r.payoutsPaid)}`)
          : '';
    return `
      <tr>
        <td class="num">${i + 1}</td>
        <td class="col-name">${esc(r.producer.name)}</td>
        <td class="col-code">${esc(r.producer.code)}</td>
        <td class="num">${fmtL(r.liters)}</td>
        <td class="num">${ded > 0 ? fmtTnd(ded) : '—'}</td>
        <td class="num reste">${fmtTnd(r.reste)}</td>
        <td class="num status-cell">${esc(statusText)}</td>
        <td class="sig-box"></td>
      </tr>
    `;
  }).join('');

  return `<!DOCTYPE html>
<html lang="${opts.lang}" dir="${dir}">
<head>
<meta charset="UTF-8" />
<style>
  @page { size: A4 portrait; margin: 10mm; }
  body { font-family: "Segoe UI", Tahoma, Arial, sans-serif; color: #0F172A; font-size: 10.5px; margin: 0; }
  .head { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0F172A; padding-bottom: 6px; margin-bottom: 10px; }
  .head h1 { margin: 0; font-size: 15px; color: #0D6E64; }
  .month-box { font-size: 13px; font-weight: 800; padding: 3px 14px; border: 1.5px solid #0F172A; background: #F8FAFC; }
  .caisse-strip { display: flex; justify-content: space-between; background: #F8FAFC; border: 1px solid #CBD5E1; padding: 6px 10px; margin-bottom: 10px; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #1E293B; padding: 5px 6px; }
  thead th { background: #E2E8F0; color: #0F172A; font-size: 10px; font-weight: 800; text-align: center; }
  td.col-name { font-weight: 600; text-align: ${isAr ? 'right' : 'left'}; }
  td.col-code { background: #00B0F0; color: #0F172A; font-weight: 800; text-align: center; width: 46px; }
  td.num { text-align: center; font-variant-numeric: tabular-nums; }
  td.reste { font-weight: 800; color: #047857; font-size: 11px; }
  td.status-cell { font-size: 9.5px; color: #334155; }
  td.sig-box { width: 125px; height: 26px; }
  tfoot td { background: #E2E8F0; font-weight: 800; border-top: 2px solid #0F172A; }
  .visas { display: flex; justify-content: space-between; margin-top: 20px; font-weight: 700; color: #334155; }
</style>
</head>
<body>
  <div class="head">
    <div>
      <h1>${esc(opts.settings.centerName)}</h1>
      <div>${esc(title)}${opts.collectorName ? ` — <strong>${esc(opts.collectorName)}</strong>` : ''}</div>
    </div>
    <div class="month-box">${esc(periodLabel)}</div>
  </div>
  <div class="caisse-strip">
    <span>${isAr ? 'عدد الفلاحين للدفع :' : 'Producteurs à payer :'} ${payableRows.length}</span>
    <span>${isAr ? 'الباقي الجملي :' : 'Total Reste :'} ${fmtTnd(sumReste)} TND</span>
    <span>${isAr ? 'تم الدفع :' : 'Déjà payé :'} ${fmtTnd(sumPaid)} TND</span>
    <span>${isAr ? 'المتبقي للدفع :' : 'Reste en caisse :'} ${fmtTnd(sumUnpaid)} TND</span>
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:28px">#</th>
        <th>${isAr ? 'الاسم و اللقب' : 'Nom & Prénom'}</th>
        <th>${isAr ? 'الرّمز' : 'Code'}</th>
        <th>${isAr ? 'الكمية (ل)' : 'Litres (L)'}</th>
        <th>${isAr ? 'الاقتطاعات (د)' : 'Déductions'}</th>
        <th>${isAr ? 'الباقي للدفع (د)' : 'Reste à Payer (TND)'}</th>
        <th>${isAr ? 'الحالة / التاريخ' : 'Statut / Date'}</th>
        <th>${isAr ? 'الإمضاء' : 'Signature'}</th>
      </tr>
    </thead>
    <tbody>${bodyRows}</tbody>
    <tfoot>
      <tr>
        <td colspan="3">${isAr ? 'المجموع' : 'TOTAL'} (${payableRows.length})</td>
        <td class="num">${fmtL(sumLiters)}</td>
        <td></td>
        <td class="num reste">${fmtTnd(sumReste)}</td>
        <td class="num">${fmtTnd(sumPaid)}</td>
        <td></td>
      </tr>
    </tfoot>
  </table>
  <div class="visas">
    <span>${isAr ? 'إمضاء المجمّع : .........................' : 'Visa Collecteur : .........................'}</span>
    <span>${isAr ? 'تأشيرة الصندوق / المركز : .........................' : 'Visa Caisse / Centre : .........................'}</span>
  </div>
</body>
</html>`;
}

export function buildRouteSheetPDFHTML(
  collector: Collector,
  producers: Producer[],
  settings: AppSettings,
  lang: 'ar' | 'fr'
): string {
  const isAr = lang === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const rows = producers.map((p, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${esc(p.code)}</td>
      <td style="text-align:${isAr ? 'right' : 'left'};font-weight:600">${esc(p.name)}</td>
      <td></td><td></td><td></td><td></td><td></td><td></td>
    </tr>
  `).join('');

  return `<!DOCTYPE html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="UTF-8" />
<style>
  @page { size: A4 portrait; margin: 10mm; }
  body { font-family: "Segoe UI", Tahoma, Arial, sans-serif; font-size: 10.5px; color: #111827; }
  h2 { margin: 0 0 4px; color: #0F766E; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #334155; padding: 5px; text-align: center; height: 22px; }
  thead th { background: #1E293B; color: #FFF; }
</style>
</head>
<body>
  <h2>${esc(settings.centerName)} — ${isAr ? 'ورقة الطريق (3 أيام)' : 'Feuille de Route (3 Jours)'}</h2>
  <div><strong>${isAr ? 'المجمّع :' : 'Collecteur :'}</strong> ${esc(collector.name)} ${collector.phone ? `· ${esc(collector.phone)}` : ''} ${collector.truckPlate ? `· ${esc(collector.truckPlate)}` : ''}</div>
  <table>
    <thead>
      <tr>
        <th rowspan="2">#</th>
        <th rowspan="2">${isAr ? 'الرمز' : 'Code'}</th>
        <th rowspan="2">${isAr ? 'الاسم و اللقب' : 'Producteur'}</th>
        <th colspan="2">${isAr ? 'اليوم 1' : 'Jour 1'}</th>
        <th colspan="2">${isAr ? 'اليوم 2' : 'Jour 2'}</th>
        <th colspan="2">${isAr ? 'اليوم 3' : 'Jour 3'}</th>
      </tr>
      <tr>
        <th>${isAr ? 'صباحا' : 'Matin'}</th><th>${isAr ? 'مساءا' : 'Soir'}</th>
        <th>${isAr ? 'صباحا' : 'Matin'}</th><th>${isAr ? 'مساءا' : 'Soir'}</th>
        <th>${isAr ? 'صباحا' : 'Matin'}</th><th>${isAr ? 'مساءا' : 'Soir'}</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
</body>
</html>`;
}

function buildExcelWorksheetXml(
  sheetTitle: string,
  rows: ProducerMonthStatement[],
  opts: { month: string; lang: 'ar' | 'fr' }
): string {
  const isAr = opts.lang === 'ar';
  const safeName = (sheetTitle || 'Collecte').slice(0, 31).replace(/[:\\/?*[\]]/g, '').trim() || 'Sheet';
  const headers = isAr
    ? ['الاسم و اللقب', 'الرّمز', 'الكمية الجملية (ل)', 'المبلغ الجملي (د)', '5N', '7N', 'العلف (د)', 'السلفة (د)', 'الدين (د)', 'الباقي (د)', 'الكريدي']
    : ['Producteur', 'Code', 'Litres (L)', 'Montant', '5N', '7N', 'Aliment', 'Avance', 'Dette', 'Reste', 'Crédit'];

  const sumL = round3(rows.reduce((s, r) => s + r.liters, 0));
  const sumM = round3(rows.reduce((s, r) => s + r.milkAmount, 0));
  const sum5 = rows.reduce((s, r) => s + r.bags5n, 0);
  const sum7 = rows.reduce((s, r) => s + r.bags7n, 0);
  const sumAl = round3(rows.reduce((s, r) => s + r.alimentAmount, 0));
  const sumAv = round3(rows.reduce((s, r) => s + r.avanceAmount, 0));
  const sumDe = round3(rows.reduce((s, r) => s + r.effectiveDebt, 0));
  const sumRe = round3(rows.reduce((s, r) => s + r.reste, 0));
  const sumCr = round3(rows.reduce((s, r) => s + r.credit, 0));

  const headerCells = headers.map((h, idx) => {
    const style = idx === 8 ? 'sHdrDette' : idx === 10 ? 'sHdrCredit' : 'sHdr';
    return `<Cell ss:StyleID="${style}"><Data ss:Type="String">${esc(h)}</Data></Cell>`;
  }).join('');

  const dataRows = rows.map(r => `<Row>
      <Cell ss:StyleID="sName"><Data ss:Type="String">${esc(r.producer.name)}</Data></Cell>
      <Cell ss:StyleID="sCode"><Data ss:Type="String">${esc(r.producer.code)}</Data></Cell>
      <Cell ss:StyleID="sNum"><Data ss:Type="Number">${r.liters}</Data></Cell>
      <Cell ss:StyleID="sNum"><Data ss:Type="Number">${r.milkAmount}</Data></Cell>
      <Cell ss:StyleID="sNum"><Data ss:Type="Number">${r.bags5n}</Data></Cell>
      <Cell ss:StyleID="sNum"><Data ss:Type="Number">${r.bags7n}</Data></Cell>
      <Cell ss:StyleID="sNum"><Data ss:Type="Number">${r.alimentAmount}</Data></Cell>
      <Cell ss:StyleID="sNum"><Data ss:Type="Number">${r.avanceAmount}</Data></Cell>
      <Cell ss:StyleID="sNum"><Data ss:Type="Number">${r.effectiveDebt}</Data></Cell>
      <Cell ss:StyleID="sReste"><Data ss:Type="Number">${r.reste}</Data></Cell>
      <Cell ss:StyleID="${r.credit > 0 ? 'sCredit' : 'sNum'}"><Data ss:Type="Number">${r.credit}</Data></Cell>
    </Row>`).join('\n');

  const totalRow = `<Row>
      <Cell ss:StyleID="sTotal"><Data ss:Type="String">${isAr ? 'المجموع' : 'TOTAL'} (${rows.length})</Data></Cell>
      <Cell ss:StyleID="sTotal"><Data ss:Type="String"></Data></Cell>
      <Cell ss:StyleID="sTotal"><Data ss:Type="Number">${sumL}</Data></Cell>
      <Cell ss:StyleID="sTotal"><Data ss:Type="Number">${sumM}</Data></Cell>
      <Cell ss:StyleID="sTotal"><Data ss:Type="Number">${sum5}</Data></Cell>
      <Cell ss:StyleID="sTotal"><Data ss:Type="Number">${sum7}</Data></Cell>
      <Cell ss:StyleID="sTotal"><Data ss:Type="Number">${sumAl}</Data></Cell>
      <Cell ss:StyleID="sTotal"><Data ss:Type="Number">${sumAv}</Data></Cell>
      <Cell ss:StyleID="sTotal"><Data ss:Type="Number">${sumDe}</Data></Cell>
      <Cell ss:StyleID="sTotal"><Data ss:Type="Number">${sumRe}</Data></Cell>
      <Cell ss:StyleID="${sumCr > 0 ? 'sCredit' : 'sTotal'}"><Data ss:Type="Number">${sumCr}</Data></Cell>
    </Row>`;

  return `  <Worksheet ss:Name="${esc(safeName)}"${isAr ? ' ss:RightToLeft="1"' : ''}>
    <Table>
      <Column ss:Width="150"/>
      <Column ss:Width="52"/>
      <Column ss:Width="78"/>
      <Column ss:Width="82"/>
      <Column ss:Width="44"/>
      <Column ss:Width="44"/>
      <Column ss:Width="76"/>
      <Column ss:Width="76"/>
      <Cell/>
      <Row><Cell ss:StyleID="sTitle" ss:MergeAcross="10"><Data ss:Type="String">${esc(safeName)} — ${esc(formatMonthLabel(opts.month, opts.lang))}</Data></Cell></Row>
      <Row>${headerCells}</Row>
      ${dataRows}
      ${totalRow}
    </Table>
  </Worksheet>`;
}

const EXCEL_STYLES_XML = `  <Styles>
    <Style ss:ID="Default"><Font ss:FontName="Calibri" ss:Size="10"/></Style>
    <Style ss:ID="sTitle"><Font ss:FontName="Calibri" ss:Size="13" ss:Bold="1"/><Alignment ss:Horizontal="Center"/></Style>
    <Style ss:ID="sHdr"><Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1"/><Interior ss:Color="#F1F5F9" ss:Pattern="Solid"/><Alignment ss:Horizontal="Center"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/></Borders></Style>
    <Style ss:ID="sHdrDette"><Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1"/><Interior ss:Color="#FFFF00" ss:Pattern="Solid"/><Alignment ss:Horizontal="Center"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/></Borders></Style>
    <Style ss:ID="sHdrCredit"><Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#FF0000" ss:Pattern="Solid"/><Alignment ss:Horizontal="Center"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/></Borders></Style>
    <Style ss:ID="sName"><Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/></Borders></Style>
    <Style ss:ID="sCode"><Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1"/><Interior ss:Color="#00B0F0" ss:Pattern="Solid"/><Alignment ss:Horizontal="Center"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/></Borders></Style>
    <Style ss:ID="sNum"><Alignment ss:Horizontal="Center"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/></Borders></Style>
    <Style ss:ID="sReste"><Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#047857"/><Alignment ss:Horizontal="Center"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/></Borders></Style>
    <Style ss:ID="sCredit"><Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#FF0000" ss:Pattern="Solid"/><Alignment ss:Horizontal="Center"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/></Borders></Style>
    <Style ss:ID="sTotal"><Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1"/><Interior ss:Color="#E2E8F0" ss:Pattern="Solid"/><Alignment ss:Horizontal="Center"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/></Borders></Style>
  </Styles>`;

export function buildMonthlyExcelXML(
  rows: ProducerMonthStatement[],
  opts: { month: string; collectorName?: string; lang: 'ar' | 'fr' }
): string {
  const ws = buildExcelWorksheetXml(opts.collectorName || 'Collecte', rows, opts).replace('      <Cell/>\n', '');
  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
${EXCEL_STYLES_XML}
${ws}
</Workbook>`;
}

/** Exports a full multi-sheet Excel workbook (1 worksheet tab per collector, matching Novembre 2026-.xlsx!). */
export function buildMultiSheetWorkbookExcelXML(
  sheets: Array<{ name: string; rows: ProducerMonthStatement[] }>,
  opts: { month: string; lang: 'ar' | 'fr' }
): string {
  const usedNames = new Set<string>();
  const wsXml = sheets.map((sh, i) => {
    let name = (sh.name || `Collecteur ${i + 1}`).slice(0, 28).replace(/[:\\/?*[\]]/g, '').trim() || `Feuille${i + 1}`;
    if (usedNames.has(name.toLowerCase())) name = `${name}_${i + 1}`;
    usedNames.add(name.toLowerCase());
    return buildExcelWorksheetXml(name, sh.rows, opts).replace('      <Cell/>\n', '');
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
${EXCEL_STYLES_XML}
${wsXml}
</Workbook>`;
}

export interface HistoryExportRow {
  date: string;
  time: string;
  shift: string;
  category: string;
  party: string;
  collector: string;
  detail: string;
  liters: number;
  amount: number;
}

export function buildHistoryPDFHTML(
  rows: HistoryExportRow[],
  opts: { subtitle: string; settings: AppSettings; lang: 'ar' | 'fr' }
): string {
  const isAr = opts.lang === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const sumL = round3(rows.reduce((s, r) => s + (r.liters || 0), 0));
  const sumAmt = round3(rows.reduce((s, r) => s + (r.amount || 0), 0));

  return `<!DOCTYPE html>
<html lang="${opts.lang}" dir="${dir}">
<head>
<meta charset="UTF-8" />
<style>
  @page { size: A4 landscape; margin: 10mm; }
  body { font-family: "Segoe UI", Tahoma, Arial, sans-serif; color: #0F172A; font-size: 10px; margin: 0; }
  .head { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0D6E64; padding-bottom: 6px; margin-bottom: 8px; }
  .head h1 { margin: 0; font-size: 15px; color: #0D6E64; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #334155; padding: 4px 6px; }
  thead th { background: #1E293B; color: #FFF; text-align: center; }
  td.num { text-align: right; font-variant-numeric: tabular-nums; }
  tfoot td { background: #E2E8F0; font-weight: 800; }
</style>
</head>
<body>
  <div class="head">
    <div>
      <h1>${esc(opts.settings.centerName)} — ${isAr ? 'سجل العمليات (Historique)' : 'Historique des Opérations'}</h1>
      <div>${esc(opts.subtitle)}</div>
    </div>
    <div><strong>${rows.length} ${isAr ? 'عملية' : 'opérations'}</strong></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>${isAr ? 'التاريخ' : 'Date'}</th>
        <th>${isAr ? 'الفترة' : 'Créneau'}</th>
        <th>${isAr ? 'النوع' : 'Type'}</th>
        <th>${isAr ? 'المعني' : 'Producteur / Client'}</th>
        <th>${isAr ? 'المجمّع' : 'Collecteur'}</th>
        <th>${isAr ? 'التفاصيل' : 'Détail'}</th>
        <th>${isAr ? 'الكمية (ل)' : 'Litres (L)'}</th>
        <th>${isAr ? 'المبلغ (د)' : 'Montant (TND)'}</th>
      </tr>
    </thead>
    <tbody>
      ${rows.map(r => `
        <tr>
          <td>${esc(r.date)} ${esc(r.time)}</td>
          <td>${esc(r.shift)}</td>
          <td>${esc(r.category)}</td>
          <td><strong>${esc(r.party)}</strong></td>
          <td>${esc(r.collector)}</td>
          <td>${esc(r.detail)}</td>
          <td class="num">${r.liters ? fmtL(r.liters) : '—'}</td>
          <td class="num">${r.amount ? fmtTnd(r.amount) : '—'}</td>
        </tr>
      `).join('')}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="6">${isAr ? 'المجموع' : 'TOTAL'} (${rows.length})</td>
        <td class="num">${fmtL(sumL)} L</td>
        <td class="num">${fmtTnd(sumAmt)} TND</td>
      </tr>
    </tfoot>
  </table>
</body>
</html>`;
}

export function buildHistoryExcelXML(rows: HistoryExportRow[]): string {
  const headers = ['Date', 'Heure', 'Créneau', 'Type', 'Producteur / Client', 'Collecteur', 'Détail', 'Litres (L)', 'Montant (TND)'];
  const xmlRows = [
    `<Row>${headers.map(h => `<Cell><Data ss:Type="String">${esc(h)}</Data></Cell>`).join('')}</Row>`,
    ...rows.map(r => `<Row>
      <Cell><Data ss:Type="String">${esc(r.date)}</Data></Cell>
      <Cell><Data ss:Type="String">${esc(r.time)}</Data></Cell>
      <Cell><Data ss:Type="String">${esc(r.shift)}</Data></Cell>
      <Cell><Data ss:Type="String">${esc(r.category)}</Data></Cell>
      <Cell><Data ss:Type="String">${esc(r.party)}</Data></Cell>
      <Cell><Data ss:Type="String">${esc(r.collector)}</Data></Cell>
      <Cell><Data ss:Type="String">${esc(r.detail)}</Data></Cell>
      <Cell><Data ss:Type="Number">${r.liters || 0}</Data></Cell>
      <Cell><Data ss:Type="Number">${r.amount || 0}</Data></Cell>
    </Row>`),
  ].join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="Historique">
    <Table>
      ${xmlRows}
    </Table>
  </Worksheet>
</Workbook>`;
}

export function buildHistoryCSV(rows: HistoryExportRow[]): string {
  const escCsv = (v: string | number) => {
    const s = String(v ?? '');
    return /[;,"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ['Date', 'Heure', 'Créneau', 'Type', 'Producteur / Client', 'Collecteur', 'Détail', 'Litres (L)', 'Montant (TND)'].join(';');
  const body = rows.map(r => [
    r.date, r.time, r.shift, r.category, r.party, r.collector, r.detail,
    r.liters || 0, r.amount ? fmtTnd(r.amount) : '0.000',
  ].map(escCsv).join(';'));
  return '\uFEFF' + [header, ...body].join('\r\n');
}

export function buildBonReceptionPDFHTML(
  sale: MilkSale,
  opts: { client?: Client | null; settings: AppSettings; lang: 'ar' | 'fr' }
): string {
  const isAr = opts.lang === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const clientName = opts.client?.name || sale.buyerName || 'Client Laiterie';
  const shortCode = opts.client?.shortCode || '';
  const supplierCode = sale.supplierCode || opts.client?.supplierCode || opts.settings.supplierCode || '';
  const supplierName = sale.supplierName || opts.settings.centerName;
  const transporterName = sale.transporterName || supplierName;
  const fmtDateFr = (iso?: string) => {
    if (!iso) return '—';
    const [y, m, d] = iso.split('-');
    return d && m && y ? `${d}/${m}/${y}` : iso;
  };

  return `<!DOCTYPE html>
<html lang="${opts.lang}" dir="${dir}">
<head>
<meta charset="UTF-8" />
<style>
  @page { size: A4 portrait; margin: 12mm; }
  body { font-family: "Segoe UI", Tahoma, Arial, sans-serif; color: #0F172A; font-size: 11px; margin: 0; }
  .sheet { border: 1.5px solid #334155; padding: 14px 16px; border-radius: 4px; }
  .top-row { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px; }
  .client-title { font-size: 14px; font-weight: 800; color: #0F766E; }
  .doc-center { text-align: center; flex: 1; }
  .doc-title { font-size: 16px; font-weight: 800; text-decoration: underline; letter-spacing: 0.4px; }
  .bon-box { display: inline-flex; align-items: center; gap: 6px; margin-top: 6px; font-weight: 700; }
  .bon-num { border: 1.5px solid #0F172A; padding: 2px 18px; min-width: 48px; text-align: center; font-size: 13px; }
  .ol-box { font-weight: 700; text-align: ${isAr ? 'left' : 'right'}; }
  .meta-grid { display: flex; justify-content: space-between; gap: 16px; margin-bottom: 12px; }
  .meta-box { border: 1px solid #334155; padding: 6px 10px; min-width: 42%; }
  .meta-line { display: flex; justify-content: space-between; gap: 12px; margin: 2px 0; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #334155; padding: 5px 6px; text-align: center; }
  thead th { background: #E2E8F0; font-weight: 800; font-size: 10.5px; }
  .lab-table td.lab-lbl { text-align: ${isAr ? 'right' : 'left'}; font-weight: 600; padding-inline: 10px; }
  .lab-val { font-weight: 700; font-variant-numeric: tabular-nums; width: 120px; }
  .lab-flag { width: 42px; font-weight: 800; }
  .flag-p { color: #047857; background: #ECFDF5; }
  .flag-f { color: #BE123C; background: #FFE4E6; }
  .active-opt { background: #0F172A; color: #FFF; font-weight: 800; }
  .fin-strip { display: flex; justify-content: space-between; margin-top: 10px; padding: 8px 10px; background: #F8FAFC; border: 1px solid #CBD5E1; font-weight: 700; }
  .visas { display: flex; justify-content: space-between; margin-top: 28px; padding: 0 12px; font-weight: 700; }
  .visa-line { border-top: 1px dotted #475569; padding-top: 6px; width: 38%; text-align: center; }
</style>
</head>
<body>
  <div class="sheet">
    <div class="top-row">
      <div class="client-title">${esc(clientName)}</div>
      <div class="doc-center">
        <div class="doc-title">${isAr ? 'وصل استلام حليب طازج' : 'BON DE RECEPTION LAIT FRAIS'}</div>
        <div class="bon-box">
          <span>${isAr ? 'رقم :' : 'N°'}</span>
          <span class="bon-num">${esc(sale.bonNumber || String(sale.id || '—'))}</span>
        </div>
      </div>
      <div class="ol-box">
        <div>${isAr ? 'رقم أمر التسليم :' : 'N° OL :'} <span>${esc(sale.olNumber || '—')}</span></div>
        ${sale.truckPlate ? `<div style="font-size:10px;color:#475569;margin-top:3px">🚛 ${esc(sale.truckPlate)}</div>` : ''}
      </div>
    </div>

    <div class="meta-grid">
      <div class="meta-box">
        <div class="meta-line"><span>${isAr ? 'التاريخ :' : 'Date le :'}</span><strong>${fmtDateFr(sale.issueDate || sale.date)}</strong></div>
        <div class="meta-line"><span>${isAr ? 'الساعة :' : 'Heure :'}</span><strong>${esc(sale.issueTime || '—')}</strong></div>
      </div>
      <div class="meta-box">
        <div class="meta-line"><span>${isAr ? 'بداية التفريغ :' : 'Heure Début Dépotage :'}</span><strong>${esc(sale.unloadStartTime || '—')}</strong></div>
        <div class="meta-line"><span>${isAr ? 'نهاية التفريغ :' : 'Heure Fin Dépotage :'}</span><strong>${esc(sale.unloadEndTime || '—')}</strong></div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>${isAr ? 'تاريخ الاستلام' : 'Date Récept.'}</th>
          <th>${isAr ? 'رمز المزوّد' : 'Code Frn'}</th>
          <th>${isAr ? 'اسم المزوّد' : 'Nom Fournisseur'}</th>
          <th>${isAr ? 'اسم الناقل' : 'Nom Transporteur'}</th>
          <th>${isAr ? 'الكمية المقبولة' : `Qté ${shortCode || 'Acceptée'}`}</th>
          <th>${isAr ? 'الكمية المرفوضة' : 'Qté Rejetée'}</th>
          <th>${isAr ? 'الخزان' : 'TANK'}</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>${fmtDateFr(sale.date)}</strong></td>
          <td><strong>${esc(supplierCode || '—')}</strong></td>
          <td><strong>${esc(supplierName)}</strong></td>
          <td>${esc(transporterName)}</td>
          <td style="font-size:13px"><strong>${fmtL(sale.liters)}</strong></td>
          <td style="${(sale.rejectedLiters || 0) > 0 ? 'color:#BE123C;font-weight:800' : ''}">${sale.rejectedLiters ? fmtL(sale.rejectedLiters) : ''}</td>
          <td><strong>${esc(sale.tank || 'USINE')}</strong></td>
        </tr>
      </tbody>
    </table>

    <table class="lab-table">
      <tbody>
        <tr>
          <td class="lab-lbl">DS — ${isAr ? 'الكثافة' : 'Densité'}</td>
          <td class="lab-val">${sale.density !== undefined ? sale.density : '—'}</td>
          <td class="lab-flag ${sale.densityStatus === 'P' ? 'flag-p' : sale.densityStatus === 'F' ? 'flag-f' : ''}" colspan="2">${esc(sale.densityStatus || '—')}</td>
        </tr>
        <tr>
          <td class="lab-lbl">MG — ${isAr ? 'المادة الدهنية' : 'Matière grasse'}</td>
          <td class="lab-val">${sale.fatPercent !== undefined ? sale.fatPercent : '—'}</td>
          <td class="lab-flag ${sale.fatStatus === 'P' ? 'flag-p' : sale.fatStatus === 'F' ? 'flag-f' : ''}" colspan="2">${esc(sale.fatStatus || '—')}</td>
        </tr>
        <tr>
          <td class="lab-lbl">H2O — ${isAr ? 'نسبة الماء' : "Pourcentage d'eau"}</td>
          <td class="lab-val">${sale.waterPercent !== undefined ? sale.waterPercent : '—'}</td>
          <td class="lab-flag ${sale.waterStatus === 'P' ? 'flag-p' : sale.waterStatus === 'F' ? 'flag-f' : ''}" colspan="2">${esc(sale.waterStatus || '—')}</td>
        </tr>
        <tr>
          <td class="lab-lbl">${isAr ? 'تنظيف شامل' : 'Nettoyage complet'}</td>
          <td colspan="3"><strong>${sale.fullCleaning ? (isAr ? 'نعم ✓' : 'Oui ✓') : '—'}</strong></td>
        </tr>
        <tr>
          <td class="lab-lbl">${isAr ? 'شطف' : 'Rinçage'}</td>
          <td colspan="3"><strong>${sale.rinsing ? (isAr ? 'نعم ✓' : 'Oui ✓') : '—'}</strong></td>
        </tr>
        <tr>
          <td class="lab-lbl">${isAr ? 'الرصيف' : 'Quai'}</td>
          <td class="lab-val"></td>
          <td class="lab-flag ${sale.dockBay === '1' ? 'active-opt' : ''}">1</td>
          <td class="lab-flag ${sale.dockBay === '2' ? 'active-opt' : ''}">2</td>
        </tr>
        <tr>
          <td class="lab-lbl">${isAr ? 'مستوى امتلاء الصهريج' : 'Niveau remplissage camion citerne'}</td>
          <td class="lab-val"></td>
          <td class="lab-flag ${sale.tankFillLevel === 'P' ? 'active-opt' : ''}">P</td>
          <td class="lab-flag ${sale.tankFillLevel === 'NP' ? 'active-opt' : ''}">NP</td>
        </tr>
      </tbody>
    </table>

    <div class="fin-strip">
      <span>${isAr ? 'سعر اللتر :' : 'Prix unitaire :'} ${sale.pricePerLiter.toFixed(3)} TND/L</span>
      <span>${isAr ? 'المبلغ الجملي :' : 'Montant Facturé :'} ${fmtTnd(sale.totalAmount)} TND</span>
    </div>
    ${sale.note ? `<div style="margin-top:6px;font-size:10.5px;color:#475569"><strong>Note :</strong> ${esc(sale.note)}</div>` : ''}

    <div class="visas">
      <div class="visa-line">${isAr ? 'تأشيرة الاستلام' : 'Visa Réception'}</div>
      <div class="visa-line">${isAr ? 'تأشيرة المزوّد' : 'Visa Fournisseur'}</div>
    </div>
  </div>
</body>
</html>`;
}

export function buildClientMonthlyPDFHTML(
  client: Client,
  sales: MilkSale[],
  payments: ClientPayment[],
  opts: { month: string; settings: AppSettings; lang: 'ar' | 'fr' }
): string {
  const isAr = opts.lang === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const sumAcc = round3(sales.reduce((s, x) => s + (x.liters || 0), 0));
  const sumRej = round3(sales.reduce((s, x) => s + (x.rejectedLiters || 0), 0));
  const sumBilled = round3(sales.reduce((s, x) => s + (x.totalAmount || x.liters * x.pricePerLiter), 0));
  const sumPaid = round3(payments.reduce((s, p) => s + (p.amount || 0), 0));
  const balance = round3(sumBilled - sumPaid);

  return `<!DOCTYPE html>
<html lang="${opts.lang}" dir="${dir}">
<head>
<meta charset="UTF-8" />
<style>
  @page { size: A4 portrait; margin: 10mm; }
  body { font-family: "Segoe UI", Tahoma, Arial, sans-serif; color: #111827; font-size: 10.5px; margin: 0; }
  .head { display: flex; justify-content: space-between; border-bottom: 2px solid #0F766E; padding-bottom: 6px; margin-bottom: 10px; }
  .head h1 { margin: 0; font-size: 15px; color: #0F766E; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
  th, td { border: 1px solid #334155; padding: 4px 5px; text-align: center; }
  thead th { background: #1E293B; color: #FFF; }
  tfoot td { background: #E2E8F0; font-weight: 800; }
  .summary { display: flex; justify-content: space-between; background: #F8FAFC; border: 1px solid #CBD5E1; padding: 8px 12px; font-weight: 700; }
</style>
</head>
<body>
  <div class="head">
    <div>
      <h1>${esc(opts.settings.centerName)}</h1>
      <div>${isAr ? 'كشف مبيعات الحليب للعميل :' : 'Relevé Mensuel Client :'} <strong>${esc(client.name)}</strong> ${client.supplierCode ? `(Code Frn: ${esc(client.supplierCode)})` : ''}</div>
    </div>
    <div><strong>${esc(formatMonthLabel(opts.month, opts.lang))}</strong></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>${isAr ? 'التاريخ' : 'Date'}</th>
        <th>${isAr ? 'رقم الوصل' : 'N° Bon'}</th>
        <th>${isAr ? 'أمر التسليم' : 'N° OL'}</th>
        <th>${isAr ? 'الكمية (ل)' : 'Accepté (L)'}</th>
        <th>${isAr ? 'المرفوض (ل)' : 'Rejeté (L)'}</th>
        <th>DS / MG / H2O</th>
        <th>${isAr ? 'السعر' : 'Prix/L'}</th>
        <th>${isAr ? 'المبلغ (د)' : 'Montant (TND)'}</th>
      </tr>
    </thead>
    <tbody>
      ${sales.map(s => `
        <tr>
          <td>${esc(s.date)}</td>
          <td>${esc(s.bonNumber || '—')}</td>
          <td>${esc(s.olNumber || '—')}</td>
          <td><strong>${fmtL(s.liters)}</strong></td>
          <td>${s.rejectedLiters ? fmtL(s.rejectedLiters) : '—'}</td>
          <td>${s.density ?? '—'} (${s.densityStatus || '-'}) · ${s.fatPercent ?? '—'} (${s.fatStatus || '-'}) · ${s.waterPercent ?? '—'} (${s.waterStatus || '-'})</td>
          <td>${s.pricePerLiter.toFixed(3)}</td>
          <td><strong>${fmtTnd(s.totalAmount)}</strong></td>
        </tr>
      `).join('')}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="3">${isAr ? 'المجموع' : 'TOTAL'} (${sales.length})</td>
        <td>${fmtL(sumAcc)} L</td>
        <td>${fmtL(sumRej)} L</td>
        <td></td>
        <td></td>
        <td>${fmtTnd(sumBilled)} TND</td>
      </tr>
    </tfoot>
  </table>
  <div class="summary">
    <span>${isAr ? 'المبلغ المفوتر :' : 'Total Facturé :'} ${fmtTnd(sumBilled)} TND</span>
    <span>${isAr ? 'المدفوعات المستلمة :' : 'Paiements Reçus :'} ${fmtTnd(sumPaid)} TND</span>
    <span>${isAr ? 'الرصيد المتبقي :' : 'Reste à Encaisser :'} ${fmtTnd(balance)} TND</span>
  </div>
</body>
</html>`;
}

export function triggerFileDownload(content: string, filename: string, mime = 'application/vnd.ms-excel;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 200);
}

export function openPdfPreview(
  title: string,
  defaultFilename: string,
  buildHtml: (lang: 'ar' | 'fr') => string,
  initialLang: 'ar' | 'fr' = 'ar'
): void {
  let lang = initialLang;
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay pdf-preview-overlay';

  const render = () => {
    const html = buildHtml(lang);
    overlay.innerHTML = `
      <div class="modal modal-xl">
        <div class="modal-header">
          <span>📄 ${esc(title)}</span>
          <div style="display:flex;gap:8px;align-items:center">
            <div class="segmented-sm">
              <button type="button" class="seg-btn ${lang === 'ar' ? 'active' : ''}" data-lang="ar">العربية</button>
              <button type="button" class="seg-btn ${lang === 'fr' ? 'active' : ''}" data-lang="fr">Français</button>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="pdfPrintBtn">🖨 Imprimer / PDF</button>
            <button type="button" class="btn btn-ghost btn-sm" id="pdfCloseBtn">✕</button>
          </div>
        </div>
        <div class="modal-body" style="padding:0;height:75vh">
          <iframe id="pdfFrame" style="width:100%;height:100%;border:none;background:#fff"></iframe>
        </div>
      </div>
    `;
    const frame = overlay.querySelector('#pdfFrame') as HTMLIFrameElement;
    if (frame) frame.srcdoc = html;

    overlay.querySelectorAll('.seg-btn').forEach(b => {
      (b as HTMLElement).onclick = () => {
        lang = (b as HTMLElement).dataset.lang === 'fr' ? 'fr' : 'ar';
        render();
      };
    });
    (overlay.querySelector('#pdfCloseBtn') as HTMLElement).onclick = () => overlay.remove();
    (overlay.querySelector('#pdfPrintBtn') as HTMLElement).onclick = async () => {
      const api = (window as any).electronAPI;
      if (api?.savePdf) {
        await api.savePdf({ html, defaultFilename, landscape: false });
      } else {
        frame?.contentWindow?.print();
      }
    };
  };

  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  render();
  document.body.appendChild(overlay);
}
