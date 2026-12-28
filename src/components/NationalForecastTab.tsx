import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ImageDown,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  TrendingUp,
  X,
} from 'lucide-react';
import { Member, MemberTakaJoma, MonthlySalesRecord } from '../types/depot';
import { emitActivitySms } from '../utils/adminPermission';
import { TablePaginationBar, useTablePagination } from './TablePaginationBar';
import {
  currentYearMonth,
  formatDisplayMonth,
  formatTaka,
  getSalesRecordAmount,
  isAmDesignation,
  isAsmDesignation,
  isDistributionMember,
  isMpoDesignation,
  isRscDesignation,
  isRsmDesignation,
  normalizeCodeKey,
  normalizeDepotGroupKey,
  normalizeText,
  shiftYearMonth,
} from '../utils/depotCalculators';

interface NationalForecastTabProps {
  members: Member[];
  monthlySales: MonthlySalesRecord[];
  submissions: MemberTakaJoma[];
  selectedMonth: string;
  onSelectMonth: (nextMonth: string) => void;
  adjResetNonce?: number;
  onSheetPrefsChange?: () => void;
}

type DetailedRoleKey = 'RSM' | 'RSC' | 'ASM' | 'SR_AM' | 'AM' | 'SR_MPO' | 'MPO' | 'OTHER';
type RoleFilterValue = 'ALL' | 'MPO_GROUP' | 'AM_GROUP' | 'ASM' | 'RSM' | 'RSC';

interface StoredForecastConfig {
  growthPct: number;
  targets: Record<string, number>;
  maxDay?: number;
}

interface MonthDayDef {
  day: number;
  label: string;
  isFriday: boolean;
}

interface ForecastDisplayRow {
  rowKey: string;
  rowKind: 'member' | 'area_subtotal' | 'depot_subtotal';
  code: string;
  name: string;
  designation: string;
  roleKey: DetailedRoleKey;
  area: string;
  depotKey: string;
  depotLabel: string;
  prevSales: number;
  forecast: number;
  hasCustomTarget: boolean;
  collection: number;
  dailyCollections: Record<number, number>;
  memberCount: number;
}

interface RoleStyleConfig {
  label: string;
  order: number;
  trClass: string;
  stickyBgClass: string;
  nameClass: string;
  badgeClass: string;
  borderLeftClass: string;
  canvasBg: string;
  canvasNameColor: string;
  canvasAccent: string;
}

const NATIONAL_FORECAST_PREFIX = 'rangpur_depot_national_forecast_v1:';
const PREFERRED_DEPOT_ORDER = ['rangpur', 'gaibandha', 'rajshahi', 'dinajpur'] as const;

const DEPOT_DISPLAY_NAMES: Record<string, string> = {
  rangpur: 'Rangpur',
  gaibandha: 'Gaibandha',
  rajshahi: 'Rajshahi',
  dinajpur: 'Dinajpur',
};

const ROLE_STYLES: Record<DetailedRoleKey, RoleStyleConfig> = {
  RSM: {
    label: 'RSM',
    order: 1,
    trClass: 'bg-rose-50 hover:bg-rose-100',
    stickyBgClass: 'bg-rose-50 group-hover:bg-rose-100',
    nameClass: 'text-black font-bold',
    badgeClass: 'bg-rose-200 text-black border border-rose-300 font-bold',
    borderLeftClass: 'border-l-[4px] border-l-rose-400',
    canvasBg: '#461326',
    canvasNameColor: '#FECDD3',
    canvasAccent: '#FB7185',
  },
  RSC: {
    label: 'RSC',
    order: 2,
    trClass: 'bg-cyan-50 hover:bg-cyan-100',
    stickyBgClass: 'bg-cyan-50 group-hover:bg-cyan-100',
    nameClass: 'text-black font-bold',
    badgeClass: 'bg-cyan-200 text-black border border-cyan-300 font-bold',
    borderLeftClass: 'border-l-[4px] border-l-cyan-400',
    canvasBg: '#0B3C4C',
    canvasNameColor: '#A5F3FC',
    canvasAccent: '#22D3EE',
  },
  ASM: {
    label: 'ASM',
    order: 3,
    trClass: 'bg-violet-50 hover:bg-violet-100',
    stickyBgClass: 'bg-violet-50 group-hover:bg-violet-100',
    nameClass: 'text-black font-bold',
    badgeClass: 'bg-violet-200 text-black border border-violet-300 font-bold',
    borderLeftClass: 'border-l-[4px] border-l-violet-400',
    canvasBg: '#2C1752',
    canvasNameColor: '#E9D5FF',
    canvasAccent: '#A78BFA',
  },
  SR_AM: {
    label: 'Sr. AM',
    order: 4,
    trClass: 'bg-orange-50 hover:bg-orange-100',
    stickyBgClass: 'bg-orange-50 group-hover:bg-orange-100',
    nameClass: 'text-black font-semibold',
    badgeClass: 'bg-orange-200 text-black border border-orange-300 font-bold',
    borderLeftClass: 'border-l-[4px] border-l-orange-400',
    canvasBg: '#4E2408',
    canvasNameColor: '#FED7AA',
    canvasAccent: '#FB923C',
  },
  AM: {
    label: 'AM',
    order: 5,
    trClass: 'bg-amber-50 hover:bg-amber-100',
    stickyBgClass: 'bg-amber-50 group-hover:bg-amber-100',
    nameClass: 'text-black font-semibold',
    badgeClass: 'bg-amber-200 text-black border border-amber-300 font-bold',
    borderLeftClass: 'border-l-[4px] border-l-amber-400',
    canvasBg: '#402A07',
    canvasNameColor: '#FDE68A',
    canvasAccent: '#FBBF24',
  },
  SR_MPO: {
    label: 'Sr. MPO',
    order: 6,
    trClass: 'bg-slate-50 hover:bg-slate-100',
    stickyBgClass: 'bg-slate-50 group-hover:bg-slate-100',
    nameClass: 'text-black font-normal',
    badgeClass: 'text-black font-medium',
    borderLeftClass: '',
    canvasBg: '#091322',
    canvasNameColor: '#E8F0FA',
    canvasAccent: '',
  },
  MPO: {
    label: 'MPO',
    order: 7,
    trClass: 'bg-slate-50 hover:bg-slate-100',
    stickyBgClass: 'bg-slate-50 group-hover:bg-slate-100',
    nameClass: 'text-black font-normal',
    badgeClass: 'text-black font-medium',
    borderLeftClass: '',
    canvasBg: '#091322',
    canvasNameColor: '#E8F0FA',
    canvasAccent: '',
  },
  OTHER: {
    label: 'Other',
    order: 8,
    trClass: 'bg-slate-50 hover:bg-slate-100',
    stickyBgClass: 'bg-slate-50 group-hover:bg-slate-100',
    nameClass: 'text-black font-medium',
    badgeClass: 'bg-slate-600/30 text-black border border-slate-500/40 font-medium',
    borderLeftClass: 'border-l-[4px] border-l-slate-500/60',
    canvasBg: '#091322',
    canvasNameColor: '#E2ECF9',
    canvasAccent: '#94A3B8',
  },
};

function isSeniorPrefix(designation: string | undefined): boolean {
  return /\b(sr\.?|senior)\b/i.test(normalizeText(designation));
}

function getDetailedRoleKey(designation: string | undefined): DetailedRoleKey {
  const clean = normalizeText(designation);
  if (!clean) return 'OTHER';
  if (isRscDesignation(clean)) return 'RSC';
  if (isAsmDesignation(clean)) return 'ASM';
  if (isRsmDesignation(clean)) return 'RSM';
  if (isAmDesignation(clean)) return isSeniorPrefix(clean) ? 'SR_AM' : 'AM';
  if (isMpoDesignation(clean)) return isSeniorPrefix(clean) ? 'SR_MPO' : 'MPO';
  return 'OTHER';
}

function isMemberActive(member?: Member): boolean {
  if (!member) return true;
  return member.active !== false && member.isActive !== false;
}

function isLeaderRole(roleKey: DetailedRoleKey): boolean {
  return (
    roleKey === 'AM' ||
    roleKey === 'SR_AM' ||
    roleKey === 'ASM' ||
    roleKey === 'RSC' ||
    roleKey === 'RSM'
  );
}

function isAreaLeaderRole(roleKey: DetailedRoleKey): boolean {
  return roleKey === 'AM' || roleKey === 'SR_AM';
}

function isDepotLeaderRole(roleKey: DetailedRoleKey): boolean {
  return roleKey === 'ASM' || roleKey === 'RSC' || roleKey === 'RSM';
}

