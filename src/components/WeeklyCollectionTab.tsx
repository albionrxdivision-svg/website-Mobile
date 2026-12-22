import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ImageDown,
  Pencil,
  RotateCcw,
  Search,
  Wallet,
  X,
} from 'lucide-react';
import { Member, MemberTakaJoma, MonthlySalesRecord } from '../types/depot';
import {
  currentYearMonth,
  formatDisplayDate,
  formatDisplayMonth,
  formatTaka,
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

interface WeeklyCollectionTabProps {
  members: Member[];
  monthlySales: MonthlySalesRecord[];
  submissions: MemberTakaJoma[];
  selectedMonth: string;
  onSelectMonth: (nextMonth: string) => void;
  onNavigateToDeposits?: () => void;
  adjResetNonce?: number;
  onSheetPrefsChange?: () => void;
}

type WeekKey = 'ALL' | 'W1' | 'W2' | 'W3' | 'W4' | 'W5';
type DetailedRoleKey = 'RSM' | 'RSC' | 'ASM' | 'SR_AM' | 'AM' | 'SR_MPO' | 'MPO' | 'OTHER';
type RoleFilterValue = 'ALL' | 'MPO_GROUP' | 'AM_GROUP' | 'ASM' | 'RSM' | 'RSC';

interface WeekDefinition {
  key: Exclude<WeekKey, 'ALL'>;
  label: string;
  shortLabel: string;
  startDay: number;
  endDay: number;
}

interface StoredWeekRange {
  key: Exclude<WeekKey, 'ALL'>;
  startDay: number;
  endDay: number;
}

interface WeeklyDisplayRow {
  rowKey: string;
  rowKind: 'member' | 'area_subtotal' | 'depot_subtotal';
  code: string;
  name: string;
  designation: string;
  roleKey: DetailedRoleKey;
  area: string;
  depotKey: string;
  depotLabel: string;
  weeks: Record<Exclude<WeekKey, 'ALL'>, number>;
  total: number;
  count: number;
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

const WEEKLY_RANGES_PREFIX = 'rangpur_depot_weekly_ranges_v1:';
const WEEK_KEY_ORDER: Array<Exclude<WeekKey, 'ALL'>> = ['W1', 'W2', 'W3', 'W4', 'W5'];
const WEEK_NUMBER_LABELS: Record<Exclude<WeekKey, 'ALL'>, string> = {
  W1: 'Week 1',
  W2: 'Week 2',
  W3: 'Week 3',
  W4: 'Week 4',
  W5: 'Week 5',
};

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
    trClass: 'bg-[#461326] hover:bg-[#5A1A32]',
    stickyBgClass: 'bg-[#461326] group-hover:bg-[#5A1A32]',
    nameClass: 'text-[#FECDD3] font-bold',
    badgeClass: 'bg-rose-400 text-[#290512] border border-rose-300 font-bold',
    borderLeftClass: 'border-l-[4px] border-l-rose-400',
    canvasBg: '#461326',
    canvasNameColor: '#FECDD3',
    canvasAccent: '#FB7185',
  },
  RSC: {
    label: 'RSC',
    order: 2,
    trClass: 'bg-[#0B3C4C] hover:bg-[#0F4D61]',
    stickyBgClass: 'bg-[#0B3C4C] group-hover:bg-[#0F4D61]',
    nameClass: 'text-[#A5F3FC] font-bold',
    badgeClass: 'bg-cyan-400 text-[#041E27] border border-cyan-300 font-bold',
    borderLeftClass: 'border-l-[4px] border-l-cyan-400',
    canvasBg: '#0B3C4C',
    canvasNameColor: '#A5F3FC',
    canvasAccent: '#22D3EE',
  },
  ASM: {
    label: 'ASM',
    order: 3,
    trClass: 'bg-[#2C1752] hover:bg-[#3A1F6B]',
    stickyBgClass: 'bg-[#2C1752] group-hover:bg-[#3A1F6B]',
    nameClass: 'text-[#E9D5FF] font-bold',
    badgeClass: 'bg-violet-400 text-[#16082E] border border-violet-300 font-bold',
    borderLeftClass: 'border-l-[4px] border-l-violet-400',
    canvasBg: '#2C1752',
    canvasNameColor: '#E9D5FF',
    canvasAccent: '#A78BFA',
  },
  SR_AM: {
    label: 'Sr. AM',
    order: 4,
    trClass: 'bg-[#4E2408] hover:bg-[#622F0B]',
    stickyBgClass: 'bg-[#4E2408] group-hover:bg-[#622F0B]',
    nameClass: 'text-[#FED7AA] font-semibold',
    badgeClass: 'bg-orange-400 text-[#230E02] border border-orange-300 font-bold',
    borderLeftClass: 'border-l-[4px] border-l-orange-400',
    canvasBg: '#4E2408',
    canvasNameColor: '#FED7AA',
    canvasAccent: '#FB923C',
  },
  AM: {
    label: 'AM',
    order: 5,
    trClass: 'bg-[#402A07] hover:bg-[#52360A]',
    stickyBgClass: 'bg-[#402A07] group-hover:bg-[#52360A]',
    nameClass: 'text-[#FDE68A] font-semibold',
    badgeClass: 'bg-amber-400 text-[#1F1202] border border-amber-300 font-bold',
    borderLeftClass: 'border-l-[4px] border-l-amber-400',
    canvasBg: '#402A07',
    canvasNameColor: '#FDE68A',
    canvasAccent: '#FBBF24',
  },
  SR_MPO: {
    label: 'Sr. MPO',
    order: 6,
    trClass: 'bg-[#091322] hover:bg-[#122238]',
    stickyBgClass: 'bg-[#091322] group-hover:bg-[#122238]',
    nameClass: 'text-[#E8F0FA] font-normal',
    badgeClass: 'text-[#C6D8ED] font-medium',
    borderLeftClass: '',
    canvasBg: '#091322',
    canvasNameColor: '#E8F0FA',
    canvasAccent: '',
  },
  MPO: {
    label: 'MPO',
    order: 7,
    trClass: 'bg-[#091322] hover:bg-[#122238]',
    stickyBgClass: 'bg-[#091322] group-hover:bg-[#122238]',
    nameClass: 'text-[#E8F0FA] font-normal',
    badgeClass: 'text-[#C6D8ED] font-medium',
    borderLeftClass: '',
    canvasBg: '#091322',
    canvasNameColor: '#E8F0FA',
    canvasAccent: '',
  },
  OTHER: {
    label: 'Other',
    order: 8,
    trClass: 'bg-[#091322] hover:bg-[#122238]',
    stickyBgClass: 'bg-[#091322] group-hover:bg-[#122238]',
    nameClass: 'text-[#E2ECF9] font-medium',
    badgeClass: 'bg-slate-600/30 text-slate-200 border border-slate-500/40 font-medium',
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

function addWeeks(
  target: Record<Exclude<WeekKey, 'ALL'>, number>,
  src: Record<Exclude<WeekKey, 'ALL'>, number>
): void {
  target.W1 += src.W1;
  target.W2 += src.W2;
  target.W3 += src.W3;
  target.W4 += src.W4;
  target.W5 += src.W5;
}

function matchesRoleFilter(roleKey: DetailedRoleKey, filter: RoleFilterValue): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'MPO_GROUP') return roleKey === 'MPO' || roleKey === 'SR_MPO';
  if (filter === 'AM_GROUP') return roleKey === 'AM' || roleKey === 'SR_AM';
  return roleKey === filter;
}

function resolveCanonicalDepotKey(depotRaw?: string, areaRaw?: string): string {
  const depot = normalizeDepotGroupKey(depotRaw);
  const area = normalizeText(areaRaw).toLowerCase();

  // Explicit depot name match takes highest priority
  if (depot.includes('gaibandha') || depot.includes('gaibanda')) return 'gaibandha';
  if (depot.includes('rajshahi') || depot.includes('natore')) return 'rajshahi';
  if (depot.includes('dinajpur') || depot.includes('thakurgaon') || depot.includes('panchagarh')) {
    return 'dinajpur';
  }
  if (depot.includes('rangpur') || depot.includes('rng')) return 'rangpur';

  // Area-based fallback inference
  if (
    area.includes('gaibanda') ||
    area.includes('gaibandha') ||
    area.includes('sundorgonj') ||
    area.includes('sundargonj') ||
    area.includes('gobindganj') ||
    area.includes('gobindagonj') ||
    area.includes('palashbari') ||
    area.includes('saghata') ||
    area.includes('fulchari') ||
    area.includes('sadullapur')
  ) {
    return 'gaibandha';
  }
  if (
    area.includes('rajshahi') ||
    area.includes('natore') ||
    area.includes('bogura') ||
    area.includes('bogra') ||
    area.includes('naogaon') ||
    area.includes('pabna')
  ) {
    return 'rajshahi';
  }
  if (
    area.includes('dinajpur') ||
    area.includes('thakurgaon') ||
    area.includes('panchagarh') ||
    area.includes('birganj') ||
    area.includes('parbatipur') ||
    area.includes('fulbari') ||
    area.includes('birampur') ||
    area.includes('setabganj') ||
    area.includes('bochaganj') ||
    area.includes('kaharole') ||
    area.includes('chirirbandar') ||
    area.includes('hakimpur') ||
    area.includes('ghoraghat') ||
    area.includes('nawabganj') ||
    area.includes('khansama') ||
    area.includes('birol') ||
    area.includes('ranisankail') ||
    area.includes('tetulia') ||
    area.includes('boda') ||
    area.includes('debiganj') ||
    area.includes('atwari') ||
    area.includes('baliadangi') ||
    area.includes('haripur')
  ) {
    return 'dinajpur';
  }
  if (
    area.includes('rng') ||
    area.includes('rangpur') ||
    area.includes('nilphamari') ||
    area.includes('kurigram') ||
    area.includes('lalmonirhat') ||
    area.includes('domar') ||
    area.includes('patgram') ||
    area.includes('jaldhaka') ||
    area.includes('pirganj') ||
    area.includes('badarganj') ||
    area.includes('mithapukur') ||
    area.includes('kaunia') ||
    area.includes('gangachara') ||
    area.includes('taraganj') ||
    area.includes('saidpur') ||
    area.includes('dimla') ||
    area.includes('kishoregonj') ||
    area.includes('kishoreganj') ||
    area.includes('hatibandha') ||
    area.includes('kaliganj') ||
    area.includes('aditmari') ||
    area.includes('ulipur') ||
    area.includes('nageswari') ||
    area.includes('bhurungamari') ||
    area.includes('chilmari') ||
    area.includes('rajarhat')
  ) {
    return 'rangpur';
  }

  return depot || 'other';
}

