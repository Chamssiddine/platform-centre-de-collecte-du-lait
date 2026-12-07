/**
 * Zero-dependency offline Excel (.xlsx / SpreadsheetML .xls / .csv) parser & importer
 * designed for real milk-collection workbooks (such as "Novembre 2026-.xlsx"):
 *  - Detects each collector sheet tab (Walid, Kaled, Mehrez, Fedi, etc.)
 *  - Extracts BOTH daily 3-day Matin/Soir entries (when filled) AND monthly summary columns
 *  - Preserves exact millime figures, sets opening debt so unpaid Crédit rolls into next month
 */

import { db } from './db.js';
import { round3 } from './engine.js';
import type { Delivery, Producer, AccountTx } from './types.js';

export interface DailyEntryParsed {
  day: number;
  shift: 'matin' | 'soir';
  liters: number;
}

export interface ImportedRow {
  code: string;
  name: string;
  liters: number;
  amount: number;
  bags5n: number;
  bags7n: number;
  aliment: number;
  avance: number;
  dette: number;
  reste: number;
  credit: number;
  dailyEntries: DailyEntryParsed[];
}

export interface ImportedSheet {
  collectorName: string;
  rows: ImportedRow[];
  totalLiters: number;
  totalDette: number;
  totalCredit: number;
  dailyEntryCount: number;
  detectedPricePerLiter?: number;
}

export interface ParsedWorkbook {
  fileName: string;
  detectedMonth?: string; // YYYY-MM
  detectedPricePerLiter?: number;
  sheets: ImportedSheet[];
}

export interface ImportResult {
  collectorsCreated: number;
  collectorsMatched: number;
  producersCreated: number;
  producersMatched: number;
  deliveriesImported: number;
  txsImported: number;
  targetMonth: string;
}

function colLettersToIndex(letters: string): number {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function normalizeHeader(raw: string): string {
  return String(raw || '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function decodeXml(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(parseInt(n, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => String.fromCharCode(parseInt(h, 16)));
}

function parseNum(val: string | undefined): number {
  if (!val) return 0;
  const n = parseFloat(String(val).replace(/\s+/g, '').replace(',', '.'));
  return isFinite(n) ? n : 0;
}

const MONTH_TOKENS: Record<string, number> = {
  janvier: 1, jan: 1, january: 1, 'جانفي': 1, 'يناير': 1,
  fevrier: 2, 'février': 2, fev: 2, february: 2, 'فيفري': 2, 'فبراير': 2,
  mars: 3, march: 3, 'مارس': 3,
  avril: 4, april: 4, 'افريل': 4, 'أفريل': 4, 'ابريل': 4, 'أبريل': 4,
  mai: 5, may: 5, 'ماي': 5, 'مايو': 5,
  juin: 6, june: 6, 'جوان': 6, 'يونيو': 6,
  juillet: 7, july: 7, 'جويلية': 7, 'جويليه': 7, 'يوليو': 7,
  aout: 8, 'août': 8, august: 8, 'اوت': 8, 'أوت': 8, 'اغسطس': 8,
  septembre: 9, sept: 9, september: 9, 'سبتمبر': 9,
  octobre: 10, oct: 10, october: 10, 'اكتوبر': 10, 'أكتوبر': 10,
  novembre: 11, nov: 11, november: 11, 'نوفمبر': 11,
  decembre: 12, 'décembre': 12, dec: 12, december: 12, 'ديسمبر': 12,
};

export function detectMonthFromText(text: string): string | undefined {
  const norm = normalizeHeader(text);
  const iso = norm.match(/(?:^|[^0-9])(20\d{2})[-/](0?[1-9]|1[0-2])(?=$|[^0-9])/);
  if (iso) return `${iso[1]}-${String(parseInt(iso[2], 10)).padStart(2, '0')}`;
  const yMatch = norm.match(/(?:^|[^0-9])(20\d{2})(?=$|[^0-9])/);
  if (!yMatch) return undefined;
  for (const [token, m] of Object.entries(MONTH_TOKENS)) {
    if (norm.includes(normalizeHeader(token))) {
      return `${yMatch[1]}-${String(m).padStart(2, '0')}`;
    }
  }
  return undefined;
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const wp = writer.write(compressed as any).then(() => writer.close());
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  await wp;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

async function extractXlsxZip(buffer: ArrayBuffer): Promise<Map<string, string>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const decoder = new TextDecoder('utf-8');
  let eocd = bytes.byteLength - 22;
  const minEocd = Math.max(0, bytes.byteLength - 65557);
  while (eocd >= minEocd && view.getUint32(eocd, true) !== 0x06054b50) eocd--;
  if (eocd < minEocd || view.getUint32(eocd, true) !== 0x06054b50) {
    throw new Error('Fichier .xlsx invalide');
  }
  const cdCount = view.getUint16(eocd + 10, true);
  let pos = view.getUint32(eocd + 16, true);
  const map = new Map<string, string>();
  for (let i = 0; i < cdCount; i++) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const cm = view.getUint16(pos + 10, true);
    const cs = view.getUint32(pos + 20, true);
    const nl = view.getUint16(pos + 28, true);
    const el = view.getUint16(pos + 30, true);
    const cl = view.getUint16(pos + 32, true);
    const lo = view.getUint32(pos + 42, true);
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nl));
    pos += 46 + nl + el + cl;
    if (!name.endsWith('.xml') && !name.endsWith('.rels')) continue;
    const ds = lo + 30 + view.getUint16(lo + 26, true) + view.getUint16(lo + 28, true);
    const raw = bytes.subarray(ds, ds + cs);
    if (cm === 0) map.set(name, decoder.decode(raw));
    else if (cm === 8) map.set(name, decoder.decode(await inflateRaw(raw)));
  }
  return map;
}

