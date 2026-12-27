import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plus,
  Printer,
  Search,
  Stethoscope,
  Trash2,
  X,
} from 'lucide-react';
import { Member, MonthlySalesRecord } from '../types/depot';
import { emitActivitySms } from '../utils/adminPermission';
import { currentYearMonth, formatDisplayMonth } from '../utils/depotCalculators';
import {
  ParsedHonorariumSheetMeta,
  parseDoctorHonorariumFile,
} from '../utils/doctorHonorariumParser';
import { TablePaginationBar, useTablePagination } from './TablePaginationBar';

export interface DoctorHonorariumEntry {
  id: string;
  yearMonth: string; // YYYY-MM
  depot: string;
  area: string;
  doctorName: string;
  doctorId: string;
  degree: string;
  accountNumber: string;
  routingNo: string;
  branchBankName: string;
  amount: number;
  mpoGroupTotal: number;
  mpoSales: number;
  mpoName: string;
  chamberAddress: string;
  mobileNo: string;
  products: string;
  status: string; // e.g. 'Old' | 'New'
  proposalSheet: string; // e.g. 'OK' | ''
  remarks: string;
  createdAtMs: number;
}

export interface DepotHonorariumMeta {
  area: string;
  srAmCount: string;
  srAmName: string;
  srRsmName: string;
  regionLabel: string;
  nbNote: string;
}

export const DOCTORS_HONORARIUM_STORAGE_KEY = 'rangpur_depot_doctors_honorarium_v1';
export const DOCTORS_HONORARIUM_META_KEY = 'rangpur_depot_doctors_honorarium_meta_v1';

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

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function formatNum(n: number): string {
  if (!Number.isFinite(n) || n === 0) return '';
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function formatMonthQuote(ym: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!m) return formatDisplayMonth(ym);
  const idx = Number.parseInt(m[2], 10) - 1;
  const mon = SHORT_MONTHS[idx] || m[2];
  return `${mon}'${m[1].slice(2)}`;
}

function formatDepotLabel(depot: string): string {
  const clean = (depot || 'Rangpur').trim();
  return /depot$/i.test(clean) ? clean : `${clean} Depot`;
}

function metaStorageKey(yearMonth: string, depot: string): string {
  return `${yearMonth}__${(depot || 'Rangpur').trim().toLowerCase()}`;
}