function getDepotDisplayLabel(depotKey: string, fallbackRaw?: string): string {
  if (DEPOT_DISPLAY_NAMES[depotKey]) return DEPOT_DISPLAY_NAMES[depotKey];
  const clean = normalizeText(fallbackRaw);
  if (clean) return clean;
  if (depotKey === 'other') return 'Other Depot';
  return depotKey.charAt(0).toUpperCase() + depotKey.slice(1);
}

function compareDepotKeys(a: string, b: string): number {
  const ai = PREFERRED_DEPOT_ORDER.indexOf(a as (typeof PREFERRED_DEPOT_ORDER)[number]);
  const bi = PREFERRED_DEPOT_ORDER.indexOf(b as (typeof PREFERRED_DEPOT_ORDER)[number]);
  if (ai !== -1 && bi !== -1) return ai - bi;
  if (ai !== -1) return -1;
  if (bi !== -1) return 1;
  if (a === 'other') return 1;
  if (b === 'other') return -1;
  return a.localeCompare(b);
}

function getDaysInMonth(yearMonth: string): number {
  const [yStr, mStr] = (yearMonth || currentYearMonth()).split('-');
  const y = Number.parseInt(yStr || '', 10) || new Date().getFullYear();
  const m = Number.parseInt(mStr || '', 10) || new Date().getMonth() + 1;
  return new Date(y, m, 0).getDate();
}

function buildDefaultWeekDefinitions(yearMonth: string): WeekDefinition[] {
  const totalDays = getDaysInMonth(yearMonth);
  const ranges: Array<[Exclude<WeekKey, 'ALL'>, number, number]> = [
    ['W1', 1, Math.min(7, totalDays)],
    ['W2', 8, Math.min(14, totalDays)],
    ['W3', 15, Math.min(21, totalDays)],
    ['W4', 22, Math.min(28, totalDays)],
  ];
  if (totalDays > 28) {
    ranges.push(['W5', 29, totalDays]);
  }
  return ranges.map(([key, startDay, endDay]) => ({
    key,
    label: `${WEEK_NUMBER_LABELS[key]} (${startDay}–${endDay})`,
    shortLabel: key,
    startDay,
    endDay,
  }));
}

function getWeeklyRangesStorageKey(yearMonth: string): string {
  return `${WEEKLY_RANGES_PREFIX}${yearMonth}`;
}

function loadMonthWeekDefinitions(yearMonth: string): {
  weeks: WeekDefinition[];
  storedMap: Partial<Record<Exclude<WeekKey, 'ALL'>, { startDay: number; endDay: number }>>;
  isCustom: boolean;
} {
  const defaults = buildDefaultWeekDefinitions(yearMonth);
  const totalDays = getDaysInMonth(yearMonth);
  try {
    const raw = localStorage.getItem(getWeeklyRangesStorageKey(yearMonth));
    if (!raw) return { weeks: defaults, storedMap: {}, isCustom: false };
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return { weeks: defaults, storedMap: {}, isCustom: false };
    }
    const storedMap: Partial<Record<Exclude<WeekKey, 'ALL'>, { startDay: number; endDay: number }>> =
      {};
    const cleaned: WeekDefinition[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Partial<StoredWeekRange>;
      if (!rec.key || !WEEK_KEY_ORDER.includes(rec.key)) continue;
      const rawStart = Math.round(Number(rec.startDay) || 0);
      const rawEnd = Math.round(Number(rec.endDay) || 0);
      if (rawStart === 0 && rawEnd === 0) {
        storedMap[rec.key] = { startDay: 0, endDay: 0 };
        continue;
      }
      const startDay = Math.max(1, Math.min(totalDays, rawStart));
      const endDay = Math.max(1, Math.min(totalDays, rawEnd));
      if (!startDay || !endDay || startDay > endDay) continue;
      if (cleaned.some((c) => c.key === rec.key)) continue;
      storedMap[rec.key] = { startDay, endDay };
      cleaned.push({
        key: rec.key,
        label: `${WEEK_NUMBER_LABELS[rec.key]} (${startDay}–${endDay})`,
        shortLabel: rec.key,
        startDay,
        endDay,
      });
    }
    cleaned.sort((a, b) => WEEK_KEY_ORDER.indexOf(a.key) - WEEK_KEY_ORDER.indexOf(b.key));
    return { weeks: cleaned, storedMap, isCustom: true };
  } catch {
    return { weeks: defaults, storedMap: {}, isCustom: false };
  }
}

function saveMonthWeekDefinitions(yearMonth: string, ranges: StoredWeekRange[]): void {
  try {
    localStorage.setItem(getWeeklyRangesStorageKey(yearMonth), JSON.stringify(ranges));
  } catch {
    // Ignore storage quota errors
  }
}

function clearMonthWeekDefinitions(yearMonth: string): void {
  try {
    localStorage.removeItem(getWeeklyRangesStorageKey(yearMonth));
  } catch {
    // Ignore storage errors
  }
}

function getWeekKeyForDay(
  day: number,
  weeks: WeekDefinition[]
): Exclude<WeekKey, 'ALL'> | null {
  for (const w of weeks) {
    if (day >= w.startDay && day <= w.endDay) return w.key;
  }
  return null;
}

function emptyWeeksMap(): Record<Exclude<WeekKey, 'ALL'>, number> {
  return { W1: 0, W2: 0, W3: 0, W4: 0, W5: 0 };
}