interface SummaryCols {
  nameCol?: number;
  codeCol?: number;
  litersCol: number;
  amountCol?: number;
  bags5nCol?: number;
  bags7nCol?: number;
  alimentCol?: number;
  avanceCol?: number;
  detteCol?: number;
  resteCol?: number;
  creditCol?: number;
}

function classifyHeader(norm: string): keyof SummaryCols | null {
  if (!norm) return null;
  if (norm === '5n' || norm.startsWith('5n ') || norm.endsWith(' 5n') || norm.includes('sac 5n')) return 'bags5nCol';
  if (norm === '7n' || norm.startsWith('7n ') || norm.endsWith(' 7n') || norm.includes('sac 7n')) return 'bags7nCol';
  if (norm.includes('الاسم') || norm === 'producteur' || norm === 'nom' || norm.includes('nom & prenom')) return 'nameCol';
  if (norm.includes('الرمز') || norm === 'code' || norm === 'matricule') return 'codeCol';
  if (norm.includes('الكميه') || norm.includes('كميه الحليب') || norm.includes('litre') || norm === 'quantite') return 'litersCol';
  if (norm.includes('المبلغ') || norm.includes('montant') || norm.includes('prix')) return 'amountCol';
  if (norm.includes('العلف') || norm.includes('aliment')) return 'alimentCol';
  if (norm.includes('السلفه') || norm.includes('avance') || norm.includes('emprunt')) return 'avanceCol';
  if (norm.includes('الدين') || norm === 'dette' || norm.includes('dette')) return 'detteCol';
  if (norm.includes('الباقي') || norm === 'reste' || norm.includes('reste')) return 'resteCol';
  if (norm.includes('الكريدي') || norm.includes('credit') || norm.includes('crédit')) return 'creditCol';
  return null;
}

function detectSummaryCols(row: Map<number, string>): SummaryCols | null {
  const litersCandidates: number[] = [];
  for (const [col, val] of row.entries()) {
    if (classifyHeader(normalizeHeader(val)) === 'litersCol') litersCandidates.push(col);
  }
  for (const litersCol of litersCandidates) {
    const map: SummaryCols = { litersCol };
    let matched = 1;
    for (const [col, val] of row.entries()) {
      if (Math.abs(col - litersCol) > 12) continue;
      const k = classifyHeader(normalizeHeader(val));
      if (!k || k === 'litersCol') continue;
      const ex = map[k];
      if (ex === undefined || Math.abs(col - litersCol) < Math.abs(ex - litersCol)) {
        if (ex === undefined) matched++;
        (map as any)[k] = col;
      }
    }
    if (matched >= 3) return map;
  }
  return null;
}

