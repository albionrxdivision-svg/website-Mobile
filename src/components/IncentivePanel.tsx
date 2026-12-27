import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  FileUp,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Member } from '../types/depot';
import { emitActivitySms } from '../utils/adminPermission';
import { TablePaginationBar, useTablePagination } from './TablePaginationBar';
import {
  ACCOUNT_CODES_UPDATED_EVENT,
  buildKnownCodeMapFromSheets,
  INCENTIVE_STORAGE_KEY_SHARED,
  lookupKnownCode,
  matchMemberByCodeOrName,
  syncAllAccountCodes,
  updateRecordCodeAcrossSheets,
} from '../utils/accountCodeSync';
import {
  currentYearMonth,
  formatDisplayMonth,
  formatTaka,
} from '../utils/depotCalculators';
import { scanIncentiveSheetFile } from '../utils/incentiveSheetParser';

type PaymentStatus = 'Paid' | 'Pending';

export interface IncentiveEntry {
  id: string;
  yearMonth: string; // YYYY-MM
  date: string; // YYYY-MM-DD (document or row date)
  code: string;
  name: string;
  region: string;
  payableAmount: number;
  quarterlyAmount: number;
  grandTotal: number;
  quarterlyLabel?: string;
  paymentMethod: string;
  status: PaymentStatus;
  note: string;
  createdAtMs: number;
}

