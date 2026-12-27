import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Member, MonthlySalesRecord } from '../types/depot';
import { DEPOT_STOCK_PRODUCTS } from '../data/depotStockCatalog';
import {
  PRODUCT_PRICES_STORAGE_KEY,
  PRODUCT_PRICES_UPDATED_EVENT,
  readStoredProductPrices,
} from './ProductPriceListReport';
import {
  readStoredSalaryRecords,
  SALARY_RECORDS_UPDATED_EVENT,
  SALARY_STORAGE_KEY,
  SalaryEntry,
} from './SalaryAndTaDaPanel';
import { readSpreadsheetRows } from '../utils/memberSheetParser';
import { emitActivitySms } from '../utils/adminPermission';
import {
  codesMatchByAlias,
  currentYearMonth,
  formatDisplayMonth,
  normalizeCodeKey,
} from '../utils/depotCalculators';
import {
  MPO_RETURNS_STORAGE_KEY,
  MPO_RETURNS_UPDATED_EVENT,
} from '../utils/mpoReturnMarketSync';
import { syncMpoReturnsIntoClosingStock } from './ClosingDepotStockReport';
import { TablePaginationBar, useTablePagination } from './TablePaginationBar';

export type MpoReturnReason =
  | 'Market Return'
  | 'Date Expiry'
  | 'Damage'
  | 'Sales Return'
  | 'Other';

const RETURN_REASONS: MpoReturnReason[] = [
  'Market Return',
  'Date Expiry',
  'Damage',
  'Sales Return',
  'Other',
];

export interface MpoReturnRecord {
  id: string;
  yearMonth: string; // YYYY-MM
  date: string; // YYYY-MM-DD
  mpoCode: string;
  mpoName: string;
  depot: string;
  area: string;
  productCode: string;
  productName: string;
  packSize: string;
  qty: number;
  unitPrice: number;
  amount: number;
  reason: MpoReturnReason;
  note: string;
  createdAtMs: number;
}

interface MpoReturnSheetMeta {
  date?: string; // YYYY-MM-DD
  amName?: string;
  area?: string;
  finePct?: number; // default 10
  salesOverride?: string; // blank = auto from monthlySales
  salary?: string; // e.g. '18000'
  salaryDeductionOverride?: string; // blank = auto pro-rata
  receivedByName?: string;
  receivedByTitle?: string;
}

const STORAGE_KEY = MPO_RETURNS_STORAGE_KEY;
const META_STORAGE_KEY = 'rangpur_depot_mpo_return_meta_v1';

const DEFAULT_FINE_PCT = 10;
const DEFAULT_RECEIVED_BY_NAME = 'Md. Rafiqul islam ( Ratan )';
const DEFAULT_RECEIVED_BY_TITLE = 'DIC , Rangpur Depot';

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function readAllReturns(): MpoReturnRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAllReturns(records: MpoReturnRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota errors
  }
}