/** Detects daily 3-day Matin/Soir columns (صباحا / مساءا paired under Day 1..31 headers in row above). */
function detectDailyColumns(
  dayRow: Map<number, string> | undefined,
  shiftRow: Map<number, string>,
  summaryStartCol: number
): Array<{ col: number; day: number; shift: 'matin' | 'soir' }> {
  if (!dayRow) return [];
  const result: Array<{ col: number; day: number; shift: 'matin' | 'soir' }> = [];

  // Locate day numbers (1..31) in dayRow strictly left of summaryStartCol
  const dayPositions: Array<{ col: number; day: number }> = [];
  for (const [col, val] of dayRow.entries()) {
    if (col >= summaryStartCol - 1) continue;
    const d = parseInt(val.trim(), 10);
    if (d >= 1 && d <= 31 && String(d) === val.trim()) {
      dayPositions.push({ col, day: d });
    }
  }
  dayPositions.sort((a, b) => a.col - b.col);

  for (const { col, day } of dayPositions) {
    const curShift = normalizeHeader(shiftRow.get(col) || '');
    const nextShift = normalizeHeader(shiftRow.get(col + 1) || '');
    if (curShift.includes('صباح') || curShift.includes('matin')) {
      result.push({ col, day, shift: 'matin' });
      if (nextShift.includes('مساء') || nextShift.includes('soir')) {
        result.push({ col: col + 1, day, shift: 'soir' });
      }
    } else if (curShift.includes('مساء') || curShift.includes('soir')) {
      result.push({ col, day, shift: 'soir' });
      if (nextShift.includes('صباح') || nextShift.includes('matin')) {
        result.push({ col: col + 1, day, shift: 'matin' });
      }
    }
  }
  return result;
}

function isTotalOrHeader(raw: string): boolean {
  const n = normalizeHeader(raw);
  if (!n) return false;
  return n === 'total' || n.startsWith('total ') || n.includes('المجموع') || n.includes('مجموع') ||
    n.includes('الاسم') || n === 'producteur' || n === 'nom' || n.includes('الرمز');
}

