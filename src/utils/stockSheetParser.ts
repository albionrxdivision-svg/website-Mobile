import { DEPOT_STOCK_PRODUCTS, DepotStockRowValues } from '../data/depotStockCatalog';
import { readSpreadsheetRows } from './memberSheetParser';

export type StockUploadPatch = Partial<DepotStockRowValues> & { sampleDelta?: number };

export interface StockUploadResult {
  totalRowsRead: number;
  matchedCount: number;
  unmatchedNames: string[];
  updates: Record<string, StockUploadPatch>;
}

function normHeader(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function normText(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '').trim();
}

function normCode(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]+/g, '').trim();
}

function normCodeNoZero(s: string): string {
  const cleaned = normCode(s);
  return cleaned.replace(/^([A-Z]+)0+(\d+)$/, '$1$2');
}

function parseNum(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const cleaned = raw.replace(/,/g, '').replace(/৳/g, '').trim();
  if (cleaned === '' || cleaned === '-') return 0;
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

function splitCsvLines(text: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      if (current.trim()) result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) result.push(current);
  return result;
}

function detectDelim(line: string): string {
  let inQuotes = false;
  let commas = 0;
  let tabs = 0;
  let semis = 0;
  for (const ch of line) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch === ',') commas += 1;
    else if (!inQuotes && ch === '\t') tabs += 1;
    else if (!inQuotes && ch === ';') semis += 1;
  }
  if (tabs >= commas && tabs >= semis && tabs > 0) return '\t';
  if (semis > commas && semis > tabs) return ';';
  return ',';
}

