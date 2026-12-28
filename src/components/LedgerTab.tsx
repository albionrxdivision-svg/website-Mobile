import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Download,
  Filter,
  Search,
  Trash2,
} from 'lucide-react';
import {
  AccountType,
  HisabTransaction,
  MemberTakaJoma,
  PortalTab,
  ReportScope,
  SettingsSubPage,
  TakaJomaStatus,
  TxType,
} from '../types/depot';
import {
  classifyPaymentMethodLabel,
  formatDisplayDate,
  formatTaka,
  todayIso,
} from '../utils/depotCalculators';
import { TablePaginationBar, useTablePagination } from './TablePaginationBar';
import { SlipPhotoCell, SlipPhotoModal } from './SlipPhotoViewer';

interface LedgerTabProps {
  transactions: HisabTransaction[];
  submissions: MemberTakaJoma[];
  selectedMonth: string;
  scope: ReportScope;
  onAddTransaction: (tx: Omit<HisabTransaction, 'id'>) => Promise<void>;
  onDeleteTransaction: (id: string) => Promise<void>;
  onUpdateDepositStatus: (id: string, nextStatus: TakaJomaStatus) => Promise<void>;
  onDeleteDeposit: (id: string) => Promise<void>;
  onNavigate: (tab: PortalTab, settingsPage?: SettingsSubPage) => void;
}

interface TransactionCardRow {
  id: string;
  date: string;
  code: string;
  name: string;
  bank: string;
  slip: string;
  slipHash?: string;
  amount: number;
  type: TxType;
  account: AccountType;
  isVirtualFromDeposit: boolean;
  linkedDepositId?: string;
}

interface CodeWiseGroupRow {
  key: string;
  code: string;
  name: string;
  latestDate: string;
  banks: string;
  slipSummary: string;
  entryCount: number;
  totalIncome: number;
  totalExpense: number;
  netAmount: number;
}

function normalizeBankLabel(raw: string, fallbackAccount: AccountType): string {
  const cleaned = String(raw || '').trim();
  if (cleaned) {
    return classifyPaymentMethodLabel(cleaned).channelLabel;
  }
  if (fallbackAccount === 'cash') return 'Cash';
  if (fallbackAccount === 'mobile_bank') return 'Bkash';
  return 'Transfer';
}

function parseTransactionFields(
  tx: HisabTransaction,
  subById: Map<string, MemberTakaJoma>
): TransactionCardRow {
  const isLinkedDeposit = tx.id.startsWith('taka_joma_');
  const linkedDepositId = isLinkedDeposit ? tx.id.replace('taka_joma_', '') : undefined;
  const linkedSub = linkedDepositId ? subById.get(linkedDepositId) : undefined;
  const txType: TxType = (tx.type || 'income') === 'expense' ? 'expense' : 'income';
  const account: AccountType = tx.account || 'cash';

  if (linkedSub) {
    return {
      id: tx.id,
      date: linkedSub.date || tx.date || todayIso(),
      code: (linkedSub.code || '').trim(),
      name: (linkedSub.name || '').trim() || tx.category || 'Member Taka Joma',
      bank: normalizeBankLabel(linkedSub.bankName || '', account),
      slip: (linkedSub.note || '').trim(),
      slipHash: (linkedSub.slipHash || '').trim() || undefined,
      amount: Math.max(0, Number(tx.amount) || 0),
      type: txType,
      account,
      isVirtualFromDeposit: false,
      linkedDepositId,
    };
  }

  let parsedCode = '';
  let parsedName = tx.category || (txType === 'expense' ? 'Expense' : 'Income');
  let parsedBank = '';
  let parsedSlip = (tx.note || '').trim();

  if (isLinkedDeposit && parsedSlip) {
    const parts = parsedSlip
      .split('•')
      .map((p) => p.trim())
      .filter(Boolean);
    const remaining: string[] = [];
    for (const part of parts) {
      const codeMatch = /^code[:\s]+(.+)$/i.exec(part);
      if (codeMatch && !parsedCode) {
        parsedCode = codeMatch[1].trim();
      } else {
        remaining.push(part);
      }
    }
    if (remaining.length >= 2) {
      parsedName = remaining[0];
      parsedBank = normalizeBankLabel(remaining[1], account);
      parsedSlip = remaining.slice(2).join(' • ');
    } else if (remaining.length === 1) {
      parsedName = remaining[0];
      parsedSlip = '';
    }
  } else if (parsedSlip) {
    const codePrefixMatch = /^(?:code[:\s-]+)([a-z0-9_-]+)\s*(?:[•|,/-]\s*(.*))?$/i.exec(
      parsedSlip
    );
    if (codePrefixMatch) {
      parsedCode = codePrefixMatch[1].trim();
      parsedSlip = (codePrefixMatch[2] || '').trim();
    }
  }

  if (!parsedBank) {
    if (account === 'cash') {
      parsedBank = 'Cash';
    } else {
      const resolved = classifyPaymentMethodLabel(`${tx.note || ''} ${tx.category || ''}`);
      if (resolved.channelLabel !== 'Cash') {
        parsedBank = resolved.channelLabel;
      } else {
        parsedBank = account === 'mobile_bank' ? 'Bkash' : 'Transfer';
      }
    }
  }

  return {
    id: tx.id,
    date: tx.date || todayIso(),
    code: parsedCode,
    name: parsedName,
    bank: parsedBank,
    slip: parsedSlip,
    amount: Math.max(0, Number(tx.amount) || 0),
    type: txType,
    account,
    isVirtualFromDeposit: false,
    linkedDepositId,
  };
}

