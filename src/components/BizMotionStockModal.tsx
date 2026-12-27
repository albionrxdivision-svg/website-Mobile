import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  ClipboardPaste,
  ExternalLink,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { DEPOT_STOCK_PRODUCTS, DepotStockRowValues } from '../data/depotStockCatalog';
import {
  BIZMOTION_ALL_DEPOT_STOCK_URL,
  BIZMOTION_STOCK_MOVEMENT_URL,
  BizMotionRawTable,
  extractBizMotionTableFromFile,
  extractBizMotionTableFromText,
  matchBizMotionMovementRows,
  matchBizMotionTableRows,
  StockUploadPatch,
} from '../utils/stockSheetParser';
import { TablePaginationBar, useTablePagination } from './TablePaginationBar';

export type SoftwareStockApplyMode = 'replace' | 'add';
export type BizMotionTargetField =
  | 'softwareStock'
  | 'openingStock'
  | 'factoryToDepot'
  | 'sales';
export type BizMotionSourceReport = 'all_depot_stock' | 'stock_movement';

const ALL_DEPOT_TARGET_LABELS: Record<'softwareStock' | 'openingStock', string> = {
  softwareStock: 'Software Stock',
  openingStock: 'Opening Stock',
};

interface BizMotionStockModalProps {
  monthLabel: string;
  depot: string;
  currentRows: Record<string, Partial<DepotStockRowValues>>;
  initialTargetField?: BizMotionTargetField;
  initialSourceReport?: BizMotionSourceReport;
  onApply: (
    updates: Record<string, StockUploadPatch>,
    mode: SoftwareStockApplyMode,
    matchedCount: number,
    unmatchedCount: number,
    summaryLabel: string
  ) => void;
  onClose: () => void;
}

function fmtNum(val: number): string {
  if (!Number.isFinite(val) || val === 0) return '0';
  return Number.isInteger(val) ? String(val) : val.toFixed(2).replace(/\.?0+$/, '');
}

