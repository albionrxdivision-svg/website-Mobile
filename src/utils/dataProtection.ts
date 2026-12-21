import { DepotAppState } from '../types/depot';

const ADJ_PREFIX = 'rangpur_depot_sheet_adj_v1:';

/**
 * Safely merges incoming cloud/hydration records with existing local records
 * so that NO existing record is ever silently auto-deleted by empty snapshots,
 * offline caches, failed writes, or mismatched accounts.
 *
 * Only IDs explicitly confirmed for deletion by the user are removed.
 */
export function mergeCloudListPreservingLocal<T extends { id: string }>(
  prevItems: T[],
  incomingItems: T[],
  explicitlyDeletedIds: Set<string>,
  mergeMatch?: (localItem: T, incomingItem: T) => T,
  findLocalMatch?: (prevById: Map<string, T>, incomingItem: T) => T | undefined
): T[] {
  const prevById = new Map<string, T>();
  for (const item of prevItems) {
    if (item && item.id) {
      prevById.set(item.id, item);
    }
  }

  // Guard against empty cloud snapshot accidentally wiping populated local state
  if (incomingItems.length === 0 && prevItems.length > 0) {
    return prevItems.filter((item) => !explicitlyDeletedIds.has(item.id));
  }

  const seenIds = new Set<string>();
  const result: T[] = [];

  for (const incoming of incomingItems) {
    if (!incoming || !incoming.id) continue;
    if (explicitlyDeletedIds.has(incoming.id)) continue;
    if (seenIds.has(incoming.id)) continue;
    seenIds.add(incoming.id);

    const localMatch = findLocalMatch
      ? findLocalMatch(prevById, incoming)
      : prevById.get(incoming.id);
    if (localMatch && mergeMatch) {
      result.push(mergeMatch(localMatch, incoming));
    } else {
      result.push(incoming);
    }
  }

  // Preserve any local record missing from the incoming snapshot unless explicitly deleted
  for (const local of prevItems) {
    if (!local || !local.id) continue;
    if (seenIds.has(local.id)) continue;
    if (explicitlyDeletedIds.has(local.id)) continue;
    seenIds.add(local.id);
    result.push(local);
  }

  return result;
}

export function shouldClearDirtySyncFlag(failedCount: number): boolean {
  return failedCount === 0;
}

export function backupCorruptRawState(backupKey: string, raw: string): void {
  if (!raw || typeof localStorage === 'undefined') return;
  try {
    const existing = localStorage.getItem(backupKey);
    if (!existing) {
      localStorage.setItem(backupKey, raw);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function savePreResetSnapshot(backupKey: string, state: DepotAppState): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    const sheetAdjustments: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(ADJ_PREFIX)) {
        const val = localStorage.getItem(key);
        if (typeof val === 'string') {
          sheetAdjustments[key] = val;
        }
      }
    }
    const snapshot = {
      ...state,
      savedAtMs: Date.now(),
      sheetAdjustments,
    };
    localStorage.setItem(backupKey, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}
