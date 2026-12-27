import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Download, Lock, LockOpen, PenTool, Pencil, Printer, RefreshCw, RotateCcw, Upload, X } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  DEPOT_STOCK_PRODUCTS,
  DepotStockRowValues,
  EMPTY_STOCK_ROW_VALUES,
  INITIAL_DEC26_RANGPUR_ROWS,
} from '../data/depotStockCatalog';
import {
  EditableStockField,
  parseStockUploadFile,
  StockUploadPatch,
} from '../utils/stockSheetParser';
import { emitActivitySms } from '../utils/adminPermission';
import {
  ClosingSignatureModal,
  renderHandwrittenDateDataUrl,
  SIGNATURE_HANDWRITING_STYLES,
  SIGNATURE_ROLE_LABELS,
  SignatureRole,
} from './ClosingSignatureModal';
import {
  PRODUCT_PRICES_UPDATED_EVENT,
  ProductPriceEntry,
  readStoredProductPrices,
} from './ProductPriceListReport';
import {
  computeMpoReturnMarketDeltas,
  markMpoReturnSnapshotAsSynced,
  MPO_RETURNS_UPDATED_EVENT,
  writeMpoReturnSyncSnapshot,
} from '../utils/mpoReturnMarketSync';
import { TablePaginationBar, useTablePagination } from './TablePaginationBar';
import {
  BizMotionStockModal,
  BizMotionTargetField,
  SoftwareStockApplyMode,
} from './BizMotionStockModal';

interface ClosingDepotStockReportProps {
  adjResetNonce?: number;
  onSheetPrefsChange?: () => void;
  defaultMonthKey?: string;
  defaultDepot?: string;
  monthKey?: string;
  onChangeMonthKey?: (monthKey: string) => void;
  dataVersion?: number;
  onRequireAdminReset?: (
    title: string,
    description: string,
    execute: () => Promise<void>
  ) => Promise<boolean>;
}

export interface StoredClosingReport {
  date?: string;
  rows: Record<string, Partial<DepotStockRowValues>>;
  manualValueTpVatSl?: string[];
}

export interface ClosingReportSummary {
  monthKey: string;
  depot: string;
  date: string;
  totalProducts: number;
  filledProducts: number;
  totalValueTpVat: number;
  openingStock: number;
  factoryToDepot: number;
  marketReturns: number;
  depotReceived: number;
  totalReceived: number;
  sales: number;
  damageExpiry: number;
  depotTransfer: number;
  sample: number;
  totalDeduction: number;
  netStock: number;
  softwareStock: number;
  diff: number;
  physical: number;
  physicalDamageExpiry: number;
  physicalOthers: number;
  physicalTotal: number;
  physicalDiff: number;
}

const CLOSING_STORAGE_PREFIX = 'rangpur_depot_store_v1:closing:';
const CLOSING_SIGNATURES_KEY = 'rangpur_depot_store_v1:signatures';
const CLOSING_SIGNATURE_DATES_KEY = 'rangpur_depot_store_v1:signature_dates';
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type SignatureMap = Partial<Record<SignatureRole, string>>;
type SignatureDateMap = Partial<Record<SignatureRole, string>>;

