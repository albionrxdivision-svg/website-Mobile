import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  ChevronDown,
  ChevronRight,
  Download,
  ImageDown,
  Printer,
} from 'lucide-react';
import {
  AreaManagerRoleFilter,
  AsmNameScope,
  DepotNetSummary,
  GroupedReportRow,
  HisabTransaction,
  Member,
  MemberTakaJoma,
  MonthlySalesRecord,
  PortalTab,
  ReportCategory,
  ReportScope,
  SettingsSubPage,
} from '../types/depot';
import {
  buildAllDaSummaries,
  buildAreaRoleWiseReport,
  buildAsmDepotWiseReport,
  buildAsmNameWiseReport,
  buildDepotWiseReport,
  buildMpoWiseReport,
  buildRegionWiseReport,
  buildRxExclusionSets,
  buildScopedMemberSummaries,
  calculateMemberTotals,
  calculateSalesSheetMpoTotals,
  codesMatchByAlias,
  formatDisplayMonth,
  formatTaka,
  getRoleRowStyle,
  getSalesRecordAmount,
  hasRxToken,
  isDaDesignation,
  isDepotLeaderDesignation,
  isMpoDesignation,
  normalizeCodeKey,
  normalizeDepotGroupKey,
  sortTeamByHierarchy,
  stripEmbeddedCodeFromName,
} from '../utils/depotCalculators';
import {
  downloadDepotReportPng,
  downloadGroupedSummaryPng,
  downloadSalesSheetPng,
  downloadSingleGroupPng,
} from '../utils/reportImageExporter';
import { buildSalesCsv } from '../utils/salesSheetParser';
import { getDepotVisualTheme } from '../utils/depotThemes';
import { REPORT_CATEGORIES } from './ReportsPopupModal';
import { MpoReturnListReport } from './MpoReturnListReport';
import {
  ActiveDateRange,
  DateRangeCalendarPicker,
} from './DateRangeCalendarPicker';
import { TablePaginationBar } from './TablePaginationBar';

interface ReportsTabProps {
  members: Member[];
  transactions: HisabTransaction[];
  monthlySales: MonthlySalesRecord[];
  submissions: MemberTakaJoma[];
  netSummary: DepotNetSummary;
  selectedMonth: string;
  scope: ReportScope;
  selectedCategory: ReportCategory;
  onSelectMonth?: (nextMonth: string) => void;
  onChangeScope?: (nextScope: ReportScope) => void;
  onOpenReportsPopup: () => void;
  onNavigate: (tab: PortalTab, settingsPage?: SettingsSubPage) => void;
}