export const INCENTIVE_STORAGE_KEY = INCENTIVE_STORAGE_KEY_SHARED;

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function readJsonArray<T>(key: string): T[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeJsonArray<T>(key: string, items: T[]): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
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

function defaultDateForMonth(ym: string): string {
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
    today.getDate()
  ).padStart(2, '0')}`;
  if (todayStr.startsWith(`${ym}-`)) return todayStr;
  return `${ym}-01`;
}

function escapeCsvCell(v: string | number): string {
  const s = String(v ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function exportCsvFile(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

interface IncentivePanelProps {
  members: Member[];
  defaultMonth: string;
}

interface IncentiveFormState {
  date: string;
  code: string;
  name: string;
  region: string;
  payableAmount: string;
  quarterlyAmount: string;
  paymentMethod: string;
  status: PaymentStatus;
  note: string;
}

const EMPTY_FORM = (date: string): IncentiveFormState => ({
  date,
  code: '',
  name: '',
  region: '',
  payableAmount: '',
  quarterlyAmount: '',
  paymentMethod: '',
  status: 'Pending',
  note: '',
});

export const IncentivePanel: React.FC<IncentivePanelProps> = ({ members, defaultMonth }) => {
  const [activeMonth, setActiveMonth] = useState<string>(defaultMonth || currentYearMonth());
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PaymentStatus>('ALL');
  const [regionFilter, setRegionFilter] = useState<string>('ALL');

  const [records, setRecords] = useState<IncentiveEntry[]>(() =>
    readJsonArray<IncentiveEntry>(INCENTIVE_STORAGE_KEY)
  );

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [form, setForm] = useState<IncentiveFormState>(() =>
    EMPTY_FORM(defaultDateForMonth(defaultMonth || currentYearMonth()))
  );
  const [formError, setFormError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const pictureInputRef = useRef<HTMLInputElement | null>(null);
  const docxInputRef = useRef<HTMLInputElement | null>(null);
  const [isImportingSheet, setIsImportingSheet] = useState(false);
  const [importStatus, setImportStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [editingCodeId, setEditingCodeId] = useState<string | null>(null);
  const [editingCodeValue, setEditingCodeValue] = useState('');

  useEffect(() => {
    if (defaultMonth && /^\d{4}-\d{2}$/.test(defaultMonth)) {
      setActiveMonth(defaultMonth);
    }
  }, [defaultMonth]);

  useEffect(() => {
    const reload = () => setRecords(readJsonArray<IncentiveEntry>(INCENTIVE_STORAGE_KEY));
    const onStorage = (e: StorageEvent) => {
      if (e.key === INCENTIVE_STORAGE_KEY) reload();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(ACCOUNT_CODES_UPDATED_EVENT, reload);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(ACCOUNT_CODES_UPDATED_EVENT, reload);
    };
  }, []);

  // Automatically keep missing/outdated codes synced with Member List and sibling sheets
  useEffect(() => {
    if (members.length === 0) return;
    const res = syncAllAccountCodes(members, {
      crossFillMissing: true,
      overwriteFromMembers: true,
    });
    if (res.incentiveUpdated > 0) {
      setRecords(readJsonArray<IncentiveEntry>(INCENTIVE_STORAGE_KEY));
    }
  }, [members]);

  const handleSyncAllCodes = () => {
    const res = syncAllAccountCodes(members, {
      crossFillMissing: true,
      overwriteFromMembers: true,
    });
    setRecords(readJsonArray<IncentiveEntry>(INCENTIVE_STORAGE_KEY));
    if (res.totalUpdated > 0) {
      const msg = `Codes updated: Salary ${res.salaryUpdated}, TA/DA ${res.tadaUpdated}, Incentive ${res.incentiveUpdated}.`;
      setImportStatus({ kind: 'ok', text: msg });
      emitActivitySms('update', 'Codes Updated', msg);
    } else {
      setImportStatus({
        kind: 'ok',
        text: 'All matching employee codes in Salary, TA/DA & Incentive are already up to date.',
      });
    }
  };

  const commitInlineCodeEdit = (rec: IncentiveEntry) => {
    const nextCode = editingCodeValue.trim();
    setEditingCodeId(null);
    if (nextCode === rec.code.trim()) return;
    const res = updateRecordCodeAcrossSheets(
      INCENTIVE_STORAGE_KEY,
      rec.id,
      rec.name,
      rec.code,
      nextCode
    );
    setRecords(readJsonArray<IncentiveEntry>(INCENTIVE_STORAGE_KEY));
    if (res.totalUpdated > 0) {
      const msg = `${rec.name} code updated to ${nextCode || '(blank)'} (Salary: ${res.salaryUpdated}, TA/DA: ${res.tadaUpdated}, Incentive: ${res.incentiveUpdated}).`;
      setImportStatus({ kind: 'ok', text: msg });
      emitActivitySms('edit', 'Code Updated', msg);
    }
  };

  // Removed unused exact-only maps; using shared normalized matcher in accountCodeSync.ts

  const monthRecordsBase = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records
      .filter((r) => r.yearMonth === activeMonth)
      .filter((r) => statusFilter === 'ALL' || r.status === statusFilter)
      .filter((r) => {
        if (!q) return true;
        return (
          r.name.toLowerCase().includes(q) ||
          r.code.toLowerCase().includes(q) ||
          r.region.toLowerCase().includes(q) ||
          r.paymentMethod.toLowerCase().includes(q) ||
          r.note.toLowerCase().includes(q)
        );
      });
  }, [records, activeMonth, statusFilter, searchQuery]);

  const availableRegions = useMemo(() => {
    const counts = new Map<string, { key: string; label: string; count: number }>();
    for (const r of monthRecordsBase) {
      const label = (r.region || '').trim() || 'Unspecified';
      const key = label.toLowerCase();
      const prev = counts.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        counts.set(key, { key, label, count: 1 });
      }
    }
    return Array.from(counts.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [monthRecordsBase]);

  useEffect(() => {
    if (
      regionFilter !== 'ALL' &&
      !availableRegions.some((r) => r.key === regionFilter)
    ) {
      setRegionFilter('ALL');
    }
  }, [regionFilter, availableRegions]);

  const filteredRecords = useMemo(() => {
    if (regionFilter === 'ALL') return monthRecordsBase;
    return monthRecordsBase.filter(
      (r) => ((r.region || '').trim() || 'Unspecified').toLowerCase() === regionFilter
    );
  }, [monthRecordsBase, regionFilter]);

  const pagination = useTablePagination(filteredRecords, 20);


  const quarterlyColumnLabel = useMemo(() => {
    const found = filteredRecords.find((r) => r.quarterlyLabel && r.quarterlyLabel.trim());
    return found?.quarterlyLabel?.trim() || '3rd Quarterly';
  }, [filteredRecords]);

  const sheetDocDate = useMemo(() => {
    const found = filteredRecords.find((r) => r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date));
    return found?.date || '';
  }, [filteredRecords]);

  const totals = useMemo(
    () =>
      filteredRecords.reduce(
        (acc, r) => ({
          count: acc.count + 1,
          payable: round2(acc.payable + r.payableAmount),
          quarterly: round2(acc.quarterly + r.quarterlyAmount),
          grand: round2(acc.grand + r.grandTotal),
          paid: round2(acc.paid + (r.status === 'Paid' ? r.grandTotal : 0)),
        }),
        { count: 0, payable: 0, quarterly: 0, grand: 0, paid: 0 }
      ),
    [filteredRecords]
  );

  const openAddForm = () => {
    setEditingId(null);
    setSelectedMemberId('');
    setForm(EMPTY_FORM(defaultDateForMonth(activeMonth)));
    setFormError('');
    setIsFormOpen(true);
  };

  const openEditForm = (rec: IncentiveEntry) => {
    setEditingId(rec.id);
    setSelectedMemberId('');
    setForm({
      date: rec.date || defaultDateForMonth(rec.yearMonth),
      code: rec.code,
      name: rec.name,
      region: rec.region,
      payableAmount: rec.payableAmount ? String(rec.payableAmount) : '',
      quarterlyAmount: rec.quarterlyAmount ? String(rec.quarterlyAmount) : '',
      paymentMethod: rec.paymentMethod,
      status: rec.status,
      note: rec.note,
    });
    setFormError('');
    setIsFormOpen(true);
  };

  const handleSelectMember = (memberId: string) => {
    setSelectedMemberId(memberId);
    const mem = members.find((m) => m.id === memberId);
    if (!mem) return;
    setForm((prev) => ({
      ...prev,
      code: mem.code || prev.code,
      name: mem.name || prev.name,
      region: prev.region || mem.depot || mem.zone || mem.area || '',
    }));
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = form.name.trim();
    if (!cleanName) {
      setFormError('Employee name is required.');
      return;
    }
    const payableAmount = Math.max(0, round2(Number.parseFloat(form.payableAmount) || 0));
    const quarterlyAmount = Math.max(0, round2(Number.parseFloat(form.quarterlyAmount) || 0));
    const grandTotal = round2(payableAmount + quarterlyAmount);
    const targetDate = form.date || defaultDateForMonth(activeMonth);

    if (editingId) {
      const next = records.map((r) =>
        r.id === editingId
          ? {
              ...r,
              date: targetDate,
              code: form.code.trim(),
              name: cleanName,
              region: form.region.trim(),
              payableAmount,
              quarterlyAmount,
              grandTotal,
              paymentMethod: form.paymentMethod.trim(),
              status: form.status,
              note: form.note.trim(),
            }
          : r
      );
      setRecords(next);
      writeJsonArray(INCENTIVE_STORAGE_KEY, next);
      setIsFormOpen(false);
      emitActivitySms(
        'edit',
        'Incentive Updated',
        `${cleanName} (${formatTaka(grandTotal)}) updated for ${formatDisplayMonth(activeMonth)}.`
      );
      return;
    }

    const created: IncentiveEntry = {
      id: `inc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      yearMonth: activeMonth,
      date: targetDate,
      code: form.code.trim(),
      name: cleanName,
      region: form.region.trim(),
      payableAmount,
      quarterlyAmount,
      grandTotal,
      quarterlyLabel: quarterlyColumnLabel,
      paymentMethod: form.paymentMethod.trim(),
      status: form.status,
      note: form.note.trim(),
      createdAtMs: Date.now(),
    };
    const next = [...records, created];
    setRecords(next);
    writeJsonArray(INCENTIVE_STORAGE_KEY, next);
    setIsFormOpen(false);
    emitActivitySms(
      'update',
      'Incentive Added',
      `${cleanName} (${formatTaka(grandTotal)}) added for ${formatDisplayMonth(activeMonth)}.`
    );
  };

  const handleDeleteRow = (id: string, name: string) => {
    const next = records.filter((r) => r.id !== id);
    setRecords(next);
    writeJsonArray(INCENTIVE_STORAGE_KEY, next);
    setConfirmDeleteId(null);
    emitActivitySms(
      'delete',
      'Incentive Deleted',
      `${name} removed from ${formatDisplayMonth(activeMonth)}.`
    );
  };

  const handleToggleStatus = (id: string) => {
    const next = records.map((r) =>
      r.id === id
        ? { ...r, status: (r.status === 'Paid' ? 'Pending' : 'Paid') as PaymentStatus }
        : r
    );
    setRecords(next);
    writeJsonArray(INCENTIVE_STORAGE_KEY, next);
    const updated = next.find((r) => r.id === id);
    if (updated) {
      emitActivitySms(
        'update',
        'Incentive Status Updated',
        `${updated.name} marked as ${updated.status}.`
      );
    }
  };

  const handleImportIncentiveFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setIsImportingSheet(true);
    setImportStatus(null);
    try {
      let addedCount = 0;
      let updatedCount = 0;
      const failedNames: string[] = [];
      let lastErrorMsg = '';
      const working = [...records];
      const now = Date.now();
      let targetYmForView = '';

      const sheetCodeMap = buildKnownCodeMapFromSheets();

      for (const file of files) {
        try {
          const { rows: parsedRows, documentDate, billMonth, quarterlyLabel } =
            await scanIncentiveSheetFile(file);
          if (parsedRows.length === 0) {
            failedNames.push(file.name);
            lastErrorMsg = `No incentive rows found in ${file.name}.`;
            continue;
          }

          const rowYm =
            billMonth && /^\d{4}-\d{2}$/.test(billMonth) ? billMonth : activeMonth;
          if (!targetYmForView) targetYmForView = rowYm;

          parsedRows.forEach((row, idx) => {
            const matched = matchMemberByCodeOrName(members, row.code, row.name);
            const code = lookupKnownCode(members, row.code, row.name, sheetCodeMap);
            const name = row.name.trim() || matched?.name || '';
            if (!name && !code) return;
            const region = row.region.trim() || matched?.depot || matched?.zone || '';
            const payableAmount = round2(row.payableAmount);
            const quarterlyAmount = round2(row.quarterlyAmount);
            const grandTotal =
              row.grandTotal > 0 || (payableAmount === 0 && quarterlyAmount === 0)
                ? round2(row.grandTotal)
                : round2(payableAmount + quarterlyAmount);
            const date = row.date || documentDate || defaultDateForMonth(rowYm);
            const status: PaymentStatus = row.status === 'Paid' ? 'Paid' : 'Pending';
            const paymentMethod = row.paymentMethod.trim();
            const note = row.note.trim();

            const matchIdx = working.findIndex((existing) => {
              if (existing.yearMonth !== rowYm) return false;
              if (code && existing.code.trim()) {
                return existing.code.trim().toLowerCase() === code.toLowerCase();
              }
              return existing.name.trim().toLowerCase() === name.toLowerCase();
            });

            if (matchIdx >= 0) {
              working[matchIdx] = {
                ...working[matchIdx],
                date: date || working[matchIdx].date,
                code: code || working[matchIdx].code,
                name: name || working[matchIdx].name,
                region: region || working[matchIdx].region,
                payableAmount,
                quarterlyAmount,
                grandTotal,
                quarterlyLabel: quarterlyLabel || working[matchIdx].quarterlyLabel || '3rd Quarterly',
                paymentMethod: paymentMethod || working[matchIdx].paymentMethod,
                status,
                note: note || working[matchIdx].note,
              };
              updatedCount += 1;
            } else {
              working.push({
                id: `inc_imp_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
                yearMonth: rowYm,
                date,
                code,
                name,
                region,
                payableAmount,
                quarterlyAmount,
                grandTotal,
                quarterlyLabel: quarterlyLabel || '3rd Quarterly',
                paymentMethod,
                status,
                note,
                createdAtMs: now + idx,
              });
              addedCount += 1;
            }
          });
        } catch (err) {
          failedNames.push(file.name);
          lastErrorMsg =
            err instanceof Error ? err.message : `Failed to extract ${file.name}.`;
        }
      }

      if (addedCount > 0 || updatedCount > 0) {
        const displayYm = targetYmForView || activeMonth;
        setRecords(working);
        writeJsonArray(INCENTIVE_STORAGE_KEY, working);
        if (targetYmForView && targetYmForView !== activeMonth) {
          setActiveMonth(targetYmForView);
        }
        setRegionFilter('ALL');
        const parts: string[] = [];
        if (addedCount > 0) parts.push(`${addedCount} added`);
        if (updatedCount > 0) parts.push(`${updatedCount} updated`);
        const msg = `Auto-filled Incentive (${formatDisplayMonth(displayYm)}): ${parts.join(', ')}.`;
        setImportStatus({ kind: 'ok', text: msg });
        emitActivitySms('upload', 'Incentive Auto-Filled', msg);
      } else {
        const msg =
          lastErrorMsg || `Could not extract incentive rows from ${failedNames.join(', ')}.`;
        setImportStatus({ kind: 'err', text: msg });
        emitActivitySms('delete', 'Import Failed', msg);
      }
    } finally {
      setIsImportingSheet(false);
    }
  };

  const handleExportCsv = () => {
    exportCsvFile(
      `incentive-${activeMonth}.csv`,
      [
        'SL',
        'Code',
        'Name Of Employee',
        'Region',
        'Total Payable Amount (Tk)',
        quarterlyColumnLabel,
        'Grand Total',
        'Payment Method',
        'Status',
        'Note',
      ],
      filteredRecords.map((r, i) => [
        i + 1,
        r.code,
        r.name,
        r.region,
        r.payableAmount,
        r.quarterlyAmount,
        r.grandTotal,
        r.paymentMethod,
        r.status,
        r.note,
      ])
    );
  };

  const liveGrandTotal = useMemo(() => {
    const a = Number.parseFloat(form.payableAmount) || 0;
    const b = Number.parseFloat(form.quarterlyAmount) || 0;
    return round2(a + b);
  }, [form.payableAmount, form.quarterlyAmount]);

  const formatDocDate = (iso: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return iso;
    return `${m[3]}/${m[2]}/${m[1]}`;
  };

  return (
    <div className="w-full flex-1 flex flex-col space-y-3 p-3 sm:p-4">
      {/* Frozen Header & Toolbar */}
      <div className="no-print sticky top-[48px] z-30 -mx-3 sm:-mx-4 border-b border-slate-200 bg-white px-3 sm:px-4 py-2.5 shadow-xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <h2 className="text-base sm:text-lg font-bold text-black whitespace-nowrap">
              Incentive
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

            <div className="relative flex-1 min-w-[160px] max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search code, name, region..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-black min-h-[34px] focus:border-blue-500 focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | PaymentStatus)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-black min-h-[34px] cursor-pointer"
            >
              <option value="ALL">All Status</option>
              <option value="Paid">Paid</option>
              <option value="Pending">Pending</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Hidden file inputs for auto-fill import */}
            <input
              ref={pdfInputRef}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              onChange={(e) => void handleImportIncentiveFiles(e)}
              className="hidden"
            />
            <input
              ref={pictureInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
              multiple
              onChange={(e) => void handleImportIncentiveFiles(e)}
              className="hidden"
            />
            <input
              ref={docxInputRef}
              type="file"
              accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              multiple
              onChange={(e) => void handleImportIncentiveFiles(e)}
              className="hidden"
            />

            {/* Auto-Fill Upload Icon Buttons: PDF, Picture, DOCX */}
            <button
              type="button"
              disabled={isImportingSheet}
              onClick={() => pdfInputRef.current?.click()}
              title="Upload Incentive PDF to auto-fill table"
              aria-label="Upload Incentive PDF"
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 min-h-[34px] cursor-pointer disabled:opacity-60"
            >
              {isImportingSheet ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              ) : (
                <FileText className="h-3.5 w-3.5 text-rose-600 shrink-0" />
              )}
              <span>PDF</span>
            </button>

            <button
              type="button"
              disabled={isImportingSheet}
              onClick={() => pictureInputRef.current?.click()}
              title="Upload Incentive Picture (PNG/JPG/WebP) to auto-fill table"
              aria-label="Upload Incentive Picture"
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 min-h-[34px] cursor-pointer disabled:opacity-60"
            >
              {isImportingSheet ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              ) : (
                <ImageIcon className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              )}
              <span>Picture</span>
            </button>

            <button
              type="button"
              disabled={isImportingSheet}
              onClick={() => docxInputRef.current?.click()}
              title="Upload Incentive DOCX to auto-fill table"
              aria-label="Upload Incentive DOCX"
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 min-h-[34px] cursor-pointer disabled:opacity-60"
            >
              {isImportingSheet ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              ) : (
                <FileUp className="h-3.5 w-3.5 text-blue-600 shrink-0" />
              )}
              <span>DOCX</span>
            </button>

            <button
              type="button"
              onClick={handleSyncAllCodes}
              title="Update/sync employee codes across Salary, TA/DA & Incentive"
              aria-label="Sync Codes"
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 min-h-[34px] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
              <span>Sync Codes</span>
            </button>

            <button
              type="button"
              onClick={openAddForm}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 min-h-[34px] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Incentive</span>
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

        {/* Dynamic Region Filter Strip */}
        {availableRegions.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mr-1">
              Region:
            </span>
            <button
              type="button"
              onClick={() => setRegionFilter('ALL')}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                regionFilter === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-slate-50 text-black hover:bg-slate-100'
              }`}
            >
              All Regions ({monthRecordsBase.length})
            </button>
            {availableRegions.map((reg) => (
              <button
                key={reg.key}
                type="button"
                onClick={() => setRegionFilter(reg.key)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  regionFilter === reg.key
                    ? 'bg-blue-600 text-white'
                    : 'border border-slate-200 bg-white text-black hover:bg-blue-50 hover:border-blue-200'
                }`}
              >
                {reg.label} ({reg.count})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Compact Auto-Fill Import Status */}
      {(isImportingSheet || importStatus) && (
        <div
          className={`no-print flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
            isImportingSheet
              ? 'border-blue-200 bg-blue-50 text-blue-800'
              : importStatus?.kind === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-700'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {isImportingSheet && <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />}
            {isImportingSheet
              ? 'Reading file & auto-filling Incentive table...'
              : importStatus?.text}
          </span>
          {!isImportingSheet && (
            <button
              type="button"
              onClick={() => setImportStatus(null)}
              aria-label="Dismiss"
              className="text-slate-600 hover:text-black cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">
            Employees
          </p>
          <p className="mt-0.5 font-mono-num text-base font-bold text-black">
            {totals.count}
          </p>
        </div>
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-sky-700">
            Total Payable
          </p>
          <p className="mt-0.5 font-mono-num text-base font-bold text-sky-800">
            {formatTaka(totals.payable)}
          </p>
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-800">
            {quarterlyColumnLabel}
          </p>
          <p className="mt-0.5 font-mono-num text-base font-bold text-black">
            {formatTaka(totals.quarterly)}
          </p>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
            Grand Total
          </p>
          <p className="mt-0.5 font-mono-num text-base font-bold text-emerald-800">
            {formatTaka(totals.grand)}
          </p>
        </div>
      </div>

      {/* Print Header */}
      <div className="hidden print:block text-center pb-2">
        <h2 className="text-lg font-extrabold text-black">Albion Rx Brand</h2>
        <p className="text-sm font-bold text-black">
          Incentive Month Of {formatDisplayMonth(activeMonth)} &amp; {quarterlyColumnLabel}
        </p>
        {sheetDocDate && (
          <p className="text-xs text-black text-left">Date: {formatDocDate(sheetDocDate)}</p>
        )}
      </div>

      {/* Data Table */}
      <section className="flex-1 flex flex-col rounded-lg border border-slate-200 bg-white overflow-hidden">
        {filteredRecords.length === 0 ? (
          <div className="flex-1 flex items-center justify-center min-h-[calc(100dvh-310px)] py-12 px-4 text-center text-sm text-slate-600">
            <div>
              No incentive entries for {formatDisplayMonth(activeMonth)}. Upload an incentive{' '}
              <span className="font-semibold text-rose-700">PDF</span>,{' '}
              <span className="font-semibold text-emerald-700">Picture</span>, or{' '}
              <span className="font-semibold text-blue-700">DOCX</span> or click{' '}
              <span className="font-semibold text-blue-700">+ Add Incentive</span> to add rows.
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-[calc(100dvh-310px)] overflow-auto">
            <table className="w-full border-separate border-spacing-0 text-left text-xs">
              <thead>
                <tr className="bg-sky-50 text-black font-bold">
                  <th className="w-[44px] bg-sky-50 border-b border-r border-slate-200 px-2 py-2.5 text-center whitespace-nowrap">
                    SL
                  </th>
                  <th className="bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-center whitespace-nowrap">
                    Code
                  </th>
                  <th className="bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">
                    Name Of Employee
                  </th>
                  <th className="bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 whitespace-nowrap">
                    Region
                  </th>
                  <th className="bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">
                    Total Payable (Tk)
                  </th>
                  <th className="bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">
                    {quarterlyColumnLabel}
                  </th>
                  <th className="bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">
                    Grand Total
                  </th>
                  <th className="bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-center whitespace-nowrap">
                    Payment Method
                  </th>
                  <th className="bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-center whitespace-nowrap">
                    Status
                  </th>
                  <th className="no-print w-[84px] bg-sky-50 border-b border-slate-200 px-2 py-2.5 text-center whitespace-nowrap">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {pagination.paginatedItems.map((rec, idx) => (
                  <tr
                    key={rec.id}
                    className={
                      idx % 2 === 0
                        ? 'bg-white hover:bg-sky-50/50'
                        : 'bg-slate-50/60 hover:bg-sky-50/50'
                    }
                  >
                    <td className="border-b border-r border-slate-200 px-2 py-2 text-center font-mono-num">
                      {pagination.startIndex + idx + 1}
                    </td>
                    <td
                      className={`border-b border-r border-slate-200 px-2 py-1.5 text-center font-mono-num whitespace-nowrap ${
                        !rec.code ? 'bg-amber-50/60' : ''
                      }`}
                    >
                      {editingCodeId === rec.id ? (
                        <input
                          type="text"
                          autoFocus
                          value={editingCodeValue}
                          onChange={(e) => setEditingCodeValue(e.target.value)}
                          onBlur={() => commitInlineCodeEdit(rec)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitInlineCodeEdit(rec);
                            } else if (e.key === 'Escape') {
                              setEditingCodeId(null);
                            }
                          }}
                          className="w-[68px] rounded border border-blue-500 bg-white px-1.5 py-0.5 text-center text-xs font-mono-num text-black focus:outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCodeId(rec.id);
                            setEditingCodeValue(rec.code || '');
                          }}
                          title="Click to update code across Salary, TA/DA & Incentive"
                          className={`min-w-[36px] rounded px-1 py-0.5 cursor-pointer hover:bg-blue-50 hover:text-blue-700 hover:underline decoration-dashed ${
                            rec.code ? 'text-black' : 'text-amber-700 font-semibold'
                          }`}
                        >
                          {rec.code || '+ Code'}
                        </button>
                      )}
                    </td>
                    <td className="border-b border-r border-slate-200 px-3 py-2 font-semibold text-black whitespace-nowrap">
                      {rec.name}
                      {rec.note && (
                        <span className="ml-1.5 text-[10px] font-normal text-slate-500">
                          ({rec.note})
                        </span>
                      )}
                    </td>
                    <td className="border-b border-r border-slate-200 px-2.5 py-2 text-slate-700 whitespace-nowrap">
                      {rec.region || '-'}
                    </td>
                    <td className="border-b border-r border-slate-200 px-3 py-2 text-right font-mono-num">
                      {formatTaka(rec.payableAmount)}
                    </td>
                    <td className="border-b border-r border-slate-200 px-3 py-2 text-right font-mono-num">
                      {rec.quarterlyAmount > 0 ? formatTaka(rec.quarterlyAmount) : '-'}
                    </td>
                    <td className="border-b border-r border-slate-200 px-3 py-2 text-right font-mono-num font-bold text-black">
                      {formatTaka(rec.grandTotal)}
                    </td>
                    <td className="border-b border-r border-slate-200 px-2.5 py-2 text-center text-slate-700 whitespace-nowrap">
                      {rec.paymentMethod || '-'}
                    </td>
                    <td className="border-b border-r border-slate-200 px-2.5 py-2 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(rec.id)}
                        className={`rounded px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                          rec.status === 'Paid'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {rec.status}
                      </button>
                    </td>
                    <td className="no-print border-b border-slate-200 px-2 py-1.5 text-center whitespace-nowrap">
                      {confirmDeleteId === rec.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(rec.id, rec.name)}
                            className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                          >
                            Yes
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-black cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditForm(rec)}
                            title="Edit"
                            aria-label={`Edit ${rec.name}`}
                            className="rounded p-1 text-slate-600 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(rec.id)}
                            title="Delete"
                            aria-label={`Delete ${rec.name}`}
                            className="rounded p-1 text-slate-600 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="sticky bottom-0 bg-slate-50 font-bold text-slate-900">
                  <td
                    colSpan={4}
                    className="border-t border-r border-slate-200 px-3 py-2.5 text-right uppercase tracking-wide"
                  >
                    Grand Total ({totals.count})
                  </td>
                  <td className="border-t border-r border-slate-200 px-3 py-2.5 text-right font-mono-num">
                    {formatTaka(totals.payable)}
                  </td>
                  <td className="border-t border-r border-slate-200 px-3 py-2.5 text-right font-mono-num">
                    {formatTaka(totals.quarterly)}
                  </td>
                  <td className="border-t border-r border-slate-200 px-3 py-2.5 text-right font-mono-num text-emerald-800">
                    {formatTaka(totals.grand)}
                  </td>
                  <td
                    colSpan={2}
                    className="border-t border-r border-slate-200 px-2.5 py-2.5"
                  />
                  <td className="no-print border-t border-slate-200 px-2 py-2.5" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <TablePaginationBar
          totalItems={pagination.totalItems}
          page={pagination.page}
          pageSize={pagination.pageSize}
          onPageChange={pagination.setPage}
          onPageSizeChange={pagination.setPageSize}
          className="mt-auto"
        />
      </section>

      {/* Add / Edit Modal */}
      {isFormOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingId ? 'Edit Incentive' : 'Add Incentive'}
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-3"
          onClick={() => setIsFormOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-black">
                {editingId ? 'Edit Incentive' : 'Add Incentive'} —{' '}
                {formatDisplayMonth(activeMonth)}
              </h3>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                aria-label="Close"
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-black cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="mt-4 space-y-3">
              {!editingId && members.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Select Member (Optional Autofill)
                  </label>
                  <select
                    value={selectedMemberId}
                    onChange={(e) => handleSelectMember(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-black"
                  >
                    <option value="">-- Choose member --</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code ? `${m.code} — ` : ''}
                        {m.name} {m.designation ? `(${m.designation})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Employee Code
                  </label>
                  <input
                    type="text"
                    value={form.code}
                    onChange={(e) => setForm((p) => ({ ...p, code: e.target.value }))}
                    placeholder="e.g. 1906"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Date
                  </label>
                  <input
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm((p) => ({ ...p, date: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-black focus:border-blue-500 focus:outline-none [color-scheme:light]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Name Of Employee *
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => {
                    setForm((p) => ({ ...p, name: e.target.value }));
                    if (formError) setFormError('');
                  }}
                  placeholder="Full name"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Region
                  </label>
                  <input
                    type="text"
                    value={form.region}
                    onChange={(e) => setForm((p) => ({ ...p, region: e.target.value }))}
                    placeholder="e.g. Rangpur Region"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Payment Method
                  </label>
                  <input
                    type="text"
                    value={form.paymentMethod}
                    onChange={(e) => setForm((p) => ({ ...p, paymentMethod: e.target.value }))}
                    placeholder="Cash / bKash / Bank"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Total Payable (Tk)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.payableAmount}
                    onChange={(e) => setForm((p) => ({ ...p, payableAmount: e.target.value }))}
                    placeholder="0"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-num text-black focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {quarterlyColumnLabel}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.quarterlyAmount}
                    onChange={(e) => setForm((p) => ({ ...p, quarterlyAmount: e.target.value }))}
                    placeholder="0"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-num text-black focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Grand Total
                  </label>
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-mono-num font-bold text-emerald-800">
                    {formatTaka(liveGrandTotal)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Status
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, status: e.target.value as PaymentStatus }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-black"
                  >
                    <option value="Pending">Pending</option>
                    <option value="Paid">Paid</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Remarks / Note
                  </label>
                  <input
                    type="text"
                    value={form.note}
                    onChange={(e) => setForm((p) => ({ ...p, note: e.target.value }))}
                    placeholder="Optional note"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {formError && (
                <p className="text-xs font-medium text-rose-700">{formError}</p>
              )}

              <div className="-mx-4 sm:-mx-5 -mb-4 sm:-mb-5 flex items-center justify-end gap-2 rounded-b-xl border-t border-slate-200 bg-slate-50/70 px-4 sm:px-5 py-2.5">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-black hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
                >
                  {editingId ? 'Save Changes' : 'Add Incentive'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
