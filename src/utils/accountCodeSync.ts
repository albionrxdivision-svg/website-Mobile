import { Member } from '../types/depot';

export const SALARY_STORAGE_KEY_SHARED = 'rangpur_depot_salary_records_v1';
export const TADA_STORAGE_KEY_SHARED = 'rangpur_depot_tada_records_v1';
export const INCENTIVE_STORAGE_KEY_SHARED = 'rangpur_depot_incentive_records_v1';

export const ACCOUNT_CODES_UPDATED_EVENT = 'rangpur_depot_account_codes_updated';
const SALARY_RECORDS_UPDATED_EVENT_NAME = 'rangpur_depot_salary_records_updated';

interface CodeNameRecord {
  id: string;
  code: string;
  name: string;
}

function readStore<T>(key: string): T[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeStore<T>(key: string, items: T[]): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export function normalizeCodeValue(raw: string | undefined): string {
  return (raw || '').trim().replace(/\s+/g, '');
}

/**
 * Strips honorifics, trailing area suffixes, parenthesized roles/codes, and punctuation
 * so names like "Mr. Nikhil Chandra Dey", "Md. Aynul Islam, Nilphamari", or
 * "Mahbubul Islam (Sr.AM) Kishoreganj" reliably match Member List entries.
 */
export function normalizeEmployeeNameForMatch(raw: string | undefined): string {
  let s = (raw || '').toLowerCase();
  // Remove text before comma? No, remove everything after the first comma (e.g. ", Nilphamari")
  const commaIdx = s.indexOf(',');
  if (commaIdx > 2) {
    s = s.slice(0, commaIdx);
  }
  // Remove parenthesized chunks like "(Sr.AM)" or "(1363)" and anything trailing after role tags
  s = s.replace(/\([^)]*\)/g, ' ');
  s = s.replace(/\b(?:sr\.?\s*am|sr\.?\s*mpo|mpo|asm|rsm|rsc|am|dic|da)\b.*$/g, ' ');
  // Normalize honorific prefixes and duplicate "md. md."
  s = s.replace(/[^a-z0-9\s]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:(?:mr|mrs|ms|md|mohammad|mohammed|muhammad|muhammed)\s+)+/g, '');
  // Strip trailing region/area words accidentally stuck after name without comma
  s = s.replace(/\b(?:sundarganj|kishoreg[ao]nj|nilphamari|rangpur|gaibandh?a|dinajpur|dhaka|kurigram|lalmonirhat|thakurgaon|sherpur|jamalpur|tangail|bogura|bogra)\b.*$/g, '');
  return s.replace(/\s+/g, ' ').trim();
}

