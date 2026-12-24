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

async function readAllRows(file: File): Promise<string[][]> {
  const excelRows = await readSpreadsheetRows(file);
  if (excelRows) return excelRows;

  const text = (await file.text()).replace(/^\uFEFF/, '');
  const lines = splitCsvLines(text);
  if (lines.length === 0) return [];
  const delim = detectDelim(lines[0]);
  return lines.map((l) => parseDelimRow(l, delim));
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

  for (let r = 0; r < Math.min(rows.length, 10); r += 1) {
    const row = rows[r].map(normHeader);
    const matchesHeader = row.some(
      (h) =>
        h.includes('product') ||
        h.includes('opening stock') ||
        h.includes('factory to depot') ||
        h === 'sales'
    );
    if (!matchesHeader) continue;

    const cols: ColMap = { ...empty };
    let seenDamage = 0;

    row.forEach((h, i) => {
      if (!h) return;
      if (cols.code === -1 && (h.includes('product code') || h === 'code' || h === 'item code')) {
        cols.code = i;
      } else if (cols.name === -1 && (h === 'product' || h.includes('product name') || h.includes('item name'))) {
        cols.name = i;
      } else if (cols.packSize === -1 && h.includes('pack')) {
        cols.packSize = i;
      } else if (cols.valueTpVat === -1 && (h.includes('value') || h.includes('tp vat'))) {
        cols.valueTpVat = i;
      } else if (cols.openingStock === -1 && h.includes('opening')) {
        cols.openingStock = i;
      } else if (cols.factoryToDepot === -1 && h.includes('factory')) {
        cols.factoryToDepot = i;
      } else if (cols.marketReturns === -1 && (h.includes('market return') || h === 'returns' || h === 'return')) {
        cols.marketReturns = i;
      } else if (cols.depotReceived === -1 && h.includes('depot received')) {
        cols.depotReceived = i;
      } else if (cols.sales === -1 && (h === 'sales' || h === 'sale')) {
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

    return { headerIdx: r, cols };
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
  const byCodePack = new Map<string, number>();
  const byCode = new Map<string, number>();
  const byName = new Map<string, number>();

  for (const p of DEPOT_STOCK_PRODUCTS) {
    const c = normText(p.code);
    const pk = normText(p.packSize);
    const nm = normText(p.name);
    if (c) {
      codeCount.set(c, (codeCount.get(c) || 0) + 1);
      byCode.set(c, p.sl);
      byCodePack.set(`${c}|${pk}`, p.sl);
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

    const cKey = normText(rawCode);
    const pkKey = normText(rawPack);
    const nKey = normText(rawName);

    let matchedSl: number | undefined;
    if (cKey && pkKey && byCodePack.has(`${cKey}|${pkKey}`)) {
      matchedSl = byCodePack.get(`${cKey}|${pkKey}`);
    } else if (nKey && byName.has(nKey)) {
      matchedSl = byName.get(nKey);
    } else if (cKey && codeCount.get(cKey) === 1) {
      matchedSl = byCode.get(cKey);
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