function normalizeAreaMatchKey(raw?: string): string {
  return normalizeText(raw)
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveCanonicalDepotKey(rawDepot?: string, rawArea?: string): string {
  const depotCombined = `${normalizeDepotGroupKey(rawDepot)} ${normalizeText(rawDepot).toLowerCase()} ${normalizeText(rawArea).toLowerCase()}`;
  for (const preferred of PREFERRED_DEPOT_ORDER) {
    if (depotCombined.includes(preferred)) return preferred;
  }
  const normalized = normalizeDepotGroupKey(rawDepot);
  if (normalized && normalized !== 'unassigned' && normalized !== 'other') {
    return normalized;
  }
  return 'other';
}

function getDepotDisplayLabel(depotKey: string, fallbackRaw?: string): string {
  if (DEPOT_DISPLAY_NAMES[depotKey]) return DEPOT_DISPLAY_NAMES[depotKey];
  const clean = normalizeText(fallbackRaw);
  if (clean && clean.toLowerCase() !== 'unassigned') return clean;
  return 'Others';
}

function compareDepotKeys(aKey: string, bKey: string): number {
  const aIdx = PREFERRED_DEPOT_ORDER.indexOf(aKey as (typeof PREFERRED_DEPOT_ORDER)[number]);
  const bIdx = PREFERRED_DEPOT_ORDER.indexOf(bKey as (typeof PREFERRED_DEPOT_ORDER)[number]);
  const aRank = aIdx >= 0 ? aIdx : 99;
  const bRank = bIdx >= 0 ? bIdx : 99;
  if (aRank !== bRank) return aRank - bRank;
  return aKey.localeCompare(bKey);
}

function matchesRoleFilter(roleKey: DetailedRoleKey, filter: RoleFilterValue): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'MPO_GROUP') return roleKey === 'MPO' || roleKey === 'SR_MPO' || roleKey === 'OTHER';
  if (filter === 'AM_GROUP') return roleKey === 'AM' || roleKey === 'SR_AM';
  return roleKey === filter;
}

function readStoredForecast(monthKey: string): StoredForecastConfig {
  try {
    const raw = localStorage.getItem(`${NATIONAL_FORECAST_PREFIX}${monthKey}`);
    if (!raw) return { growthPct: 0, targets: {} };
    const parsed = JSON.parse(raw) as Partial<StoredForecastConfig>;
    const growthPct = Number.isFinite(Number(parsed?.growthPct)) ? Number(parsed.growthPct) : 0;
    const targets: Record<string, number> = {};
    if (parsed?.targets && typeof parsed.targets === 'object') {
      for (const [k, v] of Object.entries(parsed.targets)) {
        const num = Number(v);
        if (k && Number.isFinite(num) && num >= 0) {
          targets[k] = num;
        }
      }
    }
    const parsedMaxDay = Number(parsed?.maxDay);
    const maxDay =
      Number.isFinite(parsedMaxDay) && parsedMaxDay >= 1
        ? Math.min(31, Math.round(parsedMaxDay))
        : undefined;
    return maxDay !== undefined ? { growthPct, targets, maxDay } : { growthPct, targets };
  } catch {
    return { growthPct: 0, targets: {} };
  }
}

function writeStoredForecast(monthKey: string, cfg: StoredForecastConfig): void {
  try {
    const storageKey = `${NATIONAL_FORECAST_PREFIX}${monthKey}`;
    const hasCustomTargets = Object.keys(cfg.targets).length > 0;
    const hasCustomMaxDay = typeof cfg.maxDay === 'number' && cfg.maxDay !== 7;
    if (!hasCustomTargets && (!cfg.growthPct || cfg.growthPct === 0) && !hasCustomMaxDay) {
      localStorage.removeItem(storageKey);
    } else {
      localStorage.setItem(storageKey, JSON.stringify(cfg));
    }
  } catch {
    // Ignore storage quota errors
  }
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

function getDaysInYearMonth(yearMonth: string): number {
  const m = /^(\d{4})-(\d{2})$/.exec(String(yearMonth || '').trim());
  if (!m) return 31;
  const year = Number.parseInt(m[1], 10);
  const monthIdx = Number.parseInt(m[2], 10) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(monthIdx) || monthIdx < 0 || monthIdx > 11) {
    return 31;
  }
  return new Date(year, monthIdx + 1, 0).getDate();
}

function formatDayColLabel(yearMonth: string, day: number): string {
  const m = /^(\d{4})-(\d{2})$/.exec(String(yearMonth || '').trim());
  if (!m) return String(day);
  const year = Number.parseInt(m[1], 10);
  const monthIdx = Number.parseInt(m[2], 10) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(monthIdx) || monthIdx < 0 || monthIdx > 11) {
    return String(day);
  }
  return `${day}-${SHORT_MONTHS[monthIdx]}-${String(year).slice(-2)}`;
}

function buildMonthDays(yearMonth: string, maxDayLimit = 7): MonthDayDef[] {
  const m = /^(\d{4})-(\d{2})$/.exec(String(yearMonth || '').trim());
  if (!m) return [];
  const year = Number.parseInt(m[1], 10);
  const monthIdx = Number.parseInt(m[2], 10) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(monthIdx) || monthIdx < 0 || monthIdx > 11) {
    return [];
  }
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const maxDay = Math.min(Math.max(1, Math.round(maxDayLimit)), daysInMonth);
  const monLabel = SHORT_MONTHS[monthIdx];
  const yrShort = String(year).slice(-2);
  const out: MonthDayDef[] = [];
  for (let day = 1; day <= maxDay; day += 1) {
    const dow = new Date(year, monthIdx, day).getDay();
    out.push({
      day,
      label: `${day}-${monLabel}-${yrShort}`,
      isFriday: dow === 5,
    });
  }
  return out;
}

function addDailyMap(target: Record<number, number>, src: Record<number, number>): void {
  for (const [k, v] of Object.entries(src)) {
    if (!v) continue;
    const day = Number(k);
    target[day] = (target[day] || 0) + v;
  }
}

function fmtNum(n: number): string {
  return Math.round(n).toLocaleString('en-IN');
}

function fmtPct(collected: number, target: number): string {
  if (target <= 0) return collected > 0 ? '100%' : '0%';
  return `${Math.round((collected / target) * 100)}%`;
}

