import { DEPOT_STOCK_PRODUCTS } from '../data/depotStockCatalog';

export const MPO_RETURNS_STORAGE_KEY = 'rangpur_depot_mpo_returns_v1';
export const MPO_RETURN_SYNC_SNAP_KEY = 'rangpur_depot_mpo_return_sync_snap_v1';
export const MPO_RETURNS_UPDATED_EVENT = 'rangpur-depot-mpo-returns-updated';

interface MinimalMpoReturnRecord {
  yearMonth?: string;
  depot?: string;
  productCode?: string;
  productName?: string;
  qty?: number;
}

type MonthProductQtyMap = Record<string, number>;
type SyncSnapshotStore = Record<string, MonthProductQtyMap>;

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function normText(value: string | undefined | null): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normCompact(value: string | undefined | null): string {
  return normText(value).replace(/[^a-z0-9]/g, '');
}

const PRODUCT_BY_CODE = new Map<string, string>();
const PRODUCT_BY_NAME = new Map<string, string>();
const PRODUCT_BY_COMPACT_NAME = new Map<string, string>();

for (const product of DEPOT_STOCK_PRODUCTS) {
  const slKey = String(product.sl);
  const codeKey = normText(product.code);
  const nameKey = normText(product.name);
  const compactNameKey = normCompact(product.name);
  if (codeKey && !PRODUCT_BY_CODE.has(codeKey)) {
    PRODUCT_BY_CODE.set(codeKey, slKey);
  }
  if (nameKey && !PRODUCT_BY_NAME.has(nameKey)) {
    PRODUCT_BY_NAME.set(nameKey, slKey);
  }
  if (compactNameKey && !PRODUCT_BY_COMPACT_NAME.has(compactNameKey)) {
    PRODUCT_BY_COMPACT_NAME.set(compactNameKey, slKey);
  }
}

export function findDepotStockProductSl(
  productCode?: string,
  productName?: string
): string | null {
  const codeKey = normText(productCode);
  if (codeKey) {
    const byCode = PRODUCT_BY_CODE.get(codeKey);
    if (byCode) return byCode;
  }

  const nameKey = normText(productName);
  if (nameKey) {
    const byName = PRODUCT_BY_NAME.get(nameKey);
    if (byName) return byName;

    const compactKey = normCompact(productName);
    if (compactKey) {
      const byCompact = PRODUCT_BY_COMPACT_NAME.get(compactKey);
      if (byCompact) return byCompact;
    }
  }

  return null;
}

export function getMpoReturnQtyByProductForMonth(yearMonth: string): MonthProductQtyMap {
  if (typeof window === 'undefined' || !yearMonth) return {};
  try {
    const raw = window.localStorage.getItem(MPO_RETURNS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return {};

    const totals: MonthProductQtyMap = {};
    for (const item of parsed as MinimalMpoReturnRecord[]) {
      if (!item || item.yearMonth !== yearMonth) continue;
      const qty = Number(item.qty);
      if (!Number.isFinite(qty) || qty === 0) continue;
      const slKey = findDepotStockProductSl(item.productCode, item.productName);
      if (!slKey) continue;
      totals[slKey] = round2((totals[slKey] || 0) + qty);
    }
    return totals;
  } catch {
    return {};
  }
}

function getSnapKey(monthKey: string, depot: string): string {
  return `${monthKey}:${depot}`;
}

export function readMpoReturnSyncSnapshot(monthKey: string, depot = 'Rangpur'): MonthProductQtyMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(MPO_RETURN_SYNC_SNAP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as SyncSnapshotStore;
    if (!parsed || typeof parsed !== 'object') return {};
    const entry = parsed[getSnapKey(monthKey, depot)];
    return entry && typeof entry === 'object' ? { ...entry } : {};
  } catch {
    return {};
  }
}

export function writeMpoReturnSyncSnapshot(
  monthKey: string,
  depot: string,
  map: MonthProductQtyMap
): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(MPO_RETURN_SYNC_SNAP_KEY);
    let store: SyncSnapshotStore = {};
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        store = parsed as SyncSnapshotStore;
      }
    }
    const snapKey = getSnapKey(monthKey, depot);
    const clean: MonthProductQtyMap = {};
    for (const [k, v] of Object.entries(map)) {
      const n = round2(Number(v) || 0);
      if (n !== 0) clean[k] = n;
    }
    if (Object.keys(clean).length > 0) {
      store[snapKey] = clean;
    } else {
      delete store[snapKey];
    }
    window.localStorage.setItem(MPO_RETURN_SYNC_SNAP_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Call after an Admin reset of Market Returns Monthly or Closing Stock Monthly
 * so the reset state stays at 0 until future MPO return edits occur.
 */
export function markMpoReturnSnapshotAsSynced(monthKey: string, depot = 'Rangpur'): void {
  const currentMap = getMpoReturnQtyByProductForMonth(monthKey);
  writeMpoReturnSyncSnapshot(monthKey, depot, currentMap);
}

/**
 * Computes per-product deltas since the last sync for `monthKey`.
 * Returns null if nothing changed.
 */
export function computeMpoReturnMarketDeltas(
  monthKey: string,
  depot = 'Rangpur'
): { deltas: MonthProductQtyMap; nextSnapshot: MonthProductQtyMap } | null {
  const nextSnapshot = getMpoReturnQtyByProductForMonth(monthKey);
  const prevSnapshot = readMpoReturnSyncSnapshot(monthKey, depot);

  const keys = new Set<string>([...Object.keys(prevSnapshot), ...Object.keys(nextSnapshot)]);
  const deltas: MonthProductQtyMap = {};
  let hasDelta = false;

  for (const slKey of keys) {
    const delta = round2((nextSnapshot[slKey] || 0) - (prevSnapshot[slKey] || 0));
    if (delta !== 0) {
      deltas[slKey] = delta;
      hasDelta = true;
    }
  }

  if (!hasDelta) return null;
  return { deltas, nextSnapshot };
}
