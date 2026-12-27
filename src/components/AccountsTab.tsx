import React, { useMemo, useState } from 'react';
import { Banknote, Landmark, Smartphone, Trash2, X } from 'lucide-react';
import {
  AccountsBreakdownSummary,
  AccountSubPage,
  HisabTransaction,
  Member,
  MemberTakaJoma,
} from '../types/depot';
import {
  classifyPaymentMethodLabel,
  formatDisplayDate,
  formatTaka,
} from '../utils/depotCalculators';
import { SalaryAndTaDaPanel } from './SalaryAndTaDaPanel';
import { IncentivePanel } from './IncentivePanel';
import { TablePaginationBar, useTablePagination } from './TablePaginationBar';

interface AccountsTabProps {
  accountsBreakdown: AccountsBreakdownSummary;
  transactions: HisabTransaction[];
  submissions: MemberTakaJoma[];
  members?: Member[];
  selectedMonth?: string;
  activeSubPage?: AccountSubPage;
  onDeleteTransaction?: (id: string) => Promise<void>;
  onDeleteDeposit?: (id: string) => Promise<void>;
}

export const AccountsTab: React.FC<AccountsTabProps> = ({
  accountsBreakdown,
  transactions,
  submissions,
  members = [],
  selectedMonth = '',
  activeSubPage = 'overview',
  onDeleteTransaction,
  onDeleteDeposit,
}) => {
  const [selectedMethod, setSelectedMethod] = useState<string | null>(null);

  const methodEntries = useMemo(() => {
    if (!selectedMethod) return [];
    const seenSubIds = new Set<string>();
    const list: Array<{
      id: string;
      txId?: string;
      depositId?: string;
      date: string;
      title: string;
      subtitle: string;
      amount: number;
      isIncome: boolean;
    }> = [];

    for (const tx of transactions) {
      if (tx.id.startsWith('taka_joma_')) {
        seenSubIds.add(tx.id.replace('taka_joma_', ''));
      }
      const sub = tx.id.startsWith('taka_joma_')
        ? submissions.find((s) => s.id === tx.id.replace('taka_joma_', ''))
        : undefined;
      const resolved = sub?.bankName
        ? classifyPaymentMethodLabel(sub.bankName)
        : tx.account === 'cash'
          ? { channelLabel: 'Cash' }
          : classifyPaymentMethodLabel(`${tx.note || ''} ${tx.category || ''}`);

      if (resolved.channelLabel === selectedMethod) {
        const linkedDepositId = tx.id.startsWith('taka_joma_')
          ? tx.id.replace('taka_joma_', '')
          : undefined;
        list.push({
          id: tx.id,
          txId: tx.id,
          depositId: linkedDepositId,
          date: tx.date || '',
          title: tx.category || (tx.type === 'expense' ? 'Expense' : 'Income'),
          subtitle: tx.note || tx.account,
          amount: Math.max(0, Number(tx.amount) || 0),
          isIncome: (tx.type || 'income') === 'income',
        });
      }
    }

    for (const dep of submissions) {
      if ((dep.approvalStatus || 'APPROVED').toUpperCase() !== 'APPROVED' || seenSubIds.has(dep.id)) {
        continue;
      }
      const resolved = classifyPaymentMethodLabel(dep.bankName || 'Cash');
      if (resolved.channelLabel === selectedMethod) {
        list.push({
          id: `dep_${dep.id}`,
          depositId: dep.id,
          date: dep.date || '',
          title: `${dep.name} (${dep.code || 'Member'})`,
          subtitle: dep.note || dep.bankName || 'Taka Joma',
          amount: Math.max(0, Number(dep.amount) || 0),
          isIncome: true,
        });
      }
    }

    return list.sort((a, b) => b.date.localeCompare(a.date));
  }, [selectedMethod, transactions, submissions]);

  const methodEntriesPagination = useTablePagination(methodEntries, 20);

  const handleDeleteEntry = async (entry: (typeof methodEntries)[number]) => {
    if (entry.depositId && onDeleteDeposit) {
      await onDeleteDeposit(entry.depositId);
      return;
    }
    if (entry.txId && onDeleteTransaction) {
      await onDeleteTransaction(entry.txId);
    }
  };

  if (activeSubPage === 'salary' || activeSubPage === 'ta_da') {
    return (
      <SalaryAndTaDaPanel
        mode={activeSubPage}
        members={members}
        defaultMonth={selectedMonth}
      />
    );
  }

  if (activeSubPage === 'incentive') {
    return (
      <IncentivePanel
        members={members}
        defaultMonth={selectedMonth}
      />
    );
  }

  return (
    <div className="w-full flex-1 flex flex-col">
      <div className="w-full flex-1 flex flex-col border-b border-slate-200 bg-white overflow-hidden divide-y divide-slate-200">
        {/* Payment Method Wise Total Header + Channel Summaries */}
        <section>
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5 border-b border-slate-200 bg-white">
            <h2 className="text-lg font-semibold text-black">Payment Method Wise Total</h2>
            <div className="text-left sm:text-right">
              <p className="text-xs text-black">Combined Balance</p>
              <p
                className={`font-mono-num text-xl sm:text-2xl font-bold ${
                  accountsBreakdown.grandTotalBalance >= 0 ? 'text-black' : 'text-black'
                }`}
              >
                {formatTaka(accountsBreakdown.grandTotalBalance)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 divide-x divide-slate-200">
            <div className="p-3 sm:p-4 min-w-0 bg-emerald-50/75">
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-[11px] sm:text-xs font-medium text-black">Cash</span>
                <Banknote className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-black shrink-0" />
              </div>
              <p className="mt-1.5 sm:mt-2 truncate font-mono-num text-sm sm:text-xl font-bold text-black">
                {formatTaka(accountsBreakdown.cashSummary.balance)}
              </p>
            </div>

            <div className="p-3 sm:p-4 min-w-0 bg-pink-50/75">
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-[11px] sm:text-xs font-medium text-black">
                  Mobile Banking
                </span>
                <Smartphone className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-black shrink-0" />
              </div>
              <p className="mt-1.5 sm:mt-2 truncate font-mono-num text-sm sm:text-xl font-bold text-black">
                {formatTaka(accountsBreakdown.mobileBankSummary.balance)}
              </p>
            </div>

            <div className="p-3 sm:p-4 min-w-0 bg-sky-50/75">
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-[11px] sm:text-xs font-medium text-black">
                  Bank Accounts
                </span>
                <Landmark className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-black shrink-0" />
              </div>
              <p className="mt-1.5 sm:mt-2 truncate font-mono-num text-sm sm:text-xl font-bold text-black">
                {formatTaka(accountsBreakdown.bankSummary.balance)}
              </p>
            </div>
          </div>
        </section>

        {/* Bank-Wise Total Cards flush in One Horizontal Line */}
        {accountsBreakdown.bankWiseChannels.length > 0 && (
          <section>
            <div className="px-4 py-2.5 sm:px-5 border-b border-slate-200 bg-slate-50">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-black">
                Bank Wise Total
              </h3>
            </div>
            <div className="flex flex-nowrap overflow-x-auto divide-x divide-slate-200 bg-white">
              {accountsBreakdown.bankWiseChannels.map((bank) => (
                <button
                  key={bank.label}
                  type="button"
                  onClick={() => setSelectedMethod(bank.label)}
                  className="min-w-[180px] sm:min-w-[205px] shrink-0 p-3.5 text-left hover:bg-sky-50/60 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium text-black">
                      {bank.label}
                    </span>
                    <Landmark className="h-3.5 w-3.5 text-black shrink-0" />
                  </div>
                  <p
                    className={`mt-1.5 truncate font-mono-num text-base sm:text-lg font-bold ${
                      bank.balance >= 0 ? 'text-black' : 'text-black'
                    }`}
                  >
                    {formatTaka(bank.balance)}
                  </p>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Every Payment Method Row */}
        <section className="flex-1 flex flex-col p-4 sm:p-5 bg-white">
          <h3 className="text-base font-semibold text-black mb-3">All Active Payment Methods</h3>

        {accountsBreakdown.paymentMethodTotals.length === 0 ? (
          <p className="py-8 text-center text-sm text-black">
            No payment entries recorded yet. Add ledger entries or approve Taka Joma deposits.
          </p>
        ) : (
          <div className="divide-y divide-slate-200">
            {accountsBreakdown.paymentMethodTotals.map((method) => {
              const Icon =
                method.accountType === 'cash'
                  ? Banknote
                  : method.accountType === 'mobile_bank'
                    ? Smartphone
                    : Landmark;
              const iconColor =
                method.accountType === 'cash'
                  ? 'text-black'
                  : method.accountType === 'mobile_bank'
                    ? 'text-black'
                    : 'text-black';
              const iconBg =
                method.accountType === 'cash'
                  ? 'border-emerald-200 bg-emerald-50'
                  : method.accountType === 'mobile_bank'
                    ? 'border-pink-200 bg-pink-50'
                    : 'border-sky-200 bg-sky-50';

              return (
                <button
                  key={method.label}
                  type="button"
                  onClick={() => setSelectedMethod(method.label)}
                  className="flex w-full items-center justify-between gap-3 py-3.5 px-2 text-left hover:bg-slate-50 rounded-lg transition-colors min-h-[60px] cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`flex h-10 w-10 items-center justify-center rounded-xl border shrink-0 ${iconBg}`}>
                      <Icon className={`h-4 w-4 ${iconColor}`} />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-black">
                        {method.label}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-black">
                        {method.txCount} {method.txCount === 1 ? 'entry' : 'entries'}
                        {method.expense > 0
                          ? ` · In ${formatTaka(method.income)} / Out ${formatTaka(method.expense)}`
                          : ''}
                      </p>
                    </div>
                  </div>
                  <p
                    className={`font-mono-num text-sm sm:text-base font-bold shrink-0 ${
                      method.balance >= 0 ? 'text-black' : 'text-black'
                    }`}
                  >
                    {formatTaka(method.balance)}
                  </p>
                </button>
              );
            })}
          </div>
        )}
        </section>
      </div>

      {/* Channel Detail Drawer / Modal */}
      {selectedMethod && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl max-h-[86dvh] overflow-y-auto">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 sm:hidden" />
            <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-black">{selectedMethod}</h3>
                <p className="text-xs text-black">{methodEntries.length} matching entries</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMethod(null)}
                aria-label="Close channel entries"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-black hover:bg-slate-100 hover:text-black cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 divide-y divide-slate-200">
              {methodEntriesPagination.paginatedItems.map((entry) => (
                <div key={entry.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-black">{entry.title}</p>
                    <p className="truncate text-xs text-black">
                      {formatDisplayDate(entry.date)} · {entry.subtitle}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <p
                      className={`font-mono-num font-semibold ${
                        entry.isIncome ? 'text-black' : 'text-black'
                      }`}
                    >
                      {entry.isIncome ? '+' : '-'}
                      {formatTaka(entry.amount)}
                    </p>
                    {((entry.depositId && onDeleteDeposit) || (entry.txId && onDeleteTransaction)) && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteEntry(entry)}
                        aria-label={`Delete ${entry.title}`}
                        title="Delete entry"
                        className="rounded-md p-1.5 text-black hover:text-black hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <TablePaginationBar
              totalItems={methodEntriesPagination.totalItems}
              page={methodEntriesPagination.page}
              pageSize={methodEntriesPagination.pageSize}
              onPageChange={methodEntriesPagination.setPage}
              onPageSizeChange={methodEntriesPagination.setPageSize}
              className="mt-3 -mx-6 -mb-6 rounded-b-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
};