export const LedgerTab: React.FC<LedgerTabProps> = ({
  transactions,
  submissions,
  selectedMonth,
  scope,
  onDeleteTransaction,
  onDeleteDeposit,
}) => {
  const [filterName, setFilterName] = useState<string>('ALL');
  const [nameMenuOpen, setNameMenuOpen] = useState(false);
  const [nameMenuSearch, setNameMenuSearch] = useState('');
  const [nameMenuPos, setNameMenuPos] = useState<{ top: number; left: number } | null>(null);
  const nameMenuRef = useRef<HTMLDivElement | null>(null);
  const [txViewMode, setTxViewMode] = useState<'entries' | 'code_wise'>('entries');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewerPhotoUrl, setViewerPhotoUrl] = useState<string | null>(null);

  const subById = useMemo(
    () => new Map(submissions.map((s) => [s.id, s])),
    [submissions]
  );

  const scopedSubmissions = useMemo(
    () =>
      scope === 'selected_month' && selectedMonth
        ? submissions.filter((s) => !s.date || s.date.startsWith(selectedMonth))
        : submissions,
    [submissions, selectedMonth, scope]
  );

  const allScopedCardRows = useMemo(() => {
    const seenDepositIds = new Set<string>();
    const rows: TransactionCardRow[] = [];

    for (const tx of transactions) {
      if (tx.id.startsWith('taka_joma_')) {
        seenDepositIds.add(tx.id.replace('taka_joma_', ''));
      }
      if (scope === 'selected_month' && selectedMonth && !(tx.date || '').startsWith(selectedMonth)) {
        continue;
      }
      rows.push(parseTransactionFields(tx, subById));
    }

    for (const dep of scopedSubmissions) {
      if ((dep.approvalStatus || 'APPROVED').toUpperCase() !== 'APPROVED') continue;
      if (seenDepositIds.has(dep.id)) continue;
      const amt = Math.max(0, Number(dep.amount) || 0);
      if (amt <= 0) continue;
      const resolved = classifyPaymentMethodLabel(dep.bankName || 'Cash');
      rows.push({
        id: `taka_joma_${dep.id}`,
        date: dep.date || todayIso(),
        code: (dep.code || '').trim(),
        name: (dep.name || '').trim() || 'Member Taka Joma',
        bank: resolved.channelLabel,
        slip: (dep.note || '').trim(),
        slipHash: (dep.slipHash || '').trim() || undefined,
        amount: amt,
        type: 'income',
        account: resolved.accountType,
        isVirtualFromDeposit: true,
        linkedDepositId: dep.id,
      });
    }

    return rows.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [transactions, subById, scopedSubmissions, scope, selectedMonth]);

  const monthSummary = useMemo(() => {
    const income = allScopedCardRows
      .filter((r) => r.type === 'income')
      .reduce((acc, r) => acc + r.amount, 0);
    const expense = allScopedCardRows
      .filter((r) => r.type === 'expense')
      .reduce((acc, r) => acc + r.amount, 0);
    return {
      count: allScopedCardRows.length,
      income,
      expense,
      net: income - expense,
    };
  }, [allScopedCardRows]);

  const availableNames = useMemo(() => {
    const names = new Set<string>();
    for (const r of allScopedCardRows) {
      const label = r.name.trim();
      if (label && label !== '-') names.add(label);
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [allScopedCardRows]);

  const menuFilteredNames = useMemo(() => {
    const q = nameMenuSearch.trim().toLowerCase();
    if (!q) return availableNames;
    return availableNames.filter((n) => n.toLowerCase().includes(q));
  }, [availableNames, nameMenuSearch]);

  useEffect(() => {
    if (filterName !== 'ALL' && !availableNames.includes(filterName)) {
      setFilterName('ALL');
    }
  }, [availableNames, filterName]);

  useEffect(() => {
    if (!nameMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (nameMenuRef.current?.contains(target)) return;
      if (target?.closest('[data-tx-name-filter-trigger="true"]')) return;
      setNameMenuOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNameMenuOpen(false);
    };
    const handleScrollOrResize = () => setNameMenuOpen(false);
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
  }, [nameMenuOpen]);

  const handleToggleNameMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (nameMenuOpen) {
      setNameMenuOpen(false);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 224;
    const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.left));
    setNameMenuPos({ top: rect.bottom + 6, left });
    setNameMenuSearch('');
    setNameMenuOpen(true);
  };

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allScopedCardRows.filter((r) => {
      if (filterName !== 'ALL' && r.name.trim() !== filterName) {
        return false;
      }
      if (!q) return true;
      return (
        r.code.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.bank.toLowerCase().includes(q) ||
        r.slip.toLowerCase().includes(q) ||
        r.date.toLowerCase().includes(q)
      );
    });
  }, [allScopedCardRows, filterName, searchQuery]);

  const cardTotals = useMemo(() => {
    const uniqueCodes = new Set<string>();
    let totalIncome = 0;
    let totalExpense = 0;
    for (const r of filteredRows) {
      if (r.code.trim()) {
        uniqueCodes.add(r.code.trim().toLowerCase());
      }
      if (r.type === 'income') totalIncome += r.amount;
      else totalExpense += r.amount;
    }
    return {
      rowCount: filteredRows.length,
      uniqueCodeCount: uniqueCodes.size,
      totalIncome,
      totalExpense,
      netAmount: totalIncome - totalExpense,
    };
  }, [filteredRows]);

  const codeWiseRows = useMemo((): CodeWiseGroupRow[] => {
    const groups = new Map<
      string,
      {
        code: string;
        names: Set<string>;
        banks: Set<string>;
        slips: string[];
        latestDate: string;
        entryCount: number;
        totalIncome: number;
        totalExpense: number;
      }
    >();

    for (const r of filteredRows) {
      const cleanCode = r.code.trim();
      const key = cleanCode ? `CODE:${cleanCode.toLowerCase()}` : 'NO_CODE';
      const existing = groups.get(key) || {
        code: cleanCode || '-',
        names: new Set<string>(),
        banks: new Set<string>(),
        slips: [],
        latestDate: r.date,
        entryCount: 0,
        totalIncome: 0,
        totalExpense: 0,
      };
      if (r.name.trim()) existing.names.add(r.name.trim());
      if (r.bank.trim()) existing.banks.add(r.bank.trim());
      if (r.slip.trim()) existing.slips.push(r.slip.trim());
      if ((r.date || '') > existing.latestDate) existing.latestDate = r.date;
      existing.entryCount += 1;
      if (r.type === 'income') existing.totalIncome += r.amount;
      else existing.totalExpense += r.amount;
      groups.set(key, existing);
    }

    return [...groups.entries()]
      .map(([key, g]) => ({
        key,
        code: g.code,
        name: [...g.names].join(', ') || '-',
        latestDate: g.latestDate,
        banks: [...g.banks].join(', ') || '-',
        slipSummary:
          g.slips.length > 0
            ? `${g.entryCount} ${g.entryCount === 1 ? 'slip' : 'slips'} (${g.slips.slice(0, 2).join(', ')}${g.slips.length > 2 ? ', ...' : ''})`
            : `${g.entryCount} ${g.entryCount === 1 ? 'entry' : 'entries'}`,
        entryCount: g.entryCount,
        totalIncome: g.totalIncome,
        totalExpense: g.totalExpense,
        netAmount: g.totalIncome - g.totalExpense,
      }))
      .sort((a, b) => {
        if (a.key === 'NO_CODE') return 1;
        if (b.key === 'NO_CODE') return -1;
        return a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: 'base' });
      });
  }, [filteredRows]);

  const codeWisePagination = useTablePagination(codeWiseRows, 20);
  const entryPagination = useTablePagination(filteredRows, 20);


  const handleDeleteCardRow = async (row: TransactionCardRow) => {
    if (row.linkedDepositId) {
      await onDeleteDeposit(row.linkedDepositId);
      return;
    }
    if (!row.isVirtualFromDeposit) {
      await onDeleteTransaction(row.id);
    }
  };

  const handleDownloadCsv = () => {
    const rows = [['Date', 'Code', 'Name', 'Bank', 'Slip', 'Type', 'Amount']];
    for (const r of filteredRows) {
      rows.push([
        r.date || '',
        r.code || '-',
        r.name || '',
        r.bank || '',
        r.slip || '-',
        r.type,
        String(r.amount || 0),
      ]);
    }
    rows.push([
      'Total',
      `${cardTotals.uniqueCodeCount} Codes`,
      `${cardTotals.rowCount} Entries`,
      '',
      'Total Amount',
      '',
      String(cardTotals.netAmount),
    ]);
    const csv =
      '\uFEFF' +
      rows.map((r) => r.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `rangpur-depot-transaction-card-${todayIso()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="w-full flex flex-col h-[calc(100dvh-112px)] md:h-[calc(100dvh-48px)] print:h-auto print:overflow-visible overflow-hidden">
      <div className="w-full flex-1 min-h-0 flex flex-col border-b border-slate-200 bg-white overflow-hidden print:overflow-visible divide-y divide-slate-200">
        {/* Transaction Card */}
        <section className="flex-1 min-h-0 flex flex-col overflow-hidden print:overflow-visible p-4 sm:p-5">
          <div className="shrink-0 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-black">Transaction Card</h2>

              <button
                type="button"
                data-tx-name-filter-trigger="true"
                onClick={handleToggleNameMenu}
                aria-label="Filter transactions by name"
                aria-expanded={nameMenuOpen}
                title={filterName === 'ALL' ? 'Filter by name' : `Filtered: ${filterName}`}
                className={`md:hidden inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                  filterName !== 'ALL'
                    ? 'border-sky-300 bg-sky-50 text-black'
                    : 'border-slate-200 bg-slate-50 text-black hover:text-black'
                }`}
              >
                <Filter className="h-3.5 w-3.5" />
              </button>

              <div className="flex items-center gap-1 rounded-lg bg-slate-50 p-1 border border-slate-200">
                <button
                  type="button"
                  onClick={() => setTxViewMode('entries')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    txViewMode === 'entries' ? 'bg-sky-50 text-black' : 'text-black hover:text-black'
                  }`}
                >
                  All Entries
                </button>
                <button
                  type="button"
                  onClick={() => setTxViewMode('code_wise')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    txViewMode === 'code_wise' ? 'bg-sky-50 text-black' : 'text-black hover:text-black'
                  }`}
                >
                  Code-Wise Total
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-black" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search code, name, bank, slip..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-black placeholder:text-black focus:border-sky-500 focus:outline-none min-h-[38px]"
                />
              </div>

              <button
                type="button"
                onClick={handleDownloadCsv}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-black hover:bg-slate-100 min-h-[38px] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-black" />
                <span>CSV</span>
              </button>
            </div>
          </div>

          {filteredRows.length === 0 ? (
            <div className="mt-6 text-center text-sm text-black py-6 space-y-2">
              <p>
                No transactions recorded for this filter. Approve or submit Taka Joma, or switch to All Time.
              </p>
              {filterName !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setFilterName('ALL')}
                  className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-black hover:bg-sky-50 cursor-pointer"
                >
                  Clear name filter ({filterName})
                </button>
              )}
            </div>
          ) : txViewMode === 'code_wise' ? (
            <>
              <div className="mt-4 hidden md:block flex-1 min-h-0 overflow-auto print:overflow-visible rounded-t-lg border border-slate-200">
                <table className="w-full border-separate border-spacing-0 text-left text-xs sm:text-sm">
                  <thead className="sticky top-0 z-20 bg-slate-50">
                    <tr className="bg-slate-50 text-xs font-semibold text-black">
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5">Date</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5">Code</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5">
                        <div className="inline-flex items-center gap-1.5">
                          <span>Name</span>
                          <button
                            type="button"
                            data-tx-name-filter-trigger="true"
                            onClick={handleToggleNameMenu}
                            aria-label="Filter by name"
                            aria-expanded={nameMenuOpen}
                            title={filterName === 'ALL' ? 'Filter by name' : `Filtered: ${filterName}`}
                            className={`inline-flex h-5 w-5 items-center justify-center rounded transition-colors cursor-pointer ${
                              filterName !== 'ALL'
                                ? 'bg-sky-100 text-black'
                                : 'text-black hover:bg-sky-50 hover:text-black'
                            }`}
                          >
                            <Filter className="h-3 w-3" />
                          </button>
                        </div>
                      </th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5">Bank</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5">Slip</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 px-3 py-2.5 text-right">Total Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {codeWisePagination.paginatedItems.map((row) => (
                      <tr key={row.key} className="hover:bg-slate-100/80">
                        <td className="border-b border-r border-slate-200 px-3 py-2.5 font-mono-num text-xs text-black whitespace-nowrap">
                          {formatDisplayDate(row.latestDate)}
                        </td>
                        <td className="border-b border-r border-slate-200 px-3 py-2.5 font-mono-num text-xs font-semibold text-black whitespace-nowrap">
                          {row.code}
                        </td>
                        <td className="border-b border-r border-slate-200 px-3 py-2.5 font-medium text-black">
                          {row.name}
                        </td>
                        <td className="border-b border-r border-slate-200 px-3 py-2.5 text-xs text-black">
                          {row.banks}
                        </td>
                        <td className="border-b border-r border-slate-200 px-3 py-2.5 text-xs text-black">
                          {row.slipSummary}
                        </td>
                        <td
                          className={`border-b border-slate-200 px-3 py-2.5 text-right font-mono-num font-bold whitespace-nowrap ${
                            row.netAmount >= 0 ? 'text-black' : 'text-black'
                          }`}
                        >
                          {formatTaka(row.netAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="sticky bottom-0 z-20 bg-slate-50">
                    <tr className="bg-slate-50 font-semibold text-black shadow-[0_-2px_6px_rgba(15,23,42,0.06)]">
                      <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-300 px-3 py-2.5 text-xs">Total</td>
                      <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-300 px-3 py-2.5 font-mono-num text-xs text-black whitespace-nowrap">
                        {cardTotals.uniqueCodeCount} Codes
                      </td>
                      <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-300 px-3 py-2.5 text-xs text-black">
                        {cardTotals.rowCount} Entries
                      </td>
                      <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-300 px-3 py-2.5 text-xs text-black">
                        -
                      </td>
                      <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-300 px-3 py-2.5 text-xs text-black">
                        All Codes Total
                      </td>
                      <td
                        className={`sticky bottom-0 z-20 bg-slate-50 border-t-2 border-slate-300 px-3 py-2.5 text-right font-mono-num text-sm font-bold whitespace-nowrap ${
                          cardTotals.netAmount >= 0 ? 'text-black' : 'text-black'
                        }`}
                      >
                        {formatTaka(cardTotals.netAmount)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <TablePaginationBar
                totalItems={codeWisePagination.totalItems}
                page={codeWisePagination.page}
                pageSize={codeWisePagination.pageSize}
                onPageChange={codeWisePagination.setPage}
                onPageSizeChange={codeWisePagination.setPageSize}
                className="hidden md:flex shrink-0 rounded-b-lg"
              />

              <div className="md:hidden mt-4 flex-1 min-h-0 flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-slate-50/80">
                <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-200">
                  {codeWisePagination.paginatedItems.map((row) => (
                    <div key={row.key} className="flex items-start justify-between gap-3 p-3">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-num text-xs font-bold text-black">
                            {row.code !== '-' ? `Code ${row.code}` : 'No Code'}
                          </span>
                          <span className="truncate text-sm font-semibold text-black">{row.name}</span>
                        </div>
                        <p className="truncate text-xs text-black">
                          {formatDisplayDate(row.latestDate)} · {row.banks}
                        </p>
                        <p className="truncate text-[11px] text-black">{row.slipSummary}</p>
                      </div>
                      <p
                        className={`font-mono-num text-sm font-bold shrink-0 ${
                          row.netAmount >= 0 ? 'text-black' : 'text-black'
                        }`}
                      >
                        {formatTaka(row.netAmount)}
                      </p>
                    </div>
                  ))}
                </div>
                <div className="shrink-0 flex items-center justify-between gap-3 border-t-2 border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-bold">
                  <span className="text-black">
                    Total ({cardTotals.uniqueCodeCount} Codes · {cardTotals.rowCount} Entries)
                  </span>
                  <span
                    className={`font-mono-num text-sm ${
                      cardTotals.netAmount >= 0 ? 'text-black' : 'text-black'
                    }`}
                  >
                    {formatTaka(cardTotals.netAmount)}
                  </span>
                </div>
                <TablePaginationBar
                  totalItems={codeWisePagination.totalItems}
                  page={codeWisePagination.page}
                  pageSize={codeWisePagination.pageSize}
                  onPageChange={codeWisePagination.setPage}
                  onPageSizeChange={codeWisePagination.setPageSize}
                  className="shrink-0 rounded-b-lg"
                />
              </div>
            </>
          ) : (
            <>
              <div className="mt-4 hidden md:block flex-1 min-h-0 overflow-auto print:overflow-visible rounded-t-lg border border-slate-200">
                <table className="w-full border-separate border-spacing-0 text-left text-xs sm:text-sm">
                  <thead className="sticky top-0 z-20 bg-slate-50">
                    <tr className="bg-slate-50 text-xs font-semibold text-black">
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5">Date</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5">Code</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5">
                        <div className="inline-flex items-center gap-1.5">
                          <span>Name</span>
                          <button
                            type="button"
                            data-tx-name-filter-trigger="true"
                            onClick={handleToggleNameMenu}
                            aria-label="Filter by name"
                            aria-expanded={nameMenuOpen}
                            title={filterName === 'ALL' ? 'Filter by name' : `Filtered: ${filterName}`}
                            className={`inline-flex h-5 w-5 items-center justify-center rounded transition-colors cursor-pointer ${
                              filterName !== 'ALL'
                                ? 'bg-sky-100 text-black'
                                : 'text-black hover:bg-sky-50 hover:text-black'
                            }`}
                          >
                            <Filter className="h-3 w-3" />
                          </button>
                        </div>
                      </th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5">Bank</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5">Slip</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-3 py-2.5 text-right">Amount</th>
                      <th className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 px-3 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entryPagination.paginatedItems.map((row) => {
                      const isIncome = row.type === 'income';
                      return (
                        <tr key={row.id} className="hover:bg-slate-100/80">
                          <td className="border-b border-r border-slate-200 px-3 py-2.5 font-mono-num text-xs text-black whitespace-nowrap">
                            {formatDisplayDate(row.date)}
                          </td>
                          <td className="border-b border-r border-slate-200 px-3 py-2.5 font-mono-num text-xs font-semibold text-black whitespace-nowrap">
                            {row.code || '-'}
                          </td>
                          <td className="border-b border-r border-slate-200 px-3 py-2.5 text-black">
                            <span className="inline-flex items-center gap-1.5 font-medium">
                              {isIncome ? (
                                <ArrowDownLeft className="h-3.5 w-3.5 text-black shrink-0" />
                              ) : (
                                <ArrowUpRight className="h-3.5 w-3.5 text-black shrink-0" />
                              )}
                              <span>{row.name}</span>
                            </span>
                          </td>
                          <td className="border-b border-r border-slate-200 px-3 py-2.5 text-xs text-black whitespace-nowrap">
                            {row.bank}
                          </td>
                          <td className="border-b border-r border-slate-200 px-3 py-2.5 text-xs text-black">
                            <SlipPhotoCell
                              slipHash={row.slipHash}
                              fallbackText={row.slip}
                              onOpenPhoto={setViewerPhotoUrl}
                            />
                          </td>
                          <td
                            className={`border-b border-r border-slate-200 px-3 py-2.5 text-right font-mono-num font-semibold whitespace-nowrap ${
                              isIncome ? 'text-black' : 'text-black'
                            }`}
                          >
                            {isIncome ? '+' : '-'}
                            {formatTaka(row.amount)}
                          </td>
                          <td className="border-b border-slate-200 px-3 py-2.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => void handleDeleteCardRow(row)}
                              aria-label="Delete transaction"
                              className="rounded-md p-1.5 text-black hover:text-black cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="sticky bottom-0 z-20 bg-slate-50">
                    <tr className="bg-slate-50 font-semibold text-black shadow-[0_-2px_6px_rgba(15,23,42,0.06)]">
                      <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-300 px-3 py-2.5 text-xs">Total</td>
                      <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-300 px-3 py-2.5 font-mono-num text-xs text-black whitespace-nowrap">
                        {cardTotals.uniqueCodeCount} Codes
                      </td>
                      <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-300 px-3 py-2.5 text-xs text-black">
                        {cardTotals.rowCount} Entries
                      </td>
                      <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-300 px-3 py-2.5 text-xs text-black">
                        -
                      </td>
                      <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-300 px-3 py-2.5 text-xs text-black">
                        Total Amount
                      </td>
                      <td
                        className={`sticky bottom-0 z-20 bg-slate-50 border-t-2 border-r border-slate-300 px-3 py-2.5 text-right font-mono-num text-sm font-bold whitespace-nowrap ${
                          cardTotals.netAmount >= 0 ? 'text-black' : 'text-black'
                        }`}
                      >
                        {formatTaka(cardTotals.netAmount)}
                      </td>
                      <td className="sticky bottom-0 z-20 bg-slate-50 border-t-2 border-slate-300 px-3 py-2.5" />
                    </tr>
                  </tfoot>
                </table>
              </div>
              <TablePaginationBar
                totalItems={entryPagination.totalItems}
                page={entryPagination.page}
                pageSize={entryPagination.pageSize}
                onPageChange={entryPagination.setPage}
                onPageSizeChange={entryPagination.setPageSize}
                className="hidden md:flex shrink-0 rounded-b-lg"
              />

              <div className="md:hidden mt-4 flex-1 min-h-0 flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-slate-50/80">
                <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-200">
                  {entryPagination.paginatedItems.map((row) => {
                    const isIncome = row.type === 'income';
                    return (
                      <div key={row.id} className="flex items-start justify-between gap-3 p-3">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            {row.code && (
                              <span className="font-mono-num text-xs font-bold text-black shrink-0">
                                {row.code}
                              </span>
                            )}
                            <p className="truncate text-sm font-medium text-black">{row.name}</p>
                          </div>
                          <p className="truncate text-xs text-black">
                            {formatDisplayDate(row.date)} · {row.bank}
                          </p>
                          {(row.slipHash || row.slip) && (
                            <div className="mt-1">
                              <SlipPhotoCell
                                slipHash={row.slipHash}
                                fallbackText={row.slip}
                                onOpenPhoto={setViewerPhotoUrl}
                              />
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <p
                            className={`font-mono-num text-sm font-semibold ${
                              isIncome ? 'text-black' : 'text-black'
                            }`}
                          >
                            {isIncome ? '+' : '-'}
                            {formatTaka(row.amount)}
                          </p>
                          <button
                            type="button"
                            onClick={() => void handleDeleteCardRow(row)}
                            aria-label="Delete transaction"
                            className="p-2 text-black hover:text-black cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="shrink-0 flex items-center justify-between gap-3 border-t-2 border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-bold">
                  <span className="text-black">
                    Total ({cardTotals.uniqueCodeCount} Codes · {cardTotals.rowCount} Entries)
                  </span>
                  <span
                    className={`font-mono-num text-sm ${
                      cardTotals.netAmount >= 0 ? 'text-black' : 'text-black'
                    }`}
                  >
                    {formatTaka(cardTotals.netAmount)}
                  </span>
                </div>
                <TablePaginationBar
                  totalItems={entryPagination.totalItems}
                  page={entryPagination.page}
                  pageSize={entryPagination.pageSize}
                  onPageChange={entryPagination.setPage}
                  onPageSizeChange={entryPagination.setPageSize}
                  className="shrink-0 rounded-b-lg"
                />
              </div>
            </>
          )}
        </section>
      </div>

      {nameMenuOpen && nameMenuPos && (
        <div
          ref={nameMenuRef}
          role="dialog"
          aria-label="Filter transactions by name"
          style={{ top: nameMenuPos.top, left: nameMenuPos.left }}
          className="fixed z-50 w-[224px] rounded-lg border border-slate-200 bg-white p-1.5 text-left text-black shadow-2xl"
        >
          <div className="relative mb-1.5">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-black" />
            <input
              type="text"
              value={nameMenuSearch}
              onChange={(e) => setNameMenuSearch(e.target.value)}
              placeholder="Search name..."
              className="w-full rounded border border-slate-200 bg-slate-50 py-1 pl-6 pr-2 text-[11px] text-black placeholder:text-black focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div className="max-h-56 overflow-y-auto space-y-0.5">
            <button
              type="button"
              onClick={() => {
                setFilterName('ALL');
                setNameMenuOpen(false);
              }}
              className={`flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11.5px] cursor-pointer ${
                filterName === 'ALL'
                  ? 'bg-[#0088CC] font-semibold text-white'
                  : 'text-black hover:bg-sky-50'
              }`}
            >
              <span>All Names</span>
              <span className="text-[10px] opacity-80">{availableNames.length}</span>
            </button>
            {menuFilteredNames.length === 0 ? (
              <div className="px-2 py-2 text-center text-[11px] text-black">
                No match found
              </div>
            ) : (
              menuFilteredNames.map((name) => {
                const selected = filterName === name;
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => {
                      setFilterName(name);
                      setNameMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11.5px] cursor-pointer ${
                      selected
                        ? 'bg-[#0088CC] font-semibold text-white'
                        : 'text-black hover:bg-sky-50'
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

      <SlipPhotoModal
        dataUrl={viewerPhotoUrl}
        onClose={() => setViewerPhotoUrl(null)}
      />
    </div>
  );
};
