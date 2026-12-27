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
import {
  ACCOUNT_CODES_UPDATED_EVENT,
  buildKnownCodeMapFromSheets,
  lookupKnownCode,
  matchMemberByCodeOrName,
  SALARY_STORAGE_KEY_SHARED,
  syncAllAccountCodes,
  TADA_STORAGE_KEY_SHARED,
  updateRecordCodeAcrossSheets,
} from '../utils/accountCodeSync';
import {
  currentYearMonth,
  formatDisplayMonth,
  formatTaka,
} from '../utils/depotCalculators';
import { scanSalarySheetFileWithMeta } from '../utils/salarySheetParser';
import { scanTaDaSheetFile } from '../utils/tadaSheetParser';
import { TablePaginationBar, useTablePagination } from './TablePaginationBar';

type PaymentStatus = 'Paid' | 'Pending';

export interface SalaryEntry {
  id: string;
  yearMonth: string; // YYYY-MM
  depot?: string;
  code: string;
  name: string;
  designation: string;
  area: string;
  basicSalary: number;
  allowance: number;
  deduction: number;
  netSalary: number;
  status: PaymentStatus;
  note: string;
  createdAtMs: number;
}

export interface TaDaEntry {
  id: string;
  yearMonth: string; // YYYY-MM
  date: string; // YYYY-MM-DD
  code: string;
  name: string;
  designation: string;
  area: string;
  taAmount: number;
  daAmount: number;
  otherAmount: number;
  totalAmount: number;
  status: PaymentStatus;
  note: string;
  createdAtMs: number;
}

export const SALARY_STORAGE_KEY = SALARY_STORAGE_KEY_SHARED;
export const SALARY_RECORDS_UPDATED_EVENT = 'rangpur_depot_salary_records_updated';
const SALARY_CUSTOM_DEPOTS_KEY = 'rangpur_depot_salary_custom_depots_v1';
const TADA_STORAGE_KEY = TADA_STORAGE_KEY_SHARED;

const DEPOT_ALIAS_MAP: Record<string, { key: string; label: string }> = {
  gaibanda: { key: 'gaibandha', label: 'Gaibandha' },
  gaibandha: { key: 'gaibandha', label: 'Gaibandha' },
  kishoregonj: { key: 'kishoreganj', label: 'Kishoreganj' },
  kishoreganj: { key: 'kishoreganj', label: 'Kishoreganj' },
  bogra: { key: 'bogura', label: 'Bogura' },
  bogura: { key: 'bogura', label: 'Bogura' },
  comilla: { key: 'cumilla', label: 'Cumilla' },
  cumilla: { key: 'cumilla', label: 'Cumilla' },
  barisal: { key: 'barishal', label: 'Barishal' },
  barishal: { key: 'barishal', label: 'Barishal' },
  chittagong: { key: 'chattogram', label: 'Chattogram' },
  chattogram: { key: 'chattogram', label: 'Chattogram' },
  jessore: { key: 'jashore', label: 'Jashore' },
  jashore: { key: 'jashore', label: 'Jashore' },
  mym: { key: 'mymensingh', label: 'Mymensingh' },
  mymensingh: { key: 'mymensingh', label: 'Mymensingh' },
  tangile: { key: 'tangail', label: 'Tangail' },
  tangail: { key: 'tangail', label: 'Tangail' },
};

function normalizeDepotKey(raw: string): string {
  const base = (raw || '')
    .trim()
    .toLowerCase()
    .replace(/\b(?:depot|region)\b/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return '';
  if (DEPOT_ALIAS_MAP[base]) return DEPOT_ALIAS_MAP[base].key;
  return base;
}

function formatDepotLabel(raw: string): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s+(?:depot|region)$/i, '')
    .trim();
  if (!cleaned) return '';
  const key = normalizeDepotKey(cleaned);
  if (DEPOT_ALIAS_MAP[key]) return DEPOT_ALIAS_MAP[key].label;
  return cleaned
    .split(' ')
    .map((w) =>
      w.length <= 3 && w === w.toUpperCase()
        ? w
        : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
    )
    .join(' ');
}

function isGeneralDepot(raw: string | undefined): boolean {
  const key = normalizeDepotKey(raw || '');
  return !key || key === 'general';
}

function inferDepotFromArea(area: string): string {
  const cleaned = (area || '').trim();
  if (!cleaned) return '';
  const base = cleaned
    .replace(/\s*[-–/]\s*[A-Za-z0-9]{1,3}$/i, '')
    .replace(/\s+(?:sadar|bazar|town|road|hat|upazila|branch)$/i, '')
    .trim();
  return formatDepotLabel(base || cleaned);
}

export function readStoredSalaryRecords(): SalaryEntry[] {
  return readJsonArray<SalaryEntry>(SALARY_STORAGE_KEY);
}

function notifySalaryUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SALARY_RECORDS_UPDATED_EVENT));
  }
}