function parseMatrixToSheet(collectorName: string, rows: Map<number, string>[]): { sheet: ImportedSheet | null; detectedMonth?: string } {
  let detectedMonth: string | undefined;
  let headerIdx = -1;
  let colMap: SummaryCols | null = null;

  for (let i = 0; i < Math.min(30, rows.length); i++) {
    const r = rows[i];
    if (!detectedMonth) {
      for (const v of r.values()) {
        const m = detectMonthFromText(v);
        if (m) { detectedMonth = m; break; }
      }
    }
    if (!colMap) {
      const found = detectSummaryCols(r);
      if (found) { colMap = found; headerIdx = i; }
    }
  }

  if (!colMap || headerIdx < 0) return { sheet: null, detectedMonth };

  const minSummaryCol = Math.min(
    colMap.litersCol,
    colMap.nameCol ?? colMap.litersCol,
    colMap.codeCol ?? colMap.litersCol
  );
  const dailyCols = detectDailyColumns(rows[headerIdx - 1], rows[headerIdx], minSummaryCol);
  // Check if daily block uses separate code column B (left) vs summary code column (right)
  const dailyCodeCol = dailyCols.length > 0 && rows[headerIdx].has(1) ? 1 : undefined;

  // Build map of daily entries indexed by code if left-side rows have different order than right-side summary
  const dailyByCode = new Map<string, DailyEntryParsed[]>();
  if (dailyCols.length > 0 && dailyCodeCol !== undefined) {
    for (let i = headerIdx + 1; i < rows.length; i++) {
      const r = rows[i];
      const leftCode = (r.get(dailyCodeCol) || '').trim();
      if (!leftCode || leftCode === '0') continue;
      const entries: DailyEntryParsed[] = [];
      for (const dc of dailyCols) {
        const l = round3(parseNum(r.get(dc.col)));
        if (l > 0 && l < 10000) {
          entries.push({ day: dc.day, shift: dc.shift, liters: l });
        }
      }
      if (entries.length > 0) dailyByCode.set(leftCode, entries);
    }
  }

  const parsedRows: ImportedRow[] = [];
  const prices: number[] = [];
  let dailyEntryCount = 0;

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    const rawName = colMap.nameCol !== undefined ? (r.get(colMap.nameCol) || '').trim() : '';
    const rawCode = colMap.codeCol !== undefined ? (r.get(colMap.codeCol) || '').trim() : '';
    if (isTotalOrHeader(rawName) || isTotalOrHeader(rawCode)) continue;

    const liters = round3(Math.max(0, parseNum(r.get(colMap.litersCol))));
    const amount = round3(Math.max(0, colMap.amountCol !== undefined ? parseNum(r.get(colMap.amountCol)) : 0));
    const bags5n = Math.max(0, Math.round(colMap.bags5nCol !== undefined ? parseNum(r.get(colMap.bags5nCol)) : 0));
    const bags7n = Math.max(0, Math.round(colMap.bags7nCol !== undefined ? parseNum(r.get(colMap.bags7nCol)) : 0));
    const aliment = round3(Math.max(0, colMap.alimentCol !== undefined ? parseNum(r.get(colMap.alimentCol)) : 0));
    const avance = round3(Math.max(0, colMap.avanceCol !== undefined ? parseNum(r.get(colMap.avanceCol)) : 0));
    const dette = round3(Math.max(0, colMap.detteCol !== undefined ? parseNum(r.get(colMap.detteCol)) : 0));
    const reste = round3(Math.max(0, colMap.resteCol !== undefined ? parseNum(r.get(colMap.resteCol)) : 0));
    const credit = round3(Math.max(0, colMap.creditCol !== undefined ? parseNum(r.get(colMap.creditCol)) : 0));

    const hasFin = liters > 0 || amount > 0 || bags5n > 0 || bags7n > 0 || aliment > 0 || avance > 0 || dette > 0 || credit > 0 || reste > 0;
    const realName = rawName.length > 0 && !/^\d+(\.\d+)?$/.test(rawName);
    const validCode = rawCode.length > 0 && rawCode !== '0';
    if (!realName && !(validCode && hasFin)) continue;

    const code = validCode ? rawCode : (/^\d+$/.test(rawName) ? rawName : '');
    const name = realName ? rawName : `Producteur #${code}`;

    if (liters >= 10 && amount > 0) {
      const p = round3(amount / liters);
      if (p >= 0.5 && p <= 5) prices.push(p);
    }

    // Match daily entries ONLY when their sum closely matches summary liters (avoids mismatched row templates)
    let dailyEntries: DailyEntryParsed[] = [];
    const candidateDaily = code ? dailyByCode.get(code) : undefined;
    if (candidateDaily && candidateDaily.length > 0 && liters > 0) {
      const dailySum = candidateDaily.reduce((s, d) => s + d.liters, 0);
      if (Math.abs(dailySum - liters) <= Math.max(2, liters * 0.05)) {
        dailyEntries = candidateDaily;
        dailyEntryCount += dailyEntries.length;
      }
    }

    parsedRows.push({
      code,
      name,
      liters,
      amount,
      bags5n,
      bags7n,
      aliment,
      avance,
      dette,
      reste,
      credit,
      dailyEntries,
    });
  }

  if (parsedRows.length === 0) return { sheet: null, detectedMonth };

  let detectedPricePerLiter: number | undefined;
  if (prices.length > 0) {
    const freq = new Map<number, number>();
    let best = prices[0], maxC = 0;
    for (const p of prices) {
      const c = (freq.get(p) || 0) + 1;
      freq.set(p, c);
      if (c > maxC) { maxC = c; best = p; }
    }
    detectedPricePerLiter = best;
  }

  return {
    sheet: {
      collectorName: collectorName.trim() || 'Collecteur',
      rows: parsedRows,
      totalLiters: round3(parsedRows.reduce((s, r) => s + r.liters, 0)),
      totalDette: round3(parsedRows.reduce((s, r) => s + r.dette, 0)),
      totalCredit: round3(parsedRows.reduce((s, r) => s + r.credit, 0)),
      dailyEntryCount,
      detectedPricePerLiter,
    },
    detectedMonth,
  };
}

