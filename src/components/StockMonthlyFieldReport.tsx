import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  RefreshCw,
  RotateCcw,
  Search,
  Upload,
} from 'lucide-react';
import { DEPOT_STOCK_PRODUCTS } from '../data/depotStockCatalog';
import {
  EditableStockField,
  parseStockUploadFile,
  StockUploadPatch,
} from '../utils/stockSheetParser';
import { StockSubPage } from '../types/depot';
import { emitActivitySms } from '../utils/adminPermission';
import { STOCK_SUB_PAGES } from './StockPopupModal';
import {
  applyClosingStockUpload,
  formatMonthLabel,
  getDefaultClosingMonthKey,
  readClosingReport,
  resetClosingStockField,
  StoredClosingReport,
  syncMpoReturnsIntoClosingStock,
} from './ClosingDepotStockReport';
import { MPO_RETURNS_UPDATED_EVENT } from '../utils/mpoReturnMarketSync';
import {
  BizMotionStockModal,
  SoftwareStockApplyMode,
} from './BizMotionStockModal';
import { TablePaginationBar, useTablePagination } from './TablePaginationBar';

interface StockMonthlyFieldReportProps {
  subPage: Exclude<StockSubPage, 'closing_stock'>;
  adjResetNonce?: number;
  onSheetPrefsChange?: () => void;
  defaultMonthKey?: string;
  defaultDepot?: string;
  monthKey?: string;
  onChangeMonthKey?: (monthKey: string) => void;
  onStockDataChange?: () => void;
  onRequireAdminReset?: (
    title: string,
    description: string,
    execute: () => Promise<void>
  ) => Promise<boolean>;
}