function readJsonArray<T>(key: string): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeJsonArray<T>(key: string, items: T[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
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

function fmtDateShort(ms: number): string {
  try {
    return new Date(ms).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

function exportCsvFile(fileName: string, header: string[], rows: Array<Array<string | number>>): void {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [header.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

interface SalaryAndTaDaPanelProps {
  mode: 'salary' | 'ta_da';
  members: Member[];
  defaultMonth: string;
}

export const SalaryAndTaDaPanel: React.FC<SalaryAndTaDaPanelProps> = ({
  mode,
  members,
  defaultMonth,
}) => {
  const [activeMonth, setActiveMonth] = useState<string>(defaultMonth || currentYearMonth());
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PaymentStatus>('ALL');

  // Records state
  const [salaries, setSalaries] = useState<SalaryEntry[]>(() =>
    readJsonArray<SalaryEntry>(SALARY_STORAGE_KEY)
  );
  const [taDas, setTaDas] = useState<TaDaEntry[]>(() =>
    readJsonArray<TaDaEntry>(TADA_STORAGE_KEY)
  );

  // Automatic Salary Sheet import (PDF, Picture, DOCX)
  const [isImportingSheet, setIsImportingSheet] = useState(false);
  const [importStatus, setImportStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const pictureInputRef = useRef<HTMLInputElement | null>(null);
  const docxInputRef = useRef<HTMLInputElement | null>(null);

  // Depot-wise separation state for Monthly Salary
  const [selectedDepotKey, setSelectedDepotKey] = useState<string>('ALL');
  const [customDepots, setCustomDepots] = useState<string[]>(() =>
    readJsonArray<string>(SALARY_CUSTOM_DEPOTS_KEY).filter((d) => !isGeneralDepot(d))
  );
  const [isAddingDepot, setIsAddingDepot] = useState(false);
  const [newDepotName, setNewDepotName] = useState('');

  // Form modal state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [formError, setFormError] = useState('');
  const [form, setForm] = useState({
    date: defaultDateForMonth(defaultMonth || currentYearMonth()),
    depot: '',
    code: '',
    name: '',
    designation: '',
    area: '',
    col1: '', // basicSalary or taAmount
    col2: '', // allowance or daAmount
    col3: '', // deduction or otherAmount
    status: 'Pending' as PaymentStatus,
    note: '',
  });

  const [editingCodeKey, setEditingCodeKey] = useState<string | null>(null);
  const [editingCodeValue, setEditingCodeValue] = useState('');

  useEffect(() => {
    if (defaultMonth) setActiveMonth(defaultMonth);
  }, [defaultMonth]);

  useEffect(() => {
    setImportStatus(null);
    setEditingCodeKey(null);
  }, [mode]);

  useEffect(() => {
    const reload = () => {
      setSalaries(readJsonArray<SalaryEntry>(SALARY_STORAGE_KEY));
      setTaDas(readJsonArray<TaDaEntry>(TADA_STORAGE_KEY));
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === SALARY_STORAGE_KEY || e.key === TADA_STORAGE_KEY) reload();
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
    if (res.salaryUpdated > 0) {
      setSalaries(readJsonArray<SalaryEntry>(SALARY_STORAGE_KEY));
    }
    if (res.tadaUpdated > 0) {
      setTaDas(readJsonArray<TaDaEntry>(TADA_STORAGE_KEY));
    }
  }, [members]);

  const handleSyncAllCodes = () => {
    const res = syncAllAccountCodes(members, {
      crossFillMissing: true,
      overwriteFromMembers: true,
    });
    setSalaries(readJsonArray<SalaryEntry>(SALARY_STORAGE_KEY));
    setTaDas(readJsonArray<TaDaEntry>(TADA_STORAGE_KEY));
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

  const commitInlineCodeEdit = (
    targetMode: 'salary' | 'ta_da',
    rec: { id: string; code: string; name: string }
  ) => {
    const nextCode = editingCodeValue.trim();
    setEditingCodeKey(null);
    if (nextCode === rec.code.trim()) return;
    const res = updateRecordCodeAcrossSheets(
      targetMode === 'salary' ? SALARY_STORAGE_KEY : TADA_STORAGE_KEY,
      rec.id,
      rec.name,
      rec.code,
      nextCode
    );
    setSalaries(readJsonArray<SalaryEntry>(SALARY_STORAGE_KEY));
    setTaDas(readJsonArray<TaDaEntry>(TADA_STORAGE_KEY));
    if (res.totalUpdated > 0) {
      const msg = `${rec.name} code updated to ${nextCode || '(blank)'} (Salary: ${res.salaryUpdated}, TA/DA: ${res.tadaUpdated}, Incentive: ${res.incentiveUpdated}).`;
      setImportStatus({ kind: 'ok', text: msg });
      emitActivitySms('edit', 'Code Updated', msg);
    }
  };

  const memberOptions = useMemo(
    () => [...members].sort((a, b) => (a.name || '').localeCompare(b.name || '')),
    [members]
  );

  const memberByCodeMap = useMemo(() => {
    const map = new Map<string, Member>();
    for (const m of members) {
      const k = (m.code || '').trim().toLowerCase();
      if (k) map.set(k, m);
    }
    return map;
  }, [members]);

  const memberByNameMap = useMemo(() => {
    const map = new Map<string, Member>();
    for (const m of members) {
      const k = (m.name || '').trim().toLowerCase();
      if (k) map.set(k, m);
    }
    return map;
  }, [members]);

  const resolveSalaryDepot = useMemo(() => {
    return (rec: Pick<SalaryEntry, 'depot' | 'code' | 'name' | 'area'>): { key: string; label: string } => {
      const explicit = (rec.depot || '').trim();
      if (explicit && !isGeneralDepot(explicit)) {
        const key = normalizeDepotKey(explicit);
        const label = formatDepotLabel(explicit);
        if (key && label) return { key, label };
      }
      const m =
        (rec.code && memberByCodeMap.get(rec.code.trim().toLowerCase())) ||
        (rec.name && memberByNameMap.get(rec.name.trim().toLowerCase())) ||
        matchMemberByCodeOrName(members, rec.code, rec.name) ||
        undefined;
      const memberDepot = (m?.depot || m?.zone || '').trim();
      if (memberDepot && !isGeneralDepot(memberDepot)) {
        const key = normalizeDepotKey(memberDepot);
        const label = formatDepotLabel(memberDepot);
        if (key && label) return { key, label };
      }
      const inferred = inferDepotFromArea(rec.area || '');
      if (inferred && !isGeneralDepot(inferred)) {
        const key = normalizeDepotKey(inferred);
        if (key) return { key, label: inferred };
      }
      return { key: 'general', label: '' };
    };
  }, [memberByCodeMap, memberByNameMap, members]);

  // Remove any legacy General depot entries from customDepots storage
  useEffect(() => {
    const rawCustom = readJsonArray<string>(SALARY_CUSTOM_DEPOTS_KEY);
    const cleaned = rawCustom.filter((d) => !isGeneralDepot(d));
    if (cleaned.length !== rawCustom.length) {
      writeJsonArray(SALARY_CUSTOM_DEPOTS_KEY, cleaned);
      setCustomDepots(cleaned);
    }
  }, []);

  // All salaries in activeMonth matching search & status (excluding removed General Depot)
  const monthSalariesBase = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return salaries
      .filter((r) => r.yearMonth === activeMonth)
      .filter((r) => !isGeneralDepot(resolveSalaryDepot(r).key))
      .filter((r) => statusFilter === 'ALL' || r.status === statusFilter)
      .filter((r) => {
        if (!q) return true;
        const depotLabel = resolveSalaryDepot(r).label.toLowerCase();
        return (
          r.name.toLowerCase().includes(q) ||
          r.code.toLowerCase().includes(q) ||
          r.designation.toLowerCase().includes(q) ||
          r.area.toLowerCase().includes(q) ||
          depotLabel.includes(q) ||
          r.note.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [salaries, activeMonth, statusFilter, searchQuery, resolveSalaryDepot]);

  // Available depots deduplicated by canonical key (never includes General or duplicate spellings)
  const availableDepots = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number }>();
    const ensure = (raw: string) => {
      if (isGeneralDepot(raw)) return;
      const key = normalizeDepotKey(raw);
      const label = formatDepotLabel(raw);
      if (!key || !label) return;
      if (!map.has(key)) map.set(key, { key, label, count: 0 });
    };
    for (const m of members) {
      const d = (m.depot || m.zone || '').trim();
      if (d) ensure(d);
    }
    for (const d of customDepots) {
      if (d.trim()) ensure(d);
    }
    for (const r of salaries) {
      if (r.depot?.trim()) ensure(r.depot);
    }
    for (const r of monthSalariesBase) {
      const resolved = resolveSalaryDepot(r);
      if (isGeneralDepot(resolved.key)) continue;
      if (!map.has(resolved.key)) {
        map.set(resolved.key, { key: resolved.key, label: resolved.label, count: 0 });
      }
      map.get(resolved.key)!.count += 1;
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [members, customDepots, salaries, monthSalariesBase, resolveSalaryDepot]);

  // Reset selected depot if it no longer exists
  useEffect(() => {
    if (
      selectedDepotKey !== 'ALL' &&
      !availableDepots.some((d) => d.key === selectedDepotKey)
    ) {
      setSelectedDepotKey('ALL');
    }
  }, [selectedDepotKey, availableDepots]);

  const filteredSalaries = useMemo(() => {
    if (selectedDepotKey === 'ALL') return monthSalariesBase;
    return monthSalariesBase.filter((r) => resolveSalaryDepot(r).key === selectedDepotKey);
  }, [monthSalariesBase, selectedDepotKey, resolveSalaryDepot]);

  // Separate depot-wise grouped sections (used when All Depots is selected, or single section when filtered)
  const salaryDepotGroups = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        label: string;
        rows: SalaryEntry[];
        totals: { count: number; basic: number; allowance: number; deduction: number; net: number; paid: number };
      }
    >();
    for (const rec of filteredSalaries) {
      const d = resolveSalaryDepot(rec);
      let g = groups.get(d.key);
      if (!g) {
        g = {
          key: d.key,
          label: d.label,
          rows: [],
          totals: { count: 0, basic: 0, allowance: 0, deduction: 0, net: 0, paid: 0 },
        };
        groups.set(d.key, g);
      }
      g.rows.push(rec);
      g.totals.count += 1;
      g.totals.basic = round2(g.totals.basic + rec.basicSalary);
      g.totals.allowance = round2(g.totals.allowance + rec.allowance);
      g.totals.deduction = round2(g.totals.deduction + rec.deduction);
      g.totals.net = round2(g.totals.net + rec.netSalary);
      g.totals.paid = round2(g.totals.paid + (rec.status === 'Paid' ? rec.netSalary : 0));
    }
    return Array.from(groups.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [filteredSalaries, resolveSalaryDepot]);

  const activeDepotLabel = useMemo(() => {
    if (selectedDepotKey === 'ALL') return '';
    return availableDepots.find((d) => d.key === selectedDepotKey)?.label || '';
  }, [selectedDepotKey, availableDepots]);

  const handleAddCustomDepot = () => {
    const label = formatDepotLabel(newDepotName);
    const key = normalizeDepotKey(label);
    if (!key || !label) return;
    if (!customDepots.some((d) => normalizeDepotKey(d) === key)) {
      const next = [...customDepots, label];
      setCustomDepots(next);
      writeJsonArray(SALARY_CUSTOM_DEPOTS_KEY, next);
    }
    setSelectedDepotKey(key);
    setNewDepotName('');
    setIsAddingDepot(false);
  };

  const filteredTaDas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return taDas
      .filter((r) => r.yearMonth === activeMonth)
      .filter((r) => statusFilter === 'ALL' || r.status === statusFilter)
      .filter((r) => {
        if (!q) return true;
        return (
          r.name.toLowerCase().includes(q) ||
          r.code.toLowerCase().includes(q) ||
          r.designation.toLowerCase().includes(q) ||
          r.area.toLowerCase().includes(q) ||
          r.note.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.name.localeCompare(b.name));
  }, [taDas, activeMonth, statusFilter, searchQuery]);

  const tadaPagination = useTablePagination(filteredTaDas, 20);
  const [depotPageMap, setDepotPageMap] = useState<Record<string, number>>({});
  const [depotPageSizeMap, setDepotPageSizeMap] = useState<Record<string, number>>({});


  const salaryTotals = useMemo(
    () =>
      filteredSalaries.reduce(
        (acc, r) => ({
          count: acc.count + 1,
          basic: round2(acc.basic + r.basicSalary),
          allowance: round2(acc.allowance + r.allowance),
          deduction: round2(acc.deduction + r.deduction),
          net: round2(acc.net + r.netSalary),
          paid: round2(acc.paid + (r.status === 'Paid' ? r.netSalary : 0)),
        }),
        { count: 0, basic: 0, allowance: 0, deduction: 0, net: 0, paid: 0 }
      ),
    [filteredSalaries]
  );

  const tadaTotals = useMemo(
    () =>
      filteredTaDas.reduce(
        (acc, r) => ({
          count: acc.count + 1,
          ta: round2(acc.ta + r.taAmount),
          da: round2(acc.da + r.daAmount),
          other: round2(acc.other + r.otherAmount),
          total: round2(acc.total + r.totalAmount),
          paid: round2(acc.paid + (r.status === 'Paid' ? r.totalAmount : 0)),
        }),
        { count: 0, ta: 0, da: 0, other: 0, total: 0, paid: 0 }
      ),
    [filteredTaDas]
  );

  const handleImportSalaryFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
      const working = [...salaries];
      const now = Date.now();

      const sheetCodeMap = buildKnownCodeMapFromSheets();
      let targetYmForView = '';
      let detectedDepotLabel = '';

      for (const file of files) {
        try {
          const { rows: parsedRows, billMonth, regionDepot } = await scanSalarySheetFileWithMeta(file);
          if (parsedRows.length === 0) {
            failedNames.push(file.name);
            lastErrorMsg = `No salary rows found in ${file.name}.`;
            continue;
          }
          const sheetDepot = formatDepotLabel(regionDepot || '');
          if (sheetDepot && !detectedDepotLabel) detectedDepotLabel = sheetDepot;
          const rowYm =
            billMonth && /^\d{4}-\d{2}$/.test(billMonth) ? billMonth : activeMonth;
          if (!targetYmForView) targetYmForView = rowYm;

          parsedRows.forEach((row, idx) => {
            const matchedMember = matchMemberByCodeOrName(members, row.code, row.name);
            const code = lookupKnownCode(members, row.code, row.name, sheetCodeMap);
            const name = row.name.trim() || matchedMember?.name || '';
            if (!name && !code) return;
            const designation = row.designation.trim() || matchedMember?.designation || '';
            const area = row.area.trim() || matchedMember?.area || '';
            const resolvedDepot =
              activeDepotLabel ||
              sheetDepot ||
              formatDepotLabel(matchedMember?.depot || matchedMember?.zone || '') ||
              inferDepotFromArea(area) ||
              availableDepots[0]?.label ||
              '';
            const basicSalary = round2(row.basicSalary);
            const allowance = round2(row.allowance);
            const deduction = round2(row.deduction);
            const netSalary =
              row.netSalary > 0 || (basicSalary === 0 && allowance === 0 && deduction === 0)
                ? round2(row.netSalary)
                : round2(basicSalary + allowance - deduction);
            const status: PaymentStatus = row.status === 'Paid' ? 'Paid' : 'Pending';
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
                depot: activeDepotLabel || sheetDepot || working[matchIdx].depot || resolvedDepot,
                code: code || working[matchIdx].code,
                name: name || working[matchIdx].name,
                designation: designation || working[matchIdx].designation,
                area: area || working[matchIdx].area,
                basicSalary,
                allowance,
                deduction,
                netSalary,
                status,
                note: note || working[matchIdx].note,
              };
              updatedCount += 1;
            } else {
              working.push({
                id: `sal_imp_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
                yearMonth: rowYm,
                depot: resolvedDepot,
                code,
                name,
                designation,
                area,
                basicSalary,
                allowance,
                deduction,
                netSalary,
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
        setSalaries(working);
        writeJsonArray(SALARY_STORAGE_KEY, working);
        notifySalaryUpdated();
        if (targetYmForView && targetYmForView !== activeMonth) {
          setActiveMonth(targetYmForView);
        }
        const effectiveDepot = activeDepotLabel || detectedDepotLabel;
        if (!activeDepotLabel && detectedDepotLabel) {
          const dk = normalizeDepotKey(detectedDepotLabel);
          if (dk) setSelectedDepotKey(dk);
        }
        const parts: string[] = [];
        if (addedCount > 0) parts.push(`${addedCount} added`);
        if (updatedCount > 0) parts.push(`${updatedCount} updated`);
        const depotText = effectiveDepot ? `${effectiveDepot} Depot · ` : '';
        const msg = `Auto-filled Monthly Salary (${depotText}${formatDisplayMonth(displayYm)}): ${parts.join(', ')}.`;
        setImportStatus({ kind: 'ok', text: msg });
        emitActivitySms('upload', 'Salary Auto-Filled', msg);
      } else {
        const msg = lastErrorMsg || `Could not extract salary rows from ${failedNames.join(', ')}.`;
        setImportStatus({ kind: 'err', text: msg });
        emitActivitySms('delete', 'Import Failed', msg);
      }
    } finally {
      setIsImportingSheet(false);
    }
  };

  const handleImportTaDaFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
      const working = [...taDas];
      const now = Date.now();
      const fallbackDate = defaultDateForMonth(activeMonth);

      const sheetCodeMap = buildKnownCodeMapFromSheets();
      let targetYmForView = '';

      for (const file of files) {
        try {
          const { rows: parsedRows, documentDate, billMonth } = await scanTaDaSheetFile(file);
          if (parsedRows.length === 0) {
            failedNames.push(file.name);
            lastErrorMsg = `No TA/DA rows found in ${file.name}.`;
            continue;
          }
          const sheetFallbackDate =
            documentDate && /^\d{4}-\d{2}-\d{2}$/.test(documentDate) ? documentDate : fallbackDate;
          if (billMonth && /^\d{4}-\d{2}$/.test(billMonth) && !targetYmForView) {
            targetYmForView = billMonth;
          }

          parsedRows.forEach((row, idx) => {
            const matchedMember = matchMemberByCodeOrName(members, row.code, row.name);
            const code = lookupKnownCode(members, row.code, row.name, sheetCodeMap);
            const name = row.name.trim() || matchedMember?.name || '';
            if (!name && !code) return;
            const designation = row.designation.trim() || matchedMember?.designation || '';
            const area = row.area.trim() || matchedMember?.area || '';
            const rowDate =
              row.date && /^\d{4}-\d{2}-\d{2}$/.test(row.date) ? row.date : sheetFallbackDate;
            const rowYm =
              (billMonth && /^\d{4}-\d{2}$/.test(billMonth) ? billMonth : '') ||
              rowDate.slice(0, 7) ||
              activeMonth;
            if (!targetYmForView) targetYmForView = rowYm;

            const taAmount = round2(Math.max(0, row.taAmount));
            const daAmount = round2(Math.max(0, row.daAmount));
            const otherAmount = round2(Math.max(0, row.otherAmount));
            const totalAmount =
              row.totalAmount > 0 || (taAmount === 0 && daAmount === 0 && otherAmount === 0)
                ? round2(Math.max(0, row.totalAmount))
                : round2(taAmount + daAmount + otherAmount);
            const status: PaymentStatus = row.status === 'Paid' ? 'Paid' : 'Pending';
            const note = row.note.trim();

            const matchIdx = working.findIndex((existing) => {
              if (existing.yearMonth !== rowYm) return false;
              if (existing.date !== rowDate) return false;
              if (code && existing.code.trim()) {
                return existing.code.trim().toLowerCase() === code.toLowerCase();
              }
              return existing.name.trim().toLowerCase() === name.toLowerCase();
            });

            if (matchIdx >= 0) {
              working[matchIdx] = {
                ...working[matchIdx],
                code: code || working[matchIdx].code,
                name: name || working[matchIdx].name,
                designation: designation || working[matchIdx].designation,
                area: area || working[matchIdx].area,
                taAmount,
                daAmount,
                otherAmount,
                totalAmount,
                status,
                note: note || working[matchIdx].note,
              };
              updatedCount += 1;
            } else {
              working.push({
                id: `tada_imp_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
                yearMonth: rowYm,
                date: rowDate,
                code,
                name,
                designation,
                area,
                taAmount,
                daAmount,
                otherAmount,
                totalAmount,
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
        setTaDas(working);
        writeJsonArray(TADA_STORAGE_KEY, working);
        if (targetYmForView && targetYmForView !== activeMonth) {
          setActiveMonth(targetYmForView);
        }
        const parts: string[] = [];
        if (addedCount > 0) parts.push(`${addedCount} added`);
        if (updatedCount > 0) parts.push(`${updatedCount} updated`);
        const msg = `Auto-filled TA/DA (${formatDisplayMonth(displayYm)}): ${parts.join(', ')}.`;
        setImportStatus({ kind: 'ok', text: msg });
        emitActivitySms('upload', 'TA/DA Auto-Filled', msg);
      } else {
        const msg = lastErrorMsg || `Could not extract TA/DA rows from ${failedNames.join(', ')}.`;
        setImportStatus({ kind: 'err', text: msg });
        emitActivitySms('delete', 'Import Failed', msg);
      }
    } finally {
      setIsImportingSheet(false);
    }
  };

  const openAddForm = () => {
    setEditingId(null);
    setForm({
      date: defaultDateForMonth(activeMonth),
      depot: activeDepotLabel || availableDepots[0]?.label || '',
      code: '',
      name: '',
      designation: '',
      area: '',
      col1: '',
      col2: '',
      col3: '',
      status: 'Pending',
      note: '',
    });
    setFormError('');
    setIsFormOpen(true);
  };

  const openEditSalary = (rec: SalaryEntry) => {
    setEditingId(rec.id);
    setForm({
      date: `${rec.yearMonth}-01`,
      depot: resolveSalaryDepot(rec).label,
      code: rec.code,
      name: rec.name,
      designation: rec.designation,
      area: rec.area,
      col1: rec.basicSalary ? String(rec.basicSalary) : '',
      col2: rec.allowance ? String(rec.allowance) : '',
      col3: rec.deduction ? String(rec.deduction) : '',
      status: rec.status,
      note: rec.note || '',
    });
    setFormError('');
    setIsFormOpen(true);
  };

  const openEditTaDa = (rec: TaDaEntry) => {
    setEditingId(rec.id);
    setForm({
      date: rec.date || defaultDateForMonth(rec.yearMonth),
      depot: '',
      code: rec.code,
      name: rec.name,
      designation: rec.designation,
      area: rec.area,
      col1: rec.taAmount ? String(rec.taAmount) : '',
      col2: rec.daAmount ? String(rec.daAmount) : '',
      col3: rec.otherAmount ? String(rec.otherAmount) : '',
      status: rec.status,
      note: rec.note || '',
    });
    setFormError('');
    setIsFormOpen(true);
  };

  const handleSelectMember = (val: string) => {
    const found = memberOptions.find((m) => (m.code && m.code === val) || m.id === val);
    if (!found) {
      setForm((p) => ({ ...p, code: '', name: '', designation: '', area: '' }));
      return;
    }
    const memberDepot = formatDepotLabel((found.depot || found.zone || '').trim());
    setForm((p) => ({
      ...p,
      depot: memberDepot || p.depot,
      code: (found.code || '').trim(),
      name: (found.name || '').trim(),
      designation: (found.designation || '').trim(),
      area: (found.area || found.market || found.depot || '').trim(),
    }));
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = form.name.trim();
    if (!cleanName) {
      setFormError('Please select or enter a member name.');
      return;
    }

    const v1 = round2(Math.max(0, Number.parseFloat(form.col1) || 0));
    const v2 = round2(Math.max(0, Number.parseFloat(form.col2) || 0));
    const v3 = round2(Math.max(0, Number.parseFloat(form.col3) || 0));

    if (mode === 'salary') {
      const net = round2(v1 + v2 - v3);
      const savedDepot =
        formatDepotLabel(form.depot) ||
        activeDepotLabel ||
        inferDepotFromArea(form.area) ||
        availableDepots[0]?.label ||
        '';
      if (editingId) {
        const next = salaries.map((r) =>
          r.id === editingId
            ? {
                ...r,
                depot: savedDepot,
                code: form.code.trim(),
                name: cleanName,
                designation: form.designation.trim(),
                area: form.area.trim(),
                basicSalary: v1,
                allowance: v2,
                deduction: v3,
                netSalary: net,
                status: form.status,
                note: form.note.trim(),
              }
            : r
        );
        setSalaries(next);
        writeJsonArray(SALARY_STORAGE_KEY, next);
        notifySalaryUpdated();
        setIsFormOpen(false);
        emitActivitySms(
          'edit',
          'Salary Updated',
          `${cleanName} (${savedDepot} · ${formatTaka(net)}) updated for ${formatDisplayMonth(activeMonth)}.`
        );
        return;
      }
      const created: SalaryEntry = {
        id: `sal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        yearMonth: activeMonth,
        depot: savedDepot,
        code: form.code.trim(),
        name: cleanName,
        designation: form.designation.trim(),
        area: form.area.trim(),
        basicSalary: v1,
        allowance: v2,
        deduction: v3,
        netSalary: net,
        status: form.status,
        note: form.note.trim(),
        createdAtMs: Date.now(),
      };
      const next = [created, ...salaries];
      setSalaries(next);
      writeJsonArray(SALARY_STORAGE_KEY, next);
      notifySalaryUpdated();
      setIsFormOpen(false);
      emitActivitySms(
        'update',
        'Salary Added',
        `${cleanName} (${savedDepot} · ${formatTaka(net)}) added for ${formatDisplayMonth(activeMonth)}.`
      );
      return;
    }

    // TA/DA save
    const targetDate = form.date || defaultDateForMonth(activeMonth);
    const targetYm = targetDate.slice(0, 7) || activeMonth;
    const total = round2(v1 + v2 + v3);
    if (editingId) {
      const next = taDas.map((r) =>
        r.id === editingId
          ? {
              ...r,
              yearMonth: targetYm,
              date: targetDate,
              code: form.code.trim(),
              name: cleanName,
              designation: form.designation.trim(),
              area: form.area.trim(),
              taAmount: v1,
              daAmount: v2,
              otherAmount: v3,
              totalAmount: total,
              status: form.status,
              note: form.note.trim(),
            }
          : r
      );
      setTaDas(next);
      writeJsonArray(TADA_STORAGE_KEY, next);
      setActiveMonth(targetYm);
      setIsFormOpen(false);
      emitActivitySms(
        'edit',
        'TA/DA Updated',
        `${cleanName} (${formatTaka(total)}) updated for ${formatDisplayMonth(targetYm)}.`
      );
      return;
    }
    const created: TaDaEntry = {
      id: `tada_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      yearMonth: targetYm,
      date: targetDate,
      code: form.code.trim(),
      name: cleanName,
      designation: form.designation.trim(),
      area: form.area.trim(),
      taAmount: v1,
      daAmount: v2,
      otherAmount: v3,
      totalAmount: total,
      status: form.status,
      note: form.note.trim(),
      createdAtMs: Date.now(),
    };
    const next = [created, ...taDas];
    setTaDas(next);
    writeJsonArray(TADA_STORAGE_KEY, next);
    setActiveMonth(targetYm);
    setIsFormOpen(false);
    emitActivitySms(
      'update',
      'TA/DA Added',
      `${cleanName} (${formatTaka(total)}) added for ${formatDisplayMonth(targetYm)}.`
    );
  };

  const handleDeleteRow = (id: string, name: string) => {
    if (mode === 'salary') {
      const next = salaries.filter((r) => r.id !== id);
      setSalaries(next);
      writeJsonArray(SALARY_STORAGE_KEY, next);
      notifySalaryUpdated();
      setConfirmDeleteId(null);
      emitActivitySms(
        'delete',
        'Salary Deleted',
        `${name} removed from ${formatDisplayMonth(activeMonth)}.`
      );
    } else {
      const next = taDas.filter((r) => r.id !== id);
      setTaDas(next);
      writeJsonArray(TADA_STORAGE_KEY, next);
      setConfirmDeleteId(null);
      emitActivitySms(
        'delete',
        'TA/DA Deleted',
        `${name} removed from ${formatDisplayMonth(activeMonth)}.`
      );
    }
  };

  const handleToggleStatus = (id: string) => {
    if (mode === 'salary') {
      const next = salaries.map((r) =>
        r.id === id ? { ...r, status: (r.status === 'Paid' ? 'Pending' : 'Paid') as PaymentStatus } : r
      );
      setSalaries(next);
      writeJsonArray(SALARY_STORAGE_KEY, next);
      notifySalaryUpdated();
      const updated = next.find((r) => r.id === id);
      if (updated) {
        emitActivitySms(
          'update',
          'Salary Status Updated',
          `${updated.name} marked as ${updated.status}.`
        );
      }
    } else {
      const next = taDas.map((r) =>
        r.id === id ? { ...r, status: (r.status === 'Paid' ? 'Pending' : 'Paid') as PaymentStatus } : r
      );
      setTaDas(next);
      writeJsonArray(TADA_STORAGE_KEY, next);
      const updated = next.find((r) => r.id === id);
      if (updated) {
        emitActivitySms(
          'update',
          'TA/DA Status Updated',
          `${updated.name} marked as ${updated.status}.`
        );
      }
    }
  };

  const handleExportCsv = () => {
    if (mode === 'salary') {
      const depotSlug = activeDepotLabel
        ? `-${activeDepotLabel.toLowerCase().replace(/\s+/g, '-')}`
        : '-all-depots';
      exportCsvFile(
        `monthly-salary-${activeMonth}${depotSlug}.csv`,
        ['SL', 'Month', 'Depot', 'Code', 'Name', 'Designation', 'Area', 'Basic Salary', 'Allowance', 'Deduction', 'Net Salary', 'Status', 'Remarks'],
        filteredSalaries.map((r, i) => [
          i + 1,
          r.yearMonth,
          resolveSalaryDepot(r).label,
          r.code,
          r.name,
          r.designation,
          r.area,
          r.basicSalary,
          r.allowance,
          r.deduction,
          r.netSalary,
          r.status,
          r.note,
        ])
      );
    } else {
      exportCsvFile(
        `monthly-tada-${activeMonth}.csv`,
        ['SL', 'Date', 'Code', 'Name', 'Designation', 'Area', 'TA', 'DA', 'Other', 'Total', 'Status', 'Remarks'],
        filteredTaDas.map((r, i) => [
          i + 1,
          r.date,
          r.code,
          r.name,
          r.designation,
          r.area,
          r.taAmount,
          r.daAmount,
          r.otherAmount,
          r.totalAmount,
          r.status,
          r.note,
        ])
      );
    }
  };

  const liveCalc = useMemo(() => {
    const a = Number.parseFloat(form.col1) || 0;
    const b = Number.parseFloat(form.col2) || 0;
    const c = Number.parseFloat(form.col3) || 0;
    return mode === 'salary' ? round2(a + b - c) : round2(a + b + c);
  }, [form.col1, form.col2, form.col3, mode]);

  return (
    <div className="w-full flex-1 flex flex-col space-y-3 p-3 sm:p-4">
      {/* Frozen Header & Toolbar */}
      <div className="no-print sticky top-[48px] z-30 -mx-3 sm:-mx-4 border-b border-slate-200 bg-white px-3 sm:px-4 py-2.5 shadow-xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <h2 className="text-base sm:text-lg font-bold text-black whitespace-nowrap">
              {mode === 'salary' ? 'Monthly Salary' : 'TA/DA'}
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
                placeholder="Search code, name, area..."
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
            {/* Hidden file inputs for auto-fill import (PDF, Picture, DOCX) */}
            <input
              ref={pdfInputRef}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              onChange={(e) =>
                void (mode === 'salary' ? handleImportSalaryFiles(e) : handleImportTaDaFiles(e))
              }
              className="hidden"
            />
            <input
              ref={pictureInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
              multiple
              onChange={(e) =>
                void (mode === 'salary' ? handleImportSalaryFiles(e) : handleImportTaDaFiles(e))
              }
              className="hidden"
            />
            <input
              ref={docxInputRef}
              type="file"
              accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              multiple
              onChange={(e) =>
                void (mode === 'salary' ? handleImportSalaryFiles(e) : handleImportTaDaFiles(e))
              }
              className="hidden"
            />

            {/* Auto-Fill Upload Icon Buttons: PDF, Picture, DOCX (Monthly Salary & TA/DA) */}
            <button
              type="button"
              disabled={isImportingSheet}
              onClick={() => pdfInputRef.current?.click()}
              title={
                mode === 'salary'
                  ? 'Upload Salary PDF to auto-fill table'
                  : 'Upload TA/DA PDF to auto-fill table'
              }
              aria-label={mode === 'salary' ? 'Upload Salary PDF' : 'Upload TA/DA PDF'}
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
              title={
                mode === 'salary'
                  ? 'Upload Salary Picture (PNG/JPG/WebP) to auto-fill table'
                  : 'Upload TA/DA Picture (PNG/JPG/WebP) to auto-fill table'
              }
              aria-label={mode === 'salary' ? 'Upload Salary Picture' : 'Upload TA/DA Picture'}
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
              title={
                mode === 'salary'
                  ? 'Upload Salary DOCX to auto-fill table'
                  : 'Upload TA/DA DOCX to auto-fill table'
              }
              aria-label={mode === 'salary' ? 'Upload Salary DOCX' : 'Upload TA/DA DOCX'}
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
              <span>{mode === 'salary' ? 'Add Salary' : 'Add TA/DA'}</span>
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

        {/* Depot-wise Switcher Strip (Monthly Salary only) */}
        {mode === 'salary' && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mr-1">
              Depot:
            </span>
            <button
              type="button"
              onClick={() => setSelectedDepotKey('ALL')}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                selectedDepotKey === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-slate-50 text-black hover:bg-slate-100'
              }`}
            >
              All Depots ({monthSalariesBase.length})
            </button>
            {availableDepots.map((d) => (
              <button
                key={d.key}
                type="button"
                onClick={() => setSelectedDepotKey(d.key)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  selectedDepotKey === d.key
                    ? 'bg-blue-600 text-white'
                    : 'border border-slate-200 bg-white text-black hover:bg-blue-50 hover:border-blue-200'
                }`}
              >
                {d.label} Depot ({d.count})
              </button>
            ))}
            {isAddingDepot ? (
              <div className="inline-flex items-center gap-1">
                <input
                  type="text"
                  value={newDepotName}
                  onChange={(e) => setNewDepotName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomDepot();
                    } else if (e.key === 'Escape') {
                      setIsAddingDepot(false);
                      setNewDepotName('');
                    }
                  }}
                  placeholder="Depot name..."
                  autoFocus
                  className="w-28 rounded-lg border border-blue-400 bg-white px-2 py-1 text-xs text-black focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddCustomDepot}
                  className="rounded-lg bg-blue-600 px-2 py-1 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingDepot(false);
                    setNewDepotName('');
                  }}
                  aria-label="Cancel add depot"
                  className="rounded-lg border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setIsAddingDepot(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-dashed border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-700 cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                <span>Depot</span>
              </button>
            )}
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
              ? mode === 'salary'
                ? 'Reading file & auto-filling Monthly Salary table...'
                : 'Reading file & auto-filling TA/DA table...'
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

      {/* Summary Strip */}
      {mode === 'salary' ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">
              Employees
            </p>
            <p className="mt-0.5 font-mono-num text-base font-bold text-black">
              {salaryTotals.count}
            </p>
          </div>
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-blue-700">
              Total Gross
            </p>
            <p className="mt-0.5 font-mono-num text-base font-bold text-blue-800">
              {formatTaka(salaryTotals.basic + salaryTotals.allowance)}
            </p>
          </div>
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-rose-700">
              Deduction
            </p>
            <p className="mt-0.5 font-mono-num text-base font-bold text-rose-700">
              {formatTaka(salaryTotals.deduction)}
            </p>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
              Net Salary
            </p>
            <p className="mt-0.5 font-mono-num text-base font-bold text-emerald-800">
              {formatTaka(salaryTotals.net)}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">
              Entries
            </p>
            <p className="mt-0.5 font-mono-num text-base font-bold text-black">
              {tadaTotals.count}
            </p>
          </div>
          <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-sky-700">
              Total TA
            </p>
            <p className="mt-0.5 font-mono-num text-base font-bold text-sky-800">
              {formatTaka(tadaTotals.ta)}
            </p>
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-800">
              Total DA + Other
            </p>
            <p className="mt-0.5 font-mono-num text-base font-bold text-black">
              {formatTaka(tadaTotals.da + tadaTotals.other)}
            </p>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
              Grand Total TA/DA
            </p>
            <p className="mt-0.5 font-mono-num text-base font-bold text-emerald-800">
              {formatTaka(tadaTotals.total)}
            </p>
          </div>
        </div>
      )}

      {/* Print Header */}
      <div className="hidden print:block text-center pb-2">
        <h2 className="text-lg font-extrabold text-black">
          ALBION LABORATORIES LIMITED — {activeDepotLabel ? `${activeDepotLabel.toUpperCase()} DEPOT` : 'ALL DEPOTS'}
        </h2>
        <p className="text-sm font-bold text-black">
          {mode === 'salary' ? 'Monthly Salary Sheet' : 'Monthly TA/DA Sheet'} —{' '}
          {formatDisplayMonth(activeMonth)}
        </p>
      </div>

      {/* Data Table */}
      {mode === 'salary' ? (
        <div className="flex-1 flex flex-col space-y-4">
          {salaryDepotGroups.length === 0 ? (
            <div className="flex-1 flex items-center justify-center min-h-[calc(100dvh-290px)] rounded-lg border border-slate-200 bg-white py-12 px-4 text-center text-sm text-slate-600">
              <div>
                No salary entries for{' '}
                {activeDepotLabel ? `${activeDepotLabel} Depot — ` : ''}
                {formatDisplayMonth(activeMonth)}. Upload a{' '}
                <span className="font-semibold text-rose-700">PDF</span>,{' '}
                <span className="font-semibold text-emerald-700">Picture</span>, or{' '}
                <span className="font-semibold text-blue-700">DOCX</span> or click{' '}
                <span className="font-semibold text-blue-700">+ Add Salary</span> to add rows.
              </div>
            </div>
          ) : (
            salaryDepotGroups.map((group) => {
              const gPageSize = depotPageSizeMap[group.key] ?? 20;
              const gEffSize = gPageSize > 0 ? gPageSize : Math.max(group.rows.length, 1);
              const gTotalPages = Math.max(1, Math.ceil(group.rows.length / gEffSize));
              const gPage = Math.min(Math.max(1, depotPageMap[group.key] ?? 1), gTotalPages);
              const gStart = group.rows.length === 0 ? 0 : (gPage - 1) * gEffSize;
              const gEnd =
                group.rows.length === 0
                  ? 0
                  : gPageSize === 0
                    ? group.rows.length
                    : Math.min(group.rows.length, gStart + gPageSize);
              const gVisibleRows = gPageSize === 0 ? group.rows : group.rows.slice(gStart, gEnd);
              return (
              <section
                key={group.key}
                className={`flex flex-col rounded-lg border border-slate-200 bg-white overflow-hidden ${
                  salaryDepotGroups.length === 1 ? 'flex-1' : ''
                }`}
              >
                {/* Depot Section Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-900 px-3 py-2 text-white">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs sm:text-sm font-bold tracking-wide">
                      {group.label} Depot
                    </h3>
                    <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold">
                      {group.totals.count} {group.totals.count === 1 ? 'Employee' : 'Employees'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono-num">
                    <span>Gross: {formatTaka(group.totals.basic + group.totals.allowance)}</span>
                    {group.totals.deduction > 0 && (
                      <span className="text-rose-300">
                        Ded: {formatTaka(group.totals.deduction)}
                      </span>
                    )}
                    <span className="font-bold text-emerald-300">
                      Net: {formatTaka(group.totals.net)}
                    </span>
                  </div>
                </div>

                <div className={`overflow-auto ${salaryDepotGroups.length === 1 ? 'flex-1 min-h-[calc(100dvh-330px)]' : ''}`}>
                  <table className="w-full border-separate border-spacing-0 text-left text-xs">
                    <thead>
                      <tr className="bg-sky-50 text-black font-bold">
                        <th className="w-[44px] bg-sky-50 border-b border-r border-slate-200 px-2 py-2.5 text-center whitespace-nowrap">
                          SL
                        </th>
                        <th className="bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 whitespace-nowrap">
                          Code
                        </th>
                        <th className="bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">
                          Name
                        </th>
                        <th className="bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 whitespace-nowrap">
                          Designation
                        </th>
                        <th className="bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 whitespace-nowrap">
                          Area
                        </th>
                        <th className="bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-right whitespace-nowrap">
                          Basic / Fixed
                        </th>
                        <th className="bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-right whitespace-nowrap">
                          Allowance
                        </th>
                        <th className="bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-right whitespace-nowrap">
                          Deduction
                        </th>
                        <th className="bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">
                          Net Salary
                        </th>
                        <th className="bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-center whitespace-nowrap">
                          Status
                        </th>
                        <th className="bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 whitespace-nowrap">
                          Remarks
                        </th>
                        <th className="no-print w-[84px] bg-sky-50 border-b border-slate-200 px-2 py-2.5 text-center whitespace-nowrap">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {gVisibleRows.map((rec, idx) => (
                        <tr
                          key={rec.id}
                          className={
                            idx % 2 === 0
                              ? 'bg-white hover:bg-sky-50/50'
                              : 'bg-slate-50/60 hover:bg-sky-50/50'
                          }
                        >
                          <td className="border-b border-r border-slate-200 px-2 py-2 text-center font-mono-num">
                            {gStart + idx + 1}
                          </td>
                          <td
                            className={`border-b border-r border-slate-200 px-2 py-1.5 font-mono-num whitespace-nowrap ${
                              !rec.code ? 'bg-amber-50/60' : ''
                            }`}
                          >
                            {editingCodeKey === `sal:${rec.id}` ? (
                              <input
                                type="text"
                                autoFocus
                                value={editingCodeValue}
                                onChange={(e) => setEditingCodeValue(e.target.value)}
                                onBlur={() => commitInlineCodeEdit('salary', rec)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    commitInlineCodeEdit('salary', rec);
                                  } else if (e.key === 'Escape') {
                                    setEditingCodeKey(null);
                                  }
                                }}
                                className="w-[68px] rounded border border-blue-500 bg-white px-1.5 py-0.5 text-xs font-mono-num text-black focus:outline-none"
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCodeKey(`sal:${rec.id}`);
                                  setEditingCodeValue(rec.code || '');
                                }}
                                title="Click to update code across Salary, TA/DA & Incentive"
                                className={`min-w-[36px] rounded px-1 py-0.5 text-left cursor-pointer hover:bg-blue-50 hover:text-blue-700 hover:underline decoration-dashed ${
                                  rec.code ? 'text-black' : 'text-amber-700 font-semibold'
                                }`}
                              >
                                {rec.code || '+ Code'}
                              </button>
                            )}
                          </td>
                          <td className="border-b border-r border-slate-200 px-3 py-2 font-semibold text-black whitespace-nowrap">
                            {rec.name}
                          </td>
                          <td className="border-b border-r border-slate-200 px-2.5 py-2 text-slate-700 whitespace-nowrap">
                            {rec.designation || '-'}
                          </td>
                          <td className="border-b border-r border-slate-200 px-2.5 py-2 text-slate-700 whitespace-nowrap">
                            {rec.area || '-'}
                          </td>
                          <td className="border-b border-r border-slate-200 px-2.5 py-2 text-right font-mono-num">
                            {formatTaka(rec.basicSalary)}
                          </td>
                          <td className="border-b border-r border-slate-200 px-2.5 py-2 text-right font-mono-num">
                            {formatTaka(rec.allowance)}
                          </td>
                          <td className="border-b border-r border-slate-200 px-2.5 py-2 text-right font-mono-num text-rose-700">
                            {formatTaka(rec.deduction)}
                          </td>
                          <td className="border-b border-r border-slate-200 px-3 py-2 text-right font-mono-num font-bold text-black">
                            {formatTaka(rec.netSalary)}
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
                          <td className="border-b border-r border-slate-200 px-2.5 py-2 text-slate-700 max-w-[160px] truncate">
                            {rec.note || '-'}
                          </td>
                          <td className="no-print border-b border-slate-200 px-2 py-1.5 text-center whitespace-nowrap">
                            {confirmDeleteId === rec.id ? (
                              <div className="inline-flex items-center gap-0.5">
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
                                  className="rounded border border-slate-300 bg-white px-1 py-0.5 text-[10px] cursor-pointer"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditSalary(rec)}
                                  aria-label="Edit salary"
                                  className="inline-flex h-6 w-6 items-center justify-center rounded border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(rec.id)}
                                  aria-label="Delete salary"
                                  className="inline-flex h-6 w-6 items-center justify-center rounded border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-50/70 font-bold text-slate-900">
                        <td
                          colSpan={5}
                          className="border-t border-t-slate-200 border-r border-slate-200 px-3 py-2 text-right"
                        >
                          {group.label} Depot Total ({group.totals.count})
                        </td>
                        <td className="border-t border-t-slate-200 border-r border-slate-200 px-2.5 py-2 text-right font-mono-num">
                          {formatTaka(group.totals.basic)}
                        </td>
                        <td className="border-t border-t-slate-200 border-r border-slate-200 px-2.5 py-2 text-right font-mono-num">
                          {formatTaka(group.totals.allowance)}
                        </td>
                        <td className="border-t border-t-slate-200 border-r border-slate-200 px-2.5 py-2 text-right font-mono-num text-rose-800">
                          {formatTaka(group.totals.deduction)}
                        </td>
                        <td className="border-t border-t-slate-200 border-r border-slate-200 px-3 py-2 text-right font-mono-num">
                          {formatTaka(group.totals.net)}
                        </td>
                        <td
                          colSpan={2}
                          className="border-t border-t-slate-200 border-r border-slate-200 px-2.5 py-2 text-center text-[11px]"
                        >
                          Paid: {formatTaka(group.totals.paid)}
                        </td>
                        <td className="no-print border-t border-t-slate-200" />
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <TablePaginationBar
                  totalItems={group.rows.length}
                  page={gPage}
                  pageSize={gPageSize}
                  onPageChange={(nextPage) =>
                    setDepotPageMap((prev) => ({ ...prev, [group.key]: nextPage }))
                  }
                  onPageSizeChange={(nextSize) => {
                    setDepotPageSizeMap((prev) => ({ ...prev, [group.key]: nextSize }));
                    setDepotPageMap((prev) => ({ ...prev, [group.key]: 1 }));
                  }}
                  className="mt-auto"
                />
              </section>
            );})
          )}

          {/* Combined Grand Total across visible depots when multiple depots are shown */}
          {salaryDepotGroups.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border-2 border-black bg-slate-200 px-3.5 py-2.5 text-xs font-bold text-black">
              <span>
                GRAND TOTAL — ALL DEPOTS ({salaryTotals.count} Employees across {salaryDepotGroups.length} Depots)
              </span>
              <div className="flex flex-wrap items-center gap-4 font-mono-num">
                <span>Basic: {formatTaka(salaryTotals.basic)}</span>
                <span>Allow: {formatTaka(salaryTotals.allowance)}</span>
                <span className="text-rose-800">Ded: {formatTaka(salaryTotals.deduction)}</span>
                <span className="text-sm">Net: {formatTaka(salaryTotals.net)}</span>
                <span className="text-emerald-800">Paid: {formatTaka(salaryTotals.paid)}</span>
              </div>
            </div>
          )}
        </div>
      ) : (
      <div className="flex-1 flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex-1 min-h-[calc(100dvh-265px)] overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-left text-xs">
            <thead>
              <tr className="bg-sky-50 text-black font-bold">
                <th className="sticky top-0 z-20 w-[44px] bg-sky-50 border-b border-r border-slate-200 px-2 py-2.5 text-center whitespace-nowrap">
                  SL
                </th>
                <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 whitespace-nowrap">
                  Date
                </th>
                <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 whitespace-nowrap">
                  Code
                </th>
                <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 whitespace-nowrap">
                  Name
                </th>
                <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 whitespace-nowrap">
                  Designation
                </th>
                <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 whitespace-nowrap">
                  Area
                </th>
                <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-right whitespace-nowrap">
                  TA (Travel)
                </th>
                <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-right whitespace-nowrap">
                  DA (Daily)
                </th>
                <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-right whitespace-nowrap">
                  Other
                </th>
                <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">
                  Total
                </th>
                <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 text-center whitespace-nowrap">
                  Status
                </th>
                <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-200 px-2.5 py-2.5 whitespace-nowrap">
                  Remarks
                </th>
                <th className="no-print sticky top-0 z-20 w-[84px] bg-sky-50 border-b border-slate-200 px-2 py-2.5 text-center whitespace-nowrap">
                  Action
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredTaDas.length === 0 ? (
                <tr>
                  <td colSpan={13} className="py-12 text-center text-sm text-slate-600">
                    No TA/DA entries for {formatDisplayMonth(activeMonth)}. Upload a{' '}
                    <span className="font-semibold text-rose-700">PDF</span>,{' '}
                    <span className="font-semibold text-emerald-700">Picture</span>, or{' '}
                    <span className="font-semibold text-blue-700">DOCX</span> or click{' '}
                    <span className="font-semibold text-blue-700">+ Add TA/DA</span> to add bills.
                  </td>
                </tr>
              ) : (
                tadaPagination.paginatedItems.map((rec, idx) => (
                  <tr
                    key={rec.id}
                    className={
                      idx % 2 === 0
                        ? 'bg-white hover:bg-sky-50/50'
                        : 'bg-slate-50/60 hover:bg-sky-50/50'
                    }
                  >
                    <td className="border-b border-r border-slate-200 px-2 py-2 text-center font-mono-num">
                      {tadaPagination.startIndex + idx + 1}
                    </td>
                    <td className="border-b border-r border-slate-200 px-2.5 py-2 font-mono-num whitespace-nowrap">
                      {rec.date}
                    </td>
                    <td
                      className={`border-b border-r border-slate-200 px-2 py-1.5 font-mono-num whitespace-nowrap ${
                        !rec.code ? 'bg-amber-50/60' : ''
                      }`}
                    >
                      {editingCodeKey === `tada:${rec.id}` ? (
                        <input
                          type="text"
                          autoFocus
                          value={editingCodeValue}
                          onChange={(e) => setEditingCodeValue(e.target.value)}
                          onBlur={() => commitInlineCodeEdit('ta_da', rec)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitInlineCodeEdit('ta_da', rec);
                            } else if (e.key === 'Escape') {
                              setEditingCodeKey(null);
                            }
                          }}
                          className="w-[68px] rounded border border-blue-500 bg-white px-1.5 py-0.5 text-xs font-mono-num text-black focus:outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCodeKey(`tada:${rec.id}`);
                            setEditingCodeValue(rec.code || '');
                          }}
                          title="Click to update code across Salary, TA/DA & Incentive"
                          className={`min-w-[36px] rounded px-1 py-0.5 text-left cursor-pointer hover:bg-blue-50 hover:text-blue-700 hover:underline decoration-dashed ${
                            rec.code ? 'text-black' : 'text-amber-700 font-semibold'
                          }`}
                        >
                          {rec.code || '+ Code'}
                        </button>
                      )}
                    </td>
                    <td className="border-b border-r border-slate-200 px-3 py-2 font-semibold text-black whitespace-nowrap">
                      {rec.name}
                    </td>
                    <td className="border-b border-r border-slate-200 px-2.5 py-2 text-slate-700 whitespace-nowrap">
                      {rec.designation || '-'}
                    </td>
                    <td className="border-b border-r border-slate-200 px-2.5 py-2 text-slate-700 whitespace-nowrap">
                      {rec.area || '-'}
                    </td>
                    <td className="border-b border-r border-slate-200 px-2.5 py-2 text-right font-mono-num">
                      {formatTaka(rec.taAmount)}
                    </td>
                    <td className="border-b border-r border-slate-200 px-2.5 py-2 text-right font-mono-num">
                      {formatTaka(rec.daAmount)}
                    </td>
                    <td className="border-b border-r border-slate-200 px-2.5 py-2 text-right font-mono-num">
                      {formatTaka(rec.otherAmount)}
                    </td>
                    <td className="border-b border-r border-slate-200 px-3 py-2 text-right font-mono-num font-bold text-black">
                      {formatTaka(rec.totalAmount)}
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
                    <td className="border-b border-r border-slate-200 px-2.5 py-2 text-slate-700 max-w-[160px] truncate">
                      {rec.note || '-'}
                    </td>
                    <td className="no-print border-b border-slate-200 px-2 py-1.5 text-center whitespace-nowrap">
                      {confirmDeleteId === rec.id ? (
                        <div className="inline-flex items-center gap-0.5">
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
                            className="rounded border border-slate-300 bg-white px-1 py-0.5 text-[10px] cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditTaDa(rec)}
                            aria-label="Edit TA/DA"
                            className="inline-flex h-6 w-6 items-center justify-center rounded border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(rec.id)}
                            aria-label="Delete TA/DA"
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
            </tbody>
            {filteredTaDas.length > 0 && (
              <tfoot>
                <tr className="bg-slate-200 font-bold text-black">
                  <td
                    colSpan={6}
                    className="sticky bottom-0 z-20 bg-slate-200 border-t-2 border-t-black border-r border-slate-300 px-3 py-2.5 text-right"
                  >
                    GRAND TOTAL ({tadaTotals.count})
                  </td>
                  <td className="sticky bottom-0 z-20 bg-slate-200 border-t-2 border-t-black border-r border-slate-300 px-2.5 py-2.5 text-right font-mono-num">
                    {formatTaka(tadaTotals.ta)}
                  </td>
                  <td className="sticky bottom-0 z-20 bg-slate-200 border-t-2 border-t-black border-r border-slate-300 px-2.5 py-2.5 text-right font-mono-num">
                    {formatTaka(tadaTotals.da)}
                  </td>
                  <td className="sticky bottom-0 z-20 bg-slate-200 border-t-2 border-t-black border-r border-slate-300 px-2.5 py-2.5 text-right font-mono-num">
                    {formatTaka(tadaTotals.other)}
                  </td>
                  <td className="sticky bottom-0 z-20 bg-slate-200 border-t-2 border-t-black border-r border-slate-300 px-3 py-2.5 text-right font-mono-num">
                    {formatTaka(tadaTotals.total)}
                  </td>
                  <td
                    colSpan={2}
                    className="sticky bottom-0 z-20 bg-slate-200 border-t-2 border-t-black border-r border-slate-300 px-2.5 py-2.5 text-center text-[11px]"
                  >
                    Paid: {formatTaka(tadaTotals.paid)}
                  </td>
                  <td className="no-print sticky bottom-0 z-20 bg-slate-200 border-t-2 border-t-black" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <TablePaginationBar
          totalItems={tadaPagination.totalItems}
          page={tadaPagination.page}
          pageSize={tadaPagination.pageSize}
          onPageChange={tadaPagination.setPage}
          onPageSizeChange={tadaPagination.setPageSize}
          className="mt-auto"
        />
      </div>
      )}

      {/* Add / Edit Modal */}
      {isFormOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={mode === 'salary' ? 'Salary Form' : 'TA/DA Form'}
          className="no-print fixed inset-0 z-[85] flex items-center justify-center bg-slate-900/45 p-4"
          onClick={() => setIsFormOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <h3 className="text-sm font-bold text-black">
                  {editingId
                    ? mode === 'salary'
                      ? 'Edit Salary'
                      : 'Edit TA/DA'
                    : mode === 'salary'
                      ? 'Add Salary'
                      : 'Add TA/DA'}
                </h3>
                <p className="text-[11px] text-slate-600">{formatDisplayMonth(activeMonth)}</p>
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
              {mode === 'ta_da' && (
                <div>
                  <label className="mb-1 block font-semibold text-black">Date</label>
                  <input
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm((p) => ({ ...p, date: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                    required
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block font-semibold text-black">
                  Select Member (or type manually below)
                </label>
                <select
                  value={
                    memberOptions.find(
                      (m) =>
                        (form.code && m.code === form.code) ||
                        (!form.code && form.name && m.name === form.name)
                    )?.code || ''
                  }
                  onChange={(e) => handleSelectMember(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none cursor-pointer"
                >
                  <option value="">-- Choose Employee / Member --</option>
                  {memberOptions.map((m) => (
                    <option key={m.id} value={m.code || m.id}>
                      {m.code ? `${m.code} — ` : ''}
                      {m.name}
                      {m.designation ? ` (${m.designation})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold text-black">Code</label>
                  <input
                    type="text"
                    value={form.code}
                    onChange={(e) => setForm((p) => ({ ...p, code: e.target.value }))}
                    placeholder="e.g. 2465"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold text-black">Name *</label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Employee name"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold text-black">Designation</label>
                  <input
                    type="text"
                    value={form.designation}
                    onChange={(e) => setForm((p) => ({ ...p, designation: e.target.value }))}
                    placeholder="e.g. MPO / AM / DA"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-black">Area</label>
                  <input
                    type="text"
                    value={form.area}
                    onChange={(e) => setForm((p) => ({ ...p, area: e.target.value }))}
                    placeholder="Area name"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {mode === 'salary' && (
                <div>
                  <label className="mb-1 block font-semibold text-black">Depot</label>
                  <input
                    type="text"
                    list="salary-depot-options"
                    value={form.depot}
                    onChange={(e) => setForm((p) => ({ ...p, depot: e.target.value }))}
                    placeholder="e.g. Rangpur / Nilphamari / Kurigram"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                  />
                  <datalist id="salary-depot-options">
                    {availableDepots.map((d) => (
                      <option key={d.key} value={d.label} />
                    ))}
                  </datalist>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold text-black">
                    {mode === 'salary' ? 'Basic / Fixed' : 'TA (Travel)'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.col1}
                    onChange={(e) => setForm((p) => ({ ...p, col1: e.target.value }))}
                    placeholder="0"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-right font-mono-num text-xs text-black focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-black">
                    {mode === 'salary' ? 'Allowance' : 'DA (Daily)'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.col2}
                    onChange={(e) => setForm((p) => ({ ...p, col2: e.target.value }))}
                    placeholder="0"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-right font-mono-num text-xs text-black focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-black">
                    {mode === 'salary' ? 'Deduction' : 'Other'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.col3}
                    onChange={(e) => setForm((p) => ({ ...p, col3: e.target.value }))}
                    placeholder="0"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-right font-mono-num text-xs text-black focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50 px-3 py-2">
                <span className="font-semibold text-blue-900">
                  {mode === 'salary' ? 'Net Salary' : 'Total TA/DA'}
                </span>
                <span className="font-mono-num text-sm font-bold text-blue-900">
                  {formatTaka(liveCalc)}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold text-black">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, status: e.target.value as PaymentStatus }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none cursor-pointer"
                  >
                    <option value="Pending">Pending</option>
                    <option value="Paid">Paid</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold text-black">Remarks</label>
                  <input
                    type="text"
                    value={form.note}
                    onChange={(e) => setForm((p) => ({ ...p, note: e.target.value }))}
                    placeholder="Optional note"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-black focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {formError && (
                <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-1.5 font-medium text-rose-700">
                  {formError}
                </p>
              )}

              <div className="-mx-4 -mb-4 flex items-center justify-end gap-2 rounded-b-xl border-t border-slate-200 bg-slate-50/70 px-4 py-2.5">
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
                  {editingId ? 'Update' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