function fmtNum(val: number): string {
  const n = Number(val) || 0;
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: n % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

function escapeCsvCell(val: string | number): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export const WeeklyCollectionTab: React.FC<WeeklyCollectionTabProps> = ({
  members,
  monthlySales,
  submissions,
  selectedMonth,
  onSelectMonth,
  onNavigateToDeposits,
  adjResetNonce = 0,
  onSheetPrefsChange,
}) => {
  const activeMonth = /^\d{4}-\d{2}$/.test(selectedMonth) ? selectedMonth : currentYearMonth();
  const prevMonth = useMemo(() => shiftYearMonth(activeMonth, -1), [activeMonth]);
  const totalDaysInMonth = useMemo(() => getDaysInMonth(activeMonth), [activeMonth]);
  const [selectedWeek, setSelectedWeek] = useState<WeekKey>('ALL');
  const [depotFilter, setDepotFilter] = useState<string>('ALL');
  const [roleFilter, setRoleFilter] = useState<RoleFilterValue>('ALL');
  const [includePending, setIncludePending] = useState<boolean>(false);
  const [showOnlyCollected, setShowOnlyCollected] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [customWeeksNonce, setCustomWeeksNonce] = useState<number>(0);
  const [editingWeeks, setEditingWeeks] = useState<boolean>(false);
  const [focusedEditWeek, setFocusedEditWeek] = useState<Exclude<WeekKey, 'ALL'> | null>(null);
  const [weekDrafts, setWeekDrafts] = useState<
    Record<Exclude<WeekKey, 'ALL'>, { startDay: string; endDay: string }>
  >({
    W1: { startDay: '1', endDay: '7' },
    W2: { startDay: '8', endDay: '14' },
    W3: { startDay: '15', endDay: '21' },
    W4: { startDay: '22', endDay: '28' },
    W5: { startDay: '29', endDay: String(getDaysInMonth(activeMonth)) },
  });
  const [weekEditError, setWeekEditError] = useState<string>('');

  const { weeks, storedMap, isCustom: hasCustomWeeks } = useMemo(
    () => loadMonthWeekDefinitions(activeMonth),
    [activeMonth, customWeeksNonce, adjResetNonce]
  );

  useEffect(() => {
    setEditingWeeks(false);
    setFocusedEditWeek(null);
    setWeekEditError('');
  }, [activeMonth]);

  const openWeeksEditor = (focusKey?: Exclude<WeekKey, 'ALL'>) => {
    const nextDrafts: Record<Exclude<WeekKey, 'ALL'>, { startDay: string; endDay: string }> = {
      W1: { startDay: '0', endDay: '0' },
      W2: { startDay: '0', endDay: '0' },
      W3: { startDay: '0', endDay: '0' },
      W4: { startDay: '0', endDay: '0' },
      W5: { startDay: '0', endDay: '0' },
    };
    for (const key of WEEK_KEY_ORDER) {
      if (storedMap[key]) {
        nextDrafts[key] = {
          startDay: String(storedMap[key]!.startDay),
          endDay: String(storedMap[key]!.endDay),
        };
      }
    }
    for (const w of weeks) {
      nextDrafts[w.key] = {
        startDay: String(w.startDay),
        endDay: String(w.endDay),
      };
    }
    setWeekDrafts(nextDrafts);
    setFocusedEditWeek(focusKey || null);
    setWeekEditError('');
    setEditingWeeks(true);
  };

  const handleSaveWeeks = () => {
    const nextRanges: StoredWeekRange[] = [];
    for (const key of WEEK_KEY_ORDER) {
      const d = weekDrafts[key];
      const sRaw = d.startDay.trim();
      const eRaw = d.endDay.trim();
      if ((!sRaw && !eRaw) || (sRaw === '0' && eRaw === '0')) {
        nextRanges.push({ key, startDay: 0, endDay: 0 });
        continue;
      }
      if (!sRaw || !eRaw) {
        setWeekEditError(
          `${WEEK_NUMBER_LABELS[key]}: enter both From and To days (or set 0–0 to hide).`
        );
        return;
      }
      const startDay = Number.parseInt(sRaw, 10);
      const endDay = Number.parseInt(eRaw, 10);
      if (startDay === 0 && endDay === 0) {
        nextRanges.push({ key, startDay: 0, endDay: 0 });
        continue;
      }
      if (
        !Number.isFinite(startDay) ||
        !Number.isFinite(endDay) ||
        startDay < 1 ||
        endDay < 1 ||
        startDay > totalDaysInMonth ||
        endDay > totalDaysInMonth
      ) {
        setWeekEditError(
          `${WEEK_NUMBER_LABELS[key]}: enter 0–0 to hide, or days between 1 and ${totalDaysInMonth}.`
        );
        return;
      }
      if (startDay > endDay) {
        setWeekEditError(`${WEEK_NUMBER_LABELS[key]}: start day cannot be after end day.`);
        return;
      }
      nextRanges.push({ key, startDay, endDay });
    }
    saveMonthWeekDefinitions(activeMonth, nextRanges);
    setCustomWeeksNonce((n) => n + 1);
    setEditingWeeks(false);
    setFocusedEditWeek(null);
    setWeekEditError('');
    onSheetPrefsChange?.();
  };

  const handleResetWeeks = () => {
    clearMonthWeekDefinitions(activeMonth);
    setCustomWeeksNonce((n) => n + 1);
    setEditingWeeks(false);
    setFocusedEditWeek(null);
    setWeekEditError('');
    onSheetPrefsChange?.();
  };

  const weekOverlapWarning = useMemo(() => {
    if (!editingWeeks) return '';
    const active: Array<{ label: string; start: number; end: number }> = [];
    for (const key of WEEK_KEY_ORDER) {
      const s = Number.parseInt(weekDrafts[key].startDay, 10);
      const e = Number.parseInt(weekDrafts[key].endDay, 10);
      if (Number.isFinite(s) && Number.isFinite(e) && s >= 1 && e >= s && e <= totalDaysInMonth) {
        active.push({ label: WEEK_NUMBER_LABELS[key], start: s, end: e });
      }
    }
    for (let i = 0; i < active.length; i += 1) {
      for (let j = i + 1; j < active.length; j += 1) {
        const a = active[i];
        const b = active[j];
        if (Math.max(a.start, b.start) <= Math.min(a.end, b.end)) {
          return `${a.label} (${a.start}–${a.end}) and ${b.label} (${b.start}–${b.end}) overlap — deposits in the overlap will count in the earlier week.`;
        }
      }
    }
    return '';
  }, [editingWeeks, weekDrafts, totalDaysInMonth]);

  const activeWeekDef = useMemo(
    () => (selectedWeek === 'ALL' ? null : weeks.find((w) => w.key === selectedWeek) || null),
    [selectedWeek, weeks]
  );

  const effectiveWeek: WeekKey =
    selectedWeek !== 'ALL' && !activeWeekDef ? 'ALL' : selectedWeek;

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

  const monthSubmissions = useMemo(() => {
    return submissions.filter((s) => {
      const d = String(s.date || '').trim();
      if (!d.startsWith(`${activeMonth}-`)) return false;
      if (s.approvalStatus === 'REJECTED') return false;
      if (!includePending && s.approvalStatus === 'PENDING') return false;
      return true;
    });
  }, [submissions, activeMonth, includePending]);

  const pendingInMonth = useMemo(() => {
    return submissions.filter(
      (s) =>
        String(s.date || '').trim().startsWith(`${activeMonth}-`) &&
        s.approvalStatus === 'PENDING'
    );
  }, [submissions, activeMonth]);

  const searchNorm = searchQuery.trim().toLowerCase();

  // Previous month sales records (tpPlusVat > 0 or tpSales > 0)
  const prevMonthSales = useMemo(() => {
    return monthlySales.filter(
      (r) =>
        String(r.yearMonth || '').trim() === prevMonth &&
        ((Number(r.tpPlusVat) || 0) > 0 || (Number(r.tpSales) || 0) > 0)
    );
  }, [monthlySales, prevMonth]);

  const hasPrevMonthSales = prevMonthSales.length > 0;

  // Build full direct-deposit rows:
  // - Base staff (MPO / Sr. MPO / Other): strictly previous month's sales (or active staff fallback if no prev sales) + any current month depositor
  // - Area & Depot Leaders (AM, Sr. AM, ASM, RSC, RSM): always loaded from active members so their rolled-up team totals show up cleanly
  const { allMemberRows, availableDepots } = useMemo(() => {
    const map = new Map<string, WeeklyDisplayRow>();
    const depotLabels = new Map<string, string>();

    const registerDepot = (key: string, fallbackRaw?: string) => {
      if (!depotLabels.has(key)) {
        depotLabels.set(key, getDepotDisplayLabel(key, fallbackRaw));
      }
    };

    const seedFromMemberOrSales = (
      matched: Member | undefined,
      fallback?: {
        code?: string;
        name?: string;
        designation?: string;
        area?: string;
        depot?: string;
      }
    ) => {
      if (matched && !isMemberActive(matched)) return;
      const codeRaw = normalizeText(matched?.code) || normalizeText(fallback?.code);
      const nameRaw = normalizeText(matched?.name) || normalizeText(fallback?.name);
      const ck = normalizeCodeKey(codeRaw);
      const nk = nameRaw.toLowerCase();
      const rowKey = matched
        ? normalizeCodeKey(matched.code) || `member:${matched.id}`
        : ck || `name:${nk}`;
      if (!rowKey || map.has(rowKey)) return;

      const desigRaw = normalizeText(matched?.designation) || normalizeText(fallback?.designation);
      const roleKey = getDetailedRoleKey(desigRaw);
      const rawDepot = normalizeText(matched?.depot) || normalizeText(fallback?.depot);
      const rawArea = normalizeText(matched?.area) || normalizeText(fallback?.area);
      const depotKey = resolveCanonicalDepotKey(rawDepot, rawArea);
      const depotLabel = getDepotDisplayLabel(depotKey, rawDepot);
      registerDepot(depotKey, rawDepot);

      map.set(rowKey, {
        rowKey,
        rowKind: 'member',
        code: codeRaw || '-',
        name: nameRaw || 'Unknown',
        designation: desigRaw || (roleKey === 'OTHER' ? 'Staff' : ROLE_STYLES[roleKey].label),
        roleKey,
        area: rawArea || depotLabel,
        depotKey,
        depotLabel,
        weeks: emptyWeeksMap(),
        total: 0,
        count: 0,
        memberCount: 1,
      });
    };

    if (hasPrevMonthSales) {
      // 1a. Seed everyone who had sales in the previous month
      for (const sale of prevMonthSales) {
        const ck = normalizeCodeKey(sale.code);
        const nk = normalizeText(sale.name).toLowerCase();
        const matched = (ck && memberByCode.get(ck)) || (nk && memberByName.get(nk)) || undefined;
        seedFromMemberOrSales(matched, {
          code: sale.code,
          name: sale.name,
          designation: sale.designation,
          area: sale.area || sale.market,
          depot: sale.zone,
        });
      }
      // 1b. Always include active leaders (AM, Sr. AM, ASM, RSC, RSM) so area/depot MPO totals roll up to them
      for (const m of members) {
        if (m.active === false || m.isActive === false) continue;
        if (isDistributionMember(m)) continue;
        const roleKey = getDetailedRoleKey(m.designation);
        if (isLeaderRole(roleKey)) {
          seedFromMemberOrSales(m);
        }
      }
    } else {
      // 1c. Fallback: no previous month sales uploaded yet -> seed all active sales hierarchy members
      for (const m of members) {
        if (m.active === false || m.isActive === false) continue;
        if (isDistributionMember(m)) continue;
        const roleKey = getDetailedRoleKey(m.designation);
        if (roleKey === 'OTHER') continue;
        seedFromMemberOrSales(m);
      }
    }

    // 2. Accumulate direct deposits for active weeks into matching rows (never dropping a real deposit)
    for (const s of monthSubmissions) {
      const dayMatch = /^\d{4}-\d{2}-(\d{2})/.exec(String(s.date || '').trim());
      if (!dayMatch) continue;
      const day = Number.parseInt(dayMatch[1], 10);
      if (!Number.isFinite(day) || day < 1) continue;
      const wk = getWeekKeyForDay(day, weeks);
      if (!wk) continue;

      const ck = normalizeCodeKey(s.code);
      const nk = normalizeText(s.name).toLowerCase();
      const matched = (ck && memberByCode.get(ck)) || (nk && memberByName.get(nk)) || undefined;
      if (matched && !isMemberActive(matched)) continue;
      const rowKey = matched
        ? normalizeCodeKey(matched.code) || `member:${matched.id}`
        : ck || `name:${nk}`;

      if (!map.has(rowKey)) {
        seedFromMemberOrSales(matched, {
          code: s.code,
          name: s.name,
          designation: s.designation,
          area: s.area,
          depot: s.depot,
        });
      }

      const row = map.get(rowKey);
      if (!row) continue;

      const amt = Number(s.amount) || 0;
      row.weeks[wk] += amt;
      row.total += amt;
      row.count += 1;
    }

    const sortedDepots = Array.from(depotLabels.entries())
      .map(([key, label]) => ({ key, label }))
      .sort((a, b) => compareDepotKeys(a.key, b.key));

    return {
      allMemberRows: Array.from(map.values()),
      availableDepots: sortedDepots,
    };
  }, [members, prevMonthSales, hasPrevMonthSales, monthSubmissions, weeks, memberByCode, memberByName]);

  // Helper: check if a depot leader row covers a given canonical depotKey
  const depotLeaderCoversDepot = (leader: WeeklyDisplayRow, targetDepotKey: string): boolean => {
    const rawDepot = normalizeText(leader.depotLabel).toLowerCase();
    const rawMember =
      memberByCode.get(normalizeCodeKey(leader.code)) ||
      memberByName.get(leader.name.toLowerCase());
    const fullDepotText = normalizeText(rawMember?.depot || rawDepot).toLowerCase();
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

  // Roll up MPO/Sr. MPO collections into AM/Sr. AM (by Area) and ASM/RSC/RSM (by Depot)
  // Ordered strictly: Rangpur -> Gaibandha -> Rajshahi -> Dinajpur -> Others
  // Grand Total counts ONLY unique direct deposits (zero double counting!).
  const { groupedRows, weekTotals, activeMemberCount, displayedStaffCount } = useMemo(() => {
    const baseStaffRows = allMemberRows.filter((r) => !isLeaderRole(r.roleKey));
    const areaLeadersAll = allMemberRows.filter((r) => isAreaLeaderRole(r.roleKey));
    const depotLeadersAll = allMemberRows.filter((r) => isDepotLeaderRole(r.roleKey));

    // Apply depot filter + search to base staff first (for Grand Total accuracy)
    const depotScopedBase = baseStaffRows.filter((r) => {
      if (depotFilter !== 'ALL' && r.depotKey !== depotFilter) return false;
      return true;
    });

    const visibleBaseRows = depotScopedBase.filter((r) => {
      if (showOnlyCollected && r.total <= 0) return false;
      if (searchNorm) {
        const hay = [r.code, r.name, r.designation, r.area, r.depotLabel]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(searchNorm)) return false;
      }
      return true;
    });
    const visibleBaseKeySet = new Set(visibleBaseRows.map((r) => r.rowKey));

    // Collect all relevant depot keys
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
      if (l.total > 0 || depotFilter === 'ALL' || l.depotKey === depotFilter) {
        ensureDepot(l.depotKey, l.depotLabel);
      }
    }
    for (const l of depotLeadersAll) {
      if (l.total > 0 || depotFilter === 'ALL' || l.depotKey === depotFilter) {
        ensureDepot(l.depotKey, l.depotLabel);
      }
    }

    const sortedDepotKeys = Array.from(depotSet).sort(compareDepotKeys);
    const out: WeeklyDisplayRow[] = [];
    const grandWeeks = emptyWeeksMap();
    let grandTotal = 0;
    let grandTxCount = 0;
    let activeCollectors = 0;
    let baseStaffShownCount = 0;
    let leaderRowsShownCount = 0;
    const countedDirectRowKeys = new Set<string>();

    const addToGrandOnce = (r: WeeklyDisplayRow) => {
      if (countedDirectRowKeys.has(r.rowKey)) return;
      countedDirectRowKeys.add(r.rowKey);
      addWeeks(grandWeeks, r.weeks);
      grandTotal += r.total;
      grandTxCount += r.count;
      if (r.total > 0) activeCollectors += 1;
    };

    const matchesSearch = (r: WeeklyDisplayRow): boolean => {
      if (!searchNorm) return true;
      return [r.code, r.name, r.designation, r.area, r.depotLabel]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(searchNorm);
    };

    for (const depotKey of sortedDepotKeys) {
      const depotLabel = depotNameMap.get(depotKey) || getDepotDisplayLabel(depotKey);
      const depotBaseAll = depotScopedBase.filter((r) => r.depotKey === depotKey);
      const depotAreaLeaders = areaLeadersAll.filter((l) => l.depotKey === depotKey);
      const depotLeadersMatched = depotLeadersAll.filter((l) =>
        depotLeaderCoversDepot(l, depotKey)
      );

      // Compute full depot MPO sum for leader roll-ups (never filtered out by roleFilter)
      const depotRollupWeeks = emptyWeeksMap();
      let depotRollupTotal = 0;
      let depotRollupCount = 0;
      for (const r of depotBaseAll) {
        addWeeks(depotRollupWeeks, r.weeks);
        depotRollupTotal += r.total;
        depotRollupCount += r.count;
      }
      // Include own direct deposits of area leaders in this depot into depot roll-up
      for (const al of depotAreaLeaders) {
        addWeeks(depotRollupWeeks, al.weeks);
        depotRollupTotal += al.total;
        depotRollupCount += al.count;
      }

      // Build Area map for this depot
      const areaBuckets = new Map<
        string,
        { label: string; mpos: WeeklyDisplayRow[]; leaders: WeeklyDisplayRow[] }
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

      // Match each AM / Sr. AM to their Area(s)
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
        if (!matchedAny) {
          // Keep unmatched AM/Sr. AM only if they have a direct deposit or user filtered by AM
          if (al.total > 0 || roleFilter === 'AM_GROUP') {
            getOrCreateArea(al.area).leaders.push(al);
          }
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

        // Compute full Area MPO total (used for AM/Sr. AM rollup!)
        const areaWeeks = emptyWeeksMap();
        let areaTotal = 0;
        let areaCount = 0;
        for (const m of bucket.mpos) {
          addWeeks(areaWeeks, m.weeks);
          areaTotal += m.total;
          areaCount += m.count;
        }

        // Emit MPO / Sr. MPO rows when allowed by role filter
        const visibleMposInArea = showMpoRows
          ? bucket.mpos.filter((m) => visibleBaseKeySet.has(m.rowKey))
          : [];
        for (const m of visibleMposInArea) {
          out.push(m);
          addToGrandOnce(m);
          baseStaffShownCount += 1;
          depotRowsEmitted = true;
        }

        // Emit AM / Sr. AM rolled-up rows (their own direct + their Area's MPO total!)
        if (showAmRows) {
          if (bucket.leaders.length > 0) {
            bucket.leaders.sort((a, b) => {
              const ro = ROLE_STYLES[a.roleKey].order - ROLE_STYLES[b.roleKey].order;
              if (ro !== 0) return ro;
              return a.name.localeCompare(b.name);
            });
            for (const al of bucket.leaders) {
              const rollupWeeks = emptyWeeksMap();
              addWeeks(rollupWeeks, areaWeeks);
              addWeeks(rollupWeeks, al.weeks);
              const rollupTotal = areaTotal + al.total;
              const rollupCount = areaCount + al.count;
              const leaderRow: WeeklyDisplayRow = {
                rowKey: `area-leader:${depotKey}:${bucket.label}:${al.rowKey}`,
                rowKind: 'area_subtotal',
                code: al.code,
                name: al.name,
                designation: al.designation,
                roleKey: al.roleKey,
                area: bucket.label,
                depotKey,
                depotLabel,
                weeks: rollupWeeks,
                total: rollupTotal,
                count: rollupCount,
                memberCount: bucket.mpos.length,
              };
              if (
                (!showOnlyCollected || leaderRow.total > 0) &&
                (visibleMposInArea.length > 0 || matchesSearch(leaderRow) || roleFilter === 'AM_GROUP')
              ) {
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
            // Fallback plain emerald Area Total row when no AM/Sr. AM is assigned to this area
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
              weeks: areaWeeks,
              total: areaTotal,
              count: areaCount,
              memberCount: bucket.mpos.length,
            });
          }
        }
      }

      // Emit Depot / Region Leader rolled-up rows (ASM, RSC, RSM)
      const matchingDepotLeadersForFilter = depotLeadersMatched
        .filter((l) => matchesRoleFilter(l.roleKey, roleFilter))
        .sort((a, b) => {
          // Order inside depot footer: ASM -> RSC -> RSM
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
          const diff = footerOrder[a.roleKey] - footerOrder[b.roleKey];
          if (diff !== 0) return diff;
          return a.name.localeCompare(b.name);
        });

      const showDepotLeaders =
        roleFilter === 'ALL' ||
        roleFilter === 'ASM' ||
        roleFilter === 'RSC' ||
        roleFilter === 'RSM';

      if (showDepotLeaders && matchingDepotLeadersForFilter.length > 0) {
        for (const dl of matchingDepotLeadersForFilter) {
          const dlWeeks = emptyWeeksMap();
          addWeeks(dlWeeks, depotRollupWeeks);
          addWeeks(dlWeeks, dl.weeks);
          const dlTotal = depotRollupTotal + dl.total;
          const dlCount = depotRollupCount + dl.count;
          const leaderRow: WeeklyDisplayRow = {
            rowKey: `depot-leader:${depotKey}:${dl.rowKey}`,
            rowKind: 'depot_subtotal',
            code: dl.code,
            name: dl.name,
            designation: dl.designation,
            roleKey: dl.roleKey,
            area: depotLabel,
            depotKey,
            depotLabel,
            weeks: dlWeeks,
            total: dlTotal,
            count: dlCount,
            memberCount: depotBaseAll.length,
          };
          if (
            (!showOnlyCollected || leaderRow.total > 0) &&
            (depotRowsEmitted || matchesSearch(leaderRow) || roleFilter !== 'ALL')
          ) {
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
          weeks: depotRollupWeeks,
          total: depotRollupTotal,
          count: depotRollupCount,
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
      weekTotals: { totals: grandWeeks, grandTotal, txCount: grandTxCount },
      activeMemberCount: activeCollectors,
      displayedStaffCount: staffCountForFooter,
    };
  }, [allMemberRows, depotFilter, roleFilter, showOnlyCollected, searchNorm, memberByCode, memberByName]);

  // Week-detail submissions (when user clicks a specific Week tab)
  const weekFilteredSubs = useMemo(() => {
    return monthSubmissions
      .map((s) => {
        const dayMatch = /^\d{4}-\d{2}-(\d{2})/.exec(String(s.date || '').trim());
        if (!dayMatch) return null;
        const day = Number.parseInt(dayMatch[1], 10);
        if (!Number.isFinite(day) || day < 1) return null;
        const wkKey = getWeekKeyForDay(day, weeks);
        if (!wkKey) return null;
        if (effectiveWeek !== 'ALL' && wkKey !== effectiveWeek) return null;

        const ck = normalizeCodeKey(s.code);
        const nk = normalizeText(s.name).toLowerCase();
        const matched = (ck && memberByCode.get(ck)) || (nk && memberByName.get(nk)) || undefined;
        if (matched && !isMemberActive(matched)) return null;
        const desig = normalizeText(matched?.designation) || normalizeText(s.designation);
        const roleKey = getDetailedRoleKey(desig);
        const rawDepot = normalizeText(matched?.depot) || normalizeText(s.depot);
        const rawArea = normalizeText(matched?.area) || normalizeText(s.area);
        const depotKey = resolveCanonicalDepotKey(rawDepot, rawArea);
        const depotLabel = getDepotDisplayLabel(depotKey, rawDepot);

        if (depotFilter !== 'ALL' && depotKey !== depotFilter) return null;
        if (!matchesRoleFilter(roleKey, roleFilter)) return null;
        if (searchNorm) {
          const haystack = [
            s.code,
            matched?.code,
            s.name,
            matched?.name,
            desig,
            rawArea,
            depotLabel,
            s.bankName,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(searchNorm)) return null;
        }

        return {
          ...s,
          displayCode: normalizeText(matched?.code) || normalizeText(s.code) || '-',
          displayName: normalizeText(matched?.name) || normalizeText(s.name) || 'Unknown',
          displayDesig: desig || (roleKey === 'OTHER' ? 'Staff' : ROLE_STYLES[roleKey].label),
          roleKey,
          displayArea: rawArea || depotLabel,
          depotKey,
          depotLabel,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => {
        const dc = compareDepotKeys(a.depotKey, b.depotKey);
        if (dc !== 0) return dc;
        const ac = a.displayArea.localeCompare(b.displayArea);
        if (ac !== 0) return ac;
        const rc = ROLE_STYLES[a.roleKey].order - ROLE_STYLES[b.roleKey].order;
        if (rc !== 0) return rc;
        return String(b.date || '').localeCompare(String(a.date || ''));
      });
  }, [monthSubmissions, weeks, effectiveWeek, memberByCode, memberByName, depotFilter, roleFilter, searchNorm]);

  const activeKpi = useMemo(() => {
    if (effectiveWeek === 'ALL') {
      const pendingTotal = pendingInMonth.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
      return {
        total: weekTotals.grandTotal,
        txCount: weekTotals.txCount,
        collectors: activeMemberCount,
        totalStaff: displayedStaffCount,
        pendingCount: pendingInMonth.length,
        pendingTotal,
      };
    }
    const total = weekFilteredSubs.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
    const collectors = new Set(weekFilteredSubs.map((s) => normalizeCodeKey(s.displayCode) || s.displayName.toLowerCase()));
    const pendingTotal = pendingInMonth.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
    return {
      total,
      txCount: weekFilteredSubs.length,
      collectors: collectors.size,
      totalStaff: displayedStaffCount,
      pendingCount: pendingInMonth.length,
      pendingTotal,
    };
  }, [effectiveWeek, weekTotals, activeMemberCount, displayedStaffCount, weekFilteredSubs, pendingInMonth]);

  const dailyBreakdown = useMemo(() => {
    if (!activeWeekDef) return [];
    const byDate = new Map<string, { isoDate: string; day: number; amount: number; count: number }>();
    for (let day = activeWeekDef.startDay; day <= activeWeekDef.endDay; day += 1) {
      const isoDate = `${activeMonth}-${String(day).padStart(2, '0')}`;
      byDate.set(isoDate, { isoDate, day, amount: 0, count: 0 });
    }
    for (const s of weekFilteredSubs) {
      const iso = String(s.date || '').slice(0, 10);
      const bucket = byDate.get(iso);
      if (bucket) {
        bucket.amount += Number(s.amount) || 0;
        bucket.count += 1;
      }
    }
    return Array.from(byDate.values());
  }, [activeWeekDef, activeMonth, weekFilteredSubs]);

  const maxDailyAmount = useMemo(
    () => dailyBreakdown.reduce((m, d) => Math.max(m, d.amount), 0),
    [dailyBreakdown]
  );

  const handleExportCsv = () => {
    const lines: string[] = [];
    if (effectiveWeek === 'ALL') {
      lines.push(
        [
          'Depot',
          'Area',
          'Code',
          'Name',
          'Designation',
          ...weeks.map((w) => w.label),
          'Total',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
      for (const row of groupedRows) {
        lines.push(
          [
            row.depotLabel,
            row.area,
            row.code,
            row.name,
            row.designation,
            ...weeks.map((w) => row.weeks[w.key]),
            row.total,
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      }
      lines.push(
        [
          'GRAND TOTAL',
          '',
          '',
          `${displayedStaffCount} Staff (${weekTotals.txCount} deposits)`,
          '',
          ...weeks.map((w) => weekTotals.totals[w.key]),
          weekTotals.grandTotal,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    } else {
      lines.push(
        ['Depot', 'Area', 'Date', 'Code', 'Name', 'Designation', 'Bank / Channel', 'Status', 'Amount']
          .map(escapeCsvCell)
          .join(',')
      );
      for (const s of weekFilteredSubs) {
        lines.push(
          [
            s.depotLabel,
            s.displayArea,
            s.date,
            s.displayCode,
            s.displayName,
            s.displayDesig,
            s.bankName || '',
            s.approvalStatus,
            Number(s.amount) || 0,
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      }
      lines.push(
        ['TOTAL', '', '', '', `${weekFilteredSubs.length} Deposits`, '', '', '', activeKpi.total]
          .map(escapeCsvCell)
          .join(',')
      );
    }

    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `weekly-collection-${activeMonth}-${effectiveWeek}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportPng = () => {
    const isAll = effectiveWeek === 'ALL';
    const headers = isAll
      ? ['Depot', 'Area', 'Code', 'Name', 'Role', ...weeks.map((w) => w.shortLabel), 'Total']
      : ['Depot', 'Area', 'Date', 'Code', 'Name', 'Role', 'Bank', 'Amount'];

    const colWidths = isAll
      ? [95, 130, 74, 210, 74, ...weeks.map(() => 90), 108]
      : [92, 118, 96, 72, 195, 72, 145, 108];

    const tableW = colWidths.reduce((a, b) => a + b, 0);
    const padX = 28;
    const headerH = 74;
    const tableHeaderH = 34;
    const rowH = 29;
    const rowCount = isAll ? groupedRows.length : weekFilteredSubs.length;
    const totalW = tableW + padX * 2;
    const totalH = headerH + tableHeaderH + (rowCount + 1) * rowH + 30;

    const canvas = document.createElement('canvas');
    const scale = 2;
    canvas.width = totalW * scale;
    canvas.height = totalH * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(scale, scale);

    ctx.fillStyle = '#071426';
    ctx.fillRect(0, 0, totalW, totalH);

    // Title
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 20px Inter, system-ui, sans-serif';
    const titleSuffix = activeWeekDef ? ` · ${activeWeekDef.label}` : ' · All Weeks Summary';
    ctx.fillText(`RANGPUR DEPOT — Weekly Collection${titleSuffix}`, padX, 34);
    ctx.fillStyle = '#8FB4DC';
    ctx.font = '12.5px Inter, system-ui, sans-serif';
    const depotText =
      depotFilter === 'ALL'
        ? 'Rangpur · Gaibandha · Rajshahi · Dinajpur'
        : availableDepots.find((d) => d.key === depotFilter)?.label || depotFilter;
    ctx.fillText(
      `Month: ${formatDisplayMonth(activeMonth)} · ${depotText} · ${
        includePending ? 'Approved + Pending' : 'Approved Only'
      } · Total: ৳${fmtNum(isAll ? weekTotals.grandTotal : activeKpi.total)}`,
      padX,
      56
    );

    // Table Header
    let y = headerH;
    ctx.fillStyle = '#0F2A4D';
    ctx.fillRect(padX, y, tableW, tableHeaderH);
    ctx.strokeStyle = '#2B4C77';
    ctx.strokeRect(padX, y, tableW, tableHeaderH);
    ctx.fillStyle = '#00D4FF';
    ctx.font = 'bold 11.5px Inter, system-ui, sans-serif';

    let x = padX;
    headers.forEach((h, i) => {
      const w = colWidths[i];
      const rightAlign = isAll ? i >= 5 : i === 7;
      ctx.textAlign = rightAlign ? 'right' : 'left';
      ctx.fillText(h, rightAlign ? x + w - 7 : x + 7, y + 21);
      x += w;
    });
    y += tableHeaderH;

    if (isAll) {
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

        const cells = [
          row.depotLabel,
          row.area,
          row.code,
          row.name,
          isNamedLeader ? style.label : isDepotSub || isAreaSub ? row.designation : style.label,
          ...weeks.map((w) => (row.weeks[w.key] > 0 ? fmtNum(row.weeks[w.key]) : '-')),
          row.total > 0 ? fmtNum(row.total) : '0',
        ];

        ctx.font =
          isDepotSub || isAreaSub
            ? 'bold 11.5px Inter, system-ui, sans-serif'
            : '11.5px Inter, system-ui, sans-serif';

        let cx = padX;
        cells.forEach((cell, cIdx) => {
          const w = colWidths[cIdx];
          const rightAlign = cIdx >= 5;
          ctx.textAlign = rightAlign ? 'right' : 'left';
          if (isNamedLeader && (cIdx === 3 || cIdx === 4)) {
            ctx.fillStyle = style.canvasNameColor;
          } else if (isDepotSub && !isNamedLeader) {
            ctx.fillStyle = '#7DD3FC';
          } else if (isAreaSub && !isNamedLeader) {
            ctx.fillStyle = '#6EE7B7';
          } else if (cIdx === 3) {
            ctx.fillStyle = style.canvasNameColor;
          } else if (cIdx === headers.length - 1) {
            ctx.fillStyle = row.total > 0 ? '#34F59B' : '#64748B';
          } else {
            ctx.fillStyle = '#E2ECF9';
          }
          const maxChars = Math.max(5, Math.floor((w - 12) / 6.7));
          const text = cell.length > maxChars ? `${cell.slice(0, maxChars - 1)}…` : cell;
          ctx.fillText(text, rightAlign ? cx + w - 7 : cx + (cIdx === 0 ? 10 : 7), y + 18);
          cx += w;
        });
        y += rowH;
      });
    } else {
      weekFilteredSubs.forEach((s) => {
        const style = ROLE_STYLES[s.roleKey];
        ctx.fillStyle = style.canvasBg;
        ctx.fillRect(padX, y, tableW, rowH);
        ctx.fillStyle = style.canvasAccent;
        ctx.fillRect(padX, y, 4, rowH);
        ctx.strokeStyle = '#1B3352';
        ctx.beginPath();
        ctx.moveTo(padX, y + rowH);
        ctx.lineTo(padX + tableW, y + rowH);
        ctx.stroke();

        const cells = [
          s.depotLabel,
          s.displayArea,
          formatDisplayDate(s.date),
          s.displayCode,
          s.displayName,
          style.label,
          s.bankName || '-',
          fmtNum(Number(s.amount) || 0),
        ];
        ctx.font = '11.5px Inter, system-ui, sans-serif';
        let cx = padX;
        cells.forEach((cell, cIdx) => {
          const w = colWidths[cIdx];
          const rightAlign = cIdx === 7;
          ctx.textAlign = rightAlign ? 'right' : 'left';
          ctx.fillStyle =
            cIdx === 4 ? style.canvasNameColor : cIdx === 7 ? '#34F59B' : '#E2ECF9';
          const maxChars = Math.max(5, Math.floor((w - 12) / 6.7));
          const text = cell.length > maxChars ? `${cell.slice(0, maxChars - 1)}…` : cell;
          ctx.fillText(text, rightAlign ? cx + w - 7 : cx + (cIdx === 0 ? 10 : 7), y + 18);
          cx += w;
        });
        y += rowH;
      });
    }

    // Grand Total Footer
    ctx.fillStyle = '#123159';
    ctx.fillRect(padX, y, tableW, rowH);
    ctx.strokeStyle = '#00D4FF';
    ctx.strokeRect(padX, y, tableW, rowH);
    ctx.font = 'bold 12px Inter, system-ui, sans-serif';

    const footerCells = isAll
      ? [
          'TOTAL',
          '',
          '',
          `${displayedStaffCount} Staff (${weekTotals.txCount} dep.)`,
          '',
          ...weeks.map((w) => fmtNum(weekTotals.totals[w.key])),
          fmtNum(weekTotals.grandTotal),
        ]
      : ['TOTAL', '', '', '', `${weekFilteredSubs.length} Deposits`, '', '', fmtNum(activeKpi.total)];

    let fx = padX;
    footerCells.forEach((cell, cIdx) => {
      const w = colWidths[cIdx];
      const rightAlign = isAll ? cIdx >= 5 : cIdx === 7;
      ctx.textAlign = rightAlign ? 'right' : 'left';
      ctx.fillStyle = cIdx === headers.length - 1 ? '#34F59B' : '#FFFFFF';
      ctx.fillText(cell, rightAlign ? fx + w - 7 : fx + 7, y + 19);
      fx += w;
    });

    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `weekly-collection-${activeMonth}-${effectiveWeek}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="space-y-3">
      {/* Header & Controls Bar */}
      <div className="rounded-xl border border-[#1D3252] bg-[#0B1628] p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#00D4FF]/35 bg-[#00D4FF]/10 text-[#00D4FF]">
              <CalendarDays className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-[#F8FBFF] truncate">
                Weekly Collection
              </h2>
              <p className="text-[11px] text-[#8FA8C8] truncate">
                {formatDisplayMonth(activeMonth)} · Rangpur → Gaibandha → Rajshahi → Dinajpur
                {hasPrevMonthSales ? ` · From ${formatDisplayMonth(prevMonth)} sales` : ''}
                {activeWeekDef ? ` · ${activeWeekDef.label}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Month Switcher */}
            <div className="flex items-center rounded-lg border border-[#243B5E] bg-[#070E1A]">
              <button
                type="button"
                onClick={() => onSelectMonth(shiftYearMonth(activeMonth, -1))}
                aria-label="Previous month"
                className="flex h-8 w-8 items-center justify-center text-[#9CB3D1] hover:text-[#00D4FF] cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <input
                type="month"
                value={activeMonth}
                onChange={(e) => {
                  if (e.target.value) onSelectMonth(e.target.value);
                }}
                aria-label="Select month"
                className="bg-transparent px-1.5 py-1 text-xs font-medium text-[#F8FBFF] outline-none [color-scheme:dark]"
              />
              <button
                type="button"
                onClick={() => onSelectMonth(shiftYearMonth(activeMonth, 1))}
                aria-label="Next month"
                className="flex h-8 w-8 items-center justify-center text-[#9CB3D1] hover:text-[#00D4FF] cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#243B5E] bg-[#0F1E34] px-2.5 text-xs font-medium text-[#E2ECF9] hover:border-[#34F59B]/60 hover:text-[#34F59B] cursor-pointer transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportPng}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#00D4FF]/40 bg-[#00D4FF]/10 px-2.5 text-xs font-medium text-[#00D4FF] hover:bg-[#00D4FF]/20 cursor-pointer transition-colors"
            >
              <ImageDown className="h-3.5 w-3.5" />
              <span>PNG</span>
            </button>
          </div>
        </div>

        {/* Week Selector Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedWeek('ALL')}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              effectiveWeek === 'ALL'
                ? 'border-[#00D4FF] bg-[#00D4FF]/15 text-[#00D4FF]'
                : 'border-[#243B5E] bg-[#070E1A] text-[#9CB3D1] hover:text-[#F8FBFF]'
            }`}
          >
            All Weeks
          </button>
          {weeks.map((w) => {
            const isSelected = effectiveWeek === w.key;
            const wkTotal = weekTotals.totals[w.key];
            return (
              <div
                key={w.key}
                className={`inline-flex items-center rounded-lg border transition-colors ${
                  isSelected
                    ? 'border-[#00D4FF] bg-[#00D4FF]/15 text-[#00D4FF]'
                    : 'border-[#243B5E] bg-[#070E1A] text-[#9CB3D1] hover:text-[#F8FBFF]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedWeek(w.key)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium cursor-pointer"
                >
                  <span className="font-semibold">{w.label}</span>
                  {wkTotal > 0 && (
                    <span className="font-mono-num text-[10px] text-[#34F59B]">
                      ৳{fmtNum(wkTotal)}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => openWeeksEditor(w.key)}
                  title={`Edit ${WEEK_NUMBER_LABELS[w.key]} dates`}
                  aria-label={`Edit ${WEEK_NUMBER_LABELS[w.key]} dates`}
                  className="mr-1 inline-flex h-5 w-5 items-center justify-center rounded text-cyan-300/75 hover:bg-white/10 hover:text-[#00D4FF] cursor-pointer"
                >
                  <Pencil className="h-3 w-3" />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => (editingWeeks ? setEditingWeeks(false) : openWeeksEditor())}
            title="Edit Week 1–5 date ranges"
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              editingWeeks || hasCustomWeeks
                ? 'border-[#00D4FF]/60 bg-[#00D4FF]/10 text-[#00D4FF]'
                : 'border-[#243B5E] bg-[#0F1E34] text-[#C6D8ED] hover:border-[#00D4FF]/50 hover:text-[#00D4FF]'
            }`}
          >
            <Pencil className="h-3 w-3" />
            <span>Edit Dates</span>
          </button>
        </div>

        {/* Inline Week Date Range Editor */}
        {editingWeeks && (
          <div className="rounded-lg border border-[#00D4FF]/40 bg-[#071426] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-[#F8FBFF]">
                  Update Week Date Ranges — {formatDisplayMonth(activeMonth)}
                </p>
                <p className="text-[11px] text-[#8FA8C8]">
                  Enter day numbers (1–{totalDaysInMonth}). Set{' '}
                  <span className="font-mono-num text-[#00D4FF]">0–0</span> to hide a week and
                  exclude its collection.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingWeeks(false);
                  setWeekEditError('');
                }}
                aria-label="Close week editor"
                className="flex h-6 w-6 items-center justify-center rounded border border-[#243B5E] text-[#9CB3D1] hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {WEEK_KEY_ORDER.map((key) => {
                const isFocused = focusedEditWeek === key;
                const d = weekDrafts[key];
                const isHiddenWeek =
                  (d.startDay.trim() === '0' && d.endDay.trim() === '0') ||
                  (!d.startDay.trim() && !d.endDay.trim());
                return (
                  <div
                    key={key}
                    className={`rounded-lg border p-2 ${
                      isFocused
                        ? 'border-[#00D4FF] bg-[#0B2242]'
                        : isHiddenWeek
                          ? 'border-[#1D3252]/70 bg-[#070E1A]/80 opacity-80'
                          : 'border-[#1D3252] bg-[#0A182E]'
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-1">
                      <p className="text-[11px] font-semibold text-[#00D4FF]">
                        {WEEK_NUMBER_LABELS[key]}
                      </p>
                      {isHiddenWeek ? (
                        <span className="text-[10px] font-medium text-[#738BA8]">Off</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setWeekEditError('');
                            setWeekDrafts((prev) => ({
                              ...prev,
                              [key]: { startDay: '0', endDay: '0' },
                            }));
                          }}
                          title={`Set ${WEEK_NUMBER_LABELS[key]} to 0–0 (hide)`}
                          className="text-[10px] text-[#738BA8] hover:text-rose-300 cursor-pointer"
                        >
                          0–0
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        max={totalDaysInMonth}
                        value={d.startDay}
                        autoFocus={isFocused}
                        onChange={(e) => {
                          setWeekEditError('');
                          setWeekDrafts((prev) => ({
                            ...prev,
                            [key]: { ...prev[key], startDay: e.target.value },
                          }));
                        }}
                        placeholder="0"
                        aria-label={`${WEEK_NUMBER_LABELS[key]} start day`}
                        className="w-full h-7 rounded border border-[#243B5E] bg-[#070E1A] px-2 text-center font-mono-num text-xs text-white outline-none focus:border-[#00D4FF]"
                      />
                      <span className="text-xs text-[#738BA8]">–</span>
                      <input
                        type="number"
                        min={0}
                        max={totalDaysInMonth}
                        value={d.endDay}
                        onChange={(e) => {
                          setWeekEditError('');
                          setWeekDrafts((prev) => ({
                            ...prev,
                            [key]: { ...prev[key], endDay: e.target.value },
                          }));
                        }}
                        placeholder="0"
                        aria-label={`${WEEK_NUMBER_LABELS[key]} end day`}
                        className="w-full h-7 rounded border border-[#243B5E] bg-[#070E1A] px-2 text-center font-mono-num text-xs text-white outline-none focus:border-[#00D4FF]"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {weekEditError && (
              <p className="text-[11px] font-medium text-rose-300">{weekEditError}</p>
            )}
            {!weekEditError && weekOverlapWarning && (
              <p className="text-[11px] font-medium text-amber-300">{weekOverlapWarning}</p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                onClick={handleResetWeeks}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#243B5E] bg-[#0B1628] px-2.5 text-xs font-medium text-[#9CB3D1] hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset Default</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingWeeks(false);
                  setWeekEditError('');
                }}
                className="inline-flex h-8 items-center rounded-lg border border-[#243B5E] bg-[#0B1628] px-3 text-xs font-medium text-[#C6D8ED] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveWeeks}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#34F59B]/60 bg-[#34F59B]/15 px-3 text-xs font-bold text-[#34F59B] hover:bg-[#34F59B]/25 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Save Dates</span>
              </button>
            </div>
          </div>
        )}

        {/* Filter Row */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <div className="relative sm:col-span-4">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#738BA8]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, code, area, role..."
              className="w-full h-8 rounded-lg border border-[#243B5E] bg-[#070E1A] pl-8 pr-2.5 text-xs text-[#F8FBFF] placeholder:text-[#647D9B] outline-none focus:border-[#00D4FF]"
            />
          </div>

          <div className="sm:col-span-2">
            <select
              value={depotFilter}
              onChange={(e) => setDepotFilter(e.target.value)}
              aria-label="Filter by depot"
              className="w-full h-8 rounded-lg border border-[#243B5E] bg-[#070E1A] px-2 text-xs text-[#F8FBFF] outline-none focus:border-[#00D4FF]"
            >
              <option value="ALL">All Depots</option>
              {availableDepots.map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as RoleFilterValue)}
              aria-label="Filter by role"
              className="w-full h-8 rounded-lg border border-[#243B5E] bg-[#070E1A] px-2 text-xs text-[#F8FBFF] outline-none focus:border-[#00D4FF]"
            >
              <option value="ALL">All Roles</option>
              <option value="RSM">RSM</option>
              <option value="RSC">RSC</option>
              <option value="ASM">ASM</option>
              <option value="AM_GROUP">AM / Sr. AM</option>
              <option value="MPO_GROUP">MPO / Sr. MPO</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <button
              type="button"
              onClick={() => setShowOnlyCollected((p) => !p)}
              className={`w-full h-8 rounded-lg border px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                showOnlyCollected
                  ? 'border-[#00D4FF]/60 bg-[#00D4FF]/15 text-[#00D4FF]'
                  : 'border-[#243B5E] bg-[#070E1A] text-[#9CB3D1] hover:text-[#F8FBFF]'
              }`}
            >
              {showOnlyCollected ? 'Collected Only' : 'All Staff'}
            </button>
          </div>

          <div className="sm:col-span-2">
            <button
              type="button"
              onClick={() => setIncludePending((p) => !p)}
              className={`w-full h-8 rounded-lg border px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                includePending
                  ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
                  : 'border-[#243B5E] bg-[#070E1A] text-[#9CB3D1] hover:text-[#F8FBFF]'
              }`}
            >
              {includePending ? 'Incl. Pending' : 'Approved Only'}
            </button>
          </div>
        </div>

        {/* Role Color Legend */}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px]">
          <span className="text-[#738BA8] font-medium mr-0.5">Colors:</span>
          {(['RSM', 'RSC', 'ASM', 'SR_AM', 'AM'] as DetailedRoleKey[]).map(
            (rk) => (
              <span
                key={rk}
                className={`rounded px-1.5 py-0.5 ${ROLE_STYLES[rk].badgeClass}`}
              >
                {ROLE_STYLES[rk].label}
              </span>
            )
          )}
          <span className="rounded border border-emerald-400/50 bg-[#123D2B] px-1.5 py-0.5 font-semibold text-emerald-300">
            Area Total
          </span>
          <span className="rounded border border-sky-400/60 bg-[#0E3A5E] px-1.5 py-0.5 font-bold text-sky-300">
            Depot Total
          </span>
        </div>
      </div>

      {/* Compact KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="rounded-xl border border-[#1D3252] bg-[#0B1628] px-3.5 py-2.5">
          <p className="text-[11px] text-[#8FA8C8]">
            {activeWeekDef ? `${activeWeekDef.shortLabel} Collection` : 'Weekly Total'}
          </p>
          <p className="mt-0.5 font-mono-num text-lg font-bold text-[#34F59B]">
            {formatTaka(activeKpi.total)}
          </p>
        </div>
        <div className="rounded-xl border border-[#1D3252] bg-[#0B1628] px-3.5 py-2.5">
          <p className="text-[11px] text-[#8FA8C8]">Staff Shown / Deposits</p>
          <p className="mt-0.5 font-mono-num text-lg font-bold text-[#F8FBFF]">
            {activeKpi.totalStaff}{' '}
            <span className="text-xs font-medium text-[#8FA8C8]">({activeKpi.txCount} dep.)</span>
          </p>
        </div>
        <div className="rounded-xl border border-[#1D3252] bg-[#0B1628] px-3.5 py-2.5">
          <p className="text-[11px] text-[#8FA8C8]">Active Collectors</p>
          <p className="mt-0.5 font-mono-num text-lg font-bold text-[#00D4FF]">
            {activeKpi.collectors}
          </p>
        </div>
        <div className="rounded-xl border border-[#1D3252] bg-[#0B1628] px-3.5 py-2.5">
          <p className="text-[11px] text-[#8FA8C8]">Pending ({formatDisplayMonth(activeMonth)})</p>
          <p className="mt-0.5 font-mono-num text-lg font-bold text-amber-300">
            {activeKpi.pendingCount > 0
              ? `${activeKpi.pendingCount} (${formatTaka(activeKpi.pendingTotal)})`
              : '0'}
          </p>
        </div>
      </div>

      {/* Selected Week Day-by-Day Bar Breakdown */}
      {activeWeekDef && (
        <div className="rounded-xl border border-[#1D3252] bg-[#0B1628] p-3.5">
          <p className="mb-2.5 text-xs font-semibold text-[#E2ECF9]">
            Daily Breakdown — {activeWeekDef.label}
          </p>
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {dailyBreakdown.map((d) => {
              const pct =
                maxDailyAmount > 0 ? Math.max(6, Math.round((d.amount / maxDailyAmount) * 100)) : 0;
              return (
                <div
                  key={d.isoDate}
                  className="flex flex-col items-center rounded-lg border border-[#1D3252] bg-[#070E1A] px-1 py-2"
                >
                  <div className="flex h-16 w-full items-end justify-center px-1.5">
                    <div
                      className="w-full max-w-[26px] rounded-t bg-gradient-to-t from-[#00A3CC] to-[#34F59B] transition-all"
                      style={{
                        height: d.amount > 0 ? `${pct}%` : '2px',
                        opacity: d.amount > 0 ? 1 : 0.2,
                      }}
                    />
                  </div>
                  <span className="mt-1.5 text-[10px] font-semibold text-[#9CB3D1]">{d.day}</span>
                  <span className="mt-0.5 font-mono-num text-[9.5px] font-medium text-[#34F59B] truncate max-w-full">
                    {d.amount > 0 ? `৳${fmtNum(d.amount)}` : '-'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Grouped Table */}
      <div className="rounded-xl border border-[#1D3252] bg-[#0B1628] overflow-hidden">
        {effectiveWeek === 'ALL' ? (
          weeks.length === 0 || groupedRows.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
              <Wallet className="h-9 w-9 text-[#4E698B] mb-2" />
              <p className="text-sm font-semibold text-[#F8FBFF]">
                {weeks.length === 0
                  ? `All weeks are set to 0–0 for ${formatDisplayMonth(activeMonth)}`
                  : `No staff or collection found for ${formatDisplayMonth(activeMonth)}`}
              </p>
              <p className="mt-1 text-xs text-[#8FA8C8] max-w-sm">
                {weeks.length === 0
                  ? 'Click Edit Dates (or Reset Default) to turn any week back on.'
                  : 'Add members or switch off Collected Only to see all MPO, Sr. MPO, AM, Sr. AM, ASM, and RSM names.'}
              </p>
              {weeks.length === 0 ? (
                <button
                  type="button"
                  onClick={() => openWeeksEditor()}
                  className="mt-3 rounded-lg border border-[#00D4FF]/45 bg-[#00D4FF]/10 px-3.5 py-1.5 text-xs font-semibold text-[#00D4FF] hover:bg-[#00D4FF]/20 cursor-pointer"
                >
                  Edit Dates
                </button>
              ) : (
                onNavigateToDeposits && (
                  <button
                    type="button"
                    onClick={onNavigateToDeposits}
                    className="mt-3 rounded-lg border border-[#00D4FF]/45 bg-[#00D4FF]/10 px-3.5 py-1.5 text-xs font-semibold text-[#00D4FF] hover:bg-[#00D4FF]/20 cursor-pointer"
                  >
                    Open Bank Deposits
                  </button>
                )
              )}
            </div>
          ) : (
            <div className="max-h-[calc(100vh-270px)] min-h-[320px] overflow-auto">
              <table className="w-full border-separate border-spacing-0 text-xs">
                <thead>
                  <tr className="bg-[#071A36] text-[#D7E6F9]">
                    <th className="sticky top-0 left-0 z-30 bg-[#071A36] border-b border-r border-[#243B5E] px-2.5 py-2 text-left whitespace-nowrap shadow-[2px_2px_6px_rgba(0,0,0,0.4)]">
                      Depot
                    </th>
                    <th className="sticky top-0 z-20 bg-[#071A36] border-b border-r border-[#243B5E] px-2.5 py-2 text-left whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                      Area
                    </th>
                    <th className="sticky top-0 z-20 bg-[#071A36] border-b border-r border-[#243B5E] px-2 py-2 text-left whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                      Code
                    </th>
                    <th className="sticky top-0 z-20 bg-[#071A36] border-b border-r border-[#243B5E] px-2.5 py-2 text-left whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                      Employee Name
                    </th>
                    <th className="sticky top-0 z-20 bg-[#071A36] border-b border-r border-[#243B5E] px-2 py-2 text-center whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                      Role
                    </th>
                    {weeks.map((w) => (
                      <th
                        key={w.key}
                        className="sticky top-0 z-20 bg-[#071A36] border-b border-r border-[#243B5E] px-2.5 py-2 text-right whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]"
                      >
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setSelectedWeek(w.key)}
                            title={`View ${w.label} details`}
                            className="font-semibold text-[#00D4FF] hover:underline cursor-pointer"
                          >
                            {w.label}
                          </button>
                          <button
                            type="button"
                            onClick={() => openWeeksEditor(w.key)}
                            title={`Edit ${WEEK_NUMBER_LABELS[w.key]} dates`}
                            aria-label={`Edit ${WEEK_NUMBER_LABELS[w.key]} dates`}
                            className="inline-flex h-4 w-4 items-center justify-center rounded text-cyan-300/75 hover:bg-white/15 hover:text-[#00D4FF] cursor-pointer"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        </div>
                      </th>
                    ))}
                    <th className="sticky top-0 z-20 bg-[#071A36] border-b border-[#243B5E] px-3 py-2 text-right text-[#34F59B] whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {groupedRows.map((row) => {
                    if (row.rowKind === 'depot_subtotal') {
                      const isNamedLeader = row.roleKey !== 'OTHER';
                      const style = ROLE_STYLES[row.roleKey];
                      return (
                        <tr
                          key={row.rowKey}
                          className={
                            isNamedLeader
                              ? `group font-bold border-y ${style.trClass}`
                              : 'bg-[#0E3A5E] font-bold text-sky-200 border-y border-sky-400/50'
                          }
                        >
                          {isNamedLeader ? (
                            <>
                              <td
                                className={`sticky left-0 z-10 border-b border-r border-[#1D3252]/70 px-2.5 py-2 text-[#CBD9EB] whitespace-nowrap ${style.stickyBgClass} ${style.borderLeftClass}`}
                              >
                                {row.depotLabel}
                              </td>
                              <td className="border-b border-r border-[#1D3252]/70 px-2.5 py-2 text-[#E2ECF9] whitespace-nowrap">
                                {row.area} ({row.memberCount})
                              </td>
                              <td className="border-b border-r border-[#1D3252]/70 px-2 py-2 font-mono-num text-[#E2ECF9] whitespace-nowrap">
                                {row.code}
                              </td>
                              <td
                                className={`border-b border-r border-[#1D3252]/70 px-2.5 py-2 whitespace-nowrap ${style.nameClass}`}
                              >
                                {row.name}
                              </td>
                              <td className="border-b border-r border-[#1D3252]/70 px-2 py-1.5 text-center whitespace-nowrap">
                                <span
                                  className={`inline-block rounded px-1.5 py-0.5 text-[10px] ${style.badgeClass}`}
                                >
                                  {style.label}
                                </span>
                              </td>
                            </>
                          ) : (
                            <td
                              colSpan={5}
                              className="border-b border-r border-[#1E4F78] px-3 py-2 text-left tracking-wide whitespace-nowrap"
                            >
                              {row.name} · {row.count} deposits
                            </td>
                          )}
                          {weeks.map((w) => (
                            <td
                              key={w.key}
                              className="border-b border-r border-[#1E4F78]/80 px-2.5 py-2 text-right font-mono-num whitespace-nowrap text-white"
                            >
                              {row.weeks[w.key] > 0 ? fmtNum(row.weeks[w.key]) : '-'}
                            </td>
                          ))}
                          <td className="border-b border-[#1E4F78]/80 px-3 py-2 text-right font-mono-num whitespace-nowrap text-[#34F59B]">
                            {fmtNum(row.total)}
                          </td>
                        </tr>
                      );
                    }

                    if (row.rowKind === 'area_subtotal') {
                      const isNamedLeader = row.roleKey !== 'OTHER';
                      const style = ROLE_STYLES[row.roleKey];
                      return (
                        <tr
                          key={row.rowKey}
                          className={
                            isNamedLeader
                              ? `group font-semibold border-y ${style.trClass}`
                              : 'bg-[#123D2B] font-semibold text-emerald-200 border-y border-emerald-400/35'
                          }
                        >
                          {isNamedLeader ? (
                            <>
                              <td
                                className={`sticky left-0 z-10 border-b border-r border-[#1D3252]/70 px-2.5 py-1.5 text-[#CBD9EB] whitespace-nowrap ${style.stickyBgClass} ${style.borderLeftClass}`}
                              >
                                {row.depotLabel}
                              </td>
                              <td className="border-b border-r border-[#1D3252]/70 px-2.5 py-1.5 text-[#E2ECF9] whitespace-nowrap">
                                {row.area} ({row.memberCount})
                              </td>
                              <td className="border-b border-r border-[#1D3252]/70 px-2 py-1.5 font-mono-num text-[#E2ECF9] whitespace-nowrap">
                                {row.code}
                              </td>
                              <td
                                className={`border-b border-r border-[#1D3252]/70 px-2.5 py-1.5 whitespace-nowrap ${style.nameClass}`}
                              >
                                {row.name}
                              </td>
                              <td className="border-b border-r border-[#1D3252]/70 px-2 py-1 text-center whitespace-nowrap">
                                <span
                                  className={`inline-block rounded px-1.5 py-0.5 text-[10px] ${style.badgeClass}`}
                                >
                                  {style.label}
                                </span>
                              </td>
                            </>
                          ) : (
                            <td
                              colSpan={5}
                              className="border-b border-r border-[#1E5640] px-3 py-1.5 text-left whitespace-nowrap"
                            >
                              {row.name}
                            </td>
                          )}
                          {weeks.map((w) => (
                            <td
                              key={w.key}
                              className="border-b border-r border-[#1D3252]/70 px-2.5 py-1.5 text-right font-mono-num whitespace-nowrap text-white"
                            >
                              {row.weeks[w.key] > 0 ? fmtNum(row.weeks[w.key]) : '-'}
                            </td>
                          ))}
                          <td className="border-b border-[#1D3252]/70 px-3 py-1.5 text-right font-mono-num whitespace-nowrap text-[#34F59B]">
                            {fmtNum(row.total)}
                          </td>
                        </tr>
                      );
                    }

                    const style = ROLE_STYLES[row.roleKey];
                    return (
                      <tr key={row.rowKey} className={`group transition-colors ${style.trClass}`}>
                        <td
                          className={`sticky left-0 z-10 border-b border-r border-[#1D3252]/70 px-2.5 py-1.5 text-[#CBD9EB] whitespace-nowrap ${style.stickyBgClass} ${style.borderLeftClass}`}
                        >
                          {row.depotLabel}
                        </td>
                        <td className="border-b border-r border-[#1D3252]/70 px-2.5 py-1.5 text-[#C6D8ED] whitespace-nowrap">
                          {row.area}
                        </td>
                        <td className="border-b border-r border-[#1D3252]/70 px-2 py-1.5 font-mono-num text-[#9CB3D1] whitespace-nowrap">
                          {row.code}
                        </td>
                        <td
                          className={`border-b border-r border-[#1D3252]/70 px-2.5 py-1.5 whitespace-nowrap ${style.nameClass}`}
                        >
                          {row.name}
                        </td>
                        <td className="border-b border-r border-[#1D3252]/70 px-2 py-1 text-center whitespace-nowrap">
                          <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] ${style.badgeClass}`}>
                            {style.label}
                          </span>
                        </td>
                        {weeks.map((w) => {
                          const val = row.weeks[w.key];
                          return (
                            <td
                              key={w.key}
                              className={`border-b border-r border-[#1D3252]/70 px-2.5 py-1.5 text-right font-mono-num whitespace-nowrap ${
                                val > 0 ? 'text-[#F0F7FF] font-medium' : 'text-[#526B8A]'
                              }`}
                            >
                              {val > 0 ? fmtNum(val) : '-'}
                            </td>
                          );
                        })}
                        <td
                          className={`border-b border-[#1D3252]/70 px-3 py-1.5 text-right font-mono-num font-bold whitespace-nowrap ${
                            row.total > 0 ? 'text-[#34F59B]' : 'text-[#5E7899]'
                          }`}
                        >
                          {row.total > 0 ? fmtNum(row.total) : '0'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="font-bold text-[#FFFFFF]">
                    <td
                      colSpan={5}
                      className="sticky bottom-0 left-0 z-30 bg-[#123159] border-t-2 border-r border-t-[#00D4FF] border-r-[#2B4C77] px-3 py-2.5 text-left whitespace-nowrap shadow-[0_-2px_6px_rgba(0,0,0,0.45)]"
                    >
                      GRAND TOTAL ({displayedStaffCount} staff · {weekTotals.txCount} deposits)
                    </td>
                    {weeks.map((w) => (
                      <td
                        key={w.key}
                        className="sticky bottom-0 z-20 bg-[#123159] border-t-2 border-r border-t-[#00D4FF] border-r-[#2B4C77] px-2.5 py-2.5 text-right font-mono-num whitespace-nowrap shadow-[0_-2px_6px_rgba(0,0,0,0.45)]"
                      >
                        {fmtNum(weekTotals.totals[w.key])}
                      </td>
                    ))}
                    <td className="sticky bottom-0 z-20 bg-[#123159] border-t-2 border-t-[#00D4FF] px-3 py-2.5 text-right font-mono-num text-[#34F59B] whitespace-nowrap shadow-[0_-2px_6px_rgba(0,0,0,0.45)]">
                      {fmtNum(weekTotals.grandTotal)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )
        ) : weekFilteredSubs.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
            <Wallet className="h-9 w-9 text-[#4E698B] mb-2" />
            <p className="text-sm font-semibold text-[#F8FBFF]">
              No collections recorded in {activeWeekDef?.label}
            </p>
            <button
              type="button"
              onClick={() => setSelectedWeek('ALL')}
              className="mt-3 rounded-lg border border-[#243B5E] bg-[#0F1E34] px-3.5 py-1.5 text-xs font-medium text-[#E2ECF9] hover:border-[#00D4FF] cursor-pointer"
            >
              Show All Weeks
            </button>
          </div>
        ) : (
          <div className="max-h-[calc(100vh-270px)] min-h-[320px] overflow-auto">
            <table className="w-full border-separate border-spacing-0 text-xs">
              <thead>
                <tr className="bg-[#071A36] text-[#D7E6F9]">
                  <th className="sticky top-0 left-0 z-30 bg-[#071A36] border-b border-r border-[#243B5E] px-2.5 py-2 text-left whitespace-nowrap shadow-[2px_2px_6px_rgba(0,0,0,0.4)]">
                    Depot
                  </th>
                  <th className="sticky top-0 z-20 bg-[#071A36] border-b border-r border-[#243B5E] px-2.5 py-2 text-left whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                    Area
                  </th>
                  <th className="sticky top-0 z-20 bg-[#071A36] border-b border-r border-[#243B5E] px-2.5 py-2 text-left whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                    Date
                  </th>
                  <th className="sticky top-0 z-20 bg-[#071A36] border-b border-r border-[#243B5E] px-2 py-2 text-left whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                    Code
                  </th>
                  <th className="sticky top-0 z-20 bg-[#071A36] border-b border-r border-[#243B5E] px-2.5 py-2 text-left whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                    Employee Name
                  </th>
                  <th className="sticky top-0 z-20 bg-[#071A36] border-b border-r border-[#243B5E] px-2 py-2 text-center whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                    Role
                  </th>
                  <th className="sticky top-0 z-20 bg-[#071A36] border-b border-r border-[#243B5E] px-2.5 py-2 text-left whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                    Bank / Channel
                  </th>
                  <th className="sticky top-0 z-20 bg-[#071A36] border-b border-r border-[#243B5E] px-2 py-2 text-center whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                    Status
                  </th>
                  <th className="sticky top-0 z-20 bg-[#071A36] border-b border-[#243B5E] px-3 py-2 text-right text-[#34F59B] whitespace-nowrap shadow-[0_2px_4px_rgba(0,0,0,0.35)]">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {weekFilteredSubs.map((s) => {
                  const style = ROLE_STYLES[s.roleKey];
                  return (
                    <tr key={s.id} className={style.trClass}>
                      <td
                        className={`border-b border-r border-[#1D3252]/70 px-2.5 py-1.5 text-[#CBD9EB] whitespace-nowrap ${style.borderLeftClass}`}
                      >
                        {s.depotLabel}
                      </td>
                      <td className="border-b border-r border-[#1D3252]/70 px-2.5 py-1.5 text-[#C6D8ED] whitespace-nowrap">
                        {s.displayArea}
                      </td>
                      <td className="border-b border-r border-[#1D3252]/70 px-2.5 py-1.5 text-[#E5EFFB] whitespace-nowrap">
                        {formatDisplayDate(s.date)}
                      </td>
                      <td className="border-b border-r border-[#1D3252]/70 px-2 py-1.5 font-mono-num text-[#9CB3D1] whitespace-nowrap">
                        {s.displayCode}
                      </td>
                      <td
                        className={`border-b border-r border-[#1D3252]/70 px-2.5 py-1.5 whitespace-nowrap ${style.nameClass}`}
                      >
                        {s.displayName}
                      </td>
                      <td className="border-b border-r border-[#1D3252]/70 px-2 py-1 text-center whitespace-nowrap">
                        <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] ${style.badgeClass}`}>
                          {style.label}
                        </span>
                      </td>
                      <td className="border-b border-r border-[#1D3252]/70 px-2.5 py-1.5 text-[#C6D8ED] whitespace-nowrap">
                        {s.bankName || '-'}
                      </td>
                      <td className="border-b border-r border-[#1D3252]/70 px-2 py-1.5 text-center whitespace-nowrap">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            s.approvalStatus === 'APPROVED'
                              ? 'bg-[#34F59B]/15 text-[#34F59B]'
                              : 'bg-amber-500/15 text-amber-300'
                          }`}
                        >
                          {s.approvalStatus}
                        </span>
                      </td>
                      <td className="border-b border-[#1D3252]/70 px-3 py-1.5 text-right font-mono-num font-bold text-[#34F59B] whitespace-nowrap">
                        {fmtNum(Number(s.amount) || 0)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="font-bold text-[#FFFFFF]">
                  <td
                    colSpan={8}
                    className="sticky bottom-0 left-0 z-30 bg-[#123159] border-t-2 border-r border-t-[#00D4FF] border-r-[#2B4C77] px-3 py-2 text-left whitespace-nowrap shadow-[0_-2px_6px_rgba(0,0,0,0.45)]"
                  >
                    {activeWeekDef?.label} Total ({weekFilteredSubs.length} deposits)
                  </td>
                  <td className="sticky bottom-0 z-20 bg-[#123159] border-t-2 border-t-[#00D4FF] px-3 py-2 text-right font-mono-num text-[#34F59B] whitespace-nowrap shadow-[0_-2px_6px_rgba(0,0,0,0.45)]">
                    {fmtNum(activeKpi.total)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