export function matchMemberByCodeOrName(
  members: Member[],
  rawCode: string | undefined,
  rawName: string | undefined
): Member | undefined {
  const codeKey = normalizeCodeValue(rawCode).toLowerCase();
  if (codeKey) {
    const byCode = members.find((m) => normalizeCodeValue(m.code).toLowerCase() === codeKey);
    if (byCode) return byCode;
  }

  const rawNameKey = (rawName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (rawNameKey) {
    const exact = members.find(
      (m) => (m.name || '').trim().toLowerCase().replace(/\s+/g, ' ') === rawNameKey
    );
    if (exact) return exact;
  }

  const normTarget = normalizeEmployeeNameForMatch(rawName);
  if (!normTarget || normTarget.length < 4) return undefined;

  // Exact normalized match
  const normMatches = members.filter(
    (m) => normalizeEmployeeNameForMatch(m.name) === normTarget
  );
  if (normMatches.length === 1) return normMatches[0];

  // Safe multi-word exact prefix check only if unambiguous
  if (normTarget.split(' ').length >= 2) {
    const subMatches = members.filter((m) => {
      const mNorm = normalizeEmployeeNameForMatch(m.name);
      if (!mNorm || mNorm.split(' ').length < 2 || mNorm.length < 7) return false;
      return (
        (mNorm.startsWith(`${normTarget} `) || normTarget.startsWith(`${mNorm} `)) &&
        Math.min(mNorm.length, normTarget.length) >= 8
      );
    });
    if (subMatches.length === 1) return subMatches[0];
  }

  return undefined;
}

export function buildKnownCodeMapFromSheets(): Map<string, string> {
  const map = new Map<string, string>();
  const stores = [
    SALARY_STORAGE_KEY_SHARED,
    TADA_STORAGE_KEY_SHARED,
    INCENTIVE_STORAGE_KEY_SHARED,
  ];
  for (const key of stores) {
    const items = readStore<CodeNameRecord>(key);
    for (const item of items) {
      const code = normalizeCodeValue(item.code);
      if (!code) continue;
      const normName = normalizeEmployeeNameForMatch(item.name);
      if (normName && normName.length >= 4 && !map.has(normName)) {
        map.set(normName, code);
      }
    }
  }
  return map;
}

export function lookupKnownCode(
  members: Member[],
  rawCode: string | undefined,
  rawName: string | undefined,
  sheetCodeMap?: Map<string, string>
): string {
  const currentCode = normalizeCodeValue(rawCode);
  if (currentCode) return currentCode;
  const matchedMember = matchMemberByCodeOrName(members, rawCode, rawName);
  const memberCode = normalizeCodeValue(matchedMember?.code);
  if (memberCode) return memberCode;
  if (sheetCodeMap && rawName) {
    const normName = normalizeEmployeeNameForMatch(rawName);
    const fromSheets = normName ? sheetCodeMap.get(normName) : '';
    if (fromSheets) return fromSheets;
  }
  return '';
}

function dispatchAccountCodeEvents(salaryChanged: boolean): void {
  if (typeof window === 'undefined') return;
  if (salaryChanged) {
    window.dispatchEvent(new CustomEvent(SALARY_RECORDS_UPDATED_EVENT_NAME));
  }
  window.dispatchEvent(new CustomEvent(ACCOUNT_CODES_UPDATED_EVENT));
}

export interface SyncCodesResult {
  salaryUpdated: number;
  tadaUpdated: number;
  incentiveUpdated: number;
  totalUpdated: number;
}

/**
 * Syncs employee codes across Salary, TA/DA, and Incentive localStorage stores.
 * Fills blank codes from Member List first, then from matching names in sibling sheets,
 * while preserving explicit existing codes so same-named employees never collide.
 */
export function syncAllAccountCodes(
  members: Member[],
  opts: { crossFillMissing?: boolean; overwriteFromMembers?: boolean } = {}
): SyncCodesResult {
  const crossFillMissing = opts.crossFillMissing !== false;

  const sheetCodeMap = crossFillMissing ? buildKnownCodeMapFromSheets() : new Map<string, string>();

  const syncStore = (key: string): number => {
    const items = readStore<CodeNameRecord>(key);
    if (items.length === 0) return 0;
    let updated = 0;

    const next = items.map((item) => {
      const currentCode = normalizeCodeValue(item.code);
      if (currentCode) return item;

      const matched = matchMemberByCodeOrName(members, '', item.name);
      const memberCode = normalizeCodeValue(matched?.code);
      let targetCode = memberCode;
      if (!targetCode && crossFillMissing) {
        const normName = normalizeEmployeeNameForMatch(item.name);
        targetCode = normName ? sheetCodeMap.get(normName) || '' : '';
      }

      if (targetCode) {
        updated += 1;
        return { ...item, code: targetCode };
      }
      return item;
    });

    if (updated > 0) {
      writeStore(key, next);
    }
    return updated;
  };

  const salaryUpdated = syncStore(SALARY_STORAGE_KEY_SHARED);
  const tadaUpdated = syncStore(TADA_STORAGE_KEY_SHARED);
  const incentiveUpdated = syncStore(INCENTIVE_STORAGE_KEY_SHARED);
  const totalUpdated = salaryUpdated + tadaUpdated + incentiveUpdated;

  if (totalUpdated > 0) {
    dispatchAccountCodeEvents(salaryUpdated > 0);
  }

  return { salaryUpdated, tadaUpdated, incentiveUpdated, totalUpdated };
}

/**
 * Cascades a Member code change from the Member List into Salary, TA/DA, and Incentive.
 */
export function cascadeMemberCodeChange(
  oldCode: string | undefined,
  memberName: string | undefined,
  newCode: string
): SyncCodesResult {
  const cleanNew = normalizeCodeValue(newCode);
  const oldLower = normalizeCodeValue(oldCode).toLowerCase();
  const normTarget = normalizeEmployeeNameForMatch(memberName);
  if (!cleanNew && !oldLower && !normTarget) {
    return { salaryUpdated: 0, tadaUpdated: 0, incentiveUpdated: 0, totalUpdated: 0 };
  }

  const patchStore = (key: string): number => {
    const items = readStore<CodeNameRecord>(key);
    if (items.length === 0) return 0;
    let updated = 0;

    const next = items.map((item) => {
      const itemCodeLower = normalizeCodeValue(item.code).toLowerCase();
      const itemNormName = normalizeEmployeeNameForMatch(item.name);
      const codeMatches = Boolean(oldLower && itemCodeLower === oldLower);
      const nameMatchesWithoutConflict = Boolean(
        normTarget &&
          itemNormName === normTarget &&
          (!itemCodeLower || itemCodeLower === oldLower)
      );

      if ((codeMatches || nameMatchesWithoutConflict) && item.code !== cleanNew) {
        updated += 1;
        return { ...item, code: cleanNew };
      }
      return item;
    });

    if (updated > 0) {
      writeStore(key, next);
    }
    return updated;
  };

  const salaryUpdated = patchStore(SALARY_STORAGE_KEY_SHARED);
  const tadaUpdated = patchStore(TADA_STORAGE_KEY_SHARED);
  const incentiveUpdated = patchStore(INCENTIVE_STORAGE_KEY_SHARED);
  const totalUpdated = salaryUpdated + tadaUpdated + incentiveUpdated;

  if (totalUpdated > 0) {
    dispatchAccountCodeEvents(salaryUpdated > 0);
  }

  return { salaryUpdated, tadaUpdated, incentiveUpdated, totalUpdated };
}

/**
 * Updates an employee's code inline for a specific record and optionally propagates
 * that code to all matching rows across Salary, TA/DA, and Incentive.
 */
export function updateRecordCodeAcrossSheets(
  sourceStoreKey: string,
  recordId: string,
  employeeName: string,
  oldCode: string,
  newCode: string
): SyncCodesResult {
  const cleanNew = normalizeCodeValue(newCode);
  const normName = normalizeEmployeeNameForMatch(employeeName);
  const oldLower = normalizeCodeValue(oldCode).toLowerCase();

  const updateStore = (key: string, isSource: boolean): number => {
    const items = readStore<CodeNameRecord>(key);
    if (items.length === 0) return 0;
    let updated = 0;

    const next = items.map((item) => {
      if (isSource && item.id === recordId) {
        if (item.code !== cleanNew) {
          updated += 1;
          return { ...item, code: cleanNew };
        }
        return item;
      }

      if (!cleanNew) return item;
      const itemNorm = normalizeEmployeeNameForMatch(item.name);
      const itemCodeLower = normalizeCodeValue(item.code).toLowerCase();

      const sameName = Boolean(normName && normName.length >= 4 && itemNorm === normName);
      if (sameName && (!itemCodeLower || (oldLower && itemCodeLower === oldLower)) && item.code !== cleanNew) {
        updated += 1;
        return { ...item, code: cleanNew };
      }
      return item;
    });

    if (updated > 0) {
      writeStore(key, next);
    }
    return updated;
  };

  const salaryUpdated = updateStore(
    SALARY_STORAGE_KEY_SHARED,
    sourceStoreKey === SALARY_STORAGE_KEY_SHARED
  );
  const tadaUpdated = updateStore(
    TADA_STORAGE_KEY_SHARED,
    sourceStoreKey === TADA_STORAGE_KEY_SHARED
  );
  const incentiveUpdated = updateStore(
    INCENTIVE_STORAGE_KEY_SHARED,
    sourceStoreKey === INCENTIVE_STORAGE_KEY_SHARED
  );
  const totalUpdated = salaryUpdated + tadaUpdated + incentiveUpdated;

  if (totalUpdated > 0) {
    dispatchAccountCodeEvents(salaryUpdated > 0);
  }

  return { salaryUpdated, tadaUpdated, incentiveUpdated, totalUpdated };
}