function normalizeRecord(raw: Record<string, unknown>, fallbackMonth: string): DoctorHonorariumEntry {
  const yearMonth =
    typeof raw.yearMonth === 'string' && /^\d{4}-\d{2}$/.test(raw.yearMonth)
      ? raw.yearMonth
      : fallbackMonth;
  const legacyArea = typeof raw.area === 'string' ? raw.area.trim() : '';
  const depotRaw = typeof raw.depot === 'string' && raw.depot.trim() ? raw.depot.trim() : 'Rangpur';
  return {
    id:
      typeof raw.id === 'string' && raw.id
        ? raw.id
        : `dh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    yearMonth,
    depot: depotRaw,
    area: legacyArea,
    doctorName: String(raw.doctorName ?? '').trim(),
    doctorId: String(raw.doctorId ?? '').trim(),
    degree: String(raw.degree ?? raw.specialty ?? '').trim(),
    accountNumber: String(raw.accountNumber ?? '').trim(),
    routingNo: String(raw.routingNo ?? '').trim(),
    branchBankName: String(raw.branchBankName ?? raw.paymentMethod ?? '').trim(),
    amount: round2(Number(raw.amount) || 0),
    mpoGroupTotal: round2(Number(raw.mpoGroupTotal) || 0),
    mpoSales: round2(Number(raw.mpoSales) || 0),
    mpoName: String(raw.mpoName ?? '').trim(),
    chamberAddress: String(raw.chamberAddress ?? raw.chamber ?? '').trim(),
    mobileNo: String(raw.mobileNo ?? '').trim(),
    products: String(raw.products ?? '').trim(),
    status: String(raw.status ?? 'Old').trim() || 'Old',
    proposalSheet: String(raw.proposalSheet ?? '').trim(),
    remarks: String(raw.remarks ?? raw.note ?? '').trim(),
    createdAtMs: Number(raw.createdAtMs) || Date.now(),
  };
}

function readRecords(): DoctorHonorariumEntry[] {
  try {
    const raw = window.localStorage.getItem(DOCTORS_HONORARIUM_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const fallback = currentYearMonth();
    return parsed
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((x) => normalizeRecord(x, fallback));
  } catch {
    return [];
  }
}

function writeRecords(items: DoctorHonorariumEntry[]): void {
  try {
    window.localStorage.setItem(DOCTORS_HONORARIUM_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

function readMetas(): Record<string, DepotHonorariumMeta> {
  try {
    const raw = window.localStorage.getItem(DOCTORS_HONORARIUM_META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, DepotHonorariumMeta>) : {};
  } catch {
    return {};
  }
}

function writeMetas(metas: Record<string, DepotHonorariumMeta>): void {
  try {
    window.localStorage.setItem(DOCTORS_HONORARIUM_META_KEY, JSON.stringify(metas));
  } catch {
    // ignore storage quota errors
  }
}

function shiftYearMonth(ym: string, delta: number): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!m) return currentYearMonth();
  const d = new Date(Number(m[1]), Number(m[2]) - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function escapeCsvCell(v: string | number): string {
  const s = String(v ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

interface MpoGroupRow {
  entry: DoctorHonorariumEntry;
  sl: number;
  isFirstInGroup: boolean;
  groupRowSpan: number;
  groupTotal: number;
  groupSales: number;
  groupMpoName: string;
}

function normalizePersonName(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\b(mr|mrs|ms|md|mst|dr|sree|sri|sk|eng|prof)\.?\s*/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeCodeKey(raw: string): string {
  return String(raw || '').toLowerCase().replace(/[^a-z0-9]+/g, '').trim();
}

type LastMonthTpSalesResolver = (mpoName: string) => number;

function buildLastMonthTpSalesResolver(
  monthlySales: MonthlySalesRecord[],
  members: Member[],
  prevMonth: string
): LastMonthTpSalesResolver {
  const byExactName = new Map<string, number>();
  const byLooseName = new Map<string, number>();
  const byCode = new Map<string, number>();

  for (const rec of monthlySales) {
    if (rec.yearMonth !== prevMonth) continue;
    const tp = round2(Math.max(0, Number(rec.tpSales) || 0));
    if (tp <= 0) continue;

    const exact = String(rec.name || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (exact) byExactName.set(exact, round2((byExactName.get(exact) || 0) + tp));

    const loose = normalizePersonName(rec.name || '');
    if (loose) byLooseName.set(loose, round2((byLooseName.get(loose) || 0) + tp));

    const code = normalizeCodeKey(rec.code || '');
    if (code) byCode.set(code, round2((byCode.get(code) || 0) + tp));
  }

  const memberCodeByLooseName = new Map<string, string>();
  const memberCodeByExactName = new Map<string, string>();
  for (const m of members) {
    const code = normalizeCodeKey(m.code || '');
    if (!code) continue;
    const exact = String(m.name || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (exact) memberCodeByExactName.set(exact, code);
    const loose = normalizePersonName(m.name || '');
    if (loose) memberCodeByLooseName.set(loose, code);
  }

  return (mpoName: string): number => {
    const raw = String(mpoName || '').trim();
    if (!raw) return 0;

    const exact = raw.toLowerCase().replace(/\s+/g, ' ');
    if (byExactName.has(exact)) return byExactName.get(exact)!;

    const loose = normalizePersonName(raw);
    if (loose && byLooseName.has(loose)) return byLooseName.get(loose)!;

    const directCode = normalizeCodeKey(raw);
    if (directCode && byCode.has(directCode)) return byCode.get(directCode)!;

    const memberCode =
      memberCodeByExactName.get(exact) || (loose ? memberCodeByLooseName.get(loose) : undefined);
    if (memberCode && byCode.has(memberCode)) return byCode.get(memberCode)!;

    return 0;
  };
}

function buildMpoGroupedRows(
  entries: DoctorHonorariumEntry[],
  slOffset = 0,
  resolveLastMonthTpSales?: LastMonthTpSalesResolver
): {
  rows: MpoGroupRow[];
  depotTotal: number;
  depotSales: number;
} {
  // Keep consecutive MPOs together while preserving upload/creation order
  const groupOrder: string[] = [];
  const groupMap = new Map<string, DoctorHonorariumEntry[]>();

  for (const e of entries) {
    const key = (e.mpoName || '__UNASSIGNED__').trim().toLowerCase();
    if (!groupMap.has(key)) {
      groupMap.set(key, []);
      groupOrder.push(key);
    }
    groupMap.get(key)!.push(e);
  }

  const rows: MpoGroupRow[] = [];
  let sl = slOffset;
  let depotTotal = 0;
  let depotSales = 0;

  for (const key of groupOrder) {
    const list = groupMap.get(key)!;
    const sumAmount = round2(list.reduce((acc, item) => acc + (Number(item.amount) || 0), 0));
    const explicitTotal = list.find((item) => item.mpoGroupTotal > 0)?.mpoGroupTotal || 0;
    const groupTotal = sumAmount > 0 ? sumAmount : explicitTotal;
    const groupMpoName = list[0]?.mpoName || '';
    const lastMonthTp = resolveLastMonthTpSales ? resolveLastMonthTpSales(groupMpoName) : 0;
    const fallbackRowSales = list.find((item) => item.mpoSales > 0)?.mpoSales || 0;
    const groupSales = lastMonthTp > 0 ? lastMonthTp : fallbackRowSales;

    depotTotal = round2(depotTotal + groupTotal);
    depotSales = round2(depotSales + groupSales);

    list.forEach((entry, idx) => {
      sl += 1;
      rows.push({
        entry,
        sl,
        isFirstInGroup: idx === 0,
        groupRowSpan: list.length,
        groupTotal,
        groupSales,
        groupMpoName,
      });
    });
  }

  return { rows, depotTotal, depotSales };
}

interface DoctorsHonorariumPanelProps {
  members: Member[];
  monthlySales?: MonthlySalesRecord[];
  defaultMonth: string;
}

interface HonorariumFormState {
  depot: string;
  area: string;
  doctorName: string;
  doctorId: string;
  degree: string;
  accountNumber: string;
  routingNo: string;
  branchBankName: string;
  amount: string;
  mpoSales: string;
  mpoName: string;
  chamberAddress: string;
  mobileNo: string;
  products: string;
  status: string;
  proposalSheet: string;
  remarks: string;
}

const EMPTY_FORM = (depot: string, area: string): HonorariumFormState => ({
  depot,
  area,
  doctorName: '',
  doctorId: '',
  degree: '',
  accountNumber: '',
  routingNo: '',
  branchBankName: 'Cheque',
  amount: '',
  mpoSales: '',
  mpoName: '',
  chamberAddress: '',
  mobileNo: '',
  products: '',
  status: 'Old',
  proposalSheet: 'OK',
  remarks: '',
});

function getEntryArea(rec: Pick<DoctorHonorariumEntry, 'area' | 'depot'>): string {
  return (rec.area || rec.depot || 'Rangpur').trim();
}

const EMPTY_META = (depot: string, area = ''): DepotHonorariumMeta => ({
  area,
  srAmCount: '',
  srAmName: 'Vacant',
  srRsmName: '',
  regionLabel: `${(depot || 'Rangpur').toUpperCase()} REGION`,
  nbNote: '',
});

interface AreaSheetCardProps {
  area: string;
  depot: string;
  yearMonth: string;
  prevMonth: string;
  entries: DoctorHonorariumEntry[];
  meta: DepotHonorariumMeta;
  resolveLastMonthTpSales: LastMonthTpSalesResolver;
  onEditEntry: (entry: DoctorHonorariumEntry) => void;
  onDeleteEntry: (id: string, name: string) => void;
  onEditMeta: (area: string, depot: string) => void;
  onUpdateNbNote: (area: string, depot: string, note: string) => void;
  onAddDoctorForArea: (depot: string, area: string) => void;
  onTriggerUpload: (kind: 'excel' | 'picture', depot: string, area: string) => void;
}

const AreaSheetCard: React.FC<AreaSheetCardProps> = ({
  area,
  depot,
  yearMonth,
  prevMonth,
  entries,
  meta,
  resolveLastMonthTpSales,
  onEditEntry,
  onDeleteEntry,
  onEditMeta,
  onUpdateNbNote,
  onAddDoctorForArea,
  onTriggerUpload,
}) => {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Full area summary (across all rows of this area in this month)
  const fullSummary = useMemo(
    () => buildMpoGroupedRows(entries, 0, resolveLastMonthTpSales),
    [entries, resolveLastMonthTpSales]
  );

  // Paginate by flat ordered rows (grouped by MPO first so groups stay adjacent)
  const orderedEntries = useMemo(() => fullSummary.rows.map((r) => r.entry), [fullSummary.rows]);
  const pagination = useTablePagination(orderedEntries, 50);

  const pageGrouped = useMemo(
    () =>
      buildMpoGroupedRows(pagination.paginatedItems, pagination.startIndex, resolveLastMonthTpSales),
    [pagination.paginatedItems, pagination.startIndex, resolveLastMonthTpSales]
  );

  const effectiveArea = meta.area || area || entries.find((e) => e.area)?.area || '';
  const areaFooterLabel = (effectiveArea || depot).toUpperCase();
  const regionFooterLabel = (meta.regionLabel || `${depot} REGION`).toUpperCase();

  return (
    <section className="w-full flex flex-col h-[calc(100dvh-138px)] min-h-[420px] print:h-auto print:min-h-0 print:overflow-visible rounded-lg border border-slate-300 bg-white overflow-hidden shadow-xs">
      {/* Frozen Centered Banner Header matching screenshot */}
      <div className="shrink-0 relative border-b border-slate-800 bg-white px-4 py-2.5 text-center z-20">
        <div className="no-print absolute right-2.5 top-2.5 flex items-center gap-1">
          <button
            type="button"
            onClick={() => onTriggerUpload('excel', depot, effectiveArea)}
            title={`Upload Excel for ${effectiveArea || depot}`}
            aria-label={`Upload Excel for ${effectiveArea || depot}`}
            className="inline-flex h-7 w-7 items-center justify-center rounded border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onTriggerUpload('picture', depot, effectiveArea)}
            title={`Upload Picture for ${effectiveArea || depot}`}
            aria-label={`Upload Picture for ${effectiveArea || depot}`}
            className="inline-flex h-7 w-7 items-center justify-center rounded border border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100 cursor-pointer"
          >
            <ImageIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onAddDoctorForArea(depot, effectiveArea)}
            title={`Add Doctor to ${effectiveArea || depot}`}
            aria-label={`Add Doctor to ${effectiveArea || depot}`}
            className="inline-flex h-7 w-7 items-center justify-center rounded border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onEditMeta(area, depot)}
            title={`Edit ${effectiveArea || depot} header & Sr.AM / Sr.RSM`}
            aria-label={`Edit ${effectiveArea || depot} header`}
            className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        </div>

        <h3 className="text-sm sm:text-base font-extrabold tracking-wide text-black leading-tight">
          ALBION LABORATORIES LIMITED
        </h3>
        <p className="text-[11px] font-bold text-black leading-tight">Rx BRAND</p>
        <p className="text-[11px] font-bold text-black leading-tight">{formatDepotLabel(depot)}</p>
        <p className="text-[11px] sm:text-xs font-bold text-black leading-tight">
          Doctor&apos;s honorarium Proposal List Month Of {formatMonthQuote(yearMonth)}
        </p>
        <p className="text-[11px] font-bold text-black leading-tight">
          Area: {effectiveArea || '-'}
        </p>
      </div>

      {/* Exact 17-Column Bordered Excel Table with Frozen Column Headers */}
      <div className="flex-1 min-h-0 overflow-auto print:overflow-visible">
        <table className="table-auto w-max min-w-full border-separate border-spacing-0 text-[11px] text-black">
          <thead className="sticky top-0 z-20 bg-slate-50">
            <tr className="bg-slate-50 font-bold text-center">
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-800 px-2 py-1.5 whitespace-nowrap">
                SL
              </th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-800 px-2 py-1.5 whitespace-nowrap">
                Name Of Doctor
              </th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-800 px-2 py-1.5 whitespace-nowrap">
                Doctor ID
              </th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-800 px-2 py-1.5 whitespace-nowrap">
                Degree
              </th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-800 px-2 py-1.5 whitespace-nowrap">
                Account Number
              </th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-800 px-2 py-1.5 whitespace-nowrap">
                Routing No.
              </th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-800 px-2 py-1.5 whitespace-nowrap">
                Branch Name &amp; Bank Name
              </th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-800 px-2 py-1.5 whitespace-nowrap">
                Amount
              </th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-800 px-2 py-1.5 whitespace-nowrap">
                Total
              </th>
              <th
                title={`Last month TP Sales (${formatMonthQuote(prevMonth)})`}
                className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-800 px-2 py-1.5 whitespace-nowrap"
              >
                Sales
              </th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-800 px-2 py-1.5 whitespace-nowrap">
                MPO
              </th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-800 px-2 py-1.5 whitespace-nowrap">
                Chambar &amp; Address
              </th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-800 px-2 py-1.5 whitespace-nowrap">
                Mobile No.
              </th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-800 px-2 py-1.5 whitespace-nowrap">
                Products
              </th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-800 px-2 py-1.5 whitespace-nowrap">
                Status
              </th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-800 px-2 py-1.5 whitespace-nowrap">
                Proposal Sheet
              </th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-800 px-2 py-1.5 whitespace-nowrap">
                Remarks
              </th>
              <th className="no-print sticky top-0 z-20 bg-slate-50 border-b border-slate-800 px-2 py-1.5 whitespace-nowrap">
                Action
              </th>
            </tr>
          </thead>

          <tbody>
            {pageGrouped.rows.map((row) => {
              const { entry } = row;
              return (
                <tr key={entry.id} className="hover:bg-sky-50/40">
                  <td className="border-b border-r border-slate-800 px-1.5 py-1 text-center font-mono-num">
                    {row.sl}
                  </td>
                  <td className="border-b border-r border-slate-800 px-2 py-1 whitespace-nowrap">
                    {entry.doctorName}
                  </td>
                  <td className="border-b border-r border-slate-800 px-1.5 py-1 text-center font-mono-num whitespace-nowrap">
                    {entry.doctorId}
                  </td>
                  <td className="border-b border-r border-slate-800 px-1.5 py-1 text-center whitespace-nowrap">
                    {entry.degree}
                  </td>
                  <td className="border-b border-r border-slate-800 px-1.5 py-1 text-center font-mono-num whitespace-nowrap">
                    {entry.accountNumber}
                  </td>
                  <td className="border-b border-r border-slate-800 px-1.5 py-1 text-center font-mono-num whitespace-nowrap">
                    {entry.routingNo}
                  </td>
                  <td className="border-b border-r border-slate-800 px-2 py-1 font-bold whitespace-nowrap">
                    {entry.branchBankName}
                  </td>
                  <td className="border-b border-r border-slate-800 px-2 py-1 text-center font-mono-num whitespace-nowrap">
                    {formatNum(entry.amount)}
                  </td>

                  {row.isFirstInGroup && (
                    <>
                      <td
                        rowSpan={row.groupRowSpan}
                        className="border-b border-r border-slate-800 px-2 py-1 text-center align-middle font-mono-num bg-white whitespace-nowrap"
                      >
                        {formatNum(row.groupTotal)}
                      </td>
                      <td
                        rowSpan={row.groupRowSpan}
                        className="border-b border-r border-slate-800 px-2 py-1 text-center align-middle font-mono-num bg-white whitespace-nowrap"
                      >
                        {formatNum(row.groupSales)}
                      </td>
                      <td
                        rowSpan={row.groupRowSpan}
                        className="border-b border-r border-slate-800 px-2 py-1 text-center align-middle font-bold bg-white whitespace-nowrap"
                      >
                        {row.groupMpoName}
                      </td>
                    </>
                  )}

                  <td className="border-b border-r border-slate-800 px-2 py-1 whitespace-nowrap">
                    {entry.chamberAddress}
                  </td>
                  <td className="border-b border-r border-slate-800 px-2 py-1 text-center font-mono-num whitespace-nowrap">
                    {entry.mobileNo}
                  </td>
                  <td className="border-b border-r border-slate-800 px-2 py-1 whitespace-nowrap">
                    {entry.products}
                  </td>
                  <td className="border-b border-r border-slate-800 px-1.5 py-1 text-center whitespace-nowrap">
                    {entry.status}
                  </td>
                  <td className="border-b border-r border-slate-800 px-1.5 py-1 text-center whitespace-nowrap">
                    {entry.proposalSheet}
                  </td>
                  <td className="border-b border-r border-slate-800 px-2 py-1 whitespace-nowrap">
                    {entry.remarks}
                  </td>
                  <td className="no-print border-b border-slate-800 px-1 py-0.5 text-center whitespace-nowrap">
                    {confirmDeleteId === entry.id ? (
                      <div className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteEntry(entry.id, entry.doctorName);
                            setConfirmDeleteId(null);
                          }}
                          className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded border border-slate-300 bg-white px-1 py-0.5 text-[10px] font-semibold text-black cursor-pointer"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => onEditEntry(entry)}
                          title="Edit"
                          aria-label={`Edit ${entry.doctorName}`}
                          className="rounded p-1 text-slate-600 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(entry.id)}
                          title="Delete"
                          aria-label={`Delete ${entry.doctorName}`}
                          className="rounded p-1 text-slate-600 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}

            {/* Sr.AM Summary Row (exact match to screenshot) */}
            <tr className="bg-white font-semibold italic">
              <td className="border-b border-r border-slate-800 px-1.5 py-1 text-center not-italic font-mono-num">
                {meta.srAmCount || ''}
              </td>
              <td className="border-b border-r border-slate-800 px-2 py-1 whitespace-nowrap">
                {meta.srAmName || 'Vacant'}
              </td>
              <td className="border-b border-r border-slate-800 px-1.5 py-1" />
              <td className="border-b border-r border-slate-800 px-1.5 py-1 text-center font-bold">
                Sr.AM
              </td>
              <td className="border-b border-r border-slate-800 px-1.5 py-1" />
              <td className="border-b border-r border-slate-800 px-1.5 py-1" />
              <td className="border-b border-r border-slate-800 px-2 py-1" />
              <td className="border-b border-r border-slate-800 px-2 py-1" />
              <td className="border-b border-r border-slate-800 px-2 py-1 text-center font-bold font-mono-num whitespace-nowrap">
                {formatNum(fullSummary.depotTotal)}
              </td>
              <td className="border-b border-r border-slate-800 px-2 py-1 text-center font-bold font-mono-num whitespace-nowrap">
                {formatNum(fullSummary.depotSales)}
              </td>
              <td className="border-b border-r border-slate-800 px-2 py-1" />
              <td className="border-b border-r border-slate-800 px-2 py-1 text-center not-italic font-bold whitespace-nowrap">
                {areaFooterLabel}
              </td>
              <td className="border-b border-r border-slate-800 px-2 py-1" />
              <td className="border-b border-r border-slate-800 px-2 py-1" />
              <td className="border-b border-r border-slate-800 px-1.5 py-1" />
              <td className="border-b border-r border-slate-800 px-1.5 py-1" />
              <td className="border-b border-r border-slate-800 px-2 py-1" />
              <td className="no-print border-b border-slate-800 px-1 py-1" />
            </tr>

            {/* Sr.RSM Summary Row (exact match to screenshot) */}
            <tr className="bg-white font-bold">
              <td className="border-b border-r border-slate-800 px-1.5 py-1" />
              <td className="border-b border-r border-slate-800 px-2 py-1 font-normal whitespace-nowrap">
                {meta.srRsmName || ''}
              </td>
              <td className="border-b border-r border-slate-800 px-1.5 py-1" />
              <td className="border-b border-r border-slate-800 px-1.5 py-1 text-center whitespace-nowrap">
                Sr.RSM
              </td>
              <td className="border-b border-r border-slate-800 px-1.5 py-1" />
              <td className="border-b border-r border-slate-800 px-1.5 py-1" />
              <td className="border-b border-r border-slate-800 px-2 py-1" />
              <td className="border-b border-r border-slate-800 px-2 py-1" />
              <td className="border-b border-r border-slate-800 px-2 py-1 text-center font-mono-num whitespace-nowrap">
                {formatNum(fullSummary.depotTotal)}
              </td>
              <td className="border-b border-r border-slate-800 px-2 py-1 text-center font-mono-num whitespace-nowrap">
                {formatNum(fullSummary.depotSales)}
              </td>
              <td className="border-b border-r border-slate-800 px-2 py-1" />
              <td className="border-b border-r border-slate-800 px-2 py-1 text-center whitespace-nowrap">
                {regionFooterLabel}
              </td>
              <td className="border-b border-r border-slate-800 px-2 py-1" />
              <td className="border-b border-r border-slate-800 px-2 py-1" />
              <td className="border-b border-r border-slate-800 px-1.5 py-1" />
              <td className="border-b border-r border-slate-800 px-1.5 py-1" />
              <td className="border-b border-r border-slate-800 px-2 py-1" />
              <td className="no-print border-b border-slate-800 px-1 py-1" />
            </tr>
          </tbody>
        </table>

        {/* N:B Note Row matching screenshot */}
        <div className="flex items-center gap-2 border-t border-slate-200 bg-white px-2.5 py-2">
          <span className="text-xs font-extrabold text-rose-700 whitespace-nowrap">N:B</span>
          <input
            type="text"
            value={meta.nbNote}
            onChange={(e) => onUpdateNbNote(area, depot, e.target.value)}
            placeholder="Write note here..."
            aria-label={`N:B note for ${effectiveArea || depot}`}
            className="w-full max-w-md border border-slate-800 bg-white px-2 py-0.5 text-xs text-black focus:border-blue-600 focus:outline-none"
          />
        </div>
      </div>

      <TablePaginationBar
        totalItems={pagination.totalItems}
        page={pagination.page}
        pageSize={pagination.pageSize}
        onPageChange={pagination.setPage}
        onPageSizeChange={pagination.setPageSize}
        className="mt-auto"
      />
    </section>
  );
};

export const DoctorsHonorariumPanel: React.FC<DoctorsHonorariumPanelProps> = ({
  members,
  monthlySales = [],
  defaultMonth,
}) => {
  const [activeMonth, setActiveMonth] = useState<string>(defaultMonth || currentYearMonth());
  const prevMonth = useMemo(() => shiftYearMonth(activeMonth, -1), [activeMonth]);
  const resolveLastMonthTpSales = useMemo(
    () => buildLastMonthTpSalesResolver(monthlySales, members, prevMonth),
    [monthlySales, members, prevMonth]
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [areaFilter, setAreaFilter] = useState<string>('ALL');
  const [records, setRecords] = useState<DoctorHonorariumEntry[]>(() => readRecords());
  const [metas, setMetas] = useState<Record<string, DepotHonorariumMeta>>(() => readMetas());

  // Upload state
  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const pictureInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetDepotRef = useRef<string>('');
  const uploadTargetAreaRef = useRef<string>('');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{
    tone: 'info' | 'success' | 'error';
    message: string;
  } | null>(null);

  // Add / Edit Doctor modal
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [form, setForm] = useState<HonorariumFormState>(() => EMPTY_FORM('Rangpur', ''));
  const [formError, setFormError] = useState('');

  // Area Header/Summary modal
  const [editingMetaTarget, setEditingMetaTarget] = useState<{ area: string; depot: string } | null>(
    null
  );
  const [metaForm, setMetaForm] = useState<DepotHonorariumMeta>(() => EMPTY_META('Rangpur'));

  useEffect(() => {
    writeRecords(records);
  }, [records]);

  useEffect(() => {
    writeMetas(metas);
  }, [metas]);

  const activeMembers = useMemo(
    () =>
      [...members]
        .filter((m) => m.active !== false && m.isActive !== false)
        .sort((a, b) => (a.name || '').localeCompare(b.name || '')),
    [members]
  );

  const memberAreas = useMemo(() => {
    const set = new Set<string>();
    for (const m of members) {
      const a = (m.area || '').trim();
      if (a) set.add(a);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [members]);

  const monthRecords = useMemo(
    () => records.filter((r) => r.yearMonth === activeMonth),
    [records, activeMonth]
  );

  const availableDepots = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of monthRecords) {
      const d = (r.depot || 'Rangpur').trim();
      const key = d.toLowerCase();
      if (!map.has(key)) map.set(key, d);
    }
    for (const m of members) {
      const d = (m.depot || '').trim();
      const key = d.toLowerCase();
      if (d && !map.has(key)) map.set(key, d);
    }
    if (map.size === 0) map.set('rangpur', 'Rangpur');
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [monthRecords, members]);

  const availableAreas = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of monthRecords) {
      const a = getEntryArea(r);
      const key = a.toLowerCase();
      if (!map.has(key)) map.set(key, a);
    }
    for (const a of memberAreas) {
      const key = a.toLowerCase();
      if (!map.has(key)) map.set(key, a);
    }
    if (map.size === 0) map.set('rangpur', 'Rangpur');
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [monthRecords, memberAreas]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return monthRecords.filter((rec) => {
      if (areaFilter !== 'ALL' && getEntryArea(rec).toLowerCase() !== areaFilter.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      return (
        rec.depot.toLowerCase().includes(q) ||
        rec.area.toLowerCase().includes(q) ||
        rec.doctorName.toLowerCase().includes(q) ||
        rec.doctorId.toLowerCase().includes(q) ||
        rec.degree.toLowerCase().includes(q) ||
        rec.mpoName.toLowerCase().includes(q) ||
        rec.chamberAddress.toLowerCase().includes(q) ||
        rec.mobileNo.toLowerCase().includes(q) ||
        rec.products.toLowerCase().includes(q) ||
        rec.branchBankName.toLowerCase().includes(q) ||
        rec.accountNumber.toLowerCase().includes(q)
      );
    });
  }, [monthRecords, areaFilter, searchQuery]);

  // Group filtered records area-wise
  const areaGroups = useMemo(() => {
    const map = new Map<
      string,
      { area: string; depot: string; entries: DoctorHonorariumEntry[] }
    >();
    for (const rec of filteredRecords) {
      const a = getEntryArea(rec);
      const key = a.toLowerCase();
      if (!map.has(key)) {
        map.set(key, { area: a, depot: (rec.depot || 'Rangpur').trim(), entries: [] });
      }
      map.get(key)!.entries.push(rec);
    }
    return Array.from(map.values()).sort((a, b) => a.area.localeCompare(b.area));
  }, [filteredRecords]);

  const getAreaMeta = (area: string, fallbackDepot: string): DepotHonorariumMeta => {
    const areaKey = metaStorageKey(activeMonth, area);
    if (metas[areaKey]) return metas[areaKey];
    const depotKey = metaStorageKey(activeMonth, fallbackDepot);
    if (metas[depotKey]) return { ...metas[depotKey], area: metas[depotKey].area || area };
    return EMPTY_META(fallbackDepot, area);
  };

  const mergeSheetMeta = (
    ym: string,
    areaOrDepot: string,
    fallbackDepot: string,
    incoming: ParsedHonorariumSheetMeta
  ): void => {
    const key = metaStorageKey(ym, areaOrDepot);
    setMetas((prev) => {
      const existing = prev[key] || EMPTY_META(fallbackDepot, incoming.area || areaOrDepot);
      return {
        ...prev,
        [key]: {
          area: incoming.area || existing.area,
          srAmCount: incoming.srAmCount || existing.srAmCount,
          srAmName: incoming.srAmName || existing.srAmName,
          srRsmName: incoming.srRsmName || existing.srRsmName,
          regionLabel: incoming.regionLabel || existing.regionLabel,
          nbNote: incoming.nbNote || existing.nbNote,
        },
      };
    });
  };

  const triggerUpload = (kind: 'excel' | 'picture', targetDepot?: string, targetArea?: string) => {
    uploadTargetDepotRef.current = targetDepot || availableDepots[0] || 'Rangpur';
    uploadTargetAreaRef.current = targetArea || (areaFilter !== 'ALL' ? areaFilter : '');
    if (kind === 'excel') excelInputRef.current?.click();
    else pictureInputRef.current?.click();
  };

  const handleFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'excel' | 'picture'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const fallbackDepot = uploadTargetDepotRef.current || availableDepots[0] || 'Rangpur';
    const fallbackArea = uploadTargetAreaRef.current || (areaFilter !== 'ALL' ? areaFilter : '');

    setIsUploading(true);
    setUploadStatus({
      tone: 'info',
      message:
        kind === 'picture'
          ? `Reading picture "${file.name}" (OCR)...`
          : `Reading spreadsheet "${file.name}"...`,
    });

    try {
      const parsed = await parseDoctorHonorariumFile(file, fallbackDepot, activeMonth);
      if (parsed.rows.length === 0) {
        setUploadStatus({
          tone: 'error',
          message: `No doctor rows detected in "${file.name}". Check column headers or try a clearer file.`,
        });
        return;
      }

      const targetMonth = parsed.meta.yearMonth || activeMonth;
      const now = Date.now();
      const newEntries: DoctorHonorariumEntry[] = parsed.rows.map((r, idx) => ({
        id: `dh_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        yearMonth: targetMonth,
        depot: (r.depot || fallbackDepot || 'Rangpur').trim(),
        area: r.area || parsed.meta.area || fallbackArea || '',
        doctorName: r.doctorName,
        doctorId: r.doctorId,
        degree: r.degree,
        accountNumber: r.accountNumber,
        routingNo: r.routingNo,
        branchBankName: r.branchBankName,
        amount: round2(r.amount),
        mpoGroupTotal: round2(r.mpoGroupTotal),
        mpoSales: round2(r.mpoSales),
        mpoName: r.mpoName,
        chamberAddress: r.chamberAddress,
        mobileNo: r.mobileNo,
        products: r.products,
        status: r.status || 'Old',
        proposalSheet: r.proposalSheet,
        remarks: r.remarks,
        createdAtMs: now + idx,
      }));

      setRecords((prev) => [...prev, ...newEntries]);

      Object.entries(parsed.sheetMetas).forEach(([key, metaVal]) => {
        const dName = metaVal.depot || key || fallbackDepot;
        const aName = metaVal.area || fallbackArea || dName;
        mergeSheetMeta(targetMonth, aName, dName, metaVal);
      });

      if (targetMonth !== activeMonth) setActiveMonth(targetMonth);

      const areasAdded = Array.from(new Set(newEntries.map((r) => getEntryArea(r))));
      setUploadStatus({
        tone: 'success',
        message: `Imported ${newEntries.length} doctor row${newEntries.length === 1 ? '' : 's'} into ${areasAdded.join(', ')} (${formatMonthQuote(targetMonth)}).`,
      });
      emitActivitySms(
        'upload',
        'Honorarium Uploaded',
        `${newEntries.length} doctor rows imported from ${file.name} (${areasAdded.join(', ')})`
      );
    } catch (err) {
      setUploadStatus({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Failed to parse uploaded file.',
      });
    } finally {
      setIsUploading(false);
    }
  };

  const openAddForm = (depot?: string, area?: string) => {
    const initialDepot = depot || availableDepots[0] || 'Rangpur';
    const initialArea = area || (areaFilter !== 'ALL' ? areaFilter : '');
    setEditingId(null);
    setSelectedMemberId('');
    setForm(EMPTY_FORM(initialDepot, initialArea));
    setFormError('');
    setIsFormOpen(true);
  };

  const openEditForm = (rec: DoctorHonorariumEntry) => {
    setEditingId(rec.id);
    setSelectedMemberId('');
    setForm({
      depot: rec.depot || 'Rangpur',
      area: rec.area || '',
      doctorName: rec.doctorName,
      doctorId: rec.doctorId,
      degree: rec.degree,
      accountNumber: rec.accountNumber,
      routingNo: rec.routingNo,
      branchBankName: rec.branchBankName,
      amount: rec.amount ? String(rec.amount) : '',
      mpoSales: rec.mpoSales ? String(rec.mpoSales) : '',
      mpoName: rec.mpoName,
      chamberAddress: rec.chamberAddress,
      mobileNo: rec.mobileNo,
      products: rec.products,
      status: rec.status || 'Old',
      proposalSheet: rec.proposalSheet || '',
      remarks: rec.remarks || '',
    });
    setFormError('');
    setIsFormOpen(true);
  };

  const handleSelectMember = (memberId: string) => {
    setSelectedMemberId(memberId);
    const m = activeMembers.find((item) => item.id === memberId);
    if (!m) return;
    setForm((prev) => ({
      ...prev,
      mpoName: m.name || prev.mpoName,
      depot: m.depot || prev.depot,
      area: m.area || prev.area,
    }));
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    const doctorName = form.doctorName.trim();
    if (!doctorName) {
      setFormError('Please enter the doctor name.');
      return;
    }
    const depot = form.depot.trim() || 'Rangpur';
    const area = form.area.trim();
    const amount = round2(Number.parseFloat(form.amount) || 0);
    const mpoSales = round2(Number.parseFloat(form.mpoSales) || 0);

    const payload: DoctorHonorariumEntry = {
      id: editingId || `dh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      yearMonth: activeMonth,
      depot,
      area,
      doctorName,
      doctorId: form.doctorId.trim(),
      degree: form.degree.trim(),
      accountNumber: form.accountNumber.trim(),
      routingNo: form.routingNo.trim(),
      branchBankName: form.branchBankName.trim(),
      amount,
      mpoGroupTotal: 0,
      mpoSales,
      mpoName: form.mpoName.trim(),
      chamberAddress: form.chamberAddress.trim(),
      mobileNo: form.mobileNo.trim(),
      products: form.products.trim(),
      status: form.status.trim() || 'Old',
      proposalSheet: form.proposalSheet.trim(),
      remarks: form.remarks.trim(),
      createdAtMs: Date.now(),
    };

    if (editingId) {
      setRecords((prev) =>
        prev.map((item) =>
          item.id === editingId ? { ...payload, createdAtMs: item.createdAtMs } : item
        )
      );
      emitActivitySms('edit', 'Honorarium Updated', `${doctorName} (${area || depot})`);
    } else {
      setRecords((prev) => [...prev, payload]);
      emitActivitySms('update', 'Honorarium Added', `${doctorName} (${area || depot})`);
    }

    if (area) {
      mergeSheetMeta(activeMonth, area, depot, { area });
    }

    setIsFormOpen(false);
    setEditingId(null);
    setFormError('');
  };

  const handleDeleteRow = (id: string, name: string) => {
    setRecords((prev) => prev.filter((rec) => rec.id !== id));
    emitActivitySms('delete', 'Honorarium Deleted', `Removed entry for ${name}.`);
  };

  const handleOpenMetaEditor = (area: string, depot: string) => {
    setEditingMetaTarget({ area, depot });
    setMetaForm({ ...getAreaMeta(area, depot) });
  };

  const handleSaveMeta = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMetaTarget) return;
    const key = metaStorageKey(activeMonth, editingMetaTarget.area);
    setMetas((prev) => ({
      ...prev,
      [key]: { ...metaForm },
    }));
    setEditingMetaTarget(null);
  };

  const handleUpdateNbNote = (area: string, depot: string, note: string) => {
    const key = metaStorageKey(activeMonth, area);
    setMetas((prev) => ({
      ...prev,
      [key]: {
        ...(prev[key] || getAreaMeta(area, depot)),
        nbNote: note,
      },
    }));
  };

  const handleExportCsv = () => {
    const headers = [
      'Depot',
      'Area',
      'SL',
      'Name Of Doctor',
      'Doctor ID',
      'Degree',
      'Account Number',
      'Routing No.',
      'Branch Name & Bank Name',
      'Amount',
      'Total',
      'Sales',
      'MPO',
      'Chambar & Address',
      'Mobile No.',
      'Products',
      'Status',
      'Proposal Sheet',
      'Remarks',
    ];
    const csvRows: Array<Array<string | number>> = [];
    for (const group of areaGroups) {
      const grouped = buildMpoGroupedRows(group.entries, 0, resolveLastMonthTpSales);
      const area =
        getAreaMeta(group.area, group.depot).area || group.area || '';
      for (const r of grouped.rows) {
        csvRows.push([
          group.depot,
          area,
          r.sl,
          r.entry.doctorName,
          r.entry.doctorId,
          r.entry.degree,
          r.entry.accountNumber,
          r.entry.routingNo,
          r.entry.branchBankName,
          r.entry.amount,
          r.isFirstInGroup ? r.groupTotal : '',
          r.isFirstInGroup ? r.groupSales : '',
          r.isFirstInGroup ? r.groupMpoName : '',
          r.entry.chamberAddress,
          r.entry.mobileNo,
          r.entry.products,
          r.entry.status,
          r.entry.proposalSheet,
          r.entry.remarks,
        ]);
      }
    }
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...csvRows.map((r) => r.map(escapeCsvCell).join(',')),
    ];
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `doctors-honorarium-${activeMonth}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="w-full flex-1 flex flex-col space-y-3 p-3 sm:p-4">
      {/* Hidden file inputs for Excel & Picture upload */}
      <input
        ref={excelInputRef}
        type="file"
        accept=".xlsx,.xls,.csv,.tsv"
        className="hidden"
        onChange={(e) => handleFileChange(e, 'excel')}
      />
      <input
        ref={pictureInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
        className="hidden"
        onChange={(e) => handleFileChange(e, 'picture')}
      />

      {/* Sticky Toolbar */}
      <div className="no-print sticky top-[48px] z-30 -mx-3 sm:-mx-4 border-b border-slate-200 bg-white px-3 sm:px-4 py-2.5 shadow-xs space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <h2 className="inline-flex items-center gap-1.5 text-base sm:text-lg font-bold text-black whitespace-nowrap">
              <Stethoscope className="h-4 w-4 text-blue-700 shrink-0" />
              <span>Doctors Honorarium</span>
            </h2>

            {/* Month Switcher */}
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setActiveMonth((m) => shiftYearMonth(m, -1))}
                aria-label="Previous month"
                className="px-2 py-1.5 text-black hover:bg-slate-100 rounded-l-lg cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <input
                type="month"
                value={activeMonth}
                onChange={(e) => {
                  if (e.target.value) setActiveMonth(e.target.value);
                }}
                aria-label="Select month"
                className="bg-transparent px-1.5 py-1 text-xs font-semibold text-black outline-none [color-scheme:light]"
              />
              <button
                type="button"
                onClick={() => setActiveMonth((m) => shiftYearMonth(m, 1))}
                aria-label="Next month"
                className="px-2 py-1.5 text-black hover:bg-slate-100 rounded-r-lg cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Area Filter */}
            <select
              aria-label="Filter by area"
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-black min-h-[34px] cursor-pointer"
            >
              <option value="ALL">All Area</option>
              {availableAreas.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>

            <div className="relative flex-1 min-w-[160px] max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search doctor, ID, MPO, products..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-black min-h-[34px] focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Excel Upload Icon Button */}
            <button
              type="button"
              disabled={isUploading}
              onClick={() => triggerUpload('excel')}
              title="Upload Excel (.xlsx, .xls, .csv)"
              aria-label="Upload Excel file"
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 min-h-[34px] disabled:opacity-60 cursor-pointer"
            >
              {isUploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-4 w-4" />
              )}
              <span>Excel</span>
            </button>

            {/* Picture Upload Icon Button */}
            <button
              type="button"
              disabled={isUploading}
              onClick={() => triggerUpload('picture')}
              title="Upload Picture (PNG, JPG, WebP)"
              aria-label="Upload Picture"
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 min-h-[34px] disabled:opacity-60 cursor-pointer"
            >
              <ImageIcon className="h-4 w-4" />
              <span>Picture</span>
            </button>

            <button
              type="button"
              onClick={() => openAddForm()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 min-h-[34px] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Doctor</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-black hover:bg-slate-100 min-h-[34px] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-black hover:bg-slate-100 min-h-[34px] cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print</span>
            </button>
          </div>
        </div>

        {/* Upload Status Notice */}
        {uploadStatus && (
          <div
            className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium ${
              uploadStatus.tone === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : uploadStatus.tone === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : 'border-sky-200 bg-sky-50 text-sky-800'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              {uploadStatus.tone === 'info' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {uploadStatus.message}
            </span>
            <button
              type="button"
              onClick={() => setUploadStatus(null)}
              aria-label="Dismiss message"
              className="rounded p-0.5 hover:bg-black/5 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Area-Wise Full Sheet Cards */}
      {areaGroups.length === 0 ? (
        <section className="w-full flex-1 flex flex-col min-h-[calc(100dvh-140px)] rounded-lg border border-slate-300 bg-white overflow-hidden shadow-xs">
          <div className="border-b border-slate-800 bg-white px-4 py-2.5 text-center">
            <h3 className="text-sm sm:text-base font-extrabold tracking-wide text-black leading-tight">
              ALBION LABORATORIES LIMITED
            </h3>
            <p className="text-[11px] font-bold text-black leading-tight">Rx BRAND</p>
            <p className="text-[11px] font-bold text-black leading-tight">
              {formatDepotLabel(availableDepots[0] || 'Rangpur')}
            </p>
            <p className="text-[11px] sm:text-xs font-bold text-black leading-tight">
              Doctor&apos;s honorarium Proposal List Month Of {formatMonthQuote(activeMonth)}
            </p>
            <p className="text-[11px] font-bold text-black leading-tight">
              Area: {areaFilter !== 'ALL' ? areaFilter : '-'}
            </p>
          </div>
          <div className="flex-1 flex flex-col items-center justify-center px-4 py-12 text-center">
            <p className="text-sm font-medium text-slate-700">
              No doctors honorarium sheet uploaded for {formatMonthQuote(activeMonth)}.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Upload an Excel sheet or Picture to auto-fill area-wise, or add a doctor manually.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => triggerUpload('excel')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>Upload Excel</span>
              </button>
              <button
                type="button"
                onClick={() => triggerUpload('picture')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100 cursor-pointer"
              >
                <ImageIcon className="h-4 w-4" />
                <span>Upload Picture</span>
              </button>
              <button
                type="button"
                onClick={() => openAddForm()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Add Doctor</span>
              </button>
            </div>
          </div>
          <TablePaginationBar
            totalItems={0}
            page={1}
            pageSize={20}
            onPageChange={() => {}}
            onPageSizeChange={() => {}}
            className="mt-auto"
          />
        </section>
      ) : (
        <div className="w-full flex-1 flex flex-col gap-4">
          {areaGroups.map((group) => (
            <AreaSheetCard
              key={group.area.toLowerCase()}
              area={group.area}
              depot={group.depot}
              yearMonth={activeMonth}
              prevMonth={prevMonth}
              entries={group.entries}
              meta={getAreaMeta(group.area, group.depot)}
              resolveLastMonthTpSales={resolveLastMonthTpSales}
              onEditEntry={openEditForm}
              onDeleteEntry={handleDeleteRow}
              onEditMeta={handleOpenMetaEditor}
              onUpdateNbNote={handleUpdateNbNote}
              onAddDoctorForArea={openAddForm}
              onTriggerUpload={triggerUpload}
            />
          ))}
        </div>
      )}

      {/* Add / Edit Doctor Modal */}
      {isFormOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingId ? 'Edit Doctor Entry' : 'Add Doctor Entry'}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3"
        >
          <div className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xl">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200">
              <h3 className="text-base font-bold text-black">
                {editingId ? 'Edit Doctor Entry' : 'Add Doctor Entry'}
              </h3>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                aria-label="Close modal"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="mt-3 space-y-3 text-xs">
              {activeMembers.length > 0 && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Quick Select MPO (optional)
                  </label>
                  <select
                    value={selectedMemberId}
                    onChange={(e) => handleSelectMember(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs text-black cursor-pointer"
                  >
                    <option value="">-- Select member to auto-fill MPO / Depot / Area --</option>
                    {activeMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} {m.depot ? `(${m.depot})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Depot *</label>
                  <input
                    type="text"
                    required
                    list="honorarium-depot-list"
                    value={form.depot}
                    onChange={(e) => setForm((p) => ({ ...p, depot: e.target.value }))}
                    placeholder="e.g. Rangpur"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black"
                  />
                  <datalist id="honorarium-depot-list">
                    {availableDepots.map((d) => (
                      <option key={d} value={d} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Area</label>
                  <input
                    type="text"
                    value={form.area}
                    onChange={(e) => setForm((p) => ({ ...p, area: e.target.value }))}
                    placeholder="e.g. Rangpur-B"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">MPO</label>
                  <input
                    type="text"
                    value={form.mpoName}
                    onChange={(e) => setForm((p) => ({ ...p, mpoName: e.target.value }))}
                    placeholder="MPO Name"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Name Of Doctor *</label>
                  <input
                    type="text"
                    required
                    value={form.doctorName}
                    onChange={(e) => setForm((p) => ({ ...p, doctorName: e.target.value }))}
                    placeholder="Dr. ..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Doctor ID</label>
                  <input
                    type="text"
                    value={form.doctorId}
                    onChange={(e) => setForm((p) => ({ ...p, doctorId: e.target.value }))}
                    placeholder="02565"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono-num text-black"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Degree</label>
                  <input
                    type="text"
                    value={form.degree}
                    onChange={(e) => setForm((p) => ({ ...p, degree: e.target.value }))}
                    placeholder="DMF / PC / LMAF"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Account Number</label>
                  <input
                    type="text"
                    value={form.accountNumber}
                    onChange={(e) => setForm((p) => ({ ...p, accountNumber: e.target.value }))}
                    placeholder="Account No."
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono-num text-black"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Routing No.</label>
                  <input
                    type="text"
                    value={form.routingNo}
                    onChange={(e) => setForm((p) => ({ ...p, routingNo: e.target.value }))}
                    placeholder="Routing No."
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono-num text-black"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Branch Name &amp; Bank Name
                  </label>
                  <input
                    type="text"
                    value={form.branchBankName}
                    onChange={(e) => setForm((p) => ({ ...p, branchBankName: e.target.value }))}
                    placeholder="Cheque / Bank"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Amount</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.amount}
                    onChange={(e) => setForm((p) => ({ ...p, amount: e.target.value }))}
                    placeholder="2000"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono-num text-black"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Last Month TP Sales
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.mpoSales}
                    onChange={(e) => setForm((p) => ({ ...p, mpoSales: e.target.value }))}
                    placeholder="104349"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono-num text-black"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Chambar &amp; Address
                  </label>
                  <input
                    type="text"
                    value={form.chamberAddress}
                    onChange={(e) => setForm((p) => ({ ...p, chamberAddress: e.target.value }))}
                    placeholder="Chamber / Bazar"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Mobile No.</label>
                  <input
                    type="text"
                    value={form.mobileNo}
                    onChange={(e) => setForm((p) => ({ ...p, mobileNo: e.target.value }))}
                    placeholder="017..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono-num text-black"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Products</label>
                <input
                  type="text"
                  value={form.products}
                  onChange={(e) => setForm((p) => ({ ...p, products: e.target.value }))}
                  placeholder="Comma separated products"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black cursor-pointer"
                  >
                    <option value="Old">Old</option>
                    <option value="New">New</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Proposal Sheet</label>
                  <select
                    value={form.proposalSheet}
                    onChange={(e) => setForm((p) => ({ ...p, proposalSheet: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black cursor-pointer"
                  >
                    <option value="OK">OK</option>
                    <option value="">Blank</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Remarks</label>
                  <input
                    type="text"
                    value={form.remarks}
                    onChange={(e) => setForm((p) => ({ ...p, remarks: e.target.value }))}
                    placeholder="Optional"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black"
                  />
                </div>
              </div>

              {formError && (
                <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700">
                  {formError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
                >
                  {editingId ? 'Save Changes' : 'Save Doctor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Area Header & Summary Editor Modal */}
      {editingMetaTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit Area Sheet Header"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xl">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200">
              <h3 className="text-base font-bold text-black">
                {editingMetaTarget.area} — Sheet Header
              </h3>
              <button
                type="button"
                onClick={() => setEditingMetaTarget(null)}
                aria-label="Close modal"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveMeta} className="mt-3 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Area</label>
                <input
                  type="text"
                  value={metaForm.area}
                  onChange={(e) => setMetaForm((p) => ({ ...p, area: e.target.value }))}
                  placeholder="e.g. Rangpur-B"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Sr.AM No.</label>
                  <input
                    type="text"
                    value={metaForm.srAmCount}
                    onChange={(e) => setMetaForm((p) => ({ ...p, srAmCount: e.target.value }))}
                    placeholder="2"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono-num text-black"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Sr.AM Name</label>
                  <input
                    type="text"
                    value={metaForm.srAmName}
                    onChange={(e) => setMetaForm((p) => ({ ...p, srAmName: e.target.value }))}
                    placeholder="Vacant"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Sr.RSM Name</label>
                <input
                  type="text"
                  value={metaForm.srRsmName}
                  onChange={(e) => setMetaForm((p) => ({ ...p, srRsmName: e.target.value }))}
                  placeholder="Sr.RSM Name"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Region Label</label>
                <input
                  type="text"
                  value={metaForm.regionLabel}
                  onChange={(e) => setMetaForm((p) => ({ ...p, regionLabel: e.target.value }))}
                  placeholder="RANGPUR REGION"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">N:B Note</label>
                <input
                  type="text"
                  value={metaForm.nbNote}
                  onChange={(e) => setMetaForm((p) => ({ ...p, nbNote: e.target.value }))}
                  placeholder="Optional note"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingMetaTarget(null)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
                >
                  Save Header
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