function parseWorksheetXml(xml: string, ss: string[]): Map<number, string>[] {
  const out: Map<number, string>[] = [];
  for (const rm of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const rowMap = new Map<number, string>();
    let autoCol = 0;
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1] || '';
      const body = cm[3] || '';
      const ref = attrs.match(/\br="([A-Z]+)\d+"/);
      const col = ref ? colLettersToIndex(ref[1]) : autoCol;
      autoCol = col + 1;
      if (!body) continue;
      const t = (attrs.match(/\bt="([^"]+)"/) || [])[1] || '';
      let val = '';
      if (t === 's') {
        const vm = body.match(/<v>([\s\S]*?)<\/v>/);
        if (vm) val = ss[parseInt(vm[1], 10)] ?? '';
      } else if (t === 'inlineStr') {
        val = Array.from(body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)).map(x => decodeXml(x[1])).join('');
      } else {
        const vm = body.match(/<v>([\s\S]*?)<\/v>/);
        if (vm) val = decodeXml(vm[1]);
      }
      if (val !== '') rowMap.set(col, val);
    }
    out.push(rowMap);
  }
  return out;
}

function parseSpreadsheetMl(fileName: string, xmlText: string): ParsedWorkbook {
  const sheets: ImportedSheet[] = [];
  let detectedMonth = detectMonthFromText(fileName);
  let detectedPricePerLiter: number | undefined;

  for (const ws of xmlText.matchAll(/<Worksheet[^>]*ss:Name="([^"]*)"[^>]*>([\s\S]*?)<\/Worksheet>/gi)) {
    const wsName = decodeXml(ws[1]).trim() || 'Import';
    const matrix: Map<number, string>[] = [];
    for (const rm of ws[2].matchAll(/<Row[^>]*>([\s\S]*?)<\/Row>/gi)) {
      const rowMap = new Map<number, string>();
      let col = 0;
      for (const cm of rm[1].matchAll(/<Cell\b([^>]*)>([\s\S]*?)<\/Cell>/gi)) {
        const im = cm[1].match(/ss:Index="(\d+)"/i);
        if (im) col = parseInt(im[1], 10) - 1;
        const dm = cm[2].match(/<Data[^>]*>([\s\S]*?)<\/Data>/i);
        if (dm) {
          const val = decodeXml(dm[1]).trim();
          if (val !== '') rowMap.set(col, val);
        }
        col++;
      }
      matrix.push(rowMap);
    }
    const res = parseMatrixToSheet(wsName, matrix);
    if (!detectedMonth && res.detectedMonth) detectedMonth = res.detectedMonth;
    if (res.sheet) {
      if (!detectedPricePerLiter && res.sheet.detectedPricePerLiter) detectedPricePerLiter = res.sheet.detectedPricePerLiter;
      sheets.push(res.sheet);
    }
  }
  return { fileName, detectedMonth, detectedPricePerLiter, sheets };
}

function parseCsv(fileName: string, text: string): ParsedWorkbook {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim().length > 0);
  const sep = (lines[0] || '').split(';').length > (lines[0] || '').split(',').length ? ';' : ',';
  const matrix = lines.map(line => {
    const rowMap = new Map<number, string>();
    let col = 0, cur = '', inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (ch === sep && !inQ) {
        if (cur.trim()) rowMap.set(col, cur.trim());
        cur = ''; col++;
      } else cur += ch;
    }
    if (cur.trim()) rowMap.set(col, cur.trim());
    return rowMap;
  });
  const baseName = fileName.replace(/\.[^.]+$/, '').trim() || 'Import';
  const res = parseMatrixToSheet(baseName, matrix);
  return {
    fileName,
    detectedMonth: detectMonthFromText(fileName) || res.detectedMonth,
    detectedPricePerLiter: res.sheet?.detectedPricePerLiter,
    sheets: res.sheet ? [res.sheet] : [],
  };
}