export const BizMotionStockModal: React.FC<BizMotionStockModalProps> = ({
  monthLabel,
  depot,
  currentRows,
  initialTargetField = 'softwareStock',
  initialSourceReport,
  onApply,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const derivedInitialSource: BizMotionSourceReport =
    initialSourceReport ??
    (initialTargetField === 'factoryToDepot' || initialTargetField === 'sales'
      ? 'stock_movement'
      : 'all_depot_stock');

  const [sourceReport, setSourceReport] = useState<BizMotionSourceReport>(derivedInitialSource);
  const [targetField, setTargetField] = useState<'softwareStock' | 'openingStock'>(
    initialTargetField === 'openingStock' ? 'openingStock' : 'softwareStock'
  );
  const [inputMode, setInputMode] = useState<'upload' | 'paste'>('upload');
  const [pastedText, setPastedText] = useState('');
  const [rawTable, setRawTable] = useState<BizMotionRawTable | null>(null);
  const [codeCol, setCodeCol] = useState<number>(-1);
  const [nameCol, setNameCol] = useState<number>(-1);
  // All Depot Stock column
  const [qtyCol, setQtyCol] = useState<number>(-1);
  // Stock Movement columns
  const [openingCol, setOpeningCol] = useState<number>(-1);
  const [inCol, setInCol] = useState<number>(-1);
  const [outCol, setOutCol] = useState<number>(-1);
  const [includeOpening, setIncludeOpening] = useState(
    initialTargetField === 'openingStock' ||
      initialTargetField === 'softwareStock' ||
      derivedInitialSource === 'stock_movement'
  );
  const [includeIn, setIncludeIn] = useState(true);
  const [includeOut, setIncludeOut] = useState(true);

  const [applyMode, setApplyMode] = useState<SoftwareStockApplyMode>('replace');
  const [isParsing, setIsParsing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const targetLabel = ALL_DEPOT_TARGET_LABELS[targetField];

  const loadTable = (table: BizMotionRawTable) => {
    setRawTable(table);
    setCodeCol(table.defaultCodeCol);
    setNameCol(table.defaultNameCol);
    setQtyCol(table.defaultQtyCol);
    setOpeningCol(table.defaultOpeningCol);
    setInCol(table.defaultInCol);
    setOutCol(table.defaultOutCol);
    setErrorMsg(null);

    const hasMovementCols =
      table.defaultOpeningCol >= 0 || table.defaultInCol >= 0 || table.defaultOutCol >= 0;
    const hasAvailCol = table.defaultQtyCol >= 0;
    if (hasMovementCols && !hasAvailCol) {
      setSourceReport('stock_movement');
      setIncludeOpening(table.defaultOpeningCol >= 0);
      setIncludeIn(table.defaultInCol >= 0);
      setIncludeOut(table.defaultOutCol >= 0);
    } else if (hasAvailCol && !hasMovementCols) {
      setSourceReport('all_depot_stock');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsParsing(true);
    setErrorMsg(null);
    try {
      const table = await extractBizMotionTableFromFile(file);
      loadTable(table);
    } catch (err) {
      setRawTable(null);
      setErrorMsg(err instanceof Error ? err.message : 'ফাইল পড়া যায়নি।');
    } finally {
      setIsParsing(false);
    }
  };

  const handleParseText = (textOverride?: string) => {
    const src = textOverride ?? pastedText;
    if (!src.trim()) {
      setRawTable(null);
      setErrorMsg('BizMotion টেবিলের ডাটা পেস্ট করুন।');
      return;
    }
    setErrorMsg(null);
    try {
      const table = extractBizMotionTableFromText(src);
      loadTable(table);
    } catch (err) {
      setRawTable(null);
      setErrorMsg(err instanceof Error ? err.message : 'ডাটা পার্স করা যায়নি।');
    }
  };

  const depotStockResult = useMemo(() => {
    if (!rawTable || sourceReport !== 'all_depot_stock') return null;
    return matchBizMotionTableRows(rawTable, {
      codeCol,
      qtyCol,
      nameCol,
    });
  }, [rawTable, sourceReport, codeCol, qtyCol, nameCol]);

  const movementResult = useMemo(() => {
    if (!rawTable || sourceReport !== 'stock_movement') return null;
    return matchBizMotionMovementRows(rawTable, {
      codeCol,
      nameCol,
      openingCol: includeOpening ? openingCol : -1,
      inCol: includeIn ? inCol : -1,
      outCol: includeOut ? outCol : -1,
    });
  }, [
    rawTable,
    sourceReport,
    codeCol,
    nameCol,
    openingCol,
    inCol,
    outCol,
    includeOpening,
    includeIn,
    includeOut,
  ]);

  const depotStockMatches = useMemo(
    () => depotStockResult?.matches ?? [],
    [depotStockResult]
  );
  const movementMatches = useMemo(
    () => movementResult?.matches ?? [],
    [movementResult]
  );
  const depotStockPagination = useTablePagination(depotStockMatches, 20);
  const movementPagination = useTablePagination(movementMatches, 20);

  const activeMovementFields = useMemo(() => {
    const list: string[] = [];
    if (includeOpening && openingCol >= 0) list.push('Opening Stock');
    if (includeIn && inCol >= 0) list.push('Factory To Depot');
    if (includeOut && outCol >= 0) list.push('Sales');
    return list;
  }, [includeOpening, openingCol, includeIn, inCol, includeOut, outCol]);

  const handleApply = () => {
    if (sourceReport === 'all_depot_stock') {
      if (!depotStockResult || depotStockResult.matches.length === 0) return;
      const updates: Record<string, StockUploadPatch> = {};
      for (const m of depotStockResult.matches) {
        updates[String(m.sl)] = { [targetField]: m.qty };
      }
      onApply(
        updates,
        applyMode,
        depotStockResult.matches.length,
        depotStockResult.unmatchedRows.length,
        `${targetLabel} (BizMotion Rangpur Available)`
      );
      return;
    }

    if (!movementResult || movementResult.matches.length === 0 || activeMovementFields.length === 0) {
      return;
    }
    const updates: Record<string, StockUploadPatch> = {};
    for (const m of movementResult.matches) {
      const patch: StockUploadPatch = {};
      if (includeOpening && openingCol >= 0) patch.openingStock = m.openingQty;
      if (includeIn && inCol >= 0) patch.factoryToDepot = m.inQty;
      if (includeOut && outCol >= 0) patch.sales = m.outQty;
      updates[String(m.sl)] = patch;
    }
    onApply(
      updates,
      applyMode,
      movementResult.matches.length,
      movementResult.unmatchedRows.length,
      `Stock Movement (${activeMovementFields.join(' / ')})`
    );
  };

  const canApply =
    codeCol >= 0 &&
    (sourceReport === 'all_depot_stock'
      ? Boolean(depotStockResult && depotStockResult.matches.length > 0 && qtyCol >= 0)
      : Boolean(
          movementResult &&
            movementResult.matches.length > 0 &&
            activeMovementFields.length > 0
        ));

  const sourceUrl =
    sourceReport === 'all_depot_stock'
      ? BIZMOTION_ALL_DEPOT_STOCK_URL
      : BIZMOTION_STOCK_MOVEMENT_URL;

  const matchedCount =
    sourceReport === 'all_depot_stock'
      ? depotStockResult?.matches.length ?? 0
      : movementResult?.matches.length ?? 0;

  return (
    <div
      className="no-print fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/50 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Import stock data from BizMotion"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-black flex items-center gap-2">
              {sourceReport === 'stock_movement' ? (
                <ArrowRightLeft className="h-4 w-4 text-sky-600 shrink-0" />
              ) : (
                <RefreshCw className="h-4 w-4 text-sky-600 shrink-0" />
              )}
              <span>
                {sourceReport === 'stock_movement'
                  ? 'BizMotion Stock Movement Import'
                  : `BizMotion → ${targetLabel}`}
              </span>
            </h4>
            <p className="mt-0.5 text-[11px] text-slate-600">
              {depot} Depot · {monthLabel} ·{' '}
              {sourceReport === 'stock_movement'
                ? 'Opening / In (Factory) / Out (Sales) — Product Code অনুযায়ী'
                : '"Rangpur Depot Available" (Product Code অনুযায়ী)'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3">
          {/* Source Report Switcher */}
          <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setSourceReport('all_depot_stock')}
              className={`rounded-md px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer ${
                sourceReport === 'all_depot_stock'
                  ? 'bg-white text-black shadow-xs'
                  : 'text-slate-600 hover:text-black'
              }`}
            >
              All Depot Stock
            </button>
            <button
              type="button"
              onClick={() => setSourceReport('stock_movement')}
              className={`rounded-md px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer ${
                sourceReport === 'stock_movement'
                  ? 'bg-white text-black shadow-xs'
                  : 'text-slate-600 hover:text-black'
              }`}
            >
              Stock Movement Report
            </button>
          </div>

          {/* BizMotion source link & login notice */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <p className="text-[11px] leading-relaxed text-slate-700 min-w-0 flex-1">
              {sourceReport === 'stock_movement' ? (
                <>
                  BizMotion Stock Movement-এ লগইন করে Excel/CSV ডাউনলোড বা টেবিল কপি-পেস্ট করুন।{' '}
                  <span className="font-semibold text-black">Opening Qty → Opening Stock</span>,{' '}
                  <span className="font-semibold text-black">In Qty → Factory To Depot</span>,{' '}
                  <span className="font-semibold text-black">Out Qty → Sales</span>।
                </>
              ) : (
                'BizMotion-এ লগইন লাগে, তাই সরাসরি Excel/CSV এক্সপোর্ট করে আপলোড করুন অথবা টেবিল কপি করে নিচে পেস্ট করুন।'
              )}
            </p>
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-sky-600 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-sky-700 hover:bg-sky-50 transition-colors"
            >
              <span>
                {sourceReport === 'stock_movement' ? 'Open Stock Movement' : 'Open BizMotion'}
              </span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          {/* Target column toggle (for All Depot Stock only) */}
          {sourceReport === 'all_depot_stock' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
              <span className="text-[11px] font-semibold text-slate-700">Target Column:</span>
              <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
                {(['softwareStock', 'openingStock'] as Array<'softwareStock' | 'openingStock'>).map(
                  (f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setTargetField(f)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors ${
                        targetField === f
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {ALL_DEPOT_TARGET_LABELS[f]}
                    </button>
                  )
                )}
              </div>
            </div>
          )}

          {/* Input mode toggle */}
          <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setInputMode('upload');
                setErrorMsg(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                inputMode === 'upload'
                  ? 'bg-white text-black shadow-xs'
                  : 'text-slate-600 hover:text-black'
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Upload Excel / CSV</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setInputMode('paste');
                setErrorMsg(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                inputMode === 'paste'
                  ? 'bg-white text-black shadow-xs'
                  : 'text-slate-600 hover:text-black'
              }`}
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              <span>Paste Table</span>
            </button>
          </div>

          {inputMode === 'upload' ? (
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.tsv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={isParsing}
                onClick={() => fileInputRef.current?.click()}
                className="w-full rounded-lg border-2 border-dashed border-slate-300 bg-slate-50/60 px-4 py-5 text-center hover:border-sky-500 hover:bg-sky-50/40 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Upload
                  className={`mx-auto h-5 w-5 text-sky-600 ${isParsing ? 'animate-pulse' : ''}`}
                />
                <p className="mt-1.5 text-xs font-semibold text-black">
                  {isParsing
                    ? 'Reading file...'
                    : rawTable
                      ? `Loaded: ${rawTable.sourceLabel} (click to replace)`
                      : 'BizMotion Export File নির্বাচন করুন (.xlsx / .xls / .csv)'}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {sourceReport === 'stock_movement'
                    ? 'Product Code, Opening Quantity, In Quantity, Out Quantity অটোমেটিক ডিটেক্ট হবে'
                    : 'Product Code এবং "Rangpur Depot Available" কলাম অটোমেটিক ডিটেক্ট হবে'}
                </p>
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <textarea
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData('text/plain');
                  if (pasted && pasted.trim()) {
                    setTimeout(() => handleParseText(pasted), 0);
                  }
                }}
                rows={4}
                placeholder={
                  sourceReport === 'stock_movement'
                    ? 'BizMotion stock-movement-report টেবিল কপি করে এখানে পেস্ট করুন...\nউদাহরণ: Product Code\tProduct Name\tOpening Quantity\tIn Quantity\tOut Quantity'
                    : 'BizMotion all-depot-stock টেবিল কপি করে এখানে পেস্ট করুন...\nউদাহরণ: Product Code\tProduct Name\tRangpur Depot Available'
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[11px] font-mono text-black placeholder:font-sans placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
              />
              <div className="flex items-center justify-end gap-2">
                {pastedText && (
                  <button
                    type="button"
                    onClick={() => {
                      setPastedText('');
                      setRawTable(null);
                      setErrorMsg(null);
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleParseText()}
                  className="rounded-lg border border-sky-600 bg-sky-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-sky-700 cursor-pointer"
                >
                  Read Pasted Data
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {rawTable && codeCol < 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
              <span>
                Strict <strong>Product Code</strong> ম্যাচিং চালু আছে — উপরের ড্রপডাউন থেকে{' '}
                <strong>Product Code Column</strong> নির্বাচন করুন।
              </span>
            </div>
          )}

          {/* Column mapping & mode selector */}
          {rawTable && (
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              {sourceReport === 'all_depot_stock' ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-600">
                      Product Code Column
                    </span>
                    <select
                      value={codeCol}
                      onChange={(e) => setCodeCol(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-black focus:border-sky-600 focus:outline-none"
                    >
                      <option value={-1}>— Not selected —</option>
                      {rawTable.headers.map((h, i) => (
                        <option key={`code-${i}`} value={i}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-600">
                      Rangpur Depot Available Column
                    </span>
                    <select
                      value={qtyCol}
                      onChange={(e) => setQtyCol(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-black focus:border-sky-600 focus:outline-none"
                    >
                      <option value={-1}>— Select column —</option>
                      {rawTable.headers.map((h, i) => (
                        <option key={`qty-${i}`} value={i}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="block sm:col-span-2">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-600">
                      Product Code Column
                    </span>
                    <select
                      value={codeCol}
                      onChange={(e) => setCodeCol(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-black focus:border-sky-600 focus:outline-none"
                    >
                      <option value={-1}>— Not selected —</option>
                      {rawTable.headers.map((h, i) => (
                        <option key={`mv-code-${i}`} value={i}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="space-y-1">
                    <label className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeOpening}
                        onChange={(e) => setIncludeOpening(e.target.checked)}
                        className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                      />
                      <span>Opening Qty → Opening Stock</span>
                    </label>
                    <select
                      disabled={!includeOpening}
                      value={openingCol}
                      onChange={(e) => setOpeningCol(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-black disabled:opacity-50 focus:border-sky-600 focus:outline-none"
                    >
                      <option value={-1}>— Select Opening Qty —</option>
                      {rawTable.headers.map((h, i) => (
                        <option key={`mv-open-${i}`} value={i}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeIn}
                        onChange={(e) => setIncludeIn(e.target.checked)}
                        className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                      />
                      <span>In Qty → Factory To Depot</span>
                    </label>
                    <select
                      disabled={!includeIn}
                      value={inCol}
                      onChange={(e) => setInCol(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-black disabled:opacity-50 focus:border-sky-600 focus:outline-none"
                    >
                      <option value={-1}>— Select In Qty —</option>
                      {rawTable.headers.map((h, i) => (
                        <option key={`mv-in-${i}`} value={i}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1 sm:col-span-2">
                    <label className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeOut}
                        onChange={(e) => setIncludeOut(e.target.checked)}
                        className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                      />
                      <span>Out Qty → Sales</span>
                    </label>
                    <select
                      disabled={!includeOut}
                      value={outCol}
                      onChange={(e) => setOutCol(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-black disabled:opacity-50 focus:border-sky-600 focus:outline-none"
                    >
                      <option value={-1}>— Select Out Qty —</option>
                      {rawTable.headers.map((h, i) => (
                        <option key={`mv-out-${i}`} value={i}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200">
                <span className="text-[11px] font-semibold text-slate-700">Update Mode:</span>
                <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setApplyMode('replace')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors ${
                      applyMode === 'replace'
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Replace Qty
                  </button>
                  <button
                    type="button"
                    onClick={() => setApplyMode('add')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors ${
                      applyMode === 'add'
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Add (+) to Existing
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Match summary & preview table: All Depot Stock */}
          {rawTable && sourceReport === 'all_depot_stock' && depotStockResult && (
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-2">
                  <p className="text-[10px] font-medium text-emerald-800">Matched</p>
                  <p className="font-mono-num text-sm font-bold text-black">
                    {depotStockResult.matches.length} / {DEPOT_STOCK_PRODUCTS.length}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-2">
                  <p className="text-[10px] font-medium text-slate-600">Total Qty</p>
                  <p className="font-mono-num text-sm font-bold text-black">
                    {fmtNum(depotStockResult.totalQty)}
                  </p>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-2 py-2">
                  <p className="text-[10px] font-medium text-amber-800">Unmatched</p>
                  <p className="font-mono-num text-sm font-bold text-black">
                    {depotStockResult.unmatchedRows.length}
                  </p>
                </div>
              </div>

              {depotStockResult.duplicateCodes.length > 0 && (
                <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-[11px] text-sky-900">
                  Duplicate code summed: {depotStockResult.duplicateCodes.join(', ')}
                </p>
              )}

              {qtyCol < 0 && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-900">
                  &quot;Rangpur Depot Available&quot; কলাম অটোমেটিক খুঁজে পাওয়া যায়নি — উপরের ড্রপডাউন থেকে নির্বাচন করুন।
                </p>
              )}

              {depotStockResult.matches.length > 0 ? (
                <div className="overflow-hidden rounded-lg border border-slate-200">
                  <div className="max-h-56 overflow-y-auto">
                    <table className="w-full border-collapse text-[11px]">
                      <thead className="sticky top-0 bg-slate-100 text-left text-[10px] font-bold uppercase text-slate-700">
                        <tr>
                          <th className="border-b border-slate-200 px-2.5 py-1.5">Code</th>
                          <th className="border-b border-slate-200 px-2.5 py-1.5">Product</th>
                          <th className="border-b border-slate-200 px-2 py-1.5 text-right">Current</th>
                          <th className="border-b border-slate-200 px-2 py-1.5 text-right">
                            BizMotion
                          </th>
                          <th className="border-b border-slate-200 px-2.5 py-1.5 text-right">
                            New Qty
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {depotStockPagination.paginatedItems.map((m) => {
                          const prev = Number(currentRows[String(m.sl)]?.[targetField] ?? 0);
                          const nextQty =
                            applyMode === 'replace'
                              ? m.qty
                              : Math.round((prev + m.qty) * 100) / 100;
                          return (
                            <tr key={m.sl} className="border-b border-slate-100 hover:bg-slate-50">
                              <td className="px-2.5 py-1 font-mono font-semibold text-black whitespace-nowrap">
                                {m.code}
                              </td>
                              <td className="px-2.5 py-1 text-slate-800 truncate max-w-[200px]">
                                {m.name}
                              </td>
                              <td className="px-2 py-1 text-right font-mono-num text-slate-600 tabular-nums">
                                {fmtNum(prev)}
                              </td>
                              <td className="px-2 py-1 text-right font-mono-num font-semibold text-sky-700 tabular-nums">
                                {fmtNum(m.qty)}
                              </td>
                              <td className="px-2.5 py-1 text-right font-mono-num font-bold text-emerald-700 tabular-nums">
                                {fmtNum(nextQty)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <TablePaginationBar
                    totalItems={depotStockPagination.totalItems}
                    page={depotStockPagination.page}
                    pageSize={depotStockPagination.pageSize}
                    onPageChange={depotStockPagination.setPage}
                    onPageSizeChange={depotStockPagination.setPageSize}
                    className="rounded-b-lg"
                  />
                </div>
              ) : (
                qtyCol >= 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                    কোনো Product Code মিলেনি। Product Code এবং Qty কলাম সঠিক আছে কি না যাচাই করুন।
                  </div>
                )
              )}

              {depotStockResult.unmatchedRows.length > 0 && (
                <details className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] text-slate-700">
                  <summary className="cursor-pointer font-semibold text-slate-800">
                    Skipped / Unmatched rows ({depotStockResult.unmatchedRows.length})
                  </summary>
                  <div className="mt-1.5 max-h-24 overflow-y-auto space-y-0.5 text-[10px] text-slate-600">
                    {depotStockResult.unmatchedRows.slice(0, 40).map((u, idx) => (
                      <div key={idx} className="flex justify-between gap-2">
                        <span className="truncate">
                          {u.code ? `[${u.code}] ` : ''}
                          {u.name || '—'}
                        </span>
                        <span className="font-mono-num shrink-0">{fmtNum(u.qty)}</span>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </div>
          )}

          {/* Match summary & preview table: Stock Movement Report */}
          {rawTable && sourceReport === 'stock_movement' && movementResult && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-2">
                  <p className="text-[10px] font-medium text-emerald-800">Matched</p>
                  <p className="font-mono-num text-sm font-bold text-black">
                    {movementResult.matches.length} / {DEPOT_STOCK_PRODUCTS.length}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-2">
                  <p className="text-[10px] font-medium text-slate-600">Opening Total</p>
                  <p className="font-mono-num text-sm font-bold text-black">
                    {fmtNum(movementResult.totals.openingQty)}
                  </p>
                </div>
                <div className="rounded-lg border border-sky-200 bg-sky-50/70 px-2 py-2">
                  <p className="text-[10px] font-medium text-sky-800">In (Factory)</p>
                  <p className="font-mono-num text-sm font-bold text-black">
                    {fmtNum(movementResult.totals.inQty)}
                  </p>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-2 py-2">
                  <p className="text-[10px] font-medium text-amber-800">Out (Sales)</p>
                  <p className="font-mono-num text-sm font-bold text-black">
                    {fmtNum(movementResult.totals.outQty)}
                  </p>
                </div>
              </div>

              {movementResult.duplicateCodes.length > 0 && (
                <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-[11px] text-sky-900">
                  Duplicate code summed: {movementResult.duplicateCodes.join(', ')}
                </p>
              )}

              {activeMovementFields.length === 0 && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-900">
                  কমপক্ষে একটি কলাম (Opening / In / Out) নির্বাচন করুন।
                </p>
              )}

              {movementResult.matches.length > 0 ? (
                <div className="overflow-hidden rounded-lg border border-slate-200">
                  <div className="max-h-56 overflow-y-auto">
                    <table className="w-full border-collapse text-[11px]">
                      <thead className="sticky top-0 bg-slate-100 text-left text-[10px] font-bold uppercase text-slate-700">
                        <tr>
                          <th className="border-b border-slate-200 px-2.5 py-1.5">Code</th>
                          <th className="border-b border-slate-200 px-2.5 py-1.5">Product</th>
                          {includeOpening && openingCol >= 0 && (
                            <th className="border-b border-slate-200 px-2 py-1.5 text-right">
                              Opening
                            </th>
                          )}
                          {includeIn && inCol >= 0 && (
                            <th className="border-b border-slate-200 px-2 py-1.5 text-right">
                              In (Factory)
                            </th>
                          )}
                          {includeOut && outCol >= 0 && (
                            <th className="border-b border-slate-200 px-2.5 py-1.5 text-right">
                              Out (Sales)
                            </th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {movementPagination.paginatedItems.map((m) => (
                          <tr key={m.sl} className="border-b border-slate-100 hover:bg-slate-50">
                            <td className="px-2.5 py-1 font-mono font-semibold text-black whitespace-nowrap">
                              {m.code}
                            </td>
                            <td className="px-2.5 py-1 text-slate-800 truncate max-w-[180px]">
                              {m.name}
                            </td>
                            {includeOpening && openingCol >= 0 && (
                              <td className="px-2 py-1 text-right font-mono-num text-black tabular-nums">
                                {fmtNum(m.openingQty)}
                              </td>
                            )}
                            {includeIn && inCol >= 0 && (
                              <td className="px-2 py-1 text-right font-mono-num font-semibold text-sky-700 tabular-nums">
                                {fmtNum(m.inQty)}
                              </td>
                            )}
                            {includeOut && outCol >= 0 && (
                              <td className="px-2.5 py-1 text-right font-mono-num font-bold text-emerald-700 tabular-nums">
                                {fmtNum(m.outQty)}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <TablePaginationBar
                    totalItems={movementPagination.totalItems}
                    page={movementPagination.page}
                    pageSize={movementPagination.pageSize}
                    onPageChange={movementPagination.setPage}
                    onPageSizeChange={movementPagination.setPageSize}
                    className="rounded-b-lg"
                  />
                </div>
              ) : (
                activeMovementFields.length > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                    কোনো Product Code মিলেনি। Product Code এবং Opening / In / Out কলাম যাচাই করুন।
                  </div>
                )
              )}

              {movementResult.unmatchedRows.length > 0 && (
                <details className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] text-slate-700">
                  <summary className="cursor-pointer font-semibold text-slate-800">
                    Skipped / Unmatched rows ({movementResult.unmatchedRows.length})
                  </summary>
                  <div className="mt-1.5 max-h-24 overflow-y-auto space-y-0.5 text-[10px] text-slate-600">
                    {movementResult.unmatchedRows.slice(0, 40).map((u, idx) => (
                      <div key={idx} className="flex justify-between gap-2">
                        <span className="truncate">
                          {u.code ? `[${u.code}] ` : ''}
                          {u.name || '—'}
                        </span>
                        <span className="font-mono-num shrink-0">
                          O:{fmtNum(u.openingQty)} · I:{fmtNum(u.inQty)} · S:{fmtNum(u.outQty)}
                        </span>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </div>
          )}
        </div>

        {/* Footer matching navbar/card footer style */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-4 py-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canApply}
            onClick={handleApply}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>
              {canApply
                ? sourceReport === 'stock_movement'
                  ? `${applyMode === 'replace' ? 'Update' : 'Add'} Stock Movement (${matchedCount})`
                  : `${applyMode === 'replace' ? 'Update' : 'Add'} ${targetLabel} (${matchedCount})`
                : sourceReport === 'stock_movement'
                  ? 'Apply Stock Movement'
                  : `Apply to ${targetLabel}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
