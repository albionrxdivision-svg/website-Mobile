import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, MapPin, Trash2 } from 'lucide-react';
import {
  DepotNetSummary,
  HisabTransaction,
  Member,
  MemberTakaJoma,
  MonthlySalesRecord,
  PortalTab,
  ReportScope,
  SettingsSubPage,
  TakaJomaStatus,
} from '../types/depot';
import {
  buildDepotWiseReport,
  buildScopedMemberSummaries,
  calculateDepotNetSummary,
  formatDisplayDate,
  formatTaka,
  getSalesRecordAmount,
  todayIso,
} from '../utils/depotCalculators';
import { getDepotVisualTheme } from '../utils/depotThemes';
import { TablePaginationBar, useTablePagination } from './TablePaginationBar';

interface OverviewTabProps {
  members: Member[];
  transactions: HisabTransaction[];
  monthlySales: MonthlySalesRecord[];
  submissions: MemberTakaJoma[];
  netSummary: DepotNetSummary;
  selectedMonth: string;
  scope: ReportScope;
  onChangeMonth?: (yearMonth: string) => void;
  onAddMember: (member: Omit<Member, 'id'>) => Promise<void>;
  onUpdateDepositStatus: (id: string, nextStatus: TakaJomaStatus) => Promise<void>;
  onDeleteDeposit: (id: string) => Promise<void>;
  onLoadSampleData: () => void;
  onNavigate: (tab: PortalTab, settingsPage?: SettingsSubPage) => void;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
  members,
  transactions,
  monthlySales,
  submissions,
  netSummary,
  selectedMonth,
  scope,
  onChangeMonth,
  onUpdateDepositStatus,
  onDeleteDeposit,
  onNavigate,
}) => {
  const today = useMemo(() => todayIso(), []);
  const [selectedDepotKey, setSelectedDepotKey] = useState<string>('ALL');
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState<number>(() => {
    const parsed = Number((selectedMonth || today.slice(0, 7)).slice(0, 4));
    return Number.isFinite(parsed) && parsed > 1990 ? parsed : new Date().getFullYear();
  });
  const monthPickerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const parsed = Number((selectedMonth || '').slice(0, 4));
    if (Number.isFinite(parsed) && parsed > 1990) {
      setPickerYear(parsed);
    }
  }, [selectedMonth]);

  useEffect(() => {
    if (!monthPickerOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (monthPickerRef.current && !monthPickerRef.current.contains(e.target as Node)) {
        setMonthPickerOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMonthPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [monthPickerOpen]);

  const monthsWithData = useMemo(() => {
    const set = new Set<string>();
    for (const s of monthlySales) {
      if (s.yearMonth && getSalesRecordAmount(s) > 0) set.add(s.yearMonth);
    }
    for (const d of submissions) {
      if (d.date && d.date.length >= 7 && (d.approvalStatus || 'APPROVED').toUpperCase() !== 'REJECTED') {
        set.add(d.date.slice(0, 7));
      }
    }
    return set;
  }, [monthlySales, submissions]);

  const MONTH_LABELS = [
    'Jan', 'Feb', 'Mar', 'Apr',
    'May', 'Jun', 'Jul', 'Aug',
    'Sep', 'Oct', 'Nov', 'Dec',
  ];

  // Most recent previous month (< selectedMonth) that has sales or deposits
  const previousMonthKey = useMemo(() => {
    if (scope !== 'selected_month' || !selectedMonth) return null;
    const months = new Set<string>();
    for (const s of monthlySales) {
      if (s.yearMonth && s.yearMonth < selectedMonth && getSalesRecordAmount(s) > 0) {
        months.add(s.yearMonth);
      }
    }
    for (const d of submissions) {
      const ym = d.date ? d.date.slice(0, 7) : '';
      if (ym && /^\d{4}-\d{2}$/.test(ym) && ym < selectedMonth) {
        months.add(ym);
      }
    }
    const sorted = Array.from(months).sort((a, b) => b.localeCompare(a));
    return sorted[0] ?? null;
  }, [monthlySales, submissions, selectedMonth, scope]);

  // Previous month's unpaid Dues carried forward (never last month's Monthly Sales or Deposit)
  const prevDuesByDepot = useMemo(() => {
    if (!previousMonthKey || scope !== 'selected_month') {
      return { total: 0, byDepotKey: new Map<string, { dues: number; row: ReturnType<typeof buildDepotWiseReport>[number] }>() };
    }
    const prevSummaries = buildScopedMemberSummaries(
      members,
      monthlySales,
      submissions,
      previousMonthKey,
      'selected_month'
    );
    const prevDepotRows = buildDepotWiseReport(prevSummaries);
    const byDepotKey = new Map<string, { dues: number; row: ReturnType<typeof buildDepotWiseReport>[number] }>();
    for (const row of prevDepotRows) {
      if (row.dues > 0) {
        byDepotKey.set(row.key, { dues: row.dues, row });
      }
    }
    const prevNet = calculateDepotNetSummary(
      members,
      monthlySales,
      submissions,
      previousMonthKey,
      'selected_month'
    );
    return { total: prevNet.totalDues, byDepotKey };
  }, [previousMonthKey, scope, members, monthlySales, submissions]);

  const depotWiseRows = useMemo(() => {
    const PREFERRED_ORDER: Array<{ key: string; label: string }> = [
      { key: 'rangpur', label: 'Rangpur' },
      { key: 'gaibandha', label: 'Gaibandha' },
      { key: 'rajshahi', label: 'Rajshahi' },
      { key: 'dinajpur', label: 'Dinajpur' },
    ];
    const getOrderRank = (key: string, title: string): number => {
      const hay = `${key} ${title}`.toLowerCase();
      const idx = PREFERRED_ORDER.findIndex((p) => hay.includes(p.key));
      return idx >= 0 ? idx : PREFERRED_ORDER.length;
    };

    const scopedSummaries = buildScopedMemberSummaries(
      members,
      monthlySales,
      submissions,
      selectedMonth,
      scope
    );
    const currentRows = buildDepotWiseReport(scopedSummaries);

    let activeRows: ReturnType<typeof buildDepotWiseReport>;
    if (scope !== 'selected_month' || prevDuesByDepot.byDepotKey.size === 0) {
      activeRows = currentRows.filter((row) => row.totalTpPlusVat > 0 || row.approvedJoma > 0);
    } else {
      const seenKeys = new Set<string>();
      const merged = currentRows.map((row) => {
        seenKeys.add(row.key);
        const carriedDues = prevDuesByDepot.byDepotKey.get(row.key)?.dues ?? 0;
        const totalDueBase = carriedDues + row.totalTpPlusVat;
        const dues = Math.max(0, totalDueBase - row.approvedJoma);
        const advance = Math.max(0, row.approvedJoma - totalDueBase);
        const collectionPercent =
          totalDueBase > 0 ? Math.min(100, Math.round((row.approvedJoma / totalDueBase) * 100)) : 0;
        return {
          ...row,
          dues,
          advance,
          collectionPercent,
        };
      });

      // Include depots that still carry unpaid Dues from last month even if this month has 0 sales/deposits
      for (const [key, entry] of prevDuesByDepot.byDepotKey.entries()) {
        if (seenKeys.has(key)) continue;
        merged.push({
          ...entry.row,
          totalTpSales: 0,
          totalTpPlusVat: 0,
          approvedJoma: 0,
          pendingJoma: 0,
          dues: entry.dues,
          advance: 0,
          collectionPercent: 0,
        });
      }

      activeRows = merged.filter(
        (row) => row.totalTpPlusVat > 0 || row.approvedJoma > 0 || row.dues > 0
      );
    }

    if (activeRows.length === 0) return activeRows;

    const existingList = [...activeRows];
    for (const p of PREFERRED_ORDER) {
      const exists = existingList.some((r) => `${r.key} ${r.title}`.toLowerCase().includes(p.key));
      if (!exists) {
        existingList.push({
          key: `DEPOT:${p.key}`,
          title: p.label,
          leaderLabel: 'Depot Consolidated Summary',
          memberCount: 0,
          totalTpSales: 0,
          totalTpPlusVat: 0,
          approvedJoma: 0,
          pendingJoma: 0,
          dues: 0,
          advance: 0,
          collectionPercent: 0,
          members: [],
        });
      }
    }

    return existingList.sort((a, b) => {
      const rankA = getOrderRank(a.key, a.title);
      const rankB = getOrderRank(b.key, b.title);
      if (rankA !== rankB) return rankA - rankB;
      return a.title.localeCompare(b.title);
    });
  }, [members, monthlySales, submissions, selectedMonth, scope, prevDuesByDepot]);

  const activeDepotIndex = useMemo(() => {
    if (selectedDepotKey === 'ALL') return -1;
    return depotWiseRows.findIndex((r) => r.key === selectedDepotKey);
  }, [depotWiseRows, selectedDepotKey]);

  const activeDepotRow = activeDepotIndex >= 0 ? depotWiseRows[activeDepotIndex] : null;
  const activeDepotTheme =
    activeDepotRow && activeDepotIndex >= 0
      ? getDepotVisualTheme(activeDepotRow.key, activeDepotIndex)
      : null;

  const periodBadgeLabel = useMemo(() => {
    if (scope !== 'selected_month') return 'All Time';
    const match = /^(\d{4})-(\d{2})$/.exec(selectedMonth || '');
    if (!match) return selectedMonth;
    const d = new Date(Number(match[1]), Number(match[2]) - 1, 1);
    if (Number.isNaN(d.getTime())) return selectedMonth;
    return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }, [selectedMonth, scope]);

  const topSummary = useMemo(() => {
    if (activeDepotRow) {
      return {
        label: activeDepotRow.title,
        monthlySales: activeDepotRow.totalTpPlusVat,
        deposit: activeDepotRow.approvedJoma,
        dues: activeDepotRow.dues,
      };
    }
    const totalDues =
      scope === 'selected_month'
        ? Math.max(0, prevDuesByDepot.total + netSummary.totalSales - netSummary.totalDeposits)
        : netSummary.totalDues;
    return {
      label: 'All Depots / Zones',
      monthlySales: netSummary.totalSales,
      deposit: netSummary.totalDeposits,
      dues: totalDues,
    };
  }, [activeDepotRow, netSummary, prevDuesByDepot, scope]);

  const todayStats = useMemo(() => {
    const todayTx = transactions.filter((t) => t.date === today);
    const todayIncome = todayTx
      .filter((t) => (t.type || 'income') === 'income')
      .reduce((acc, t) => acc + Math.max(0, Number(t.amount) || 0), 0);
    const todayApprovedEntries = submissions.filter(
      (d) =>
        d.date === today &&
        (d.approvalStatus || 'APPROVED').toUpperCase() === 'APPROVED'
    );
    const todayApprovedJoma = todayApprovedEntries.reduce(
      (acc, d) => acc + Math.max(0, Number(d.amount) || 0),
      0
    );
    const todayActiveEntries = submissions.filter(
      (d) =>
        d.date === today &&
        (d.approvalStatus || 'APPROVED').toUpperCase() !== 'REJECTED'
    );
    const todayTotalJoma = todayActiveEntries.reduce(
      (acc, d) => acc + Math.max(0, Number(d.amount) || 0),
      0
    );
    const pendingList = submissions.filter(
      (d) => (d.approvalStatus || '').toUpperCase() === 'PENDING'
    );
    const pendingTotal = pendingList.reduce(
      (acc, d) => acc + Math.max(0, Number(d.amount) || 0),
      0
    );
    return {
      todayIncome,
      todayTotalJoma,
      todayTotalCount: todayActiveEntries.length,
      todayApprovedJoma,
      todayApprovedCount: todayApprovedEntries.length,
      pendingList,
      pendingTotal,
    };
  }, [transactions, submissions, today]);

  const depotCardsPagination = useTablePagination(depotWiseRows, 20);
  const pendingPagination = useTablePagination(todayStats.pendingList, 20);

  return (
    <div className="w-full flex-1 flex flex-col bg-white">
      {/* Top Overview KPI Cards: Monthly Sales, Deposit, Dues */}
      <section aria-label="Depot summary metrics" className="w-full">
        <div className="flex flex-wrap items-center justify-between gap-3 px-3 sm:px-4 py-2.5 bg-white">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <MapPin className="h-4 w-4 text-black shrink-0" />
            <h2
              className={`text-sm sm:text-base font-bold truncate ${
                activeDepotTheme ? activeDepotTheme.titleTextClass : 'text-black'
              }`}
            >
              {topSummary.label}
            </h2>
            <div ref={monthPickerRef} className="relative inline-flex items-center">
              <button
                type="button"
                onClick={() => {
                  const parsed = Number((selectedMonth || today.slice(0, 7)).slice(0, 4));
                  if (Number.isFinite(parsed) && parsed > 1990) {
                    setPickerYear(parsed);
                  }
                  setMonthPickerOpen((prev) => !prev);
                }}
                aria-haspopup="dialog"
                aria-expanded={monthPickerOpen}
                aria-label={`Select month (${periodBadgeLabel})`}
                title="Click to select month"
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs sm:text-sm font-semibold text-black whitespace-nowrap cursor-pointer transition-colors ${
                  monthPickerOpen
                    ? 'border-sky-500 bg-sky-50'
                    : 'border-slate-300 bg-slate-50 hover:bg-slate-100'
                }`}
              >
                <Calendar className="h-3.5 w-3.5 text-black shrink-0" />
                <span>{periodBadgeLabel}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-black shrink-0 transition-transform ${
                    monthPickerOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {monthPickerOpen && (
                <div
                  role="dialog"
                  aria-label="Month calendar picker"
                  className="fixed left-3 top-[96px] sm:absolute sm:left-0 sm:top-[calc(100%+6px)] z-50 w-[264px] rounded-xl border-2 border-slate-300 bg-white p-3 shadow-xl text-black"
                >
                  {/* Year Switcher */}
                  <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
                    <button
                      type="button"
                      onClick={() => setPickerYear((y) => y - 1)}
                      aria-label="Previous year"
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-300 bg-slate-50 text-black hover:bg-slate-200 cursor-pointer"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="font-mono-num text-sm font-bold text-black">
                      {pickerYear}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPickerYear((y) => y + 1)}
                      aria-label="Next year"
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-300 bg-slate-50 text-black hover:bg-slate-200 cursor-pointer"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  {/* 12 Month Grid */}
                  <div className="grid grid-cols-3 gap-1.5">
                    {MONTH_LABELS.map((mLabel, idx) => {
                      const mm = String(idx + 1).padStart(2, '0');
                      const ym = `${pickerYear}-${mm}`;
                      const isSelected = selectedMonth === ym;
                      const hasData = monthsWithData.has(ym);
                      return (
                        <button
                          key={ym}
                          type="button"
                          onClick={() => {
                            onChangeMonth?.(ym);
                            setMonthPickerOpen(false);
                          }}
                          className={`relative flex h-9 items-center justify-center rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                            isSelected
                              ? 'border-sky-600 bg-sky-600 text-white'
                              : hasData
                                ? 'border-emerald-300 bg-emerald-50 text-black hover:bg-emerald-100'
                                : 'border-slate-200 bg-white text-black hover:bg-slate-100'
                          }`}
                        >
                          <span>{mLabel}</span>
                          {hasData && !isSelected && (
                            <span
                              aria-hidden="true"
                              className="absolute bottom-1 h-1 w-1 rounded-full bg-emerald-600"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Quick Footer */}
                  <div className="-mx-3 -mb-3 mt-2.5 flex items-center justify-between rounded-b-[10px] border-t border-slate-200 bg-slate-50/70 px-3 py-2">
                    <button
                      type="button"
                      onClick={() => {
                        const currentYm = today.slice(0, 7);
                        onChangeMonth?.(currentYm);
                        setMonthPickerOpen(false);
                      }}
                      className="rounded-md border border-sky-300 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-black hover:bg-sky-100 cursor-pointer"
                    >
                      This Month
                    </button>
                    <button
                      type="button"
                      onClick={() => setMonthPickerOpen(false)}
                      className="rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-black hover:bg-slate-200 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {depotWiseRows.length > 0 && (
            <select
              aria-label="Filter dashboard by Depot or Zone"
              value={activeDepotRow ? activeDepotRow.key : 'ALL'}
              onChange={(e) => setSelectedDepotKey(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-black focus:border-sky-600 focus:outline-none min-h-[36px] cursor-pointer shadow-2xs"
            >
              <option value="ALL">All Depots / Zones ({depotWiseRows.length})</option>
              {depotWiseRows.map((row) => (
                <option key={row.key} value={row.key}>
                  {row.title}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 sm:gap-2.5 px-2 sm:px-3 pb-3 bg-white">
          <article
            className={`rounded-xl p-3 sm:p-4 min-w-0 transition-all shadow-2xs ${
              activeDepotTheme
                ? activeDepotTheme.cardSelectedClass
                : 'border-2 border-sky-400 bg-sky-50'
            }`}
          >
            <p className="truncate text-[11px] sm:text-xs font-medium text-black">
              Monthly Sales
            </p>
            <p className="mt-1 truncate font-mono-num tabular-nums text-sm sm:text-lg md:text-xl font-bold text-black tracking-tight">
              {formatTaka(topSummary.monthlySales)}
            </p>
          </article>

          <article
            className={`rounded-xl p-3 sm:p-4 min-w-0 transition-all shadow-2xs ${
              activeDepotTheme
                ? activeDepotTheme.cardSelectedClass
                : 'border-2 border-emerald-400 bg-emerald-50'
            }`}
          >
            <p className="truncate text-[11px] sm:text-xs font-medium text-emerald-700">
              Deposit
            </p>
            <p className="mt-1 truncate font-mono-num tabular-nums text-sm sm:text-lg md:text-xl font-bold text-emerald-600 tracking-tight">
              {formatTaka(topSummary.deposit)}
            </p>
          </article>

          <article
            className={`rounded-xl p-3 sm:p-4 min-w-0 transition-all shadow-2xs ${
              activeDepotTheme
                ? activeDepotTheme.cardSelectedClass
                : 'border-2 border-rose-400 bg-rose-50'
            }`}
          >
            <p className="truncate text-[11px] sm:text-xs font-medium text-red-700">
              Dues
            </p>
            <p className="mt-1 truncate font-mono-num tabular-nums text-sm sm:text-lg md:text-xl font-bold text-red-600 tracking-tight">
              {formatTaka(topSummary.dues)}
            </p>
          </article>
        </div>
      </section>

      {/* Depot / Zone Wise: 3 Cards Each (Monthly Sales, Deposit, Dues) */}
      <section aria-label="Depot and Zone wise summary" className="w-full flex-1 flex flex-col border-t border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2.5 border-b border-slate-200">
          <h2 className="text-base sm:text-lg font-bold text-black">
            Depot / Zone Wise
          </h2>
        </div>

        {depotWiseRows.length === 0 ? (
          <div className="flex-1 border-b border-slate-200 bg-white px-3 sm:px-4 py-5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-black">
              No depot sales or member records found for this period yet.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('settings', 'sales_upload')}
              className="rounded-lg bg-sky-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-sky-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Upload Monthly Sales
            </button>
          </div>
        ) : (
          <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 content-start items-stretch gap-2 sm:gap-2.5 p-2 sm:p-3 bg-slate-50/70">
            {depotCardsPagination.paginatedItems.map((row, idx) => {
              const theme = getDepotVisualTheme(row.key, idx);
              const isSelected = activeDepotRow?.key === row.key;
              return (
                <div
                  key={row.key}
                  className={`min-w-0 rounded-xl overflow-hidden shadow-2xs transition-all flex flex-col ${
                    isSelected ? theme.cardSelectedClass : theme.groupBorderClass
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedDepotKey((prev) => (prev === row.key ? 'ALL' : row.key))
                    }
                    className={`group w-full text-left flex items-center justify-between gap-2 px-3 py-2 cursor-pointer min-w-0 transition-colors ${theme.headerBgClass}`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${theme.dotClass}`} />
                      <h3
                        className={`text-sm sm:text-base font-bold truncate ${
                          isSelected ? 'text-black underline underline-offset-4' : theme.titleTextClass
                        }`}
                      >
                        {row.title}
                      </h3>
                    </div>
                    <span
                      className={`font-mono-num tabular-nums text-xs sm:text-sm font-bold shrink-0 ${theme.accentTextClass}`}
                    >
                      {row.collectionPercent}%
                    </span>
                  </button>

                  <div className="flex flex-1 flex-col gap-1.5 p-2.5 bg-white">
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 min-w-0">
                      <span className="truncate text-xs sm:text-[13px] font-medium text-slate-700">
                        Monthly Sales
                      </span>
                      <span className="font-mono-num tabular-nums text-sm sm:text-[15px] font-bold text-black shrink-0">
                        {formatTaka(row.totalTpPlusVat)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/80 px-2.5 py-2 min-w-0">
                      <span className="truncate text-xs sm:text-[13px] font-semibold text-emerald-700">
                        Deposit
                      </span>
                      <span className="font-mono-num tabular-nums text-sm sm:text-[15px] font-bold text-emerald-600 shrink-0">
                        {formatTaka(row.approvedJoma)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50/80 px-2.5 py-2 min-w-0">
                      <span className="truncate text-xs sm:text-[13px] font-semibold text-red-700">
                        Dues
                      </span>
                      <span className="font-mono-num tabular-nums text-sm sm:text-[15px] font-bold text-red-600 shrink-0">
                        {formatTaka(row.dues)}
                      </span>
                    </div>

                  </div>

                  <div className="mt-auto border-t border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-medium text-slate-700">
                    {row.memberCount} {row.memberCount === 1 ? 'member' : 'members'}
                  </div>
                </div>
              );
            })}
          </div>
          </>
        )}

        {/* Today's Summary */}
        <div aria-label="Today's summary" className="w-full border-t border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2.5">
            <h2 className="text-sm sm:text-base font-semibold text-black">
              Today&apos;s Summary
            </h2>
          </div>

        <div className="grid grid-cols-3 gap-2 sm:gap-2.5 px-2 sm:px-3 pb-3 bg-white">
          <article className="rounded-xl border-2 border-sky-400 bg-sky-50 p-3 sm:p-4 min-w-0 shadow-2xs">
            <p className="truncate text-[11px] sm:text-xs font-medium text-black">Today</p>
            <p className="mt-1 truncate font-mono-num tabular-nums text-sm sm:text-base md:text-lg font-bold text-black tracking-tight">
              {formatTaka(todayStats.todayTotalJoma)}
            </p>
          </article>
          <article className="rounded-xl border-2 border-emerald-400 bg-emerald-50 p-3 sm:p-4 min-w-0 shadow-2xs">
            <p className="truncate text-[11px] sm:text-xs font-medium text-black">Approved</p>
            <p className="mt-1 truncate font-mono-num tabular-nums text-sm sm:text-base md:text-lg font-bold text-black tracking-tight">
              {formatTaka(todayStats.todayApprovedJoma)}
            </p>
          </article>
          <article className="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 sm:p-4 min-w-0 shadow-2xs">
            <p className="truncate text-[11px] sm:text-xs font-medium text-black">Pending</p>
            <p className="mt-1 truncate font-mono-num tabular-nums text-sm sm:text-base md:text-lg font-bold text-black tracking-tight">
              {formatTaka(todayStats.pendingTotal)}
            </p>
          </article>
        </div>

        {todayStats.pendingList.length > 0 && (
          <div className="mx-2 sm:mx-3 mb-3 rounded-xl border-2 border-amber-400 bg-amber-50 px-3 py-3 sm:px-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-black">
                Pending Member Taka Joma ({todayStats.pendingList.length} slips)
              </p>
              <p className="font-mono-num tabular-nums text-sm font-bold text-black">
                {formatTaka(todayStats.pendingTotal)}
              </p>
            </div>
            <div className="mt-2 divide-y divide-amber-200">
              {pendingPagination.paginatedItems.map((dep) => (
                <div
                  key={dep.id}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 py-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-black">
                      {dep.name} {dep.code ? `(${dep.code})` : ''} · {formatTaka(dep.amount)}
                    </p>
                    <p className="text-black">
                      {formatDisplayDate(dep.date)} · {dep.bankName || 'Cash'}
                      {dep.note ? ` · ${dep.note}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onUpdateDepositStatus(dep.id, 'APPROVED')}
                      className="rounded-md bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateDepositStatus(dep.id, 'REJECTED')}
                      className="rounded-md border border-rose-300 bg-white px-3 py-1.5 font-semibold text-black hover:bg-rose-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteDeposit(dep.id)}
                      aria-label="Delete pending deposit"
                      className="rounded-md border border-slate-300 bg-white p-1.5 text-black hover:text-black hover:border-rose-300 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <TablePaginationBar
              totalItems={pendingPagination.totalItems}
              page={pendingPagination.page}
              pageSize={pendingPagination.pageSize}
              onPageChange={pendingPagination.setPage}
              onPageSizeChange={pendingPagination.setPageSize}
              className="mt-2 -mx-3 -mb-3 sm:-mx-4 rounded-b-xl"
            />
          </div>
        )}
        </div>

        {depotWiseRows.length > 0 && (
          <TablePaginationBar
            totalItems={depotCardsPagination.totalItems}
            page={depotCardsPagination.page}
            pageSize={depotCardsPagination.pageSize}
            onPageChange={depotCardsPagination.setPage}
            onPageSizeChange={depotCardsPagination.setPageSize}
            className="mt-auto"
          />
        )}
      </section>
    </div>
  );
};