function readClosingSignatures(): SignatureMap {
  try {
    const raw = localStorage.getItem(CLOSING_SIGNATURES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: SignatureMap = {};
    for (const role of ['preparedBy', 'checkedBy', 'rsmAsm'] as SignatureRole[]) {
      const val = (parsed as Record<string, unknown>)[role];
      if (typeof val === 'string' && val.startsWith('data:image/')) {
        out[role] = val;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeClosingSignatures(sigs: SignatureMap): void {
  try {
    localStorage.setItem(CLOSING_SIGNATURES_KEY, JSON.stringify(sigs));
  } catch {
    // Ignore storage quota errors
  }
}

function readClosingSignatureDates(): SignatureDateMap {
  try {
    const raw = localStorage.getItem(CLOSING_SIGNATURE_DATES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: SignatureDateMap = {};
    for (const role of ['preparedBy', 'checkedBy', 'rsmAsm'] as SignatureRole[]) {
      const val = (parsed as Record<string, unknown>)[role];
      if (typeof val === 'string' && val.trim()) {
        out[role] = val.trim().slice(0, 24);
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeClosingSignatureDates(dates: SignatureDateMap): void {
  try {
    localStorage.setItem(CLOSING_SIGNATURE_DATES_KEY, JSON.stringify(dates));
  } catch {
    // Ignore storage quota errors
  }
}

function getStorageKey(monthKey: string, depot: string): string {
  return `${CLOSING_STORAGE_PREFIX}${monthKey}:${depot}`;
}

export function getDefaultClosingMonthKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function defaultDateForMonth(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  if (!y || !m) return '01.12.2026';
  return `01.${m}.${y}`;
}

export function formatMonthLabel(monthKey: string): string {
  const [y, mStr] = monthKey.split('-');
  const mIdx = Number.parseInt(mStr, 10) - 1;
  if (!y || !Number.isFinite(mIdx) || mIdx < 0 || mIdx > 11) return monthKey;
  return `${MONTH_SHORT[mIdx]}'${y.slice(-2)}`;
}

function normalizeFactoryToSample(
  row: Partial<DepotStockRowValues>
): Partial<DepotStockRowValues> {
  const ftd = Number(row.factoryToDepot);
  if (Number.isFinite(ftd) && ftd < 0) {
    const absNeg = Math.abs(ftd);
    const prevSample = Number(row.sample);
    return {
      ...row,
      factoryToDepot: 0,
      sample: (Number.isFinite(prevSample) ? prevSample : 0) + absNeg,
    };
  }
  return row;
}

function normalizeRowValues(
  row: Partial<DepotStockRowValues>
): Partial<DepotStockRowValues> {
  const safe = normalizeFactoryToSample(row);
  const sw = Number(safe.softwareStock);
  return {
    ...safe,
    softwareStock: Number.isFinite(sw) ? sw : 0,
  };
}

export function readClosingReport(monthKey: string, depot: string): StoredClosingReport {
  const key = getStorageKey(monthKey, depot);
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      const parsed = JSON.parse(raw) as Partial<StoredClosingReport>;
      const rawRows = parsed.rows && typeof parsed.rows === 'object' ? parsed.rows : {};
      const normalizedRows: Record<string, Partial<DepotStockRowValues>> = {};
      let migrated = false;
      for (const [slKey, row] of Object.entries(rawRows)) {
        if (!row || typeof row !== 'object') continue;
        const nextRow = normalizeRowValues(row);
        if (Number(row.factoryToDepot) < 0) {
          migrated = true;
        }
        normalizedRows[slKey] = nextRow;
      }
      const result: StoredClosingReport = {
        date: typeof parsed.date === 'string' ? parsed.date : defaultDateForMonth(monthKey),
        rows: normalizedRows,
        manualValueTpVatSl: Array.isArray(parsed.manualValueTpVatSl)
          ? parsed.manualValueTpVatSl.filter((x): x is string => typeof x === 'string')
          : undefined,
      };
      if (migrated) {
        writeClosingReport(monthKey, depot, result);
      }
      return result;
    }
  } catch {
    // Ignore read errors
  }
  if (monthKey === '2026-12' && depot === 'Rangpur') {
    const seededRows: Record<string, Partial<DepotStockRowValues>> = {};
    for (const [slKey, row] of Object.entries(INITIAL_DEC26_RANGPUR_ROWS)) {
      seededRows[slKey] = normalizeRowValues(row);
    }
    return {
      date: '01.12.2026',
      rows: seededRows,
    };
  }
  return {
    date: defaultDateForMonth(monthKey),
    rows: {},
  };
}

export function writeClosingReport(monthKey: string, depot: string, data: StoredClosingReport): void {
  const key = getStorageKey(monthKey, depot);
  try {
    // Strip zero-only rows so local/cloud storage stays very compact
    const compactRows: Record<string, Partial<DepotStockRowValues>> = {};
    for (const [slKey, row] of Object.entries(data.rows)) {
      if (!row || typeof row !== 'object') continue;
      const safeRow = normalizeRowValues(row);
      const cleaned: Partial<DepotStockRowValues> = {};
      let hasNonZero = false;
      for (const [field, val] of Object.entries(safeRow) as Array<[keyof DepotStockRowValues, number]>) {
        const num = Number(val);
        if (Number.isFinite(num) && num !== 0) {
          cleaned[field] = num;
          hasNonZero = true;
        }
      }
      if (hasNonZero) compactRows[slKey] = cleaned;
    }
    const payload: StoredClosingReport = {
      date: data.date || defaultDateForMonth(monthKey),
      rows: compactRows,
      ...(data.manualValueTpVatSl && data.manualValueTpVatSl.length > 0
        ? { manualValueTpVatSl: Array.from(new Set(data.manualValueTpVatSl)) }
        : {}),
    };
    localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function applyClosingStockUpload(
  monthKey: string,
  depot: string,
  updates: Record<string, StockUploadPatch>,
  mode: 'add' | 'replace' = 'add'
): StoredClosingReport {
  const current = readClosingReport(monthKey, depot);
  const nextRows: Record<string, Partial<DepotStockRowValues>> = { ...current.rows };
  for (const [slKey, rawPatch] of Object.entries(updates)) {
    const { sampleDelta, ...patch } = rawPatch;
    const prev = nextRows[slKey] || {};
    const merged: Partial<DepotStockRowValues> = { ...prev };
    for (const [field, val] of Object.entries(patch) as Array<[keyof DepotStockRowValues, number | undefined]>) {
      if (typeof val === 'number' && Number.isFinite(val)) {
        merged[field] = mode === 'replace' ? val : (Number(merged[field]) || 0) + val;
      }
    }
    if (typeof sampleDelta === 'number' && sampleDelta > 0) {
      merged.sample = (Number(merged.sample) || 0) + sampleDelta;
    }
    nextRows[slKey] = normalizeRowValues(merged);
  }
  const next: StoredClosingReport = {
    date: current.date || defaultDateForMonth(monthKey),
    rows: nextRows,
    manualValueTpVatSl: current.manualValueTpVatSl,
  };
  writeClosingReport(monthKey, depot, next);
  return next;
}

export function syncMpoReturnsIntoClosingStock(
  monthKey: string,
  depot = 'Rangpur'
): boolean {
  if (typeof window === 'undefined' || !monthKey) return false;
  const result = computeMpoReturnMarketDeltas(monthKey, depot);
  if (!result) return false;

  const { deltas, nextSnapshot } = result;
  const current = readClosingReport(monthKey, depot);
  const nextRows: Record<string, Partial<DepotStockRowValues>> = { ...current.rows };

  for (const [slKey, delta] of Object.entries(deltas)) {
    const prev = nextRows[slKey] || {};
    const prevMarketReturns = Number(prev.marketReturns) || 0;
    const nextMarketReturns = Math.max(0, Math.round((prevMarketReturns + delta) * 100) / 100);
    nextRows[slKey] = normalizeRowValues({
      ...prev,
      marketReturns: nextMarketReturns,
    });
  }

  writeClosingReport(monthKey, depot, {
    date: current.date || defaultDateForMonth(monthKey),
    rows: nextRows,
    manualValueTpVatSl: current.manualValueTpVatSl,
  });
  writeMpoReturnSyncSnapshot(monthKey, depot, nextSnapshot);
  window.dispatchEvent(
    new CustomEvent('rangpur-depot-stock-updated', { detail: { monthKey, depot } })
  );
  return true;
}

export function resetClosingReport(monthKey: string, depot: string): StoredClosingReport {
  const current = readClosingReport(monthKey, depot);
  const next: StoredClosingReport = {
    date: current.date || defaultDateForMonth(monthKey),
    rows: {},
  };
  writeClosingReport(monthKey, depot, next);
  markMpoReturnSnapshotAsSynced(monthKey, depot);
  return next;
}

export function resetClosingStockField(
  monthKey: string,
  depot: string,
  field: EditableStockField
): StoredClosingReport {
  const current = readClosingReport(monthKey, depot);
  const nextRows: Record<string, Partial<DepotStockRowValues>> = {};
  for (const [slKey, row] of Object.entries(current.rows)) {
    if (!row || typeof row !== 'object') continue;
    const updated: Partial<DepotStockRowValues> = { ...row, [field]: 0 };
    nextRows[slKey] = normalizeRowValues(updated);
  }
  const next: StoredClosingReport = {
    date: current.date || defaultDateForMonth(monthKey),
    rows: nextRows,
    manualValueTpVatSl:
      field === 'valueTpVat' ? undefined : current.manualValueTpVatSl,
  };
  writeClosingReport(monthKey, depot, next);
  if (field === 'marketReturns') {
    markMpoReturnSnapshotAsSynced(monthKey, depot);
  }
  return next;
}

function computeEffectiveUnitTpVat(
  sl: number,
  values: DepotStockRowValues,
  productPrices?: Record<string, ProductPriceEntry>,
  isManualValueOverride = false
): number {
  if (isManualValueOverride) {
    return Math.round((Number(values.valueTpVat) || 0) * 100) / 100;
  }
  const unitTpVat = Number(productPrices?.[String(sl)]?.tpVat) || 0;
  if (unitTpVat > 0) {
    return Math.round(unitTpVat * 100) / 100;
  }
  return Math.round((Number(values.valueTpVat) || 0) * 100) / 100;
}

function computeEffectiveValueTpVat(
  sl: number,
  values: DepotStockRowValues,
  productPrices?: Record<string, ProductPriceEntry>,
  isManualValueOverride = false
): number {
  const unitRate = computeEffectiveUnitTpVat(sl, values, productPrices, isManualValueOverride);
  return Math.round(unitRate * (Number(values.softwareStock) || 0) * 100) / 100;
}

function computeRowMetrics(v: DepotStockRowValues) {
  const receivedSum = v.openingStock + v.factoryToDepot + v.marketReturns + v.depotReceived;
  const deductionSum = v.sales + v.damageExpiry + v.depotTransfer + v.sample;
  const totalNet = receivedSum - deductionSum;
  const softwareStock = v.softwareStock;
  const diff = totalNet - softwareStock;
  const physicalSum = v.physical + v.physicalDamageExpiry + v.physicalOthers;
  const physicalDiff = totalNet - physicalSum;
  return { receivedSum, deductionSum, totalNet, softwareStock, diff, physicalSum, physicalDiff };
}

export function getClosingStockSummary(
  monthKey = getDefaultClosingMonthKey(),
  depot = 'Rangpur'
): ClosingReportSummary {
  const stored = readClosingReport(monthKey, depot);
  const productPrices = readStoredProductPrices();
  let filledProducts = 0;
  let totalValueTpVat = 0;
  let openingStock = 0;
  let factoryToDepot = 0;
  let marketReturns = 0;
  let depotReceived = 0;
  let totalReceived = 0;
  let sales = 0;
  let damageExpiry = 0;
  let depotTransfer = 0;
  let sample = 0;
  let totalDeduction = 0;
  let netStock = 0;
  let softwareStock = 0;
  let diff = 0;
  let physical = 0;
  let physicalDamageExpiry = 0;
  let physicalOthers = 0;
  let physicalTotal = 0;
  let physicalDiff = 0;

  const manualValueSet = new Set(stored.manualValueTpVatSl || []);
  for (const prod of DEPOT_STOCK_PRODUCTS) {
    const partial = stored.rows[String(prod.sl)];
    if (!partial) continue;
    const full: DepotStockRowValues = { ...EMPTY_STOCK_ROW_VALUES, ...partial };
    const m = computeRowMetrics(full);
    const effectiveValue = computeEffectiveValueTpVat(
      prod.sl,
      full,
      productPrices,
      manualValueSet.has(String(prod.sl))
    );
    if (
      effectiveValue !== 0 ||
      m.receivedSum !== 0 ||
      m.deductionSum !== 0 ||
      full.softwareStock !== 0 ||
      m.physicalSum !== 0
    ) {
      filledProducts += 1;
    }
    totalValueTpVat += effectiveValue;
    openingStock += full.openingStock;
    factoryToDepot += full.factoryToDepot;
    marketReturns += full.marketReturns;
    depotReceived += full.depotReceived;
    totalReceived += m.receivedSum;
    sales += full.sales;
    damageExpiry += full.damageExpiry;
    depotTransfer += full.depotTransfer;
    sample += full.sample;
    totalDeduction += m.deductionSum;
    netStock += m.totalNet;
    softwareStock += full.softwareStock;
    diff += m.diff;
    physical += full.physical;
    physicalDamageExpiry += full.physicalDamageExpiry;
    physicalOthers += full.physicalOthers;
    physicalTotal += m.physicalSum;
    physicalDiff += m.physicalDiff;
  }

  return {
    monthKey,
    depot,
    date: stored.date || defaultDateForMonth(monthKey),
    totalProducts: DEPOT_STOCK_PRODUCTS.length,
    filledProducts,
    totalValueTpVat,
    openingStock,
    factoryToDepot,
    marketReturns,
    depotReceived,
    totalReceived,
    sales,
    damageExpiry,
    depotTransfer,
    sample,
    totalDeduction,
    netStock,
    softwareStock,
    diff,
    physical,
    physicalDamageExpiry,
    physicalOthers,
    physicalTotal,
    physicalDiff,
  };
}

function fmtCell(n: number): string {
  if (!Number.isFinite(n) || n === 0) return '';
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

function fmtTotal(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? n.toLocaleString('en-IN') : n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export function exportClosingStockPdf(
  monthKey = getDefaultClosingMonthKey(),
  depot = 'Rangpur'
): void {
  const stored = readClosingReport(monthKey, depot);
  const reportDate = stored.date || defaultDateForMonth(monthKey);
  const monthLabel = formatMonthLabel(monthKey);

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'legal',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const drawReportHeader = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text('Albion Rx Brand Division', pageWidth / 2, 10, { align: 'center' });
    doc.setFontSize(10.5);
    doc.text(`Closing Depot Stock Report (Month of ${monthLabel})`, pageWidth / 2, 15, { align: 'center' });
    doc.setFontSize(9.5);
    doc.text(`Depot: ${depot}`, pageWidth / 2, 19.5, { align: 'center' });
    doc.setFontSize(8.5);
    doc.text(`Date : ${reportDate}`, pageWidth - 6, 19.5, { align: 'right' });
  };

  const sum: DepotStockRowValues & { totalNet: number; diff: number; physicalDiff: number } = {
    ...EMPTY_STOCK_ROW_VALUES,
    totalNet: 0,
    diff: 0,
    physicalDiff: 0,
  };

  const productPricesForPdf = readStoredProductPrices();
  const manualValueSetForPdf = new Set(stored.manualValueTpVatSl || []);
  const bodyRows = DEPOT_STOCK_PRODUCTS.map((product) => {
    const values: DepotStockRowValues = { ...EMPTY_STOCK_ROW_VALUES, ...(stored.rows[String(product.sl)] || {}) };
    const m = computeRowMetrics(values);
    const effectiveUnitRate = computeEffectiveUnitTpVat(
      product.sl,
      values,
      productPricesForPdf,
      manualValueSetForPdf.has(String(product.sl))
    );
    const effectiveValue = computeEffectiveValueTpVat(
      product.sl,
      values,
      productPricesForPdf,
      manualValueSetForPdf.has(String(product.sl))
    );
    const displayValueTpVat =
      values.softwareStock !== 0 ? effectiveValue : effectiveUnitRate;
    sum.valueTpVat += effectiveValue;
    sum.openingStock += values.openingStock;
    sum.factoryToDepot += values.factoryToDepot;
    sum.marketReturns += values.marketReturns;
    sum.depotReceived += values.depotReceived;
    sum.sales += values.sales;
    sum.damageExpiry += values.damageExpiry;
    sum.depotTransfer += values.depotTransfer;
    sum.sample += values.sample;
    sum.softwareStock += values.softwareStock;
    sum.physical += values.physical;
    sum.physicalDamageExpiry += values.physicalDamageExpiry;
    sum.physicalOthers += values.physicalOthers;
    sum.totalNet += m.totalNet;
    sum.diff += m.diff;
    sum.physicalDiff += m.physicalDiff;

    return [
      String(product.sl),
      product.name,
      product.code,
      product.packSize,
      fmtCell(displayValueTpVat),
      fmtCell(values.openingStock),
      fmtCell(values.factoryToDepot),
      fmtCell(values.marketReturns),
      fmtCell(values.depotReceived),
      fmtCell(values.sales),
      fmtCell(values.damageExpiry),
      fmtCell(values.depotTransfer),
      fmtCell(values.sample),
      fmtTotal(m.totalNet),
      fmtCell(values.softwareStock),
      fmtTotal(m.diff),
      fmtCell(values.physical),
      fmtCell(values.physicalDamageExpiry),
      fmtCell(values.physicalOthers),
      fmtTotal(m.physicalDiff),
    ];
  });

  const footRow = [
    { content: 'Grand Total', colSpan: 4, styles: { halign: 'center' as const, fontStyle: 'bold' as const } },
    sum.valueTpVat ? fmtTotal(sum.valueTpVat) : '',
    fmtTotal(sum.openingStock),
    fmtTotal(sum.factoryToDepot),
    fmtTotal(sum.marketReturns),
    fmtTotal(sum.depotReceived),
    fmtTotal(sum.sales),
    fmtTotal(sum.damageExpiry),
    fmtTotal(sum.depotTransfer),
    fmtTotal(sum.sample),
    fmtTotal(sum.totalNet),
    fmtTotal(sum.softwareStock),
    fmtTotal(sum.diff),
    fmtTotal(sum.physical),
    fmtTotal(sum.physicalDamageExpiry),
    fmtTotal(sum.physicalOthers),
    fmtTotal(sum.physicalDiff),
  ];

  autoTable(doc, {
    startY: 22,
    margin: { top: 22, left: 6, right: 6, bottom: 10 },
    theme: 'grid',
    showHead: 'everyPage',
    showFoot: 'lastPage',
    didDrawPage: drawReportHeader,
    styles: {
      font: 'helvetica',
      fontSize: 6.4,
      cellPadding: 0.9,
      lineColor: [30, 41, 59],
      lineWidth: 0.15,
      textColor: [15, 23, 42],
      halign: 'center',
      valign: 'middle',
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 6.3,
      lineColor: [30, 41, 59],
      lineWidth: 0.2,
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 6.5,
      lineColor: [30, 41, 59],
      lineWidth: 0.25,
    },
    head: [
      [
        { content: 'SL', rowSpan: 2 },
        { content: 'Product Name', rowSpan: 2 },
        { content: 'Product\nCode', rowSpan: 2 },
        { content: 'Pack\nSize', rowSpan: 2 },
        { content: 'Value\n(TP+\nVAT)', rowSpan: 2 },
        { content: 'Total Received', colSpan: 4, styles: { fillColor: [255, 192, 0] } },
        { content: 'Stock deduction', colSpan: 4, styles: { fillColor: [146, 208, 80] } },
        { content: 'Total\n(Received-\ndeduction)', rowSpan: 2 },
        { content: 'Software\nStock', rowSpan: 2 },
        { content: 'Difference', rowSpan: 2, styles: { fillColor: [220, 38, 38], textColor: [255, 255, 255] } },
        { content: 'Total Physical Stock', colSpan: 3, styles: { fillColor: [255, 255, 0] } },
        { content: 'Physical\nStock\nDifference', rowSpan: 2, styles: { fillColor: [220, 38, 38], textColor: [255, 255, 255] } },
      ],
      [
        'Opening\nStock',
        'Factory\nTo Depot',
        'Market\nReturns',
        'Depot\nReceived',
        'Sales',
        'Damage\n& Date\nExpiry',
        'Depot\nTransfer',
        'Sample',
        'Physical',
        'Damage\n/ Expiry',
        'Others',
      ],
    ],
    body: bodyRows,
    foot: [footRow],
    columnStyles: {
      0: { cellWidth: 7 },
      1: { cellWidth: 50, halign: 'left' },
      2: { cellWidth: 16 },
      3: { cellWidth: 13 },
      4: { cellWidth: 15 },
      13: { fontStyle: 'bold', fillColor: [248, 250, 252] },
      15: { fontStyle: 'bold', fillColor: [254, 242, 242], textColor: [185, 28, 28] },
      19: { fontStyle: 'bold', fillColor: [254, 242, 242], textColor: [185, 28, 28] },
    },
    didParseCell(data) {
      if (data.section === 'foot') {
        if (data.column.index === 15 || data.column.index === 19) {
          data.cell.styles.fillColor = [254, 226, 226];
          data.cell.styles.textColor = [185, 28, 28];
        }
      }
    },
  });

  const docAny = doc as unknown as { lastAutoTable?: { finalY: number } };
  let finalY = (docAny.lastAutoTable?.finalY ?? 180) + 6;
  const pageHeight = doc.internal.pageSize.getHeight();
  if (finalY + 28 > pageHeight) {
    doc.addPage();
    drawReportHeader();
    finalY = 26;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Attachment.', 8, finalY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  const notes = [
    '* Factory to Depot Products Received Challan (Troyee & Biz motion Software)',
    '* All Products Returns Summary',
    '* Depot To Depot Products Transfer & Receiving Challan (Software)',
    '* Products Wise Sales Summary (Software)',
    '* Damage & Date Expiry All Document',
    '* All Signatures, Dates & Seals Must Be Ensured.',
  ];
  notes.forEach((line, idx) => {
    doc.text(line, 8, finalY + 4 + idx * 3.6);
  });

  const sigs = readClosingSignatures();
  const sigDates = readClosingSignatureDates();
  // Position the 3 signatures vertically centered right beside the Attachment notes
  const sigY = finalY + 19;
  const sigAreaCenter = (118 + (pageWidth - 8)) / 2;
  const sigSlots: Array<{ role: SignatureRole; x: number; label: string }> = [
    { role: 'preparedBy', x: sigAreaCenter - 58, label: SIGNATURE_ROLE_LABELS.preparedBy },
    { role: 'checkedBy', x: sigAreaCenter, label: SIGNATURE_ROLE_LABELS.checkedBy },
    { role: 'rsmAsm', x: sigAreaCenter + 58, label: SIGNATURE_ROLE_LABELS.rsmAsm },
  ];
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.25);
  for (const slot of sigSlots) {
    const dataUrl = sigs[slot.role];
    const dateStr = sigDates[slot.role] || reportDate;
    if (dataUrl) {
      try {
        const fmt = dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
        doc.addImage(dataUrl, fmt, slot.x - 20, sigY - 16.5, 22, 11.2);
      } catch {
        // Ignore invalid signature image data
      }
      const handwrittenDateImg = renderHandwrittenDateDataUrl(slot.role, dateStr);
      if (handwrittenDateImg) {
        try {
          doc.addImage(handwrittenDateImg, 'PNG', slot.x + 1.2, sigY - 11.5, 19, 6);
        } catch {
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(7);
          doc.text(dateStr, slot.x + 1.5, sigY - 7, { align: 'left' });
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8);
        }
      }
    }
    doc.line(slot.x - 23, sigY - 3.6, slot.x + 23, sigY - 3.6);
    doc.text(slot.label, slot.x, sigY, { align: 'center' });
  }

  doc.save(`closing-depot-stock-${depot.toLowerCase()}-${monthKey}.pdf`);
}

const STOCK_COL_WIDTHS = [
  34,  // SL
  195, // Product Name
  68,  // Product Code
  56,  // Pack Size
  66,  // Value (TP+VAT)
  58,  // Opening Stock
  62,  // Factory To Depot
  58,  // Market Returns
  62,  // Depot Received
  54,  // Sales
  66,  // Damage & Date Expiry
  60,  // Depot Transfer
  54,  // Sample
  82,  // Total (Received-deduction)
  66,  // Software Stock
  68,  // Difference
  58,  // Physical
  62,  // Damage / Expiry
  54,  // Others
  74,  // Physical Stock Difference
] as const;

const STOCK_TABLE_MIN_WIDTH = STOCK_COL_WIDTHS.reduce((a, b) => a + b, 0);

const StockColGroup: React.FC = () => (
  <colgroup>
    {STOCK_COL_WIDTHS.map((w, idx) => (
      <col key={idx} style={{ width: `${w}px` }} />
    ))}
  </colgroup>
);

const STOCK_FIELD_LABELS: Record<EditableStockField, string> = {
  valueTpVat: 'Value (TP+VAT)',
  openingStock: 'Opening Stock',
  factoryToDepot: 'Factory To Depot',
  marketReturns: 'Market Returns',
  depotReceived: 'Depot Received',
  sales: 'Sales',
  damageExpiry: 'Damage & Date Expiry',
  depotTransfer: 'Depot Transfer',
  sample: 'Sample',
  softwareStock: 'Software Stock',
  physical: 'Physical',
  physicalDamageExpiry: 'Damage / Expiry (Physical)',
  physicalOthers: 'Others (Physical)',
};

interface HeaderEditButtonProps {
  field: EditableStockField;
  activeEditField?: EditableStockField | null;
  onEditColumn?: (field: EditableStockField) => void;
}

const HeaderEditButton: React.FC<HeaderEditButtonProps> = ({
  field,
  activeEditField,
  onEditColumn,
}) => {
  if (!onEditColumn) return null;
  const isActive = activeEditField === field;
  const label = STOCK_FIELD_LABELS[field];
  return (
    <button
      type="button"
      onClick={() => onEditColumn(field)}
      title={`Edit ${label}`}
      aria-label={`Edit ${label}`}
      className={`no-print mt-1 inline-flex h-[22px] w-[22px] items-center justify-center rounded-full border shadow-xs transition-all cursor-pointer ${
        isActive
          ? 'border-blue-800 bg-blue-700 text-white ring-2 ring-blue-300'
          : 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700 hover:scale-105'
      }`}
    >
      <Pencil className="h-3 w-3" />
    </button>
  );
};

interface StockTableHeadRowsProps {
  activeEditField?: EditableStockField | null;
  onEditColumn?: (field: EditableStockField) => void;
}

const StockTableHeadRows: React.FC<StockTableHeadRowsProps> = ({
  activeEditField = null,
  onEditColumn,
}) => (
  <>
    {/* Group header row */}
    <tr className="h-[28px] text-black font-bold">
      <th
        rowSpan={2}
        className="sticky left-0 z-20 bg-white border-b border-r border-slate-800 px-1 py-1.5 text-center align-middle"
      >
        SL
      </th>
      <th
        rowSpan={2}
        className="sticky left-[34px] z-20 bg-white border-b border-r border-slate-800 px-2 py-1.5 text-center align-middle"
      >
        Product Name
      </th>
      <th
        rowSpan={2}
        className="bg-white border-b border-r border-slate-800 px-1 py-1.5 text-center align-middle"
      >
        Product
        <br />
        Code
      </th>
      <th
        rowSpan={2}
        className="bg-white border-b border-r border-slate-800 px-1 py-1.5 text-center align-middle"
      >
        Pack
        <br />
        Size
      </th>
      <th
        rowSpan={2}
        className={`border-b border-r border-slate-800 px-1 py-1.5 text-center align-middle ${
          activeEditField === 'valueTpVat' ? 'bg-sky-50' : 'bg-white'
        }`}
      >
        <div className="flex flex-col items-center justify-center leading-tight">
          <span>
            Value
            <br />
            (TP+
            <br />
            VAT)
          </span>
          <HeaderEditButton field="valueTpVat" activeEditField={activeEditField} onEditColumn={onEditColumn} />
        </div>
      </th>
      <th
        colSpan={4}
        className="h-[28px] bg-[#FFC000] border-b border-r border-slate-800 px-2 py-0 text-center align-middle whitespace-nowrap"
      >
        Total Received
      </th>
      <th
        colSpan={4}
        className="h-[28px] bg-[#92D050] border-b border-r border-slate-800 px-2 py-0 text-center align-middle whitespace-nowrap"
      >
        Stock deduction
      </th>
      <th
        rowSpan={2}
        className="bg-white border-b border-r border-slate-800 px-1 py-1.5 text-center align-middle"
      >
        Total
        <br />
        (Received-
        <br />
        deduction)
      </th>
      <th
        rowSpan={2}
        className={`border-b border-r border-slate-800 px-1 py-1.5 text-center align-middle ${
          activeEditField === 'softwareStock' ? 'bg-sky-50' : 'bg-white'
        }`}
      >
        <div className="flex flex-col items-center justify-center leading-tight">
          <span>
            Software
            <br />
            Stock
          </span>
          <HeaderEditButton field="softwareStock" activeEditField={activeEditField} onEditColumn={onEditColumn} />
        </div>
      </th>
      <th
        rowSpan={2}
        className="bg-red-600 text-white border-b border-r border-slate-800 px-1 py-1.5 text-center align-middle"
      >
        Difference
      </th>
      <th
        colSpan={3}
        className="sticky right-[74px] z-20 h-[28px] bg-[#FFFF00] border-b border-l border-r border-slate-800 px-2 py-0 text-center align-middle whitespace-nowrap shadow-[-2px_0_4px_rgba(15,23,42,0.08)]"
      >
        Total Physical Stock
      </th>
      <th
        rowSpan={2}
        className="sticky right-0 z-20 bg-red-600 text-white border-b border-slate-800 px-1 py-1.5 text-center align-middle"
      >
        Physical
        <br />
        Stock
        <br />
        Difference
      </th>
    </tr>
    {/* Sub-header row */}
    <tr className="text-black font-bold text-[10px]">
      <th
        className={`border-b border-r border-slate-800 px-1 py-1 text-center align-middle ${
          activeEditField === 'openingStock' ? 'bg-sky-50' : 'bg-white'
        }`}
      >
        <div className="flex flex-col items-center justify-center leading-tight">
          <span>
            Opening
            <br />
            Stock
          </span>
          <HeaderEditButton field="openingStock" activeEditField={activeEditField} onEditColumn={onEditColumn} />
        </div>
      </th>
      <th
        className={`border-b border-r border-slate-800 px-1 py-1 text-center align-middle ${
          activeEditField === 'factoryToDepot' ? 'bg-sky-50' : 'bg-white'
        }`}
      >
        <div className="flex flex-col items-center justify-center leading-tight">
          <span>
            Factory
            <br />
            To Depot
          </span>
          <HeaderEditButton field="factoryToDepot" activeEditField={activeEditField} onEditColumn={onEditColumn} />
        </div>
      </th>
      <th
        className={`border-b border-r border-slate-800 px-1 py-1 text-center align-middle ${
          activeEditField === 'marketReturns' ? 'bg-sky-50' : 'bg-white'
        }`}
      >
        <div className="flex flex-col items-center justify-center leading-tight">
          <span>
            Market
            <br />
            Returns
          </span>
          <HeaderEditButton field="marketReturns" activeEditField={activeEditField} onEditColumn={onEditColumn} />
        </div>
      </th>
      <th
        className={`border-b border-r border-slate-800 px-1 py-1 text-center align-middle ${
          activeEditField === 'depotReceived' ? 'bg-sky-50' : 'bg-white'
        }`}
      >
        <div className="flex flex-col items-center justify-center leading-tight">
          <span>
            Depot
            <br />
            Received
          </span>
          <HeaderEditButton field="depotReceived" activeEditField={activeEditField} onEditColumn={onEditColumn} />
        </div>
      </th>
      <th
        className={`border-b border-r border-slate-800 px-1 py-1 text-center align-middle ${
          activeEditField === 'sales' ? 'bg-sky-50' : 'bg-white'
        }`}
      >
        <div className="flex flex-col items-center justify-center leading-tight">
          <span>Sales</span>
          <HeaderEditButton field="sales" activeEditField={activeEditField} onEditColumn={onEditColumn} />
        </div>
      </th>
      <th
        className={`border-b border-r border-slate-800 px-1 py-1 text-center align-middle ${
          activeEditField === 'damageExpiry' ? 'bg-sky-50' : 'bg-white'
        }`}
      >
        <div className="flex flex-col items-center justify-center leading-tight">
          <span>
            Damage
            <br />
            &amp; Date
            <br />
            Expiry
          </span>
          <HeaderEditButton field="damageExpiry" activeEditField={activeEditField} onEditColumn={onEditColumn} />
        </div>
      </th>
      <th
        className={`border-b border-r border-slate-800 px-1 py-1 text-center align-middle ${
          activeEditField === 'depotTransfer' ? 'bg-sky-50' : 'bg-white'
        }`}
      >
        <div className="flex flex-col items-center justify-center leading-tight">
          <span>
            Depot
            <br />
            Transfer
          </span>
          <HeaderEditButton field="depotTransfer" activeEditField={activeEditField} onEditColumn={onEditColumn} />
        </div>
      </th>
      <th
        className={`border-b border-r border-slate-800 px-1 py-1 text-center align-middle ${
          activeEditField === 'sample' ? 'bg-sky-50' : 'bg-white'
        }`}
      >
        <div className="flex flex-col items-center justify-center leading-tight">
          <span>Sample</span>
          <HeaderEditButton field="sample" activeEditField={activeEditField} onEditColumn={onEditColumn} />
        </div>
      </th>
      <th
        className={`sticky right-[190px] z-20 border-b border-l border-r border-slate-800 px-1 py-1 text-center align-middle shadow-[-2px_0_4px_rgba(15,23,42,0.08)] ${
          activeEditField === 'physical' ? 'bg-sky-50' : 'bg-white'
        }`}
      >
        <div className="flex flex-col items-center justify-center leading-tight">
          <span>Physical</span>
          <HeaderEditButton field="physical" activeEditField={activeEditField} onEditColumn={onEditColumn} />
        </div>
      </th>
      <th
        className={`sticky right-[128px] z-20 border-b border-r border-slate-800 px-1 py-1 text-center align-middle ${
          activeEditField === 'physicalDamageExpiry' ? 'bg-sky-50' : 'bg-white'
        }`}
      >
        <div className="flex flex-col items-center justify-center leading-tight">
          <span>
            Damage
            <br />
            / Expiry
          </span>
          <HeaderEditButton field="physicalDamageExpiry" activeEditField={activeEditField} onEditColumn={onEditColumn} />
        </div>
      </th>
      <th
        className={`sticky right-[74px] z-20 border-b border-r border-slate-800 px-1 py-1 text-center align-middle ${
          activeEditField === 'physicalOthers' ? 'bg-sky-50' : 'bg-white'
        }`}
      >
        <div className="flex flex-col items-center justify-center leading-tight">
          <span>Others</span>
          <HeaderEditButton field="physicalOthers" activeEditField={activeEditField} onEditColumn={onEditColumn} />
        </div>
      </th>
    </tr>
  </>
);

const READONLY_CELL_BASE =
  'border-b border-r border-slate-700 px-1 py-1 text-center font-mono-num text-[11px] text-black select-text';

const EDITABLE_STOCK_FIELDS: EditableStockField[] = [
  'valueTpVat',
  'openingStock',
  'factoryToDepot',
  'marketReturns',
  'depotReceived',
  'sales',
  'damageExpiry',
  'depotTransfer',
  'sample',
  'softwareStock',
  'physical',
  'physicalDamageExpiry',
  'physicalOthers',
];

type GrandTotalsData = DepotStockRowValues & {
  totalNet: number;
  diff: number;
  physicalDiff: number;
};

const StockGrandTotalRow: React.FC<{ grandTotals: GrandTotalsData }> = ({ grandTotals }) => (
  <tr className="bg-slate-100 font-bold text-black">
    <td
      colSpan={4}
      className="sticky left-0 z-20 bg-slate-100 border-t-2 border-r border-slate-800 px-2 py-1.5 text-center"
    >
      Grand Total
    </td>
    <td className="bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
      {grandTotals.valueTpVat ? fmtTotal(grandTotals.valueTpVat) : ''}
    </td>
    <td className="bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
      {fmtTotal(grandTotals.openingStock)}
    </td>
    <td className="bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
      {fmtTotal(grandTotals.factoryToDepot)}
    </td>
    <td className="bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
      {fmtTotal(grandTotals.marketReturns)}
    </td>
    <td className="bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
      {fmtTotal(grandTotals.depotReceived)}
    </td>
    <td className="bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
      {fmtTotal(grandTotals.sales)}
    </td>
    <td className="bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
      {fmtTotal(grandTotals.damageExpiry)}
    </td>
    <td className="bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
      {fmtTotal(grandTotals.depotTransfer)}
    </td>
    <td className="bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
      {fmtTotal(grandTotals.sample)}
    </td>
    <td className="bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
      {fmtTotal(grandTotals.totalNet)}
    </td>
    <td className="bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
      {fmtTotal(grandTotals.softwareStock)}
    </td>
    <td
      className={`bg-red-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num font-bold ${
        grandTotals.diff !== 0 ? 'text-red-600' : 'text-red-700'
      }`}
    >
      {fmtTotal(grandTotals.diff)}
    </td>
    <td className="sticky right-[190px] z-20 w-[58px] min-w-[58px] max-w-[58px] bg-slate-100 border-t-2 border-l border-r border-t-slate-800 border-l-slate-800 border-r-slate-800 px-1 py-1.5 text-center font-mono-num shadow-[-2px_0_4px_rgba(15,23,42,0.08)]">
      {fmtTotal(grandTotals.physical)}
    </td>
    <td className="sticky right-[128px] z-20 w-[62px] min-w-[62px] max-w-[62px] bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
      {fmtTotal(grandTotals.physicalDamageExpiry)}
    </td>
    <td className="sticky right-[74px] z-20 w-[54px] min-w-[54px] max-w-[54px] bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
      {fmtTotal(grandTotals.physicalOthers)}
    </td>
    <td
      className={`sticky right-0 z-20 w-[74px] min-w-[74px] max-w-[74px] bg-red-100 border-t-2 border-slate-800 px-1 py-1.5 text-center font-mono-num font-bold ${
        grandTotals.physicalDiff !== 0 ? 'text-red-600' : 'text-red-700'
      }`}
    >
      {fmtTotal(grandTotals.physicalDiff)}
    </td>
  </tr>
);

export const ClosingDepotStockReport: React.FC<ClosingDepotStockReportProps> = ({
  adjResetNonce = 0,
  onSheetPrefsChange,
  defaultMonthKey,
  defaultDepot = 'Rangpur',
  monthKey: controlledMonthKey,
  onChangeMonthKey,
  dataVersion = 0,
  onRequireAdminReset,
}) => {
  const [internalMonthKey, setInternalMonthKey] = useState<string>(
    defaultMonthKey || getDefaultClosingMonthKey()
  );
  const monthKey = controlledMonthKey || internalMonthKey;
  const setMonthKey = (next: string) => {
    if (onChangeMonthKey) {
      onChangeMonthKey(next);
    } else {
      setInternalMonthKey(next);
    }
  };
  const depot = defaultDepot;
  const [report, setReport] = useState<StoredClosingReport>(() =>
    readClosingReport(monthKey, defaultDepot)
  );
  const [productPrices, setProductPrices] = useState<Record<string, ProductPriceEntry>>(() =>
    readStoredProductPrices()
  );
  const [signatures, setSignatures] = useState<SignatureMap>(() => readClosingSignatures());
  const [sigDates, setSigDates] = useState<SignatureDateMap>(() => readClosingSignatureDates());
  const [activeSigRole, setActiveSigRole] = useState<SignatureRole | null>(null);
  const [activeEditField, setActiveEditField] = useState<EditableStockField | null>(null);
  const [bizMotionTarget, setBizMotionTarget] = useState<BizMotionTargetField | null>(null);
  const [isEditUnlocked, setIsEditUnlocked] = useState(false);
  const [editingCell, setEditingCell] = useState<{ sl: number; field: EditableStockField } | null>(null);
  const [editingValue, setEditingValue] = useState<string>('');
  const skipBlurCommitRef = useRef(false);
  const [isEditingDate, setIsEditingDate] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const columnFileInputRef = useRef<HTMLInputElement | null>(null);
  const headerScrollRef = useRef<HTMLDivElement | null>(null);
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);
  const footerScrollRef = useRef<HTMLDivElement | null>(null);
  const syncingScrollRef = useRef<'header' | 'body' | 'footer' | null>(null);

  const syncHorizontalScroll = (source: 'header' | 'body' | 'footer') => {
    if (syncingScrollRef.current && syncingScrollRef.current !== source) return;
    const refs = {
      header: headerScrollRef.current,
      body: bodyScrollRef.current,
      footer: footerScrollRef.current,
    };
    const sourceEl = refs[source];
    if (!sourceEl) return;
    syncingScrollRef.current = source;
    const nextLeft = sourceEl.scrollLeft;
    if (source !== 'header' && refs.header) refs.header.scrollLeft = nextLeft;
    if (source !== 'body' && refs.body) refs.body.scrollLeft = nextLeft;
    if (source !== 'footer' && refs.footer) refs.footer.scrollLeft = nextLeft;
    requestAnimationFrame(() => {
      syncingScrollRef.current = null;
    });
  };

  const handleHeaderScroll = () => syncHorizontalScroll('header');
  const handleBodyScroll = () => syncHorizontalScroll('body');
  const handleFooterScroll = () => syncHorizontalScroll('footer');

  useEffect(() => {
    syncMpoReturnsIntoClosingStock(monthKey, depot);
    setReport(readClosingReport(monthKey, depot));
    setSignatures(readClosingSignatures());
    setSigDates(readClosingSignatureDates());
  }, [monthKey, depot, adjResetNonce, dataVersion]);

  useEffect(() => {
    const handleStockUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ monthKey?: string; depot?: string }>).detail;
      if (!detail || (detail.monthKey === monthKey && (!detail.depot || detail.depot === depot))) {
        setReport(readClosingReport(monthKey, depot));
      }
    };
    const handleMpoReturnsUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ months?: string[] }>).detail;
      if (!detail?.months || detail.months.includes(monthKey)) {
        syncMpoReturnsIntoClosingStock(monthKey, depot);
        setReport(readClosingReport(monthKey, depot));
      }
    };
    const handlePriceUpdate = () => {
      setProductPrices(readStoredProductPrices());
    };
    window.addEventListener('rangpur-depot-stock-updated', handleStockUpdate);
    window.addEventListener(MPO_RETURNS_UPDATED_EVENT, handleMpoReturnsUpdate);
    window.addEventListener(PRODUCT_PRICES_UPDATED_EVENT, handlePriceUpdate);
    return () => {
      window.removeEventListener('rangpur-depot-stock-updated', handleStockUpdate);
      window.removeEventListener(MPO_RETURNS_UPDATED_EVENT, handleMpoReturnsUpdate);
      window.removeEventListener(PRODUCT_PRICES_UPDATED_EVENT, handlePriceUpdate);
    };
  }, [monthKey, depot]);

  const requireAdminEdit = (title: string, description: string, action: () => void) => {
    if (isEditUnlocked) {
      action();
      return;
    }
    if (!onRequireAdminReset) {
      setUploadStatus({
        kind: 'err',
        text: 'Admin password verification is required before editing Closing Stock Monthly.',
      });
      return;
    }
    void onRequireAdminReset(title, description, async () => {
      setIsEditUnlocked(true);
      action();
    });
  };

  const handleSaveSignature = (
    role: SignatureRole,
    dataUrl: string | undefined,
    dateText: string
  ) => {
    if (!isEditUnlocked) return;
    if (dataUrl) {
      const nextSigs: SignatureMap = { ...signatures, [role]: dataUrl };
      setSignatures(nextSigs);
      writeClosingSignatures(nextSigs);
    }
    const nextDates: SignatureDateMap = { ...sigDates, [role]: dateText.trim() };
    setSigDates(nextDates);
    writeClosingSignatureDates(nextDates);
    onSheetPrefsChange?.();
    setActiveSigRole(null);
    emitActivitySms('update', 'Signature Updated', `${SIGNATURE_ROLE_LABELS[role]} signature saved.`);
  };

  const handleRemoveSignature = (role: SignatureRole) => {
    if (!isEditUnlocked) return;
    const next: SignatureMap = { ...signatures };
    delete next[role];
    setSignatures(next);
    writeClosingSignatures(next);
    const nextDates: SignatureDateMap = { ...sigDates };
    delete nextDates[role];
    setSigDates(nextDates);
    writeClosingSignatureDates(nextDates);
    onSheetPrefsChange?.();
    setActiveSigRole(null);
    emitActivitySms('delete', 'Signature Deleted', `${SIGNATURE_ROLE_LABELS[role]} signature removed.`);
  };

  const updateDate = (nextDate: string) => {
    if (!isEditUnlocked) return;
    const next: StoredClosingReport = {
      ...report,
      date: nextDate,
    };
    setReport(next);
    writeClosingReport(monthKey, depot, next);
    onSheetPrefsChange?.();
  };

  const manualValueSet = useMemo(
    () => new Set(report.manualValueTpVatSl || []),
    [report.manualValueTpVatSl]
  );

  const startCellEdit = (sl: number, field: EditableStockField, currentVal: number) => {
    requireAdminEdit(
      'Unlock Closing Stock Monthly',
      `Enter Admin password to edit Closing Stock Monthly (${formatMonthLabel(monthKey)} · ${depot} Depot).`,
      () => {
        skipBlurCommitRef.current = false;
        setEditingCell({ sl, field });
        setEditingValue(currentVal === 0 ? '' : String(currentVal));
      }
    );
  };

  const cancelCellEdit = () => {
    setEditingCell(null);
    setEditingValue('');
  };

  const commitCellEdit = (
    sl: number,
    field: EditableStockField,
    rawValue: string,
    moveDir?: 'down' | 'next' | 'prev'
  ) => {
    if (!isEditUnlocked) {
      cancelCellEdit();
      return;
    }
    const slKey = String(sl);
    const trimmed = rawValue.replace(/,/g, '').trim();
    const parsed = trimmed === '' ? 0 : Number(trimmed);
    const safeNum = Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;

    const currentRow = report.rows[slKey] || {};
    const nextRows: Record<string, Partial<DepotStockRowValues>> = {
      ...report.rows,
      [slKey]: normalizeRowValues({
        ...currentRow,
        [field]: safeNum,
      }),
    };

    let nextManualSl = report.manualValueTpVatSl ? [...report.manualValueTpVatSl] : [];
    if (field === 'valueTpVat') {
      if (trimmed === '') {
        nextManualSl = nextManualSl.filter((x) => x !== slKey);
      } else if (!nextManualSl.includes(slKey)) {
        nextManualSl.push(slKey);
      }
    }

    const nextReport: StoredClosingReport = {
      date: report.date || defaultDateForMonth(monthKey),
      rows: nextRows,
      manualValueTpVatSl: nextManualSl.length > 0 ? nextManualSl : undefined,
    };

    setReport(nextReport);
    writeClosingReport(monthKey, depot, nextReport);
    onSheetPrefsChange?.();
    if (field === 'marketReturns') {
      markMpoReturnSnapshotAsSynced(monthKey, depot);
    }
    window.dispatchEvent(
      new CustomEvent('rangpur-depot-stock-updated', { detail: { monthKey, depot } })
    );

    if (!moveDir) {
      setEditingCell(null);
      setEditingValue('');
      return;
    }

    const prodIdx = DEPOT_STOCK_PRODUCTS.findIndex((p) => p.sl === sl);
    const fieldIdx = EDITABLE_STOCK_FIELDS.indexOf(field);
    let nextSl = sl;
    let nextField: EditableStockField = field;
    if (moveDir === 'down') {
      if (prodIdx >= 0 && prodIdx + 1 < DEPOT_STOCK_PRODUCTS.length) {
        nextSl = DEPOT_STOCK_PRODUCTS[prodIdx + 1].sl;
      } else {
        setEditingCell(null);
        setEditingValue('');
        return;
      }
    } else if (moveDir === 'next') {
      if (fieldIdx >= 0 && fieldIdx + 1 < EDITABLE_STOCK_FIELDS.length) {
        nextField = EDITABLE_STOCK_FIELDS[fieldIdx + 1];
      } else if (prodIdx >= 0 && prodIdx + 1 < DEPOT_STOCK_PRODUCTS.length) {
        nextSl = DEPOT_STOCK_PRODUCTS[prodIdx + 1].sl;
        nextField = EDITABLE_STOCK_FIELDS[0];
      } else {
        setEditingCell(null);
        setEditingValue('');
        return;
      }
    } else if (moveDir === 'prev') {
      if (fieldIdx > 0) {
        nextField = EDITABLE_STOCK_FIELDS[fieldIdx - 1];
      } else if (prodIdx > 0) {
        nextSl = DEPOT_STOCK_PRODUCTS[prodIdx - 1].sl;
        nextField = EDITABLE_STOCK_FIELDS[EDITABLE_STOCK_FIELDS.length - 1];
      } else {
        setEditingCell(null);
        setEditingValue('');
        return;
      }
    }

    const nextProdValues: DepotStockRowValues = {
      ...EMPTY_STOCK_ROW_VALUES,
      ...(nextRows[String(nextSl)] || {}),
    };
    const nextVal =
      nextField === 'valueTpVat'
        ? computeEffectiveUnitTpVat(
            nextSl,
            nextProdValues,
            productPrices,
            nextManualSl.includes(String(nextSl))
          )
        : nextProdValues[nextField];
    setEditingCell({ sl: nextSl, field: nextField });
    setEditingValue(nextVal === 0 ? '' : String(nextVal));
  };

  const renderEditableCell = (
    sl: number,
    field: EditableStockField,
    displayValue: number,
    extraClass: string,
    titleText?: string,
    editInitialValue?: number
  ) => {
    const isEditing = editingCell?.sl === sl && editingCell?.field === field;
    const label = STOCK_FIELD_LABELS[field];
    const formatted = fmtCell(displayValue);
    return (
      <td
        title={isEditing ? undefined : titleText || `Click to edit ${label}`}
        onClick={() => {
          if (!isEditing) {
            startCellEdit(sl, field, editInitialValue !== undefined ? editInitialValue : displayValue);
          }
        }}
        className={`${extraClass} ${
          isEditing
            ? 'p-0.5 bg-sky-100 ring-1 ring-inset ring-sky-600'
            : 'cursor-text hover:bg-sky-50/80 transition-colors print:bg-transparent'
        }`}
      >
        {isEditing ? (
          <input
            type="number"
            step="any"
            value={editingValue}
            autoFocus
            aria-label={`Edit ${label} for SL ${sl}`}
            onFocus={(e) => {
              skipBlurCommitRef.current = false;
              e.currentTarget.select();
            }}
            onChange={(e) => setEditingValue(e.target.value)}
            onBlur={() => {
              if (skipBlurCommitRef.current) {
                skipBlurCommitRef.current = false;
                return;
              }
              commitCellEdit(sl, field, editingValue);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                skipBlurCommitRef.current = true;
                commitCellEdit(sl, field, editingValue, 'down');
              } else if (e.key === 'Tab') {
                e.preventDefault();
                skipBlurCommitRef.current = true;
                commitCellEdit(sl, field, editingValue, e.shiftKey ? 'prev' : 'next');
              } else if (e.key === 'Escape') {
                e.preventDefault();
                skipBlurCommitRef.current = true;
                cancelCellEdit();
              }
            }}
            className="w-full min-w-[44px] rounded-sm bg-white px-1 py-0.5 text-center font-mono-num text-[11px] font-semibold text-black outline-none"
          />
        ) : (
          <span className="block min-h-[16px] leading-[16px]">
            {formatted || <span className="no-print text-slate-300">-</span>}
          </span>
        )}
      </td>
    );
  };

  const computedRows = useMemo(() => {
    return DEPOT_STOCK_PRODUCTS.map((product) => {
      const partial = report.rows[String(product.sl)];
      const values: DepotStockRowValues = { ...EMPTY_STOCK_ROW_VALUES, ...(partial || {}) };
      const unitTpVat = Number(productPrices[String(product.sl)]?.tpVat) || 0;
      const isManualValue = manualValueSet.has(String(product.sl));
      const effectiveUnitTpVat = computeEffectiveUnitTpVat(
        product.sl,
        values,
        productPrices,
        isManualValue
      );
      const effectiveValueTpVat = computeEffectiveValueTpVat(
        product.sl,
        values,
        productPrices,
        isManualValue
      );
      const metrics = {
        ...computeRowMetrics(values),
        unitTpVat,
        effectiveUnitTpVat,
        effectiveValueTpVat,
        isManualValue,
      };
      return { product, values, metrics };
    });
  }, [report.rows, productPrices, manualValueSet]);

  const pagination = useTablePagination(computedRows, 20);


  const grandTotals = useMemo(() => {
    const sum: DepotStockRowValues & { totalNet: number; diff: number; physicalDiff: number } = {
      ...EMPTY_STOCK_ROW_VALUES,
      totalNet: 0,
      diff: 0,
      physicalDiff: 0,
    };
    for (const prod of DEPOT_STOCK_PRODUCTS) {
      const values: DepotStockRowValues = { ...EMPTY_STOCK_ROW_VALUES, ...(report.rows[String(prod.sl)] || {}) };
      const m = computeRowMetrics(values);
      sum.valueTpVat += computeEffectiveValueTpVat(
        prod.sl,
        values,
        productPrices,
        manualValueSet.has(String(prod.sl))
      );
      sum.openingStock += values.openingStock;
      sum.factoryToDepot += values.factoryToDepot;
      sum.marketReturns += values.marketReturns;
      sum.depotReceived += values.depotReceived;
      sum.sales += values.sales;
      sum.damageExpiry += values.damageExpiry;
      sum.depotTransfer += values.depotTransfer;
      sum.sample += values.sample;
      sum.softwareStock += values.softwareStock;
      sum.physical += values.physical;
      sum.physicalDamageExpiry += values.physicalDamageExpiry;
      sum.physicalOthers += values.physicalOthers;
      sum.totalNet += m.totalNet;
      sum.diff += m.diff;
      sum.physicalDiff += m.physicalDiff;
    }
    sum.valueTpVat = Math.round(sum.valueTpVat * 100) / 100;
    return sum;
  }, [report.rows, productPrices, manualValueSet]);

  const handleExportPdf = () => {
    exportClosingStockPdf(monthKey, depot);
    emitActivitySms('export', 'PDF Exported', `Closing Stock Monthly (${formatMonthLabel(monthKey)}) exported.`);
  };

  const handlePrint = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      try {
        window.print();
        return;
      } catch {
        // Fallback to print-ready PDF if print dialog is blocked
      }
    }
    exportClosingStockPdf(monthKey, depot);
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isEditUnlocked) return;
    setIsUploading(true);
    setUploadStatus(null);
    try {
      const res = await parseStockUploadFile(file);
      if (res.matchedCount === 0) {
        setUploadStatus({
          kind: 'err',
          text: 'ফাইলে মিল থাকা কোনো product পাওয়া যায়নি। (SN, Product, Product Code, Pack Size, Opening stock, Factory to depot, Sales ফরম্যাট দিন।)',
        });
      } else {
        const next = applyClosingStockUpload(monthKey, depot, res.updates);
        setReport(next);
        onSheetPrefsChange?.();
        const extra =
          res.unmatchedNames.length > 0
            ? ` · ${res.unmatchedNames.length} skipped`
            : '';
        setUploadStatus({
          kind: 'ok',
          text: `${res.matchedCount} product updated${extra}`,
        });
        emitActivitySms(
          'upload',
          'Stock Uploaded',
          `${res.matchedCount} products added (${formatMonthLabel(monthKey)})${extra}.`
        );
      }
    } catch (err) {
      setUploadStatus({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Upload failed.',
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleColumnUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeEditField || !isEditUnlocked) return;
    const field = activeEditField;
    const label = STOCK_FIELD_LABELS[field];
    setIsUploading(true);
    setUploadStatus(null);
    try {
      const res = await parseStockUploadFile(file, { targetField: field });
      if (res.matchedCount === 0) {
        setUploadStatus({
          kind: 'err',
          text: `${label} আপডেটের জন্য ফাইলে মিল থাকা কোনো product/মান পাওয়া যায়নি।`,
        });
      } else {
        const next = applyClosingStockUpload(monthKey, depot, res.updates);
        setReport(next);
        onSheetPrefsChange?.();
        const extra =
          res.unmatchedNames.length > 0
            ? ` · ${res.unmatchedNames.length} skipped`
            : '';
        setUploadStatus({
          kind: 'ok',
          text: `${label}: ${res.matchedCount} product added (summed)${extra}`,
        });
        emitActivitySms(
          'upload',
          `${label} Uploaded`,
          `${res.matchedCount} products added (summed) in ${formatMonthLabel(monthKey)}${extra}.`
        );
        setActiveEditField(null);
      }
    } catch (err) {
      setUploadStatus({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Upload failed.',
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleApplyBizMotionStock = (
    updates: Record<string, StockUploadPatch>,
    mode: SoftwareStockApplyMode,
    matchedCount: number,
    unmatchedCount: number,
    summaryLabel: string
  ) => {
    if (!isEditUnlocked) return;
    const next = applyClosingStockUpload(monthKey, depot, updates, mode);
    setReport(next);
    onSheetPrefsChange?.();
    window.dispatchEvent(
      new CustomEvent('rangpur-depot-stock-updated', { detail: { monthKey, depot } })
    );
    const extra = unmatchedCount > 0 ? ` · ${unmatchedCount} skipped` : '';
    const verb = mode === 'replace' ? 'updated' : 'added (summed)';
    setUploadStatus({
      kind: 'ok',
      text: `${summaryLabel}: ${matchedCount} product ${verb}${extra}`,
    });
    emitActivitySms(
      'upload',
      'BizMotion Data Synced',
      `${summaryLabel}: ${matchedCount} products ${verb} (${formatMonthLabel(monthKey)})${extra}.`
    );
    setBizMotionTarget(null);
    setActiveEditField(null);
  };

  const activeColumnStats = useMemo(() => {
    if (!activeEditField) return { filledCount: 0, total: 0 };
    let filledCount = 0;
    let total = 0;
    for (const prod of DEPOT_STOCK_PRODUCTS) {
      const val = Number(report.rows[String(prod.sl)]?.[activeEditField] ?? 0);
      if (Number.isFinite(val) && val !== 0) {
        filledCount += 1;
        total += val;
      }
    }
    return { filledCount, total };
  }, [activeEditField, report.rows]);

  return (
    <div className="stock-print-sheet w-full flex-1 flex flex-col border-b border-slate-200 bg-white overflow-visible print:border-0 print:shadow-none print:rounded-none print:bg-white">
      {/* Frozen Top Card: Toolbar + Excel Report Header */}
      <div className="sticky top-[48px] z-30 print:static bg-white shadow-sm print:shadow-none print:rounded-none">
        {/* Toolbar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 bg-slate-50 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <input
              type="month"
              value={monthKey}
              onChange={(e) => {
                if (e.target.value) setMonthKey(e.target.value);
              }}
              aria-label="Closing stock report month"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-black focus:border-sky-600 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                if (isEditUnlocked) {
                  setIsEditUnlocked(false);
                  cancelCellEdit();
                  setIsEditingDate(false);
                  setActiveEditField(null);
                  setBizMotionTarget(null);
                  setActiveSigRole(null);
                } else {
                  requireAdminEdit(
                    'Unlock Closing Stock Monthly',
                    `Enter Admin password to enable editing in Closing Stock Monthly (${formatMonthLabel(monthKey)} · ${depot} Depot).`,
                    () => {}
                  );
                }
              }}
              title={
                isEditUnlocked
                  ? 'Editing unlocked — click to lock again'
                  : 'Admin password required to edit Closing Stock Monthly'
              }
              aria-label={isEditUnlocked ? 'Lock editing' : 'Unlock editing with Admin password'}
              className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                isEditUnlocked
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                  : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
              }`}
            >
              {isEditUnlocked ? (
                <>
                  <LockOpen className="h-3.5 w-3.5" />
                  <span>Unlocked</span>
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5" />
                  <span>Edit Lock</span>
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.tsv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
              onChange={handleUploadFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() =>
                requireAdminEdit(
                  'Unlock Closing Stock Monthly',
                  `Enter Admin password to import BizMotion stock into Closing Stock Monthly (${formatMonthLabel(monthKey)} · ${depot} Depot).`,
                  () => setBizMotionTarget('softwareStock')
                )
              }
              title="Import Rangpur Depot Available from BizMotion into Software Stock or Opening Stock"
              aria-label="Import BizMotion Stock"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-sky-600 bg-sky-50 px-2.5 text-xs font-semibold text-sky-700 hover:bg-sky-100 transition-colors cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>BizMotion</span>
            </button>
            <button
              type="button"
              disabled={isUploading}
              onClick={() =>
                requireAdminEdit(
                  'Unlock Closing Stock Monthly',
                  `Enter Admin password to upload Excel / CSV into Closing Stock Monthly (${formatMonthLabel(monthKey)} · ${depot} Depot).`,
                  () => fileInputRef.current?.click()
                )
              }
              title={isUploading ? 'Uploading...' : 'Upload Excel / CSV'}
              aria-label="Upload Excel or CSV"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-600 bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Upload className={`h-4 w-4 ${isUploading ? 'animate-pulse' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              title="Download PDF"
              aria-label="Download PDF"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 transition-colors cursor-pointer"
            >
              <Download className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handlePrint}
              title="Print"
              aria-label="Print"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-slate-800 text-white hover:bg-slate-900 transition-colors cursor-pointer"
            >
              <Printer className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (!onRequireAdminReset) return;
                void onRequireAdminReset(
                  'Reset Closing Stock Monthly',
                  `Enter Admin password to reset all Closing Stock Monthly data for ${formatMonthLabel(monthKey)} (${depot} Depot).`,
                  async () => {
                    const next = resetClosingReport(monthKey, depot);
                    setReport(next);
                    onSheetPrefsChange?.();
                    window.dispatchEvent(
                      new CustomEvent('rangpur-depot-stock-updated', { detail: { monthKey, depot } })
                    );
                    setUploadStatus({
                      kind: 'ok',
                      text: `Closing Stock Monthly (${formatMonthLabel(monthKey)}) has been reset.`,
                    });
                    emitActivitySms(
                      'delete',
                      'Closing Stock Reset',
                      `Closing Stock Monthly (${formatMonthLabel(monthKey)}) was reset by Admin.`
                    );
                  }
                );
              }}
              title="Reset Closing Stock Monthly (Admin Password Required)"
              aria-label="Reset Closing Stock Monthly"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {uploadStatus && (
          <div
            className={`no-print flex items-center justify-between gap-2 px-3.5 py-1.5 text-xs font-medium border-b ${
              uploadStatus.kind === 'ok'
                ? 'bg-emerald-50 text-black border-emerald-200'
                : 'bg-rose-50 text-black border-rose-200'
            }`}
          >
            <span>{uploadStatus.text}</span>
            <button
              type="button"
              onClick={() => setUploadStatus(null)}
              className="text-[11px] font-semibold opacity-80 hover:opacity-100 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Exact Excel Document Header Card */}
        <div className="relative bg-white text-black px-4 pt-3 pb-2.5 flex flex-col items-center">
          <h3 className="text-[13px] sm:text-sm font-bold text-black leading-tight">
            Albion Rx Brand Division
          </h3>
          <p className="text-[12px] sm:text-[13px] font-bold text-black leading-tight mt-0.5">
            Closing Depot Stock Report (Month of {formatMonthLabel(monthKey)})
          </p>
          <p className="text-[12px] font-bold text-black leading-tight mt-0.5">
            Depot: {depot}
          </p>
          <div className="mt-1 sm:mt-0 sm:absolute sm:right-4 sm:bottom-2 flex items-center gap-1 text-[11px] font-bold text-black">
            <span>Date :</span>
            {isEditingDate ? (
              <>
                <input
                  type="text"
                  value={report.date ?? defaultDateForMonth(monthKey)}
                  onChange={(e) => updateDate(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === 'Escape') {
                      setIsEditingDate(false);
                    }
                  }}
                  autoFocus
                  aria-label="Report date"
                  className="w-[82px] rounded border border-sky-600 bg-white px-1.5 py-0.5 text-center text-[11px] font-bold text-black focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setIsEditingDate(false)}
                  title="Done editing date"
                  aria-label="Done editing date"
                  className="no-print inline-flex h-[20px] w-[20px] items-center justify-center rounded border border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <Check className="h-3 w-3" />
                </button>
              </>
            ) : (
              <>
                <span className="px-1 py-0.5 text-[11px] font-bold text-black tabular-nums">
                  {report.date ?? defaultDateForMonth(monthKey)}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    requireAdminEdit(
                      'Unlock Closing Stock Monthly',
                      `Enter Admin password to edit the report date for ${formatMonthLabel(monthKey)} (${depot} Depot).`,
                      () => setIsEditingDate(true)
                    )
                  }
                  title="Edit report date"
                  aria-label="Edit report date"
                  className="no-print inline-flex h-[18px] w-[18px] items-center justify-center rounded border border-slate-300 bg-slate-100 text-slate-700 hover:border-sky-600 hover:bg-sky-50 hover:text-sky-700 cursor-pointer"
                >
                  <Pencil className="h-2.5 w-2.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Permanently Frozen 2-Row Excel Column Header (synced horizontally with body) */}
        <div className="no-print bg-white px-2.5 sm:px-4 pt-0.5 pb-0">
          <div
            ref={headerScrollRef}
            onScroll={handleHeaderScroll}
            className="overflow-x-auto border-t border-l border-r border-slate-800 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            <table
              style={{ minWidth: `${STOCK_TABLE_MIN_WIDTH}px` }}
              className="w-full table-fixed border-separate border-spacing-0 text-[11px] leading-tight"
            >
              <StockColGroup />
              <thead>
                <StockTableHeadRows
                  activeEditField={activeEditField}
                  onEditColumn={(field) => {
                    requireAdminEdit(
                      'Unlock Closing Stock Monthly',
                      `Enter Admin password to edit ${STOCK_FIELD_LABELS[field]} in Closing Stock Monthly (${formatMonthLabel(monthKey)} · ${depot} Depot).`,
                      () => setActiveEditField(field)
                    );
                  }}
                />
              </thead>
            </table>
          </div>
        </div>
      </div>

      {/* Exact Spreadsheet Card Paper Body */}
      <div className="flex-1 flex flex-col bg-white text-black px-2.5 sm:px-4 pt-0 pb-4">
        {/* Horizontally Scrollable Spreadsheet Table */}
        <div
          ref={bodyScrollRef}
          onScroll={handleBodyScroll}
          className="relative z-0 flex-1 min-h-[calc(100dvh-280px)] overflow-x-auto border-b border-l border-r border-slate-800 print:border-t print:overflow-visible print:min-h-0"
        >
          <table
            style={{ minWidth: `${STOCK_TABLE_MIN_WIDTH}px` }}
            className="w-full table-fixed border-separate border-spacing-0 text-[11px] leading-tight"
          >
            <StockColGroup />
            <thead className="hidden print:table-header-group">
              <StockTableHeadRows />
            </thead>
            <tbody>
              {pagination.paginatedItems.map(({ product, values, metrics }) => (
                <tr key={product.sl} className="group hover:bg-slate-50">
                  <td className="sticky left-0 z-10 bg-white border-b border-r border-slate-700 px-1 py-0.5 text-center font-mono-num text-black">
                    {product.sl}
                  </td>
                  <td className="sticky left-[34px] z-10 bg-white border-b border-r border-slate-700 px-1.5 py-0.5 text-left font-medium text-black whitespace-nowrap">
                    {product.name}
                  </td>
                  <td className="border-b border-r border-slate-700 px-1 py-0.5 text-center font-mono-num text-black whitespace-nowrap">
                    {product.code}
                  </td>
                  <td className="border-b border-r border-slate-700 px-1 py-0.5 text-center text-black whitespace-nowrap">
                    {product.packSize}
                  </td>
                  {renderEditableCell(
                    product.sl,
                    'valueTpVat',
                    values.softwareStock !== 0
                      ? metrics.effectiveValueTpVat
                      : metrics.effectiveUnitTpVat,
                    `${READONLY_CELL_BASE} ${activeEditField === 'valueTpVat' ? 'bg-sky-50/70' : ''}`,
                    values.softwareStock === 0 && metrics.effectiveUnitTpVat > 0
                      ? `Unit TP+VAT: ${metrics.effectiveUnitTpVat} (enter Software Stock to calculate total) — click to edit rate`
                      : metrics.isManualValue
                        ? `Manual TP+VAT (${metrics.effectiveUnitTpVat}) × Software Stock (${values.softwareStock}) = ${metrics.effectiveValueTpVat} — click to edit rate (clear to restore auto)`
                        : metrics.effectiveUnitTpVat > 0
                          ? `TP+VAT (${metrics.effectiveUnitTpVat}) × Software Stock (${values.softwareStock}) = ${metrics.effectiveValueTpVat} — click to edit rate`
                          : 'Click to enter unit TP+VAT rate (multiplies by Software Stock)',
                    metrics.effectiveUnitTpVat
                  )}
                  {renderEditableCell(
                    product.sl,
                    'openingStock',
                    values.openingStock,
                    `${READONLY_CELL_BASE} ${activeEditField === 'openingStock' ? 'bg-sky-50/70' : ''}`
                  )}
                  {renderEditableCell(
                    product.sl,
                    'factoryToDepot',
                    values.factoryToDepot,
                    `${READONLY_CELL_BASE} ${activeEditField === 'factoryToDepot' ? 'bg-sky-50/70' : ''}`
                  )}
                  {renderEditableCell(
                    product.sl,
                    'marketReturns',
                    values.marketReturns,
                    `${READONLY_CELL_BASE} ${activeEditField === 'marketReturns' ? 'bg-sky-50/70' : ''}`
                  )}
                  {renderEditableCell(
                    product.sl,
                    'depotReceived',
                    values.depotReceived,
                    `${READONLY_CELL_BASE} ${activeEditField === 'depotReceived' ? 'bg-sky-50/70' : ''}`
                  )}
                  {renderEditableCell(
                    product.sl,
                    'sales',
                    values.sales,
                    `${READONLY_CELL_BASE} ${activeEditField === 'sales' ? 'bg-sky-50/70' : ''}`
                  )}
                  {renderEditableCell(
                    product.sl,
                    'damageExpiry',
                    values.damageExpiry,
                    `${READONLY_CELL_BASE} ${activeEditField === 'damageExpiry' ? 'bg-sky-50/70' : ''}`
                  )}
                  {renderEditableCell(
                    product.sl,
                    'depotTransfer',
                    values.depotTransfer,
                    `${READONLY_CELL_BASE} ${activeEditField === 'depotTransfer' ? 'bg-sky-50/70' : ''}`
                  )}
                  {renderEditableCell(
                    product.sl,
                    'sample',
                    values.sample,
                    `${READONLY_CELL_BASE} ${activeEditField === 'sample' ? 'bg-sky-50/70' : ''}`
                  )}
                  <td className="border-b border-r border-slate-700 bg-slate-50 px-1 py-0.5 text-center font-mono-num font-bold text-black">
                    {fmtTotal(metrics.totalNet)}
                  </td>
                  {renderEditableCell(
                    product.sl,
                    'softwareStock',
                    values.softwareStock,
                    `border-b border-r border-slate-700 px-1 py-0.5 text-center font-mono-num text-black ${
                      activeEditField === 'softwareStock' ? 'bg-sky-50/70' : 'bg-slate-50'
                    }`
                  )}
                  <td
                    className={`border-b border-r border-slate-700 bg-red-50 px-1 py-0.5 text-center font-mono-num font-bold ${
                      metrics.diff !== 0 ? 'text-red-600' : 'text-red-700'
                    }`}
                  >
                    {fmtTotal(metrics.diff)}
                  </td>
                  {renderEditableCell(
                    product.sl,
                    'physical',
                    values.physical,
                    `sticky right-[190px] z-20 w-[58px] min-w-[58px] max-w-[58px] border-b border-l border-r border-l-slate-800 border-b-slate-700 border-r-slate-700 px-1 py-1 text-center font-mono-num text-[11px] text-black shadow-[-2px_0_4px_rgba(15,23,42,0.08)] ${
                      activeEditField === 'physical'
                        ? 'bg-sky-50'
                        : 'bg-white group-hover:bg-slate-50'
                    }`
                  )}
                  {renderEditableCell(
                    product.sl,
                    'physicalDamageExpiry',
                    values.physicalDamageExpiry,
                    `sticky right-[128px] z-20 w-[62px] min-w-[62px] max-w-[62px] border-b border-r border-slate-700 px-1 py-1 text-center font-mono-num text-[11px] text-black ${
                      activeEditField === 'physicalDamageExpiry'
                        ? 'bg-sky-50'
                        : 'bg-white group-hover:bg-slate-50'
                    }`
                  )}
                  {renderEditableCell(
                    product.sl,
                    'physicalOthers',
                    values.physicalOthers,
                    `sticky right-[74px] z-20 w-[54px] min-w-[54px] max-w-[54px] border-b border-r border-slate-700 px-1 py-1 text-center font-mono-num text-[11px] text-black ${
                      activeEditField === 'physicalOthers'
                        ? 'bg-sky-50'
                        : 'bg-white group-hover:bg-slate-50'
                    }`
                  )}
                  <td
                    className={`sticky right-0 z-20 w-[74px] min-w-[74px] max-w-[74px] border-b border-slate-700 bg-red-50 px-1 py-0.5 text-center font-mono-num font-bold ${
                      metrics.physicalDiff !== 0 ? 'text-red-600' : 'text-red-700'
                    }`}
                  >
                    {fmtTotal(metrics.physicalDiff)}
                  </td>
                </tr>
              ))}
              {computedRows.length === 0 && (
                <tr>
                  <td colSpan={20} className="px-4 py-8 text-center text-xs text-black">
                    No matching products found.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot className="hidden print:table-footer-group">
              <StockGrandTotalRow grandTotals={grandTotals} />
            </tfoot>
          </table>
        </div>

        {/* Permanently Frozen Grand Total Bar (synced horizontally with header & body) */}
        <div className="no-print sticky bottom-[60px] md:bottom-0 z-30 bg-white shadow-[0_-4px_12px_rgba(15,23,42,0.08)]">
          <div
            ref={footerScrollRef}
            onScroll={handleFooterScroll}
            className="overflow-x-auto border-b border-l border-r border-slate-800 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            <table
              style={{ minWidth: `${STOCK_TABLE_MIN_WIDTH}px` }}
              className="w-full table-fixed border-separate border-spacing-0 text-[11px] leading-tight"
            >
              <StockColGroup />
              <tfoot>
                <StockGrandTotalRow grandTotals={grandTotals} />
              </tfoot>
            </table>
          </div>
          <TablePaginationBar
            totalItems={pagination.totalItems}
            page={pagination.page}
            pageSize={pagination.pageSize}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setPageSize}
            className="border-x border-b border-slate-300"
          />
        </div>

        {/* Attachment Notes & Signatures Centered Beside It */}
        <div className="mt-4 pb-2 flex flex-col lg:flex-row print:flex-row lg:items-center print:items-center lg:justify-between print:justify-between gap-6">
          <div className="shrink-0 text-[11px] text-black space-y-0.5 leading-snug">
            <p className="font-bold">Attachment.</p>
            <p>* Factory to Depot Products Received Challan (Troyee &amp; Biz motion Software)</p>
            <p>* All Products Returns Summary</p>
            <p>* Depot To Depot Products Transfer &amp; Receiving Challan (Software)</p>
            <p>* Products Wise Sales Summary (Software)</p>
            <p>* Damage &amp; Date Expiry All Document</p>
            <p>* All Signatures, Dates &amp; Seals Must Be Ensured.</p>
          </div>

          <div className="flex-1 flex flex-wrap items-end justify-center gap-x-8 sm:gap-x-10 gap-y-4 text-center text-[11px] font-bold text-black">
            {(['preparedBy', 'checkedBy', 'rsmAsm'] as SignatureRole[]).map((role) => {
              const sig = signatures[role];
              const dateStr = sigDates[role] || report.date || defaultDateForMonth(monthKey);
              const hwStyle = SIGNATURE_HANDWRITING_STYLES[role];
              return (
                <button
                  key={role}
                  type="button"
                  onClick={() =>
                    requireAdminEdit(
                      'Unlock Closing Stock Monthly',
                      `Enter Admin password to edit ${SIGNATURE_ROLE_LABELS[role]} signature in Closing Stock Monthly (${formatMonthLabel(monthKey)} · ${depot} Depot).`,
                      () => setActiveSigRole(role)
                    )
                  }
                  title={`Click to ${sig ? 'change' : 'add'} signature & date for ${SIGNATURE_ROLE_LABELS[role]}`}
                  className="group flex flex-col items-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-600"
                >
                  <div
                    className={`flex h-[48px] w-[184px] items-end justify-center gap-0.5 rounded-md px-1 pb-1 transition-colors mb-1 ${
                      sig
                        ? 'border border-transparent hover:border-slate-300 bg-white'
                        : 'border border-dashed border-slate-300 print:border-transparent bg-slate-50 print:bg-transparent group-hover:border-sky-600 group-hover:bg-sky-50'
                    }`}
                  >
                    {sig ? (
                      <>
                        <div className="flex h-[40px] items-end justify-end shrink-0">
                          <img
                            src={sig}
                            alt={`${SIGNATURE_ROLE_LABELS[role]} signature`}
                            className="max-h-[40px] max-w-[98px] object-contain"
                          />
                        </div>
                        <span
                          className={`${hwStyle.className} shrink-0 leading-none pb-0.5 select-none whitespace-nowrap`}
                        >
                          {dateStr}
                        </span>
                      </>
                    ) : (
                      <span className="no-print inline-flex items-center gap-1 pb-1.5 text-[10px] font-medium text-black group-hover:text-black whitespace-nowrap">
                        <PenTool className="h-3 w-3 shrink-0" />
                        <span>Sign</span>
                      </span>
                    )}
                  </div>
                  <span className="w-[184px] border-t border-slate-900 pt-1 group-hover:text-black transition-colors">
                    {SIGNATURE_ROLE_LABELS[role]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {activeEditField && (
        <div
          className="no-print fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Update ${STOCK_FIELD_LABELS[activeEditField]}`}
          onClick={() => {
            setActiveEditField(null);
          }}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-black">
                  {STOCK_FIELD_LABELS[activeEditField]}
                </h4>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  {depot} · {formatMonthLabel(monthKey)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveEditField(null);
                }}
                aria-label="Close"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="px-4 py-3.5 space-y-3">
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-center">
                <div>
                  <p className="text-[10px] font-medium text-slate-600">Filled Products</p>
                  <p className="font-mono-num text-sm font-bold text-black">
                    {activeColumnStats.filledCount} / {DEPOT_STOCK_PRODUCTS.length}
                  </p>
                </div>
                <div className="border-l border-slate-200">
                  <p className="text-[10px] font-medium text-slate-600">Column Total</p>
                  <p className="font-mono-num text-sm font-bold text-black">
                    {fmtTotal(activeColumnStats.total)}
                  </p>
                </div>
              </div>

              <p className="text-[11px] leading-relaxed text-slate-700">
                যেকোনো row এর ঘরে ক্লিক করে সরাসরি{' '}
                <span className="font-semibold text-black">
                  {STOCK_FIELD_LABELS[activeEditField]}
                </span>{' '}
                এডিট করতে পারবেন, অথবা Excel / CSV ফাইল আপলোড করে একসাথে আপডেট করুন।
              </p>

              <input
                ref={columnFileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.tsv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                onChange={handleColumnUploadFile}
                className="hidden"
              />

              <button
                type="button"
                disabled={isUploading}
                onClick={() => columnFileInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-sky-600 bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60 cursor-pointer transition-colors"
              >
                <Upload className={`h-4 w-4 ${isUploading ? 'animate-pulse' : ''}`} />
                <span>
                  {isUploading
                    ? 'Uploading...'
                    : `Upload Excel / CSV (${STOCK_FIELD_LABELS[activeEditField]})`}
                </span>
              </button>

              {(activeEditField === 'softwareStock' ||
                activeEditField === 'openingStock' ||
                activeEditField === 'factoryToDepot' ||
                activeEditField === 'sales') && (
                <button
                  type="button"
                  onClick={() => setBizMotionTarget(activeEditField)}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-sky-600 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 cursor-pointer transition-colors"
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>
                    {activeEditField === 'factoryToDepot' || activeEditField === 'sales'
                      ? 'Import from BizMotion (Stock Movement)'
                      : 'Import from BizMotion (Available / Movement)'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {bizMotionTarget && (
        <BizMotionStockModal
          monthLabel={formatMonthLabel(monthKey)}
          depot={depot}
          currentRows={report.rows}
          initialTargetField={bizMotionTarget}
          onApply={handleApplyBizMotionStock}
          onClose={() => setBizMotionTarget(null)}
        />
      )}

      {activeSigRole && (
        <ClosingSignatureModal
          role={activeSigRole}
          existingDataUrl={signatures[activeSigRole]}
          existingDate={sigDates[activeSigRole]}
          defaultDate={report.date || defaultDateForMonth(monthKey)}
          onSave={(dataUrl, dateText) => handleSaveSignature(activeSigRole, dataUrl, dateText)}
          onRemove={() => handleRemoveSignature(activeSigRole)}
          onClose={() => setActiveSigRole(null)}
        />
      )}
    </div>
  );
};
