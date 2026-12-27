import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  FileSpreadsheet,
  Filter,
  ImageDown,
  Loader2,
  Mail,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  DepotDetailEmployeeRow,
  DepotDetailReportData,
  DepotSheetSubTab,
  EmployeeSheetAdjustment,
  Member,
  MemberTakaJoma,
  MonthlySalesRecord,
  ReportScope,
  TakaJomaStatus,
} from '../types/depot';
import { TablePaginationBar, useTablePagination } from './TablePaginationBar';
import {
  buildDepotDetailReport,
  isAmDesignation,
  isDepotLeaderDesignation,
  isMpoDesignation,
  normalizeCodeKey,
  selectMpoOnlyTarget,
} from '../utils/depotCalculators';
import {
  downloadDateWiseBankLogPng,
  downloadDayWiseCollectionMatrixPng,
  downloadDepotDetailExcelWorkbook,
  downloadEmployeeDuesCollectionPng,
} from '../utils/depotDetailExporter';
import {
  ActiveDateRange,
  DateRangeCalendarPicker,
} from './DateRangeCalendarPicker';
import { ReportMailModal } from './ReportMailModal';
import { refreshDriveAccessTokenSilently } from '../services/cloudSync';
import {
  ReportMailConfig,
  buildRangpurDailyReportEmail,
  getDhakaNowInfo,
  readReportMailConfig,
  sendGmailReportEmail,
  writeReportMailConfig,
} from '../services/reportMailService';

const ADJ_STORAGE_PREFIX = 'rangpur_depot_sheet_adj_v1';
const SALARY_COL_LABEL_KEY = 'rangpur_depot_salary_col_label_v1';
const DEFAULT_SALARY_COL_LABEL = 'Salary';

function getSalaryColLabelStorageKey(monthKey: string): string {
  return `${SALARY_COL_LABEL_KEY}:${monthKey || 'ALL'}`;
}

function loadSalaryColLabel(monthKey: string): string {
  try {
    const raw = (localStorage.getItem(getSalaryColLabelStorageKey(monthKey)) || '').trim();
    return raw || DEFAULT_SALARY_COL_LABEL;
  } catch {
    return DEFAULT_SALARY_COL_LABEL;
  }
}

function saveSalaryColLabel(monthKey: string, label: string): string {
  const clean = label.trim().slice(0, 32) || DEFAULT_SALARY_COL_LABEL;
  const key = getSalaryColLabelStorageKey(monthKey);
  try {
    if (clean === DEFAULT_SALARY_COL_LABEL) {
      const existing = (localStorage.getItem(key) || '').trim();
      if (existing && existing !== DEFAULT_SALARY_COL_LABEL) {
        localStorage.setItem(key, DEFAULT_SALARY_COL_LABEL);
      } else {
        localStorage.removeItem(key);
      }
    } else {
      localStorage.setItem(key, clean);
    }
  } catch {
    // Ignore storage errors
  }
  return clean;
}