function parseDelimRow(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseTextToRows(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const lines = splitCsvLines(text);
  if (lines.length === 0) return [];
  // Pick delimiter using the first several non-empty lines so a 1-cell title line doesn't confuse detection
  let bestLine = lines[0];
  let bestScore = -1;
  for (let i = 0; i < Math.min(lines.length, 6); i += 1) {
    const l = lines[i];
    const score = (l.match(/\t/g)?.length || 0) * 3 + (l.match(/,/g)?.length || 0) + (l.match(/;/g)?.length || 0);
    if (score > bestScore) {
      bestScore = score;
      bestLine = l;
    }
  }
  const delim = detectDelim(bestLine);
  return lines.map((l) => parseDelimRow(l, delim));
}

async function readAllRows(file: File): Promise<string[][]> {
  const excelRows = await readSpreadsheetRows(file);
  if (excelRows) return excelRows;

  const text = await file.text();
  return parseTextToRows(text);
}

function isRangpurAvailableHeader(norm: string): boolean {
  if (!norm.includes('rangpur')) return false;
  if (norm.includes('damage') || norm.includes('damege') || norm.includes('expiry') || norm.includes('pending')) {
    return false;
  }
  return norm.includes('avail');
}

function isRangpurStockFallbackHeader(norm: string): boolean {
  if (!norm.includes('rangpur')) return false;
  if (
    norm.includes('damage') ||
    norm.includes('damege') ||
    norm.includes('expiry') ||
    norm.includes('pending') ||
    norm.includes('transit') ||
    norm.includes('reserve') ||
    norm.includes('value')
  ) {
    return false;
  }
  return norm.includes('stock') || norm.includes('qty') || norm === 'rangpur depot' || norm === 'rangpur';
}

function isOpeningQtyHeader(norm: string): boolean {
  if (norm.includes('value') || norm.includes('amount') || norm.includes('price')) return false;
  return (
    norm === 'opening quantity' ||
    norm === 'opening qty' ||
    norm === 'open qty' ||
    norm === 'opening stock' ||
    norm === 'opening balance' ||
    (norm.includes('opening') && (norm.includes('quantity') || norm.includes('qty') || norm.includes('stock')))
  );
}

function isInQtyHeader(norm: string): boolean {
  if (
    norm.includes('value') ||
    norm.includes('amount') ||
    norm.includes('price') ||
    norm.includes('transit') ||
    norm.includes('invoice') ||
    norm.includes('opening') ||
    norm.includes('closing') ||
    norm.includes('return')
  ) {
    return false;
  }
  return (
    norm === 'in quantity' ||
    norm === 'in qty' ||
    norm === 'qty in' ||
    norm === 'stock in' ||
    norm === 'total in' ||
    norm === 'receive qty' ||
    norm === 'received qty' ||
    norm === 'received quantity' ||
    norm === 'receive quantity' ||
    /\bin\s+(qty|quantity)\b/.test(norm) ||
    /\b(qty|quantity)\s+in\b/.test(norm)
  );
}

function isOutQtyHeader(norm: string): boolean {
  if (
    norm.includes('value') ||
    norm.includes('amount') ||
    norm.includes('price') ||
    norm.includes('outstanding') ||
    norm.includes('opening') ||
    norm.includes('closing') ||
    norm.includes('damage')
  ) {
    return false;
  }
  return (
    norm === 'out quantity' ||
    norm === 'out qty' ||
    norm === 'qty out' ||
    norm === 'stock out' ||
    norm === 'total out' ||
    norm === 'issue qty' ||
    norm === 'issue quantity' ||
    /\bout\s+(qty|quantity)\b/.test(norm) ||
    /\b(qty|quantity)\s+out\b/.test(norm)
  );
}

function buildCombinedHeaderLabels(rows: string[][], topRowIdx: number, subRowIdx: number): string[] {
  const top = rows[topRowIdx] || [];
  const sub = rows[subRowIdx] || [];
  const width = Math.max(top.length, sub.length);
  const labels: string[] = [];
  let carriedGroup = '';
  for (let c = 0; c < width; c += 1) {
    const topCell = String(top[c] || '').trim();
    const subCell = String(sub[c] || '').trim();
    if (topCell) {
      carriedGroup = topCell;
    }
    if (!subCell) {
      labels.push(topCell);
      continue;
    }
    // If topCell exists on this exact column and differs from subCell, join them.
    // If topCell is blank, carry forward the merged group name only when top row looks like a grouped depot row.
    const prefix = topCell || carriedGroup;
    if (prefix && normHeader(prefix) !== normHeader(subCell)) {
      labels.push(`${prefix} ${subCell}`.trim());
    } else {
      labels.push(subCell);
    }
  }
  return labels;
}

function detectHeaderSpan(rows: string[][]): { headerStartIdx: number; headerEndIdx: number; labels: string[] } | null {
  const scanLimit = Math.min(rows.length, 12);

  // First check for 2-row merged header where top row mentions "Rangpur" or depot group names
  // and next row contains "Available" / "Code" / "Product"
  for (let r = 0; r < scanLimit - 1; r += 1) {
    const topNorm = (rows[r] || []).map(normHeader);
    const subNorm = (rows[r + 1] || []).map(normHeader);
    const topHasDepotGroup = topNorm.some(
      (h) => h.includes('depot') || h.includes('rangpur')
    );
    const subHasSubCols = subNorm.some(
      (h) =>
        h.includes('avail') ||
        h.includes('pending') ||
        h.includes('damage') ||
        h.includes('stock') ||
        h.includes('code') ||
        h.includes('product')
    );
    const topAlreadyHasAvailable = topNorm.some((h) => isRangpurAvailableHeader(h));
    if (topHasDepotGroup && subHasSubCols && !topAlreadyHasAvailable) {
      const labels = buildCombinedHeaderLabels(rows, r, r + 1);
      const normLabels = labels.map(normHeader);
      if (
        normLabels.some((h) => isRangpurAvailableHeader(h) || isRangpurStockFallbackHeader(h))
      ) {
        return { headerStartIdx: r, headerEndIdx: r + 1, labels };
      }
    }
  }

  // Standard 1-row header detection
  for (let r = 0; r < scanLimit; r += 1) {
    const rawRow = rows[r] || [];
    const normRow = rawRow.map(normHeader);
    const matchesHeader = normRow.some(
      (h) =>
        h.includes('product') ||
        h.includes('opening stock') ||
        h.includes('opening quantity') ||
        h.includes('opening qty') ||
        isInQtyHeader(h) ||
        isOutQtyHeader(h) ||
        h.includes('factory to depot') ||
        h === 'sales' ||
        isRangpurAvailableHeader(h) ||
        (h.includes('rangpur') && h.includes('depot'))
    );
    if (!matchesHeader) continue;

    // If next row looks like a sub-header (e.g. "Available", "Pending") under a non-empty depot row
    if (r + 1 < rows.length) {
      const nextRaw = rows[r + 1] || [];
      const nextNorm = nextRaw.map(normHeader);
      const nextLooksLikeSubHeader =
        nextNorm.some((h) => h === 'available' || h === 'avail' || h.includes('avail')) &&
        !nextNorm.some((h) => /^\d+$/.test(h));
      if (nextLooksLikeSubHeader && !normRow.some((h) => isRangpurAvailableHeader(h))) {
        return {
          headerStartIdx: r,
          headerEndIdx: r + 1,
          labels: buildCombinedHeaderLabels(rows, r, r + 1),
        };
      }
    }

    return {
      headerStartIdx: r,
      headerEndIdx: r,
      labels: rawRow.map((cell) => String(cell || '').trim()),
    };
  }

  return null;
}

interface ColMap {
  name: number;
  code: number;
  packSize: number;
  valueTpVat: number;
  openingStock: number;
  factoryToDepot: number;
  marketReturns: number;
  depotReceived: number;
  sales: number;
  damageExpiry: number;
  depotTransfer: number;
  sample: number;
  softwareStock: number;
  physical: number;
  physicalDamageExpiry: number;
  physicalOthers: number;
}

function detectColumns(rows: string[][]): { headerIdx: number; cols: ColMap } {
  const empty: ColMap = {
    name: -1,
    code: -1,
    packSize: -1,
    valueTpVat: -1,
    openingStock: -1,
    factoryToDepot: -1,
    marketReturns: -1,
    depotReceived: -1,
    sales: -1,
    damageExpiry: -1,
    depotTransfer: -1,
    sample: -1,
    softwareStock: -1,
    physical: -1,
    physicalDamageExpiry: -1,
    physicalOthers: -1,
  };

  const span = detectHeaderSpan(rows);
  if (span) {
    const row = span.labels.map(normHeader);
    const cols: ColMap = { ...empty };
    let seenDamage = 0;

    // First pass: prioritize exact BizMotion "Rangpur Depot Available"
    const rangpurAvailIdx = row.findIndex((h) => isRangpurAvailableHeader(h));
    if (rangpurAvailIdx >= 0) {
      cols.softwareStock = rangpurAvailIdx;
    }

    row.forEach((h, i) => {
      if (!h) return;
      if (cols.code === -1 && (h.includes('product code') || h === 'code' || h === 'item code' || h === 'sku' || h.endsWith(' code'))) {
        cols.code = i;
      } else if (cols.name === -1 && (h === 'product' || h.includes('product name') || h.includes('item name') || h === 'name')) {
        cols.name = i;
      } else if (cols.packSize === -1 && h.includes('pack')) {
        cols.packSize = i;
      } else if (cols.valueTpVat === -1 && (h.includes('value') || h.includes('tp vat'))) {
        cols.valueTpVat = i;
      } else if (cols.openingStock === -1 && (isOpeningQtyHeader(h) || h.includes('opening'))) {
        cols.openingStock = i;
      } else if (cols.factoryToDepot === -1 && (h.includes('factory') || isInQtyHeader(h))) {
        cols.factoryToDepot = i;
      } else if (cols.marketReturns === -1 && (h.includes('market return') || h === 'returns' || h === 'return')) {
        cols.marketReturns = i;
      } else if (cols.depotReceived === -1 && h.includes('depot received')) {
        cols.depotReceived = i;
      } else if (cols.sales === -1 && (h === 'sales' || h === 'sale' || isOutQtyHeader(h))) {
        cols.sales = i;
      } else if (h.includes('damage') || h.includes('damege') || h.includes('expiry')) {
        if (seenDamage === 0 && cols.damageExpiry === -1) {
          cols.damageExpiry = i;
        } else if (cols.physicalDamageExpiry === -1) {
          cols.physicalDamageExpiry = i;
        }
        seenDamage += 1;
      } else if (cols.depotTransfer === -1 && h.includes('transfer')) {
        cols.depotTransfer = i;
      } else if (cols.sample === -1 && h === 'sample') {
        cols.sample = i;
      } else if (cols.softwareStock === -1 && h.includes('software')) {
        cols.softwareStock = i;
      } else if (cols.physical === -1 && h === 'physical') {
        cols.physical = i;
      } else if (cols.physicalOthers === -1 && (h === 'others' || h === 'other')) {
        cols.physicalOthers = i;
      }
    });

    if (cols.softwareStock === -1) {
      cols.softwareStock = row.findIndex((h) => isRangpurStockFallbackHeader(h));
    }

    return { headerIdx: span.headerEndIdx, cols };
  }

  // Fallback to exact screenshot column positions:
  // SN (0) | Product (1) | Product Code (2) | Pack Size (3) | Opening stock (4) | Factory to depot (5) | Sales (6)
  return {
    headerIdx: -1,
    cols: {
      ...empty,
      name: 1,
      code: 2,
      packSize: 3,
      openingStock: 4,
      factoryToDepot: 5,
      sales: 6,
    },
  };
}

export type EditableStockField = keyof DepotStockRowValues;

function findSingleColumnFallback(
  rows: string[][],
  headerIdx: number,
  cols: ColMap
): number {
  const skipIndices = new Set<number>(
    [cols.name, cols.code, cols.packSize].filter((idx) => idx >= 0)
  );
  if (headerIdx >= 0) {
    const headerRow = rows[headerIdx].map(normHeader);
    // Prefer common quantity/value headers
    for (let i = 0; i < headerRow.length; i += 1) {
      if (skipIndices.has(i)) continue;
      const h = headerRow[i];
      if (!h || h === 'sl' || h === 'sn' || h === 's n' || h === 'serial' || h === 'no') continue;
      if (
        h.includes('qty') ||
        h.includes('quantity') ||
        h.includes('pcs') ||
        h.includes('stock') ||
        h.includes('value') ||
        h.includes('amount') ||
        h.includes('total') ||
        h.includes('count') ||
        h.includes('unit')
      ) {
        return i;
      }
    }
    // Otherwise pick the first non-meta column that contains numeric data
    const sampleRows = rows.slice(headerIdx + 1, headerIdx + 15);
    for (let i = 0; i < headerRow.length; i += 1) {
      if (skipIndices.has(i)) continue;
      const h = headerRow[i];
      if (h === 'sl' || h === 'sn' || h === 's n' || h === 'serial' || h === 'no') continue;
      const hasNumeric = sampleRows.some((r) => {
        const raw = (r[i] || '').trim();
        return raw !== '' && parseNum(raw) !== null;
      });
      if (hasNumeric) return i;
    }
    return -1;
  }
  // No header row: try column 4, then 1, etc.
  const firstCols = rows.slice(0, 10);
  const maxLen = firstCols.reduce((m, r) => Math.max(m, r.length), 0);
  for (let i = maxLen - 1; i >= 0; i -= 1) {
    if (skipIndices.has(i)) continue;
    const hasNumeric = firstCols.some((r) => {
      const raw = (r[i] || '').trim();
      return raw !== '' && parseNum(raw) !== null;
    });
    if (hasNumeric) return i;
  }
  return -1;
}

export async function parseStockUploadFile(
  file: File,
  options?: { targetField?: EditableStockField }
): Promise<StockUploadResult> {
  const rows = await readAllRows(file);
  if (rows.length === 0) {
    throw new Error('ফাইলটি খালি বা পড়া যায়নি।');
  }

  const targetField = options?.targetField;

  const { headerIdx, cols } = detectColumns(rows);
  const startRow = headerIdx >= 0 ? headerIdx + 1 : 0;

  // Build lookup indexes for the 99 catalog products
  const codeCount = new Map<string, number>();
  const codeNoZeroCount = new Map<string, number>();
  const byCodePack = new Map<string, number>();
  const byCodeName = new Map<string, number>();
  const byCode = new Map<string, number>();
  const byCodeNoZero = new Map<string, number>();
  const byName = new Map<string, number>();

  for (const p of DEPOT_STOCK_PRODUCTS) {
    const c = normCode(p.code);
    const cz = normCodeNoZero(p.code);
    const pk = normText(p.packSize);
    const nm = normText(p.name);
    if (c) {
      codeCount.set(c, (codeCount.get(c) || 0) + 1);
      byCode.set(c, p.sl);
      byCodePack.set(`${c}|${pk}`, p.sl);
      if (nm) byCodeName.set(`${c}|${nm}`, p.sl);
    }
    if (cz) {
      codeNoZeroCount.set(cz, (codeNoZeroCount.get(cz) || 0) + 1);
      byCodeNoZero.set(cz, p.sl);
    }
    if (nm) byName.set(nm, p.sl);
  }

  const updates: Record<string, StockUploadPatch> = {};
  const unmatchedNames: string[] = [];
  let totalRowsRead = 0;
  let matchedCount = 0;

  const NUMERIC_FIELDS: Array<keyof DepotStockRowValues> = [
    'valueTpVat',
    'openingStock',
    'factoryToDepot',
    'marketReturns',
    'depotReceived',
    'sales',
    'damageExpiry',
    'depotTransfer',
    'sample',
    'softwareStock',
    'physical',
    'physicalDamageExpiry',
    'physicalOthers',
  ];

  const fieldsToExtract: Array<keyof DepotStockRowValues> = targetField
    ? [targetField]
    : NUMERIC_FIELDS;

  let resolvedTargetColIdx = -1;
  if (targetField) {
    resolvedTargetColIdx =
      cols[targetField] >= 0
        ? cols[targetField]
        : findSingleColumnFallback(rows, headerIdx, cols);
  }

  for (let r = startRow; r < rows.length; r += 1) {
    const row = rows[r];
    if (!row || row.every((c) => !c || !c.trim())) continue;

    const rawName = cols.name >= 0 ? (row[cols.name] || '').trim() : '';
    const rawCode = cols.code >= 0 ? (row[cols.code] || '').trim() : '';
    const rawPack = cols.packSize >= 0 ? (row[cols.packSize] || '').trim() : '';

    // Skip Grand Total / summary rows
    const joinedCheck = `${rawName} ${row[0] || ''}`.toLowerCase();
    if (joinedCheck.includes('grand total') || joinedCheck.trim() === 'total') continue;
    if (!rawName && !rawCode) continue;

    totalRowsRead += 1;

    const cKey = normCode(rawCode);
    const czKey = normCodeNoZero(rawCode);
    const pkKey = normText(rawPack);
    const nKey = normText(rawName);

    let matchedSl: number | undefined;
    if (cKey) {
      if (pkKey && byCodePack.has(`${cKey}|${pkKey}`)) {
        matchedSl = byCodePack.get(`${cKey}|${pkKey}`);
      } else if (nKey && byCodeName.has(`${cKey}|${nKey}`)) {
        matchedSl = byCodeName.get(`${cKey}|${nKey}`);
      } else if (codeCount.get(cKey) === 1) {
        matchedSl = byCode.get(cKey);
      } else if (czKey && codeNoZeroCount.get(czKey) === 1) {
        matchedSl = byCodeNoZero.get(czKey);
      } else if (nKey && (codeCount.get(cKey) || 0) > 1) {
        const candidates = DEPOT_STOCK_PRODUCTS.filter((p) => normCode(p.code) === cKey);
        const hit = candidates.find((p) => {
          const pk = normText(p.packSize);
          return pk && nKey.includes(pk);
        });
        if (hit) matchedSl = hit.sl;
      }
    } else if (cols.code < 0 && nKey && byName.has(nKey)) {
      matchedSl = byName.get(nKey);
    }

    if (matchedSl === undefined) {
      unmatchedNames.push(rawCode ? `${rawName || rawCode} (${rawCode})` : rawName);
      continue;
    }

    const patch: StockUploadPatch = {};
    let hasValue = false;
    for (const field of fieldsToExtract) {
      const idx = targetField ? resolvedTargetColIdx : cols[field];
      if (idx < 0) continue;
      const val = parseNum(row[idx]);
      if (val !== null) {
        patch[field] = val;
        hasValue = true;
      }
    }

    // Never keep negative Factory To Depot — move magnitude to Sample
    if (typeof patch.factoryToDepot === 'number' && patch.factoryToDepot < 0) {
      const absNeg = Math.abs(patch.factoryToDepot);
      patch.factoryToDepot = 0;
      if (!targetField && cols.sample >= 0) {
        patch.sample = (patch.sample ?? 0) + absNeg;
      } else {
        patch.sampleDelta = absNeg;
      }
    }

    if (hasValue) {
      const key = String(matchedSl);
      const prev = updates[key] || {};
      const merged: StockUploadPatch = { ...prev };
      for (const field of fieldsToExtract) {
        const val = patch[field];
        if (typeof val === 'number' && Number.isFinite(val)) {
          merged[field] = (Number(prev[field]) || 0) + val;
        }
      }
      const mergedDelta = (prev.sampleDelta ?? 0) + (patch.sampleDelta ?? 0);
      if (mergedDelta > 0) {
        merged.sampleDelta = mergedDelta;
      }
      updates[key] = merged;
      matchedCount += 1;
    }
  }

  return {
    totalRowsRead,
    matchedCount,
    unmatchedNames,
    updates,
  };
}

export const BIZMOTION_ALL_DEPOT_STOCK_URL =
  'https://albion-rx.bizmotion.app/report-depot-stock/all-depot-stock';

export const BIZMOTION_STOCK_MOVEMENT_URL =
  'https://albion-rx.bizmotion.app/migrated/report-depot-stock/stock-movement-report';

export interface BizMotionRawTable {
  headers: string[];
  dataRows: string[][];
  defaultCodeCol: number;
  defaultNameCol: number;
  defaultPackCol: number;
  defaultQtyCol: number;
  defaultOpeningCol: number;
  defaultInCol: number;
  defaultOutCol: number;
  sourceLabel: string;
}

export interface BizMotionMovementMatch {
  sl: number;
  code: string;
  name: string;
  packSize: string;
  openingQty: number;
  inQty: number;
  outQty: number;
  sourceCode: string;
  sourceName: string;
  hitCount: number;
}

export interface BizMotionMovementParseResult {
  matches: BizMotionMovementMatch[];
  unmatchedRows: Array<{ code: string; name: string; openingQty: number; inQty: number; outQty: number }>;
  totalRowsRead: number;
  duplicateCodes: string[];
  totals: {
    openingQty: number;
    inQty: number;
    outQty: number;
  };
}

export interface BizMotionStockMatch {
  sl: number;
  code: string;
  name: string;
  packSize: string;
  qty: number;
  sourceCode: string;
  sourceName: string;
  hitCount: number;
}

export interface BizMotionParseResult {
  matches: BizMotionStockMatch[];
  unmatchedRows: Array<{ code: string; name: string; qty: number }>;
  totalRowsRead: number;
  duplicateCodes: string[];
  totalQty: number;
}

function buildBizMotionRawTable(rows: string[][], sourceLabel: string): BizMotionRawTable {
  const nonEmptyRows = rows.filter((r) => r && r.some((cell) => String(cell || '').trim() !== ''));
  if (nonEmptyRows.length === 0) {
    throw new Error('কোনো ডাটা পাওয়া যায়নি। Excel/CSV ফাইল অথবা টেবিল কপি করে পেস্ট করুন।');
  }

  const maxCols = nonEmptyRows.reduce((m, r) => Math.max(m, r.length), 0);
  const span = detectHeaderSpan(nonEmptyRows);

  const headers: string[] = [];
  let dataRows: string[][];

  if (span) {
    for (let c = 0; c < maxCols; c += 1) {
      const label = (span.labels[c] || '').trim();
      headers.push(label || `Column ${c + 1}`);
    }
    dataRows = nonEmptyRows.slice(span.headerEndIdx + 1);
  } else {
    for (let c = 0; c < maxCols; c += 1) {
      headers.push(`Column ${c + 1}`);
    }
    dataRows = nonEmptyRows;
  }

  const normHeaders = headers.map(normHeader);

  // Detect product code column
  let defaultCodeCol = normHeaders.findIndex(
    (h) =>
      h === 'product code' ||
      h === 'item code' ||
      h === 'erp code' ||
      h === 'prod code' ||
      h === 'p code' ||
      h === 'material code' ||
      h === 'product id' ||
      h === 'code' ||
      h === 'sku'
  );
  if (defaultCodeCol === -1) {
    defaultCodeCol = normHeaders.findIndex(
      (h) => h.includes('code') && !h.includes('depot') && !h.includes('region') && !h.includes('zone') && !h.includes('area')
    );
  }
  // Fallback: sniff column whose values match our catalog codes (e.g. RXTB01, ASPL001)
  if (defaultCodeCol === -1) {
    const knownCodes = new Set(DEPOT_STOCK_PRODUCTS.map((p) => normCode(p.code)));
    let bestCol = -1;
    let bestHits = 0;
    for (let c = 0; c < maxCols; c += 1) {
      let hits = 0;
      for (const r of dataRows.slice(0, 60)) {
        const val = normCode(String(r[c] || ''));
        if (val && knownCodes.has(val)) hits += 1;
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestCol = c;
      }
    }
    if (bestHits >= 1) defaultCodeCol = bestCol;
  }

  // Detect product name column
  let defaultNameCol = normHeaders.findIndex(
    (h) => h === 'product name' || h === 'product' || h === 'item name' || h === 'name'
  );
  if (defaultNameCol === -1) {
    defaultNameCol = normHeaders.findIndex(
      (h) => h.includes('product') && !h.includes('code') && !h.includes('type') && !h.includes('group')
    );
  }

  // Detect pack size column
  const defaultPackCol = normHeaders.findIndex((h) => h.includes('pack'));

  // Detect "Rangpur Depot Available" column with strict priority
  let defaultQtyCol = normHeaders.findIndex((h) => isRangpurAvailableHeader(h));
  if (defaultQtyCol === -1) {
    defaultQtyCol = normHeaders.findIndex((h) => isRangpurStockFallbackHeader(h));
  }
  if (defaultQtyCol === -1) {
    defaultQtyCol = normHeaders.findIndex((h) => h.includes('software'));
  }
  if (defaultQtyCol === -1) {
    defaultQtyCol = normHeaders.findIndex((h) => h === 'available' || h === 'avail qty' || h === 'available qty');
  }

  // Detect Stock Movement Report columns: Opening Quantity, In Quantity, Out Quantity
  let defaultOpeningCol = normHeaders.findIndex((h) => isOpeningQtyHeader(h));
  if (defaultOpeningCol === -1) {
    defaultOpeningCol = normHeaders.findIndex((h) => h.includes('opening') && !h.includes('value') && !h.includes('amount'));
  }

  let defaultInCol = normHeaders.findIndex((h) => isInQtyHeader(h));
  if (defaultInCol === -1) {
    defaultInCol = normHeaders.findIndex((h) => h.includes('factory') && !h.includes('value'));
  }

  let defaultOutCol = normHeaders.findIndex((h) => isOutQtyHeader(h));
  if (defaultOutCol === -1) {
    defaultOutCol = normHeaders.findIndex((h) => (h === 'sales' || h === 'sale' || h === 'sales qty') && !h.includes('value'));
  }

  return {
    headers,
    dataRows,
    defaultCodeCol,
    defaultNameCol,
    defaultPackCol,
    defaultQtyCol,
    defaultOpeningCol,
    defaultInCol,
    defaultOutCol,
    sourceLabel,
  };
}

export async function extractBizMotionTableFromFile(file: File): Promise<BizMotionRawTable> {
  const rows = await readAllRows(file);
  return buildBizMotionRawTable(rows, file.name);
}

export function extractBizMotionTableFromText(rawText: string): BizMotionRawTable {
  const rows = parseTextToRows(rawText);
  return buildBizMotionRawTable(rows, 'Pasted Table');
}

export function matchBizMotionTableRows(
  table: BizMotionRawTable,
  colOverride?: {
    codeCol?: number;
    qtyCol?: number;
    nameCol?: number;
    packCol?: number;
  }
): BizMotionParseResult {
  const codeCol = colOverride?.codeCol ?? table.defaultCodeCol;
  const qtyCol = colOverride?.qtyCol ?? table.defaultQtyCol;
  const nameCol = colOverride?.nameCol ?? table.defaultNameCol;
  const packCol = colOverride?.packCol ?? table.defaultPackCol;

  const catalogBySl = new Map(DEPOT_STOCK_PRODUCTS.map((p) => [p.sl, p]));
  const codeCount = new Map<string, number>();
  const codeNoZeroCount = new Map<string, number>();
  const byCodePack = new Map<string, number>();
  const byCodeName = new Map<string, number>();
  const byCode = new Map<string, number>();
  const byCodeNoZero = new Map<string, number>();
  const byName = new Map<string, number>();

  for (const p of DEPOT_STOCK_PRODUCTS) {
    const c = normCode(p.code);
    const cz = normCodeNoZero(p.code);
    const pk = normText(p.packSize);
    const nm = normText(p.name);
    if (c) {
      codeCount.set(c, (codeCount.get(c) || 0) + 1);
      byCode.set(c, p.sl);
      byCodePack.set(`${c}|${pk}`, p.sl);
      if (nm) byCodeName.set(`${c}|${nm}`, p.sl);
    }
    if (cz) {
      codeNoZeroCount.set(cz, (codeNoZeroCount.get(cz) || 0) + 1);
      byCodeNoZero.set(cz, p.sl);
    }
    if (nm) byName.set(nm, p.sl);
  }

  const matchedMap = new Map<number, BizMotionStockMatch>();
  const unmatchedRows: Array<{ code: string; name: string; qty: number }> = [];
  let totalRowsRead = 0;

  if (qtyCol < 0 || codeCol < 0) {
    return { matches: [], unmatchedRows: [], totalRowsRead: 0, duplicateCodes: [], totalQty: 0 };
  }

  for (const row of table.dataRows) {
    if (!row || row.every((c) => !String(c || '').trim())) continue;

    const rawCode = codeCol >= 0 ? String(row[codeCol] || '').trim() : '';
    const rawName = nameCol >= 0 ? String(row[nameCol] || '').trim() : '';
    const rawPack = packCol >= 0 ? String(row[packCol] || '').trim() : '';

    // Skip summary / total rows
    const check = `${rawCode} ${rawName} ${row[0] || ''}`.toLowerCase().trim();
    if (
      check.includes('grand total') ||
      check === 'total' ||
      check.startsWith('total ') ||
      check.endsWith(' total')
    ) {
      continue;
    }
    if (!rawCode) continue;

    const qty = parseNum(row[qtyCol]);
    if (qty === null) continue;

    totalRowsRead += 1;

    const cKey = normCode(rawCode);
    const czKey = normCodeNoZero(rawCode);
    const pkKey = normText(rawPack);
    const nKey = normText(rawName);

    // Strict Product Code matching (pack/name only disambiguates duplicate code like AHOL00)
    let matchedSl: number | undefined;
    if (cKey && pkKey && byCodePack.has(`${cKey}|${pkKey}`)) {
      matchedSl = byCodePack.get(`${cKey}|${pkKey}`);
    } else if (cKey && nKey && byCodeName.has(`${cKey}|${nKey}`)) {
      matchedSl = byCodeName.get(`${cKey}|${nKey}`);
    } else if (cKey && codeCount.get(cKey) === 1) {
      matchedSl = byCode.get(cKey);
    } else if (czKey && codeNoZeroCount.get(czKey) === 1) {
      matchedSl = byCodeNoZero.get(czKey);
    } else if (cKey && nKey && codeCount.get(cKey)! > 1) {
      // Disambiguate duplicate code by pack size hint inside product name (e.g. "100" vs "200")
      const candidates = DEPOT_STOCK_PRODUCTS.filter((p) => normCode(p.code) === cKey);
      const hit = candidates.find((p) => {
        const pk = normText(p.packSize);
        return pk && nKey.includes(pk);
      });
      if (hit) matchedSl = hit.sl;
    }

    if (matchedSl === undefined) {
      unmatchedRows.push({ code: rawCode, name: rawName, qty });
      continue;
    }

    const product = catalogBySl.get(matchedSl);
    if (!product) continue;

    const existing = matchedMap.get(matchedSl);
    if (existing) {
      existing.qty = Math.round((existing.qty + qty) * 100) / 100;
      existing.hitCount += 1;
    } else {
      matchedMap.set(matchedSl, {
        sl: product.sl,
        code: product.code,
        name: product.name,
        packSize: product.packSize,
        qty: Math.round(qty * 100) / 100,
        sourceCode: rawCode,
        sourceName: rawName,
        hitCount: 1,
      });
    }
  }

  const matches = Array.from(matchedMap.values()).sort((a, b) => a.sl - b.sl);
  const duplicateCodes = matches.filter((m) => m.hitCount > 1).map((m) => m.code);
  const totalQty = Math.round(matches.reduce((sum, m) => sum + m.qty, 0) * 100) / 100;

  return {
    matches,
    unmatchedRows,
    totalRowsRead,
    duplicateCodes,
    totalQty,
  };
}

export function matchBizMotionMovementRows(
  table: BizMotionRawTable,
  colOverride?: {
    codeCol?: number;
    nameCol?: number;
    packCol?: number;
    openingCol?: number;
    inCol?: number;
    outCol?: number;
  }
): BizMotionMovementParseResult {
  const codeCol = colOverride?.codeCol ?? table.defaultCodeCol;
  const nameCol = colOverride?.nameCol ?? table.defaultNameCol;
  const packCol = colOverride?.packCol ?? table.defaultPackCol;
  const openingCol = colOverride?.openingCol ?? table.defaultOpeningCol;
  const inCol = colOverride?.inCol ?? table.defaultInCol;
  const outCol = colOverride?.outCol ?? table.defaultOutCol;

  const catalogBySl = new Map(DEPOT_STOCK_PRODUCTS.map((p) => [p.sl, p]));
  const codeCount = new Map<string, number>();
  const codeNoZeroCount = new Map<string, number>();
  const byCodePack = new Map<string, number>();
  const byCodeName = new Map<string, number>();
  const byCode = new Map<string, number>();
  const byCodeNoZero = new Map<string, number>();
  const byName = new Map<string, number>();

  for (const p of DEPOT_STOCK_PRODUCTS) {
    const c = normCode(p.code);
    const cz = normCodeNoZero(p.code);
    const pk = normText(p.packSize);
    const nm = normText(p.name);
    if (c) {
      codeCount.set(c, (codeCount.get(c) || 0) + 1);
      byCode.set(c, p.sl);
      byCodePack.set(`${c}|${pk}`, p.sl);
      if (nm) byCodeName.set(`${c}|${nm}`, p.sl);
    }
    if (cz) {
      codeNoZeroCount.set(cz, (codeNoZeroCount.get(cz) || 0) + 1);
      byCodeNoZero.set(cz, p.sl);
    }
    if (nm) byName.set(nm, p.sl);
  }

  const matchedMap = new Map<number, BizMotionMovementMatch>();
  const unmatchedRows: Array<{
    code: string;
    name: string;
    openingQty: number;
    inQty: number;
    outQty: number;
  }> = [];
  let totalRowsRead = 0;

  if ((openingCol < 0 && inCol < 0 && outCol < 0) || codeCol < 0) {
    return {
      matches: [],
      unmatchedRows: [],
      totalRowsRead: 0,
      duplicateCodes: [],
      totals: { openingQty: 0, inQty: 0, outQty: 0 },
    };
  }

  for (const row of table.dataRows) {
    if (!row || row.every((c) => !String(c || '').trim())) continue;

    const rawCode = codeCol >= 0 ? String(row[codeCol] || '').trim() : '';
    const rawName = nameCol >= 0 ? String(row[nameCol] || '').trim() : '';
    const rawPack = packCol >= 0 ? String(row[packCol] || '').trim() : '';

    const check = `${rawCode} ${rawName} ${row[0] || ''}`.toLowerCase().trim();
    if (
      check.includes('grand total') ||
      check === 'total' ||
      check.startsWith('total ') ||
      check.endsWith(' total')
    ) {
      continue;
    }
    if (!rawCode) continue;

    const openingVal = openingCol >= 0 ? parseNum(row[openingCol]) : 0;
    const inVal = inCol >= 0 ? parseNum(row[inCol]) : 0;
    const outVal = outCol >= 0 ? parseNum(row[outCol]) : 0;

    if (openingVal === null && inVal === null && outVal === null) continue;

    const openingQty = openingVal ?? 0;
    const inQty = inVal ?? 0;
    const outQty = outVal ?? 0;

    totalRowsRead += 1;

    const cKey = normCode(rawCode);
    const czKey = normCodeNoZero(rawCode);
    const pkKey = normText(rawPack);
    const nKey = normText(rawName);

    // Strict Product Code matching (pack/name only disambiguates duplicate code like AHOL00)
    let matchedSl: number | undefined;
    if (cKey && pkKey && byCodePack.has(`${cKey}|${pkKey}`)) {
      matchedSl = byCodePack.get(`${cKey}|${pkKey}`);
    } else if (cKey && nKey && byCodeName.has(`${cKey}|${nKey}`)) {
      matchedSl = byCodeName.get(`${cKey}|${nKey}`);
    } else if (cKey && codeCount.get(cKey) === 1) {
      matchedSl = byCode.get(cKey);
    } else if (czKey && codeNoZeroCount.get(czKey) === 1) {
      matchedSl = byCodeNoZero.get(czKey);
    } else if (cKey && nKey && codeCount.get(cKey)! > 1) {
      const candidates = DEPOT_STOCK_PRODUCTS.filter((p) => normCode(p.code) === cKey);
      const hit = candidates.find((p) => {
        const pk = normText(p.packSize);
        return pk && nKey.includes(pk);
      });
      if (hit) matchedSl = hit.sl;
    }

    if (matchedSl === undefined) {
      unmatchedRows.push({ code: rawCode, name: rawName, openingQty, inQty, outQty });
      continue;
    }

    const product = catalogBySl.get(matchedSl);
    if (!product) continue;

    const existing = matchedMap.get(matchedSl);
    if (existing) {
      existing.openingQty = Math.round((existing.openingQty + openingQty) * 100) / 100;
      existing.inQty = Math.round((existing.inQty + inQty) * 100) / 100;
      existing.outQty = Math.round((existing.outQty + outQty) * 100) / 100;
      existing.hitCount += 1;
    } else {
      matchedMap.set(matchedSl, {
        sl: product.sl,
        code: product.code,
        name: product.name,
        packSize: product.packSize,
        openingQty: Math.round(openingQty * 100) / 100,
        inQty: Math.round(inQty * 100) / 100,
        outQty: Math.round(outQty * 100) / 100,
        sourceCode: rawCode,
        sourceName: rawName,
        hitCount: 1,
      });
    }
  }

  const matches = Array.from(matchedMap.values()).sort((a, b) => a.sl - b.sl);
  const duplicateCodes = matches.filter((m) => m.hitCount > 1).map((m) => m.code);
  const totals = matches.reduce(
    (acc, m) => ({
      openingQty: Math.round((acc.openingQty + m.openingQty) * 100) / 100,
      inQty: Math.round((acc.inQty + m.inQty) * 100) / 100,
      outQty: Math.round((acc.outQty + m.outQty) * 100) / 100,
    }),
    { openingQty: 0, inQty: 0, outQty: 0 }
  );

  return {
    matches,
    unmatchedRows,
    totalRowsRead,
    duplicateCodes,
    totals,
  };
}