function readAllMeta(): Record<string, MpoReturnSheetMeta> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(META_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeAllMeta(meta: Record<string, MpoReturnSheetMeta>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function fmtTrim(n: number, maxDecimals = 2): string {
  const num = Number(n) || 0;
  const factor = 10 ** maxDecimals;
  const rounded = Math.round(num * factor) / factor;
  if (Object.is(rounded, -0)) return '0';
  return rounded.toFixed(maxDecimals).replace(/\.?0+$/, '') || '0';
}

function fmtComma2(n: number): string {
  const num = Number(n) || 0;
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatMonthQuote(ym: string): string {
  const [yStr, mStr] = (ym || currentYearMonth()).split('-');
  const mIdx = Math.max(0, Math.min(11, (Number.parseInt(mStr, 10) || 1) - 1));
  const yy = (yStr || '').slice(-2);
  return `${SHORT_MONTHS[mIdx]}'${yy}`;
}

function formatDotDate(iso: string): string {
  if (!iso) return '';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso;
  return `${m[3]}.${m[2]}.${m[1]}`;
}

function shiftYearMonth(ym: string, delta: number): string {
  const [yStr, mStr] = (ym || currentYearMonth()).split('-');
  const y = Number.parseInt(yStr, 10) || new Date().getFullYear();
  const m = Number.parseInt(mStr, 10) || new Date().getMonth() + 1;
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function defaultDateForMonth(ym: string): string {
  const today = new Date();
  const todayYm = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  if (ym === todayYm) {
    return `${todayYm}-${String(today.getDate()).padStart(2, '0')}`;
  }
  return `${ym}-01`;
}

function normText(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '').trim();
}

function normHeader(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function makeMpoKey(code: string, name: string): string {
  const c = normText(code);
  if (c) return `c:${c}`;
  const n = normText(name);
  return n ? `n:${n}` : 'n:unknown';
}

function metaKey(yearMonth: string, mpoKey: string): string {
  return `${yearMonth}__${mpoKey}`;
}

function parseDelimitedText(text: string): string[][] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (lines.length === 0) return [];
  const sample = lines[0];
  const delim =
    sample.includes('\t') ? '\t' : sample.split(';').length > sample.split(',').length ? ';' : ',';
  return lines.map((line) => {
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
      } else if (ch === delim && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  });
}

function parseNum(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const cleaned = raw.replace(/,/g, '').replace(/৳/g, '').replace(/tk/gi, '').trim();
  if (!cleaned || cleaned === '-') return null;
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

function normalizeReason(raw: string): MpoReturnReason {
  const s = (raw || '').toLowerCase();
  if (s.includes('exp')) return 'Date Expiry';
  if (s.includes('dam')) return 'Damage';
  if (s.includes('sale')) return 'Sales Return';
  if (s.includes('market')) return 'Market Return';
  if (s.includes('other')) return 'Other';
  return 'Market Return';
}

function isAmLike(designation: string | undefined): boolean {
  return /\b(a\.?m|sr\.?\s*am|area\s*manager)\b/i.test(designation || '');
}

/** Crisp inline SVG Albion Rx Brand mark matching the blue triangle letterhead logo */
const AlbionRxBrandLogo: React.FC = () => (
  <div className="inline-flex flex-col items-center select-none shrink-0" aria-label="Albion Rx Brand">
    <svg
      width="116"
      height="58"
      viewBox="0 0 116 58"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="block"
    >
      {/* Left tall solid blue peak */}
      <polygon points="4,52 46,3 76,52" fill="#0000FF" />
      {/* Right blue peak overlapping cleanly */}
      <polygon points="34,52 72,3 112,52" fill="#0000FF" />
      {/* Inner white triangular cutout on left-top matching stylized A */}
      <polygon points="40,14 48,14 26,41 19,41" fill="#FFFFFF" />
      {/* Inner white triangular cutout on right side */}
      <polygon points="73,20 93,44 63,44" fill="#FFFFFF" />
      {/* White crossbar background behind ALBION */}
      <rect x="4" y="34" width="60" height="10" fill="#0000FF" />
      <text
        x="34"
        y="42.5"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="11"
        fontWeight="700"
        fontFamily="Arial, Helvetica, sans-serif"
        letterSpacing="0.5"
      >
        ALBION
      </text>
    </svg>
    <div
      className="text-[14px] leading-none font-bold italic -mt-0.5 tracking-tight"
      style={{ color: '#0000FF', fontFamily: 'Georgia, "Times New Roman", serif' }}
    >
      <span className="text-[17px] not-italic font-serif">R</span>
      <span className="text-[11px] -ml-0.5 mr-1 align-baseline font-serif">x</span>
      <span>Brand</span>
    </div>
  </div>
);

interface MpoOption {
  key: string;
  code: string;
  name: string;
  depot: string;
  area: string;
  member?: Member;
  recordCount: number;
  totalQty: number;
  totalInvoice: number;
}

interface MpoReturnListReportProps {
  members: Member[];
  monthlySales?: MonthlySalesRecord[];
  defaultMonth: string;
  activeDateRange?: { start: string; end: string } | null;
  headerTitle?: string;
  headerIcon?: React.ReactNode;
  onOpenReportsMenu?: () => void;
  onChangeMonth?: (nextMonth: string) => void;
}

interface ReturnProductLine {
  lineId: string;
  productCode: string;
  productName: string;
  packSize: string;
  qty: string;
  unitPrice: string;
  amount: string;
  note: string;
}

function makeEmptyProductLine(): ReturnProductLine {
  return {
    lineId: `line_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    productCode: '',
    productName: '',
    packSize: '',
    qty: '1',
    unitPrice: '',
    amount: '',
    note: '',
  };
}

interface ReturnFormState {
  date: string;
  mpoCode: string;
  mpoName: string;
  amName: string;
  depot: string;
  area: string;
  productCode: string;
  productName: string;
  packSize: string;
  qty: string;
  unitPrice: string;
  amount: string;
  reason: MpoReturnReason;
  note: string;
}

function makeEmptyForm(ym: string, prefill?: Partial<ReturnFormState>): ReturnFormState {
  return {
    date: defaultDateForMonth(ym),
    mpoCode: '',
    mpoName: '',
    amName: '',
    depot: '',
    area: '',
    productCode: '',
    productName: '',
    packSize: '',
    qty: '1',
    unitPrice: '',
    amount: '',
    reason: 'Market Return',
    note: '',
    ...prefill,
  };
}

export const MpoReturnListReport: React.FC<MpoReturnListReportProps> = ({
  members,
  monthlySales = [],
  defaultMonth,
  activeDateRange = null,
  headerTitle,
  headerIcon,
  onOpenReportsMenu,
  onChangeMonth,
}) => {
  const [activeMonth, setActiveMonth] = useState<string>(defaultMonth || currentYearMonth());
  useEffect(() => {
    if (defaultMonth) setActiveMonth(defaultMonth);
  }, [defaultMonth]);
  const updateMonth = (next: string) => {
    if (!next) return;
    setActiveMonth(next);
    onChangeMonth?.(next);
  };
  const [allRecords, setAllRecords] = useState<MpoReturnRecord[]>(() => readAllReturns());
  const [allMeta, setAllMeta] = useState<Record<string, MpoReturnSheetMeta>>(() => readAllMeta());
  const [salaryRecords, setSalaryRecords] = useState<SalaryEntry[]>(() => readStoredSalaryRecords());
  const [viewMode, setViewMode] = useState<'sheet' | 'summary'>('sheet');
  const [selectedMpoKey, setSelectedMpoKey] = useState<string>('');
  const [quickCodeInput, setQuickCodeInput] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ReturnFormState>(() =>
    makeEmptyForm(defaultMonth || currentYearMonth())
  );
  const [formItems, setFormItems] = useState<ReturnProductLine[]>(() => [makeEmptyProductLine()]);
  const [formError, setFormError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (defaultMonth) {
      setActiveMonth(defaultMonth);
    }
  }, [defaultMonth]);

  // Ensure any pre-existing returns for the viewed month are synced into Market Returns Monthly
  useEffect(() => {
    if (activeMonth) {
      syncMpoReturnsIntoClosingStock(activeMonth, 'Rangpur');
    }
  }, [activeMonth]);

  // Keep salary records synced live when edited in Accounts -> Salary
  useEffect(() => {
    const syncSalaries = () => setSalaryRecords(readStoredSalaryRecords());
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === SALARY_STORAGE_KEY) syncSalaries();
    };
    window.addEventListener(SALARY_RECORDS_UPDATED_EVENT, syncSalaries);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(SALARY_RECORDS_UPDATED_EVENT, syncSalaries);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const memberOptions = useMemo(() => {
    return [...members].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [members]);

  const monthRecords = useMemo(() => {
    return allRecords
      .filter((r) => {
        if (activeDateRange) {
          const d = (r.date || '').slice(0, 10);
          if (d) return d >= activeDateRange.start && d <= activeDateRange.end;
          return r.yearMonth >= activeDateRange.start.slice(0, 7) && r.yearMonth <= activeDateRange.end.slice(0, 7);
        }
        return r.yearMonth === activeMonth;
      })
      .sort((a, b) => a.createdAtMs - b.createdAtMs);
  }, [allRecords, activeMonth, activeDateRange]);

  // Build unified MPO list: MPOs with returns this month first, then remaining members
  const mpoOptions = useMemo<MpoOption[]>(() => {
    const map = new Map<string, MpoOption>();

    for (const r of monthRecords) {
      const key = makeMpoKey(r.mpoCode, r.mpoName);
      const existing = map.get(key);
      if (existing) {
        existing.recordCount += 1;
        existing.totalQty = round2(existing.totalQty + (Number(r.qty) || 0));
        existing.totalInvoice = round2(existing.totalInvoice + (Number(r.amount) || 0));
        if (!existing.area && r.area) existing.area = r.area;
        if (!existing.depot && r.depot) existing.depot = r.depot;
      } else {
        const rCodeKey = normalizeCodeKey(r.mpoCode);
        const matchedMember = memberOptions.find(
          (m) =>
            (rCodeKey && m.code && codesMatchByAlias(normalizeCodeKey(m.code), rCodeKey)) ||
            (!rCodeKey && r.mpoName && normText(m.name) === normText(r.mpoName))
        );
        map.set(key, {
          key,
          code: r.mpoCode || matchedMember?.code || '',
          name: r.mpoName || matchedMember?.name || 'Unknown MPO',
          depot: r.depot || matchedMember?.depot || matchedMember?.zone || '',
          area: r.area || matchedMember?.area || matchedMember?.market || '',
          member: matchedMember,
          recordCount: 1,
          totalQty: round2(Number(r.qty) || 0),
          totalInvoice: round2(Number(r.amount) || 0),
        });
      }
    }

    for (const m of memberOptions) {
      const key = makeMpoKey(m.code || '', m.name || '');
      if (!map.has(key)) {
        map.set(key, {
          key,
          code: (m.code || '').trim(),
          name: (m.name || '').trim(),
          depot: (m.depot || m.zone || '').trim(),
          area: (m.area || m.market || '').trim(),
          member: m,
          recordCount: 0,
          totalQty: 0,
          totalInvoice: 0,
        });
      } else {
        const existing = map.get(key)!;
        if (!existing.member) existing.member = m;
        if (!existing.area) existing.area = (m.area || m.market || '').trim();
        if (!existing.depot) existing.depot = (m.depot || m.zone || '').trim();
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.recordCount > 0 && b.recordCount === 0) return -1;
      if (a.recordCount === 0 && b.recordCount > 0) return 1;
      if (a.recordCount !== b.recordCount && a.recordCount > 0) {
        return b.totalInvoice - a.totalInvoice;
      }
      return a.name.localeCompare(b.name);
    });
  }, [monthRecords, memberOptions]);

  // Keep selectedMpoKey pointing to a valid MPO (prefer one with returns in this month)
  useEffect(() => {
    if (selectedMpoKey && mpoOptions.some((o) => o.key === selectedMpoKey)) return;
    if (mpoOptions.length > 0) {
      setSelectedMpoKey(mpoOptions[0].key);
    } else {
      setSelectedMpoKey('');
    }
  }, [mpoOptions, selectedMpoKey]);

  const activeMpo = useMemo(
    () => mpoOptions.find((o) => o.key === selectedMpoKey) || null,
    [mpoOptions, selectedMpoKey]
  );

  // Auto-resolve Area Manager name by Area (exact, base prefix, market) or Depot/Zone
  const resolveAmForAreaOrDepot = (areaRaw: string, depotRaw: string): string => {
    const mpoArea = normText(areaRaw);
    const mpoAreaBase = normText((areaRaw || '').split(/[-–—/,(]/)[0] || '');
    const mpoDepot = normText(depotRaw);

    // Combine AM candidates from members and monthlySales
    const amCandidates: Array<{ name: string; area: string; market: string; depot: string }> = [];
    for (const m of members) {
      if (isAmLike(m.designation || m.role)) {
        amCandidates.push({
          name: (m.name || '').trim(),
          area: m.area || '',
          market: m.market || '',
          depot: m.depot || m.zone || '',
        });
      }
    }
    for (const s of monthlySales) {
      if (isAmLike(s.designation)) {
        const sName = (s.name || '').trim();
        if (sName && !amCandidates.some((c) => normText(c.name) === normText(sName))) {
          amCandidates.push({
            name: sName,
            area: s.area || '',
            market: s.market || '',
            depot: s.zone || '',
          });
        }
      }
    }

    if (amCandidates.length === 0) return '';

    if (mpoArea) {
      // 1. Exact area match
      const exact = amCandidates.find((c) => normText(c.area) === mpoArea);
      if (exact?.name) return exact.name;
      // 2. Partial area / market match
      const partial = amCandidates.find((c) => {
        const ca = normText(c.area);
        const cm = normText(c.market);
        return (
          (ca && (ca.includes(mpoArea) || mpoArea.includes(ca))) ||
          (cm && (cm.includes(mpoArea) || mpoArea.includes(cm)))
        );
      });
      if (partial?.name) return partial.name;
      // 3. Base area prefix match (e.g. Panchagarh-B -> Panchagarh)
      if (mpoAreaBase && mpoAreaBase.length >= 3) {
        const baseMatch = amCandidates.find((c) => {
          const caBase = normText((c.area || '').split(/[-–—/,(]/)[0] || '');
          const ca = normText(c.area);
          return (
            (caBase && caBase === mpoAreaBase) ||
            (ca && (ca.includes(mpoAreaBase) || mpoAreaBase.includes(ca)))
          );
        });
        if (baseMatch?.name) return baseMatch.name;
      }
    }
    // 4. Same depot / zone fallback
    if (mpoDepot) {
      const sameDepot = amCandidates.find((c) => normText(c.depot) === mpoDepot);
      if (sameDepot?.name) return sameDepot.name;
    }
    return '';
  };

  const resolveAutoAmName = (opt: MpoOption | null): string => {
    if (!opt) return '';
    return resolveAmForAreaOrDepot(opt.area, opt.depot);
  };

  // Lookup MPO details by code from members list, existing returns, and monthlySales
  const lookupByMpoCode = (rawCode: string): {
    code: string;
    name: string;
    area: string;
    depot: string;
    amName: string;
    optionKey: string;
  } | null => {
    const clean = (rawCode || '').trim();
    if (!clean) return null;

    const cleanKey = normalizeCodeKey(clean);
    const matchedMember = memberOptions.find(
      (m) => m.code && codesMatchByAlias(normalizeCodeKey(m.code), cleanKey)
    );
    const matchedOpt = mpoOptions.find(
      (o) => o.code && codesMatchByAlias(normalizeCodeKey(o.code), cleanKey)
    );
    const matchedSales = monthlySales.find(
      (s) => s.code && codesMatchByAlias(normalizeCodeKey(s.code), cleanKey)
    );

    if (!matchedMember && !matchedOpt && !matchedSales) return null;

    const code = (matchedMember?.code || matchedOpt?.code || matchedSales?.code || clean).trim();
    const name = (matchedMember?.name || matchedOpt?.name || matchedSales?.name || '').trim();
    const area = (
      matchedMember?.area ||
      matchedMember?.market ||
      matchedOpt?.area ||
      matchedSales?.area ||
      matchedSales?.market ||
      ''
    ).trim();
    const depot = (
      matchedMember?.depot ||
      matchedMember?.zone ||
      matchedOpt?.depot ||
      matchedSales?.zone ||
      ''
    ).trim();
    const amName = resolveAmForAreaOrDepot(area, depot);
    const optionKey = matchedOpt?.key || makeMpoKey(code, name);

    return { code, name, area, depot, amName, optionKey };
  };

  // Keep toolbar quick code input in sync with active MPO
  useEffect(() => {
    setQuickCodeInput(activeMpo?.code || '');
  }, [activeMpo?.key, activeMpo?.code]);

  const handleQuickCodeChange = (rawValue: string) => {
    setQuickCodeInput(rawValue);
    const found = lookupByMpoCode(rawValue);
    if (found && mpoOptions.some((o) => o.key === found.optionKey)) {
      setSelectedMpoKey(found.optionKey);
      setViewMode('sheet');
    }
  };

  // Auto-resolve Sales strictly from LAST MONTH (e.g. Nov'26 when viewing Dec'26)
  // matched by normalized MPO Code (falling back to name only when code is blank)
  const resolveAutoSales = (
    opt: MpoOption | null,
    ym: string
  ): { amount: number; sourceMonth: string } => {
    const prevYm = shiftYearMonth(ym, -1);
    if (!opt || monthlySales.length === 0) return { amount: 0, sourceMonth: prevYm };

    const optCodeKey = normalizeCodeKey(opt.code);
    const normName = normText(opt.name);

    let codeTotal = 0;
    let hasCodeMatch = false;
    let nameTotal = 0;
    for (const s of monthlySales) {
      if (s.yearMonth !== prevYm) continue;
      const amt = Math.max(0, Number(s.tpSales) || 0);
      const sCodeKey = normalizeCodeKey(s.code);
      if (optCodeKey && sCodeKey && codesMatchByAlias(optCodeKey, sCodeKey)) {
        hasCodeMatch = true;
        codeTotal += amt;
      } else if ((!optCodeKey || !sCodeKey) && normName && normText(s.name) === normName) {
        nameTotal += amt;
      }
    }
    const prevTotal = round2(hasCodeMatch ? codeTotal : nameTotal);
    return { amount: prevTotal, sourceMonth: prevYm };
  };

  // Auto-resolve Salary strictly by normalized MPO Code from Monthly Salary
  // (falling back to name only when either side has no code)
  const resolveAutoSalary = (
    opt: MpoOption | null,
    ym: string
  ): { amount: number; sourceMonth: string; rowCount: number } => {
    if (!opt || salaryRecords.length === 0) {
      return { amount: 0, sourceMonth: '', rowCount: 0 };
    }
    const optCodeKey = normalizeCodeKey(opt.code);
    const normName = normText(opt.name);

    const codeMatches = optCodeKey
      ? salaryRecords.filter((r) => {
          const rCodeKey = normalizeCodeKey(r.code);
          return Boolean(rCodeKey) && codesMatchByAlias(optCodeKey, rCodeKey);
        })
      : [];
    const matching =
      codeMatches.length > 0
        ? codeMatches
        : normName
          ? salaryRecords.filter((r) => {
              const rCodeKey = normalizeCodeKey(r.code);
              return (!optCodeKey || !rCodeKey) && normText(r.name) === normName;
            })
          : [];
    if (matching.length === 0) {
      return { amount: 0, sourceMonth: '', rowCount: 0 };
    }

    const valOf = (r: SalaryEntry) =>
      Math.max(
        0,
        round2(
          Number(r.netSalary) > 0
            ? Number(r.netSalary)
            : (Number(r.basicSalary) || 0) + (Number(r.allowance) || 0) - (Number(r.deduction) || 0)
        )
      );

    const sumMonth = (targetYm: string) => {
      const rows = matching.filter((r) => r.yearMonth === targetYm);
      if (rows.length === 0) return null;
      const total = round2(rows.reduce((sum, r) => sum + valOf(r), 0));
      return { amount: total, sourceMonth: targetYm, rowCount: rows.length };
    };

    // 1. Exact active month for this code
    const exact = sumMonth(ym);
    if (exact && exact.amount > 0) return exact;

    // 2. Previous month for this code
    const prev = sumMonth(shiftYearMonth(ym, -1));
    if (prev && prev.amount > 0) return prev;

    // 3. Most recent month that has a salary record for this code
    const latestMonth = matching
      .map((r) => r.yearMonth || '')
      .filter(Boolean)
      .sort((a, b) => b.localeCompare(a))[0];
    if (latestMonth) {
      const latest = sumMonth(latestMonth);
      if (latest) return latest;
    }
    return { amount: 0, sourceMonth: '', rowCount: 0 };
  };

  const computeMpoSheetData = (opt: MpoOption | null, ym: string) => {
    const records = opt
      ? monthRecords.filter((r) => makeMpoKey(r.mpoCode, r.mpoName) === opt.key)
      : [];
    const meta = opt ? allMeta[metaKey(ym, opt.key)] || {} : {};
    const totalQty = round2(records.reduce((sum, r) => sum + (Number(r.qty) || 0), 0));
    const totalInvoice = round2(records.reduce((sum, r) => sum + (Number(r.amount) || 0), 0));
    const finePct =
      meta.finePct !== undefined && Number.isFinite(meta.finePct) ? meta.finePct : DEFAULT_FINE_PCT;
    const fineAmount = (totalInvoice * finePct) / 100;
    const grandTotal = totalInvoice - fineAmount;

    const autoSalesInfo = resolveAutoSales(opt, ym);
    const autoSales = autoSalesInfo.amount;
    const autoSalesMonth = autoSalesInfo.sourceMonth;
    const hasSalesOverride =
      meta.salesOverride !== undefined && meta.salesOverride.trim() !== '';
    const salesNum = hasSalesOverride ? parseNum(meta.salesOverride) ?? 0 : autoSales;

    const autoSalaryInfo = resolveAutoSalary(opt, ym);
    const autoSalary = autoSalaryInfo.amount;
    const autoSalaryMonth = autoSalaryInfo.sourceMonth;
    const autoSalaryCount = autoSalaryInfo.rowCount;
    const hasSalaryOverride =
      meta.salary !== undefined && meta.salary.trim() !== '';
    const salaryNum = hasSalaryOverride ? parseNum(meta.salary) ?? 0 : autoSalary;

    const autoDeduction =
      salesNum > 0 && salaryNum > 0 ? (grandTotal / salesNum) * salaryNum : 0;
    const hasDedOverride =
      meta.salaryDeductionOverride !== undefined &&
      meta.salaryDeductionOverride.trim() !== '';
    const salaryDeduction = hasDedOverride
      ? parseNum(meta.salaryDeductionOverride) ?? 0
      : autoDeduction;
    const netReturn = grandTotal - salaryDeduction;
    const defaultDate =
      meta.date ||
      records[records.length - 1]?.date ||
      defaultDateForMonth(ym);
    const amName =
      meta.amName !== undefined ? meta.amName : resolveAutoAmName(opt);
    const areaName =
      meta.area !== undefined ? meta.area : opt?.area || '';
    const receivedByName =
      meta.receivedByName !== undefined ? meta.receivedByName : DEFAULT_RECEIVED_BY_NAME;
    const receivedByTitle =
      meta.receivedByTitle !== undefined ? meta.receivedByTitle : DEFAULT_RECEIVED_BY_TITLE;

    return {
      records,
      meta,
      totalQty,
      totalInvoice,
      finePct,
      fineAmount,
      grandTotal,
      autoSales,
      autoSalesMonth,
      salesNum,
      hasSalesOverride,
      autoSalary,
      autoSalaryMonth,
      autoSalaryCount,
      salaryNum,
      hasSalaryOverride,
      autoDeduction,
      hasDedOverride,
      salaryDeduction,
      netReturn,
      defaultDate,
      amName,
      areaName,
      receivedByName,
      receivedByTitle,
    };
  };

  const activeSheet = useMemo(
    () => computeMpoSheetData(activeMpo, activeMonth),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeMpo, activeMonth, monthRecords, allMeta, monthlySales, members, salaryRecords]
  );

  // Summary rows for "All MPO Summary" view (only MPOs that have returns this month)
  const summaryRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mpoOptions
      .filter((o) => o.recordCount > 0)
      .map((opt) => ({
        opt,
        sheet: computeMpoSheetData(opt, activeMonth),
      }))
      .filter(({ opt, sheet }) => {
        if (!q) return true;
        return (
          opt.name.toLowerCase().includes(q) ||
          opt.code.toLowerCase().includes(q) ||
          sheet.areaName.toLowerCase().includes(q) ||
          sheet.amName.toLowerCase().includes(q)
        );
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mpoOptions, activeMonth, monthRecords, allMeta, monthlySales, members, searchQuery]);

  const sheetPagination = useTablePagination(activeSheet.records, 20);
  const summaryPagination = useTablePagination(summaryRows, 20);


  const summaryTotals = useMemo(() => {
    return summaryRows.reduce(
      (acc, { sheet }) => ({
        mpos: acc.mpos + 1,
        items: acc.items + sheet.records.length,
        qty: round2(acc.qty + sheet.totalQty),
        invoice: round2(acc.invoice + sheet.totalInvoice),
        fine: round2(acc.fine + sheet.fineAmount),
        grand: round2(acc.grand + sheet.grandTotal),
        sales: round2(acc.sales + sheet.salesNum),
        salaryDed: round2(acc.salaryDed + sheet.salaryDeduction),
        net: round2(acc.net + sheet.netReturn),
      }),
      { mpos: 0, items: 0, qty: 0, invoice: 0, fine: 0, grand: 0, sales: 0, salaryDed: 0, net: 0 }
    );
  }, [summaryRows]);

  const persistRecords = (next: MpoReturnRecord[]) => {
    const affectedMonths = new Set<string>();
    if (activeMonth) affectedMonths.add(activeMonth);
    for (const r of allRecords) {
      if (r.yearMonth) affectedMonths.add(r.yearMonth);
    }
    for (const r of next) {
      if (r.yearMonth) affectedMonths.add(r.yearMonth);
    }
    setAllRecords(next);
    writeAllReturns(next);
    const months = Array.from(affectedMonths);
    for (const ym of months) {
      syncMpoReturnsIntoClosingStock(ym, 'Rangpur');
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(MPO_RETURNS_UPDATED_EVENT, { detail: { months } })
      );
    }
  };

  const [editingTpVatId, setEditingTpVatId] = useState<string | null>(null);
  const [editingTpVatValue, setEditingTpVatValue] = useState('');

  // Auto-sync TP+VAT and Total Value from Product Price List on mount and whenever prices change
  useEffect(() => {
    const syncTpVatFromCatalog = () => {
      const prices = readStoredProductPrices();
      if (Object.keys(prices).length === 0) return;
      const byCode = new Map<string, (typeof DEPOT_STOCK_PRODUCTS)[number]>();
      const byName = new Map<string, (typeof DEPOT_STOCK_PRODUCTS)[number]>();
      for (const p of DEPOT_STOCK_PRODUCTS) {
        if (p.code) byCode.set(normText(p.code), p);
        if (p.name) byName.set(normText(p.name), p);
      }

      setAllRecords((prev) => {
        if (prev.length === 0) return prev;
        let changed = false;
        const affectedMonths = new Set<string>();

        const next = prev.map((rec) => {
          const matched =
            (rec.productCode && byCode.get(normText(rec.productCode))) ||
            (rec.productName && byName.get(normText(rec.productName))) ||
            undefined;
          if (!matched) return rec;
          const catalogTpVat = round2(Number(prices[String(matched.sl)]?.tpVat) || 0);
          if (catalogTpVat <= 0) return rec;
          const nextAmount = round2(rec.qty * catalogTpVat);
          if (rec.unitPrice === catalogTpVat && rec.amount === nextAmount) return rec;
          changed = true;
          if (rec.yearMonth) affectedMonths.add(rec.yearMonth);
          return {
            ...rec,
            unitPrice: catalogTpVat,
            amount: nextAmount,
          };
        });

        if (!changed) return prev;
        writeAllReturns(next);
        const months = Array.from(affectedMonths);
        for (const ym of months) {
          syncMpoReturnsIntoClosingStock(ym, 'Rangpur');
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent(MPO_RETURNS_UPDATED_EVENT, { detail: { months } })
          );
        }
        return next;
      });
    };

    syncTpVatFromCatalog();
    const onPricesUpdated = () => syncTpVatFromCatalog();
    const onStorage = (e: StorageEvent) => {
      if (e.key === PRODUCT_PRICES_STORAGE_KEY) syncTpVatFromCatalog();
    };
    window.addEventListener(PRODUCT_PRICES_UPDATED_EVENT, onPricesUpdated);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(PRODUCT_PRICES_UPDATED_EVENT, onPricesUpdated);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const commitInlineTpVatEdit = (rec: MpoReturnRecord) => {
    const raw = editingTpVatValue.trim();
    setEditingTpVatId(null);
    const parsed = Number.parseFloat(raw);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const newTpVat = round2(parsed);
    if (newTpVat === round2(rec.unitPrice)) return;

    const targetCodeNorm = normText(rec.productCode);
    const targetNameNorm = normText(rec.productName);
    const matchedCatalog =
      DEPOT_STOCK_PRODUCTS.find(
        (p) =>
          (targetCodeNorm && normText(p.code) === targetCodeNorm) ||
          (targetNameNorm && normText(p.name) === targetNameNorm)
      ) || undefined;

    // Update this product's TP+VAT across matching MPO Return rows and recalculate Total Value
    const nextRecords = allRecords.map((r) => {
      const matchesSameRow = r.id === rec.id;
      const matchesSameProduct =
        (targetCodeNorm && normText(r.productCode) === targetCodeNorm) ||
        (targetNameNorm && normText(r.productName) === targetNameNorm);
      if (!matchesSameRow && !matchesSameProduct) return r;
      return {
        ...r,
        unitPrice: newTpVat,
        amount: round2(r.qty * newTpVat),
      };
    });
    persistRecords(nextRecords);

    // Sync updated TP+VAT back into Product Price List catalog when matched
    if (matchedCatalog && typeof window !== 'undefined') {
      try {
        const prices = readStoredProductPrices();
        const key = String(matchedCatalog.sl);
        const existing = prices[key] || { tp: 0, vat: 0, tpVat: 0, mrp: 0 };
        prices[key] = { ...existing, tpVat: newTpVat };
        window.localStorage.setItem(PRODUCT_PRICES_STORAGE_KEY, JSON.stringify(prices));
        window.dispatchEvent(new CustomEvent(PRODUCT_PRICES_UPDATED_EVENT));
      } catch {
        // Ignore storage quota errors
      }
    }

    emitActivitySms(
      'edit',
      'TP+VAT Updated',
      `${rec.productName} TP+VAT updated to ${fmtTrim(newTpVat, 2)}.`
    );
  };

  const updateActiveMeta = (patch: Partial<MpoReturnSheetMeta>) => {
    if (!activeMpo) return;
    const key = metaKey(activeMonth, activeMpo.key);
    setAllMeta((prev) => {
      const next = {
        ...prev,
        [key]: {
          ...(prev[key] || {}),
          ...patch,
        },
      };
      writeAllMeta(next);
      return next;
    });
  };

  const openAddForm = (prefillCurrentMpo = true) => {
    setEditingId(null);
    setForm(
      makeEmptyForm(
        activeMonth,
        prefillCurrentMpo && activeMpo
          ? {
              date: activeSheet.defaultDate || defaultDateForMonth(activeMonth),
              mpoCode: activeMpo.code,
              mpoName: activeMpo.name,
              amName: activeSheet.amName,
              depot: activeMpo.depot,
              area: activeSheet.areaName || activeMpo.area,
            }
          : undefined
      )
    );
    setFormItems([makeEmptyProductLine()]);
    setFormError('');
    setIsFormOpen(true);
  };

  const openEditForm = (rec: MpoReturnRecord) => {
    setEditingId(rec.id);
    const recKey = makeMpoKey(rec.mpoCode, rec.mpoName);
    const savedAm = allMeta[metaKey(rec.yearMonth, recKey)]?.amName;
    const autoAm =
      savedAm !== undefined ? savedAm : resolveAmForAreaOrDepot(rec.area, rec.depot);
    setForm({
      date: rec.date || defaultDateForMonth(rec.yearMonth),
      mpoCode: rec.mpoCode,
      mpoName: rec.mpoName,
      amName: autoAm,
      depot: rec.depot,
      area: rec.area,
      productCode: rec.productCode,
      productName: rec.productName,
      packSize: rec.packSize,
      qty: String(rec.qty),
      unitPrice: rec.unitPrice ? String(rec.unitPrice) : '',
      amount: rec.amount ? String(rec.amount) : '',
      reason: rec.reason,
      note: rec.note || '',
    });
    setFormError('');
    setIsFormOpen(true);
  };

  const handleSelectMemberInForm = (memberCodeOrId: string) => {
    const found = memberOptions.find(
      (m) => (m.code && m.code === memberCodeOrId) || m.id === memberCodeOrId
    );
    if (!found) {
      setForm((prev) => ({
        ...prev,
        mpoCode: '',
        mpoName: '',
        amName: '',
        depot: '',
        area: '',
      }));
      return;
    }
    const depot = (found.depot || found.zone || '').trim();
    const area = (found.area || found.market || '').trim();
    const amName = resolveAmForAreaOrDepot(area, depot);
    setForm((prev) => ({
      ...prev,
      mpoCode: (found.code || '').trim(),
      mpoName: (found.name || '').trim(),
      amName,
      depot,
      area,
    }));
  };

  const handleFormMpoCodeChange = (rawCode: string) => {
    const found = lookupByMpoCode(rawCode);
    if (found) {
      setForm((prev) => ({
        ...prev,
        mpoCode: rawCode,
        mpoName: found.name || prev.mpoName,
        amName: found.amName || prev.amName,
        depot: found.depot || prev.depot,
        area: found.area || prev.area,
      }));
    } else {
      setForm((prev) => ({ ...prev, mpoCode: rawCode }));
    }
  };

  const normProdCode = (code: string) => code.trim().toLowerCase();
  const normProdName = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

  const targetFormYm = (form.date || defaultDateForMonth(activeMonth)).slice(0, 7) || activeMonth;
  const targetFormMpoKey = form.mpoName.trim()
    ? makeMpoKey(form.mpoCode.trim(), form.mpoName.trim())
    : '';

  const existingSavedProducts = useMemo(() => {
    const codes = new Set<string>();
    const names = new Set<string>();
    if (!targetFormMpoKey) return { codes, names };
    for (const r of allRecords) {
      if (editingId && r.id === editingId) continue;
      if (r.yearMonth !== targetFormYm) continue;
      if (makeMpoKey(r.mpoCode, r.mpoName) !== targetFormMpoKey) continue;
      const c = normProdCode(r.productCode);
      const n = normProdName(r.productName);
      if (c) codes.add(c);
      if (n) names.add(n);
    }
    return { codes, names };
  }, [allRecords, editingId, targetFormYm, targetFormMpoKey]);

  const isDuplicateProduct = (
    code: string,
    name: string,
    excludeLineId?: string
  ): 'saved' | 'row' | null => {
    const c = normProdCode(code);
    const n = normProdName(name);
    if ((c && existingSavedProducts.codes.has(c)) || (n && existingSavedProducts.names.has(n))) {
      return 'saved';
    }
    if (!editingId) {
      for (const other of formItems) {
        if (excludeLineId && other.lineId === excludeLineId) continue;
        const oc = normProdCode(other.productCode);
        const on = normProdName(other.productName);
        if ((c && oc && c === oc) || (n && on && n === on)) {
          return 'row';
        }
      }
    }
    return null;
  };

  const handleSelectProduct = (code: string) => {
    const prod = DEPOT_STOCK_PRODUCTS.find((p) => p.code === code);
    if (!prod) {
      setFormError('');
      setForm((prev) => ({ ...prev, productCode: '', productName: '', packSize: '' }));
      return;
    }
    const dup = isDuplicateProduct(prod.code, prod.name);
    if (dup) {
      setFormError(`${prod.name} already added for this MPO in ${formatDisplayMonth(targetFormYm)}.`);
      return;
    }
    setFormError('');
    const prices = readStoredProductPrices();
    const tpVat = Number(prices[String(prod.sl)]?.tpVat) || 0;
    setForm((prev) => {
      const qtyNum = Number.parseFloat(prev.qty) || 0;
      const unitPrice = tpVat > 0 ? tpVat : Number.parseFloat(prev.unitPrice) || 0;
      return {
        ...prev,
        productCode: prod.code,
        productName: prod.name,
        packSize: prod.packSize,
        unitPrice: unitPrice > 0 ? String(round2(unitPrice)) : '',
        amount: unitPrice > 0 && qtyNum > 0 ? String(round2(qtyNum * unitPrice)) : prev.amount,
      };
    });
  };

  const handleQtyOrPriceChange = (field: 'qty' | 'unitPrice', value: string) => {
    setForm((prev) => {
      const next = { ...prev, [field]: value };
      const q = Number.parseFloat(next.qty) || 0;
      const p = Number.parseFloat(next.unitPrice) || 0;
      if (q > 0 && p > 0) {
        next.amount = String(round2(q * p));
      }
      return next;
    });
  };

  const handleLineSelectProduct = (lineId: string, code: string) => {
    const prod = DEPOT_STOCK_PRODUCTS.find((p) => p.code === code);
    if (prod) {
      const dup = isDuplicateProduct(prod.code, prod.name, lineId);
      if (dup === 'row') {
        setFormError(`${prod.name} is already selected in another row.`);
        return;
      }
      if (dup === 'saved') {
        setFormError(`${prod.name} already added for this MPO in ${formatDisplayMonth(targetFormYm)}.`);
        return;
      }
    }
    setFormError('');
    const prices = readStoredProductPrices();
    setFormItems((prev) =>
      prev.map((item) => {
        if (item.lineId !== lineId) return item;
        if (!prod) {
          return { ...item, productCode: '', productName: '', packSize: '' };
        }
        const tpVat = Number(prices[String(prod.sl)]?.tpVat) || 0;
        const qtyNum = Number.parseFloat(item.qty) || 0;
        const unitPrice = tpVat > 0 ? tpVat : Number.parseFloat(item.unitPrice) || 0;
        return {
          ...item,
          productCode: prod.code,
          productName: prod.name,
          packSize: prod.packSize,
          unitPrice: unitPrice > 0 ? String(round2(unitPrice)) : '',
          amount: unitPrice > 0 && qtyNum > 0 ? String(round2(qtyNum * unitPrice)) : item.amount,
        };
      })
    );
  };

  const handleLineFieldChange = (
    lineId: string,
    field: keyof Omit<ReturnProductLine, 'lineId'>,
    value: string
  ) => {
    setFormItems((prev) =>
      prev.map((item) => {
        if (item.lineId !== lineId) return item;
        const next = { ...item, [field]: value };
        if (field === 'qty' || field === 'unitPrice') {
          const q = Number.parseFloat(next.qty) || 0;
          const p = Number.parseFloat(next.unitPrice) || 0;
          if (q > 0 && p > 0) {
            next.amount = String(round2(q * p));
          } else if (q <= 0 || p <= 0) {
            next.amount = '';
          }
        }
        return next;
      })
    );
  };

  const handleAddProductLine = () => {
    setFormItems((prev) => [...prev, makeEmptyProductLine()]);
  };

  const handleRemoveProductLine = (lineId: string) => {
    setFormItems((prev) => (prev.length > 1 ? prev.filter((item) => item.lineId !== lineId) : prev));
  };

  const formItemsTotals = useMemo(() => {
    let validCount = 0;
    let totalQty = 0;
    let totalAmount = 0;
    for (const item of formItems) {
      const name = item.productName.trim();
      const q = Number.parseFloat(item.qty) || 0;
      const p = Number.parseFloat(item.unitPrice) || 0;
      const parsedAmt = Number.parseFloat(item.amount);
      const amt =
        item.amount.trim() !== '' && Number.isFinite(parsedAmt)
          ? Math.max(0, parsedAmt)
          : Math.max(0, q * p);
      if (name && q > 0) {
        validCount += 1;
        totalQty += q;
        totalAmount += amt;
      }
    }
    return {
      validCount,
      totalQty: round2(totalQty),
      totalAmount: round2(totalAmount),
    };
  }, [formItems]);

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    const mpoName = form.mpoName.trim();
    if (!mpoName) {
      setFormError('Please select or enter an MPO name.');
      return;
    }

    const returnDate = form.date || defaultDateForMonth(activeMonth);
    const returnYm = returnDate.slice(0, 7) || activeMonth;
    const targetMpoKey = makeMpoKey(form.mpoCode.trim(), mpoName);

    if (editingId) {
      const productName = form.productName.trim();
      const qty = round2(Number.parseFloat(form.qty) || 0);
      const unitPrice = round2(Number.parseFloat(form.unitPrice) || 0);
      const parsedAmount = Number.parseFloat(form.amount);
      const amount =
        form.amount.trim() !== '' && Number.isFinite(parsedAmount)
          ? round2(Math.max(0, parsedAmount))
          : round2(Math.max(0, qty * unitPrice));

      if (!productName) {
        setFormError('Please select or enter a product name.');
        return;
      }
      if (qty <= 0) {
        setFormError('Return quantity must be greater than 0.');
        return;
      }
      if (isDuplicateProduct(form.productCode, productName)) {
        setFormError(`${productName} already added for this MPO in ${formatDisplayMonth(returnYm)}.`);
        return;
      }

      const next = allRecords.map((r) =>
        r.id === editingId
          ? {
              ...r,
              yearMonth: returnYm,
              date: returnDate,
              mpoCode: form.mpoCode.trim(),
              mpoName,
              depot: form.depot.trim(),
              area: form.area.trim(),
              productCode: form.productCode.trim(),
              productName,
              packSize: form.packSize.trim(),
              qty,
              unitPrice,
              amount,
              reason: form.reason,
              note: form.note.trim(),
            }
          : r
      );
      persistRecords(next);
      if (form.amName.trim() || form.area.trim()) {
        const mk = metaKey(returnYm, targetMpoKey);
        setAllMeta((prev) => {
          const updated = {
            ...prev,
            [mk]: {
              ...(prev[mk] || {}),
              ...(form.amName.trim() ? { amName: form.amName.trim() } : {}),
              ...(form.area.trim() ? { area: form.area.trim() } : {}),
            },
          };
          writeAllMeta(updated);
          return updated;
        });
      }
      setActiveMonth(returnYm);
      setSelectedMpoKey(targetMpoKey);
      setIsFormOpen(false);
      setEditingId(null);
      emitActivitySms(
        'edit',
        'MPO Return Updated',
        `${mpoName} — ${productName} (${qty}) updated for ${formatDisplayMonth(returnYm)}.`
      );
      return;
    }

    // Multi-product add mode
    const now = Date.now();
    const seenCodes = new Set<string>();
    const seenNames = new Set<string>();
    const createdList: MpoReturnRecord[] = [];
    for (let i = 0; i < formItems.length; i += 1) {
      const item = formItems[i];
      const productName = item.productName.trim();
      const qty = round2(Number.parseFloat(item.qty) || 0);
      if (!productName) continue;
      if (qty <= 0) {
        setFormError(`Row #${i + 1} (${productName}): Quantity must be greater than 0.`);
        return;
      }
      const c = normProdCode(item.productCode);
      const n = normProdName(productName);
      if ((c && existingSavedProducts.codes.has(c)) || (n && existingSavedProducts.names.has(n))) {
        setFormError(
          `Row #${i + 1} (${productName}): Already added for this MPO in ${formatDisplayMonth(returnYm)}.`
        );
        return;
      }
      if ((c && seenCodes.has(c)) || (n && seenNames.has(n))) {
        setFormError(`Row #${i + 1} (${productName}): Duplicate product — cannot enter twice.`);
        return;
      }
      if (c) seenCodes.add(c);
      if (n) seenNames.add(n);
      const unitPrice = round2(Number.parseFloat(item.unitPrice) || 0);
      const parsedAmount = Number.parseFloat(item.amount);
      const amount =
        item.amount.trim() !== '' && Number.isFinite(parsedAmount)
          ? round2(Math.max(0, parsedAmount))
          : round2(Math.max(0, qty * unitPrice));

      createdList.push({
        id: `mpo_ret_${now}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        yearMonth: returnYm,
        date: returnDate,
        mpoCode: form.mpoCode.trim(),
        mpoName,
        depot: form.depot.trim(),
        area: form.area.trim(),
        productCode: item.productCode.trim(),
        productName,
        packSize: item.packSize.trim(),
        qty,
        unitPrice,
        amount,
        reason: form.reason,
        note: item.note.trim(),
        createdAtMs: now + i,
      });
    }

    if (createdList.length === 0) {
      setFormError('Please select or enter at least one product.');
      return;
    }

    persistRecords([...allRecords, ...createdList]);
    if (form.amName.trim() || form.area.trim()) {
      const mk = metaKey(returnYm, targetMpoKey);
      setAllMeta((prev) => {
        const updated = {
          ...prev,
          [mk]: {
            ...(prev[mk] || {}),
            ...(form.amName.trim() ? { amName: form.amName.trim() } : {}),
            ...(form.area.trim() ? { area: form.area.trim() } : {}),
          },
        };
        writeAllMeta(updated);
        return updated;
      });
    }
    setActiveMonth(returnYm);
    setSelectedMpoKey(targetMpoKey);
    setViewMode('sheet');
    setIsFormOpen(false);
    const totalQtySaved = round2(createdList.reduce((s, r) => s + r.qty, 0));
    const totalAmtSaved = round2(createdList.reduce((s, r) => s + r.amount, 0));
    emitActivitySms(
      'update',
      createdList.length === 1 ? 'MPO Return Added' : `${createdList.length} MPO Returns Added`,
      `${mpoName} — ${createdList.length} product${createdList.length === 1 ? '' : 's'} (Qty ${fmtTrim(totalQtySaved, 2)}, ৳${fmtComma2(totalAmtSaved)}) added to ${formatDisplayMonth(returnYm)}.`
    );
  };

  const handleDeleteRecord = (rec: MpoReturnRecord) => {
    const next = allRecords.filter((r) => r.id !== rec.id);
    persistRecords(next);
    setConfirmDeleteId(null);
    emitActivitySms(
      'delete',
      'MPO Return Deleted',
      `${rec.mpoName} — ${rec.productName} (${rec.qty}) removed from ${formatDisplayMonth(rec.yearMonth)}.`
    );
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsUploading(true);
    try {
      let grid = await readSpreadsheetRows(file);
      if (!grid) {
        const text = await file.text();
        grid = parseDelimitedText(text);
      }
      if (!grid || grid.length < 2) {
        emitActivitySms('delete', 'Upload Failed', 'No readable rows found in the uploaded file.');
        return;
      }

      let headerIdx = 0;
      for (let i = 0; i < Math.min(10, grid.length); i += 1) {
        const h = grid[i].map(normHeader);
        if (
          h.some(
            (c) =>
              c.includes('product') ||
              c.includes('name of products') ||
              c.includes('qty') ||
              c.includes('quantity')
          )
        ) {
          headerIdx = i;
          break;
        }
      }

      const headers = grid[headerIdx].map(normHeader);
      const findCol = (preds: Array<(h: string) => boolean>): number => {
        for (const pred of preds) {
          const idx = headers.findIndex(pred);
          if (idx >= 0) return idx;
        }
        return -1;
      };

      const dateCol = findCol([(h) => h.includes('date')]);
      const mpoCodeCol = findCol([
        (h) => h.includes('mpo code') || h.includes('emp code') || h === 'code',
      ]);
      const mpoNameCol = findCol([
        (h) =>
          h.includes('mpo name') ||
          h.includes('employee name') ||
          h === 'mpo' ||
          h === 'employee',
      ]);
      const depotCol = findCol([(h) => h.includes('depot') || h.includes('zone')]);
      const areaCol = findCol([(h) => h.includes('area') || h.includes('market')]);
      const prodCodeCol = findCol([(h) => h.includes('product code') || h.includes('item code')]);
      const prodNameCol = findCol([
        (h) =>
          h.includes('name of product') ||
          h.includes('product name') ||
          h === 'product' ||
          h.includes('item name') ||
          h === 'item',
      ]);
      const packCol = findCol([(h) => h.includes('pack')]);
      const qtyCol = findCol([
        (h) => h.includes('products qty') || h.includes('qty') || h.includes('quantity'),
      ]);
      const priceCol = findCol([
        (h) =>
          h.includes('tp vat') ||
          h.includes('tpvat') ||
          h.includes('unit price') ||
          h.includes('rate') ||
          h === 'price',
      ]);
      const amountCol = findCol([
        (h) => h.includes('total value') || h.includes('amount') || h.includes('value'),
      ]);
      const reasonCol = findCol([(h) => h.includes('reason') || h.includes('type')]);
      const noteCol = findCol([(h) => h.includes('remark') || h.includes('note')]);

      const memberByCode = new Map<string, Member>();
      const memberByName = new Map<string, Member>();
      for (const m of members) {
        if (m.code) memberByCode.set(normText(m.code), m);
        if (m.name) memberByName.set(normText(m.name), m);
      }
      const prodByCode = new Map(DEPOT_STOCK_PRODUCTS.map((p) => [normText(p.code), p]));
      const prodByName = new Map(DEPOT_STOCK_PRODUCTS.map((p) => [normText(p.name), p]));
      const prices = readStoredProductPrices();

      const added: MpoReturnRecord[] = [];
      const now = Date.now();
      let firstMpoKey = '';

      for (let i = headerIdx + 1; i < grid.length; i += 1) {
        const row = grid[i];
        if (!row || row.every((c) => !c || !c.trim())) continue;

        const rawProdName = prodNameCol >= 0 ? (row[prodNameCol] || '').trim() : '';
        const rawProdCode = prodCodeCol >= 0 ? (row[prodCodeCol] || '').trim() : '';
        // Skip subtotal/grand total rows when uploading sheets shaped like the printout
        const lowerProd = rawProdName.toLowerCase();
        if (
          lowerProd.includes('total invoice') ||
          lowerProd.includes('grand total') ||
          lowerProd.includes('fine')
        ) {
          continue;
        }

        const rawMpoCode = mpoCodeCol >= 0 ? (row[mpoCodeCol] || '').trim() : '';
        const rawMpoName = mpoNameCol >= 0 ? (row[mpoNameCol] || '').trim() : '';
        const matchedMember =
          (rawMpoCode && memberByCode.get(normText(rawMpoCode))) ||
          (rawMpoName && memberByName.get(normText(rawMpoName))) ||
          undefined;

        const fallbackCode = viewMode === 'sheet' && activeMpo ? activeMpo.code : '';
        const fallbackName = viewMode === 'sheet' && activeMpo ? activeMpo.name : '';
        const mpoCode = rawMpoCode || matchedMember?.code || fallbackCode;
        const mpoName = (rawMpoName || matchedMember?.name || fallbackName).trim();

        const matchedProd =
          (rawProdCode && prodByCode.get(normText(rawProdCode))) ||
          (rawProdName && prodByName.get(normText(rawProdName))) ||
          undefined;

        const productName = (rawProdName || matchedProd?.name || '').trim();
        const qty = parseNum(qtyCol >= 0 ? row[qtyCol] : undefined) ?? 0;
        if (!productName || qty <= 0) continue;
        if (!mpoName) continue;

        const catalogPrice = matchedProd ? Number(prices[String(matchedProd.sl)]?.tpVat) || 0 : 0;
        const unitPrice = round2(
          parseNum(priceCol >= 0 ? row[priceCol] : undefined) ?? catalogPrice
        );
        const amount = round2(
          parseNum(amountCol >= 0 ? row[amountCol] : undefined) ?? qty * unitPrice
        );
        const rawDate = dateCol >= 0 ? (row[dateCol] || '').trim() : '';
        const dateStr = /^\d{4}-\d{2}-\d{2}/.test(rawDate)
          ? rawDate.slice(0, 10)
          : activeSheet.defaultDate || defaultDateForMonth(activeMonth);

        const rec: MpoReturnRecord = {
          id: `mpo_ret_${now}_${i}`,
          yearMonth: activeMonth,
          date: dateStr,
          mpoCode,
          mpoName,
          depot:
            (depotCol >= 0 ? row[depotCol] : '') ||
            matchedMember?.depot ||
            matchedMember?.zone ||
            (viewMode === 'sheet' ? activeMpo?.depot || '' : ''),
          area:
            (areaCol >= 0 ? row[areaCol] : '') ||
            matchedMember?.area ||
            matchedMember?.market ||
            (viewMode === 'sheet' ? activeSheet.areaName || activeMpo?.area || '' : ''),
          productCode: rawProdCode || matchedProd?.code || '',
          productName,
          packSize: (packCol >= 0 ? row[packCol] : '') || matchedProd?.packSize || '',
          qty: round2(qty),
          unitPrice,
          amount,
          reason: normalizeReason(reasonCol >= 0 ? row[reasonCol] || '' : ''),
          note: noteCol >= 0 ? (row[noteCol] || '').trim() : '',
          createdAtMs: now + i,
        };
        added.push(rec);
        if (!firstMpoKey) firstMpoKey = makeMpoKey(rec.mpoCode, rec.mpoName);
      }

      if (added.length === 0) {
        emitActivitySms(
          'delete',
          'Upload Failed',
          'No valid return rows found. Include Product Name and Qty (plus MPO Name/Code or select an MPO first).'
        );
        return;
      }

      persistRecords([...allRecords, ...added]);
      if (firstMpoKey) setSelectedMpoKey(firstMpoKey);
      emitActivitySms(
        'upload',
        'MPO Returns Uploaded',
        `${added.length} return row${added.length === 1 ? '' : 's'} added for ${formatDisplayMonth(activeMonth)}.`
      );
    } catch {
      emitActivitySms('delete', 'Upload Failed', 'Could not read the uploaded file.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleExportCsv = () => {
    const esc = (v: string | number) => {
      const s = String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    if (viewMode === 'sheet' && activeMpo) {
      const monthLabel = formatMonthQuote(activeMonth);
      const lines = [
        ['ALBION LABORATORIES LIMITED'].map(esc).join(','),
        ['Rx BRAND'].map(esc).join(','),
        ['RANGPUR DEPOT'].map(esc).join(','),
        [`Returns Products Summary Month Of ${monthLabel}`].map(esc).join(','),
        [
          `${activeMpo.code} ${activeMpo.name}`.trim(),
          `Name Of AM: ${activeSheet.amName}`,
          `Area: ${activeSheet.areaName}`,
          `Date: ${formatDotDate(activeSheet.defaultDate)}`,
        ]
          .map(esc)
          .join(','),
        ['SL', 'Name Of Products', 'Products QTY', 'TP+VAT', 'Total Value', 'Remarks']
          .map(esc)
          .join(','),
        ...activeSheet.records.map((r, i) =>
          [
            i + 1,
            r.productName,
            fmtTrim(r.qty, 2),
            fmtTrim(r.unitPrice, 2),
            fmtTrim(r.amount, 2),
            r.note || '',
          ]
            .map(esc)
            .join(',')
        ),
        [activeSheet.records.length + 1, '', fmtTrim(activeSheet.totalQty, 2), '', fmtTrim(activeSheet.totalInvoice, 2), '']
          .map(esc)
          .join(','),
        ['', '', '', 'Total Invoice Value', fmtTrim(activeSheet.totalInvoice, 2), '']
          .map(esc)
          .join(','),
        ['', '', '', `${fmtTrim(activeSheet.finePct, 2)}% Fine`, fmtTrim(activeSheet.fineAmount, 3), '']
          .map(esc)
          .join(','),
        ['', '', '', 'Grand Total Returns Value', fmtTrim(activeSheet.grandTotal, 3), '']
          .map(esc)
          .join(','),
        [''].join(','),
        ['Received By', '', '', `Sales ${formatMonthQuote(shiftYearMonth(activeMonth, -1))}=`, fmtTrim(activeSheet.salesNum, 2)]
          .map(esc)
          .join(','),
        [activeSheet.receivedByName, '', '', 'Salary =', fmtTrim(activeSheet.salaryNum, 2)]
          .map(esc)
          .join(','),
        [activeSheet.receivedByTitle, '', '', 'Salary Deduction =', fmtTrim(activeSheet.salaryDeduction, 6)]
          .map(esc)
          .join(','),
        ['Albion Rx Brand', '', '', 'Net Return Value =', fmtComma2(activeSheet.netReturn)]
          .map(esc)
          .join(','),
      ];
      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = (activeMpo.code || activeMpo.name || 'mpo').replace(/[^a-z0-9]+/gi, '-');
      a.download = `mpo-return-${safeName}-${activeMonth}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    const header = [
      'SL',
      'Code',
      'MPO Name',
      'AM Name',
      'Area',
      'Items',
      'Qty',
      'Total Invoice Value',
      'Fine',
      'Grand Total Returns Value',
      'Sales',
      'Salary',
      'Salary Deduction',
      'Net Return Value',
    ];
    const csv = [
      header.map(esc).join(','),
      ...summaryRows.map(({ opt, sheet }, i) =>
        [
          i + 1,
          opt.code,
          opt.name,
          sheet.amName,
          sheet.areaName,
          sheet.records.length,
          fmtTrim(sheet.totalQty, 2),
          fmtTrim(sheet.totalInvoice, 2),
          fmtTrim(sheet.fineAmount, 3),
          fmtTrim(sheet.grandTotal, 3),
          fmtTrim(sheet.salesNum, 2),
          fmtTrim(sheet.salaryNum, 2),
          fmtTrim(sheet.salaryDeduction, 2),
          fmtTrim(sheet.netReturn, 2),
        ]
          .map(esc)
          .join(',')
      ),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mpo-return-summary-${activeMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const monthQuote = formatMonthQuote(activeMonth);
  const lastMonthQuote = formatMonthQuote(shiftYearMonth(activeMonth, -1));
  const mposWithReturnsCount = mpoOptions.filter((o) => o.recordCount > 0).length;

  return (
    <div className="flex-1 flex flex-col space-y-3 p-3 sm:p-4">
      {/* Unified Single-Row Header & Toolbar (Hidden on Print) */}
      <div className="no-print flex flex-nowrap items-center gap-1.5 overflow-x-auto border-b border-slate-200 pb-2.5 [scrollbar-width:thin]">
        {headerTitle && (
          <div className="mr-1 inline-flex h-[34px] shrink-0 items-center gap-2 pr-2 border-r border-slate-200">
            {headerIcon && (
              <button
                type="button"
                onClick={onOpenReportsMenu}
                title={onOpenReportsMenu ? 'Open Reports Menu' : undefined}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 cursor-pointer"
              >
                {headerIcon}
              </button>
            )}
            <h2 className="whitespace-nowrap text-sm font-bold text-black">
              {headerTitle}
            </h2>
          </div>
        )}

        {/* Month Switcher */}
        <div className="inline-flex h-[34px] shrink-0 items-center rounded-lg border border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={() => updateMonth(shiftYearMonth(activeMonth, -1))}
            aria-label="Previous month"
            className="inline-flex h-full items-center px-1.5 text-black hover:bg-slate-100 rounded-l-lg cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <input
            type="month"
            value={activeMonth}
            onChange={(e) => {
              if (e.target.value) updateMonth(e.target.value);
            }}
            aria-label="Select return month"
            className="w-[122px] bg-transparent px-1 py-1 text-xs font-semibold text-black outline-none [color-scheme:light]"
          />
          <button
            type="button"
            onClick={() => updateMonth(shiftYearMonth(activeMonth, 1))}
            aria-label="Next month"
            className="inline-flex h-full items-center px-1.5 text-black hover:bg-slate-100 rounded-r-lg cursor-pointer"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* View Switcher */}
        <div className="inline-flex h-[34px] shrink-0 items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setViewMode('sheet')}
            className={`h-full whitespace-nowrap rounded-md px-2 transition-colors cursor-pointer ${
              viewMode === 'sheet'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-black'
            }`}
          >
            MPO Sheet
          </button>
          <button
            type="button"
            onClick={() => setViewMode('summary')}
            className={`inline-flex h-full items-center gap-1 whitespace-nowrap rounded-md px-2 transition-colors cursor-pointer ${
              viewMode === 'summary'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-black'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
            <span>All MPO ({mposWithReturnsCount})</span>
          </button>
        </div>

        {viewMode === 'sheet' ? (
          <>
            <input
              type="text"
              list="mpo-return-code-list"
              value={quickCodeInput}
              onChange={(e) => handleQuickCodeChange(e.target.value)}
              placeholder="Code"
              aria-label="Lookup by MPO Code"
              className="h-[34px] w-[62px] shrink-0 rounded-lg border border-slate-300 bg-white px-2 text-xs font-extrabold text-black placeholder:font-medium placeholder:text-slate-500 focus:border-blue-600 focus:bg-white focus:outline-none tabular-nums"
            />
            <datalist id="mpo-return-code-list">
              {mpoOptions
                .filter((o) => o.code)
                .map((o) => (
                  <option key={o.key} value={o.code}>
                    {o.name}
                    {o.area ? ` — ${o.area}` : ''}
                  </option>
                ))}
            </datalist>
            <select
              aria-label="Select MPO"
              value={selectedMpoKey}
              onChange={(e) => setSelectedMpoKey(e.target.value)}
              className="h-[34px] min-w-[150px] max-w-[240px] flex-1 shrink rounded-lg border border-blue-300 bg-blue-50/50 px-2 text-xs font-semibold text-black cursor-pointer truncate focus:border-blue-500 focus:outline-none"
            >
              {mpoOptions.length === 0 && <option value="">No MPO available</option>}
              {mpoOptions.some((o) => o.recordCount > 0) && (
                <optgroup label={`Returned in ${monthQuote}`}>
                  {mpoOptions
                    .filter((o) => o.recordCount > 0)
                    .map((o) => (
                      <option key={o.key} value={o.key}>
                        {o.code ? `${o.code} — ` : ''}
                        {o.name} ({o.recordCount} items · ৳{fmtTrim(o.totalInvoice, 0)})
                      </option>
                    ))}
                </optgroup>
              )}
              <optgroup label="All MPO / Members">
                {mpoOptions
                  .filter((o) => o.recordCount === 0)
                  .map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.code ? `${o.code} — ` : ''}
                      {o.name}
                      {o.area ? ` (${o.area})` : ''}
                    </option>
                  ))}
              </optgroup>
            </select>
          </>
        ) : (
          <div className="relative h-[34px] min-w-[160px] max-w-[260px] flex-1 shrink">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search MPO, code, AM, area..."
              className="h-full w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2.5 text-xs text-black focus:border-blue-500 focus:outline-none"
            />
          </div>
        )}

        {/* Action Buttons */}
        <div className="ml-auto flex shrink-0 flex-nowrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => openAddForm(viewMode === 'sheet')}
            className="inline-flex h-[34px] shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-blue-600 px-2.5 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>Add Product</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,.tsv,.txt"
            onChange={(e) => void handleFileUpload(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={isUploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-[34px] shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer disabled:opacity-60"
          >
            <Upload className="h-3.5 w-3.5 shrink-0" />
            <span>{isUploading ? 'Uploading...' : 'Upload'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex h-[34px] shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-medium text-black hover:bg-slate-100 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-[34px] shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold text-black hover:bg-slate-100 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5 shrink-0" />
            <span>Print PDF</span>
          </button>
        </div>
      </div>

      {/* Add / Edit Return Product Modal */}
      {isFormOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingId ? 'Edit MPO Return Product' : 'Add MPO Return Product'}
          className="no-print fixed inset-0 z-[85] flex items-center justify-center bg-slate-900/45 p-4"
          onClick={() => setIsFormOpen(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <h3 className="text-sm font-bold text-black">
                  {editingId ? 'Edit Return Product' : 'Add Return Product'}
                </h3>
                <p className="text-[11px] text-slate-600">
                  {formatDisplayMonth(form.date ? form.date.slice(0, 7) : activeMonth)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                aria-label="Close"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-black">Return Date</label>
                  <input
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm((p) => ({ ...p, date: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-black">Return Type</label>
                  <select
                    value={form.reason}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, reason: e.target.value as MpoReturnReason }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none cursor-pointer"
                  >
                    {RETURN_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-black">
                  Select MPO (or type manually below)
                </label>
                <select
                  value={
                    memberOptions.find(
                      (m) =>
                        (form.mpoCode && m.code === form.mpoCode) ||
                        (!form.mpoCode && form.mpoName && m.name === form.mpoName)
                    )?.code ||
                    memberOptions.find((m) => m.name === form.mpoName)?.id ||
                    ''
                  }
                  onChange={(e) => handleSelectMemberInForm(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none cursor-pointer"
                >
                  <option value="">-- Choose MPO / Member --</option>
                  {memberOptions.map((m) => (
                    <option key={m.id} value={m.code || m.id}>
                      {m.code ? `${m.code} — ` : ''}
                      {m.name}
                      {m.area ? ` (${m.area})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold text-black">MPO Code</label>
                  <input
                    type="text"
                    list="mpo-return-code-list"
                    value={form.mpoCode}
                    onChange={(e) => handleFormMpoCodeChange(e.target.value)}
                    placeholder="e.g. 2465"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-black focus:border-blue-500 focus:outline-none tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold text-black">MPO Name *</label>
                  <input
                    type="text"
                    value={form.mpoName}
                    onChange={(e) => setForm((p) => ({ ...p, mpoName: e.target.value }))}
                    placeholder="Auto-filled from MPO Code"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold text-black">Name Of AM</label>
                  <input
                    type="text"
                    value={form.amName}
                    onChange={(e) => setForm((p) => ({ ...p, amName: e.target.value }))}
                    placeholder="Auto-filled AM name"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-black">Area</label>
                  <input
                    type="text"
                    value={form.area}
                    onChange={(e) => {
                      const nextArea = e.target.value;
                      setForm((p) => ({
                        ...p,
                        area: nextArea,
                        amName: p.amName || resolveAmForAreaOrDepot(nextArea, p.depot),
                      }));
                    }}
                    placeholder="Auto-filled area"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-black">Depot / Zone</label>
                  <input
                    type="text"
                    value={form.depot}
                    onChange={(e) => setForm((p) => ({ ...p, depot: e.target.value }))}
                    placeholder="e.g. Rangpur"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {editingId ? (
                <>
                  <div>
                    <label className="mb-1 block font-semibold text-black">
                      Select Product (auto-fills TP+VAT if set)
                    </label>
                    <select
                      value={
                        DEPOT_STOCK_PRODUCTS.find((p) => p.code === form.productCode)?.code || ''
                      }
                      onChange={(e) => handleSelectProduct(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none cursor-pointer"
                    >
                      <option value="">-- Choose Product --</option>
                      {DEPOT_STOCK_PRODUCTS.map((p) => {
                        const isCurrent = p.code === form.productCode;
                        const isTaken = !isCurrent && isDuplicateProduct(p.code, p.name) !== null;
                        return (
                          <option key={p.sl} value={p.code} disabled={isTaken}>
                            {p.code} — {p.name} ({p.packSize}){isTaken ? ' — Already added' : ''}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block font-semibold text-black">
                        Name Of Products *
                      </label>
                      <input
                        type="text"
                        value={form.productName}
                        onChange={(e) => setForm((p) => ({ ...p, productName: e.target.value }))}
                        placeholder="e.g. Alvit-Z Syrup 100ml"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                        required
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-black">Pack Size</label>
                      <input
                        type="text"
                        value={form.packSize}
                        onChange={(e) => setForm((p) => ({ ...p, packSize: e.target.value }))}
                        placeholder="e.g. 10x6"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="mb-1 block font-semibold text-black">Products QTY *</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={form.qty}
                        onChange={(e) => handleQtyOrPriceChange('qty', e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-right font-mono-num text-xs text-black focus:border-blue-500 focus:outline-none"
                        required
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-black">TP+VAT</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={form.unitPrice}
                        onChange={(e) => handleQtyOrPriceChange('unitPrice', e.target.value)}
                        placeholder="0.00"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-right font-mono-num text-xs text-black focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-black">Total Value</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={form.amount}
                        onChange={(e) => setForm((p) => ({ ...p, amount: e.target.value }))}
                        placeholder="0.00"
                        className="w-full rounded-lg border border-blue-400 bg-blue-50 px-2.5 py-2 text-right font-mono-num text-xs font-bold text-black focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block font-semibold text-black">Remarks</label>
                    <input
                      type="text"
                      value={form.note}
                      onChange={(e) => setForm((p) => ({ ...p, note: e.target.value }))}
                      placeholder="Optional remark"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </>
              ) : (
                <div className="space-y-2.5 pt-1 border-t border-slate-200">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-black">
                      Products ({formItems.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleAddProductLine}
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add Product</span>
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {formItems.map((item, idx) => (
                      <div
                        key={item.lineId}
                        className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-blue-800">
                            Product #{idx + 1}
                          </span>
                          {formItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveProductLine(item.lineId)}
                              title="Remove product"
                              aria-label={`Remove product ${idx + 1}`}
                              className="inline-flex h-6 w-6 items-center justify-center rounded border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>

                        <div>
                          <label className="mb-1 block font-semibold text-black">
                            Select Product (auto-fills TP+VAT if set)
                          </label>
                          <select
                            value={
                              DEPOT_STOCK_PRODUCTS.find((p) => p.code === item.productCode)?.code ||
                              ''
                            }
                            onChange={(e) =>
                              handleLineSelectProduct(item.lineId, e.target.value)
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none cursor-pointer"
                          >
                            <option value="">-- Choose Product --</option>
                            {DEPOT_STOCK_PRODUCTS.map((p) => {
                              const isCurrent = p.code === item.productCode;
                              const dupKind = isCurrent
                                ? null
                                : isDuplicateProduct(p.code, p.name, item.lineId);
                              return (
                                <option key={p.sl} value={p.code} disabled={dupKind !== null}>
                                  {p.code} — {p.name} ({p.packSize})
                                  {dupKind === 'saved'
                                    ? ' — Already added'
                                    : dupKind === 'row'
                                      ? ' — Selected above/below'
                                      : ''}
                                </option>
                              );
                            })}
                          </select>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div className="sm:col-span-2">
                            <label className="mb-1 block font-semibold text-black">
                              Name Of Products *
                            </label>
                            <input
                              type="text"
                              value={item.productName}
                              onChange={(e) =>
                                handleLineFieldChange(item.lineId, 'productName', e.target.value)
                              }
                              placeholder="e.g. Alvit-Z Syrup 100ml"
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-black focus:border-blue-500 focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block font-semibold text-black">Pack Size</label>
                            <input
                              type="text"
                              value={item.packSize}
                              onChange={(e) =>
                                handleLineFieldChange(item.lineId, 'packSize', e.target.value)
                              }
                              placeholder="e.g. 10x6"
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-black focus:border-blue-500 focus:outline-none"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="mb-1 block font-semibold text-black">
                              Products QTY *
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              value={item.qty}
                              onChange={(e) =>
                                handleLineFieldChange(item.lineId, 'qty', e.target.value)
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right font-mono-num text-xs text-black focus:border-blue-500 focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block font-semibold text-black">TP+VAT</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={item.unitPrice}
                              onChange={(e) =>
                                handleLineFieldChange(item.lineId, 'unitPrice', e.target.value)
                              }
                              placeholder="0.00"
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right font-mono-num text-xs text-black focus:border-blue-500 focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block font-semibold text-black">
                              Total Value
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={item.amount}
                              onChange={(e) =>
                                handleLineFieldChange(item.lineId, 'amount', e.target.value)
                              }
                              placeholder="0.00"
                              className="w-full rounded-lg border border-blue-400 bg-blue-50 px-2.5 py-1.5 text-right font-mono-num text-xs font-bold text-black focus:border-blue-600 focus:outline-none"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="mb-1 block font-semibold text-black">Remarks</label>
                          <input
                            type="text"
                            value={item.note}
                            onChange={(e) =>
                              handleLineFieldChange(item.lineId, 'note', e.target.value)
                            }
                            placeholder="Optional remark"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-black focus:border-blue-500 focus:outline-none"
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleAddProductLine}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-blue-400 bg-blue-50/40 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Add Another Product</span>
                  </button>

                  {formItemsTotals.validCount > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-900">
                      <span>
                        Selected: {formItemsTotals.validCount} item
                        {formItemsTotals.validCount === 1 ? '' : 's'} · Qty:{' '}
                        {fmtTrim(formItemsTotals.totalQty, 2)}
                      </span>
                      <span className="font-mono-num">
                        Total: ৳{fmtComma2(formItemsTotals.totalAmount)}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {formError && (
                <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-1.5 font-medium text-rose-700">
                  {formError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-black hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
                >
                  {editingId
                    ? 'Update Product'
                    : formItemsTotals.validCount > 1
                      ? `Save ${formItemsTotals.validCount} Products`
                      : 'Save Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VIEW 1: Exact Printable A4 Portrait MPO-wise Return Sheet */}
      {viewMode === 'sheet' && (
        <div className="mpo-return-print-sheet mx-auto w-full max-w-[210mm] min-h-[297mm] rounded-lg border border-slate-300 bg-white p-4 sm:p-[12mm] shadow-sm text-black">
          {!activeMpo ? (
            <div className="py-12 text-center text-sm text-slate-600">
              No MPO found. Click <span className="font-semibold text-blue-700">+ Add Product</span>{' '}
              to create an MPO-wise return sheet.
            </div>
          ) : (
            <>
              {/* Letterhead */}
              <div className="relative flex flex-col sm:flex-row items-center justify-center gap-2 pb-2">
                <div className="sm:absolute sm:left-0 sm:top-0">
                  <AlbionRxBrandLogo />
                </div>
                <div className="text-center leading-tight">
                  <h2 className="text-[19px] sm:text-[23px] font-extrabold tracking-tight text-black uppercase">
                    ALBION LABORATORIES LIMITED
                  </h2>
                  <p className="text-[16px] sm:text-[19px] font-extrabold text-black mt-0.5">
                    Rx BRAND
                  </p>
                  <p className="text-[16px] sm:text-[19px] font-extrabold text-black uppercase mt-0.5">
                    RANGPUR DEPOT
                  </p>
                  <p className="text-[14px] sm:text-[16px] font-extrabold text-black mt-1">
                    Returns Products Summary Month Of {monthQuote}
                  </p>
                </div>
              </div>

              {/* MPO Info Strip (code badge + MPO Name + AM + Area) */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[13px] text-black">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="hidden print:inline-block rounded border border-slate-400 bg-white px-2 py-1 font-extrabold text-black tabular-nums min-w-[48px] text-center">
                    {activeMpo.code || '----'}
                  </span>
                  <input
                    type="text"
                    list="mpo-return-code-list"
                    value={quickCodeInput}
                    onChange={(e) => handleQuickCodeChange(e.target.value)}
                    placeholder="Code"
                    title="Type MPO Code to auto-fill Name, AM & Area"
                    aria-label="MPO Code"
                    className="no-print w-[72px] rounded border border-slate-300 bg-slate-50 px-2 py-1 text-center font-extrabold text-black tabular-nums focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                  <span className="font-extrabold text-black truncate">{activeMpo.name}</span>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <label className="inline-flex items-center gap-1.5 font-extrabold text-black">
                    <span>Name Of AM:</span>
                    <input
                      type="text"
                      value={activeSheet.amName}
                      onChange={(e) => updateActiveMeta({ amName: e.target.value })}
                      placeholder="AM Name"
                      aria-label="Name Of AM"
                      className="w-[140px] border-b border-dashed border-slate-300 bg-transparent px-1 py-0.5 text-[13px] font-extrabold text-black placeholder:font-normal placeholder:text-slate-400 focus:border-blue-500 focus:outline-none print:border-none print:w-auto"
                    />
                  </label>

                  <label className="inline-flex items-center gap-1.5 font-extrabold text-black">
                    <span>Area:</span>
                    <input
                      type="text"
                      value={activeSheet.areaName}
                      onChange={(e) => updateActiveMeta({ area: e.target.value })}
                      placeholder="Area Name"
                      aria-label="Area"
                      className="w-[130px] border-b border-dashed border-slate-300 bg-transparent px-1 py-0.5 text-[13px] font-extrabold text-black placeholder:font-normal placeholder:text-slate-400 focus:border-blue-500 focus:outline-none print:border-none print:w-auto"
                    />
                  </label>
                </div>
              </div>

              {/* Centered Date */}
              <div className="mt-2.5 mb-2 flex items-center justify-center gap-1.5 text-[13px] font-extrabold text-black">
                <span>Date :</span>
                <span className="hidden print:inline tabular-nums">
                  {formatDotDate(activeSheet.defaultDate)}
                </span>
                <input
                  type="date"
                  value={activeSheet.defaultDate}
                  onChange={(e) => updateActiveMeta({ date: e.target.value })}
                  aria-label="Return sheet date"
                  className="no-print rounded border border-transparent bg-transparent px-1 py-0.5 text-[13px] font-extrabold text-black tabular-nums hover:border-slate-300 focus:border-blue-500 focus:outline-none"
                />
              </div>

              {/* Main Bordered Excel-Style Return Table */}
              <div className="overflow-x-auto">
                <table className="w-full border-collapse border border-black text-[13px] text-black">
                  <thead>
                    <tr className="bg-white">
                      <th className="w-[46px] border border-black px-2 py-2.5 text-center font-extrabold">
                        SL
                      </th>
                      <th className="min-w-[200px] border border-black px-3 py-2.5 text-center font-extrabold">
                        Name Of Products
                      </th>
                      <th className="w-[125px] border border-black px-2 py-2.5 text-center font-extrabold">
                        Products QTY
                      </th>
                      <th className="w-[125px] border border-black px-2 py-2.5 text-center font-extrabold">
                        TP+VAT
                      </th>
                      <th className="w-[115px] border border-black px-2 py-2.5 text-center font-extrabold italic">
                        Total Value
                      </th>
                      <th className="w-[100px] border border-black px-2 py-2.5 text-center font-extrabold italic">
                        Remarks
                      </th>
                      <th className="no-print w-[68px] border border-black bg-slate-50 px-1 py-2 text-center font-bold text-[11px]">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeSheet.records.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="border border-black px-3 py-8 text-center text-slate-500 italic"
                        >
                          No products added for {activeMpo.name} in {monthQuote}. Click{' '}
                          <button
                            type="button"
                            onClick={() => openAddForm(true)}
                            className="no-print font-semibold text-blue-700 underline cursor-pointer"
                          >
                            + Add Product
                          </button>{' '}
                          to start this return sheet.
                        </td>
                        <td className="no-print border border-black bg-slate-50" />
                      </tr>
                    ) : (
                      sheetPagination.paginatedItems.map((rec, idx) => (
                        <tr key={rec.id} className="bg-white hover:bg-sky-50/40">
                          <td className="border border-black px-2 py-1.5 text-center font-extrabold tabular-nums">
                            {sheetPagination.startIndex + idx + 1}
                          </td>
                          <td className="border border-black px-3 py-1.5 text-left font-normal">
                            {rec.productName}
                          </td>
                          <td className="border border-black px-2 py-1.5 text-center font-extrabold tabular-nums">
                            {fmtTrim(rec.qty, 2)}
                          </td>
                          <td className="border border-black px-1 py-1 text-center font-extrabold tabular-nums">
                            {editingTpVatId === rec.id ? (
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                autoFocus
                                value={editingTpVatValue}
                                onChange={(e) => setEditingTpVatValue(e.target.value)}
                                onBlur={() => commitInlineTpVatEdit(rec)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    commitInlineTpVatEdit(rec);
                                  } else if (e.key === 'Escape') {
                                    setEditingTpVatId(null);
                                  }
                                }}
                                aria-label={`Edit TP+VAT for ${rec.productName}`}
                                className="w-[90px] rounded border border-blue-500 bg-white px-1.5 py-0.5 text-center text-[12px] font-extrabold text-black focus:outline-none tabular-nums"
                              />
                            ) : (
                              <>
                                <span className="hidden print:inline">
                                  {fmtTrim(rec.unitPrice, 2)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingTpVatId(rec.id);
                                    setEditingTpVatValue(
                                      rec.unitPrice > 0 ? String(round2(rec.unitPrice)) : ''
                                    );
                                  }}
                                  title="Click to update TP+VAT (recalculates Total Value & syncs Price List)"
                                  className="no-print min-w-[44px] rounded px-1.5 py-0.5 hover:bg-blue-50 hover:text-blue-700 hover:underline decoration-dashed cursor-pointer"
                                >
                                  {fmtTrim(rec.unitPrice, 2)}
                                </button>
                              </>
                            )}
                          </td>
                          <td className="border border-black px-2 py-1.5 text-center font-extrabold italic tabular-nums">
                            {fmtTrim(rec.amount, 2)}
                          </td>
                          <td className="border border-black px-2 py-1.5 text-center text-[12px]">
                            {rec.note || ''}
                          </td>
                          <td className="no-print border border-black bg-slate-50 px-1 py-1 text-center whitespace-nowrap">
                            {confirmDeleteId === rec.id ? (
                              <div className="inline-flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteRecord(rec)}
                                  className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                                >
                                  Yes
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded border border-slate-300 bg-white px-1 py-0.5 text-[10px] cursor-pointer"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditForm(rec)}
                                  title="Edit row"
                                  aria-label="Edit row"
                                  className="inline-flex h-6 w-6 items-center justify-center rounded border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(rec.id)}
                                  title="Delete row"
                                  aria-label="Delete row"
                                  className="inline-flex h-6 w-6 items-center justify-center rounded border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))
                    )}

                    {/* Subtotal Row (Next SL number, totalQty, totalInvoiceValue) */}
                    <tr className="bg-white font-extrabold">
                      <td className="border border-black px-2 py-2 text-center tabular-nums">
                        {activeSheet.records.length + 1}
                      </td>
                      <td className="border border-black px-3 py-2" />
                      <td className="border border-black px-2 py-2 text-center tabular-nums">
                        {fmtTrim(activeSheet.totalQty, 2)}
                      </td>
                      <td className="border border-black px-2 py-2" />
                      <td className="border border-black px-2 py-2 text-center tabular-nums">
                        {fmtTrim(activeSheet.totalInvoice, 2)}
                      </td>
                      <td className="border border-black px-2 py-2" />
                      <td className="no-print border border-black bg-slate-50" />
                    </tr>

                    {/* Total Invoice Value */}
                    <tr className="bg-white font-extrabold">
                      <td
                        colSpan={4}
                        className="border border-black px-3 py-2 text-right text-[13px]"
                      >
                        Total Invoice Value
                      </td>
                      <td className="border border-black px-2 py-2 text-center tabular-nums">
                        {fmtTrim(activeSheet.totalInvoice, 2)}
                      </td>
                      <td className="border border-black px-2 py-2" />
                      <td className="no-print border border-black bg-slate-50" />
                    </tr>

                    {/* Fine % Row (Default 10%, editable) */}
                    <tr className="bg-white font-extrabold">
                      <td
                        colSpan={4}
                        className="border border-black px-3 py-2 text-right text-[13px]"
                      >
                        <span className="inline-flex items-center justify-end gap-0.5">
                          <span className="hidden print:inline">
                            {fmtTrim(activeSheet.finePct, 2)}% Fine
                          </span>
                          <span className="no-print inline-flex items-center gap-0.5">
                            <input
                              type="number"
                              step="0.5"
                              min="0"
                              max="100"
                              value={activeSheet.finePct}
                              onChange={(e) => {
                                const val = Number.parseFloat(e.target.value);
                                updateActiveMeta({
                                  finePct: Number.isFinite(val) ? Math.max(0, Math.min(100, val)) : 0,
                                });
                              }}
                              aria-label="Fine percentage"
                              className="w-[46px] rounded border border-dashed border-slate-300 bg-transparent px-1 py-0.5 text-right font-extrabold tabular-nums focus:border-blue-500 focus:outline-none"
                            />
                            <span>% Fine</span>
                          </span>
                        </span>
                      </td>
                      <td className="border border-black px-2 py-2 text-center tabular-nums">
                        {fmtTrim(activeSheet.fineAmount, 3)}
                      </td>
                      <td className="border border-black px-2 py-2" />
                      <td className="no-print border border-black bg-slate-50" />
                    </tr>

                    {/* Grand Total Returns Value */}
                    <tr className="bg-white font-extrabold">
                      <td
                        colSpan={4}
                        className="border border-black px-3 py-2 text-right text-[13px]"
                      >
                        Grand Total Returns Value
                      </td>
                      <td className="border border-black px-2 py-2 text-center tabular-nums">
                        {fmtTrim(activeSheet.grandTotal, 3)}
                      </td>
                      <td className="border border-black px-2 py-2" />
                      <td className="no-print border border-black bg-slate-50" />
                    </tr>
                  </tbody>
                </table>
                <TablePaginationBar
                  totalItems={sheetPagination.totalItems}
                  page={sheetPagination.page}
                  pageSize={sheetPagination.pageSize}
                  onPageChange={sheetPagination.setPage}
                  onPageSizeChange={sheetPagination.setPageSize}
                  className="border-x border-b border-slate-300"
                />
              </div>

              {/* Footer Section: Received By (Left) & Sales/Salary/Deduction/Net Return (Right) */}
              <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 gap-6 items-start text-[13px] text-black">
                {/* Left: Received By */}
                <div className="flex flex-col items-center sm:items-center sm:pr-6 text-center">
                  <p className="underline underline-offset-4 font-normal text-[14px]">
                    Received By
                  </p>
                  <input
                    type="text"
                    value={activeSheet.receivedByName}
                    onChange={(e) => updateActiveMeta({ receivedByName: e.target.value })}
                    aria-label="Received by name"
                    className="mt-2.5 w-full max-w-[260px] border-b border-dashed border-transparent bg-transparent text-center font-extrabold text-[13px] text-black hover:border-slate-300 focus:border-blue-500 focus:outline-none print:border-none"
                  />
                  <input
                    type="text"
                    value={activeSheet.receivedByTitle}
                    onChange={(e) => updateActiveMeta({ receivedByTitle: e.target.value })}
                    aria-label="Received by designation"
                    className="mt-0.5 w-full max-w-[260px] border-b border-dashed border-transparent bg-transparent text-center text-[13px] text-black hover:border-slate-300 focus:border-blue-500 focus:outline-none print:border-none"
                  />
                  <p className="mt-0.5 text-[13px] text-black">Albion Rx Brand</p>
                </div>

                {/* Right: Sales / Salary / Salary Deduction / Net Return Value */}
                <div className="space-y-1 text-[13px] font-extrabold text-black sm:max-w-[390px]">
                  <div className="grid grid-cols-[155px_1fr] items-center gap-1.5">
                    <span className="text-right">Sales &nbsp;{lastMonthQuote}=</span>
                    <div className="flex items-center gap-1.5">
                      <span className="hidden print:inline tabular-nums">
                        {fmtTrim(activeSheet.salesNum, 2)}
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        value={
                          activeSheet.hasSalesOverride
                            ? activeSheet.meta.salesOverride || ''
                            : activeSheet.autoSales > 0
                              ? String(activeSheet.autoSales)
                              : ''
                        }
                        onChange={(e) => updateActiveMeta({ salesOverride: e.target.value })}
                        placeholder={activeSheet.autoSales > 0 ? String(activeSheet.autoSales) : '0'}
                        aria-label="Last month sales"
                        className="no-print w-[120px] rounded border border-dashed border-slate-300 bg-transparent px-1.5 py-0.5 text-left font-extrabold text-[14px] text-black tabular-nums focus:border-blue-500 focus:outline-none"
                      />
                      {!activeSheet.hasSalesOverride && activeSheet.autoSales <= 0 && (
                        <span className="no-print text-[10px] font-semibold text-slate-500 whitespace-nowrap">
                          (No sales)
                        </span>
                      )}
                      {activeSheet.hasSalesOverride && activeSheet.autoSales > 0 && (
                        <button
                          type="button"
                          onClick={() => updateActiveMeta({ salesOverride: '' })}
                          title="Reset to last month sales"
                          className="no-print text-slate-500 hover:text-blue-700 cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-[155px_1fr] items-center gap-1.5">
                    <span className="text-right">Salary =</span>
                    <div className="flex items-center gap-1.5">
                      <span className="hidden print:inline tabular-nums">
                        {fmtTrim(activeSheet.salaryNum, 2)}
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        value={
                          activeSheet.hasSalaryOverride
                            ? activeSheet.meta.salary || ''
                            : activeSheet.autoSalary > 0
                              ? String(activeSheet.autoSalary)
                              : ''
                        }
                        onChange={(e) => updateActiveMeta({ salary: e.target.value })}
                        placeholder={activeSheet.autoSalary > 0 ? String(activeSheet.autoSalary) : '0'}
                        aria-label="Salary"
                        className="no-print w-[120px] rounded border border-dashed border-slate-300 bg-transparent px-1.5 py-0.5 text-left font-extrabold tabular-nums focus:border-blue-500 focus:outline-none"
                      />
                      {!activeSheet.hasSalaryOverride && activeSheet.autoSalaryMonth && (
                        <span className="no-print text-[10px] font-semibold text-emerald-700 whitespace-nowrap">
                          ({formatMonthQuote(activeSheet.autoSalaryMonth)}
                          {activeSheet.autoSalaryCount > 1
                            ? ` · ${activeSheet.autoSalaryCount}`
                            : ''}
                          )
                        </span>
                      )}
                      {activeSheet.hasSalaryOverride && activeSheet.autoSalary > 0 && (
                        <button
                          type="button"
                          onClick={() => updateActiveMeta({ salary: '' })}
                          title="Reset to MPO code salary"
                          className="no-print text-slate-500 hover:text-blue-700 cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-[155px_1fr] items-center gap-1.5">
                    <span className="text-right">Salary Deduction =</span>
                    <div className="flex items-center gap-1">
                      <span className="hidden print:inline tabular-nums">
                        {fmtTrim(activeSheet.salaryDeduction, 6)}
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        value={
                          activeSheet.hasDedOverride
                            ? activeSheet.meta.salaryDeductionOverride || ''
                            : activeSheet.autoDeduction > 0
                              ? fmtTrim(activeSheet.autoDeduction, 6)
                              : ''
                        }
                        onChange={(e) =>
                          updateActiveMeta({ salaryDeductionOverride: e.target.value })
                        }
                        placeholder="0"
                        aria-label="Salary deduction"
                        className="no-print w-[120px] rounded border border-dashed border-slate-300 bg-transparent px-1.5 py-0.5 text-left font-extrabold tabular-nums focus:border-blue-500 focus:outline-none"
                      />
                      {activeSheet.hasDedOverride && (
                        <button
                          type="button"
                          onClick={() => updateActiveMeta({ salaryDeductionOverride: '' })}
                          title="Reset to auto formula"
                          className="no-print text-slate-500 hover:text-blue-700 cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-[155px_1fr] items-center gap-1.5 pt-0.5">
                    <span className="text-right">Net Return Value =</span>
                    <span className="pl-1.5 font-extrabold tabular-nums text-[14px]">
                      {fmtComma2(activeSheet.netReturn)}
                    </span>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* VIEW 2: All MPO Summary Table for the selected month */}
      {viewMode === 'summary' && (
        <div className="flex-1 flex flex-col space-y-3">
          {/* Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-blue-700">
                MPOs Returned
              </p>
              <p className="mt-0.5 font-mono-num text-base font-bold text-blue-800">
                {summaryTotals.mpos}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                Total Qty
              </p>
              <p className="mt-0.5 font-mono-num text-base font-bold text-black">
                {summaryTotals.qty.toLocaleString('en-IN')}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                Invoice Value
              </p>
              <p className="mt-0.5 font-mono-num text-base font-bold text-black">
                {fmtComma2(summaryTotals.invoice)}
              </p>
            </div>
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-rose-700">
                After Fine (Grand)
              </p>
              <p className="mt-0.5 font-mono-num text-base font-bold text-rose-700">
                {fmtComma2(summaryTotals.grand)}
              </p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 col-span-2 sm:col-span-1">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                Net Return Value
              </p>
              <p className="mt-0.5 font-mono-num text-base font-bold text-emerald-800">
                {fmtComma2(summaryTotals.net)}
              </p>
            </div>
          </div>

          <div className="flex-1 min-h-[calc(100dvh-240px)] overflow-auto rounded-t-lg border border-slate-200 bg-white">
            <table className="w-full border-separate border-spacing-0 text-left text-xs">
              <thead>
                <tr className="bg-sky-50 text-black font-bold">
                  <th className="sticky top-0 z-20 w-[44px] bg-sky-50 border-b border-r border-slate-200 px-2 py-2.5 text-center whitespace-nowrap">
                    SL
                  </th>
                  <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 whitespace-nowrap">
                    Code
                  </th>
                  <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">
                    MPO Name
                  </th>
                  <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 whitespace-nowrap">
                    AM Name
                  </th>
                  <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 whitespace-nowrap">
                    Area
                  </th>
                  <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-center whitespace-nowrap">
                    Items
                  </th>
                  <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-right whitespace-nowrap">
                    Qty
                  </th>
                  <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-right whitespace-nowrap">
                    Invoice Value
                  </th>
                  <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-right whitespace-nowrap">
                    Fine
                  </th>
                  <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-right whitespace-nowrap">
                    Grand Total
                  </th>
                  <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-right whitespace-nowrap">
                    Salary Ded.
                  </th>
                  <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">
                    Net Return
                  </th>
                  <th className="no-print sticky top-0 z-20 w-[86px] bg-sky-50 border-b border-slate-200 px-2 py-2.5 text-center whitespace-nowrap">
                    Sheet
                  </th>
                </tr>
              </thead>
              <tbody>
                {summaryRows.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="py-12 text-center text-sm text-slate-600">
                      No MPO returns recorded for {formatDisplayMonth(activeMonth)}. Click{' '}
                      <span className="font-semibold text-blue-700">+ Add Product</span> or{' '}
                      <span className="font-semibold text-indigo-700">Upload</span> to add returns.
                    </td>
                  </tr>
                ) : (
                  summaryPagination.paginatedItems.map(({ opt, sheet }, idx) => (
                    <tr
                      key={opt.key}
                      onClick={() => {
                        setSelectedMpoKey(opt.key);
                        setViewMode('sheet');
                      }}
                      className={`cursor-pointer ${
                        idx % 2 === 0
                          ? 'bg-white hover:bg-sky-50/70'
                          : 'bg-slate-50/60 hover:bg-sky-50/70'
                      }`}
                    >
                      <td className="border-b border-r border-slate-200 px-2 py-2 text-center font-mono-num">
                        {summaryPagination.startIndex + idx + 1}
                      </td>
                      <td className="border-b border-r border-slate-200 px-2.5 py-2 whitespace-nowrap">
                        <span className="inline-block rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono-num font-bold text-black">
                          {opt.code || '-'}
                        </span>
                      </td>
                      <td className="border-b border-r border-slate-200 px-3 py-2 font-semibold text-black whitespace-nowrap">
                        {opt.name}
                      </td>
                      <td className="border-b border-r border-slate-200 px-2.5 py-2 text-slate-700 whitespace-nowrap">
                        {sheet.amName || '-'}
                      </td>
                      <td className="border-b border-r border-slate-200 px-2.5 py-2 text-slate-700 whitespace-nowrap">
                        {sheet.areaName || '-'}
                      </td>
                      <td className="border-b border-r border-slate-200 px-2.5 py-2 text-center font-mono-num">
                        {sheet.records.length}
                      </td>
                      <td className="border-b border-r border-slate-200 px-2.5 py-2 text-right font-mono-num font-semibold">
                        {fmtTrim(sheet.totalQty, 2)}
                      </td>
                      <td className="border-b border-r border-slate-200 px-2.5 py-2 text-right font-mono-num">
                        {fmtComma2(sheet.totalInvoice)}
                      </td>
                      <td className="border-b border-r border-slate-200 px-2.5 py-2 text-right font-mono-num text-rose-700">
                        {fmtComma2(sheet.fineAmount)}
                      </td>
                      <td className="border-b border-r border-slate-200 px-2.5 py-2 text-right font-mono-num font-semibold">
                        {fmtComma2(sheet.grandTotal)}
                      </td>
                      <td className="border-b border-r border-slate-200 px-2.5 py-2 text-right font-mono-num text-slate-700">
                        {fmtComma2(sheet.salaryDeduction)}
                      </td>
                      <td className="border-b border-r border-slate-200 px-3 py-2 text-right font-mono-num font-bold text-black">
                        {fmtComma2(sheet.netReturn)}
                      </td>
                      <td className="no-print border-b border-slate-200 px-2 py-1.5 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedMpoKey(opt.key);
                            setViewMode('sheet');
                          }}
                          className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer"
                        >
                          <ArrowLeft className="h-3 w-3 rotate-180" />
                          <span>Open</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {summaryRows.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-200 font-bold text-black">
                    <td
                      colSpan={5}
                      className="sticky bottom-0 z-20 bg-slate-200 border-t-2 border-t-black border-r border-slate-300 px-3 py-2.5 text-right"
                    >
                      GRAND TOTAL ({summaryTotals.mpos} MPOs)
                    </td>
                    <td className="sticky bottom-0 z-20 bg-slate-200 border-t-2 border-t-black border-r border-slate-300 px-2.5 py-2.5 text-center font-mono-num">
                      {summaryTotals.items}
                    </td>
                    <td className="sticky bottom-0 z-20 bg-slate-200 border-t-2 border-t-black border-r border-slate-300 px-2.5 py-2.5 text-right font-mono-num">
                      {fmtTrim(summaryTotals.qty, 2)}
                    </td>
                    <td className="sticky bottom-0 z-20 bg-slate-200 border-t-2 border-t-black border-r border-slate-300 px-2.5 py-2.5 text-right font-mono-num">
                      {fmtComma2(summaryTotals.invoice)}
                    </td>
                    <td className="sticky bottom-0 z-20 bg-slate-200 border-t-2 border-t-black border-r border-slate-300 px-2.5 py-2.5 text-right font-mono-num text-rose-800">
                      {fmtComma2(summaryTotals.fine)}
                    </td>
                    <td className="sticky bottom-0 z-20 bg-slate-200 border-t-2 border-t-black border-r border-slate-300 px-2.5 py-2.5 text-right font-mono-num">
                      {fmtComma2(summaryTotals.grand)}
                    </td>
                    <td className="sticky bottom-0 z-20 bg-slate-200 border-t-2 border-t-black border-r border-slate-300 px-2.5 py-2.5 text-right font-mono-num">
                      {fmtComma2(summaryTotals.salaryDed)}
                    </td>
                    <td className="sticky bottom-0 z-20 bg-slate-200 border-t-2 border-t-black border-r border-slate-300 px-3 py-2.5 text-right font-mono-num">
                      {fmtComma2(summaryTotals.net)}
                    </td>
                    <td className="no-print sticky bottom-0 z-20 bg-slate-200 border-t-2 border-t-black" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <TablePaginationBar
            totalItems={summaryPagination.totalItems}
            page={summaryPagination.page}
            pageSize={summaryPagination.pageSize}
            onPageChange={summaryPagination.setPage}
            onPageSizeChange={summaryPagination.setPageSize}
            className="mt-auto rounded-b-lg"
          />
        </div>
      )}
    </div>
  );
};