export async function parseExcelFile(fileName: string, buffer: ArrayBuffer): Promise<ParsedWorkbook> {
  const bytes = new Uint8Array(buffer);
  const isZip = bytes.byteLength >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4B;
  if (!isZip) {
    const text = new TextDecoder('utf-8').decode(bytes);
    if (text.includes('<Workbook') || text.includes('<Worksheet')) return parseSpreadsheetMl(fileName, text);
    return parseCsv(fileName, text);
  }

  const entries = await extractXlsxZip(buffer);
  const wbXml = entries.get('xl/workbook.xml') || '';
  const relsXml = entries.get('xl/_rels/workbook.xml.rels') || '';
  const relMap = new Map<string, string>();
  for (const m of relsXml.matchAll(/<Relationship[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)) {
    relMap.set(m[1], m[2]);
  }
  const ss: string[] = [];
  const ssXml = entries.get('xl/sharedStrings.xml');
  if (ssXml) {
    for (const si of ssXml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      ss.push(Array.from(si[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)).map(t => decodeXml(t[1])).join(''));
    }
  }

  let detectedMonth = detectMonthFromText(fileName);
  let detectedPricePerLiter: number | undefined;
  const sheets: ImportedSheet[] = [];

  for (const m of wbXml.matchAll(/<sheet\b([^>]+)\/?>/g)) {
    const attrs = m[1];
    const nm = attrs.match(/\bname="([^"]+)"/);
    const rm = attrs.match(/\br:id="([^"]+)"/);
    if (!nm || !rm) continue;
    const sheetName = decodeXml(nm[1]).trim();
    const rawTarget = relMap.get(rm[1]);
    if (!rawTarget) continue;
    const targetPath = rawTarget.startsWith('/') ? rawTarget.slice(1) : `xl/${rawTarget.replace(/^xl\//, '')}`;
    const sheetXml = entries.get(targetPath);
    if (!sheetXml) continue;

    const matrix = parseWorksheetXml(sheetXml, ss);
    const res = parseMatrixToSheet(sheetName, matrix);
    if (!detectedMonth && res.detectedMonth) detectedMonth = res.detectedMonth;
    if (res.sheet) {
      if (!detectedPricePerLiter && res.sheet.detectedPricePerLiter) detectedPricePerLiter = res.sheet.detectedPricePerLiter;
      sheets.push(res.sheet);
    }
  }

  return { fileName, detectedMonth, detectedPricePerLiter, sheets };
}

