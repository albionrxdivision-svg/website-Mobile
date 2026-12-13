import {
  ALL_BANKS,
  MOBILE_BANKING_OPTIONS,
  WEBSITE_BASE_URL,
} from '../data/bankDirectory';
import {
  AccountChannelTotal,
  AccountsBreakdownSummary,
  AccountType,
  AccountTypeSummary,
  AreaManagerRoleFilter,
  AsmNameScope,
  DaAreaCommissionSummary,
  DaMpoCommissionRow,
  DayWiseDepositSummary,
  DepotNetSummary,
  GroupedReportRow,
  HisabTransaction,
  Member,
  MemberSalesDuesSummary,
  MemberTakaJoma,
  MonthlySalesRecord,
  ReportScope,
  ReportTotals,
} from '../types/depot';

const MPO_RE = /\b(m\.?p\.?o|sr\.?\s*mpo|senior\s*mpo|medical\s*promotion)\b/i;
const AM_RE = /\b(a\.?m|sr\.?\s*am|area\s*manager)\b/i;
const ASM_RE = /\b(a\.?s\.?m|sr\.?\s*asm|assistant\s*sales\s*manager|area\s*sales\s*manager)\b/i;
const RSC_RE = /\b(r\.?s\.?c|sr\.?\s*rsc|regional\s*sales\s*coordinator|sales\s*coordinator)\b/i;
const RM_RE = /\b(r\.?m|r\.?s\.?m|z\.?m|sr\.?\s*rsm|region\s*manager|regional\s*manager|regional\s*sales\s*manager|zonal\s*manager)\b/i;
const DA_RE = /\b(d\.?a|delivery\s*(?:man|assistant)|deliveryman)\b/i;

export type MemberRoleTier = 'RSM' | 'RSC' | 'ASM' | 'AM' | 'MPO' | 'DA' | 'OTHER';

export interface RoleRowStyle {
  tier: MemberRoleTier;
  trClass: string;
  firstCellBorderClass: string;
  badgeClass: string;
  canvasFillHex: string;
  canvasAccentHex: string;
  canvasTextHex: string;
}

export function normalizeText(raw: string | undefined | null): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ');
}

