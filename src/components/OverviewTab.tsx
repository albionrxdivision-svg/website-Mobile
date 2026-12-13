import React, { useMemo, useState } from 'react';
import { MapPin, Trash2 } from 'lucide-react';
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
  formatDisplayDate,
  formatTaka,
  todayIso,
} from '../utils/depotCalculators';

interface OverviewTabProps {
  members: Member[];
  transactions: HisabTransaction[];
  monthlySales: MonthlySalesRecord[];
  submissions: MemberTakaJoma[];
  netSummary: DepotNetSummary;
  selectedMonth: string;
  scope: ReportScope;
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
  onUpdateDepositStatus,
  onDeleteDeposit,
  onNavigate,
}) => {
  const today = useMemo(() => todayIso(), []);
  const [selectedDepotKey, setSelectedDepotKey] = useState<string>('ALL');

  const depotWiseRows = useMemo(() => {
    const scopedSummaries = buildScopedMemberSummaries(
      members,
      monthlySales,
      submissions,
      selectedMonth,
      scope
    );
    return buildDepotWiseReport(scopedSummaries);
  }, [members, monthlySales, submissions, selectedMonth, scope]);

  const activeDepotRow = useMemo(() => {
    if (selectedDepotKey === 'ALL') return null;
    return depotWiseRows.find((r) => r.key === selectedDepotKey) || null;
  }, [depotWiseRows, selectedDepotKey]);

  const topSummary = useMemo(() => {
    if (activeDepotRow) {
      return {
        label: activeDepotRow.title,
        monthlySales: activeDepotRow.totalTpPlusVat,
        deposit: activeDepotRow.approvedJoma,
        dues: activeDepotRow.dues,
      };
    }
    return {
      label: 'All Depots / Zones',
      monthlySales: netSummary.totalSales,
      deposit: netSummary.totalDeposits,
      dues: netSummary.totalDues,
    };
  }, [activeDepotRow, netSummary]);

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

  return (
    <div className="w-full">
      {/* Unified Full Home Card with slim header-matching bands */}
      <div className="w-full rounded-xl border border-[#1E3352] bg-[#0E1B2E] overflow-hidden divide-y divide-[#1E3352]">
        {/* KPI Cards: Monthly Sales, Deposit, Dues flush in one slim row */}
        <section aria-label="Depot summary metrics">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4 border-b border-[#1E3352]">
            <div className="flex items-center gap-2 min-w-0">
              <MapPin className="h-4 w-4 text-[#00D4FF] shrink-0" />
              <h2 className="text-sm sm:text-base font-semibold text-[#F8FBFF] truncate">
                {topSummary.label}
              </h2>
            </div>
            {depotWiseRows.length > 0 && (
              <select
                aria-label="Filter dashboard by Depot or Zone"
                value={activeDepotRow ? activeDepotRow.key : 'ALL'}
                onChange={(e) => setSelectedDepotKey(e.target.value)}
                className="rounded-lg border border-[#243B5E] bg-[#091322] px-2.5 py-1 text-xs font-medium text-[#D4E2F4] focus:border-[#00D4FF] focus:outline-none min-h-[32px] cursor-pointer"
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

          <div className="grid grid-cols-3 divide-x divide-[#1E3352] bg-[#091322]">
            <article className="px-3 py-2 sm:px-4 sm:py-2.5 min-w-0">
              <p className="truncate text-[11px] font-medium text-[#9CB3D1]">Monthly Sales</p>
              <p className="mt-0.5 truncate font-mono-num text-sm sm:text-base md:text-lg font-bold text-[#00D4FF] tracking-tight">
                {formatTaka(topSummary.monthlySales)}
              </p>
            </article>

            <article className="px-3 py-2 sm:px-4 sm:py-2.5 min-w-0">
              <p className="truncate text-[11px] font-medium text-[#9CB3D1]">Deposit</p>
              <p className="mt-0.5 truncate font-mono-num text-sm sm:text-base md:text-lg font-bold text-[#34F59B] tracking-tight">
                {formatTaka(topSummary.deposit)}
              </p>
            </article>

            <article className="px-3 py-2 sm:px-4 sm:py-2.5 min-w-0">
              <p className="truncate text-[11px] font-medium text-[#9CB3D1]">Dues</p>
              <p className="mt-0.5 truncate font-mono-num text-sm sm:text-base md:text-lg font-bold text-[#FB7185] tracking-tight">
                {formatTaka(topSummary.dues)}
              </p>
            </article>
          </div>
        </section>

        {/* Depot / Zone Wise Breakdown */}
        {depotWiseRows.length > 0 && (
          <section aria-label="Depot and Zone wise summary">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4 border-b border-[#1E3352]">
              <h2 className="text-sm sm:text-base font-semibold text-[#F8FBFF]">
                Depot / Zone Wise ({depotWiseRows.length})
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="rounded-lg border border-[#243B5E] bg-[#091322] px-2.5 py-1 text-xs font-medium text-[#00D4FF] hover:bg-[#13243C] min-h-[32px] cursor-pointer"
              >
                Full Report
              </button>
            </div>

            <div className="divide-y divide-[#1E3352] bg-[#091322]">
              {depotWiseRows.map((row) => {
                const isSelected = activeDepotRow?.key === row.key;
                return (
                  <div
                    key={row.key}
                    className={`transition-colors ${
                      isSelected ? 'bg-[#10223A]' : 'hover:bg-[#0D1A2D]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedDepotKey((prev) => (prev === row.key ? 'ALL' : row.key))
                      }
                      className="w-full text-left px-3 pt-2.5 pb-1.5 sm:px-4 flex flex-wrap items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-semibold text-[#F8FBFF] truncate">
                          {row.title}
                        </p>
                        <p className="text-[11px] text-[#738BA8] truncate">
                          {row.leaderLabel}
                        </p>
                      </div>
                      <span className="font-mono-num text-[11px] font-semibold text-[#00D4FF] shrink-0">
                        {row.collectionPercent}% Collected
                      </span>
                    </button>

                    <div className="grid grid-cols-3 divide-x divide-[#1E3352] border-t border-[#172842]">
                      <div className="px-3 py-2 sm:px-4 min-w-0">
                        <p className="truncate text-[11px] text-[#9CB3D1]">Monthly Sales</p>
                        <p className="mt-0.5 truncate font-mono-num text-xs sm:text-sm font-bold text-[#00D4FF]">
                          {formatTaka(row.totalTpPlusVat)}
                        </p>
                      </div>
                      <div className="px-3 py-2 sm:px-4 min-w-0">
                        <p className="truncate text-[11px] text-[#9CB3D1]">Deposit</p>
                        <p className="mt-0.5 truncate font-mono-num text-xs sm:text-sm font-bold text-[#34F59B]">
                          {formatTaka(row.approvedJoma)}
                        </p>
                      </div>
                      <div className="px-3 py-2 sm:px-4 min-w-0">
                        <p className="truncate text-[11px] text-[#9CB3D1]">Dues</p>
                        <p className="mt-0.5 truncate font-mono-num text-xs sm:text-sm font-bold text-[#FB7185]">
                          {formatTaka(row.dues)}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Today's Summary */}
        <section aria-label="Today's summary">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4 border-b border-[#1E3352]">
            <h2 className="text-sm sm:text-base font-semibold text-[#F8FBFF]">Today&apos;s Summary</h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('settings', 'member_taka_joma')}
                className="rounded-lg border border-[#243B5E] bg-[#091322] px-2.5 py-1 text-xs font-medium text-[#34F59B] hover:bg-[#13243C] min-h-[32px] cursor-pointer"
              >
                + Deposit Form
              </button>
              <button
                type="button"
                onClick={() => onNavigate('ledger')}
                className="rounded-lg border border-[#243B5E] bg-[#091322] px-2.5 py-1 text-xs font-medium text-[#D4E2F4] hover:bg-[#13243C] min-h-[32px] cursor-pointer"
              >
                Open Transaction
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 divide-x divide-[#1E3352] bg-[#091322]">
            <div className="px-3 py-2 sm:px-4 sm:py-2.5 min-w-0">
              <p className="truncate text-[11px] text-[#9CB3D1]">Today</p>
              <p className="mt-0.5 truncate font-mono-num text-sm sm:text-base font-bold text-[#00D4FF]">
                {formatTaka(todayStats.todayTotalJoma)}
              </p>
            </div>
            <div className="px-3 py-2 sm:px-4 sm:py-2.5 min-w-0">
              <p className="truncate text-[11px] text-[#9CB3D1]">Approved</p>
              <p className="mt-0.5 truncate font-mono-num text-sm sm:text-base font-bold text-[#34F59B]">
                {formatTaka(todayStats.todayApprovedJoma)}
              </p>
            </div>
            <div className="px-3 py-2 sm:px-4 sm:py-2.5 min-w-0">
              <p className="truncate text-[11px] text-[#9CB3D1]">Pending</p>
              <p className="mt-0.5 truncate font-mono-num text-sm sm:text-base font-bold text-amber-300">
                {formatTaka(todayStats.pendingTotal)}
              </p>
            </div>
          </div>

          {todayStats.pendingList.length > 0 && (
            <div className="border-t border-[#1E3352] bg-amber-500/10 px-3 py-2.5 sm:px-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-amber-300">
                  Pending Member Taka Joma ({todayStats.pendingList.length} slips)
                </p>
                <p className="font-mono-num text-sm font-bold text-amber-200">
                  {formatTaka(todayStats.pendingTotal)}
                </p>
              </div>
              <div className="mt-2 divide-y divide-amber-400/20">
                {todayStats.pendingList.map((dep) => (
                  <div
                    key={dep.id}
                    className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 py-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#F8FBFF]">
                        {dep.name} {dep.code ? `(${dep.code})` : ''} · {formatTaka(dep.amount)}
                      </p>
                      <p className="text-[#9CB3D1]">
                        {formatDisplayDate(dep.date)} · {dep.bankName || 'Cash'}
                        {dep.note ? ` · ${dep.note}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onUpdateDepositStatus(dep.id, 'APPROVED')}
                        className="rounded-md bg-[#34F59B] px-2.5 py-1 font-semibold text-[#052315] hover:bg-[#5BFFA8] cursor-pointer"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateDepositStatus(dep.id, 'REJECTED')}
                        className="rounded-md border border-[#FB7185]/40 px-2.5 py-1 font-medium text-[#FB7185] hover:bg-[#FB7185]/10 cursor-pointer"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteDeposit(dep.id)}
                        aria-label="Delete pending deposit"
                        className="rounded-md border border-[#243B5E] p-1 text-[#9CB3D1] hover:text-[#FB7185] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