export async function importWorkbookToDB(options: {
  sheets: ImportedSheet[];
  targetMonth: string;
  applyDetectedPrice?: boolean;
  detectedPricePerLiter?: number;
}): Promise<ImportResult> {
  const targetMonth = options.targetMonth || new Date().toISOString().slice(0, 7);
  const settings = await db.settings.get();
  if (options.applyDetectedPrice && options.detectedPricePerLiter && options.detectedPricePerLiter > 0) {
    settings.pricePerLiter = options.detectedPricePerLiter;
    await db.settings.save(settings);
  }

  const collectors = await db.collectors.getAll();
  const producers = await db.producers.getAll();
  const existingDeliveries = await db.deliveries.getAll();
  const existingTxs = await db.txs.getAll();
  const now = Date.now();

  const res: ImportResult = {
    collectorsCreated: 0,
    collectorsMatched: 0,
    producersCreated: 0,
    producersMatched: 0,
    deliveriesImported: 0,
    txsImported: 0,
    targetMonth,
  };

  const deliveriesToAdd: Omit<Delivery, 'id'>[] = [];
  const txsToAdd: Omit<AccountTx, 'id'>[] = [];
  const deliveriesToDelete: number[] = [];
  const txsToDelete: number[] = [];

  for (const sheet of options.sheets) {
    const colNorm = normalizeHeader(sheet.collectorName);
    let collector = collectors.find(c => normalizeHeader(c.name) === colNorm);
    if (!collector) {
      const id = await db.collectors.add({
        name: sheet.collectorName,
        active: true,
        createdAt: now,
      });
      collector = { id, name: sheet.collectorName, active: true, createdAt: now };
      collectors.push(collector);
      res.collectorsCreated++;
    } else {
      res.collectorsMatched++;
    }

    for (const row of sheet.rows) {
      let prod: Producer | undefined;
      if (row.code) {
        prod = producers.find(p => p.code.trim() === row.code);
      }
      if (!prod) {
        const rn = normalizeHeader(row.name);
        prod = producers.find(p => normalizeHeader(p.name) === rn);
      }

      if (!prod) {
        const id = await db.producers.add({
          code: row.code,
          name: row.name,
          collectorId: collector.id!,
          initialDebt: row.dette,
          active: true,
          createdAt: now,
        });
        prod = {
          id,
          code: row.code,
          name: row.name,
          collectorId: collector.id!,
          initialDebt: row.dette,
          active: true,
          createdAt: now,
        };
        producers.push(prod);
        res.producersCreated++;
      } else {
        prod.collectorId = collector.id!;
        if (row.code && !prod.code) prod.code = row.code;
        prod.initialDebt = row.dette;
        await db.producers.put(prod);
        res.producersMatched++;
      }

      const pid = prod.id!;

      // Clear prior deliveries/txs in targetMonth for idempotent re-imports
      for (const oldD of existingDeliveries) {
        if (oldD.producerId === pid && oldD.date.startsWith(targetMonth) && oldD.id) {
          deliveriesToDelete.push(oldD.id);
        }
      }
      for (const oldT of existingTxs) {
        if (oldT.producerId === pid && oldT.date.startsWith(targetMonth) && oldT.id) {
          txsToDelete.push(oldT.id);
        }
      }

      // Import daily entries when available, otherwise a single consolidated monthly delivery
      if (row.dailyEntries.length > 0) {
        for (const de of row.dailyEntries) {
          const dStr = `${targetMonth}-${String(de.day).padStart(2, '0')}`;
          deliveriesToAdd.push({
            producerId: pid,
            collectorId: collector.id!,
            date: dStr,
            shift: de.shift,
            time: de.shift === 'matin' ? '08:00' : '17:00',
            liters: de.liters,
            pricePerLiter: settings.pricePerLiter,
            createdAt: now,
          });
          res.deliveriesImported++;
        }
      } else if (row.liters > 0 || row.amount > 0) {
        const calcAmt = round3(row.liters * settings.pricePerLiter);
        const amountOverride = row.amount > 0 && Math.abs(row.amount - calcAmt) >= 0.01 ? row.amount : undefined;
        deliveriesToAdd.push({
          producerId: pid,
          collectorId: collector.id!,
          date: `${targetMonth}-15`,
          shift: 'matin',
          time: '08:00',
          liters: row.liters,
          pricePerLiter: settings.pricePerLiter,
          amountOverride,
          note: 'Import mensuel Excel',
          createdAt: now,
        });
        res.deliveriesImported++;
      }

      // Import feed 5N/7N
      if (row.bags5n > 0 || row.bags7n > 0 || row.aliment > 0) {
        const feedAmt = row.aliment > 0
          ? row.aliment
          : round3(row.bags5n * settings.priceBag5n + row.bags7n * settings.priceBag7n);
        txsToAdd.push({
          producerId: pid,
          collectorId: collector.id!,
          date: `${targetMonth}-15`,
          kind: 'feed',
          bags5n: row.bags5n,
          bags7n: row.bags7n,
          amount: feedAmt,
          note: 'Import Excel',
          createdAt: now,
        });
        res.txsImported++;
      }

      // Import advance
      if (row.avance > 0) {
        txsToAdd.push({
          producerId: pid,
          collectorId: collector.id!,
          date: `${targetMonth}-15`,
          kind: 'advance',
          amount: row.avance,
          note: 'Import Excel',
          createdAt: now,
        });
        res.txsImported++;
      }
    }
  }

  await db.deliveries.deleteMany(deliveriesToDelete);
  await db.txs.deleteMany(txsToDelete);
  await db.deliveries.addMany(deliveriesToAdd);
  await db.txs.addMany(txsToAdd);

  return res;
}