function escapeCsvCell(value: string | number): string {
  const s = String(value ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export const NationalForecastTab: React.FC<NationalForecastTabProps> = ({
  members,
  monthlySales,
  submissions,
  selectedMonth,
  onSelectMonth,
  adjResetNonce = 0,
  onSheetPrefsChange,
}) => {
  const activeMonth = selectedMonth || currentYearMonth();
  const prevMonth = useMemo(() => shiftYearMonth(activeMonth, -1), [activeMonth]);
  const daysInActiveMonth = useMemo(() => getDaysInYearMonth(activeMonth), [activeMonth]);

  const [depotFilter, setDepotFilter] = useState<string>('ALL');
  const [roleFilter, setRoleFilter] = useState<RoleFilterValue>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [editingRowKey, setEditingRowKey] = useState<string | null>(null);
  const [rowDraft, setRowDraft] = useState<string>('');
  const [showDayWise, setShowDayWise] = useState(true);
  const [forecastConfig, setForecastConfig] = useState<StoredForecastConfig>(() =>
    readStoredForecast(activeMonth)
  );
  const [growthDraft, setGrowthDraft] = useState<string>(String(readStoredForecast(activeMonth).growthPct));
  const [showResetNotice, setShowResetNotice] = useState(false);

  const effectiveMaxDay = useMemo(() => {
    const raw = typeof forecastConfig.maxDay === 'number' ? forecastConfig.maxDay : 7;
    return Math.min(Math.max(1, Math.round(raw)), daysInActiveMonth);
  }, [forecastConfig.maxDay, daysInActiveMonth]);

  const monthDays = useMemo(
    () => buildMonthDays(activeMonth, effectiveMaxDay),
    [activeMonth, effectiveMaxDay]
  );

  const nextDayLabel = useMemo(
    () =>
      effectiveMaxDay < daysInActiveMonth
        ? formatDayColLabel(activeMonth, effectiveMaxDay + 1)
        : null,
    [activeMonth, effectiveMaxDay, daysInActiveMonth]
  );

  useEffect(() => {
    const loaded = readStoredForecast(activeMonth);
    setForecastConfig(loaded);
    setGrowthDraft(String(loaded.growthPct || 0));
    setEditingRowKey(null);
    setRowDraft('');
  }, [activeMonth, adjResetNonce]);

  const persistForecast = (next: StoredForecastConfig) => {
    setForecastConfig(next);
    writeStoredForecast(activeMonth, next);
    onSheetPrefsChange?.();
  };

  const handleApplyGrowth = () => {
    const parsed = Number.parseFloat(growthDraft);
    const clean = Number.isFinite(parsed) ? Math.max(-99, Math.min(500, parsed)) : 0;
    setGrowthDraft(String(clean));
    persistForecast({ ...forecastConfig, growthPct: clean });
  };

  const handleTargetChange = (rowKey: string, rawVal: string) => {
    const trimmed = rawVal.trim();
    const nextTargets = { ...forecastConfig.targets };
    if (!trimmed) {
      delete nextTargets[rowKey];
    } else {
      const cleaned = trimmed.replace(/,/g, '');
      const num = Number.parseFloat(cleaned);
      if (!Number.isFinite(num) || num < 0) return;
      nextTargets[rowKey] = Math.round(num);
    }
    persistForecast({ ...forecastConfig, targets: nextTargets });
  };

  const handleStartRowEdit = (row: ForecastDisplayRow) => {
    setEditingRowKey(row.rowKey);
    setRowDraft(row.forecast > 0 ? String(Math.round(row.forecast)) : '');
  };

  const handleSaveRowEdit = (rowKey: string) => {
    handleTargetChange(rowKey, rowDraft);
    emitActivitySms(
      'edit',
      'Forecast Updated',
      `Forecast target updated for ${formatDisplayMonth(activeMonth)}.`
    );
    setEditingRowKey(null);
    setRowDraft('');
  };

  const handleCancelRowEdit = () => {
    setEditingRowKey(null);
    setRowDraft('');
  };

  const handleAddDayColumn = () => {
    if (effectiveMaxDay >= daysInActiveMonth) return;
    const nextMaxDay = effectiveMaxDay + 1;
    persistForecast({ ...forecastConfig, maxDay: nextMaxDay });
  };

  const handleRemoveDayColumn = () => {
    if (effectiveMaxDay <= 7) return;
    const nextMaxDay = effectiveMaxDay - 1;
    persistForecast({
      ...forecastConfig,
      maxDay: nextMaxDay === 7 ? undefined : nextMaxDay,
    });
  };

  const handleResetMonth = () => {
    const empty: StoredForecastConfig = { growthPct: 0, targets: {} };
    setGrowthDraft('0');
    persistForecast(empty);
    setShowResetNotice(true);
    window.setTimeout(() => setShowResetNotice(false), 1800);
  };

  const memberByCode = useMemo(() => {
    const map = new Map<string, Member>();
    for (const m of members) {
      const ck = normalizeCodeKey(m.code);
      if (!ck) continue;
      const prev = map.get(ck);
      if (!prev || (!isMemberActive(prev) && isMemberActive(m))) {
        map.set(ck, m);
      }
    }
    return map;
  }, [members]);

  const memberByName = useMemo(() => {
    const map = new Map<string, Member>();
    for (const m of members) {
      const nk = normalizeText(m.name).toLowerCase();
      if (!nk) continue;
      const prev = map.get(nk);
      if (!prev || (!isMemberActive(prev) && isMemberActive(m))) {
        map.set(nk, m);
      }
    }
    return map;
  }, [members]);

  const prevMonthSales = useMemo(
    () =>
      monthlySales.filter(
        (s) => s.yearMonth === prevMonth && (Number(s.tpPlusVat) > 0 || Number(s.tpSales) > 0)
      ),
    [monthlySales, prevMonth]
  );

  const monthApprovedSubs = useMemo(
    () =>
      submissions.filter((s) => {
        if (s.approvalStatus !== 'APPROVED') return false;
        const dateStr = String(s.date || '').trim();
        if (dateStr.slice(0, 7) !== activeMonth) return false;
        const dm = /^\d{4}-\d{2}-(\d{2})/.exec(dateStr);
        if (!dm) return false;
        const day = Number.parseInt(dm[1], 10);
        return Number.isFinite(day) && day >= 1 && day <= effectiveMaxDay;
      }),
    [submissions, activeMonth, effectiveMaxDay]
  );

  const hasPrevMonthSales = prevMonthSales.length > 0;

  // Build base staff + leader records with previous month sales and current month collection
  const { allMemberRows, availableDepots } = useMemo(() => {
    const map = new Map<string, ForecastDisplayRow>();
    const depotLabels = new Map<string, string>();

    const registerDepot = (key: string, raw?: string) => {
      if (!depotLabels.has(key)) {
        depotLabels.set(key, getDepotDisplayLabel(key, raw));
      }
    };

    const seedRow = (
      matched: Member | undefined,
      fallback?: {
        code?: string;
        name?: string;
        designation?: string;
        area?: string;
        depot?: string;
      }
    ): ForecastDisplayRow | undefined => {
      if (matched && !isMemberActive(matched)) return undefined;
      const codeRaw = normalizeText(matched?.code) || normalizeText(fallback?.code);
      const nameRaw = normalizeText(matched?.name) || normalizeText(fallback?.name);
      const ck = normalizeCodeKey(codeRaw);
      const nk = nameRaw.toLowerCase();
      const rowKey = matched
        ? normalizeCodeKey(matched.code) || `member:${matched.id}`
        : ck || `name:${nk}`;
      if (!rowKey) return undefined;
      const existing = map.get(rowKey);
      if (existing) return existing;

      const desigRaw = normalizeText(matched?.designation) || normalizeText(fallback?.designation);
      const roleKey = getDetailedRoleKey(desigRaw);
      const rawDepot = normalizeText(matched?.depot) || normalizeText(fallback?.depot);
      const rawArea = normalizeText(matched?.area) || normalizeText(fallback?.area);
      const depotKey = resolveCanonicalDepotKey(rawDepot, rawArea);
      const depotLabel = getDepotDisplayLabel(depotKey, rawDepot);
      registerDepot(depotKey, rawDepot);

      const created: ForecastDisplayRow = {
        rowKey,
        rowKind: 'member',
        code: codeRaw || '-',
        name: nameRaw || 'Unknown',
        designation: desigRaw || (roleKey === 'OTHER' ? 'Staff' : ROLE_STYLES[roleKey].label),
        roleKey,
        area: rawArea || depotLabel,
        depotKey,
        depotLabel,
        prevSales: 0,
        forecast: 0,
        hasCustomTarget: false,
        collection: 0,
        dailyCollections: {},
        memberCount: 1,
      };
      map.set(rowKey, created);
      return created;
    };

    if (hasPrevMonthSales) {
      for (const sale of prevMonthSales) {
        const ck = normalizeCodeKey(sale.code);
        const nk = normalizeText(sale.name).toLowerCase();
        const matched = (ck && memberByCode.get(ck)) || (nk && memberByName.get(nk)) || undefined;
        const row = seedRow(matched, {
          code: sale.code,
          name: sale.name,
          designation: sale.designation,
          area: sale.area || sale.market,
          depot: sale.zone,
        });
        if (row) {
          row.prevSales += getSalesRecordAmount(sale);
        }
      }
      for (const m of members) {
        if (m.active === false || m.isActive === false) continue;
        if (isDistributionMember(m)) continue;
        if (isLeaderRole(getDetailedRoleKey(m.designation))) {
          seedRow(m);
        }
      }
    } else {
      for (const m of members) {
        if (m.active === false || m.isActive === false) continue;
        if (isDistributionMember(m)) continue;
        if (getDetailedRoleKey(m.designation) === 'OTHER') continue;
        seedRow(m);
      }
    }

    // Add current month approved collections
    for (const s of monthApprovedSubs) {
      const ck = normalizeCodeKey(s.code);
      const nk = normalizeText(s.name).toLowerCase();
      const matched = (ck && memberByCode.get(ck)) || (nk && memberByName.get(nk)) || undefined;
      if (matched && !isMemberActive(matched)) continue;
      const row = seedRow(matched, {
        code: s.code,
        name: s.name,
        designation: s.designation,
        area: s.area,
        depot: s.depot,
      });
      if (row) {
        const amt = Number(s.amount) || 0;
        row.collection += amt;
        const dm = /^\d{4}-\d{2}-(\d{2})/.exec(String(s.date || '').trim());
        if (dm) {
          const day = Number.parseInt(dm[1], 10);
          if (Number.isFinite(day) && day >= 1 && day <= 31) {
            row.dailyCollections[day] = (row.dailyCollections[day] || 0) + amt;
          }
        }
      }
    }

    // Compute each row's forecast target (custom override or prevSales * (1 + growthPct/100))
    const factor = 1 + (Number(forecastConfig.growthPct) || 0) / 100;
    for (const row of map.values()) {
      const hasCustom = Object.prototype.hasOwnProperty.call(forecastConfig.targets, row.rowKey);
      if (hasCustom) {
        row.forecast = forecastConfig.targets[row.rowKey];
        row.hasCustomTarget = true;
      } else {
        row.forecast = row.prevSales > 0 ? Math.max(0, Math.round(row.prevSales * factor)) : 0;
        row.hasCustomTarget = false;
      }
    }

    const sortedDepots = Array.from(depotLabels.entries())
      .map(([key, label]) => ({ key, label }))
      .sort((a, b) => compareDepotKeys(a.key, b.key));

    return {
      allMemberRows: Array.from(map.values()),
      availableDepots: sortedDepots,
    };
  }, [
    members,
    prevMonthSales,
    hasPrevMonthSales,
    monthApprovedSubs,
    forecastConfig,
    memberByCode,
    memberByName,
  ]);

  const searchNorm = searchQuery.trim().toLowerCase();

  const depotLeaderCoversDepot = (leader: ForecastDisplayRow, targetDepotKey: string): boolean => {
    const rawMember =
      memberByCode.get(normalizeCodeKey(leader.code)) ||
      memberByName.get(leader.name.toLowerCase());
    const fullDepotText = normalizeText(rawMember?.depot || leader.depotLabel).toLowerCase();
    if (
      !fullDepotText ||
      fullDepotText === 'all' ||
      fullDepotText === 'all depots' ||
      fullDepotText === 'division' ||
      fullDepotText === 'head office'
    ) {
      return true;
    }
    const tokens = fullDepotText
      .split(/[,/&+|]+/)
      .map((t) => resolveCanonicalDepotKey(t.trim(), ''))
      .filter((t) => t && t !== 'other');
    if (tokens.length > 0) {
      return tokens.includes(targetDepotKey);
    }
    return leader.depotKey === targetDepotKey;
  };

  // Roll up MPO/Sr. MPO forecasts & collections into AM/Sr. AM (by Area) and ASM/RSC/RSM (by Depot)
  // Ordered strictly: Rangpur -> Gaibandha -> Rajshahi -> Dinajpur -> Others
  const { groupedRows, totals, displayedStaffCount } = useMemo(() => {
    const baseStaffRows = allMemberRows.filter((r) => !isLeaderRole(r.roleKey));
    const areaLeadersAll = allMemberRows.filter((r) => isAreaLeaderRole(r.roleKey));
    const depotLeadersAll = allMemberRows.filter((r) => isDepotLeaderRole(r.roleKey));

    const depotScopedBase = baseStaffRows.filter((r) =>
      depotFilter === 'ALL' ? true : r.depotKey === depotFilter
    );

    const matchesSearch = (r: ForecastDisplayRow): boolean => {
      if (!searchNorm) return true;
      return [r.code, r.name, r.designation, r.area, r.depotLabel]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(searchNorm);
    };

    const visibleBaseRows = depotScopedBase.filter(matchesSearch);
    const visibleBaseKeySet = new Set(visibleBaseRows.map((r) => r.rowKey));

    const depotSet = new Set<string>();
    const depotNameMap = new Map<string, string>();
    const ensureDepot = (key: string, label?: string) => {
      if (depotFilter !== 'ALL' && key !== depotFilter) return;
      depotSet.add(key);
      if (!depotNameMap.has(key)) {
        depotNameMap.set(key, getDepotDisplayLabel(key, label));
      }
    };

    for (const r of depotScopedBase) ensureDepot(r.depotKey, r.depotLabel);
    for (const l of areaLeadersAll) {
      if (l.prevSales > 0 || l.collection > 0 || l.forecast > 0 || depotFilter === 'ALL' || l.depotKey === depotFilter) {
        ensureDepot(l.depotKey, l.depotLabel);
      }
    }
    for (const l of depotLeadersAll) {
      if (l.prevSales > 0 || l.collection > 0 || l.forecast > 0 || depotFilter === 'ALL' || l.depotKey === depotFilter) {
        ensureDepot(l.depotKey, l.depotLabel);
      }
    }

    const sortedDepotKeys = Array.from(depotSet).sort(compareDepotKeys);
    const out: ForecastDisplayRow[] = [];

    let grandPrevSales = 0;
    let grandForecast = 0;
    let grandCollection = 0;
    const grandDaily: Record<number, number> = {};
    let baseStaffShownCount = 0;
    let leaderRowsShownCount = 0;
    const countedDirectRowKeys = new Set<string>();

    const addToGrandOnce = (r: ForecastDisplayRow) => {
      if (countedDirectRowKeys.has(r.rowKey)) return;
      countedDirectRowKeys.add(r.rowKey);
      grandPrevSales += r.prevSales;
      grandForecast += r.forecast;
      grandCollection += r.collection;
      addDailyMap(grandDaily, r.dailyCollections);
    };

    for (const depotKey of sortedDepotKeys) {
      const depotLabel = depotNameMap.get(depotKey) || getDepotDisplayLabel(depotKey);
      const depotBaseAll = depotScopedBase.filter((r) => r.depotKey === depotKey);
      const depotAreaLeaders = areaLeadersAll.filter((l) => l.depotKey === depotKey);
      const depotLeadersMatched = depotLeadersAll.filter((l) =>
        depotLeaderCoversDepot(l, depotKey)
      );

      let depotPrev = 0;
      let depotForecast = 0;
      let depotCollection = 0;
      const depotDaily: Record<number, number> = {};
      for (const r of depotBaseAll) {
        depotPrev += r.prevSales;
        depotForecast += r.forecast;
        depotCollection += r.collection;
        addDailyMap(depotDaily, r.dailyCollections);
      }
      for (const al of depotAreaLeaders) {
        depotPrev += al.prevSales;
        depotForecast += al.forecast;
        depotCollection += al.collection;
        addDailyMap(depotDaily, al.dailyCollections);
      }

      const areaBuckets = new Map<
        string,
        { label: string; mpos: ForecastDisplayRow[]; leaders: ForecastDisplayRow[] }
      >();
      const getOrCreateArea = (rawArea: string) => {
        const cleanLabel = normalizeText(rawArea) || depotLabel;
        const normKey = normalizeAreaMatchKey(cleanLabel) || normalizeAreaMatchKey(depotLabel);
        let bucket = areaBuckets.get(normKey);
        if (!bucket) {
          bucket = { label: cleanLabel, mpos: [], leaders: [] };
          areaBuckets.set(normKey, bucket);
        }
        return bucket;
      };

      for (const m of depotBaseAll) {
        getOrCreateArea(m.area).mpos.push(m);
      }

      for (const al of depotAreaLeaders) {
        const areaTokens = normalizeText(al.area)
          .split(/[,/&+]+/)
          .map((t) => normalizeAreaMatchKey(t))
          .filter(Boolean);
        let matchedAny = false;
        for (const [normKey, bucket] of areaBuckets.entries()) {
          if (areaTokens.includes(normKey)) {
            bucket.leaders.push(al);
            matchedAny = true;
          }
        }
        if (!matchedAny && (al.prevSales > 0 || al.collection > 0 || al.forecast > 0 || roleFilter === 'AM_GROUP')) {
          getOrCreateArea(al.area).leaders.push(al);
        }
      }

      const sortedAreaEntries = Array.from(areaBuckets.values()).sort((a, b) =>
        a.label.localeCompare(b.label)
      );

      let depotRowsEmitted = false;
      const showMpoRows = roleFilter === 'ALL' || roleFilter === 'MPO_GROUP';
      const showAmRows = roleFilter === 'ALL' || roleFilter === 'AM_GROUP';

      for (const bucket of sortedAreaEntries) {
        bucket.mpos.sort((a, b) => {
          const ro = ROLE_STYLES[a.roleKey].order - ROLE_STYLES[b.roleKey].order;
          if (ro !== 0) return ro;
          return a.name.localeCompare(b.name);
        });

        let areaPrev = 0;
        let areaForecast = 0;
        let areaCollection = 0;
        const areaDaily: Record<number, number> = {};
        for (const m of bucket.mpos) {
          areaPrev += m.prevSales;
          areaForecast += m.forecast;
          areaCollection += m.collection;
          addDailyMap(areaDaily, m.dailyCollections);
        }

        const visibleMposInArea = showMpoRows
          ? bucket.mpos.filter((m) => visibleBaseKeySet.has(m.rowKey))
          : [];
        for (const m of visibleMposInArea) {
          out.push(m);
          addToGrandOnce(m);
          baseStaffShownCount += 1;
          depotRowsEmitted = true;
        }

        if (showAmRows) {
          if (bucket.leaders.length > 0) {
            bucket.leaders.sort((a, b) => {
              const ro = ROLE_STYLES[a.roleKey].order - ROLE_STYLES[b.roleKey].order;
              if (ro !== 0) return ro;
              return a.name.localeCompare(b.name);
            });
            for (const al of bucket.leaders) {
              const leaderDaily: Record<number, number> = {};
              addDailyMap(leaderDaily, areaDaily);
              addDailyMap(leaderDaily, al.dailyCollections);
              const leaderRow: ForecastDisplayRow = {
                rowKey: `area-leader:${depotKey}:${bucket.label}:${al.rowKey}`,
                rowKind: 'area_subtotal',
                code: al.code,
                name: al.name,
                designation: al.designation,
                roleKey: al.roleKey,
                area: bucket.label,
                depotKey,
                depotLabel,
                prevSales: areaPrev + al.prevSales,
                forecast: areaForecast + al.forecast,
                hasCustomTarget: al.hasCustomTarget,
                collection: areaCollection + al.collection,
                dailyCollections: leaderDaily,
                memberCount: bucket.mpos.length,
              };
              if (visibleMposInArea.length > 0 || matchesSearch(leaderRow) || roleFilter === 'AM_GROUP') {
                out.push(leaderRow);
                addToGrandOnce(al);
                if (visibleMposInArea.length === 0) {
                  for (const m of bucket.mpos) addToGrandOnce(m);
                }
                leaderRowsShownCount += 1;
                depotRowsEmitted = true;
              }
            }
          } else if (roleFilter === 'ALL' && visibleMposInArea.length > 0) {
            out.push({
              rowKey: `area-sub:${depotKey}:${bucket.label}`,
              rowKind: 'area_subtotal',
              code: '',
              name: `Total — ${bucket.label} (${bucket.mpos.length})`,
              designation: 'Area Total',
              roleKey: 'OTHER',
              area: bucket.label,
              depotKey,
              depotLabel,
              prevSales: areaPrev,
              forecast: areaForecast,
              hasCustomTarget: false,
              collection: areaCollection,
              dailyCollections: areaDaily,
              memberCount: bucket.mpos.length,
            });
          }
        }
      }

      const footerOrder: Record<DetailedRoleKey, number> = {
        ASM: 1,
        RSC: 2,
        RSM: 3,
        SR_AM: 4,
        AM: 5,
        SR_MPO: 6,
        MPO: 7,
        OTHER: 8,
      };
      const matchingDepotLeaders = depotLeadersMatched
        .filter((l) => matchesRoleFilter(l.roleKey, roleFilter))
        .sort((a, b) => {
          const diff = footerOrder[a.roleKey] - footerOrder[b.roleKey];
          if (diff !== 0) return diff;
          return a.name.localeCompare(b.name);
        });

      const showDepotLeaders =
        roleFilter === 'ALL' ||
        roleFilter === 'ASM' ||
        roleFilter === 'RSC' ||
        roleFilter === 'RSM';

      if (showDepotLeaders && matchingDepotLeaders.length > 0) {
        for (const dl of matchingDepotLeaders) {
          const dlDaily: Record<number, number> = {};
          addDailyMap(dlDaily, depotDaily);
          addDailyMap(dlDaily, dl.dailyCollections);
          const leaderRow: ForecastDisplayRow = {
            rowKey: `depot-leader:${depotKey}:${dl.rowKey}`,
            rowKind: 'depot_subtotal',
            code: dl.code,
            name: dl.name,
            designation: dl.designation,
            roleKey: dl.roleKey,
            area: depotLabel,
            depotKey,
            depotLabel,
            prevSales: depotPrev + dl.prevSales,
            forecast: depotForecast + dl.forecast,
            hasCustomTarget: dl.hasCustomTarget,
            collection: depotCollection + dl.collection,
            dailyCollections: dlDaily,
            memberCount: depotBaseAll.length,
          };
          if (depotRowsEmitted || matchesSearch(leaderRow) || roleFilter !== 'ALL') {
            out.push(leaderRow);
            addToGrandOnce(dl);
            if (!showMpoRows || (searchNorm && !depotRowsEmitted)) {
              for (const r of depotBaseAll) addToGrandOnce(r);
              for (const al of depotAreaLeaders) addToGrandOnce(al);
            }
            leaderRowsShownCount += 1;
            depotRowsEmitted = true;
          }
        }
      } else if (roleFilter === 'ALL' && depotRowsEmitted) {
        out.push({
          rowKey: `depot-sub:${depotKey}`,
          rowKind: 'depot_subtotal',
          code: '',
          name: `TOTAL ${depotLabel.toUpperCase()} (${depotBaseAll.length})`,
          designation: 'Depot Total',
          roleKey: 'OTHER',
          area: depotLabel,
          depotKey,
          depotLabel,
          prevSales: depotPrev,
          forecast: depotForecast,
          hasCustomTarget: false,
          collection: depotCollection,
          dailyCollections: depotDaily,
          memberCount: depotBaseAll.length,
        });
      }
    }

    const staffCountForFooter =
      roleFilter === 'ALL' || roleFilter === 'MPO_GROUP'
        ? baseStaffShownCount
        : leaderRowsShownCount;

    return {
      groupedRows: out,
      totals: {
        prevSales: grandPrevSales,
        forecast: grandForecast,
        collection: grandCollection,
        remaining: grandForecast - grandCollection,
        daily: grandDaily,
      },
      displayedStaffCount: staffCountForFooter,
    };
  }, [allMemberRows, depotFilter, roleFilter, searchNorm, memberByCode, memberByName]);

  const forecastPagination = useTablePagination(groupedRows, 20);


  const handleExportCsv = () => {
    const activeDays = showDayWise ? monthDays : [];
    const lines: string[] = [];
    lines.push(
      [
        'Code',
        'Employee Name',
        'Role',
        'Area',
        'Depot',
        `Last Month (${formatDisplayMonth(prevMonth)})`,
        'Forecast Target',
        ...activeDays.map((d) => d.label),
        'Collection',
        'Remaining',
        'Achievement %',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    for (const row of groupedRows) {
      const rem = row.forecast - row.collection;
      lines.push(
        [
          row.code,
          row.name,
          row.roleKey !== 'OTHER' ? ROLE_STYLES[row.roleKey].label : row.designation,
          row.area,
          row.depotLabel,
          Math.round(row.prevSales),
          Math.round(row.forecast),
          ...activeDays.map((d) => Math.round(row.dailyCollections[d.day] || 0)),
          Math.round(row.collection),
          Math.round(rem),
          fmtPct(row.collection, row.forecast),
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    lines.push(
      [
        'NATIONAL TOTAL',
        `${displayedStaffCount} Staff`,
        '',
        '',
        '',
        Math.round(totals.prevSales),
        Math.round(totals.forecast),
        ...activeDays.map((d) => Math.round(totals.daily[d.day] || 0)),
        Math.round(totals.collection),
        Math.round(totals.remaining),
        fmtPct(totals.collection, totals.forecast),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `national-forecast-${activeMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPng = () => {
    const activeDays = showDayWise ? monthDays : [];
    const dayStartCol = 7;
    const dayEndCol = dayStartCol + activeDays.length;
    const headers = [
      'Code',
      'Employee Name',
      'Role',
      'Area',
      'Depot',
      'Last Month',
      'Forecast',
      ...activeDays.map((d) => d.label),
      'Collection',
      'Remaining',
      'Ach. %',
    ];
    const colWidths = [
      72,
      196,
      72,
      118,
      96,
      98,
      100,
      ...activeDays.map(() => 74),
      100,
      98,
      68,
    ];
    const rowH = 28;
    const headerH = 68;
    const tableHeaderH = 34;
    const padX = 20;
    const padY = 20;
    const tableW = colWidths.reduce((a, b) => a + b, 0);
    const canvasW = tableW + padX * 2;
    const canvasH = padY * 2 + headerH + tableHeaderH + (groupedRows.length + 1) * rowH + 16;
    const scale = canvasW > 2400 ? 1.25 : 2;

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(canvasW * scale);
    canvas.height = Math.round(canvasH * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(scale, scale);

    ctx.fillStyle = '#070E1A';
    ctx.fillRect(0, 0, canvasW, canvasH);

    ctx.fillStyle = '#F8FBFF';
    ctx.font = 'bold 20px Inter, system-ui, sans-serif';
    ctx.fillText(`National Forecast — ${formatDisplayMonth(activeMonth)}`, padX, padY + 24);
    ctx.fillStyle = '#8FA8C8';
    ctx.font = '12px Inter, system-ui, sans-serif';
    ctx.fillText(
      `Last Month (${formatDisplayMonth(prevMonth)}): ৳${fmtNum(totals.prevSales)} · Forecast: ৳${fmtNum(totals.forecast)} · Collection: ৳${fmtNum(totals.collection)} (${fmtPct(totals.collection, totals.forecast)})`,
      padX,
      padY + 46
    );

    let y = padY + headerH;
    ctx.fillStyle = '#0D2240';
    ctx.fillRect(padX, y, tableW, tableHeaderH);

    ctx.font = 'bold 11px Inter, system-ui, sans-serif';
    let hx = padX;
    headers.forEach((h, i) => {
      const w = colWidths[i];
      const isDayCol = i >= dayStartCol && i < dayEndCol;
      const dayDef = isDayCol ? activeDays[i - dayStartCol] : undefined;
      if (isDayCol) {
        ctx.fillStyle = dayDef?.isFriday ? '#FFFF00' : '#FFFFFF';
        ctx.fillRect(hx, y, w, tableHeaderH);
        ctx.strokeStyle = '#334155';
        ctx.strokeRect(hx, y, w, tableHeaderH);
        ctx.fillStyle = '#0A101D';
        ctx.textAlign = 'center';
        ctx.fillText(h, hx + w / 2, y + 21);
      } else {
        ctx.strokeStyle = '#243B5E';
        ctx.strokeRect(hx, y, w, tableHeaderH);
        const rightAlign = i >= 5;
        ctx.fillStyle = i === 6 ? '#00D4FF' : i === dayEndCol ? '#34F59B' : '#D7E6F9';
        ctx.textAlign = rightAlign ? 'right' : 'left';
        ctx.fillText(h, rightAlign ? hx + w - 7 : hx + 7, y + 21);
      }
      hx += w;
    });
    y += tableHeaderH;

    groupedRows.forEach((row) => {
      const isDepotSub = row.rowKind === 'depot_subtotal';
      const isAreaSub = row.rowKind === 'area_subtotal';
      const isNamedLeader = (isDepotSub || isAreaSub) && row.roleKey !== 'OTHER';
      const style = ROLE_STYLES[row.roleKey];

      ctx.fillStyle = isNamedLeader
        ? style.canvasBg
        : isDepotSub
          ? '#0E3A5E'
          : isAreaSub
            ? '#123D2B'
            : style.canvasBg;
      ctx.fillRect(padX, y, tableW, rowH);

      if (style.canvasAccent && (isNamedLeader || (!isDepotSub && !isAreaSub))) {
        ctx.fillStyle = style.canvasAccent;
        ctx.fillRect(padX, y, 4, rowH);
      }

      ctx.strokeStyle = isNamedLeader
        ? style.canvasAccent
        : isDepotSub
          ? '#38BDF8'
          : isAreaSub
            ? '#34D399'
            : '#1B3352';
      ctx.beginPath();
      ctx.moveTo(padX, y + rowH);
      ctx.lineTo(padX + tableW, y + rowH);
      ctx.stroke();

      const rem = row.forecast - row.collection;
      const cells = [
        row.code,
        row.name,
        isNamedLeader ? style.label : isDepotSub || isAreaSub ? row.designation : style.label,
        row.area,
        row.depotLabel,
        fmtNum(row.prevSales),
        fmtNum(row.forecast),
        ...activeDays.map((d) => {
          const val = row.dailyCollections[d.day] || 0;
          return val > 0 ? fmtNum(val) : '-';
        }),
        fmtNum(row.collection),
        fmtNum(rem),
        fmtPct(row.collection, row.forecast),
      ];

      ctx.font =
        isDepotSub || isAreaSub
          ? 'bold 11px Inter, system-ui, sans-serif'
          : '11px Inter, system-ui, sans-serif';

      let cx = padX;
      cells.forEach((cell, cIdx) => {
        const w = colWidths[cIdx];
        const isDayCol = cIdx >= dayStartCol && cIdx < dayEndCol;
        const dayDef = isDayCol ? activeDays[cIdx - dayStartCol] : undefined;
        if (isDayCol && dayDef?.isFriday) {
          ctx.fillStyle = 'rgba(255, 255, 0, 0.08)';
          ctx.fillRect(cx, y, w, rowH);
        }
        const rightAlign = cIdx >= 5;
        ctx.textAlign = rightAlign ? 'right' : 'left';
        if (isNamedLeader && (cIdx === 1 || cIdx === 2)) {
          ctx.fillStyle = style.canvasNameColor;
        } else if (isDepotSub && !isNamedLeader) {
          ctx.fillStyle = '#7DD3FC';
        } else if (isAreaSub && !isNamedLeader) {
          ctx.fillStyle = '#6EE7B7';
        } else if (cIdx === 1) {
          ctx.fillStyle = style.canvasNameColor;
        } else if (cIdx === 6) {
          ctx.fillStyle = '#00D4FF';
        } else if (isDayCol) {
          ctx.fillStyle = cell !== '-' ? '#F0F7FF' : '#526B8A';
        } else if (cIdx === dayEndCol) {
          ctx.fillStyle = row.collection > 0 ? '#34F59B' : '#64748B';
        } else {
          ctx.fillStyle = '#E2ECF9';
        }
        const maxChars = Math.max(5, Math.floor((w - 10) / 6.5));
        const text = cell.length > maxChars ? `${cell.slice(0, maxChars - 1)}…` : cell;
        ctx.fillText(text, rightAlign ? cx + w - 6 : cx + (cIdx === 0 ? 10 : 7), y + 18);
        cx += w;
      });
      y += rowH;
    });

    ctx.fillStyle = '#123159';
    ctx.fillRect(padX, y, tableW, rowH);
    ctx.strokeStyle = '#00D4FF';
    ctx.strokeRect(padX, y, tableW, rowH);
    ctx.font = 'bold 11.5px Inter, system-ui, sans-serif';

    const footerCells = [
      'TOTAL',
      `${displayedStaffCount} Staff`,
      '',
      '',
      '',
      fmtNum(totals.prevSales),
      fmtNum(totals.forecast),
      ...activeDays.map((d) => {
        const val = totals.daily[d.day] || 0;
        return val > 0 ? fmtNum(val) : '-';
      }),
      fmtNum(totals.collection),
      fmtNum(totals.remaining),
      fmtPct(totals.collection, totals.forecast),
    ];

    let fx = padX;
    footerCells.forEach((cell, cIdx) => {
      const w = colWidths[cIdx];
      const rightAlign = cIdx >= 5;
      ctx.textAlign = rightAlign ? 'right' : 'left';
      ctx.fillStyle = cIdx === 6 ? '#00D4FF' : cIdx === dayEndCol ? '#34F59B' : '#FFFFFF';
      ctx.fillText(cell, rightAlign ? fx + w - 6 : fx + 7, y + 19);
      fx += w;
    });

    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `national-forecast-${activeMonth}.png`;
    a.click();
  };

  return (
    <div className="flex flex-col h-[calc(100dvh-112px)] md:h-[calc(100dvh-48px)] print:h-auto print:overflow-visible overflow-hidden space-y-1.5">
      {/* Header Controls */}
      <div className="shrink-0 z-30 flex flex-col gap-2 border-y border-slate-200 bg-white px-3 py-2 sm:px-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-sky-300 bg-sky-50 text-black">
              <TrendingUp className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold tracking-tight text-black truncate">
                National Forecast
              </h2>
              <p className="text-xs text-black truncate">
                {formatDisplayMonth(activeMonth)} · Base: {formatDisplayMonth(prevMonth)} Sales
                {forecastConfig.growthPct !== 0
                  ? ` (${forecastConfig.growthPct > 0 ? '+' : ''}${forecastConfig.growthPct}%)`
                  : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Month Switcher */}
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => onSelectMonth(shiftYearMonth(activeMonth, -1))}
                title="Previous Month"
                className="px-2 py-1.5 text-black hover:text-black cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-2 text-xs font-semibold text-black whitespace-nowrap">
                {formatDisplayMonth(activeMonth)}
              </span>
              <button
                type="button"
                onClick={() => onSelectMonth(shiftYearMonth(activeMonth, 1))}
                title="Next Month"
                className="px-2 py-1.5 text-black hover:text-black cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowDayWise((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                showDayWise
                  ? 'border-[#FFFF00]/70 bg-[#FFFF00]/15 text-black'
                  : 'border-slate-200 bg-slate-100 text-black hover:border-sky-500'
              }`}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              <span>Day-wise</span>
            </button>

            <button
              type="button"
              onClick={() => setIsEditing((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                isEditing
                  ? 'border-sky-500 bg-sky-50 text-black'
                  : 'border-slate-200 bg-slate-100 text-black hover:border-sky-500'
              }`}
            >
              {isEditing ? <Check className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
              <span>{isEditing ? 'Done Editing' : 'Edit Forecast'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-black hover:border-sky-500 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-black" />
              <span className="hidden sm:inline">CSV</span>
            </button>

            <button
              type="button"
              onClick={handleExportPng}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-black hover:border-sky-500 cursor-pointer"
            >
              <ImageDown className="h-3.5 w-3.5 text-black" />
              <span className="hidden sm:inline">PNG</span>
            </button>
          </div>
        </div>

        {/* Optional Growth % & Reset Toolbar (shown while editing) */}
        {isEditing && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-sky-300 bg-slate-50 px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-black">
              <span>Default growth vs {formatDisplayMonth(prevMonth)} sales:</span>
              <div className="inline-flex items-center gap-1.5">
                <input
                  type="number"
                  step="1"
                  min="-99"
                  max="500"
                  value={growthDraft}
                  onChange={(e) => setGrowthDraft(e.target.value)}
                  className="w-20 rounded border border-slate-300 bg-slate-50 px-2 py-1 text-right font-mono-num text-xs text-black focus:border-sky-500 focus:outline-none"
                />
                <span className="text-black">%</span>
                <button
                  type="button"
                  onClick={handleApplyGrowth}
                  className="rounded bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-700 cursor-pointer"
                >
                  Apply
                </button>
              </div>
              <span className="text-black">
                (You can also edit individual MPO/Sr. MPO targets right inside the table.)
              </span>
            </div>
            <div className="flex items-center gap-2">
              {showResetNotice && (
                <span className="text-xs font-medium text-black">Reset complete</span>
              )}
              <button
                type="button"
                onClick={handleResetMonth}
                className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-black hover:bg-rose-100 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset Month</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Scrollable Table with Sticky Header & Sticky Grand Total Footer */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden print:overflow-visible border-t border-slate-200 bg-white">
        {groupedRows.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center px-4 py-12 text-center">
            <TrendingUp className="h-9 w-9 text-black mb-2" />
            <p className="text-sm font-semibold text-black">
              No forecast rows found for {formatDisplayMonth(activeMonth)}
            </p>
            <p className="mt-1 text-xs text-black">
              Upload sales data or add active team members to generate the National Forecast.
            </p>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-auto print:overflow-visible">
            <table className="w-full border-separate border-spacing-0 text-xs">
              <thead className="sticky top-0 z-20 bg-slate-50">
                {showDayWise ? (
                  <>
                    <tr className="bg-slate-50 text-black">
                      <th
                        rowSpan={2}
                        className="sticky top-0 left-0 z-30 w-[68px] min-w-[68px] max-w-[68px] bg-slate-50 border-b border-r border-slate-200 px-2 py-2 text-left whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]"
                      >
                        Code
                      </th>
                      <th
                        rowSpan={2}
                        className="sticky top-0 left-[68px] z-30 w-[176px] min-w-[176px] max-w-[176px] bg-slate-50 border-b border-r border-slate-200 px-2.5 py-2 text-left whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]"
                      >
                        Employee Name
                      </th>
                      <th
                        rowSpan={2}
                        className="sticky top-0 left-[244px] z-30 w-[72px] min-w-[72px] max-w-[72px] bg-slate-50 border-b border-r border-slate-200 px-2 py-2 text-center whitespace-nowrap shadow-[2px_2px_6px_rgba(0,0,0,0.18)]"
                      >
                        Role
                      </th>
                      <th
                        rowSpan={2}
                        className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-2.5 py-2 text-left whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]"
                      >
                        Area
                      </th>
                      <th
                        rowSpan={2}
                        className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-2.5 py-2 text-left whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]"
                      >
                        Depot
                      </th>
                      <th
                        rowSpan={2}
                        className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-2.5 py-2 text-right whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]"
                      >
                        Last Month
                      </th>
                      <th
                        rowSpan={2}
                        className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-2.5 py-2 text-right text-black whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]"
                      >
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <span>Forecast</span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRowKey(null);
                              setIsEditing((v) => !v);
                            }}
                            title={isEditing ? 'Done editing Forecast' : 'Edit all Forecast targets'}
                            aria-label={isEditing ? 'Done editing Forecast' : 'Edit all Forecast targets'}
                            className={`inline-flex h-5 w-5 items-center justify-center rounded border transition-colors cursor-pointer ${
                              isEditing
                                ? 'border-sky-500 bg-sky-100 text-sky-700'
                                : 'border-slate-300 bg-white text-slate-600 hover:border-sky-500 hover:bg-sky-50 hover:text-sky-700'
                            }`}
                          >
                            {isEditing ? <Check className="h-3 w-3" /> : <Pencil className="h-3 w-3" />}
                          </button>
                        </div>
                      </th>
                      <th
                        colSpan={monthDays.length}
                        className="sticky top-0 z-20 h-[30px] bg-sky-50 border-b border-r border-slate-300 px-2.5 py-1 text-center text-black font-bold tracking-wide whitespace-nowrap"
                      >
                        <div className="inline-flex items-center justify-center gap-1.5">
                          <span>
                            Collection (1–{effectiveMaxDay} {formatDisplayMonth(activeMonth)})
                          </span>
                          {effectiveMaxDay > 7 && (
                            <button
                              type="button"
                              onClick={handleRemoveDayColumn}
                              title={`Remove ${formatDayColLabel(activeMonth, effectiveMaxDay)} column`}
                              aria-label={`Remove ${formatDayColLabel(activeMonth, effectiveMaxDay)} column`}
                              className="no-print inline-flex h-5 w-5 items-center justify-center rounded border border-rose-300 bg-white text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                          )}
                          {nextDayLabel && (
                            <button
                              type="button"
                              onClick={handleAddDayColumn}
                              title={`Add ${nextDayLabel} column`}
                              aria-label={`Add ${nextDayLabel} column`}
                              className="no-print inline-flex h-5 w-5 items-center justify-center rounded border border-sky-400 bg-white text-sky-700 hover:bg-sky-100 transition-colors cursor-pointer"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </th>
                      <th
                        rowSpan={2}
                        className="sticky top-0 right-[164px] z-30 w-[100px] min-w-[100px] max-w-[100px] bg-slate-50 border-b border-l border-r border-slate-200 px-2.5 py-2 text-right text-black whitespace-nowrap shadow-[-2px_2px_6px_rgba(0,0,0,0.45)]"
                      >
                        Collection
                      </th>
                      <th
                        rowSpan={2}
                        className="sticky top-0 right-[68px] z-30 w-[96px] min-w-[96px] max-w-[96px] bg-slate-50 border-b border-r border-slate-200 px-2.5 py-2 text-right whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]"
                      >
                        Remaining
                      </th>
                      <th
                        rowSpan={2}
                        className="sticky top-0 right-0 z-30 w-[68px] min-w-[68px] max-w-[68px] bg-slate-50 border-b border-slate-200 px-2 py-2 text-right whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]"
                      >
                        Ach. %
                      </th>
                    </tr>
                    <tr>
                      {monthDays.map((d, idx) => {
                        const isLast = idx === monthDays.length - 1;
                        return (
                          <th
                            key={d.day}
                            className={`sticky top-[30px] z-20 min-w-[78px] border-b border-r px-2 py-1.5 text-center font-bold whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.25)] ${
                              d.isFriday
                                ? 'bg-[#FFFF00] text-[#0A101D] border-[#9CA3AF]'
                                : 'bg-[#FFFFFF] text-[#0A101D] border-[#CBD5E1]'
                            }`}
                          >
                            <div className="inline-flex items-center justify-center gap-1">
                              <span>{d.label}</span>
                              {isLast && nextDayLabel && (
                                <button
                                  type="button"
                                  onClick={handleAddDayColumn}
                                  title={`Add ${nextDayLabel} column`}
                                  aria-label={`Add ${nextDayLabel} column`}
                                  className="no-print inline-flex h-4 w-4 items-center justify-center rounded border border-sky-400 bg-sky-50 text-sky-700 hover:bg-sky-100 transition-colors cursor-pointer"
                                >
                                  <Plus className="h-2.5 w-2.5" />
                                </button>
                              )}
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </>
                ) : (
                  <tr className="bg-slate-50 text-black">
                    <th className="sticky top-0 left-0 z-30 w-[68px] min-w-[68px] max-w-[68px] bg-slate-50 border-b border-r border-slate-200 px-2 py-2.5 text-left whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                      Code
                    </th>
                    <th className="sticky top-0 left-[68px] z-30 w-[176px] min-w-[176px] max-w-[176px] bg-slate-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-left whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                      Employee Name
                    </th>
                    <th className="sticky top-0 left-[244px] z-30 w-[72px] min-w-[72px] max-w-[72px] bg-slate-50 border-b border-r border-slate-200 px-2 py-2.5 text-center whitespace-nowrap shadow-[2px_2px_6px_rgba(0,0,0,0.18)]">
                      Role
                    </th>
                    <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-left whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                      Area
                    </th>
                    <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-left whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                      Depot
                    </th>
                    <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-right whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                      Last Month
                    </th>
                    <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-right text-black whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <span>Forecast</span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingRowKey(null);
                            setIsEditing((v) => !v);
                          }}
                          title={isEditing ? 'Done editing Forecast' : 'Edit all Forecast targets'}
                          aria-label={isEditing ? 'Done editing Forecast' : 'Edit all Forecast targets'}
                          className={`inline-flex h-5 w-5 items-center justify-center rounded border transition-colors cursor-pointer ${
                            isEditing
                              ? 'border-sky-500 bg-sky-100 text-sky-700'
                              : 'border-slate-300 bg-white text-slate-600 hover:border-sky-500 hover:bg-sky-50 hover:text-sky-700'
                          }`}
                        >
                          {isEditing ? <Check className="h-3 w-3" /> : <Pencil className="h-3 w-3" />}
                        </button>
                      </div>
                    </th>
                    <th className="sticky top-0 right-[164px] z-30 w-[100px] min-w-[100px] max-w-[100px] bg-slate-50 border-b border-l border-r border-slate-200 px-2.5 py-2.5 text-right text-black whitespace-nowrap shadow-[-2px_2px_6px_rgba(0,0,0,0.45)]">
                      Collection
                    </th>
                    <th className="sticky top-0 right-[68px] z-30 w-[96px] min-w-[96px] max-w-[96px] bg-slate-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-right whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                      Remaining
                    </th>
                    <th className="sticky top-0 right-0 z-30 w-[68px] min-w-[68px] max-w-[68px] bg-slate-50 border-b border-slate-200 px-2 py-2.5 text-right whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                      Ach. %
                    </th>
                  </tr>
                )}
              </thead>
              <tbody>
                {forecastPagination.paginatedItems.map((row) => {
                  const rem = row.forecast - row.collection;
                  const pct = fmtPct(row.collection, row.forecast);
                  const style = ROLE_STYLES[row.roleKey];

                  if (row.rowKind === 'depot_subtotal' || row.rowKind === 'area_subtotal') {
                    const isDepotSub = row.rowKind === 'depot_subtotal';
                    const isNamedLeader = row.roleKey !== 'OTHER';
                    return (
                      <tr
                        key={row.rowKey}
                        className={
                          isNamedLeader
                            ? `group font-bold border-y ${style.trClass}`
                            : isDepotSub
                              ? 'bg-sky-50 font-bold text-black border-y border-sky-400/50'
                              : 'bg-emerald-50 font-semibold text-black border-y border-emerald-400/35'
                        }
                      >
                        {isNamedLeader ? (
                          <>
                            <td
                              className={`sticky left-0 z-10 w-[68px] min-w-[68px] max-w-[68px] border-b border-r border-slate-200 px-2 py-2 font-mono-num text-black whitespace-nowrap ${style.stickyBgClass} ${style.borderLeftClass}`}
                            >
                              {row.code}
                            </td>
                            <td
                              title={row.name}
                              className={`sticky left-[68px] z-10 w-[176px] min-w-[176px] max-w-[176px] border-b border-r border-slate-200 px-2.5 py-2 truncate whitespace-nowrap ${style.stickyBgClass} ${style.nameClass}`}
                            >
                              {row.name}
                            </td>
                            <td
                              className={`sticky left-[244px] z-10 w-[72px] min-w-[72px] max-w-[72px] border-b border-r border-slate-200 px-2 py-1.5 text-center whitespace-nowrap shadow-[2px_0_6px_rgba(0,0,0,0.12)] ${style.stickyBgClass}`}
                            >
                              <span
                                className={`inline-block rounded px-1.5 py-0.5 text-[10px] ${style.badgeClass}`}
                              >
                                {style.label}
                              </span>
                            </td>
                            <td className="border-b border-r border-slate-200 px-2.5 py-2 text-black whitespace-nowrap">
                              {row.area} ({row.memberCount})
                            </td>
                            <td className="border-b border-r border-slate-200 px-2.5 py-2 text-black whitespace-nowrap">
                              {row.depotLabel}
                            </td>
                          </>
                        ) : (
                          <td
                            colSpan={5}
                            className={`sticky left-0 z-10 border-b border-r border-[#1E4F78] px-3 py-2 text-left tracking-wide whitespace-nowrap ${
                              isDepotSub ? 'bg-sky-50' : 'bg-emerald-50'
                            }`}
                          >
                            {row.name}
                          </td>
                        )}
                        <td className="border-b border-r border-slate-200 px-2.5 py-2 text-right font-mono-num text-black whitespace-nowrap">
                          {fmtNum(row.prevSales)}
                        </td>
                        <td className="border-b border-r border-slate-200 px-2.5 py-2 text-right font-mono-num text-black whitespace-nowrap">
                          {fmtNum(row.forecast)}
                        </td>
                        {showDayWise &&
                          monthDays.map((d) => {
                            const val = row.dailyCollections[d.day] || 0;
                            return (
                              <td
                                key={d.day}
                                className={`border-b border-r border-slate-200 px-2 py-2 text-right font-mono-num whitespace-nowrap ${
                                  d.isFriday ? 'bg-[#FFFF00]/[0.07]' : ''
                                } ${val > 0 ? 'text-black' : 'text-black/45'}`}
                              >
                                {val > 0 ? fmtNum(val) : '-'}
                              </td>
                            );
                          })}
                        <td
                          className={`sticky right-[164px] z-10 w-[100px] min-w-[100px] max-w-[100px] border-b border-l border-r border-slate-200 px-2.5 py-2 text-right font-mono-num text-black whitespace-nowrap shadow-[-2px_0_6px_rgba(0,0,0,0.4)] ${
                            isNamedLeader
                              ? style.stickyBgClass
                              : isDepotSub
                                ? 'bg-sky-50'
                                : 'bg-emerald-50'
                          }`}
                        >
                          {fmtNum(row.collection)}
                        </td>
                        <td
                          className={`sticky right-[68px] z-10 w-[96px] min-w-[96px] max-w-[96px] border-b border-r border-slate-200 px-2.5 py-2 text-right font-mono-num text-black whitespace-nowrap ${
                            isNamedLeader
                              ? style.stickyBgClass
                              : isDepotSub
                                ? 'bg-sky-50'
                                : 'bg-emerald-50'
                          }`}
                        >
                          {fmtNum(rem)}
                        </td>
                        <td
                          className={`sticky right-0 z-10 w-[68px] min-w-[68px] max-w-[68px] border-b border-slate-200 px-2 py-2 text-right font-mono-num text-black whitespace-nowrap ${
                            isNamedLeader
                              ? style.stickyBgClass
                              : isDepotSub
                                ? 'bg-sky-50'
                                : 'bg-emerald-50'
                          }`}
                        >
                          {pct}
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr key={row.rowKey} className={`group transition-colors ${style.trClass}`}>
                      <td
                        className={`sticky left-0 z-10 w-[68px] min-w-[68px] max-w-[68px] border-b border-r border-slate-200 px-2 py-1.5 font-mono-num text-black whitespace-nowrap ${style.stickyBgClass} ${style.borderLeftClass}`}
                      >
                        {row.code}
                      </td>
                      <td
                        title={row.name}
                        className={`sticky left-[68px] z-10 w-[176px] min-w-[176px] max-w-[176px] border-b border-r border-slate-200 px-2.5 py-1.5 truncate whitespace-nowrap ${style.stickyBgClass} ${style.nameClass}`}
                      >
                        {row.name}
                      </td>
                      <td
                        className={`sticky left-[244px] z-10 w-[72px] min-w-[72px] max-w-[72px] border-b border-r border-slate-200 px-2 py-1 text-center whitespace-nowrap shadow-[2px_0_6px_rgba(0,0,0,0.12)] ${style.stickyBgClass}`}
                      >
                        <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] ${style.badgeClass}`}>
                          {style.label}
                        </span>
                      </td>
                      <td className="border-b border-r border-slate-200 px-2.5 py-1.5 text-black whitespace-nowrap">
                        {row.area}
                      </td>
                      <td className="border-b border-r border-slate-200 px-2.5 py-1.5 text-black whitespace-nowrap">
                        {row.depotLabel}
                      </td>
                      <td className="border-b border-r border-slate-200 px-2.5 py-1.5 text-right font-mono-num text-black whitespace-nowrap">
                        {row.prevSales > 0 ? fmtNum(row.prevSales) : '-'}
                      </td>
                      <td className="border-b border-r border-slate-200 px-2 py-1 text-right font-mono-num whitespace-nowrap">
                        {isEditing ? (
                          <input
                            type="number"
                            min="0"
                            step="100"
                            value={row.hasCustomTarget ? String(row.forecast) : String(row.forecast || '')}
                            placeholder={String(Math.round(row.prevSales))}
                            onChange={(e) => handleTargetChange(row.rowKey, e.target.value)}
                            aria-label={`Forecast target for ${row.name}`}
                            className="w-24 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-right font-mono-num text-xs text-black focus:border-sky-500 focus:outline-none"
                          />
                        ) : editingRowKey === row.rowKey ? (
                          <div className="inline-flex items-center justify-end gap-1">
                            <input
                              type="number"
                              min="0"
                              step="100"
                              autoFocus
                              value={rowDraft}
                              placeholder={String(Math.round(row.prevSales))}
                              onChange={(e) => setRowDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  handleSaveRowEdit(row.rowKey);
                                } else if (e.key === 'Escape') {
                                  handleCancelRowEdit();
                                }
                              }}
                              aria-label={`Edit forecast for ${row.name}`}
                              className="w-24 rounded border border-sky-500 bg-white px-1.5 py-0.5 text-right font-mono-num text-xs text-black focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveRowEdit(row.rowKey)}
                              title="Save forecast"
                              aria-label={`Save forecast for ${row.name}`}
                              className="inline-flex h-5 w-5 items-center justify-center rounded border border-emerald-400 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                            >
                              <Check className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={handleCancelRowEdit}
                              title="Cancel"
                              aria-label="Cancel forecast edit"
                              className="inline-flex h-5 w-5 items-center justify-center rounded border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <span
                              className={
                                row.forecast > 0 ? 'text-black font-medium' : 'text-black'
                              }
                            >
                              {row.forecast > 0 ? fmtNum(row.forecast) : '-'}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleStartRowEdit(row)}
                              title={`Edit forecast for ${row.name}`}
                              aria-label={`Edit forecast for ${row.name}`}
                              className="inline-flex h-5 w-5 items-center justify-center rounded border border-slate-200 bg-white text-slate-500 hover:border-sky-400 hover:bg-sky-50 hover:text-sky-700 cursor-pointer"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </td>
                      {showDayWise &&
                        monthDays.map((d) => {
                          const val = row.dailyCollections[d.day] || 0;
                          return (
                            <td
                              key={d.day}
                              className={`border-b border-r border-slate-200 px-2 py-1.5 text-right font-mono-num whitespace-nowrap ${
                                d.isFriday ? 'bg-[#FFFF00]/[0.06]' : ''
                              } ${val > 0 ? 'text-black font-medium' : 'text-black'}`}
                            >
                              {val > 0 ? fmtNum(val) : '-'}
                            </td>
                          );
                        })}
                      <td
                        className={`sticky right-[164px] z-10 w-[100px] min-w-[100px] max-w-[100px] border-b border-l border-r border-slate-200 px-2.5 py-1.5 text-right font-mono-num whitespace-nowrap shadow-[-2px_0_4px_rgba(15,23,42,0.10)] ${style.stickyBgClass} ${
                          row.collection > 0 ? 'text-black font-medium' : 'text-black'
                        }`}
                      >
                        {row.collection > 0 ? fmtNum(row.collection) : '-'}
                      </td>
                      <td
                        className={`sticky right-[68px] z-10 w-[96px] min-w-[96px] max-w-[96px] border-b border-r border-slate-200 px-2.5 py-1.5 text-right font-mono-num text-black whitespace-nowrap ${style.stickyBgClass}`}
                      >
                        {fmtNum(rem)}
                      </td>
                      <td
                        className={`sticky right-0 z-10 w-[68px] min-w-[68px] max-w-[68px] border-b border-slate-200 px-2 py-1.5 text-right font-mono-num text-black whitespace-nowrap ${style.stickyBgClass}`}
                      >
                        {pct}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="font-bold text-black">
                  <td
                    colSpan={5}
                    className="sticky bottom-0 left-0 z-30 bg-slate-200 border-t-2 border-r border-t-black border-r-slate-400 px-3 py-2.5 text-left text-black whitespace-nowrap shadow-[0_-2px_6px_rgba(0,0,0,0.14)]"
                  >
                    NATIONAL TOTAL ({displayedStaffCount} staff)
                  </td>
                  <td className="sticky bottom-0 z-20 bg-slate-200 border-t-2 border-r border-t-black border-r-slate-400 px-2.5 py-2.5 text-right font-mono-num text-black whitespace-nowrap shadow-[0_-2px_6px_rgba(0,0,0,0.14)]">
                    {fmtNum(totals.prevSales)}
                  </td>
                  <td className="sticky bottom-0 z-20 bg-slate-200 border-t-2 border-r border-t-black border-r-slate-400 px-2.5 py-2.5 text-right font-mono-num text-black whitespace-nowrap shadow-[0_-2px_6px_rgba(0,0,0,0.14)]">
                    {fmtNum(totals.forecast)}
                  </td>
                  {showDayWise &&
                    monthDays.map((d) => {
                      const val = totals.daily[d.day] || 0;
                      return (
                        <td
                          key={d.day}
                          className={`sticky bottom-0 z-20 border-t-2 border-r border-t-black border-r-slate-400 px-2 py-2.5 text-right font-mono-num text-black whitespace-nowrap shadow-[0_-2px_6px_rgba(0,0,0,0.14)] ${
                            d.isFriday ? 'bg-lime-100 text-black' : 'bg-slate-200 text-black'
                          }`}
                        >
                          {val > 0 ? fmtNum(val) : '-'}
                        </td>
                      );
                    })}
                  <td className="sticky bottom-0 right-[164px] z-30 w-[100px] min-w-[100px] max-w-[100px] bg-slate-200 border-t-2 border-l border-r border-t-black border-l-slate-400 border-r-slate-400 px-2.5 py-2.5 text-right font-mono-num text-black whitespace-nowrap shadow-[-2px_-2px_6px_rgba(0,0,0,0.14)]">
                    {fmtNum(totals.collection)}
                  </td>
                  <td className="sticky bottom-0 right-[68px] z-30 w-[96px] min-w-[96px] max-w-[96px] bg-slate-200 border-t-2 border-r border-t-black border-r-slate-400 px-2.5 py-2.5 text-right font-mono-num text-black whitespace-nowrap shadow-[0_-2px_6px_rgba(0,0,0,0.14)]">
                    {fmtNum(totals.remaining)}
                  </td>
                  <td className="sticky bottom-0 right-0 z-30 w-[68px] min-w-[68px] max-w-[68px] bg-slate-200 border-t-2 border-t-black px-2 py-2.5 text-right font-mono-num text-black whitespace-nowrap shadow-[0_-2px_6px_rgba(0,0,0,0.14)]">
                    {fmtPct(totals.collection, totals.forecast)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <TablePaginationBar
          totalItems={forecastPagination.totalItems}
          page={forecastPagination.page}
          pageSize={forecastPagination.pageSize}
          onPageChange={forecastPagination.setPage}
          onPageSizeChange={forecastPagination.setPageSize}
          className="mt-auto"
        />
      </div>
    </div>
  );
};