function loadMonthAdjustments(
  monthKey: string
): Record<string, EmployeeSheetAdjustment> {
  try {
    const raw = localStorage.getItem(`${ADJ_STORAGE_PREFIX}:${monthKey}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, EmployeeSheetAdjustment>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function loadAllMonthAdjustments(): Record<
  string,
  Record<string, EmployeeSheetAdjustment>
> {
  const result: Record<string, Record<string, EmployeeSheetAdjustment>> = {};
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(`${ADJ_STORAGE_PREFIX}:`)) continue;
      const monthKey = k.slice(ADJ_STORAGE_PREFIX.length + 1);
      if (!monthKey) continue;
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Record<string, EmployeeSheetAdjustment>;
      if (parsed && typeof parsed === 'object') {
        result[monthKey] = parsed;
      }
    }
  } catch {
    // Ignore storage errors
  }
  return result;
}

function saveMonthAdjustments(
  monthKey: string,
  map: Record<string, EmployeeSheetAdjustment>
): void {
  try {
    if (Object.keys(map).length === 0) {
      localStorage.removeItem(`${ADJ_STORAGE_PREFIX}:${monthKey}`);
    } else {
      localStorage.setItem(`${ADJ_STORAGE_PREFIX}:${monthKey}`, JSON.stringify(map));
    }
  } catch {
    // Ignore quota errors
  }
}

function fmtNum(val: number, blankIfZero = false): string {
  const n = Number(val) || 0;
  if (blankIfZero && n === 0) return '';
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: n % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

function getDisplayOpeningBalance(row: DepotDetailEmployeeRow): number {
  return Math.abs(Number(row.duesBalance) || 0) < 0.005 ? 0 : row.openingBalance;
}

function getDisplayTotal(row: DepotDetailEmployeeRow): number {
  return Math.abs(Number(row.duesBalance) || 0) < 0.005 ? 0 : row.total;
}

function getActualRowCollection(row: DepotDetailEmployeeRow): number {
  const dailySum = Object.values(row.dailyAmounts || {}).reduce(
    (acc, val) => acc + (Number(val) || 0),
    0
  );
  if (dailySum > 0) return dailySum;
  return Number(row.rawBankCollection ?? 0);
}

interface DepotWiseDetailReportProps {
  members: Member[];
  monthlySales: MonthlySalesRecord[];
  submissions: MemberTakaJoma[];
  selectedMonth: string;
  scope: ReportScope;
  onSelectMonth?: (nextMonth: string) => void;
  onChangeScope?: (nextScope: ReportScope) => void;
  onNavigateToDeposits?: () => void;
  controlledDepotKey?: string;
  onControlledDepotChange?: (nextKey: string) => void;
  onUpdateDeposit?: (
    id: string,
    patch: {
      date?: string;
      code?: string;
      name?: string;
      bankName?: string;
      amount?: number;
      note?: string;
    }
  ) => Promise<void>;
  onUpdateDepositStatus?: (id: string, nextStatus: TakaJomaStatus) => Promise<void>;
  onDeleteDeposit?: (id: string) => Promise<void>;
  adjResetNonce?: number;
  onSheetPrefsChange?: () => void;
}

export const DepotWiseDetailReport: React.FC<DepotWiseDetailReportProps> = ({
  members,
  monthlySales,
  submissions,
  selectedMonth,
  scope,
  onSelectMonth,
  onChangeScope,
  onNavigateToDeposits,
  controlledDepotKey,
  onControlledDepotChange,
  onUpdateDeposit,
  onUpdateDepositStatus,
  onDeleteDeposit,
  adjResetNonce = 0,
  onSheetPrefsChange,
}) => {
  const [activeSheet, setActiveSheet] = useState<DepotSheetSubTab>('employee_dues');
  const [internalDepotFilterKey, setInternalDepotFilterKey] = useState<string>('ALL');
  const depotFilterKey = controlledDepotKey !== undefined ? controlledDepotKey : internalDepotFilterKey;
  const setDepotFilterKey = (nextKey: string) => {
    if (onControlledDepotChange) {
      onControlledDepotChange(nextKey);
    } else {
      setInternalDepotFilterKey(nextKey);
    }
  };
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [logProfileFilter, setLogProfileFilter] = useState<string>('ALL');
  const [profileMenuOpen, setProfileMenuOpen] = useState<boolean>(false);
  const [profileMenuSearch, setProfileMenuSearch] = useState<string>('');
  const [profileMenuPos, setProfileMenuPos] = useState<{ top: number; left: number } | null>(null);
  const profileFilterBtnRef = useRef<HTMLButtonElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const [editAdjustments, setEditAdjustments] = useState<boolean>(false);
  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [logDraft, setLogDraft] = useState<{
    date: string;
    bankName: string;
    amount: string;
    code: string;
    name: string;
    note: string;
  } | null>(null);
  const [savingLogRow, setSavingLogRow] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [isMailModalOpen, setIsMailModalOpen] = useState(false);
  const [mailConfig, setMailConfig] = useState<ReportMailConfig>(() => readReportMailConfig());
  const autoMailBusyRef = useRef(false);

  const [activeDateRange, setActiveDateRange] = useState<ActiveDateRange | null>(null);
  const internalRangeChangeRef = useRef(false);

  // Clear custom/preset date range if user changes month/scope from the outer global header
  useEffect(() => {
    if (internalRangeChangeRef.current) {
      internalRangeChangeRef.current = false;
      return;
    }
    setActiveDateRange(null);
  }, [selectedMonth, scope]);

  const storageMonthKey = activeDateRange
    ? activeDateRange.start.slice(0, 7)
    : scope === 'selected_month' && selectedMonth
      ? selectedMonth
      : 'ALL';

  const [salaryColLabel, setSalaryColLabel] = useState<string>(() =>
    loadSalaryColLabel(storageMonthKey)
  );
  const [editingSalaryLabel, setEditingSalaryLabel] = useState<boolean>(false);
  const [salaryLabelDraft, setSalaryLabelDraft] = useState<string>(() =>
    loadSalaryColLabel(storageMonthKey)
  );

  const [adjustmentsMap, setAdjustmentsMap] = useState<
    Record<string, Record<string, EmployeeSheetAdjustment>>
  >(() => loadAllMonthAdjustments());

  useEffect(() => {
    const nextSalaryLabel = loadSalaryColLabel(storageMonthKey);
    setSalaryColLabel(nextSalaryLabel);
    setSalaryLabelDraft(nextSalaryLabel);
    setEditingSalaryLabel(false);
  }, [storageMonthKey, adjResetNonce]);

  useEffect(() => {
    if (adjResetNonce > 0) {
      setAdjustmentsMap(loadAllMonthAdjustments());
      setEditAdjustments(false);
    }
  }, [adjResetNonce]);

  const currentAdjustments = useMemo(() => {
    if (adjustmentsMap[storageMonthKey]) {
      return adjustmentsMap[storageMonthKey];
    }
    return loadMonthAdjustments(storageMonthKey);
  }, [adjustmentsMap, storageMonthKey]);

  const updateRowAdjustment = (
    row: DepotDetailEmployeeRow,
    field: keyof EmployeeSheetAdjustment,
    rawValue: string
  ) => {
    const key = normalizeCodeKey(row.code) || `id:${row.memberId}`;
    const cleaned = rawValue.replace(/,/g, '').trim();

    setAdjustmentsMap((prev) => {
      const existingMonth = prev[storageMonthKey] ?? loadMonthAdjustments(storageMonthKey);
      const existingEntry: EmployeeSheetAdjustment = { ...(existingMonth[key] || {}) };
      if (cleaned === '') {
        delete existingEntry[field];
      } else {
        const numeric = Number.parseFloat(cleaned);
        existingEntry[field] = Number.isFinite(numeric) ? numeric : 0;
      }
      const nextMonth: Record<string, EmployeeSheetAdjustment> = {
        ...existingMonth,
        [key]: existingEntry,
      };
      if (Object.keys(existingEntry).length === 0) {
        delete nextMonth[key];
      }
      saveMonthAdjustments(storageMonthKey, nextMonth);
      onSheetPrefsChange?.();
      return {
        ...prev,
        [storageMonthKey]: nextMonth,
      };
    });
  };

  const reportData: DepotDetailReportData = useMemo(
    () =>
      buildDepotDetailReport({
        members,
        monthlySales,
        submissions,
        selectedMonth,
        scope,
        dateRange: activeDateRange
          ? { start: activeDateRange.start, end: activeDateRange.end }
          : undefined,
        depotFilterKey,
        adjustmentsByCode: currentAdjustments,
        adjustmentsByMonth: adjustmentsMap,
      }),
    [
      members,
      monthlySales,
      submissions,
      selectedMonth,
      scope,
      activeDateRange,
      depotFilterKey,
      currentAdjustments,
      adjustmentsMap,
    ]
  );

  const hasAnyOpeningBalance = useMemo(
    () => reportData.rows.some((r) => Math.abs(r.openingBalance) > 0.001),
    [reportData.rows]
  );

  // In Sheet 1 & Sheet 2, show every entry with any non-zero Opening Balance, Sales,
  // Bank Collection, or adjustment (and keep all rows visible while editing Opening/Adjustments
  // or when no row has an Opening Balance yet).
  const visibleSheetData = useMemo(() => {
    if (editAdjustments || !hasAnyOpeningBalance) {
      return reportData;
    }
    const hasActivity = (r: DepotDetailEmployeeRow) =>
      Math.abs(r.openingBalance) > 0.001 ||
      Math.abs(r.sales) > 0.001 ||
      Math.abs(r.bankCollection) > 0.001 ||
      Math.abs(r.rawBankCollection ?? 0) > 0.001 ||
      Math.abs(r.returnAmt) > 0.001 ||
      Math.abs(r.salaryAmt) > 0.001 ||
      Math.abs(r.settlementAmt) > 0.001 ||
      Math.abs(r.othersAmt) > 0.001;
    const rows = reportData.rows.filter(hasActivity);
    const regionSummaryRows = reportData.regionSummaryRows.filter(hasActivity);
    const memberRowsOnly = rows.filter((r) => r.rowKind === 'member');
    const hasExplicitMpo = memberRowsOnly.some((r) => isMpoDesignation(r.designation));
    const hasHierarchy = hasExplicitMpo || rows.some((r) => r.rowKind !== 'member');
    const mpoGrandRows = selectMpoOnlyTarget(memberRowsOnly, hasExplicitMpo, hasHierarchy);

    const allDateTotals: Record<string, number> = {};
    for (const col of reportData.dateColumns) {
      allDateTotals[col.isoDate] = mpoGrandRows.reduce(
        (acc, r) => acc + (r.dailyAmounts[col.isoDate] || 0),
        0
      );
    }

    return {
      ...reportData,
      rows,
      regionSummaryRows,
      allDateTotals,
      grandTotalCollection: mpoGrandRows.reduce((a, r) => a + r.bankCollection, 0),
      totalOpeningBalance: mpoGrandRows.reduce(
        (a, r) => a + getDisplayOpeningBalance(r),
        0
      ),
      totalSales: mpoGrandRows.reduce((a, r) => a + r.sales, 0),
      totalCombined: mpoGrandRows.reduce((a, r) => a + getDisplayTotal(r), 0),
      totalReturn: mpoGrandRows.reduce((a, r) => a + r.returnAmt, 0),
      totalSalary: mpoGrandRows.reduce((a, r) => a + r.salaryAmt, 0),
      totalSettlement: mpoGrandRows.reduce((a, r) => a + r.settlementAmt, 0),
      totalOthers: mpoGrandRows.reduce((a, r) => a + r.othersAmt, 0),
      totalDuesBalance: mpoGrandRows.reduce((a, r) => a + r.duesBalance, 0),
    };
  }, [reportData, editAdjustments, hasAnyOpeningBalance]);

  const normalizedSearch = searchQuery.trim().toLowerCase();

  const filteredRows = useMemo(() => {
    if (!normalizedSearch) return visibleSheetData.rows;
    return visibleSheetData.rows.filter(
      (r) =>
        r.code.toLowerCase().includes(normalizedSearch) ||
        r.name.toLowerCase().includes(normalizedSearch) ||
        r.area.toLowerCase().includes(normalizedSearch) ||
        r.designation.toLowerCase().includes(normalizedSearch)
    );
  }, [visibleSheetData.rows, normalizedSearch]);

  const sheet2TopGrandTotal = useMemo(
    () =>
      reportData.dateColumns.reduce(
        (acc, col) => acc + (visibleSheetData.allDateTotals[col.isoDate] || 0),
        0
      ),
    [reportData.dateColumns, visibleSheetData.allDateTotals]
  );

  const sheet2FooterTotals = useMemo(() => {
    if (!normalizedSearch) {
      return {
        byDate: visibleSheetData.allDateTotals,
        grandTotal: sheet2TopGrandTotal,
      };
    }
    const membersOnly = filteredRows.filter((r) => r.rowKind === 'member');
    const hasExplicitMpo = membersOnly.some((r) => isMpoDesignation(r.designation));
    const hasHierarchy = hasExplicitMpo || filteredRows.some((r) => r.rowKind !== 'member');
    const target = selectMpoOnlyTarget(membersOnly, hasExplicitMpo, hasHierarchy);
    const byDate: Record<string, number> = {};
    let grandTotal = 0;
    for (const col of reportData.dateColumns) {
      const colSum = target.reduce((acc, r) => acc + (r.dailyAmounts[col.isoDate] || 0), 0);
      byDate[col.isoDate] = colSum;
      grandTotal += colSum;
    }
    return { byDate, grandTotal };
  }, [normalizedSearch, filteredRows, visibleSheetData, sheet2TopGrandTotal, reportData.dateColumns]);

  const availableLogProfiles = useMemo(() => {
    const names = new Set<string>();
    for (const r of reportData.dateLogRows) {
      const label = r.profile?.trim();
      if (label && label !== '-') names.add(label);
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [reportData.dateLogRows]);

  const menuFilteredProfiles = useMemo(() => {
    const q = profileMenuSearch.trim().toLowerCase();
    if (!q) return availableLogProfiles;
    return availableLogProfiles.filter((name) => name.toLowerCase().includes(q));
  }, [availableLogProfiles, profileMenuSearch]);

  useEffect(() => {
    if (logProfileFilter !== 'ALL' && !availableLogProfiles.includes(logProfileFilter)) {
      setLogProfileFilter('ALL');
    }
  }, [availableLogProfiles, logProfileFilter]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        profileMenuRef.current?.contains(target) ||
        profileFilterBtnRef.current?.contains(target)
      ) {
        return;
      }
      setProfileMenuOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileMenuOpen(false);
    };
    const handleScrollOrResize = () => setProfileMenuOpen(false);
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [profileMenuOpen]);

  const toggleProfileFilterMenu = () => {
    if (profileMenuOpen) {
      setProfileMenuOpen(false);
      return;
    }
    const rect = profileFilterBtnRef.current?.getBoundingClientRect();
    if (rect) {
      const menuWidth = 220;
      const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth));
      setProfileMenuPos({ top: rect.bottom + 6, left });
    }
    setProfileMenuSearch('');
    setProfileMenuOpen(true);
  };

  const filteredLogRows = useMemo(() => {
    const matched = reportData.dateLogRows.filter((r) => {
      if (logProfileFilter !== 'ALL' && r.profile.trim() !== logProfileFilter) {
        return false;
      }
      if (!normalizedSearch) return true;
      return (
        r.code.toLowerCase().includes(normalizedSearch) ||
        r.profile.toLowerCase().includes(normalizedSearch) ||
        r.bankAndBranch.toLowerCase().includes(normalizedSearch) ||
        r.regionName.toLowerCase().includes(normalizedSearch) ||
        r.displayDate.toLowerCase().includes(normalizedSearch)
      );
    });

    let lastIso = '';
    return matched.map((row) => {
      const showDateLabel = row.isoDate !== lastIso;
      lastIso = row.isoDate;
      return showDateLabel === row.showDateLabel ? row : { ...row, showDateLabel };
    });
  }, [reportData.dateLogRows, normalizedSearch, logProfileFilter]);

  const filteredLogTotal = useMemo(
    () => filteredLogRows.reduce((acc, r) => acc + r.amount, 0),
    [filteredLogRows]
  );

  const sheetRowsPagination = useTablePagination(filteredRows, 20);
  const logRowsPagination = useTablePagination(filteredLogRows, 20);


  const hasActiveLogFilter = logProfileFilter !== 'ALL';

  const startEditLogRow = (entry: (typeof filteredLogRows)[number]) => {
    const rawSub = submissions.find((s) => s.id === entry.id);
    setEditingLogId(entry.id);
    setLogDraft({
      date: rawSub?.date || entry.isoDate,
      bankName: rawSub?.bankName || entry.bankAndBranch,
      amount: String(rawSub?.amount ?? entry.amount),
      code: rawSub?.code || entry.code || '',
      name: rawSub?.name || entry.profile || '',
      note: rawSub?.note || entry.remarks || '',
    });
  };

  const handleLogDraftCodeChange = (nextCode: string) => {
    const ck = normalizeCodeKey(nextCode);
    const matchedMember = ck
      ? members.find((m) => normalizeCodeKey(m.code) === ck)
      : undefined;
    const matchedSale =
      !matchedMember && ck
        ? monthlySales.find((s) => normalizeCodeKey(s.code) === ck)
        : undefined;
    const autoName = matchedMember?.name || matchedSale?.name;
    setLogDraft((prev) =>
      prev
        ? {
            ...prev,
            code: nextCode,
            ...(autoName ? { name: autoName } : {}),
          }
        : prev
    );
  };

  const saveEditLogRow = async () => {
    if (!editingLogId || !logDraft || !onUpdateDeposit || savingLogRow) return;
    setSavingLogRow(true);
    try {
      await onUpdateDeposit(editingLogId, {
        date: logDraft.date,
        bankName: logDraft.bankName,
        amount: Math.max(0, Number.parseFloat(logDraft.amount) || 0),
        code: logDraft.code,
        name: logDraft.name,
        note: logDraft.note,
      });
      setEditingLogId(null);
      setLogDraft(null);
    } finally {
      setSavingLogRow(false);
    }
  };

  const commitSalaryLabel = () => {
    const saved = saveSalaryColLabel(storageMonthKey, salaryLabelDraft);
    setSalaryColLabel(saved);
    setSalaryLabelDraft(saved);
    setEditingSalaryLabel(false);
    onSheetPrefsChange?.();
  };

  const cancelSalaryLabelEdit = () => {
    setSalaryLabelDraft(salaryColLabel);
    setEditingSalaryLabel(false);
  };

  const handleExportAllExcel = async () => {
    if (exportingExcel) return;
    setExportingExcel(true);
    try {
      await downloadDepotDetailExcelWorkbook(visibleSheetData, salaryColLabel);
    } finally {
      setExportingExcel(false);
    }
  };

  const handleExportPng = () => {
    if (activeSheet === 'employee_dues') {
      downloadEmployeeDuesCollectionPng(visibleSheetData, salaryColLabel);
    } else if (activeSheet === 'day_wise_collection') {
      downloadDayWiseCollectionMatrixPng(visibleSheetData);
    } else {
      downloadDateWiseBankLogPng(
        hasActiveLogFilter || normalizedSearch
          ? { ...reportData, dateLogRows: filteredLogRows }
          : reportData
      );
    }
  };

  const getAdjustmentValue = (
    row: DepotDetailEmployeeRow,
    field: keyof EmployeeSheetAdjustment
  ): number => {
    const key = normalizeCodeKey(row.code) || `id:${row.memberId}`;
    const saved = currentAdjustments[key]?.[field];
    if (saved !== undefined) return saved;
    if (field === 'openingBalance') return row.openingBalance;
    if (field === 'returnAmt') return row.returnAmt;
    if (field === 'salaryAmt') return row.salaryAmt;
    if (field === 'settlementAmt') return row.settlementAmt;
    return row.othersAmt;
  };

  // Date group color bands matching Screenshot 3 (soft peach, cyan, lavender, lime-tint, yellow)
  const logBandColors = [
    'bg-[#F9CB9C]',
    'bg-[#9FC5E8]',
    'bg-[#B4A7D6]',
    'bg-[#C6E0B4]',
    'bg-[#FFE599]',
  ];

  const hasAnyRows = reportData.rows.length > 0 || reportData.dateLogRows.length > 0;

  // Sync mail config when cloud prefs reset/update
  useEffect(() => {
    setMailConfig(readReportMailConfig());
  }, [adjResetNonce]);

  // Daily auto-mail check (fires at or after configured Asia/Dhaka time while app is open & signed in)
  useEffect(() => {
    if (!mailConfig.enabled || mailConfig.recipients.length === 0 || !hasAnyRows) return;

    const checkAndSend = async () => {
      if (autoMailBusyRef.current) return;
      const latest = readReportMailConfig();
      if (!latest.enabled || latest.recipients.length === 0) return;

      const now = getDhakaNowInfo();
      if (latest.lastSentDate === now.isoDate) return;
      if (now.hhmm < (latest.sendTime || '09:00')) return;

      const token = await refreshDriveAccessTokenSilently();
      if (!token) return;

      autoMailBusyRef.current = true;
      try {
        const built = buildRangpurDailyReportEmail(reportData, storageMonthKey);
        await sendGmailReportEmail({
          accessToken: token,
          to: latest.recipients,
          subject: built.subject,
          htmlBody: built.htmlBody,
          textBody: built.textBody,
          csvFilename: built.csvFilename,
          csvContent: built.csvContent,
        });
        const updated: ReportMailConfig = {
          ...latest,
          lastSentDate: now.isoDate,
          lastSentAtMs: Date.now(),
          lastError: undefined,
        };
        writeReportMailConfig(updated);
        setMailConfig(updated);
        onSheetPrefsChange?.();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Auto mail failed.';
        const updated: ReportMailConfig = { ...latest, lastError: msg };
        writeReportMailConfig(updated);
        setMailConfig(updated);
      } finally {
        autoMailBusyRef.current = false;
      }
    };

    void checkAndSend();
    const timer = window.setInterval(() => {
      void checkAndSend();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [mailConfig.enabled, mailConfig.sendTime, mailConfig.recipients.length, hasAnyRows, reportData, storageMonthKey, onSheetPrefsChange]);

  return (
    <div className="flex-1 flex flex-col space-y-2">
      {/* Single-Line Serial Control Header */}
      <div className="no-print flex flex-nowrap items-center gap-1.5 overflow-x-auto px-2 sm:px-3 pt-2 pb-1">
        <h3 className="text-xs sm:text-sm font-bold text-black whitespace-nowrap shrink-0">
          {reportData.depotDisplayName} Depot Report
        </h3>

        {/* Compact 3-Sheet Switcher */}
        <div className="inline-flex flex-nowrap items-center gap-0.5 rounded-md border border-slate-200 bg-slate-50 p-0.5 shrink-0">
          {(
            [
              { id: 'employee_dues', label: '1. Employee-wise Dues & Collection' },
              { id: 'day_wise_collection', label: '2. Day Wise Bank Collection' },
              { id: 'date_wise_log', label: '3. Date-wise Bank Collection' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSheet(tab.id)}
              className={`rounded px-1.5 py-0.5 h-[26px] text-[10.5px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeSheet === tab.id
                  ? 'border border-sky-500 bg-sky-100 text-black shadow-2xs'
                  : 'border border-transparent bg-transparent text-black hover:bg-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {onSelectMonth && (
          <div className="shrink-0">
            <DateRangeCalendarPicker
              selectedMonth={selectedMonth}
              scope={scope}
              activeRange={activeDateRange}
              onSelectMonth={(nextYm) => {
                if (nextYm !== selectedMonth) {
                  internalRangeChangeRef.current = true;
                }
                onSelectMonth(nextYm);
              }}
              onChangeScope={(nextScope) => {
                if (nextScope !== scope) {
                  internalRangeChangeRef.current = true;
                }
                onChangeScope?.(nextScope);
              }}
              onChangeRange={(nextRange) => setActiveDateRange(nextRange)}
            />
          </div>
        )}

        {reportData.availableDepots.length > 1 && (
          <select
            aria-label="Select depot for detailed report"
            value={depotFilterKey}
            onChange={(e) => setDepotFilterKey(e.target.value)}
            className="h-[30px] rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] font-medium text-black focus:border-sky-500 focus:outline-none shrink-0 cursor-pointer"
          >
            <option value="ALL">All Region</option>
            {reportData.availableDepots.map((d) => (
              <option key={d.key} value={d.key}>
                {d.label}
              </option>
            ))}
          </select>
        )}

        <div className="relative shrink-0">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-black" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search code / name / area..."
            className="h-[30px] w-36 sm:w-40 rounded-md border border-slate-200 bg-slate-50 pl-6 pr-6 text-[11px] text-black placeholder:text-black focus:border-sky-500 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearchQuery('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-black hover:text-black cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="flex flex-nowrap items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleExportPng}
            disabled={!hasAnyRows}
            title="Sheet PNG"
            aria-label="Sheet PNG"
            className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-md border border-sky-300 bg-slate-50 text-black hover:bg-slate-100 disabled:opacity-50 shrink-0 cursor-pointer"
          >
            <ImageDown className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void handleExportAllExcel()}
            disabled={!hasAnyRows || exportingExcel}
            title={exportingExcel ? 'Downloading Excel (3 Sheets)...' : 'Excel (3 Sheets)'}
            aria-label="Excel (3 Sheets)"
            className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-md border border-emerald-300 bg-slate-50 text-black hover:bg-slate-100 disabled:opacity-50 shrink-0 cursor-pointer"
          >
            {exportingExcel ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setIsMailModalOpen(true)}
            title={
              mailConfig.enabled && mailConfig.recipients.length > 0
                ? `Daily Auto Mail ON (${mailConfig.sendTime} · ${mailConfig.recipients.length})`
                : 'Daily Report Mail Settings'
            }
            aria-label="Daily Report Mail Settings"
            className={`relative inline-flex h-[30px] w-[30px] items-center justify-center rounded-md border bg-slate-50 hover:bg-slate-100 shrink-0 cursor-pointer ${
              mailConfig.enabled && mailConfig.recipients.length > 0
                ? 'border-emerald-300 text-black'
                : 'border-amber-400/45 text-black'
            }`}
          >
            <Mail className="h-3.5 w-3.5" />
            {mailConfig.enabled && mailConfig.recipients.length > 0 && (
              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-emerald-600 border border-white" />
            )}
          </button>

          {activeSheet === 'employee_dues' && hasAnyRows && (
            <button
              type="button"
              onClick={() => setEditAdjustments((v) => !v)}
              title={editAdjustments ? 'Done Editing' : 'Edit Opening / Adjustments'}
              aria-label={editAdjustments ? 'Done Editing' : 'Edit Opening / Adjustments'}
              aria-pressed={editAdjustments}
              className={`inline-flex h-[30px] w-[30px] items-center justify-center rounded-md border shrink-0 cursor-pointer transition-colors ${
                editAdjustments
                  ? 'border-emerald-500 bg-emerald-50 text-black'
                  : 'border-slate-200 bg-slate-50 text-black hover:border-sky-500 hover:bg-slate-100'
              }`}
            >
              {editAdjustments ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Pencil className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>

        {reportData.pendingCount > 0 && (
          <button
            type="button"
            onClick={onNavigateToDeposits}
            className="h-[30px] rounded border border-amber-400/60 bg-amber-50 px-2 text-[10.5px] font-semibold text-black hover:bg-amber-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {reportData.pendingCount} pending (৳{fmtNum(reportData.pendingAmount)})
          </button>
        )}
      </div>

      {!hasAnyRows ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-black">
          No members, sales, or collections found for this period. Add members or submit collections by Code to populate the report.
        </div>
      ) : (
        <>
          {/* SHEET 1: Employee-wise Dues & Collection Report */}
          {activeSheet === 'employee_dues' && (
            <div className="flex-1 flex flex-col rounded-lg border border-slate-400 bg-white text-black shadow-sm overflow-hidden">
              {/* Top Navy Banner */}
              <div className="bg-slate-50 px-4 py-2 text-center border-b border-slate-400">
                <span className="text-sm sm:text-lg font-bold tracking-tight text-[#00B0F0]">
                  Albion Rx Brand {reportData.depotDisplayName} —{' '}
                </span>
                <span className="text-sm sm:text-lg font-bold tracking-tight text-[#FF4D29]">
                  Employee-wise Dues &amp; Collection Report | {reportData.periodTitle}
                </span>
              </div>

              <div className="flex-1 min-h-[calc(100dvh-215px)] overflow-auto">
                <table className="w-full min-w-[980px] border-separate border-spacing-0 text-[11px] sm:text-xs">
                  <thead>
                    <tr className="bg-slate-100 text-black font-bold">
                      <th className="sticky top-0 left-0 z-30 w-[42px] min-w-[42px] max-w-[42px] sm:w-[60px] sm:min-w-[60px] sm:max-w-[60px] bg-slate-50 border-b border-r border-slate-400 px-1 sm:px-2 py-1.5 text-center whitespace-nowrap">
                        Code
                      </th>
                      <th className="sticky top-0 left-[42px] sm:left-[60px] z-30 w-[96px] min-w-[96px] max-w-[96px] sm:w-[168px] sm:min-w-[168px] sm:max-w-[168px] bg-slate-50 border-b border-r border-slate-400 px-1.5 sm:px-2 py-1.5 text-left whitespace-nowrap shadow-[3px_0_6px_rgba(7,26,54,0.35)]">
                        Name
                      </th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-400 px-2 py-1.5 text-center whitespace-nowrap">Designation</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-400 px-2 py-1.5 text-center whitespace-nowrap">Area</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-400 px-2 py-1.5 text-right whitespace-nowrap">Opening Blance</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-400 px-2 py-1.5 text-right whitespace-nowrap">Sales</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-400 px-2 py-1.5 text-right whitespace-nowrap">Total</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-400 px-2 py-1.5 text-right whitespace-nowrap">Return</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-400 px-2 py-1.5 text-right whitespace-nowrap">
                        {editingSalaryLabel ? (
                          <div className="inline-flex items-center justify-end gap-1">
                            <input
                              type="text"
                              autoFocus
                              maxLength={32}
                              value={salaryLabelDraft}
                              onChange={(e) => setSalaryLabelDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitSalaryLabel();
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  cancelSalaryLabelEdit();
                                }
                              }}
                              onBlur={commitSalaryLabel}
                              aria-label="Edit column name"
                              className="w-[88px] rounded border border-sky-500 bg-sky-50 px-1.5 py-0.5 text-right text-[11px] font-semibold text-black outline-none"
                            />
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={commitSalaryLabel}
                              title="Save"
                              aria-label="Save column name"
                              className="inline-flex h-5 w-5 items-center justify-center rounded bg-emerald-100 text-black hover:bg-emerald-600/35 cursor-pointer"
                            >
                              <Check className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={cancelSalaryLabelEdit}
                              title="Cancel"
                              aria-label="Cancel editing column name"
                              className="inline-flex h-5 w-5 items-center justify-center rounded bg-rose-500/20 text-black hover:bg-rose-500/35 cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1">
                            <span>{salaryColLabel}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setSalaryLabelDraft(salaryColLabel);
                                setEditingSalaryLabel(true);
                              }}
                              title={`Edit "${salaryColLabel}" name`}
                              aria-label={`Edit ${salaryColLabel} name`}
                              className="inline-flex h-4 w-4 items-center justify-center rounded text-black hover:bg-white/15 hover:text-black cursor-pointer transition-colors"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-400 px-2 py-1.5 text-right whitespace-nowrap">Settalment</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-400 px-2 py-1.5 text-right whitespace-nowrap">Others</th>
                      <th className="sticky top-0 right-[66px] sm:right-[98px] z-30 w-[72px] min-w-[72px] max-w-[72px] sm:w-[114px] sm:min-w-[114px] sm:max-w-[114px] bg-slate-50 border-b border-l border-r border-slate-400 px-1 sm:px-2 py-1.5 text-right whitespace-normal sm:whitespace-nowrap leading-tight shadow-[-3px_0_6px_rgba(7,26,54,0.35)]">
                        Bank Collection
                      </th>
                      <th className="sticky top-0 right-0 z-30 w-[66px] min-w-[66px] max-w-[66px] sm:w-[98px] sm:min-w-[98px] sm:max-w-[98px] bg-slate-50 border-b border-slate-400 px-1 sm:px-2 py-1.5 text-right text-black whitespace-normal sm:whitespace-nowrap leading-tight">
                        Dues Blance
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sheetRowsPagination.paginatedItems.map((row) => {
                      const isAreaSub = row.rowKind === 'area_subtotal';
                      const isRegionSub = row.rowKind === 'region_subtotal';
                      const isDepotLeader =
                        row.rowKind === 'member' && isDepotLeaderDesignation(row.designation);
                      const isAm =
                        row.rowKind === 'member' &&
                        !isDepotLeader &&
                        isAmDesignation(row.designation);
                      const rowBg = isRegionSub
                        ? 'bg-[#33C5E8] font-bold text-black'
                        : isAreaSub
                          ? 'bg-[#92D050] font-bold text-black'
                          : isDepotLeader
                            ? 'bg-[#9FC5E8] font-semibold text-black hover:bg-[#8AB6E0]'
                            : isAm
                              ? 'bg-[#C6E0B4] font-semibold text-black hover:bg-[#B4D49E]'
                              : 'bg-white text-black hover:bg-slate-50';
                      const stickyCellBg = isRegionSub
                        ? 'bg-[#33C5E8]'
                        : isAreaSub
                          ? 'bg-[#92D050]'
                          : isDepotLeader
                            ? 'bg-[#9FC5E8] group-hover:bg-[#8AB6E0]'
                            : isAm
                              ? 'bg-[#C6E0B4] group-hover:bg-[#B4D49E]'
                              : 'bg-white group-hover:bg-slate-50';
                      const canEditThisRow = editAdjustments && row.rowKind === 'member';

                      return (
                        <tr key={row.rowKey} className={`group ${rowBg}`}>
                          <td
                            title={row.code || '-'}
                            className={`sticky left-0 z-10 w-[42px] min-w-[42px] max-w-[42px] sm:w-[60px] sm:min-w-[60px] sm:max-w-[60px] truncate border-b border-r border-slate-300 px-1 sm:px-2 py-1 text-center font-mono-num whitespace-nowrap ${stickyCellBg}`}
                          >
                            {row.code || '-'}
                          </td>
                          <td
                            title={row.name}
                            className={`sticky left-[42px] sm:left-[60px] z-10 w-[96px] min-w-[96px] max-w-[96px] sm:w-[168px] sm:min-w-[168px] sm:max-w-[168px] truncate border-b border-r border-slate-300 px-1.5 sm:px-2 py-1 text-left whitespace-nowrap shadow-[3px_0_6px_rgba(15,23,42,0.14)] ${stickyCellBg}`}
                          >
                            {row.name}
                          </td>
                          <td className="border-b border-r border-slate-300 px-2 py-1 text-center whitespace-nowrap">
                            {row.designation}
                          </td>
                          <td className="border-b border-r border-slate-300 px-2 py-1 text-center whitespace-nowrap">
                            {row.area || '-'}
                          </td>

                          {/* Opening Balance */}
                          <td className="border-b border-r border-slate-300 px-1.5 py-1 text-right font-mono-num whitespace-nowrap">
                            {canEditThisRow ? (
                              <input
                                key={`${storageMonthKey}:${row.rowKey}:openingBalance:${row.openingBalance}`}
                                type="number"
                                step="any"
                                defaultValue={getAdjustmentValue(row, 'openingBalance') || ''}
                                onBlur={(e) => {
                                  const raw = e.target.value.replace(/,/g, '').trim();
                                  const key = normalizeCodeKey(row.code) || `id:${row.memberId}`;
                                  const hasManualOverride =
                                    currentAdjustments[key]?.openingBalance !== undefined;
                                  const autoVal = row.carriedOpeningBalance ?? row.openingBalance;
                                  if (raw === '') {
                                    if (hasManualOverride) {
                                      updateRowAdjustment(row, 'openingBalance', '');
                                    }
                                    return;
                                  }
                                  const parsed = Number.parseFloat(raw);
                                  if (
                                    row.carriedOpeningBalance !== undefined &&
                                    Number.isFinite(parsed) &&
                                    Math.abs(parsed - row.carriedOpeningBalance) < 0.001
                                  ) {
                                    if (hasManualOverride) {
                                      updateRowAdjustment(row, 'openingBalance', '');
                                    }
                                    return;
                                  }
                                  if (
                                    !hasManualOverride &&
                                    Number.isFinite(parsed) &&
                                    Math.abs(parsed - autoVal) < 0.001
                                  ) {
                                    return;
                                  }
                                  updateRowAdjustment(row, 'openingBalance', e.target.value);
                                }}
                                placeholder="0"
                                className="w-20 rounded border border-slate-400 bg-yellow-50 px-1 py-0.5 text-right text-[11px] font-mono-num text-black focus:border-blue-600 focus:outline-none"
                              />
                            ) : (
                              fmtNum(getDisplayOpeningBalance(row))
                            )}
                          </td>

                          {/* Sales */}
                          <td className="border-b border-r border-slate-300 px-2 py-1 text-right font-mono-num whitespace-nowrap">
                            {isAreaSub || isRegionSub ? fmtNum(row.sales) : fmtNum(row.sales, true)}
                          </td>

                          {/* Total */}
                          <td className="border-b border-r border-slate-300 px-2 py-1 text-right font-mono-num font-bold whitespace-nowrap">
                            {fmtNum(getDisplayTotal(row))}
                          </td>

                          {/* Return, Salary, Settlement, Others */}
                          {(
                            [
                              ['returnAmt', row.returnAmt],
                              ['salaryAmt', row.salaryAmt],
                              ['settlementAmt', row.settlementAmt],
                              ['othersAmt', row.othersAmt],
                            ] as const
                          ).map(([field, val]) => (
                            <td
                              key={field}
                              className="border-b border-r border-slate-300 px-1.5 py-1 text-right font-mono-num whitespace-nowrap"
                            >
                              {canEditThisRow ? (
                                <input
                                  key={`${storageMonthKey}:${row.rowKey}:${field}`}
                                  type="number"
                                  step="any"
                                  defaultValue={getAdjustmentValue(row, field) || ''}
                                  onBlur={(e) => updateRowAdjustment(row, field, e.target.value)}
                                  placeholder="0"
                                  className="w-16 rounded border border-slate-400 bg-yellow-50 px-1 py-0.5 text-right text-[11px] font-mono-num text-black focus:border-blue-600 focus:outline-none"
                                />
                              ) : isAreaSub || isRegionSub ? (
                                fmtNum(val)
                              ) : (
                                fmtNum(val, true)
                              )}
                            </td>
                          ))}

                          {/* Bank Collection (italic for member rows, bold for subtotals, FIFO-adjusted across months) */}
                          <td
                            className={`sticky right-[66px] sm:right-[98px] z-10 w-[72px] min-w-[72px] max-w-[72px] sm:w-[114px] sm:min-w-[114px] sm:max-w-[114px] border-b border-l border-r border-slate-300 px-1 sm:px-2 py-1 text-right font-mono-num whitespace-nowrap shadow-[-3px_0_6px_rgba(15,23,42,0.14)] ${stickyCellBg} ${
                              isAreaSub || isRegionSub ? 'font-bold' : 'italic'
                            }`}
                          >
                            {fmtNum(row.bankCollection)}
                          </td>

                          {/* Dues Balance */}
                          <td
                            className={`sticky right-0 z-10 w-[66px] min-w-[66px] max-w-[66px] sm:w-[98px] sm:min-w-[98px] sm:max-w-[98px] border-b border-slate-300 px-1 sm:px-2 py-1 text-right font-mono-num whitespace-nowrap ${stickyCellBg} ${
                              row.duesBalance < 0
                                ? isDepotLeader || isAm
                                  ? 'text-black font-semibold'
                                  : 'text-black font-semibold'
                                : isRegionSub || isAreaSub
                                  ? 'text-black font-bold'
                                  : isDepotLeader || isAm
                                    ? 'text-black font-semibold'
                                    : 'text-black font-semibold'
                            }`}
                          >
                            {fmtNum(row.duesBalance)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 font-bold text-black">
                      <td
                        colSpan={2}
                        className="sticky bottom-0 left-0 z-30 bg-slate-100 border-t border-r border-slate-400 px-1.5 sm:px-2 py-1.5 text-right whitespace-nowrap shadow-[3px_0_6px_rgba(15,23,42,0.14)]"
                      >
                        Grand Total
                      </td>
                      <td
                        colSpan={2}
                        className="sticky bottom-0 z-20 bg-slate-100 border-t border-r border-slate-400 px-2 py-1.5"
                      />
                      <td className="sticky bottom-0 z-20 bg-slate-100 border-t border-r border-slate-400 px-2 py-1.5 text-right font-mono-num whitespace-nowrap">
                        {fmtNum(visibleSheetData.totalOpeningBalance)}
                      </td>
                      <td className="sticky bottom-0 z-20 bg-slate-100 border-t border-r border-slate-400 px-2 py-1.5 text-right font-mono-num whitespace-nowrap">
                        {fmtNum(visibleSheetData.totalSales)}
                      </td>
                      <td className="sticky bottom-0 z-20 bg-slate-100 border-t border-r border-slate-400 px-2 py-1.5 text-right font-mono-num whitespace-nowrap">
                        {fmtNum(visibleSheetData.totalCombined)}
                      </td>
                      <td className="sticky bottom-0 z-20 bg-slate-100 border-t border-r border-slate-400 px-2 py-1.5 text-right font-mono-num whitespace-nowrap">
                        {fmtNum(visibleSheetData.totalReturn)}
                      </td>
                      <td className="sticky bottom-0 z-20 bg-slate-100 border-t border-r border-slate-400 px-2 py-1.5 text-right font-mono-num whitespace-nowrap">
                        {fmtNum(visibleSheetData.totalSalary)}
                      </td>
                      <td className="sticky bottom-0 z-20 bg-slate-100 border-t border-r border-slate-400 px-2 py-1.5 text-right font-mono-num whitespace-nowrap">
                        {fmtNum(visibleSheetData.totalSettlement)}
                      </td>
                      <td className="sticky bottom-0 z-20 bg-slate-100 border-t border-r border-slate-400 px-2 py-1.5 text-right font-mono-num whitespace-nowrap">
                        {fmtNum(visibleSheetData.totalOthers)}
                      </td>
                      <td className="sticky bottom-0 right-[66px] sm:right-[98px] z-30 w-[72px] min-w-[72px] max-w-[72px] sm:w-[114px] sm:min-w-[114px] sm:max-w-[114px] bg-slate-100 border-t border-l border-r border-slate-400 px-1 sm:px-2 py-1.5 text-right font-mono-num text-black whitespace-nowrap shadow-[-3px_0_6px_rgba(15,23,42,0.14)]">
                        {fmtNum(visibleSheetData.grandTotalCollection)}
                      </td>
                      <td
                        className={`sticky bottom-0 right-0 z-30 w-[66px] min-w-[66px] max-w-[66px] sm:w-[98px] sm:min-w-[98px] sm:max-w-[98px] bg-slate-100 border-t border-slate-400 px-1 sm:px-2 py-1.5 text-right font-mono-num whitespace-nowrap ${
                          visibleSheetData.totalDuesBalance < 0 ? 'text-black' : 'text-black'
                        }`}
                      >
                        {fmtNum(visibleSheetData.totalDuesBalance)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <TablePaginationBar
                totalItems={sheetRowsPagination.totalItems}
                page={sheetRowsPagination.page}
                pageSize={sheetRowsPagination.pageSize}
                onPageChange={sheetRowsPagination.setPage}
                onPageSizeChange={sheetRowsPagination.setPageSize}
                className="mt-auto"
              />
            </div>
          )}

          {/* SHEET 2: Day Wise Bank Collection Matrix */}
          {activeSheet === 'day_wise_collection' && (
            <div className="flex-1 flex flex-col rounded-lg border border-slate-400 bg-white text-black shadow-sm overflow-hidden">
              <div className="bg-slate-50 px-4 py-2 text-center border-b border-slate-400">
                <h4 className="text-sm sm:text-xl font-bold text-black tracking-tight">
                  {reportData.depotDisplayName} Day Wise Bank Collection{' '}
                  {reportData.shortPeriodTitle}
                </h4>
              </div>

              <div className="flex-1 min-h-[calc(100dvh-215px)] overflow-auto">
                <table className="w-full min-w-[820px] border-separate border-spacing-0 text-[11px] sm:text-xs">
                  <thead>
                    {/* Top "All Region Collection" Summary Strip */}
                    <tr className="bg-white font-bold text-black">
                      <th
                        colSpan={2}
                        className="sticky top-0 left-0 z-30 h-[30px] bg-white border-b border-r border-slate-400 px-1.5 sm:px-2 py-1 text-center text-[10px] sm:text-xs whitespace-nowrap truncate shadow-[3px_0_6px_rgba(15,23,42,0.14)]"
                      >
                        All Region Collection
                      </th>
                      <th
                        colSpan={2}
                        className="sticky top-0 z-20 h-[30px] bg-white border-b border-r border-slate-400 px-2 py-1"
                      />
                      {reportData.dateColumns.length === 0 ? (
                        <th className="sticky top-0 z-20 h-[30px] bg-white border-b border-l-2 border-l-slate-600 border-r-2 border-r-slate-600 px-2 py-1 text-right font-mono-num">
                          0
                        </th>
                      ) : (
                        reportData.dateColumns.map((col, colIdx) => (
                          <th
                            key={`top_${col.isoDate}`}
                            className={`sticky top-0 z-20 h-[30px] bg-white border-b border-slate-500 px-2 py-1 text-right font-mono-num whitespace-nowrap ${
                              colIdx === 0 ? 'border-l-2 border-l-slate-600' : ''
                            } ${
                              colIdx === reportData.dateColumns.length - 1
                                ? 'border-r-2 border-r-slate-600'
                                : 'border-r border-r-slate-400'
                            }`}
                          >
                            {fmtNum(visibleSheetData.allDateTotals[col.isoDate] || 0)}
                          </th>
                        ))
                      )}
                      <th className="sticky top-0 right-0 z-30 h-[30px] w-[68px] min-w-[68px] max-w-[68px] sm:w-[96px] sm:min-w-[96px] sm:max-w-[96px] border-b border-l border-slate-400 bg-black px-1.5 sm:px-2.5 py-1 text-right font-mono-num text-xs sm:text-sm font-extrabold text-[#FF3B30] whitespace-nowrap shadow-[-3px_0_6px_rgba(15,23,42,0.22)]">
                        {fmtNum(sheet2TopGrandTotal)}
                      </th>
                    </tr>

                    {/* Double Column Headers */}
                    <tr className="bg-slate-50 font-bold text-black">
                      <th
                        rowSpan={2}
                        className="sticky top-[30px] left-0 z-30 w-[44px] min-w-[44px] max-w-[44px] sm:w-[62px] sm:min-w-[62px] sm:max-w-[62px] bg-slate-50 border-b border-r border-slate-400 px-1 sm:px-2 py-1 text-center whitespace-nowrap"
                      >
                        SL
                      </th>
                      <th
                        rowSpan={2}
                        className="sticky top-[30px] left-[44px] sm:left-[62px] z-30 w-[104px] min-w-[104px] max-w-[104px] sm:w-[172px] sm:min-w-[172px] sm:max-w-[172px] bg-slate-50 border-b border-r border-slate-400 px-1.5 sm:px-2 py-1 text-left sm:text-center whitespace-nowrap shadow-[3px_0_6px_rgba(15,23,42,0.14)]"
                      >
                        Employe Name
                      </th>
                      <th
                        rowSpan={2}
                        className="sticky top-[30px] z-20 bg-slate-50 border-b border-r border-slate-400 px-2 py-1 text-center whitespace-nowrap"
                      >
                        Desig.
                      </th>
                      <th
                        rowSpan={2}
                        className="sticky top-[30px] z-20 bg-slate-50 border-b border-r border-slate-400 px-2 py-1 text-center whitespace-nowrap"
                      >
                        Area
                      </th>
                      <th
                        colSpan={Math.max(1, reportData.dateColumns.length)}
                        className="sticky top-[30px] z-20 h-[26px] bg-slate-100 border-b border-l-2 border-l-slate-600 border-r-2 border-r-slate-600 border-slate-500 px-2 py-1 text-center whitespace-nowrap"
                      >
                        Date Wise Bank Statement
                      </th>
                      <th
                        rowSpan={2}
                        className="sticky top-[30px] right-0 z-30 w-[68px] min-w-[68px] max-w-[68px] sm:w-[96px] sm:min-w-[96px] sm:max-w-[96px] bg-slate-50 border-b border-l border-slate-400 px-1.5 sm:px-2 py-1 text-right whitespace-nowrap shadow-[-3px_0_6px_rgba(15,23,42,0.14)]"
                      >
                        Total
                      </th>
                    </tr>
                    <tr className="bg-slate-50 font-bold text-black">
                      {reportData.dateColumns.length === 0 ? (
                        <th className="sticky top-[56px] z-20 h-[26px] bg-slate-50 border-b border-l-2 border-l-slate-600 border-r-2 border-r-slate-600 border-slate-500 px-2 py-1 text-center whitespace-nowrap">
                          No Deposits
                        </th>
                      ) : (
                        reportData.dateColumns.map((col, colIdx) => (
                          <th
                            key={col.isoDate}
                            className={`sticky top-[56px] z-20 h-[26px] bg-slate-50 border-b border-slate-500 px-2 py-1 text-center whitespace-nowrap ${
                              colIdx === 0 ? 'border-l-2 border-l-slate-600' : ''
                            } ${
                              colIdx === reportData.dateColumns.length - 1
                                ? 'border-r-2 border-r-slate-600'
                                : 'border-r border-r-slate-400'
                            }`}
                          >
                            {col.label}
                          </th>
                        ))
                      )}
                    </tr>
                  </thead>

                  <tbody>
                    {sheetRowsPagination.paginatedItems.map((row) => {
                      const isAreaSub = row.rowKind === 'area_subtotal';
                      const isRegionSub = row.rowKind === 'region_subtotal';
                      const isDepotLeader =
                        row.rowKind === 'member' && isDepotLeaderDesignation(row.designation);
                      const isAm =
                        row.rowKind === 'member' &&
                        !isDepotLeader &&
                        isAmDesignation(row.designation);
                      const rowBg = isRegionSub
                        ? 'bg-[#33C5E8] font-bold text-black'
                        : isAreaSub
                          ? 'bg-[#92D050] font-bold text-black'
                          : isDepotLeader
                            ? 'bg-[#9FC5E8] font-semibold text-black hover:bg-[#8AB6E0]'
                            : isAm
                              ? 'bg-[#C6E0B4] font-semibold text-black hover:bg-[#B4D49E]'
                              : 'bg-white text-black hover:bg-slate-50';
                      const stickyCellBg = isRegionSub
                        ? 'bg-[#33C5E8]'
                        : isAreaSub
                          ? 'bg-[#92D050]'
                          : isDepotLeader
                            ? 'bg-[#9FC5E8] group-hover:bg-[#8AB6E0]'
                            : isAm
                              ? 'bg-[#C6E0B4] group-hover:bg-[#B4D49E]'
                              : 'bg-white group-hover:bg-slate-50';

                      return (
                        <tr key={`mat_${row.rowKey}`} className={`group ${rowBg}`}>
                          <td
                            title={row.code || '-'}
                            className={`sticky left-0 z-10 w-[44px] min-w-[44px] max-w-[44px] sm:w-[62px] sm:min-w-[62px] sm:max-w-[62px] truncate border-b border-r border-slate-400 px-1 sm:px-2 py-1 text-center font-mono-num whitespace-nowrap ${stickyCellBg}`}
                          >
                            {row.code || '-'}
                          </td>
                          <td
                            title={row.name}
                            className={`sticky left-[44px] sm:left-[62px] z-10 w-[104px] min-w-[104px] max-w-[104px] sm:w-[172px] sm:min-w-[172px] sm:max-w-[172px] truncate border-b border-r border-slate-400 px-1.5 sm:px-2 py-1 text-left whitespace-nowrap shadow-[3px_0_6px_rgba(15,23,42,0.14)] ${stickyCellBg}`}
                          >
                            {row.name}
                          </td>
                          <td className="border-b border-r border-slate-400 px-2 py-1 text-center whitespace-nowrap">
                            {row.designation}
                          </td>
                          <td className="border-b border-r border-slate-400 px-2 py-1 text-center whitespace-nowrap">
                            {row.area || '-'}
                          </td>

                          {reportData.dateColumns.length === 0 ? (
                            <td className="border-b border-l-2 border-l-slate-600 border-r-2 border-r-slate-600 border-slate-400 px-2 py-1 text-right font-mono-num">
                              0
                            </td>
                          ) : (
                            reportData.dateColumns.map((col, colIdx) => {
                              const val = row.dailyAmounts[col.isoDate] || 0;
                              return (
                                <td
                                  key={`${row.rowKey}_${col.isoDate}`}
                                  className={`border-b border-slate-400 px-2 py-1 text-right font-mono-num whitespace-nowrap ${
                                    colIdx === 0 ? 'border-l-2 border-l-slate-600' : ''
                                  } ${
                                    colIdx === reportData.dateColumns.length - 1
                                      ? 'border-r-2 border-r-slate-600'
                                      : 'border-r border-r-slate-400'
                                  }`}
                                >
                                  {isAreaSub || isRegionSub ? fmtNum(val) : fmtNum(val, true)}
                                </td>
                              );
                            })
                          )}

                          <td
                            className={`sticky right-0 z-10 w-[68px] min-w-[68px] max-w-[68px] sm:w-[96px] sm:min-w-[96px] sm:max-w-[96px] border-b border-l border-slate-400 px-1.5 sm:px-2 py-1 text-right font-mono-num font-bold whitespace-nowrap shadow-[-3px_0_6px_rgba(15,23,42,0.14)] ${stickyCellBg}`}
                          >
                            {fmtNum(getActualRowCollection(row))}
                          </td>
                        </tr>
                      );
                    })}

                    {/* Spacer + Bottom "All Region Collection" Navy Block matching Screenshot 2 */}
                    {visibleSheetData.regionSummaryRows.length > 0 && (
                      <>
                        <tr>
                          <td
                            colSpan={4 + Math.max(1, reportData.dateColumns.length) + 1}
                            className="h-3 bg-white border-b border-slate-400"
                          />
                        </tr>
                        <tr>
                          <td
                            colSpan={2}
                            className="sticky left-0 z-10 border-b border-r border-slate-400 bg-[#FFFF00] px-1.5 sm:px-2 py-1 text-center text-[10px] sm:text-xs font-bold text-black whitespace-nowrap truncate shadow-[3px_0_6px_rgba(15,23,42,0.14)]"
                          >
                            All Region Collection
                          </td>
                          <td
                            colSpan={2}
                            className="border-b border-r border-slate-400 bg-[#FFFF00]"
                          />
                          <td
                            colSpan={Math.max(1, reportData.dateColumns.length) + 1}
                            className="border-b border-slate-300 bg-white"
                          />
                        </tr>
                        {visibleSheetData.regionSummaryRows.map((reg) => (
                          <tr
                            key={`regsum_${reg.rowKey}`}
                            className="bg-slate-100 text-black font-bold"
                          >
                            <td
                              title={reg.code || '-'}
                              className="sticky left-0 z-10 w-[44px] min-w-[44px] max-w-[44px] sm:w-[62px] sm:min-w-[62px] sm:max-w-[62px] truncate bg-slate-50 border-b border-r border-slate-500 px-1 sm:px-2 py-1 text-center font-mono-num whitespace-nowrap"
                            >
                              {reg.code || '-'}
                            </td>
                            <td
                              title={reg.name}
                              className="sticky left-[44px] sm:left-[62px] z-10 w-[104px] min-w-[104px] max-w-[104px] sm:w-[172px] sm:min-w-[172px] sm:max-w-[172px] truncate bg-slate-50 border-b border-r border-slate-500 px-1.5 sm:px-2 py-1 text-left whitespace-nowrap shadow-[3px_0_6px_rgba(7,26,54,0.4)]"
                            >
                              {reg.name}
                            </td>
                            <td className="border-b border-r border-slate-500 px-2 py-1 text-center whitespace-nowrap">
                              {reg.designation}
                            </td>
                            <td className="border-b border-r border-slate-500 px-2 py-1 text-center whitespace-nowrap">
                              {reg.area || reg.regionName}
                            </td>
                            {reportData.dateColumns.length === 0 ? (
                              <td className="border-b border-l-2 border-l-slate-300 border-r-2 border-r-slate-300 border-slate-500 px-2 py-1 text-right font-mono-num">
                                0
                              </td>
                            ) : (
                              reportData.dateColumns.map((col, colIdx) => (
                                <td
                                  key={`regsum_${reg.rowKey}_${col.isoDate}`}
                                  className={`border-b border-slate-500 px-2 py-1 text-right font-mono-num whitespace-nowrap ${
                                    colIdx === 0 ? 'border-l-2 border-l-slate-300' : ''
                                  } ${
                                    colIdx === reportData.dateColumns.length - 1
                                      ? 'border-r-2 border-r-slate-300'
                                      : 'border-r border-r-slate-500'
                                  }`}
                                >
                                  {fmtNum(reg.dailyAmounts[col.isoDate] || 0)}
                                </td>
                              ))
                            )}
                            <td className="sticky right-0 z-10 w-[68px] min-w-[68px] max-w-[68px] sm:w-[96px] sm:min-w-[96px] sm:max-w-[96px] bg-slate-50 border-b border-l border-slate-500 px-1.5 sm:px-2 py-1 text-right font-mono-num whitespace-nowrap shadow-[-3px_0_6px_rgba(7,26,54,0.4)]">
                              {fmtNum(getActualRowCollection(reg))}
                            </td>
                          </tr>
                        ))}
                      </>
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 font-bold text-black">
                      <td
                        colSpan={2}
                        className="sticky bottom-0 left-0 z-30 bg-slate-100 border-t-2 border-t-slate-600 border-r border-slate-400 px-1.5 sm:px-2 py-1.5 text-right whitespace-nowrap shadow-[3px_0_6px_rgba(15,23,42,0.14)]"
                      >
                        Day Wise Total
                      </td>
                      <td
                        colSpan={2}
                        className="sticky bottom-0 z-20 bg-slate-100 border-t-2 border-t-slate-600 border-r border-slate-400 px-2 py-1.5"
                      />
                      {reportData.dateColumns.length === 0 ? (
                        <td className="sticky bottom-0 z-20 bg-slate-100 border-t-2 border-t-slate-600 border-l-2 border-l-slate-600 border-r-2 border-r-slate-600 px-2 py-1.5 text-right font-mono-num whitespace-nowrap">
                          0
                        </td>
                      ) : (
                        reportData.dateColumns.map((col, colIdx) => (
                          <td
                            key={`tot_${col.isoDate}`}
                            className={`sticky bottom-0 z-20 bg-slate-100 border-t-2 border-t-slate-600 px-2 py-1.5 text-right font-mono-num whitespace-nowrap ${
                              colIdx === 0 ? 'border-l-2 border-l-slate-600' : ''
                            } ${
                              colIdx === reportData.dateColumns.length - 1
                                ? 'border-r-2 border-r-slate-600'
                                : 'border-r border-r-slate-400'
                            }`}
                          >
                            {fmtNum(sheet2FooterTotals.byDate[col.isoDate] || 0)}
                          </td>
                        ))
                      )}
                      <td className="sticky bottom-0 right-0 z-30 w-[68px] min-w-[68px] max-w-[68px] sm:w-[96px] sm:min-w-[96px] sm:max-w-[96px] bg-slate-100 border-t-2 border-t-slate-600 border-l border-slate-400 px-1.5 sm:px-2 py-1.5 text-right font-mono-num text-black whitespace-nowrap shadow-[-3px_0_6px_rgba(15,23,42,0.14)]">
                        {fmtNum(sheet2FooterTotals.grandTotal)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <TablePaginationBar
                totalItems={sheetRowsPagination.totalItems}
                page={sheetRowsPagination.page}
                pageSize={sheetRowsPagination.pageSize}
                onPageChange={sheetRowsPagination.setPage}
                onPageSizeChange={sheetRowsPagination.setPageSize}
                className="mt-auto"
              />
            </div>
          )}

          {/* SHEET 3: Date-wise Bank Collection Log */}
          {activeSheet === 'date_wise_log' && (
            <div className="flex-1 flex flex-col rounded-lg border border-slate-400 bg-white text-black shadow-sm overflow-hidden">
              <div className="bg-slate-50 px-4 py-2 text-center border-b border-slate-400">
                <h4 className="text-base sm:text-xl font-bold text-black tracking-tight">
                  Date-wise Bank Collection — {reportData.periodTitle} {reportData.depotDisplayName}
                </h4>
              </div>

              <div className="flex-1 min-h-[calc(100dvh-215px)] overflow-auto">
                <table className="w-full min-w-[760px] border-separate border-spacing-0 text-xs">
                  <thead>
                    <tr className="bg-slate-100 text-black font-bold">
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-400 px-2.5 py-1.5 text-center whitespace-nowrap">Date</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-400 px-2.5 py-1.5 text-center whitespace-nowrap">Name Of Bank &amp; Branch Name</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-400 px-2.5 py-1.5 text-center whitespace-nowrap">Region Name</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-400 px-2.5 py-1.5 text-center whitespace-nowrap">Amount</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-400 px-2.5 py-1.5 text-center whitespace-nowrap">Code</th>
                      <th className="sticky top-0 z-30 bg-slate-50 border-b border-r border-slate-400 px-2.5 py-1.5 text-center whitespace-nowrap">
                        <div className="inline-flex items-center justify-center gap-1.5">
                          <span>Profile</span>
                          <button
                            ref={profileFilterBtnRef}
                            type="button"
                            onClick={toggleProfileFilterMenu}
                            aria-label="Filter by profile name"
                            title={
                              logProfileFilter === 'ALL'
                                ? 'Filter by profile name'
                                : `Filtered: ${logProfileFilter}`
                            }
                            aria-expanded={profileMenuOpen}
                            className={`no-print inline-flex h-5 w-5 items-center justify-center rounded transition-colors cursor-pointer ${
                              logProfileFilter !== 'ALL'
                                ? 'bg-sky-600/25 text-black'
                                : 'text-black hover:bg-slate-100 hover:text-black'
                            }`}
                          >
                            <Filter className="h-3 w-3" />
                          </button>
                        </div>
                        {profileMenuOpen && profileMenuPos && (
                          <div
                            ref={profileMenuRef}
                            role="dialog"
                            aria-label="Profile name filter"
                            style={{ top: profileMenuPos.top, left: profileMenuPos.left }}
                            className="no-print fixed z-50 w-[220px] rounded-lg border border-slate-200 bg-white p-1.5 text-left font-normal text-black shadow-xl"
                          >
                            <div className="relative mb-1.5">
                              <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-black" />
                              <input
                                type="text"
                                value={profileMenuSearch}
                                onChange={(e) => setProfileMenuSearch(e.target.value)}
                                placeholder="Search profile..."
                                className="w-full rounded border border-slate-200 bg-slate-50 py-1 pl-6 pr-2 text-[11px] text-black placeholder:text-black focus:border-[#0088CC] focus:outline-none"
                              />
                            </div>
                            <div className="max-h-56 overflow-y-auto space-y-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setLogProfileFilter('ALL');
                                  setProfileMenuOpen(false);
                                }}
                                className={`flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11.5px] cursor-pointer ${
                                  logProfileFilter === 'ALL'
                                    ? 'bg-[#0088CC] font-semibold text-white'
                                    : 'text-black hover:bg-slate-100'
                                }`}
                              >
                                <span>All Profiles</span>
                                <span className="text-[10px] opacity-80">
                                  {availableLogProfiles.length}
                                </span>
                              </button>
                              {menuFilteredProfiles.length === 0 ? (
                                <div className="px-2 py-2 text-center text-[11px] text-black">
                                  No match found
                                </div>
                              ) : (
                                menuFilteredProfiles.map((name) => {
                                  const selected = logProfileFilter === name;
                                  return (
                                    <button
                                      key={name}
                                      type="button"
                                      onClick={() => {
                                        setLogProfileFilter(name);
                                        setProfileMenuOpen(false);
                                      }}
                                      className={`flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11.5px] cursor-pointer ${
                                        selected
                                          ? 'bg-[#0088CC] font-semibold text-white'
                                          : 'text-black hover:bg-slate-100'
                                      }`}
                                    >
                                      <span className="truncate">{name}</span>
                                      {selected && <Check className="h-3 w-3 shrink-0" />}
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        )}
                      </th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-400 px-2.5 py-1.5 text-center whitespace-nowrap">Remarks</th>
                      {(onUpdateDeposit || onUpdateDepositStatus || onDeleteDeposit) && (
                        <th className="no-print sticky top-0 z-20 bg-slate-50 border-b border-slate-400 px-2 py-1.5 text-center whitespace-nowrap">
                          Action
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLogRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={onUpdateDeposit || onUpdateDepositStatus || onDeleteDeposit ? 8 : 7}
                          className="border-b border-slate-300 px-4 py-6 text-center text-black"
                        >
                          No bank collections recorded in this period.
                        </td>
                      </tr>
                    ) : (
                      logRowsPagination.paginatedItems.map((entry, idx) => {
                        const bandClass = logBandColors[entry.bandIndex % logBandColors.length];
                        const isEditingRow = editingLogId === entry.id && logDraft !== null;
                        const isNewDateGroup = entry.showDateLabel && idx > 0;
                        const rowTopBorder = isNewDateGroup ? 'border-t-2 border-t-slate-700' : '';
                        const dateCellTopBorder = isNewDateGroup
                          ? 'border-t-2 border-t-slate-700'
                          : idx > 0
                            ? 'border-t-slate-200'
                            : '';
                        const isPendingEntry = entry.approvalStatus === 'PENDING';
                        const hasActions = Boolean(
                          onUpdateDeposit || onUpdateDepositStatus || onDeleteDeposit
                        );
                        const handleLogKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void saveEditLogRow();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setEditingLogId(null);
                            setLogDraft(null);
                          }
                        };
                        return (
                          <tr key={entry.id} className="bg-white text-black hover:bg-slate-50">
                            <td
                              className={`border-b border-r border-slate-400 ${dateCellTopBorder} px-2.5 py-1 text-center font-mono-num font-semibold whitespace-nowrap`}
                            >
                              {isEditingRow ? (
                                <input
                                  type="date"
                                  aria-label="Edit collection date"
                                  value={logDraft.date}
                                  onChange={(e) =>
                                    setLogDraft((prev) =>
                                      prev ? { ...prev, date: e.target.value } : prev
                                    )
                                  }
                                  onKeyDown={handleLogKeyDown}
                                  className="rounded border border-slate-400 bg-yellow-50 px-1.5 py-0.5 text-[11px] font-mono-num text-black focus:border-blue-600 focus:outline-none"
                                />
                              ) : entry.showDateLabel ? (
                                entry.displayDate
                              ) : (
                                ''
                              )}
                            </td>
                            <td className={`border-b border-r border-slate-400 ${rowTopBorder} px-2.5 py-1 text-left whitespace-nowrap`}>
                              {isEditingRow ? (
                                <input
                                  type="text"
                                  aria-label="Edit bank and branch"
                                  value={logDraft.bankName}
                                  onChange={(e) =>
                                    setLogDraft((prev) =>
                                      prev ? { ...prev, bankName: e.target.value } : prev
                                    )
                                  }
                                  onKeyDown={handleLogKeyDown}
                                  className="w-36 rounded border border-slate-400 bg-yellow-50 px-1.5 py-0.5 text-[11px] text-black focus:border-blue-600 focus:outline-none"
                                />
                              ) : (
                                entry.bankAndBranch
                              )}
                            </td>
                            <td className={`border-b border-r border-slate-400 ${rowTopBorder} px-2.5 py-1 text-left whitespace-nowrap`}>
                              {entry.regionName}
                            </td>
                            <td
                              className={`border-b border-r border-slate-400 ${rowTopBorder} px-2.5 py-1 text-right font-mono-num font-semibold whitespace-nowrap ${bandClass}`}
                            >
                              {isEditingRow ? (
                                <input
                                  type="number"
                                  step="any"
                                  min="0"
                                  aria-label="Edit collection amount"
                                  value={logDraft.amount}
                                  onChange={(e) =>
                                    setLogDraft((prev) =>
                                      prev ? { ...prev, amount: e.target.value } : prev
                                    )
                                  }
                                  onKeyDown={handleLogKeyDown}
                                  className="w-24 rounded border border-slate-400 bg-yellow-50 px-1.5 py-0.5 text-right text-[11px] font-mono-num text-black focus:border-blue-600 focus:outline-none"
                                />
                              ) : (
                                fmtNum(entry.amount)
                              )}
                            </td>
                            <td className={`border-b border-r border-slate-400 ${rowTopBorder} px-2.5 py-1 text-center font-mono-num whitespace-nowrap`}>
                              {isEditingRow ? (
                                <input
                                  type="text"
                                  aria-label="Edit employee code"
                                  value={logDraft.code}
                                  onChange={(e) => handleLogDraftCodeChange(e.target.value)}
                                  onKeyDown={handleLogKeyDown}
                                  placeholder="Code"
                                  className="w-20 rounded border border-blue-600 bg-yellow-50 px-1.5 py-0.5 text-center text-[11px] font-mono-num font-semibold text-black focus:outline-none"
                                />
                              ) : (
                                entry.code || ''
                              )}
                            </td>
                            <td className={`border-b border-r border-slate-400 ${rowTopBorder} px-2.5 py-1 text-center whitespace-nowrap`}>
                              {isEditingRow ? (
                                <input
                                  type="text"
                                  aria-label="Edit employee profile name"
                                  value={logDraft.name}
                                  onChange={(e) =>
                                    setLogDraft((prev) =>
                                      prev ? { ...prev, name: e.target.value } : prev
                                    )
                                  }
                                  onKeyDown={handleLogKeyDown}
                                  className="w-36 rounded border border-slate-400 bg-yellow-50 px-1.5 py-0.5 text-[11px] text-black focus:border-blue-600 focus:outline-none"
                                />
                              ) : (
                                <span className="inline-flex items-center gap-1.5">
                                  <span>{entry.profile}</span>
                                  {isPendingEntry && (
                                    <span className="rounded bg-amber-100 border border-amber-400 px-1 py-0 text-[9px] font-bold text-black">
                                      Pending
                                    </span>
                                  )}
                                </span>
                              )}
                            </td>
                            <td className={`border-b ${hasActions ? 'border-r' : ''} border-slate-400 ${rowTopBorder} px-2.5 py-1 text-left whitespace-nowrap`}>
                              {isEditingRow ? (
                                <input
                                  type="text"
                                  aria-label="Edit remarks"
                                  value={logDraft.note}
                                  onChange={(e) =>
                                    setLogDraft((prev) =>
                                      prev ? { ...prev, note: e.target.value } : prev
                                    )
                                  }
                                  onKeyDown={handleLogKeyDown}
                                  placeholder="Remarks"
                                  className="w-28 rounded border border-slate-400 bg-yellow-50 px-1.5 py-0.5 text-[11px] text-black focus:border-blue-600 focus:outline-none"
                                />
                              ) : (
                                entry.remarks
                              )}
                            </td>
                            {hasActions && (
                              <td className={`no-print border-b border-slate-400 ${rowTopBorder} px-2 py-1 text-center whitespace-nowrap`}>
                                {isEditingRow ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={savingLogRow}
                                      onClick={() => void saveEditLogRow()}
                                      aria-label="Save collection row"
                                      title="Save changes"
                                      className="inline-flex items-center justify-center rounded bg-emerald-600 p-1 text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                                    >
                                      <Check className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={savingLogRow}
                                      onClick={() => {
                                        setEditingLogId(null);
                                        setLogDraft(null);
                                      }}
                                      aria-label="Cancel edit"
                                      title="Cancel"
                                      className="inline-flex items-center justify-center rounded border border-slate-400 p-1 text-black hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center gap-1">
                                    {isPendingEntry && onUpdateDepositStatus && (
                                      <button
                                        type="button"
                                        onClick={() => void onUpdateDepositStatus(entry.id, 'APPROVED')}
                                        aria-label={`Approve bank collection ${entry.profile}`}
                                        title="Approve collection"
                                        className="inline-flex items-center justify-center rounded p-1 text-black hover:bg-emerald-50 cursor-pointer"
                                      >
                                        <CheckCircle2 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                    {onUpdateDeposit && (
                                      <button
                                        type="button"
                                        onClick={() => startEditLogRow(entry)}
                                        aria-label={`Edit bank collection ${entry.profile}`}
                                        title="Edit by code"
                                        className="inline-flex items-center justify-center rounded p-1 text-black hover:bg-sky-50 hover:text-black cursor-pointer"
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                    {onDeleteDeposit && (
                                      <button
                                        type="button"
                                        onClick={() => void onDeleteDeposit(entry.id)}
                                        aria-label={`Delete bank collection ${entry.profile}`}
                                        title="Delete bank collection"
                                        className="inline-flex items-center justify-center rounded p-1 text-black hover:bg-rose-50 hover:text-black cursor-pointer"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </div>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 font-bold text-black">
                      <td
                        colSpan={3}
                        className="sticky bottom-0 z-20 bg-slate-100 border-t-2 border-t-slate-600 border-r border-slate-400 px-3 py-1.5 text-center whitespace-nowrap shadow-[0_-2px_6px_rgba(15,23,42,0.1)]"
                      >
                        Grand Total Bank Deposit
                      </td>
                      <td className="sticky bottom-0 z-20 bg-slate-100 border-t-2 border-t-slate-600 border-r border-slate-400 px-2.5 py-1.5 text-right font-mono-num text-black whitespace-nowrap shadow-[0_-2px_6px_rgba(15,23,42,0.1)]">
                        {fmtNum(filteredLogTotal)}
                      </td>
                      <td
                        colSpan={onUpdateDeposit || onUpdateDepositStatus || onDeleteDeposit ? 4 : 3}
                        className="sticky bottom-0 z-20 bg-slate-100 border-t-2 border-t-slate-600 px-2.5 py-1.5 shadow-[0_-2px_6px_rgba(15,23,42,0.1)]"
                      />
                    </tr>
                  </tfoot>
                </table>
              </div>
              <TablePaginationBar
                totalItems={logRowsPagination.totalItems}
                page={logRowsPagination.page}
                pageSize={logRowsPagination.pageSize}
                onPageChange={logRowsPagination.setPage}
                onPageSizeChange={logRowsPagination.setPageSize}
                className="mt-auto"
              />
            </div>
          )}
        </>
      )}

      <ReportMailModal
        isOpen={isMailModalOpen}
        onClose={() => setIsMailModalOpen(false)}
        config={mailConfig}
        onChangeConfig={(next) => {
          setMailConfig(next);
          onSheetPrefsChange?.();
        }}
        reportData={reportData}
        selectedMonth={storageMonthKey}
      />
    </div>
  );
};