export function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function currentYearMonth(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function shiftYearMonth(ym: string, delta: number): string {
  const parts = String(ym || currentYearMonth()).split('-');
  const y = Number.parseInt(parts[0] || '', 10) || new Date().getFullYear();
  const m = Number.parseInt(parts[1] || '', 10) || new Date().getMonth() + 1;
  const date = new Date(y, m - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function formatDisplayMonth(ym: string): string {
  if (!ym) return 'All Time';
  const [yStr, mStr] = ym.split('-');
  const y = Number.parseInt(yStr || '', 10);
  const m = Number.parseInt(mStr || '', 10);
  if (!y || !m) return ym;
  const date = new Date(y, m - 1, 1);
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

export function formatDisplayDate(iso: string): string {
  const clean = String(iso || '').trim();
  if (!clean) return '-';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(clean);
  if (!match) return clean;
  const d = new Date(
    Number.parseInt(match[1], 10),
    Number.parseInt(match[2], 10) - 1,
    Number.parseInt(match[3], 10)
  );
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatTaka(amount: number): string {
  const n = Number(amount);
  const safe = Number.isFinite(n) ? n : 0;
  return `৳${safe.toLocaleString('en-IN', {
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function getPublicWebsiteBaseUrl(): string {
  const envUrl =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_PUBLIC_SITE_URL === 'string'
      ? import.meta.env.VITE_PUBLIC_SITE_URL.trim()
      : '';
  return envUrl || WEBSITE_BASE_URL;
}

export function getLiveWebsiteBaseUrl(): string {
  if (
    typeof window !== 'undefined' &&
    window.location.hostname &&
    window.location.hostname !== 'appassets.local' &&
    !(window.location.hostname === 'localhost' && !window.location.port) &&
    window.location.protocol.startsWith('http')
  ) {
    const pathname = window.location.pathname || '/';
    return `${window.location.origin}${pathname}`;
  }
  return getPublicWebsiteBaseUrl();
}

export function buildWebsiteMemberUrl(memberCode?: string): string {
  const clean = String(memberCode || '').trim();
  const base = getLiveWebsiteBaseUrl();
  if (!clean) return base;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}member=${encodeURIComponent(clean)}`;
}

export function buildApkDownloadUrl(customBaseUrl?: string): string {
  const rawBase = (customBaseUrl || '').trim() || getLiveWebsiteBaseUrl();
  try {
    const cleanBase = rawBase.replace(/index\.html$/i, '');
    const normalized = cleanBase.endsWith('/') ? cleanBase : `${cleanBase}/`;
    return new URL('download/RangpurDepot.apk', normalized).toString();
  } catch {
    return `${rawBase.replace(/\/+$/, '')}/download/RangpurDepot.apk`;
  }
}

export function isMpoDesignation(designation: string | undefined): boolean {
  const normalized = normalizeText(designation);
  if (!normalized) return false;
  return MPO_RE.test(normalized) || normalized.toLowerCase().includes('mpo');
}

export function isAsmDesignation(designation: string | undefined): boolean {
  const normalized = normalizeText(designation);
  if (!normalized) return false;
  const lower = normalized.toLowerCase();
  return (
    ASM_RE.test(normalized) ||
    lower === 'asm' ||
    lower.includes('asm') ||
    lower.includes('area sales manager') ||
    lower.includes('assistant sales manager')
  );
}

export function isRscDesignation(designation: string | undefined): boolean {
  const normalized = normalizeText(designation);
  if (!normalized) return false;
  const lower = normalized.toLowerCase();
  return (
    RSC_RE.test(normalized) ||
    lower === 'rsc' ||
    lower.includes('rsc') ||
    lower.includes('coordinator')
  );
}

export function isAmDesignation(designation: string | undefined): boolean {
  const normalized = normalizeText(designation);
  if (!normalized || isAsmDesignation(normalized)) return false;
  const lower = normalized.toLowerCase();
  return AM_RE.test(normalized) || lower === 'am' || lower.includes('area manager');
}

export function isRsmDesignation(designation: string | undefined): boolean {
  const normalized = normalizeText(designation);
  if (!normalized || isRscDesignation(normalized)) return false;
  const lower = normalized.toLowerCase();
  return (
    RM_RE.test(normalized) ||
    lower === 'rm' ||
    lower === 'rsm' ||
    lower === 'zm' ||
    lower.includes('region manager') ||
    lower.includes('regional manager') ||
    lower.includes('regional sales manager') ||
    lower.includes('zonal manager')
  );
}

export function isDepotLeaderDesignation(designation: string | undefined): boolean {
  return (
    isAsmDesignation(designation) ||
    isRscDesignation(designation) ||
    isRsmDesignation(designation)
  );
}

export function isDaDesignation(designation: string | undefined): boolean {
  const normalized = normalizeText(
    String(designation || '')
      .replaceAll('_', ' ')
      .replaceAll('-', ' ')
  );
  if (!normalized) return false;
  const lower = normalized.toLowerCase();
  return (
    DA_RE.test(normalized) ||
    lower === 'da' ||
    lower === 'd.a' ||
    lower === 'delivery man' ||
    lower === 'deliveryman' ||
    lower === 'delivery assistant'
  );
}

export function getMemberRoleTier(designation: string | undefined): MemberRoleTier {
  if (isDaDesignation(designation)) return 'DA';
  if (isRscDesignation(designation)) return 'RSC';
  if (isAsmDesignation(designation)) return 'ASM';
  if (isRsmDesignation(designation)) return 'RSM';
  if (isAmDesignation(designation)) return 'AM';
  if (isMpoDesignation(designation)) return 'MPO';
  return 'OTHER';
}

export function getRoleRowStyle(designation: string | undefined): RoleRowStyle {
  const tier = getMemberRoleTier(designation);
  switch (tier) {
    case 'AM':
      return {
        tier,
        trClass: 'bg-[#4A2F08] hover:bg-[#5E3C0B]',
        firstCellBorderClass: 'border-l-[6px] border-l-amber-400',
        badgeClass: 'bg-amber-400 text-[#1F1202] border border-amber-300 font-bold',
        canvasFillHex: '#4A2F08',
        canvasAccentHex: '#FBBF24',
        canvasTextHex: '#FDE68A',
      };
    case 'ASM':
      return {
        tier,
        trClass: 'bg-[#331B5E] hover:bg-[#412377]',
        firstCellBorderClass: 'border-l-[6px] border-l-violet-400',
        badgeClass: 'bg-violet-400 text-[#16082E] border border-violet-300 font-bold',
        canvasFillHex: '#331B5E',
        canvasAccentHex: '#A78BFA',
        canvasTextHex: '#E9D5FF',
      };
    case 'RSC':
      return {
        tier,
        trClass: 'bg-[#0B4354] hover:bg-[#0F556B]',
        firstCellBorderClass: 'border-l-[6px] border-l-cyan-400',
        badgeClass: 'bg-cyan-400 text-[#041E27] border border-cyan-300 font-bold',
        canvasFillHex: '#0B4354',
        canvasAccentHex: '#22D3EE',
        canvasTextHex: '#A5F3FC',
      };
    case 'RSM':
      return {
        tier,
        trClass: 'bg-[#54162C] hover:bg-[#6B1D38]',
        firstCellBorderClass: 'border-l-[6px] border-l-rose-400',
        badgeClass: 'bg-rose-400 text-[#290512] border border-rose-300 font-bold',
        canvasFillHex: '#54162C',
        canvasAccentHex: '#FB7185',
        canvasTextHex: '#FECDD3',
      };
    default:
      return {
        tier,
        trClass: 'odd:bg-[#091322] even:bg-[#0D1A2E] hover:bg-[#142847]',
        firstCellBorderClass: '',
        badgeClass: 'text-[#D4E2F4]',
        canvasFillHex: '#091322',
        canvasAccentHex: '',
        canvasTextHex: '#D4E2F4',
      };
  }
}

export function isDistributionMember(member: Member): boolean {
  if ((member.memberCategory || '').toLowerCase() === 'distribution') return true;
  const desig = normalizeText(member.designation).toLowerCase();
  return (
    isDaDesignation(desig) ||
    desig.includes('dic') ||
    desig.includes('driver') ||
    desig.includes('store officer') ||
    desig.includes('packer')
  );
}

function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function compareTextBlanksLast(aRaw: string, bRaw: string): number {
  const a = normalizeText(aRaw);
  const b = normalizeText(bRaw);
  const blankDiff = Number(a.length === 0) - Number(b.length === 0);
  if (blankDiff !== 0) return blankDiff;
  return naturalCompare(a, b);
}

function teamSectionRank(designation: string): number {
  return isAsmDesignation(designation) ||
    isRscDesignation(designation) ||
    isRsmDesignation(designation)
    ? 1
    : 0;
}

function areaRoleRank(designation: string): number {
  if (isMpoDesignation(designation)) return 0;
  if (isAmDesignation(designation)) return 2;
  return 1;
}

function depotBottomRoleRank(designation: string): number {
  if (isAsmDesignation(designation)) return 0;
  if (isRscDesignation(designation)) return 1;
  if (isRsmDesignation(designation)) return 2;
  return 3;
}

export function compareByTeamHierarchyFields(
  a: { designation: string; area: string; depot: string; name: string; code: string },
  b: { designation: string; area: string; depot: string; name: string; code: string }
): number {
  const secA = teamSectionRank(a.designation);
  const secB = teamSectionRank(b.designation);
  if (secA !== secB) return secA - secB;

  if (secA === 0) {
    const depotDiff = compareTextBlanksLast(a.depot, b.depot);
    if (depotDiff !== 0) return depotDiff;
    const areaDiff = compareTextBlanksLast(a.area, b.area);
    if (areaDiff !== 0) return areaDiff;
    const roleDiff = areaRoleRank(a.designation) - areaRoleRank(b.designation);
    if (roleDiff !== 0) return roleDiff;
  } else {
    const depotDiff = compareTextBlanksLast(a.depot, b.depot);
    if (depotDiff !== 0) return depotDiff;
    const roleDiff = depotBottomRoleRank(a.designation) - depotBottomRoleRank(b.designation);
    if (roleDiff !== 0) return roleDiff;
  }

  const nameA = normalizeText(a.name);
  const nameB = normalizeText(b.name);
  if (nameA.toLowerCase() !== nameB.toLowerCase()) return naturalCompare(nameA, nameB);
  return naturalCompare(String(a.code || '').trim(), String(b.code || '').trim());
}

export function sortTeamByHierarchy<T>(
  items: T[],
  getFields: (item: T) => {
    designation: string;
    area: string;
    depot: string;
    name: string;
    code: string;
  }
): T[] {
  const areaDepotMap = new Map<string, string>();
  for (const item of items) {
    const f = getFields(item);
    const cleanArea = normalizeText(f.area).toLowerCase();
    const cleanDepot = normalizeText(f.depot);
    if (cleanArea && cleanDepot && !areaDepotMap.has(cleanArea)) {
      areaDepotMap.set(cleanArea, cleanDepot);
    }
  }

  return [...items].sort((a, b) => {
    const fa = getFields(a);
    const fb = getFields(b);
    const areaKeyA = normalizeText(fa.area).toLowerCase();
    const areaKeyB = normalizeText(fb.area).toLowerCase();
    return compareByTeamHierarchyFields(
      {
        ...fa,
        depot: normalizeText(fa.depot) || (areaKeyA ? areaDepotMap.get(areaKeyA) || '' : ''),
      },
      {
        ...fb,
        depot: normalizeText(fb.depot) || (areaKeyB ? areaDepotMap.get(areaKeyB) || '' : ''),
      }
    );
  });
}

export function compareMembersByHierarchy(a: Member, b: Member): number {
  return compareByTeamHierarchyFields(
    {
      designation: a.designation || '',
      area: a.area || '',
      depot: a.depot || a.zone || '',
      name: a.name || '',
      code: a.code || '',
    },
    {
      designation: b.designation || '',
      area: b.area || '',
      depot: b.depot || b.zone || '',
      name: b.name || '',
      code: b.code || '',
    }
  );
}

function matchesSalesRecord(
  record: MonthlySalesRecord,
  memberCode: string,
  memberName: string
): boolean {
  const cleanCode = String(memberCode || '').trim().toLowerCase();
  const cleanName = normalizeText(memberName).toLowerCase();
  const recCode = String(record.code || '').trim().toLowerCase();
  const recName = normalizeText(record.name).toLowerCase();
  return (Boolean(cleanCode) && recCode === cleanCode) || (Boolean(cleanName) && recName === cleanName);
}

function matchesSubmissionToMember(entry: MemberTakaJoma, member: Member): boolean {
  if (member.id && entry.memberId === member.id) return true;
  const allowFallback = !entry.memberId || entry.memberId === 'admin_manual';
  if (!allowFallback) return false;
  const cleanMemberCode = String(member.code || '').trim().toLowerCase();
  const cleanEntryCode = String(entry.code || '').trim().toLowerCase();
  if (cleanMemberCode && cleanEntryCode === cleanMemberCode) return true;
  const cleanMemberName = normalizeText(member.name).toLowerCase();
  const cleanEntryName = normalizeText(entry.name).toLowerCase();
  return Boolean(cleanMemberName) && cleanEntryName === cleanMemberName;
}

function calcPercent(approved: number, total: number): number {
  if (total > 0) return Math.max(0, Math.min(100, Math.floor((approved / total) * 100)));
  if (approved > 0) return 100;
  return 0;
}

export function calculateMemberSummary(
  member: Member,
  monthlySales: MonthlySalesRecord[],
  submissions: MemberTakaJoma[],
  selectedMonth: string,
  scope: ReportScope
): MemberSalesDuesSummary {
  const scopedSales =
    scope === 'selected_month' && selectedMonth
      ? monthlySales.filter((s) => s.yearMonth === selectedMonth)
      : monthlySales;
  const scopedSubs =
    scope === 'selected_month' && selectedMonth
      ? submissions.filter((s) => !s.date || s.date.startsWith(selectedMonth))
      : submissions;

  const matchedSales = scopedSales.filter((s) => matchesSalesRecord(s, member.code, member.name));
  const uploadedTpSales = matchedSales.reduce((acc, s) => acc + Math.max(0, Number(s.tpSales) || 0), 0);
  const uploadedTpPlusVat = matchedSales.reduce((acc, s) => acc + Math.max(0, Number(s.tpPlusVat) || 0), 0);
  const manualSales =
    scope === 'all_time' ? Math.max(0, Number(member.salesAmount) || 0) : 0;
  const totalSales = uploadedTpPlusVat + manualSales;

  const matchedSubs = scopedSubs.filter((s) => matchesSubmissionToMember(s, member));
  let approvedJoma = 0;
  let pendingJoma = 0;
  let rejectedJoma = 0;
  let approvedCount = 0;
  let pendingCount = 0;

  for (const sub of matchedSubs) {
    const amt = Math.max(0, Number(sub.amount) || 0);
    const status = (sub.approvalStatus || 'APPROVED').toUpperCase();
    if (status === 'APPROVED') {
      approvedJoma += amt;
      approvedCount += 1;
    } else if (status === 'PENDING') {
      pendingJoma += amt;
      pendingCount += 1;
    } else {
      rejectedJoma += amt;
    }
  }

  const dues = Math.max(0, totalSales - approvedJoma);
  const advance = Math.max(0, approvedJoma - totalSales);

  return {
    memberId: member.id,
    code: String(member.code || '').trim(),
    name: String(member.name || '').trim(),
    designation: String(member.designation || '').trim(),
    area: String(member.area || matchedSales.find((s) => s.area)?.area || '').trim(),
    depot: String(
      member.depot ||
        member.zone ||
        matchedSales.find((s) => s.zone)?.zone ||
        matchedSubs.find((s) => s.depot)?.depot ||
        ''
    ).trim(),
    uploadedTpSales,
    uploadedSales: uploadedTpPlusVat,
    manualSales,
    totalSales,
    approvedJoma,
    pendingJoma,
    rejectedJoma,
    approvedCount,
    pendingCount,
    dues,
    advance,
    collectionPercent: calcPercent(approvedJoma, totalSales),
  };
}

export function buildScopedMemberSummaries(
  members: Member[],
  monthlySales: MonthlySalesRecord[],
  submissions: MemberTakaJoma[],
  selectedMonth: string,
  scope: ReportScope
): MemberSalesDuesSummary[] {
  const scopedSales =
    scope === 'selected_month' && selectedMonth
      ? monthlySales.filter((s) => s.yearMonth === selectedMonth)
      : monthlySales;
  const scopedSubs =
    scope === 'selected_month' && selectedMonth
      ? submissions.filter((s) => !s.date || s.date.startsWith(selectedMonth))
      : submissions;

  const summaries: MemberSalesDuesSummary[] = [];
  const matchedSaleIds = new Set<string>();
  const matchedSubIds = new Set<string>();

  for (const member of members) {
    const matchedSales = scopedSales.filter((s) => matchesSalesRecord(s, member.code, member.name));
    matchedSales.forEach((s) => matchedSaleIds.add(s.id));

    const matchedSubs = scopedSubs.filter((s) => matchesSubmissionToMember(s, member));
    matchedSubs.forEach((s) => matchedSubIds.add(s.id));

    if (!isDistributionMember(member)) {
      summaries.push(calculateMemberSummary(member, scopedSales, scopedSubs, selectedMonth, scope));
    }
  }

  const unmatchedSales = scopedSales.filter((s) => !matchedSaleIds.has(s.id));
  const unmatchedSubs = scopedSubs.filter((s) => !matchedSubIds.has(s.id));

  const extraGroups = new Map<
    string,
    { sales: MonthlySalesRecord[]; subs: MemberTakaJoma[] }
  >();
  const keyByName = new Map<string, string>();

  const makeKey = (code: string, name: string) => {
    const cc = String(code || '').trim().toUpperCase();
    const cn = normalizeText(name).toUpperCase();
    return cc ? `CODE:${cc}` : `NAME:${cn}`;
  };

  for (const sale of unmatchedSales) {
    const key = makeKey(sale.code, sale.name);
    if (!extraGroups.has(key)) extraGroups.set(key, { sales: [], subs: [] });
    extraGroups.get(key)!.sales.push(sale);
    const cn = normalizeText(sale.name).toUpperCase();
    if (cn && !keyByName.has(cn)) keyByName.set(cn, key);
  }

  for (const sub of unmatchedSubs) {
    const key = makeKey(sub.code, sub.name);
    const cn = normalizeText(sub.name).toUpperCase();
    const resolvedKey = extraGroups.has(key)
      ? key
      : (cn && keyByName.get(cn)) || (cn && extraGroups.has(`NAME:${cn}`) ? `NAME:${cn}` : key);
    if (!extraGroups.has(resolvedKey)) extraGroups.set(resolvedKey, { sales: [], subs: [] });
    extraGroups.get(resolvedKey)!.subs.push(sub);
  }

  for (const [key, pair] of extraGroups.entries()) {
    const sampleCode =
      pair.sales.find((s) => s.code)?.code || pair.subs.find((s) => s.code)?.code || '';
    const sampleName =
      pair.sales.find((s) => s.name)?.name || pair.subs.find((s) => s.name)?.name || sampleCode;
    const sampleArea =
      pair.sales.find((s) => s.area)?.area || pair.subs.find((s) => s.area)?.area || '';
    const sampleDepot =
      pair.sales.find((s) => s.zone)?.zone || pair.subs.find((s) => s.depot)?.depot || '';
    const sampleDesig =
      pair.sales.find((s) => s.designation)?.designation ||
      pair.subs.find((s) => s.designation)?.designation ||
      '';

    const uploadedTpSales = pair.sales.reduce((a, s) => a + Math.max(0, Number(s.tpSales) || 0), 0);
    const totalTpPlusVat = pair.sales.reduce((a, s) => a + Math.max(0, Number(s.tpPlusVat) || 0), 0);

    let approvedJoma = 0;
    let pendingJoma = 0;
    let rejectedJoma = 0;
    let approvedCount = 0;
    let pendingCount = 0;

    for (const sub of pair.subs) {
      const amt = Math.max(0, Number(sub.amount) || 0);
      const status = (sub.approvalStatus || 'APPROVED').toUpperCase();
      if (status === 'APPROVED') {
        approvedJoma += amt;
        approvedCount += 1;
      } else if (status === 'PENDING') {
        pendingJoma += amt;
        pendingCount += 1;
      } else {
        rejectedJoma += amt;
      }
    }

    summaries.push({
      memberId: `unlinked_${key}`,
      code: sampleCode.trim(),
      name: sampleName.trim() || sampleCode.trim(),
      designation: sampleDesig.trim(),
      area: sampleArea.trim(),
      depot: sampleDepot.trim(),
      uploadedTpSales,
      uploadedSales: totalTpPlusVat,
      manualSales: 0,
      totalSales: totalTpPlusVat,
      approvedJoma,
      pendingJoma,
      rejectedJoma,
      approvedCount,
      pendingCount,
      dues: Math.max(0, totalTpPlusVat - approvedJoma),
      advance: Math.max(0, approvedJoma - totalTpPlusVat),
      collectionPercent: calcPercent(approvedJoma, totalTpPlusVat),
    });
  }

  return sortTeamByHierarchy(summaries, (s) => s);
}

export function selectMpoOnlyTarget<T extends { designation?: string }>(
  items: T[],
  hasGlobalMpo?: boolean,
  hasGlobalHierarchy?: boolean
): T[] {
  const explicitMpos = items.filter((i) => isMpoDesignation(i.designation));
  if (explicitMpos.length > 0) return explicitMpos;
  if (hasGlobalMpo) return [];
  const localHierarchy = items.some(
    (i) => isAmDesignation(i.designation) || isDepotLeaderDesignation(i.designation)
  );
  if (hasGlobalHierarchy || localHierarchy) {
    return items.filter(
      (i) => !isAmDesignation(i.designation) && !isDepotLeaderDesignation(i.designation)
    );
  }
  return items;
}

export function calculateSalesSheetMpoTotals(records: MonthlySalesRecord[]): {
  totalRows: number;
  mpoCount: number;
  saleValue: number;
  salesTp: number;
  filteredToMpo: boolean;
} {
  const hasExplicitMpo = records.some((r) => isMpoDesignation(r.designation));
  const hasHierarchyRole =
    hasExplicitMpo ||
    records.some(
      (r) => isAmDesignation(r.designation) || isDepotLeaderDesignation(r.designation)
    );
  const target = selectMpoOnlyTarget(records, hasExplicitMpo, hasHierarchyRole);
  return {
    totalRows: records.length,
    mpoCount: target.length,
    saleValue: target.reduce((acc, r) => acc + Math.max(0, Number(r.tpPlusVat) || 0), 0),
    salesTp: target.reduce((acc, r) => acc + Math.max(0, Number(r.tpSales) || 0), 0),
    filteredToMpo: hasExplicitMpo || hasHierarchyRole,
  };
}

export function calculateDepotNetSummary(
  members: Member[],
  monthlySales: MonthlySalesRecord[],
  submissions: MemberTakaJoma[],
  selectedMonth: string,
  scope: ReportScope
): DepotNetSummary {
  const scopedSales =
    scope === 'selected_month' && selectedMonth
      ? monthlySales.filter((s) => s.yearMonth === selectedMonth)
      : monthlySales;
  const scopedSubs =
    scope === 'selected_month' && selectedMonth
      ? submissions.filter((s) => !s.date || s.date.startsWith(selectedMonth))
      : submissions;

  let totalDeposits = 0;
  let pendingDeposits = 0;
  let approvedDepositCount = 0;
  for (const entry of scopedSubs) {
    const amt = Math.max(0, Number(entry.amount) || 0);
    const status = (entry.approvalStatus || 'APPROVED').toUpperCase();
    if (status === 'APPROVED') {
      totalDeposits += amt;
      approvedDepositCount += 1;
    } else if (status === 'PENDING') {
      pendingDeposits += amt;
    }
  }

  const summaries = buildScopedMemberSummaries(
    members,
    monthlySales,
    submissions,
    selectedMonth,
    scope
  );

  const hasExplicitMpo = summaries.some((s) => isMpoDesignation(s.designation));
  const hasHierarchyRole =
    hasExplicitMpo ||
    summaries.some(
      (s) => isAmDesignation(s.designation) || isDepotLeaderDesignation(s.designation)
    );

  const mpoSummaries = selectMpoOnlyTarget(summaries, hasExplicitMpo, hasHierarchyRole);
  const totalDues = mpoSummaries.reduce((acc, s) => acc + Math.max(0, s.dues), 0);

  const totalSales =
    hasExplicitMpo || hasHierarchyRole
      ? mpoSummaries.reduce((acc, s) => acc + Math.max(0, s.totalSales), 0)
      : scopedSales.reduce((acc, s) => acc + Math.max(0, Number(s.tpPlusVat) || 0), 0) +
        (scope === 'all_time'
          ? members.reduce((acc, m) => acc + Math.max(0, Number(m.salesAmount) || 0), 0)
          : 0);

  return {
    totalDeposits,
    pendingDeposits,
    totalSales,
    totalDues,
    netBalance: totalSales,
    approvedDepositCount,
    salesRecordCount: scopedSales.length,
  };
}

function sortSummariesByHierarchy(items: MemberSalesDuesSummary[]): MemberSalesDuesSummary[] {
  return sortTeamByHierarchy(items, (s) => s);
}

function aggregateGroup(
  key: string,
  title: string,
  leaderLabel: string,
  items: MemberSalesDuesSummary[],
  options?: {
    mpoOnlyTotals?: boolean;
    hasGlobalMpo?: boolean;
    hasGlobalHierarchy?: boolean;
  }
): GroupedReportRow {
  const useMpoOnly = options?.mpoOnlyTotals !== false;
  const totalItems = useMpoOnly
    ? selectMpoOnlyTarget(items, options?.hasGlobalMpo, options?.hasGlobalHierarchy)
    : items;

  const totalTpSales = totalItems.reduce((a, i) => a + i.uploadedTpSales, 0);
  const totalTpPlusVat = totalItems.reduce((a, i) => a + i.totalSales, 0);
  const approvedJoma = totalItems.reduce((a, i) => a + i.approvedJoma, 0);
  const pendingJoma = totalItems.reduce((a, i) => a + i.pendingJoma, 0);
  const dues = Math.max(0, totalTpPlusVat - approvedJoma);
  const advance = Math.max(0, approvedJoma - totalTpPlusVat);

  return {
    key,
    title,
    leaderLabel,
    memberCount: items.length,
    totalTpSales,
    totalTpPlusVat,
    approvedJoma,
    pendingJoma,
    dues,
    advance,
    collectionPercent: calcPercent(approvedJoma, totalTpPlusVat),
    members: sortSummariesByHierarchy(items),
  };
}

export function buildMpoWiseReport(
  allItems: MemberSalesDuesSummary[],
  onlyMpoDesignation = false
): { items: MemberSalesDuesSummary[]; filteredByMpoDesignation: boolean; hasExplicitMpoMembers: boolean } {
  const hasExplicitMpo = allItems.some((i) => isMpoDesignation(i.designation));
  const filtered =
    onlyMpoDesignation && hasExplicitMpo
      ? allItems.filter((i) => isMpoDesignation(i.designation))
      : [...allItems];
  return {
    items: sortSummariesByHierarchy(filtered),
    filteredByMpoDesignation: onlyMpoDesignation && hasExplicitMpo,
    hasExplicitMpoMembers: hasExplicitMpo,
  };
}

export function calculateMemberTotals(
  items: MemberSalesDuesSummary[],
  mpoOnly = true
): ReportTotals {
  const hasExplicitMpo = items.some((i) => isMpoDesignation(i.designation));
  const hasHierarchyRole =
    hasExplicitMpo ||
    items.some((i) => isAmDesignation(i.designation) || isDepotLeaderDesignation(i.designation));
  const targetItems = mpoOnly
    ? selectMpoOnlyTarget(items, hasExplicitMpo, hasHierarchyRole)
    : items;

  const totalTpPlusVat = targetItems.reduce((a, i) => a + i.totalSales, 0);
  const approvedJoma = targetItems.reduce((a, i) => a + i.approvedJoma, 0);
  return {
    rowCount: items.length,
    memberCount: targetItems.length,
    totalTpSales: targetItems.reduce((a, i) => a + i.uploadedTpSales, 0),
    totalTpPlusVat,
    approvedJoma,
    pendingJoma: targetItems.reduce((a, i) => a + i.pendingJoma, 0),
    dues: targetItems.reduce((a, i) => a + i.dues, 0),
    advance: targetItems.reduce((a, i) => a + i.advance, 0),
    collectionPercent: calcPercent(approvedJoma, totalTpPlusVat),
  };
}

export function buildDepotWiseReport(allItems: MemberSalesDuesSummary[]): GroupedReportRow[] {
  if (allItems.length === 0) return [];
  const hasGlobalMpo = allItems.some((i) => isMpoDesignation(i.designation));
  const hasGlobalHierarchy =
    hasGlobalMpo ||
    allItems.some((i) => isAmDesignation(i.designation) || isDepotLeaderDesignation(i.designation));

  const areaDepotMap = new Map<string, string>();
  for (const item of allItems) {
    const cleanArea = normalizeText(item.area).toLowerCase();
    const cleanDepot = normalizeText(item.depot);
    if (cleanArea && cleanDepot && !areaDepotMap.has(cleanArea)) {
      areaDepotMap.set(cleanArea, cleanDepot);
    }
  }

  const groups = new Map<string, MemberSalesDuesSummary[]>();
  for (const item of allItems) {
    const cleanDepot =
      normalizeText(item.depot) || areaDepotMap.get(normalizeText(item.area).toLowerCase()) || '';
    const key = cleanDepot ? `DEPOT:${cleanDepot.toLowerCase()}` : 'UNASSIGNED';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }

  return [...groups.entries()]
    .map(([key, items]) => {
      const displayDepot =
        items
          .map(
            (i) =>
              normalizeText(i.depot) || areaDepotMap.get(normalizeText(i.area).toLowerCase()) || ''
          )
          .find(Boolean) || 'Unassigned Depot';
      const rsms = [...new Set(items.filter((i) => isRsmDesignation(i.designation)).map((i) => i.name))];
      const rscs = [...new Set(items.filter((i) => isRscDesignation(i.designation)).map((i) => i.name))];
      const asms = [...new Set(items.filter((i) => isAsmDesignation(i.designation)).map((i) => i.name))];
      const ams = [...new Set(items.filter((i) => isAmDesignation(i.designation)).map((i) => i.name))];
      const mpoCount = items.filter((i) => isMpoDesignation(i.designation)).length;
      const areaCount = new Set(
        items.map((i) => normalizeText(i.area).toLowerCase()).filter(Boolean)
      ).size;

      const parts: string[] = [];
      if (rsms.length) parts.push(`RSM: ${rsms.join(', ')}`);
      if (rscs.length) parts.push(`RSC: ${rscs.join(', ')}`);
      if (asms.length) parts.push(`ASM: ${asms.join(', ')}`);
      if (ams.length) parts.push(`AM: ${ams.join(', ')}`);
      if (areaCount > 0) parts.push(`${areaCount} ${areaCount === 1 ? 'Area' : 'Areas'}`);
      if (mpoCount > 0) parts.push(`${mpoCount} MPOs`);

      return aggregateGroup(
        key,
        displayDepot,
        parts.length > 0 ? parts.join(' • ') : 'Depot Consolidated Summary',
        items,
        { mpoOnlyTotals: true, hasGlobalMpo, hasGlobalHierarchy }
      );
    })
    .sort((a, b) => {
      const aUn = a.key === 'UNASSIGNED' ? 1 : 0;
      const bUn = b.key === 'UNASSIGNED' ? 1 : 0;
      if (aUn !== bUn) return aUn - bUn;
      return naturalCompare(a.title, b.title);
    });
}

export function buildAsmDepotWiseReport(allItems: MemberSalesDuesSummary[]): GroupedReportRow[] {
  if (allItems.length === 0) return [];
  const hasGlobalMpo = allItems.some((i) => isMpoDesignation(i.designation));
  const hasGlobalHierarchy =
    hasGlobalMpo ||
    allItems.some((i) => isAmDesignation(i.designation) || isDepotLeaderDesignation(i.designation));

  const areaDepotMap = new Map<string, string>();
  for (const item of allItems) {
    const cleanArea = normalizeText(item.area).toLowerCase();
    const cleanDepot = normalizeText(item.depot);
    if (cleanArea && cleanDepot && !areaDepotMap.has(cleanArea)) {
      areaDepotMap.set(cleanArea, cleanDepot);
    }
  }

  const groups = new Map<string, MemberSalesDuesSummary[]>();
  for (const item of allItems) {
    const cleanDepot =
      normalizeText(item.depot) || areaDepotMap.get(normalizeText(item.area).toLowerCase()) || '';
    const key = cleanDepot ? `ASM_DEPOT:${cleanDepot.toLowerCase()}` : 'UNASSIGNED';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }

  return [...groups.entries()]
    .map(([key, items]) => {
      const displayDepot =
        items
          .map(
            (i) =>
              normalizeText(i.depot) || areaDepotMap.get(normalizeText(i.area).toLowerCase()) || ''
          )
          .find(Boolean) || 'Unassigned Depot';
      const asms = [...new Set(items.filter((i) => isAsmDesignation(i.designation)).map((i) => i.name))];
      const rscs = [...new Set(items.filter((i) => isRscDesignation(i.designation)).map((i) => i.name))];
      const rsms = [...new Set(items.filter((i) => isRsmDesignation(i.designation)).map((i) => i.name))];
      const mpoCount = items.filter((i) => isMpoDesignation(i.designation)).length;
      const areaCount = new Set(
        items.map((i) => normalizeText(i.area).toLowerCase()).filter(Boolean)
      ).size;

      const parts: string[] = [];
      if (asms.length) parts.push(`ASM: ${asms.join(', ')}`);
      if (rscs.length) parts.push(`RSC: ${rscs.join(', ')}`);
      if (rsms.length) parts.push(`RSM: ${rsms.join(', ')}`);
      if (areaCount > 0) parts.push(`${areaCount} ${areaCount === 1 ? 'Area' : 'Areas'}`);
      if (mpoCount > 0) parts.push(`${mpoCount} MPOs`);

      return aggregateGroup(
        key,
        displayDepot,
        parts.length > 0 ? parts.join(' • ') : 'Depot Consolidated Summary',
        items,
        { mpoOnlyTotals: true, hasGlobalMpo, hasGlobalHierarchy }
      );
    })
    .sort((a, b) => {
      const aUn = a.key === 'UNASSIGNED' ? 1 : 0;
      const bUn = b.key === 'UNASSIGNED' ? 1 : 0;
      if (aUn !== bUn) return aUn - bUn;
      return naturalCompare(a.title, b.title);
    });
}

export function buildAsmNameWiseReport(
  allItems: MemberSalesDuesSummary[],
  scopeMode: AsmNameScope = 'depot_team'
): { rows: GroupedReportRow[]; hasExplicitAsmMembers: boolean; fallbackNotice?: string } {
  if (allItems.length === 0) return { rows: [], hasExplicitAsmMembers: false };
  const asmItems = allItems.filter((i) => isAsmDesignation(i.designation));
  if (asmItems.length === 0) {
    return {
      rows: buildAsmDepotWiseReport(allItems),
      hasExplicitAsmMembers: false,
      fallbackNotice: "No member has the 'ASM' designation assigned yet — showing depot-wise totals instead.",
    };
  }

  const hasGlobalMpo = allItems.some((i) => isMpoDesignation(i.designation));
  const hasGlobalHierarchy =
    hasGlobalMpo ||
    allItems.some((i) => isAmDesignation(i.designation) || isDepotLeaderDesignation(i.designation));

  const asmCountByDepot = new Map<string, number>();
  for (const asm of asmItems) {
    const d = normalizeText(asm.depot).toLowerCase();
    if (d) asmCountByDepot.set(d, (asmCountByDepot.get(d) || 0) + 1);
  }

  const itemsByDepot = new Map<string, MemberSalesDuesSummary[]>();
  const itemsByArea = new Map<string, MemberSalesDuesSummary[]>();
  const itemsByDepotArea = new Map<string, MemberSalesDuesSummary[]>();
  if (scopeMode === 'depot_team') {
    for (const item of allItems) {
      const d = normalizeText(item.depot).toLowerCase();
      const a = normalizeText(item.area).toLowerCase();
      if (d) {
        if (!itemsByDepot.has(d)) itemsByDepot.set(d, []);
        itemsByDepot.get(d)!.push(item);
      }
      if (a) {
        if (!itemsByArea.has(a)) itemsByArea.set(a, []);
        itemsByArea.get(a)!.push(item);
      }
      if (d && a) {
        const daKey = `${d}||${a}`;
        if (!itemsByDepotArea.has(daKey)) itemsByDepotArea.set(daKey, []);
        itemsByDepotArea.get(daKey)!.push(item);
      }
    }
  }

  const sortedAsms = sortSummariesByHierarchy(asmItems);
  const rows = sortedAsms.map((asm) => {
    const d = normalizeText(asm.depot);
    const a = normalizeText(asm.area);
    const dLower = d.toLowerCase();
    const aLower = a.toLowerCase();

    let matched = [asm];
    if (scopeMode === 'depot_team') {
      const sameDepotCount = dLower ? asmCountByDepot.get(dLower) || 0 : 0;
      const team =
        sameDepotCount > 1 && dLower && aLower
          ? itemsByDepotArea.get(`${dLower}||${aLower}`) || []
          : dLower
            ? itemsByDepot.get(dLower) || []
            : aLower
              ? itemsByArea.get(aLower) || []
              : [asm];
      const dedup = new Map<string, MemberSalesDuesSummary>();
      [asm, ...team].forEach((m) => dedup.set(m.memberId, m));
      matched = [...dedup.values()];
    }

    const meta: string[] = [];
    if (asm.code) meta.push(`Code: ${asm.code}`);
    if (d) meta.push(`Depot: ${d}`);
    if (a) meta.push(`Area: ${a}`);
    if (meta.length === 0) meta.push('ASM');

    return aggregateGroup(`ASM_NAME:${asm.memberId}`, asm.name, meta.join(' • '), matched, {
      mpoOnlyTotals: scopeMode === 'depot_team',
      hasGlobalMpo,
      hasGlobalHierarchy,
    });
  });

  return { rows, hasExplicitAsmMembers: true };
}

export function buildAreaRoleWiseReport(
  allItems: MemberSalesDuesSummary[],
  roleFilter: AreaManagerRoleFilter = 'ALL'
): { rows: GroupedReportRow[]; hasExplicitRoleMembers: boolean; fallbackShowingAllAreas: boolean } {
  if (allItems.length === 0) {
    return { rows: [], hasExplicitRoleMembers: false, fallbackShowingAllAreas: false };
  }

  const hasGlobalMpo = allItems.some((i) => isMpoDesignation(i.designation));
  const hasGlobalHierarchy =
    hasGlobalMpo ||
    allItems.some((i) => isAmDesignation(i.designation) || isDepotLeaderDesignation(i.designation));

  const matchesRole = (item: MemberSalesDuesSummary) => {
    switch (roleFilter) {
      case 'ALL':
        return (
          isRsmDesignation(item.designation) ||
          isRscDesignation(item.designation) ||
          isAmDesignation(item.designation)
        );
      case 'RSM':
        return isRsmDesignation(item.designation);
      case 'RSC':
        return isRscDesignation(item.designation);
      case 'AM':
        return isAmDesignation(item.designation);
    }
  };

  const matchingMembers = allItems.filter(matchesRole);
  const hasExplicit = matchingMembers.length > 0;

  const depotsWithNamedAreas = new Set<string>();
  for (const item of allItems) {
    const a = normalizeText(item.area);
    const d = normalizeText(item.depot).toLowerCase();
    if (a && d) depotsWithNamedAreas.add(d);
  }

  const groups = new Map<string, MemberSalesDuesSummary[]>();
  const allDepotLeaders = new Map<string, MemberSalesDuesSummary[]>();

  for (const item of allItems) {
    const cleanArea = normalizeText(item.area);
    const cleanDepotLower = normalizeText(item.depot).toLowerCase();
    if (!cleanArea && cleanDepotLower) {
      if (!allDepotLeaders.has(cleanDepotLower)) allDepotLeaders.set(cleanDepotLower, []);
      allDepotLeaders.get(cleanDepotLower)!.push(item);
      if (isDepotLeaderDesignation(item.designation) && depotsWithNamedAreas.has(cleanDepotLower)) {
        continue;
      }
    }
    const key = cleanArea
      ? `AREA:${cleanArea.toLowerCase()}`
      : isAmDesignation(item.designation) || isDepotLeaderDesignation(item.designation)
        ? `ROLE:${normalizeText(item.name).toLowerCase()}`
        : 'UNASSIGNED';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }

  const depotLeadersByRole = new Map<string, MemberSalesDuesSummary[]>();
  for (const m of matchingMembers) {
    const a = normalizeText(m.area);
    const dLower = normalizeText(m.depot).toLowerCase();
    if (!a && dLower) {
      if (!depotLeadersByRole.has(dLower)) depotLeadersByRole.set(dLower, []);
      depotLeadersByRole.get(dLower)!.push(m);
    }
  }

  const allEntries = [...groups.entries()];
  const filteredEntries =
    roleFilter === 'ALL' || !hasExplicit
      ? allEntries
      : allEntries.filter(([, groupItems]) => {
          const direct = groupItems.some(matchesRole);
          const depots = groupItems.map((i) => normalizeText(i.depot).toLowerCase()).filter(Boolean);
          const depotMatch = depots.some((d) => (depotLeadersByRole.get(d) || []).length > 0);
          return direct || depotMatch;
        });

  const effectiveEntries = filteredEntries.length > 0 ? filteredEntries : allEntries;

  const rowsWithSortMeta = effectiveEntries
    .map(([key, groupItems]) => {
      const displayArea = groupItems.map((i) => normalizeText(i.area)).find(Boolean);
      const depotsLower = [
        ...new Set(groupItems.map((i) => normalizeText(i.depot).toLowerCase()).filter(Boolean)),
      ];
      const depotLeaders = depotsLower.flatMap((d) => allDepotLeaders.get(d) || []);
      const combined = [...groupItems, ...depotLeaders];

      const rsmLeaders = [
        ...new Set(combined.filter((i) => isRsmDesignation(i.designation)).map((i) => i.name)),
      ];
      const rscLeaders = [
        ...new Set(combined.filter((i) => isRscDesignation(i.designation)).map((i) => i.name)),
      ];
      const amLeaders = [
        ...new Set(combined.filter((i) => isAmDesignation(i.designation)).map((i) => i.name)),
      ];

      const title =
        displayArea || rsmLeaders[0] || rscLeaders[0] || amLeaders[0] || 'Unassigned Area';

      const parts: string[] = [];
      if (rsmLeaders.length && (roleFilter === 'ALL' || roleFilter === 'RSM')) {
        parts.push(`RSM: ${rsmLeaders.join(', ')}`);
      }
      if (rscLeaders.length && (roleFilter === 'ALL' || roleFilter === 'RSC')) {
        parts.push(`RSC: ${rscLeaders.join(', ')}`);
      }
      if (amLeaders.length && (roleFilter === 'ALL' || roleFilter === 'AM')) {
        parts.push(`AM: ${amLeaders.join(', ')}`);
      }

      const depotsDisplay = [...new Set(groupItems.map((i) => normalizeText(i.depot)).filter(Boolean))];
      const leaderLabel =
        parts.length > 0
          ? parts.join(' • ')
          : depotsDisplay.length > 0
            ? `Depot: ${depotsDisplay.join(', ')}`
            : `${roleFilter} / Area Group`;

      return {
        primaryDepot: depotsDisplay[0] || '',
        isNamedArea: Boolean(displayArea),
        row: aggregateGroup(key, title, leaderLabel, groupItems, {
          mpoOnlyTotals: true,
          hasGlobalMpo,
          hasGlobalHierarchy,
        }),
      };
    })
    .sort((a, b) => {
      const aUn = a.row.key === 'UNASSIGNED' ? 1 : 0;
      const bUn = b.row.key === 'UNASSIGNED' ? 1 : 0;
      if (aUn !== bUn) return aUn - bUn;
      const areaTypeDiff = Number(!a.isNamedArea) - Number(!b.isNamedArea);
      if (areaTypeDiff !== 0) return areaTypeDiff;
      const depotDiff = compareTextBlanksLast(a.primaryDepot, b.primaryDepot);
      if (depotDiff !== 0) return depotDiff;
      return naturalCompare(a.row.title, b.row.title);
    });

  return {
    rows: rowsWithSortMeta.map((x) => x.row),
    hasExplicitRoleMembers: hasExplicit,
    fallbackShowingAllAreas: roleFilter !== 'ALL' && !hasExplicit,
  };
}

export function buildRegionWiseReport(allItems: MemberSalesDuesSummary[]): GroupedReportRow[] {
  if (allItems.length === 0) return [];
  const hasGlobalMpo = allItems.some((i) => isMpoDesignation(i.designation));
  const hasGlobalHierarchy =
    hasGlobalMpo ||
    allItems.some((i) => isAmDesignation(i.designation) || isDepotLeaderDesignation(i.designation));

  const areaDepotMap = new Map<string, string>();
  for (const item of allItems) {
    const cleanArea = normalizeText(item.area).toLowerCase();
    const cleanDepot = normalizeText(item.depot);
    if (cleanArea && cleanDepot && !areaDepotMap.has(cleanArea)) {
      areaDepotMap.set(cleanArea, cleanDepot);
    }
  }

  const groups = new Map<string, MemberSalesDuesSummary[]>();
  for (const item of allItems) {
    const cleanDepot =
      normalizeText(item.depot) || areaDepotMap.get(normalizeText(item.area).toLowerCase()) || '';
    const key = cleanDepot ? `REGION:${cleanDepot.toLowerCase()}` : 'UNASSIGNED';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }

  return [...groups.entries()]
    .map(([key, items]) => {
      const displayRegion =
        items
          .map(
            (i) =>
              normalizeText(i.depot) || areaDepotMap.get(normalizeText(i.area).toLowerCase()) || ''
          )
          .find(Boolean) || 'Unassigned Region / Depot';
      const rms = [
        ...new Set(items.filter((i) => isRsmDesignation(i.designation)).map((i) => i.name)),
      ];
      const mpoCount = items.filter((i) => isMpoDesignation(i.designation)).length;
      const areaCount = new Set(
        items.map((i) => normalizeText(i.area).toLowerCase()).filter(Boolean)
      ).size;
      const parts: string[] = [];
      if (rms.length) parts.push(`RSM: ${rms.join(', ')}`);
      if (areaCount > 0) parts.push(`${areaCount} ${areaCount === 1 ? 'Area' : 'Areas'}`);
      if (mpoCount > 0) parts.push(`${mpoCount} MPOs`);

      return aggregateGroup(
        key,
        displayRegion,
        parts.length > 0 ? parts.join(' • ') : 'Region / Depot Summary',
        items,
        { mpoOnlyTotals: true, hasGlobalMpo, hasGlobalHierarchy }
      );
    })
    .sort((a, b) => {
      const aUn = a.key === 'UNASSIGNED' ? 1 : 0;
      const bUn = b.key === 'UNASSIGNED' ? 1 : 0;
      if (aUn !== bUn) return aUn - bUn;
      return naturalCompare(a.title, b.title);
    });
}

export function buildAllDaSummaries(
  members: Member[],
  monthlySales: MonthlySalesRecord[],
  selectedMonth: string,
  scope: ReportScope
): DaAreaCommissionSummary[] {
  const daMembers = members
    .filter((m) => isDaDesignation(m.designation))
    .sort(compareMembersByHierarchy);

  const salesDirectory = members.filter((m) => !isDistributionMember(m));

  return daMembers.map((daMember) => {
    const cleanArea = normalizeText(daMember.area);
    const areaLower = cleanArea.toLowerCase();
    const depotLower = normalizeText(daMember.depot || daMember.zone).toLowerCase();

    if (!areaLower) {
      return {
        daMember,
        area: '',
        mpoRows: [],
        totalMpoTpSales: 0,
        totalMpoTpPlusVatSales: 0,
        totalTwoPercentCommission: 0,
      };
    }

    const areaMatched = salesDirectory.filter((cand) => {
      const candArea = normalizeText(cand.area).toLowerCase();
      if (candArea !== areaLower) return false;
      if (!depotLower) return true;
      const candDepot = normalizeText(cand.depot || cand.zone).toLowerCase();
      return !candDepot || candDepot === depotLower;
    });

    const explicitMpos = areaMatched.filter((m) => isMpoDesignation(m.designation));
    const targetMpos =
      explicitMpos.length > 0
        ? explicitMpos
        : areaMatched.filter(
            (m) => !isAmDesignation(m.designation) && !isDepotLeaderDesignation(m.designation)
          );

    const sortedMpos = [...targetMpos].sort(compareMembersByHierarchy);
    const mpoRows: DaMpoCommissionRow[] = sortedMpos.map((mpo) => {
      const summary = calculateMemberSummary(mpo, monthlySales, [], selectedMonth, scope);
      const tpPlusVat = Math.max(0, summary.totalSales);
      return {
        member: mpo,
        tpSales: Math.max(0, summary.uploadedTpSales),
        tpPlusVatSales: tpPlusVat,
        twoPercentAmount: tpPlusVat * 0.02,
      };
    });

    const totalMpoTpSales = mpoRows.reduce((a, r) => a + r.tpSales, 0);
    const totalMpoTpPlusVatSales = mpoRows.reduce((a, r) => a + r.tpPlusVatSales, 0);

    return {
      daMember,
      area: cleanArea,
      mpoRows,
      totalMpoTpSales,
      totalMpoTpPlusVatSales,
      totalTwoPercentCommission: totalMpoTpPlusVatSales * 0.02,
    };
  });
}

export function buildDayWiseDepositSummaries(
  submissions: MemberTakaJoma[]
): DayWiseDepositSummary[] {
  const byDate = new Map<string, MemberTakaJoma[]>();
  for (const sub of submissions) {
    if ((sub.approvalStatus || 'APPROVED').toUpperCase() === 'REJECTED') continue;
    const key = String(sub.date || '').trim() || 'Unknown';
    if (!byDate.has(key)) byDate.set(key, []);
    byDate.get(key)!.push(sub);
  }

  return [...byDate.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, entries]) => {
      const approved = entries.filter(
        (e) => (e.approvalStatus || 'APPROVED').toUpperCase() === 'APPROVED'
      );
      const pending = entries.filter(
        (e) => (e.approvalStatus || '').toUpperCase() === 'PENDING'
      );
      const approvedAmount = approved.reduce((a, e) => a + Math.max(0, Number(e.amount) || 0), 0);
      const pendingAmount = pending.reduce((a, e) => a + Math.max(0, Number(e.amount) || 0), 0);
      const memberKeys = new Set(
        entries
          .map((e) => String(e.memberId || e.code || e.name || '').trim().toLowerCase())
          .filter(Boolean)
      );

      return {
        date,
        approvedAmount,
        pendingAmount,
        totalAmount: approvedAmount + pendingAmount,
        approvedCount: approved.length,
        pendingCount: pending.length,
        entryCount: entries.length,
        memberCount: Math.max(1, memberKeys.size),
        entries,
      };
    });
}

export function classifyPaymentMethodLabel(rawName: string): {
  accountType: AccountType;
  channelLabel: string;
} {
  const cleaned = String(rawName || '').trim();
  const shortLabel = cleaned.split(' (')[0].trim();
  const lower = cleaned.toLowerCase();

  if (
    !cleaned ||
    shortLabel.toLowerCase() === 'cash' ||
    lower.includes('cash') ||
    cleaned.includes('ক্যাশ')
  ) {
    return { accountType: 'cash', channelLabel: 'Cash' };
  }

  for (const opt of MOBILE_BANKING_OPTIONS) {
    if (
      lower.includes(opt.enName.toLowerCase()) ||
      lower.includes(opt.shortCode.toLowerCase())
    ) {
      return { accountType: 'mobile_bank', channelLabel: opt.enName };
    }
  }
  if (lower.includes('bikash') || lower.includes('bkash')) {
    return { accountType: 'mobile_bank', channelLabel: 'Bkash' };
  }
  if (lower.includes('nogod') || lower.includes('nagad')) {
    return { accountType: 'mobile_bank', channelLabel: 'Nagad' };
  }
  if (lower.includes('ibbl') || lower.includes('islami bank')) {
    return { accountType: 'bank', channelLabel: 'IBBL' };
  }
  if (lower.includes('transfer')) {
    return { accountType: 'bank', channelLabel: 'Transfer' };
  }

  for (const bank of ALL_BANKS) {
    const shortLower = bank.shortCode.toLowerCase();
    if (
      lower.includes(bank.enName.toLowerCase()) ||
      (shortLower.length >= 3 && new RegExp(`\\b${shortLower}\\b`, 'i').test(cleaned))
    ) {
      return { accountType: 'bank', channelLabel: bank.enName };
    }
  }

  return { accountType: 'bank', channelLabel: 'Transfer' };
}

export function buildAccountsBreakdown(
  transactions: HisabTransaction[],
  submissions: MemberTakaJoma[] = []
): AccountsBreakdownSummary {
  const subById = new Map(submissions.map((s) => [s.id, s]));

  let cashCount = 0;
  let cashIncome = 0;
  let cashExpense = 0;
  let mobileCount = 0;
  let mobileIncome = 0;
  let mobileExpense = 0;
  let bankCount = 0;
  let bankIncome = 0;
  let bankExpense = 0;

  const mobileMap = new Map<string, AccountChannelTotal>();
  const bankMap = new Map<string, AccountChannelTotal>();
  const paymentMethodMap = new Map<string, AccountChannelTotal>();
  const seenSubIds = new Set<string>();

  const bumpChannel = (
    map: Map<string, AccountChannelTotal>,
    label: string,
    accountType: AccountType,
    isIncome: boolean,
    amount: number
  ) => {
    const prev = map.get(label) || {
      label,
      accountType,
      txCount: 0,
      income: 0,
      expense: 0,
      balance: 0,
    };
    prev.txCount += 1;
    if (isIncome) prev.income += amount;
    else prev.expense += amount;
    prev.balance = prev.income - prev.expense;
    map.set(label, prev);
  };

  for (const tx of transactions) {
    if (tx.id.startsWith('taka_joma_')) {
      seenSubIds.add(tx.id.replace('taka_joma_', ''));
    }
    const amount = Math.max(0, Number(tx.amount) || 0);
    const isIncome = (tx.type || 'income') === 'income';
    const linkedSub = tx.id.startsWith('taka_joma_')
      ? subById.get(tx.id.replace('taka_joma_', ''))
      : undefined;

    let resolved: { accountType: AccountType; channelLabel: string };
    if (linkedSub?.bankName) {
      resolved = classifyPaymentMethodLabel(linkedSub.bankName);
    } else if (tx.account === 'cash') {
      resolved = { accountType: 'cash', channelLabel: 'Cash' };
    } else {
      const candidate = classifyPaymentMethodLabel(`${tx.note || ''} ${tx.category || ''}`);
      resolved =
        candidate.channelLabel === 'Cash'
          ? tx.account === 'mobile_bank'
            ? { accountType: 'mobile_bank', channelLabel: 'Bkash' }
            : { accountType: 'bank', channelLabel: 'Transfer' }
          : candidate;
    }

    if (resolved.accountType === 'cash') {
      cashCount += 1;
      if (isIncome) cashIncome += amount;
      else cashExpense += amount;
    } else if (resolved.accountType === 'mobile_bank') {
      mobileCount += 1;
      if (isIncome) mobileIncome += amount;
      else mobileExpense += amount;
      bumpChannel(mobileMap, resolved.channelLabel, 'mobile_bank', isIncome, amount);
    } else {
      bankCount += 1;
      if (isIncome) bankIncome += amount;
      else bankExpense += amount;
      bumpChannel(bankMap, resolved.channelLabel, 'bank', isIncome, amount);
    }

    bumpChannel(paymentMethodMap, resolved.channelLabel, resolved.accountType, isIncome, amount);
  }

  for (const dep of submissions) {
    if ((dep.approvalStatus || 'APPROVED').toUpperCase() !== 'APPROVED' || seenSubIds.has(dep.id)) {
      continue;
    }
    const resolved = dep.bankName
      ? classifyPaymentMethodLabel(dep.bankName)
      : { accountType: 'cash' as const, channelLabel: 'Cash' };
    bumpChannel(
      paymentMethodMap,
      resolved.channelLabel,
      resolved.accountType,
      true,
      Math.max(0, Number(dep.amount) || 0)
    );
  }

  const cashSummary: AccountTypeSummary = {
    accountType: 'cash',
    txCount: cashCount,
    income: cashIncome,
    expense: cashExpense,
    balance: cashIncome - cashExpense,
  };
  const mobileBankSummary: AccountTypeSummary = {
    accountType: 'mobile_bank',
    txCount: mobileCount,
    income: mobileIncome,
    expense: mobileExpense,
    balance: mobileIncome - mobileExpense,
  };
  const bankSummary: AccountTypeSummary = {
    accountType: 'bank',
    txCount: bankCount,
    income: bankIncome,
    expense: bankExpense,
    balance: bankIncome - bankExpense,
  };

  return {
    cashSummary,
    mobileBankSummary,
    bankSummary,
    mobileBankChannels: [...mobileMap.values()].sort(
      (a, b) => Math.abs(b.balance) - Math.abs(a.balance)
    ),
    bankWiseChannels: [...bankMap.values()].sort(
      (a, b) => Math.abs(b.balance) - Math.abs(a.balance)
    ),
    paymentMethodTotals: [...paymentMethodMap.values()].sort(
      (a, b) => Math.abs(b.balance) - Math.abs(a.balance)
    ),
    totalAllBanksOnly: bankSummary.balance,
    totalMobileAndBanks: mobileBankSummary.balance + bankSummary.balance,
    totalIncome: cashIncome + mobileIncome + bankIncome,
    totalExpense: cashExpense + mobileExpense + bankExpense,
    grandTotalBalance: cashSummary.balance + mobileBankSummary.balance + bankSummary.balance,
  };
}

export function buildTransactionFromDeposit(dep: MemberTakaJoma): HisabTransaction {
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test((dep.date || '').trim())
    ? dep.date.trim()
    : todayIso();
  const bankLabel = (dep.bankName || 'Cash').trim() || 'Cash';
  const resolved = classifyPaymentMethodLabel(bankLabel);
  const noteParts = [
    dep.code ? `Code ${dep.code.trim()}` : '',
    dep.name ? dep.name.trim() : '',
    bankLabel,
    dep.note ? dep.note.trim() : '',
  ].filter(Boolean);

  return {
    id: `taka_joma_${dep.id}`,
    userId: 'local_rafiqul',
    type: 'income',
    amount: Math.max(0, Number(dep.amount) || 0),
    category: 'Member Taka Joma',
    note: noteParts.join(' • ').slice(0, 200),
    date: cleanDate,
    account: resolved.accountType,
    createdAtMs: dep.reviewedAtMs || dep.createdAtMs || Date.now(),
  };
}