export const ReportsTab: React.FC<ReportsTabProps> = ({
  members,
  transactions,
  monthlySales,
  submissions,
  netSummary,
  selectedMonth,
  scope,
  selectedCategory,
  onSelectMonth,
  onChangeScope,
  onOpenReportsPopup,
  onNavigate,
}) => {
  const [asmNameScope, setAsmNameScope] = useState<AsmNameScope>('depot_team');
  const [roleOverride, setRoleOverride] = useState<{
    category: ReportCategory;
    role: AreaManagerRoleFilter;
  } | null>(null);
  const [mpoViewMode, setMpoViewMode] = useState<'all_team' | 'mpo_only'>('all_team');
  const [salesDepotFilter, setSalesDepotFilter] = useState<string>('AUTO');
  const [expandedGroupKeys, setExpandedGroupKeys] = useState<Record<string, boolean>>({});
  const [activeDateRange, setActiveDateRange] = useState<ActiveDateRange | null>(null);
  const activeCategoryMeta =
    REPORT_CATEGORIES.find((c) => c.id === selectedCategory) || REPORT_CATEGORIES[0];

  const defaultAreaRoleFilter: AreaManagerRoleFilter =
    selectedCategory === 'rsm_wise'
      ? 'RSM'
      : selectedCategory === 'rsc_wise'
        ? 'RSC'
        : selectedCategory === 'am_wise'
          ? 'AM'
          : 'ALL';
  const areaRoleFilter: AreaManagerRoleFilter =
    roleOverride?.category === selectedCategory ? roleOverride.role : defaultAreaRoleFilter;

  const toggleGroup = (key: string) => {
    setExpandedGroupKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Date-range-aware filtered inputs shared by all report cards
  const effectiveTransactions = useMemo(() => {
    if (activeDateRange) {
      return transactions.filter((t) => {
        const d = (t.date || '').slice(0, 10);
        return Boolean(d) && d >= activeDateRange.start && d <= activeDateRange.end;
      });
    }
    return scope === 'selected_month' && selectedMonth
      ? transactions.filter((t) => (t.date || '').startsWith(selectedMonth))
      : transactions;
  }, [transactions, activeDateRange, scope, selectedMonth]);

  const effectiveSubmissions = useMemo(() => {
    if (activeDateRange) {
      return submissions.filter((s) => {
        const d = (s.date || '').slice(0, 10);
        return Boolean(d) && d >= activeDateRange.start && d <= activeDateRange.end;
      });
    }
    return submissions;
  }, [submissions, activeDateRange]);

  const effectiveMonthlySales = useMemo(() => {
    if (activeDateRange) {
      const startYm = activeDateRange.start.slice(0, 7);
      const endYm = activeDateRange.end.slice(0, 7);
      return monthlySales.filter((s) => s.yearMonth >= startYm && s.yearMonth <= endYm);
    }
    return monthlySales;
  }, [monthlySales, activeDateRange]);

  const effectiveScope: ReportScope = activeDateRange ? 'all_time' : scope;

  const effectiveDepositSummary = useMemo(() => {
    if (!activeDateRange) {
      return {
        totalDeposits: netSummary.totalDeposits,
        pendingDeposits: netSummary.pendingDeposits,
      };
    }
    const approved = effectiveSubmissions
      .filter((s) => (s.approvalStatus || 'APPROVED').toUpperCase() === 'APPROVED')
      .reduce((acc, s) => acc + Math.max(0, Number(s.amount) || 0), 0);
    const pending = effectiveSubmissions
      .filter((s) => (s.approvalStatus || '').toUpperCase() === 'PENDING')
      .reduce((acc, s) => acc + Math.max(0, Number(s.amount) || 0), 0);
    return { totalDeposits: approved, pendingDeposits: pending };
  }, [activeDateRange, effectiveSubmissions, netSummary.totalDeposits, netSummary.pendingDeposits]);

  const [tablePageMap, setTablePageMap] = useState<Record<string, number>>({});
  const [tablePageSizeMap, setTablePageSizeMap] = useState<Record<string, number>>({});
  const paginateRows = <T,>(items: T[], key: string) => {
    const pageSize = tablePageSizeMap[key] ?? 20;
    const effectiveSize = pageSize > 0 ? pageSize : Math.max(items.length, 1);
    const totalPages = Math.max(1, Math.ceil(items.length / effectiveSize));
    const page = Math.min(Math.max(1, tablePageMap[key] ?? 1), totalPages);
    const startIndex = items.length === 0 ? 0 : (page - 1) * effectiveSize;
    const endIndex =
      items.length === 0
        ? 0
        : pageSize === 0
          ? items.length
          : Math.min(items.length, startIndex + pageSize);
    return {
      page,
      pageSize,
      totalItems: items.length,
      startIndex,
      paginatedItems: pageSize === 0 ? items : items.slice(startIndex, endIndex),
      onPageChange: (nextPage: number) =>
        setTablePageMap((prev) => ({ ...prev, [key]: nextPage })),
      onPageSizeChange: (nextSize: number) => {
        setTablePageSizeMap((prev) => ({ ...prev, [key]: nextSize }));
        setTablePageMap((prev) => ({ ...prev, [key]: 1 }));
      },
    };
  };

  // Monthly Ledger Analytics (matching mobile ReportsScreen Monthly category)
  const monthlyAnalytics = useMemo(() => {
    const items = effectiveTransactions;
    const income = items
      .filter((t) => (t.type || 'income') === 'income')
      .reduce((acc, t) => acc + Math.max(0, Number(t.amount) || 0), 0);
    const expense = items
      .filter((t) => t.type === 'expense')
      .reduce((acc, t) => acc + Math.max(0, Number(t.amount) || 0), 0);
    const net = income - expense;
    const totalVolume = income + expense;
    const incomeRatio = totalVolume > 0 ? Math.round((income / totalVolume) * 100) : 0;

    const expenseByCat = new Map<string, number>();
    for (const t of items) {
      if (t.type !== 'expense') continue;
      const cat = t.category || 'Other';
      expenseByCat.set(cat, (expenseByCat.get(cat) || 0) + Math.max(0, Number(t.amount) || 0));
    }
    const topExpenseCategories = [...expenseByCat.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    const { rxExcludedMemberIds, isCodeRxExcluded } = buildRxExclusionSets(members);
    const rawScopedSales = (
      effectiveScope === 'selected_month' && selectedMonth
        ? effectiveMonthlySales.filter((s) => s.yearMonth === selectedMonth)
        : effectiveMonthlySales
    ).filter((s) => !hasRxToken(s.designation) && !isCodeRxExcluded(s.code));

    const enrichedAllSalesBase = sortTeamByHierarchy(
      rawScopedSales
        .map((s) => {
          const sCodeKey = normalizeCodeKey(s.code);
          const sNameLower = (s.name || '').trim().toLowerCase();
          const matched = members.find((m) => {
            const mCodeKey = normalizeCodeKey(m.code);
            if (sCodeKey && mCodeKey) return codesMatchByAlias(mCodeKey, sCodeKey);
            return Boolean(sNameLower) && (m.name || '').trim().toLowerCase() === sNameLower;
          });
          if (
            matched &&
            (rxExcludedMemberIds.has(matched.id) ||
              hasRxToken(matched.role) ||
              hasRxToken(matched.designation))
          ) {
            return null;
          }
          const resolvedDesig = s.designation || matched?.designation || '';
          if (hasRxToken(resolvedDesig)) return null;
          const cleanName =
            stripEmbeddedCodeFromName(s.name, s.code) ||
            stripEmbeddedCodeFromName(matched?.name, matched?.code || s.code) ||
            s.name ||
            matched?.name ||
            '';
          return {
            ...s,
            name: cleanName,
            designation: resolvedDesig,
            area: s.area || matched?.area || '',
            zone: s.zone || matched?.zone || matched?.depot || '',
            tpPlusVat: getSalesRecordAmount(s),
          };
        })
        .filter((row): row is NonNullable<typeof row> => row !== null),
      (s) => ({
        designation: s.designation || '',
        area: s.area || '',
        depot: s.zone || '',
        name: s.name || '',
        code: s.code || '',
      })
    );

    const salesByDepot = new Map<string, typeof enrichedAllSalesBase>();
    for (const row of enrichedAllSalesBase) {
      const dk = normalizeDepotGroupKey(row.zone);
      if (!dk) continue;
      if (!salesByDepot.has(dk)) salesByDepot.set(dk, []);
      salesByDepot.get(dk)!.push(row);
    }

    const allScopedSales = enrichedAllSalesBase.map((row) => {
      if (
        isDepotLeaderDesignation(row.designation) &&
        (Number(row.tpPlusVat) || 0) === 0 &&
        (Number(row.tpSales) || 0) === 0
      ) {
        const dk = normalizeDepotGroupKey(row.zone);
        const depotRows = dk ? salesByDepot.get(dk) || [] : [];
        const depotTotals = calculateSalesSheetMpoTotals(depotRows);
        if (depotTotals.saleValue > 0 || depotTotals.salesTp > 0) {
          return {
            ...row,
            tpPlusVat: depotTotals.saleValue,
            tpSales: depotTotals.salesTp,
          };
        }
      }
      return row;
    });

    const visibleAllScopedSales = allScopedSales.filter((s) => !isMpoDesignation(s.designation));

    const depotMap = new Map<string, { key: string; label: string; count: number }>();
    for (const s of visibleAllScopedSales) {
      const key = normalizeDepotGroupKey(s.zone);
      if (!key) continue;
      const cleanLabel =
        (s.zone || '')
          .trim()
          .replace(/(?:\s+(?:head\s*office|depot|zone|head|office))+$/i, '')
          .trim() || key.toUpperCase();
      const existing = depotMap.get(key);
      if (existing) existing.count += 1;
      else depotMap.set(key, { key, label: cleanLabel, count: 1 });
    }
    const availableSalesDepots = [...depotMap.values()].sort((a, b) =>
      a.label.localeCompare(b.label)
    );

    const effectiveSalesDepot =
      salesDepotFilter === 'ALL'
        ? 'ALL'
        : salesDepotFilter === 'AUTO'
          ? availableSalesDepots.some((d) => d.key === 'rangpur')
            ? 'rangpur'
            : 'ALL'
          : availableSalesDepots.some((d) => d.key === salesDepotFilter)
            ? salesDepotFilter
            : 'ALL';

    const underlyingScopedSales =
      effectiveSalesDepot === 'ALL'
        ? allScopedSales
        : allScopedSales.filter((s) => normalizeDepotGroupKey(s.zone) === effectiveSalesDepot);

    const scopedSales =
      effectiveSalesDepot === 'ALL'
        ? visibleAllScopedSales
        : visibleAllScopedSales.filter(
            (s) => normalizeDepotGroupKey(s.zone) === effectiveSalesDepot
          );

    const salesMpoTotals = calculateSalesSheetMpoTotals(underlyingScopedSales);
    const resolvedTpSales =
      salesMpoTotals.mpoCount === 0 && scopedSales.length > 0
        ? scopedSales.reduce((acc, r) => acc + Math.max(0, Number(r.tpSales) || 0), 0)
        : salesMpoTotals.salesTp;
    const resolvedTpPlusVat =
      salesMpoTotals.mpoCount === 0 && scopedSales.length > 0
        ? scopedSales.reduce((acc, r) => acc + (Number(r.tpPlusVat) || 0), 0)
        : salesMpoTotals.saleValue;

    return {
      income,
      expense,
      net,
      incomeRatio,
      topExpenseCategories,
      tpSales: resolvedTpSales,
      tpPlusVat: resolvedTpPlusVat,
      mpoCount: salesMpoTotals.mpoCount,
      filteredToMpo: salesMpoTotals.filteredToMpo,
      allScopedSalesCount: visibleAllScopedSales.length,
      availableSalesDepots,
      effectiveSalesDepot,
      scopedSales,
    };
  }, [effectiveTransactions, effectiveMonthlySales, members, selectedMonth, effectiveScope, salesDepotFilter]);

  const allScopedItems = useMemo(
    () =>
      buildScopedMemberSummaries(
        members,
        effectiveMonthlySales,
        effectiveSubmissions,
        selectedMonth,
        effectiveScope
      ),
    [members, effectiveMonthlySales, effectiveSubmissions, selectedMonth, effectiveScope]
  );

  const mpoReport = useMemo(
    () => buildMpoWiseReport(allScopedItems, mpoViewMode === 'mpo_only'),
    [allScopedItems, mpoViewMode]
  );
  const mpoTotals = useMemo(() => calculateMemberTotals(allScopedItems, true), [allScopedItems]);
  const mpoWiseTotals = useMemo(
    () => calculateMemberTotals(mpoReport.items, true),
    [mpoReport.items]
  );

  const depotWiseRows = useMemo(() => buildDepotWiseReport(allScopedItems), [allScopedItems]);

  const depotIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    depotWiseRows.forEach((row, idx) => {
      const k = row.key.trim().toLowerCase();
      const t = row.title.trim().toLowerCase();
      if (k) map.set(k, idx);
      if (t) map.set(t, idx);
    });
    return map;
  }, [depotWiseRows]);

  const asmDepotRows = useMemo(() => buildAsmDepotWiseReport(allScopedItems), [allScopedItems]);

  const asmNameReport = useMemo(
    () => buildAsmNameWiseReport(allScopedItems, asmNameScope),
    [allScopedItems, asmNameScope]
  );

  const areaRoleReport = useMemo(() => {
    const res = buildAreaRoleWiseReport(allScopedItems, areaRoleFilter);
    if (selectedCategory !== 'rsc_wise') return res;
    return {
      ...res,
      rows: res.rows.filter((row) => row.totalTpPlusVat > 0),
    };
  }, [allScopedItems, areaRoleFilter, selectedCategory]);

  const regionRows = useMemo(() => buildRegionWiseReport(allScopedItems), [allScopedItems]);

  const daSummaries = useMemo(
    () => buildAllDaSummaries(members, monthlySales, selectedMonth, scope, true),
    [members, monthlySales, selectedMonth, scope]
  );

  const handleExportSalesCsv = () => {
    const csv = buildSalesCsv(monthlyAnalytics.scopedSales, members);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `rangpur-sales-${selectedMonth}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const handleDownloadActivePng = () => {
    switch (selectedCategory) {
      case 'depot_wise':
        downloadGroupedSummaryPng({
          selectedMonth,
          reportTitle: 'Depot Wise Report',
          rows: depotWiseRows,
          allScopedItems,
        });
        break;
      case 'asm_depot_wise':
        downloadGroupedSummaryPng({
          selectedMonth,
          reportTitle: 'ASM Depot Wise Report',
          rows: asmDepotRows,
          allScopedItems,
        });
        break;
      case 'asm_name_wise':
        downloadGroupedSummaryPng({
          selectedMonth,
          reportTitle: 'ASM Name Wise Report',
          rows: asmNameReport.rows,
          allScopedItems,
          mpoOnlyFooter: asmNameScope === 'depot_team',
        });
        break;
      case 'rsm_wise':
        downloadGroupedSummaryPng({
          selectedMonth,
          reportTitle: 'RSM Area Report',
          rows: areaRoleReport.rows,
          allScopedItems,
        });
        break;
      case 'rsc_wise':
        downloadGroupedSummaryPng({
          selectedMonth,
          reportTitle: 'RSC Area Report',
          rows: areaRoleReport.rows,
          allScopedItems,
        });
        break;
      case 'am_wise':
        downloadGroupedSummaryPng({
          selectedMonth,
          reportTitle: 'AM Area Report',
          rows: areaRoleReport.rows,
          allScopedItems,
        });
        break;
      case 'region_wise':
        downloadGroupedSummaryPng({
          selectedMonth,
          reportTitle: 'Region Wise Report',
          rows: regionRows,
          allScopedItems,
        });
        break;
      case 'sales_sheet':
        downloadSalesSheetPng({
          selectedMonth,
          records: monthlyAnalytics.scopedSales,
          totals: {
            saleValue: monthlyAnalytics.tpPlusVat,
            salesTp: monthlyAnalytics.tpSales,
          },
        });
        break;
      default:
        downloadDepotReportPng(selectedMonth, netSummary, allScopedItems);
        break;
    }
  };

  const renderRoleColorLegend = (showMpo = true) => (
    <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px]">
      <span className="inline-flex items-center gap-1.5 rounded border border-amber-400 bg-amber-50 px-2.5 py-1 font-bold text-black">
        <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
        AM
      </span>
      <span className="inline-flex items-center gap-1.5 rounded border border-violet-400 bg-violet-50 px-2.5 py-1 font-bold text-black">
        <span className="h-2.5 w-2.5 rounded-full bg-violet-400" />
        ASM
      </span>
      <span className="inline-flex items-center gap-1.5 rounded border border-cyan-400 bg-cyan-50 px-2.5 py-1 font-bold text-black">
        <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" />
        RSC
      </span>
      <span className="inline-flex items-center gap-1.5 rounded border border-rose-400 bg-rose-50 px-2.5 py-1 font-bold text-black">
        <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
        RSM / Zonal
      </span>
      {showMpo && (
        <span className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-black">
          <span className="h-2.5 w-2.5 rounded-full bg-sky-600" />
          MPO
        </span>
      )}
    </div>
  );

  const renderGroupedRows = (
    rows: GroupedReportRow[],
    emptyLabel: string,
    showMpoFooter = true,
    colorByDepot = false,
    showSalesTpCol = false
  ) => {
    if (rows.length === 0) {
      return <p className="py-8 text-center text-sm text-black">{emptyLabel}</p>;
    }
    const groupedPage = paginateRows(rows, `grouped_${selectedCategory}`);
    return (
      <div className="flex-1 flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex-1 min-h-[calc(100dvh-245px)] overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-left text-xs sm:text-sm">
          <thead>
            <tr className="bg-slate-50 text-xs font-semibold text-black">
              <th className="sticky top-0 left-0 z-30 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap shadow-[3px_0_6px_rgba(7,14,26,0.45)]">
                Group / Area
              </th>
              <th className="sticky top-0 z-20 w-[150px] min-w-[125px] max-w-[170px] bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">
                Leader · Team
              </th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">
                %
              </th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">
                {showSalesTpCol ? 'Sale Value' : 'Sales'}
              </th>
              {showSalesTpCol && (
                <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">
                  Sales TP
                </th>
              )}
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">
                Approved Deposit
              </th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">
                Dues
              </th>
              <th className="no-print sticky top-0 right-0 z-30 bg-slate-50 border-b border-l border-slate-200 px-2.5 py-2.5 text-center whitespace-nowrap shadow-[-3px_0_6px_rgba(7,14,26,0.45)]">
                PNG
              </th>
            </tr>
          </thead>
          <tbody>
            {groupedPage.paginatedItems.map((grp, idx) => {
              const isOpen = Boolean(expandedGroupKeys[grp.key]);
              const depotIdx =
                depotIndexMap.get(grp.key.trim().toLowerCase()) ??
                depotIndexMap.get(grp.title.trim().toLowerCase()) ??
                idx;
              const depotTheme = colorByDepot ? getDepotVisualTheme(grp.key, depotIdx) : null;
              const stickyCellBg = depotTheme
                ? depotTheme.stickyCellClass
                : 'bg-white group-hover:bg-slate-100';
              const areaMap = new Map<string, typeof grp.members>();
              for (const m of grp.members) {
                const areaLabel = m.area.trim();
                if (!areaLabel) continue;
                const k = areaLabel.toLowerCase();
                if (!areaMap.has(k)) areaMap.set(k, []);
                areaMap.get(k)!.push(m);
              }
              const areaEntries = [...areaMap.entries()].map(([, list]) => ({
                areaName: list[0].area.trim(),
                members: list,
              }));
              const showAreaChips =
                areaEntries.length > 1 ||
                (areaEntries.length === 1 &&
                  areaEntries[0].areaName.toLowerCase() !== grp.title.trim().toLowerCase());

              return (
                <React.Fragment key={grp.key}>
                  <tr
                    onClick={() => toggleGroup(grp.key)}
                    className={`group ${
                      depotTheme ? depotTheme.tableRowClass : 'bg-white hover:bg-slate-100'
                    } transition-colors cursor-pointer`}
                  >
                    <td
                      className={`sticky left-0 z-10 border-b border-r border-slate-200 px-3 py-2.5 font-semibold text-black whitespace-nowrap shadow-[3px_0_6px_rgba(7,14,26,0.45)] ${stickyCellBg}`}
                    >
                      <span className="inline-flex items-center gap-2">
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4 text-black shrink-0" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-black shrink-0" />
                        )}
                        {depotTheme ? (
                          <span className="inline-flex items-center gap-2">
                            <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${depotTheme.dotClass}`} />
                            <span className={`font-bold ${depotTheme.titleTextClass}`}>
                              {grp.title}
                            </span>
                          </span>
                        ) : (
                          <span>{grp.title}</span>
                        )}
                      </span>
                    </td>
                    <td
                      title={`${grp.leaderLabel} · ${grp.memberCount} ${grp.memberCount === 1 ? 'member' : 'members'}`}
                      className="w-[150px] min-w-[125px] max-w-[170px] border-b border-r border-slate-200 px-3 py-2 text-xs text-black whitespace-normal break-words leading-snug align-middle"
                    >
                      {grp.leaderLabel} · {grp.memberCount} {grp.memberCount === 1 ? 'member' : 'members'}
                    </td>
                    <td
                      className={`border-b border-r border-slate-200 px-3 py-2.5 text-right font-mono-num font-semibold whitespace-nowrap ${
                        depotTheme ? depotTheme.accentTextClass : 'text-black'
                      }`}
                    >
                      {grp.collectionPercent}%
                    </td>
                    <td className="border-b border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                      {formatTaka(grp.totalTpPlusVat)}
                    </td>
                    {showSalesTpCol && (
                      <td className="border-b border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                        {formatTaka(grp.totalTpSales)}
                      </td>
                    )}
                    <td className="border-b border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                      {formatTaka(grp.approvedJoma)}
                    </td>
                    <td
                      className={`border-b border-r border-slate-200 px-3 py-2.5 text-right font-mono-num font-semibold whitespace-nowrap ${
                        grp.advance > 0
                          ? 'text-black'
                          : grp.dues > 0
                            ? 'text-black'
                            : 'text-black'
                      }`}
                    >
                      {grp.advance > 0 ? `Adv: ${formatTaka(grp.advance)}` : formatTaka(grp.dues)}
                    </td>
                    <td
                      className={`no-print sticky right-0 z-10 border-b border-l border-slate-200 px-2.5 py-2 text-center whitespace-nowrap shadow-[-3px_0_6px_rgba(7,14,26,0.45)] ${stickyCellBg}`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          downloadSingleGroupPng({
                            selectedMonth,
                            reportTitle: activeCategoryMeta.title,
                            groupTitle: grp.title,
                            leaderLabel: grp.leaderLabel,
                            members: grp.members,
                            mpoOnlyTotals: showMpoFooter,
                          });
                        }}
                        title={`Download ${grp.title} PNG`}
                        className="inline-flex items-center gap-1 rounded-md border border-sky-300 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-black hover:bg-slate-100 cursor-pointer"
                      >
                        <ImageDown className="h-3.5 w-3.5" />
                        <span>PNG</span>
                      </button>
                    </td>
                  </tr>
                  {isOpen && grp.members.length > 0 && (
                    <tr>
                      <td colSpan={showSalesTpCol ? 8 : 7} className="border-b border-slate-200 bg-white/85 p-3">
                        <div className="no-print mb-2.5 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                downloadSingleGroupPng({
                                  selectedMonth,
                                  reportTitle: activeCategoryMeta.title,
                                  groupTitle: grp.title,
                                  leaderLabel: grp.leaderLabel,
                                  members: grp.members,
                                  mpoOnlyTotals: showMpoFooter,
                                })
                              }
                              className="inline-flex items-center gap-1.5 rounded-md border border-sky-300 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-black hover:bg-slate-100 cursor-pointer"
                            >
                              <ImageDown className="h-3.5 w-3.5" />
                              <span>PNG: {grp.title}</span>
                            </button>
                            {showAreaChips && (
                              <>
                                <span className="text-[11px] font-medium text-black ml-1">
                                  Area PNG:
                                </span>
                                {areaEntries.map((ae) => (
                                  <button
                                    key={ae.areaName}
                                    type="button"
                                    onClick={() =>
                                      downloadSingleGroupPng({
                                        selectedMonth,
                                        reportTitle: `${activeCategoryMeta.title} (${grp.title})`,
                                        groupTitle: ae.areaName,
                                        members: ae.members,
                                        mpoOnlyTotals: true,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-black hover:bg-slate-100 cursor-pointer"
                                  >
                                    <ImageDown className="h-3 w-3" />
                                    <span>{ae.areaName}</span>
                                  </button>
                                ))}
                              </>
                            )}
                          </div>
                        </div>
                        <div className="max-h-[46dvh] overflow-auto rounded-lg border border-slate-200">
                          <table className="w-full border-separate border-spacing-0 text-left text-xs">
                            <thead>
                              <tr className="bg-slate-50 text-black font-semibold">
                                <th className="sticky top-0 left-0 z-30 bg-slate-50 border-b border-r border-slate-200 px-3 py-2 whitespace-nowrap shadow-[3px_0_6px_rgba(7,14,26,0.45)]">Member</th>
                                <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2 whitespace-nowrap">Role</th>
                                <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2 whitespace-nowrap">Area</th>
                                <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2 whitespace-nowrap">Code</th>
                                <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2 text-right whitespace-nowrap">Sales (TP+VAT)</th>
                                <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2 text-right whitespace-nowrap">Approved Deposit</th>
                                <th className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 px-3 py-2 text-right whitespace-nowrap">Dues</th>
                              </tr>
                            </thead>
                            <tbody>
                              {grp.members.map((m, mIdx) => {
                                const roleStyle = getRoleRowStyle(m.designation);
                                const isLeaderTier =
                                  roleStyle.tier === 'AM' ||
                                  roleStyle.tier === 'ASM' ||
                                  roleStyle.tier === 'RSC' ||
                                  roleStyle.tier === 'RSM';
                                const stickyMemberBg =
                                  roleStyle.tier === 'AM'
                                    ? 'bg-amber-50'
                                    : roleStyle.tier === 'ASM'
                                      ? 'bg-violet-50'
                                      : roleStyle.tier === 'RSC'
                                        ? 'bg-cyan-50'
                                        : roleStyle.tier === 'RSM'
                                          ? 'bg-rose-50'
                                          : mIdx % 2 === 0
                                            ? 'bg-slate-50'
                                            : 'bg-white';
                                return (
                                  <tr key={m.memberId} className={`${roleStyle.trClass} transition-colors`}>
                                    <td
                                      className={`sticky left-0 z-10 border-b border-r border-slate-200 px-3 py-2 font-medium text-black whitespace-nowrap shadow-[3px_0_6px_rgba(7,14,26,0.45)] ${stickyMemberBg} ${roleStyle.firstCellBorderClass}`}
                                    >
                                      {m.name}
                                    </td>
                                    <td className="border-b border-r border-slate-200 px-3 py-2 text-black whitespace-nowrap">
                                      <span
                                        className={
                                          isLeaderTier
                                            ? `inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold ${roleStyle.badgeClass}`
                                            : ''
                                        }
                                      >
                                        {m.designation || 'MPO'}
                                      </span>
                                    </td>
                                    <td className="border-b border-r border-slate-200 px-3 py-2 text-black whitespace-nowrap">
                                      {m.area || m.depot || '-'}
                                    </td>
                                    <td className="border-b border-r border-slate-200 px-3 py-2 font-mono-num text-black whitespace-nowrap">
                                      {m.code || '-'}
                                    </td>
                                    <td className="border-b border-r border-slate-200 px-3 py-2 text-right font-mono-num text-black whitespace-nowrap">
                                      {formatTaka(m.totalSales)}
                                    </td>
                                    <td className="border-b border-r border-slate-200 px-3 py-2 text-right font-mono-num text-black whitespace-nowrap">
                                      {formatTaka(m.approvedJoma)}
                                    </td>
                                    <td
                                      className={`border-b border-slate-200 px-3 py-2 text-right font-mono-num font-semibold whitespace-nowrap ${
                                        m.advance > 0
                                          ? 'text-black'
                                          : m.dues > 0
                                            ? 'text-black'
                                            : 'text-black'
                                      }`}
                                    >
                                      {m.advance > 0 ? `Adv: ${formatTaka(m.advance)}` : formatTaka(m.dues)}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
          {showMpoFooter && (
            <tfoot>
              <tr className="bg-slate-50 font-bold text-xs sm:text-sm">
                <td className="sticky bottom-0 left-0 z-30 bg-slate-50 border-t-2 border-r border-slate-200 px-3 py-2.5 text-black whitespace-nowrap shadow-[3px_0_6px_rgba(7,14,26,0.45)]">
                  Total MPO ({mpoTotals.memberCount})
                </td>
                <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-200 px-3 py-2.5 text-xs text-black whitespace-nowrap">
                  MPO Sales Total Only
                </td>
                <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                  {mpoTotals.collectionPercent}%
                </td>
                <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                  {formatTaka(mpoTotals.totalTpPlusVat)}
                </td>
                {showSalesTpCol && (
                  <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                    {formatTaka(mpoTotals.totalTpSales)}
                  </td>
                )}
                <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                  {formatTaka(mpoTotals.approvedJoma)}
                </td>
                <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                  {formatTaka(mpoTotals.dues)}
                </td>
                <td className="no-print sticky bottom-0 right-0 z-30 bg-slate-50 border-t-2 border-l border-slate-200 px-2.5 py-2.5 text-center shadow-[-3px_0_6px_rgba(7,14,26,0.45)]" />
              </tr>
            </tfoot>
          )}
        </table>
        </div>
        <TablePaginationBar
          totalItems={groupedPage.totalItems}
          page={groupedPage.page}
          pageSize={groupedPage.pageSize}
          onPageChange={groupedPage.onPageChange}
          onPageSizeChange={groupedPage.onPageSizeChange}
          className="mt-auto"
        />
      </div>
    );
  };

  return (
    <div className="w-full flex-1 flex flex-col">
      <div className="w-full flex-1 flex flex-col border-b border-slate-200 bg-white overflow-hidden divide-y divide-slate-200">
        {/* Compact Reports Header with Pop-up Switcher & Action Exports (MPO Return List renders its own unified single-row header) */}
        {selectedCategory !== 'mpo_return_list' && (
        <section className="no-print px-3 py-2 sm:px-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 shrink-0">
                <activeCategoryMeta.Icon className="h-4 w-4 text-black" />
              </div>
              <h2 className="truncate text-sm sm:text-base font-bold text-black">
                {activeCategoryMeta.title}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Calendar Picker visible across every report card */}
              <DateRangeCalendarPicker
                selectedMonth={selectedMonth}
                scope={scope}
                activeRange={activeDateRange}
                onSelectMonth={(nextMonth) => {
                  if (nextMonth) onSelectMonth?.(nextMonth);
                }}
                onChangeScope={(nextScope) => onChangeScope?.(nextScope)}
                onChangeRange={setActiveDateRange}
              />

              {selectedCategory === 'sales_sheet' && (
                <button
                  type="button"
                  onClick={() => onNavigate('settings', 'sales_upload')}
                  className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 min-h-[34px] cursor-pointer"
                >
                  + Add / Import Excel Sales
                </button>
              )}
              <button
                type="button"
                onClick={onOpenReportsPopup}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-black hover:border-sky-300 hover:bg-slate-100 min-h-[34px] cursor-pointer"
              >
                <BarChart3 className="h-3.5 w-3.5" />
                <span>Reports Menu</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadActivePng}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-black hover:bg-slate-100 min-h-[34px] cursor-pointer"
              >
                <ImageDown className="h-3.5 w-3.5 text-black" />
                <span>PNG</span>
              </button>
              <button
                type="button"
                onClick={handleExportSalesCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-black hover:bg-slate-100 min-h-[34px] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-black" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-black hover:bg-slate-100 min-h-[34px] cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5 text-black" />
                <span>Print PDF</span>
              </button>
            </div>
          </div>
        </section>
        )}

        <section className="print-surface flex-1 flex flex-col">
          {/* 1. Monthly Report */}
          {selectedCategory === 'monthly' && (
            <div className="divide-y divide-slate-200">
              <div className="grid grid-cols-3 divide-x divide-slate-200 bg-slate-50">
                <div className="p-3 sm:p-4 min-w-0">
                  <p className="truncate text-[11px] sm:text-xs text-black">Transaction Income</p>
                  <p className="mt-1 truncate font-mono-num text-sm sm:text-xl font-bold text-black">
                    {formatTaka(monthlyAnalytics.income)}
                  </p>
                </div>
                <div className="p-3 sm:p-4 min-w-0">
                  <p className="truncate text-[11px] sm:text-xs text-black">Transaction Expense</p>
                  <p className="mt-1 truncate font-mono-num text-sm sm:text-xl font-bold text-black">
                    {formatTaka(monthlyAnalytics.expense)}
                  </p>
                </div>
                <div className="p-3 sm:p-4 min-w-0">
                  <p className="truncate text-[11px] sm:text-xs text-black">Net Balance</p>
                  <p
                    className={`mt-1 truncate font-mono-num text-sm sm:text-xl font-bold ${
                      monthlyAnalytics.net >= 0 ? 'text-black' : 'text-black'
                    }`}
                  >
                    {formatTaka(monthlyAnalytics.net)}
                  </p>
                </div>
              </div>

              {/* Income vs Expense Ratio Bar */}
              <div className="bg-slate-50 px-4 py-3.5 sm:px-5">
                <div className="flex items-center justify-between text-xs text-black mb-2">
                  <span>Income vs Expense Ratio</span>
                  <span className="font-mono-num text-black">
                    {monthlyAnalytics.incomeRatio}% Income · {100 - monthlyAnalytics.incomeRatio}% Expense
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-rose-600/35">
                  <div
                    className="h-full bg-emerald-600 transition-all"
                    style={{ width: `${monthlyAnalytics.incomeRatio}%` }}
                  />
                </div>
              </div>

              {/* Monthly Sales & Deposit Summary (Total MPO Only) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-slate-200 bg-slate-50">
                <div className="p-3 sm:p-4 min-w-0">
                  <p className="truncate text-[11px] sm:text-xs text-black">Total MPO TP Sales</p>
                  <p className="mt-1 truncate font-mono-num text-sm sm:text-base font-bold text-black">
                    {formatTaka(monthlyAnalytics.tpSales)}
                  </p>
                </div>
                <div className="p-3 sm:p-4 min-w-0">
                  <p className="truncate text-[11px] sm:text-xs text-black">Total MPO Sales (TP+VAT)</p>
                  <p className="mt-1 truncate font-mono-num text-sm sm:text-base font-bold text-black">
                    {formatTaka(monthlyAnalytics.tpPlusVat)}
                  </p>
                </div>
                <div className="p-3 sm:p-4 min-w-0">
                  <p className="truncate text-[11px] sm:text-xs text-black">Approved Deposit</p>
                  <p className="mt-1 truncate font-mono-num text-sm sm:text-base font-bold text-black">
                    {formatTaka(effectiveDepositSummary.totalDeposits)}
                  </p>
                </div>
                <div className="p-3 sm:p-4 min-w-0">
                  <p className="truncate text-[11px] sm:text-xs text-black">Pending Deposit</p>
                  <p className="mt-1 truncate font-mono-num text-sm sm:text-base font-bold text-black">
                    {formatTaka(effectiveDepositSummary.pendingDeposits)}
                  </p>
                </div>
              </div>

              {/* Top Expense Categories */}
              {monthlyAnalytics.topExpenseCategories.length > 0 && (
                <div className="p-4 sm:p-5">
                  <h3 className="text-sm font-semibold text-black mb-2.5">Top Expense Categories</h3>
                  <div className="divide-y divide-slate-200 border border-slate-200 bg-slate-50 px-4 rounded-lg">
                    {monthlyAnalytics.topExpenseCategories.map(([cat, amt]) => (
                      <div key={cat} className="flex items-center justify-between py-2.5 text-sm">
                        <span className="text-black">{cat}</span>
                        <span className="font-mono-num font-semibold text-black">{formatTaka(amt)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 2. MPO Wise Report */}
          {selectedCategory === 'mpo_wise' && (
            <div className="flex-1 flex flex-col p-4 sm:p-5">
              <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 rounded-lg bg-slate-50 p-1 border border-slate-200">
                  {(
                    [
                      { id: 'all_team', label: 'Area & Depot Hierarchy' },
                      { id: 'mpo_only', label: 'MPO Only' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMpoViewMode(opt.id)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                        mpoViewMode === opt.id ? 'bg-sky-50 text-black' : 'text-black'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {renderRoleColorLegend()}
              </div>
              {mpoReport.items.length === 0 ? (
                <p className="py-8 text-center text-sm text-black">No MPO records found.</p>
              ) : (() => {
                const mpoPage = paginateRows(mpoReport.items, 'mpo_wise');
                return (
                <div className="flex-1 flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white">
                  <div className="flex-1 min-h-[calc(100dvh-245px)] overflow-auto">
                  <table className="w-full border-separate border-spacing-0 text-left text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-slate-50 text-xs font-semibold text-black">
                        <th className="sticky top-0 left-0 z-30 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap shadow-[3px_0_6px_rgba(7,14,26,0.45)]">Member</th>
                        <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">Role</th>
                        <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">Area</th>
                        <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">Depot</th>
                        <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">TP (Info)</th>
                        <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">TP+VAT</th>
                        <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">Approved Deposit</th>
                        <th className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">Dues / Advance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mpoPage.paginatedItems.map((row) => {
                        const roleStyle = getRoleRowStyle(row.designation);
                        const isLeaderTier =
                          roleStyle.tier === 'AM' ||
                          roleStyle.tier === 'ASM' ||
                          roleStyle.tier === 'RSC' ||
                          roleStyle.tier === 'RSM';
                        return (
                          <tr key={row.memberId} className={`${roleStyle.trClass} transition-colors`}>
                            <td
                              className={`border-b border-r border-slate-200 px-3 py-2.5 font-medium text-black whitespace-nowrap ${roleStyle.firstCellBorderClass}`}
                            >
                              {row.name} {row.code ? `(${row.code})` : ''}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2.5 text-xs text-black whitespace-nowrap">
                              <span
                                className={
                                  isLeaderTier
                                    ? `inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold ${roleStyle.badgeClass}`
                                    : ''
                                }
                              >
                                {row.designation || 'MPO'}
                              </span>
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2.5 text-xs text-black whitespace-nowrap">
                              {row.area || '-'}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2.5 text-xs whitespace-nowrap">
                              {row.depot ? (
                                <span
                                  className={`inline-flex items-center gap-1.5 font-semibold ${
                                    getDepotVisualTheme(
                                      row.depot,
                                      depotIndexMap.get(row.depot.trim().toLowerCase())
                                    ).titleTextClass
                                  }`}
                                >
                                  <span
                                    className={`h-2 w-2 rounded-full shrink-0 ${
                                      getDepotVisualTheme(
                                        row.depot,
                                        depotIndexMap.get(row.depot.trim().toLowerCase())
                                      ).dotClass
                                    }`}
                                  />
                                  {row.depot}
                                </span>
                              ) : (
                                <span className="text-black">-</span>
                              )}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                              {formatTaka(row.uploadedTpSales)}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                              {formatTaka(row.totalSales)}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                              {formatTaka(row.approvedJoma)}
                            </td>
                            <td
                              className={`border-b border-slate-200 px-3 py-2.5 text-right font-mono-num font-semibold whitespace-nowrap ${
                                row.advance > 0
                                  ? 'text-black'
                                  : row.dues > 0
                                    ? 'text-black'
                                    : 'text-black'
                              }`}
                            >
                              {row.advance > 0 ? `Adv ${formatTaka(row.advance)}` : formatTaka(row.dues)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-50 font-bold text-xs sm:text-sm">
                        <td className="sticky bottom-0 left-0 z-30 bg-slate-50 border-t-2 border-r border-slate-200 px-3 py-2.5 text-black whitespace-nowrap shadow-[3px_0_6px_rgba(7,14,26,0.45)]">
                          Total MPO ({mpoWiseTotals.memberCount})
                        </td>
                        <td
                          colSpan={3}
                          className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-200 px-3 py-2.5 text-xs text-black whitespace-nowrap"
                        >
                          {mpoWiseTotals.collectionPercent}% Collected
                        </td>
                        <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                          {formatTaka(mpoWiseTotals.totalTpSales)}
                        </td>
                        <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                          {formatTaka(mpoWiseTotals.totalTpPlusVat)}
                        </td>
                        <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                          {formatTaka(mpoWiseTotals.approvedJoma)}
                        </td>
                        <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                          {formatTaka(mpoWiseTotals.dues)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                  </div>
                  <TablePaginationBar
                    totalItems={mpoPage.totalItems}
                    page={mpoPage.page}
                    pageSize={mpoPage.pageSize}
                    onPageChange={mpoPage.onPageChange}
                    onPageSizeChange={mpoPage.onPageSizeChange}
                    className="mt-auto"
                  />
                </div>
                );
              })()}
            </div>
          )}

          {/* 2b. Depot Wise Report */}
          {selectedCategory === 'depot_wise' && (
            <div className="flex-1 flex flex-col p-4 sm:p-5 space-y-3">
              <div className="no-print flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadGroupedSummaryPng({
                      selectedMonth,
                      reportTitle: 'Depot Wise Report',
                      rows: depotWiseRows,
                      allScopedItems,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-black hover:bg-slate-100 cursor-pointer"
                >
                  <ImageDown className="h-3.5 w-3.5" />
                  <span>Depot Wise PNG</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadGroupedSummaryPng({
                      selectedMonth,
                      reportTitle: 'Depot Wise — Area Summary',
                      rows: areaRoleReport.rows,
                      allScopedItems,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-black hover:bg-slate-100 cursor-pointer"
                >
                  <ImageDown className="h-3.5 w-3.5" />
                  <span>Area-Wise PNG</span>
                </button>
              </div>
              {renderGroupedRows(depotWiseRows, 'No depot records found.', true, true)}
            </div>
          )}

          {/* 3. ASM Depot Wise Report */}
          {selectedCategory === 'asm_depot_wise' && (
            <div className="flex-1 flex flex-col p-4 sm:p-5 space-y-3">
              <div className="no-print flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadGroupedSummaryPng({
                      selectedMonth,
                      reportTitle: 'ASM Depot Wise Report',
                      rows: asmDepotRows,
                      allScopedItems,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-black hover:bg-slate-100 cursor-pointer"
                >
                  <ImageDown className="h-3.5 w-3.5" />
                  <span>Group / Depot PNG</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadGroupedSummaryPng({
                      selectedMonth,
                      reportTitle: 'ASM Depot Wise — Area Summary',
                      rows: areaRoleReport.rows,
                      allScopedItems,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-black hover:bg-slate-100 cursor-pointer"
                >
                  <ImageDown className="h-3.5 w-3.5" />
                  <span>Area-Wise PNG</span>
                </button>
              </div>
              {renderGroupedRows(asmDepotRows, 'No depot records found.', true, true)}
            </div>
          )}

          {/* 4. ASM Name Wise Report */}
          {selectedCategory === 'asm_name_wise' && (
            <div className="flex-1 flex flex-col p-4 sm:p-5 space-y-4">
              <div className="no-print flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 rounded-lg bg-slate-50 p-1 border border-slate-200">
                  {(
                    [
                      { id: 'depot_team', label: 'Including Depot Team' },
                      { id: 'asm_direct', label: 'ASM Direct Only' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAsmNameScope(opt.id)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                        asmNameScope === opt.id ? 'bg-sky-50 text-black' : 'text-black'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {asmNameReport.fallbackNotice && (
                  <p className="text-xs text-black">{asmNameReport.fallbackNotice}</p>
                )}
              </div>
              {renderGroupedRows(
                asmNameReport.rows,
                'No ASM records found.',
                asmNameScope === 'depot_team',
                false,
                true
              )}
            </div>
          )}

          {/* 5. RSM / RSC / AM Area Report */}
          {(selectedCategory === 'rsm_wise' ||
            selectedCategory === 'rsc_wise' ||
            selectedCategory === 'am_wise') && (
            <div className="flex-1 flex flex-col p-4 sm:p-5 space-y-4">
              <div className="no-print flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-50 p-1 border border-slate-200 w-fit">
                  {(
                    [
                      { id: 'RSM', label: 'RSM' },
                      { id: 'RSC', label: 'RSC' },
                      { id: 'AM', label: 'AM' },
                      { id: 'ALL', label: 'All Areas' },
                    ] as const
                  ).map((role) => (
                    <button
                      key={role.id}
                      type="button"
                      onClick={() => setRoleOverride({ category: selectedCategory, role: role.id })}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                        areaRoleFilter === role.id ? 'bg-sky-50 text-black' : 'text-black'
                      }`}
                    >
                      {role.label}
                    </button>
                  ))}
                </div>
                {areaRoleReport.fallbackShowingAllAreas && (
                  <p className="text-xs text-black">
                    No members with {areaRoleFilter} designation yet — showing all areas.
                  </p>
                )}
              </div>
              {renderGroupedRows(areaRoleReport.rows, 'No area records found.')}
            </div>
          )}

          {/* 6. Region Wise Report */}
          {selectedCategory === 'region_wise' && (
            <div className="flex-1 flex flex-col p-4 sm:p-5">
              {renderGroupedRows(regionRows, 'No region / depot records found.', true, true)}
            </div>
          )}

          {/* 7. DA (2%) Commission */}
          {selectedCategory === 'da_commission' && (
            <div className="flex-1 flex flex-col p-4 sm:p-5">
              {daSummaries.length === 0 ? (
                <p className="py-8 text-center text-sm text-black">
                  No DA / Distribution members found. Add a DA member under Settings → Distribution Member.
                </p>
              ) : (() => {
                const daPage = paginateRows(daSummaries, 'da_commission');
                return (
                <div className="flex-1 flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white">
                  <div className="flex-1 min-h-[calc(100dvh-245px)] overflow-auto">
                  <table className="w-full border-collapse text-left text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-slate-50 text-xs font-semibold text-black">
                        <th className="border-b border-r border-slate-200 px-3 py-2.5">DA Member</th>
                        <th className="border-b border-r border-slate-200 px-3 py-2.5">Matched Code</th>
                        <th className="border-b border-r border-slate-200 px-3 py-2.5 text-right">Members</th>
                        <th className="border-b border-r border-slate-200 px-3 py-2.5 text-right">Total TP+VAT</th>
                        <th className="border-b border-slate-200 px-3 py-2.5 text-right">2% Commission</th>
                      </tr>
                    </thead>
                    <tbody>
                      {daPage.paginatedItems.map((da) => {
                        const isDa =
                          isDaDesignation(da.daMember.designation) ||
                          isDaDesignation(da.daMember.role);
                        return (
                          <tr key={da.daMember.id} className="hover:bg-slate-100/80">
                            <td className="border-b border-r border-slate-200 px-3 py-2.5 font-semibold text-black whitespace-nowrap">
                              {da.daMember.name} ({da.daMember.code || da.daMember.designation || 'DA'})
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2.5 text-xs text-black whitespace-nowrap">
                              {da.area || da.daMember.designation || 'Unassigned'}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                              {isDa ? da.mpoRows.length : '—'}
                            </td>
                            <td className="border-b border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                              {isDa ? formatTaka(da.totalMpoTpPlusVatSales) : '—'}
                            </td>
                            <td className="border-b border-slate-200 px-3 py-2.5 text-right font-mono-num font-bold text-black whitespace-nowrap">
                              {isDa ? formatTaka(da.totalTwoPercentCommission) : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  </div>
                  <TablePaginationBar
                    totalItems={daPage.totalItems}
                    page={daPage.page}
                    pageSize={daPage.pageSize}
                    onPageChange={daPage.onPageChange}
                    onPageSizeChange={daPage.onPageSizeChange}
                    className="mt-auto"
                  />
                </div>
                );
              })()}
            </div>
          )}

          {/* 8. Monthly Sales Sheet */}
          {selectedCategory === 'sales_sheet' && (
            <div className="flex-1 flex flex-col p-4 sm:p-5">
              {monthlyAnalytics.scopedSales.length === 0 ? (
                <p className="py-8 text-center text-sm text-black">
                  No monthly sales records found for {scope === 'selected_month' ? formatDisplayMonth(selectedMonth) : 'All Time'}.
                </p>
              ) : (
                <>
                  <div className="no-print flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div>{renderRoleColorLegend(false)}</div>
                    {monthlyAnalytics.availableSalesDepots.length > 0 && (
                      <select
                        aria-label="Filter sales sheet by Depot"
                        value={monthlyAnalytics.effectiveSalesDepot}
                        onChange={(e) => setSalesDepotFilter(e.target.value)}
                        className="mb-3 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-black focus:border-sky-500 focus:outline-none min-h-[34px] cursor-pointer"
                      >
                        {monthlyAnalytics.availableSalesDepots.map((d) => (
                          <option key={d.key} value={d.key}>
                            {d.label} Depot ({d.count})
                          </option>
                        ))}
                        <option value="ALL">
                          All Depots ({monthlyAnalytics.allScopedSalesCount})
                        </option>
                      </select>
                    )}
                  </div>
                  {(() => {
                    const salesPage = paginateRows(monthlyAnalytics.scopedSales, 'sales_sheet');
                    return (
                    <div className="flex-1 flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white">
                    <div className="flex-1 min-h-[calc(100dvh-245px)] overflow-auto bg-slate-50">
                    <table className="w-full border-separate border-spacing-0 text-left text-xs">
                      <thead>
                        <tr className="bg-sky-50 text-black font-bold">
                          <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-center whitespace-nowrap">SN</th>
                          {scope === 'all_time' && (
                            <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">Month</th>
                          )}
                          <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">Employee Name</th>
                          <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">Code</th>
                          <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">Designation</th>
                          <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">Zone</th>
                          <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">Area</th>
                          <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">Sale Value</th>
                          <th className="sticky top-0 z-20 bg-sky-50 border-b border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">Sales TP</th>
                        </tr>
                      </thead>
                      <tbody>
                        {salesPage.paginatedItems.map((s, idx) => {
                          const roleStyle = getRoleRowStyle(s.designation);
                          const isLeaderTier =
                            roleStyle.tier === 'AM' ||
                            roleStyle.tier === 'ASM' ||
                            roleStyle.tier === 'RSC' ||
                            roleStyle.tier === 'RSM';
                          return (
                            <tr key={s.id} className={`${roleStyle.trClass} transition-colors`}>
                              <td
                                className={`border-b border-r border-slate-200 px-2.5 py-2 text-center font-mono-num text-black whitespace-nowrap ${roleStyle.firstCellBorderClass}`}
                              >
                                {salesPage.startIndex + idx + 1}
                              </td>
                              {scope === 'all_time' && (
                                <td className="border-b border-r border-slate-200 px-3 py-2 font-mono-num text-black whitespace-nowrap">
                                  {s.yearMonth}
                                </td>
                              )}
                              <td className="border-b border-r border-slate-200 px-3 py-2 font-medium text-black whitespace-nowrap">
                                {s.name || '-'}
                              </td>
                              <td className="border-b border-r border-slate-200 px-3 py-2 font-mono-num text-black whitespace-nowrap">
                                {s.code || '-'}
                              </td>
                              <td className="border-b border-r border-slate-200 px-3 py-2 whitespace-nowrap">
                                {isLeaderTier ? (
                                  <span
                                    className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold ${roleStyle.badgeClass}`}
                                  >
                                    {s.designation || '-'}
                                  </span>
                                ) : (
                                  <span className="text-black">{s.designation || '-'}</span>
                                )}
                              </td>
                              <td className="border-b border-r border-slate-200 px-3 py-2 text-black whitespace-nowrap">
                                {s.zone || '-'}
                              </td>
                              <td className="border-b border-r border-slate-200 px-3 py-2 text-black whitespace-nowrap">
                                {s.area || ''}
                              </td>
                              <td className="border-b border-r border-slate-200 px-3 py-2 text-right font-mono-num font-semibold text-black whitespace-nowrap">
                                {(Number(s.tpPlusVat) || 0).toLocaleString('en-IN', {
                                  maximumFractionDigits: 2,
                                })}
                              </td>
                              <td className="border-b border-slate-200 px-3 py-2 text-right font-mono-num text-black whitespace-nowrap">
                                {(Number(s.tpSales) || 0).toLocaleString('en-IN', {
                                  minimumFractionDigits: (Number(s.tpSales) || 0) % 1 === 0 ? 0 : 2,
                                  maximumFractionDigits: 2,
                                })}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-slate-50 font-bold text-black">
                          <td
                            colSpan={scope === 'all_time' ? 7 : 6}
                            className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-200 px-3 py-2.5 text-right text-xs text-black"
                          >
                            {`Total (${monthlyAnalytics.scopedSales.length} rows)`}
                          </td>
                          <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                            {monthlyAnalytics.tpPlusVat.toLocaleString('en-IN', {
                              maximumFractionDigits: 2,
                            })}
                          </td>
                          <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-slate-200 px-3 py-2.5 text-right font-mono-num text-black whitespace-nowrap">
                            {monthlyAnalytics.tpSales.toLocaleString('en-IN', {
                              minimumFractionDigits: monthlyAnalytics.tpSales % 1 === 0 ? 0 : 2,
                              maximumFractionDigits: 2,
                            })}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                    </div>
                    <TablePaginationBar
                      totalItems={salesPage.totalItems}
                      page={salesPage.page}
                      pageSize={salesPage.pageSize}
                      onPageChange={salesPage.onPageChange}
                      onPageSizeChange={salesPage.onPageSizeChange}
                      className="mt-auto"
                    />
                    </div>
                    );
                  })()}
                </>
              )}
            </div>
          )}

          {/* 9. MPO Return List (Month-Wise) */}
          {selectedCategory === 'mpo_return_list' && (
            <MpoReturnListReport
              members={members}
              monthlySales={monthlySales}
              defaultMonth={selectedMonth}
              activeDateRange={activeDateRange}
              headerTitle={activeCategoryMeta.title}
              headerIcon={<activeCategoryMeta.Icon className="h-4 w-4 text-black" />}
              onOpenReportsMenu={onOpenReportsPopup}
              onChangeMonth={(nextMonth) => {
                if (nextMonth) onSelectMonth?.(nextMonth);
              }}
            />
          )}
        </section>
      </div>
    </div>
  );
};