function shiftMonthKey(monthKey: string, delta: number): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number.parseInt(yStr, 10) || new Date().getFullYear();
  const m = Number.parseInt(mStr, 10) || new Date().getMonth() + 1;
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export const StockMonthlyFieldReport: React.FC<StockMonthlyFieldReportProps> = ({
  subPage,
  adjResetNonce = 0,
  onSheetPrefsChange,
  defaultMonthKey,
  defaultDepot = 'Rangpur',
  monthKey: controlledMonthKey,
  onChangeMonthKey,
  onStockDataChange,
  onRequireAdminReset,
}) => {
  const meta = useMemo(
    () => STOCK_SUB_PAGES.find((item) => item.id === subPage) || STOCK_SUB_PAGES[1],
    [subPage]
  );
  const field: EditableStockField = (meta.field || 'factoryToDepot') as EditableStockField;
  const canEditColumn = true;

  const [internalMonthKey, setInternalMonthKey] = useState<string>(
    defaultMonthKey || getDefaultClosingMonthKey()
  );
  const monthKey = controlledMonthKey || internalMonthKey;
  const setMonthKey = (next: string | ((prev: string) => string)) => {
    const resolved = typeof next === 'function' ? next(monthKey) : next;
    if (onChangeMonthKey) {
      onChangeMonthKey(resolved);
    } else {
      setInternalMonthKey(resolved);
    }
  };
  const depot = defaultDepot;
  const [report, setReport] = useState<StoredClosingReport>(() =>
    readClosingReport(monthKey, defaultDepot)
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyNonZero, setOnlyNonZero] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [showBizMotionModal, setShowBizMotionModal] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (field === 'marketReturns') {
      syncMpoReturnsIntoClosingStock(monthKey, depot);
    }
    setReport(readClosingReport(monthKey, depot));
    setStatusMessage(null);
  }, [monthKey, depot, subPage, field, adjResetNonce]);

  useEffect(() => {
    const handleStockUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ monthKey?: string; depot?: string }>).detail;
      if (!detail || (detail.monthKey === monthKey && (!detail.depot || detail.depot === depot))) {
        setReport(readClosingReport(monthKey, depot));
      }
    };
    const handleMpoReturnsUpdate = (event: Event) => {
      if (field !== 'marketReturns') return;
      const detail = (event as CustomEvent<{ months?: string[] }>).detail;
      if (!detail?.months || detail.months.includes(monthKey)) {
        syncMpoReturnsIntoClosingStock(monthKey, depot);
        setReport(readClosingReport(monthKey, depot));
      }
    };
    window.addEventListener('rangpur-depot-stock-updated', handleStockUpdate);
    window.addEventListener(MPO_RETURNS_UPDATED_EVENT, handleMpoReturnsUpdate);
    return () => {
      window.removeEventListener('rangpur-depot-stock-updated', handleStockUpdate);
      window.removeEventListener(MPO_RETURNS_UPDATED_EVENT, handleMpoReturnsUpdate);
    };
  }, [monthKey, depot, field]);

  const rows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return DEPOT_STOCK_PRODUCTS.map((product) => {
      const stored = report.rows[String(product.sl)] || {};
      const qty = Number(stored[field]) || 0;
      const valueTpVat = Number(stored.valueTpVat) || 0;
      return { product, qty, valueTpVat };
    }).filter((item) => {
      if (onlyNonZero && item.qty === 0) return false;
      if (!q) return true;
      return (
        item.product.name.toLowerCase().includes(q) ||
        item.product.code.toLowerCase().includes(q) ||
        item.product.packSize.toLowerCase().includes(q) ||
        String(item.product.sl).includes(q)
      );
    });
  }, [report, field, searchQuery, onlyNonZero]);

  const totals = useMemo(() => {
    let totalQty = 0;
    let filledCount = 0;
    for (const r of rows) {
      totalQty += r.qty;
      if (r.qty !== 0) filledCount += 1;
    }
    return { totalQty, filledCount };
  }, [rows]);

  const pagination = useTablePagination(rows, 20);


  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canEditColumn) return;
    setIsUploading(true);
    setStatusMessage(null);
    try {
      const result = await parseStockUploadFile(file, { targetField: field });
      if (result.matchedCount === 0) {
        setStatusMessage({
          kind: 'err',
          text: `No matching products found in "${file.name}".`,
        });
        return;
      }
      const next = applyClosingStockUpload(monthKey, depot, result.updates);
      setReport(next);
      onStockDataChange?.();
      onSheetPrefsChange?.();
      window.dispatchEvent(
        new CustomEvent('rangpur-depot-stock-updated', { detail: { monthKey, depot } })
      );
      setStatusMessage({
        kind: 'ok',
        text: `Added (summed) ${result.matchedCount} products in ${meta.title} — synced to Closing Stock Monthly (${formatMonthLabel(monthKey)}).`,
      });
      emitActivitySms(
        'upload',
        `${meta.title} Uploaded`,
        `${result.matchedCount} products added (summed) and synced to Closing Stock Monthly.`
      );
    } catch (err) {
      setStatusMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to read upload file.',
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleExportCsv = () => {
    const csvRows = [
      ['SL', 'Product Code', 'Product Name', 'Pack Size', meta.title],
      ...rows.map((r) => [
        String(r.product.sl),
        r.product.code,
        r.product.name,
        r.product.packSize,
        String(r.qty),
      ]),
      ['', '', `Grand Total (${totals.filledCount} products)`, '', String(totals.totalQty)],
    ];
    const csv =
      '\uFEFF' +
      csvRows
        .map((line) => line.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
        .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${subPage}-${monthKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="w-full flex flex-col h-[calc(100dvh-112px)] md:h-[calc(100dvh-48px)] print:h-auto print:overflow-visible overflow-hidden bg-white">
      <div className="shrink-0 z-30 border-b border-slate-200 bg-white px-3 py-2.5 sm:px-4 space-y-2 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1">
            <h2 className="text-base sm:text-lg font-bold text-black whitespace-nowrap shrink-0">
              {meta.title}
            </h2>

            <div className="relative flex-1 min-w-[160px] max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search product name, code, pack..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-black min-h-[34px] focus:border-sky-500 focus:outline-none"
              />
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer select-none whitespace-nowrap shrink-0">
              <input
                type="checkbox"
                checked={onlyNonZero}
                onChange={(e) => setOnlyNonZero(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
              />
              <span>Only with quantity</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Month Switcher */}
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setMonthKey((m) => shiftMonthKey(m, -1))}
                aria-label="Previous month"
                className="px-2 py-1.5 text-black hover:bg-slate-100 rounded-l-lg cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-2.5 text-xs font-semibold text-black whitespace-nowrap">
                {formatMonthLabel(monthKey)}
              </span>
              <button
                type="button"
                onClick={() => setMonthKey((m) => shiftMonthKey(m, 1))}
                aria-label="Next month"
                className="px-2 py-1.5 text-black hover:bg-slate-100 rounded-r-lg cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {canEditColumn && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.tsv,.txt"
                  onChange={(e) => void handleFileUpload(e)}
                  className="hidden"
                />
                {(field === 'softwareStock' ||
                  field === 'openingStock' ||
                  field === 'factoryToDepot' ||
                  field === 'sales') && (
                  <button
                    type="button"
                    onClick={() => setShowBizMotionModal(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-600 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100 cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>BizMotion</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-black hover:bg-sky-100 cursor-pointer disabled:opacity-60"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{isUploading ? 'Uploading...' : 'Upload'}</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-black hover:bg-slate-100 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!onRequireAdminReset) return;
                void onRequireAdminReset(
                  `Reset ${meta.title}`,
                  `Enter Admin password to reset all ${meta.title} data for ${formatMonthLabel(monthKey)} (${depot} Depot).`,
                  async () => {
                    const next = resetClosingStockField(monthKey, depot, field);
                    setReport(next);
                    onStockDataChange?.();
                    onSheetPrefsChange?.();
                    window.dispatchEvent(
                      new CustomEvent('rangpur-depot-stock-updated', { detail: { monthKey, depot } })
                    );
                    setStatusMessage({
                      kind: 'ok',
                      text: `${meta.title} (${formatMonthLabel(monthKey)}) has been reset — synced to Closing Stock Monthly.`,
                    });
                    emitActivitySms(
                      'delete',
                      `${meta.title} Reset`,
                      `${meta.title} (${formatMonthLabel(monthKey)}) was reset by Admin.`
                    );
                  }
                );
              }}
              title={`Reset ${meta.title} (Admin Password Required)`}
              aria-label={`Reset ${meta.title}`}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {statusMessage && (
          <p
            className={`rounded-md border px-3 py-1.5 text-xs font-medium ${
              statusMessage.kind === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-red-700'
            }`}
          >
            {statusMessage.text}
          </p>
        )}
      </div>

      <div className="flex-1 min-h-0 flex flex-col overflow-hidden print:overflow-visible bg-white">
        <div className="flex-1 min-h-0 overflow-auto print:overflow-visible">
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead className="sticky top-0 z-20 bg-sky-50">
              <tr className="bg-sky-50 text-black font-bold">
                <th className="sticky top-0 z-20 w-[52px] bg-sky-50 border-b border-r border-slate-300 px-2 py-2.5 text-center whitespace-nowrap">
                  SL
                </th>
                <th className="sticky top-0 z-20 w-[96px] bg-sky-50 border-b border-r border-slate-300 px-2.5 py-2.5 text-left whitespace-nowrap">
                  Code
                </th>
                <th className="sticky top-0 z-20 bg-sky-50 border-b border-r border-slate-300 px-3 py-2.5 text-left whitespace-nowrap">
                  Product Name
                </th>
                <th className="sticky top-0 z-20 w-[110px] bg-sky-50 border-b border-r border-slate-300 px-2.5 py-2.5 text-left whitespace-nowrap">
                  Pack Size
                </th>
                <th className="sticky top-0 z-20 w-[150px] bg-sky-50 border-b border-slate-300 px-3 py-2.5 text-right whitespace-nowrap">
                  {meta.title}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-sm text-slate-600">
                    No matching stock products found.
                  </td>
                </tr>
              ) : (
                pagination.paginatedItems.map(({ product, qty }, idx) => (
                  <tr
                    key={product.sl}
                    className={idx % 2 === 0 ? 'bg-white hover:bg-sky-50/60' : 'bg-slate-50/70 hover:bg-sky-50/60'}
                  >
                    <td className="border-b border-r border-slate-200 px-2 py-2 text-center font-mono-num text-black whitespace-nowrap">
                      {product.sl}
                    </td>
                    <td className="border-b border-r border-slate-200 px-2.5 py-2 font-mono-num text-black whitespace-nowrap">
                      {product.code}
                    </td>
                    <td className="border-b border-r border-slate-200 px-3 py-2 font-medium text-black">
                      {product.name}
                    </td>
                    <td className="border-b border-r border-slate-200 px-2.5 py-2 text-slate-700 whitespace-nowrap">
                      {product.packSize}
                    </td>
                    <td
                      className={`border-b border-slate-200 px-3 py-2 text-right font-mono-num whitespace-nowrap ${
                        qty > 0 ? 'font-bold text-black' : 'text-slate-400'
                      }`}
                    >
                      {qty === 0 ? '-' : qty.toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot>
              <tr className="font-bold text-black">
                <td
                  colSpan={4}
                  className="sticky bottom-0 z-20 bg-slate-200 border-t-2 border-r border-t-black border-r-slate-400 px-3 py-2.5 text-left whitespace-nowrap shadow-[0_-2px_6px_rgba(0,0,0,0.12)]"
                >
                  Grand Total ({totals.filledCount} / {rows.length} products)
                </td>
                <td className="sticky bottom-0 z-20 bg-slate-200 border-t-2 border-t-black px-3 py-2.5 text-right font-mono-num whitespace-nowrap shadow-[0_-2px_6px_rgba(0,0,0,0.12)]">
                  {totals.totalQty.toLocaleString('en-IN')}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        <TablePaginationBar
          totalItems={pagination.totalItems}
          page={pagination.page}
          pageSize={pagination.pageSize}
          onPageChange={pagination.setPage}
          onPageSizeChange={pagination.setPageSize}
          className="shrink-0 mt-auto"
        />
      </div>

      {showBizMotionModal && (
        <BizMotionStockModal
          monthLabel={formatMonthLabel(monthKey)}
          depot={depot}
          currentRows={report.rows}
          initialTargetField={
            field === 'openingStock' ||
            field === 'factoryToDepot' ||
            field === 'sales'
              ? field
              : 'softwareStock'
          }
          onApply={(
            updates: Record<string, StockUploadPatch>,
            mode: SoftwareStockApplyMode,
            matchedCount: number,
            unmatchedCount: number,
            summaryLabel: string
          ) => {
            const next = applyClosingStockUpload(monthKey, depot, updates, mode);
            setReport(next);
            onStockDataChange?.();
            onSheetPrefsChange?.();
            window.dispatchEvent(
              new CustomEvent('rangpur-depot-stock-updated', { detail: { monthKey, depot } })
            );
            const extra = unmatchedCount > 0 ? ` · ${unmatchedCount} skipped` : '';
            const verb = mode === 'replace' ? 'updated' : 'added (summed)';
            setStatusMessage({
              kind: 'ok',
              text: `${summaryLabel}: ${matchedCount} products ${verb}${extra} — synced to Closing Stock Monthly (${formatMonthLabel(monthKey)}).`,
            });
            emitActivitySms(
              'upload',
              'BizMotion Data Synced',
              `${summaryLabel}: ${matchedCount} products ${verb} (${formatMonthLabel(monthKey)})${extra}.`
            );
            setShowBizMotionModal(false);
          }}
          onClose={() => setShowBizMotionModal(false)}
        />
      )}
    </div>
  );
};
