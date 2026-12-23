import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, PenTool, Printer, Upload } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  DEPOT_STOCK_PRODUCTS,
  DepotStockRowValues,
  EMPTY_STOCK_ROW_VALUES,
  INITIAL_DEC26_RANGPUR_ROWS,
} from '../data/depotStockCatalog';
import { parseStockUploadFile, StockUploadPatch } from '../utils/stockSheetParser';
import {
  ClosingSignatureModal,
  renderHandwrittenDateDataUrl,
  SIGNATURE_HANDWRITING_STYLES,
  SIGNATURE_ROLE_LABELS,
  SignatureRole,
} from './ClosingSignatureModal';

interface ClosingDepotStockReportProps {
  adjResetNonce?: number;
  onSheetPrefsChange?: () => void;
  defaultMonthKey?: string;
  defaultDepot?: string;
}

interface StoredClosingReport {
  date?: string;
  rows: Record<string, Partial<DepotStockRowValues>>;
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
  const opening = Number(safe.openingStock);
  const nextOpening = Number.isFinite(opening) ? opening : 0;
  return {
    ...safe,
    softwareStock: nextOpening,
  };
}

function readClosingReport(monthKey: string, depot: string): StoredClosingReport {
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
        if (
          Number(row.factoryToDepot) < 0 ||
          (Number(row.softwareStock) || 0) !== (Number(nextRow.openingStock) || 0)
        ) {
          migrated = true;
        }
        normalizedRows[slKey] = nextRow;
      }
      const result: StoredClosingReport = {
        date: typeof parsed.date === 'string' ? parsed.date : defaultDateForMonth(monthKey),
        rows: normalizedRows,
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

function writeClosingReport(monthKey: string, depot: string, data: StoredClosingReport): void {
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
    };
    localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function applyClosingStockUpload(
  monthKey: string,
  depot: string,
  updates: Record<string, StockUploadPatch>
): StoredClosingReport {
  const current = readClosingReport(monthKey, depot);
  const nextRows: Record<string, Partial<DepotStockRowValues>> = { ...current.rows };
  for (const [slKey, rawPatch] of Object.entries(updates)) {
    const { sampleDelta, ...patch } = rawPatch;
    const prev = nextRows[slKey] || {};
    const merged: Partial<DepotStockRowValues> = {
      ...prev,
      ...patch,
    };
    if (typeof sampleDelta === 'number' && sampleDelta > 0) {
      merged.sample = (Number(merged.sample) || 0) + sampleDelta;
    }
    nextRows[slKey] = normalizeRowValues(merged);
  }
  const next: StoredClosingReport = {
    date: current.date || defaultDateForMonth(monthKey),
    rows: nextRows,
  };
  writeClosingReport(monthKey, depot, next);
  return next;
}

function computeRowMetrics(v: DepotStockRowValues) {
  const receivedSum = v.openingStock + v.factoryToDepot + v.marketReturns + v.depotReceived;
  const deductionSum = v.sales + v.damageExpiry + v.depotTransfer + v.sample;
  const totalNet = receivedSum - deductionSum;
  const softwareStock = v.openingStock;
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

  for (const prod of DEPOT_STOCK_PRODUCTS) {
    const partial = stored.rows[String(prod.sl)];
    if (!partial) continue;
    const full: DepotStockRowValues = { ...EMPTY_STOCK_ROW_VALUES, ...partial };
    const m = computeRowMetrics(full);
    if (
      full.valueTpVat !== 0 ||
      m.receivedSum !== 0 ||
      m.deductionSum !== 0 ||
      full.softwareStock !== 0 ||
      m.physicalSum !== 0
    ) {
      filledProducts += 1;
    }
    totalValueTpVat += full.valueTpVat;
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

  const bodyRows = DEPOT_STOCK_PRODUCTS.map((product) => {
    const values: DepotStockRowValues = { ...EMPTY_STOCK_ROW_VALUES, ...(stored.rows[String(product.sl)] || {}) };
    const m = computeRowMetrics(values);
    sum.valueTpVat += values.valueTpVat;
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
      fmtCell(values.valueTpVat),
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

const StockTableHeadRows: React.FC = () => (
  <>
    {/* Group header row */}
    <tr className="h-[28px] text-slate-950 font-bold">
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
        className="bg-white border-b border-r border-slate-800 px-1 py-1.5 text-center align-middle"
      >
        Value
        <br />
        (TP+
        <br />
        VAT)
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
        className="bg-white border-b border-r border-slate-800 px-1 py-1.5 text-center align-middle"
      >
        Software
        <br />
        Stock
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
    <tr className="text-slate-950 font-bold text-[10px]">
      <th className="bg-white border-b border-r border-slate-800 px-1 py-1 text-center align-middle">
        Opening
        <br />
        Stock
      </th>
      <th className="bg-white border-b border-r border-slate-800 px-1 py-1 text-center align-middle">
        Factory
        <br />
        To Depot
      </th>
      <th className="bg-white border-b border-r border-slate-800 px-1 py-1 text-center align-middle">
        Market
        <br />
        Returns
      </th>
      <th className="bg-white border-b border-r border-slate-800 px-1 py-1 text-center align-middle">
        Depot
        <br />
        Received
      </th>
      <th className="bg-white border-b border-r border-slate-800 px-1 py-1 text-center align-middle">
        Sales
      </th>
      <th className="bg-white border-b border-r border-slate-800 px-1 py-1 text-center align-middle">
        Damage
        <br />
        &amp; Date
        <br />
        Expiry
      </th>
      <th className="bg-white border-b border-r border-slate-800 px-1 py-1 text-center align-middle">
        Depot
        <br />
        Transfer
      </th>
      <th className="bg-white border-b border-r border-slate-800 px-1 py-1 text-center align-middle">
        Sample
      </th>
      <th className="sticky right-[190px] z-20 bg-white border-b border-l border-r border-slate-800 px-1 py-1 text-center align-middle shadow-[-2px_0_4px_rgba(15,23,42,0.08)]">
        Physical
      </th>
      <th className="sticky right-[128px] z-20 bg-white border-b border-r border-slate-800 px-1 py-1 text-center align-middle">
        Damage
        <br />
        / Expiry
      </th>
      <th className="sticky right-[74px] z-20 bg-white border-b border-r border-slate-800 px-1 py-1 text-center align-middle">
        Others
      </th>
    </tr>
  </>
);

const NUMERIC_INPUT_BASE =
  'w-full bg-transparent text-center font-mono-num text-[11px] text-slate-900 focus:bg-sky-50 focus:outline-none focus:ring-1 focus:ring-sky-500 px-1 py-1 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none';

export const ClosingDepotStockReport: React.FC<ClosingDepotStockReportProps> = ({
  adjResetNonce = 0,
  onSheetPrefsChange,
  defaultMonthKey,
  defaultDepot = 'Rangpur',
}) => {
  const [monthKey, setMonthKey] = useState<string>(defaultMonthKey || getDefaultClosingMonthKey());
  const depot = defaultDepot;
  const [report, setReport] = useState<StoredClosingReport>(() => readClosingReport(defaultMonthKey || getDefaultClosingMonthKey(), defaultDepot));
  const [signatures, setSignatures] = useState<SignatureMap>(() => readClosingSignatures());
  const [sigDates, setSigDates] = useState<SignatureDateMap>(() => readClosingSignatureDates());
  const [activeSigRole, setActiveSigRole] = useState<SignatureRole | null>(null);
  const [uploadStatus, setUploadStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const headerScrollRef = useRef<HTMLDivElement | null>(null);
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);
  const syncingScrollRef = useRef<'header' | 'body' | null>(null);

  const handleHeaderScroll = () => {
    if (syncingScrollRef.current === 'body') return;
    if (!headerScrollRef.current || !bodyScrollRef.current) return;
    syncingScrollRef.current = 'header';
    bodyScrollRef.current.scrollLeft = headerScrollRef.current.scrollLeft;
    requestAnimationFrame(() => {
      syncingScrollRef.current = null;
    });
  };

  const handleBodyScroll = () => {
    if (syncingScrollRef.current === 'header') return;
    if (!headerScrollRef.current || !bodyScrollRef.current) return;
    syncingScrollRef.current = 'body';
    headerScrollRef.current.scrollLeft = bodyScrollRef.current.scrollLeft;
    requestAnimationFrame(() => {
      syncingScrollRef.current = null;
    });
  };

  useEffect(() => {
    setReport(readClosingReport(monthKey, depot));
    setSignatures(readClosingSignatures());
    setSigDates(readClosingSignatureDates());
  }, [monthKey, depot, adjResetNonce]);

  const handleSaveSignature = (
    role: SignatureRole,
    dataUrl: string | undefined,
    dateText: string
  ) => {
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
  };

  const handleRemoveSignature = (role: SignatureRole) => {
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
  };

  const updateCell = (sl: number, field: keyof DepotStockRowValues, rawVal: string) => {
    const cleaned = rawVal.trim();
    const num = cleaned === '' ? 0 : Number.parseFloat(cleaned);
    const safeNum = Number.isFinite(num) ? num : 0;
    const slKey = String(sl);
    const updatedRow: Partial<DepotStockRowValues> = {
      ...(report.rows[slKey] || {}),
      [field]: safeNum,
    };
    if (field === 'openingStock') {
      updatedRow.softwareStock = safeNum;
    }
    const nextRows: Record<string, Partial<DepotStockRowValues>> = {
      ...report.rows,
      [slKey]: updatedRow,
    };
    const next: StoredClosingReport = {
      date: report.date || defaultDateForMonth(monthKey),
      rows: nextRows,
    };
    setReport(next);
    // Defer persistence while user is mid-typing a negative Factory To Depot value
    if (field === 'factoryToDepot' && safeNum < 0) {
      return;
    }
    writeClosingReport(monthKey, depot, next);
    onSheetPrefsChange?.();
  };

  const commitFactoryToDepot = (sl: number) => {
    const slKey = String(sl);
    const existing = report.rows[slKey];
    if (!existing) return;
    if (Number(existing.factoryToDepot) >= 0) return;
    const nextRows: Record<string, Partial<DepotStockRowValues>> = {
      ...report.rows,
      [slKey]: normalizeFactoryToSample(existing),
    };
    const next: StoredClosingReport = {
      date: report.date || defaultDateForMonth(monthKey),
      rows: nextRows,
    };
    setReport(next);
    writeClosingReport(monthKey, depot, next);
    onSheetPrefsChange?.();
  };

  const updateDate = (nextDate: string) => {
    const next: StoredClosingReport = {
      ...report,
      date: nextDate,
    };
    setReport(next);
    writeClosingReport(monthKey, depot, next);
    onSheetPrefsChange?.();
  };

  const computedRows = useMemo(() => {
    return DEPOT_STOCK_PRODUCTS.map((product) => {
      const partial = report.rows[String(product.sl)];
      const values: DepotStockRowValues = { ...EMPTY_STOCK_ROW_VALUES, ...(partial || {}) };
      const metrics = computeRowMetrics(values);
      return { product, values, metrics };
    });
  }, [report.rows]);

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
      sum.valueTpVat += values.valueTpVat;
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
    return sum;
  }, [report.rows]);

  const handleExportPdf = () => {
    exportClosingStockPdf(monthKey, depot);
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
    if (!file) return;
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

  return (
    <div className="stock-print-sheet rounded-2xl border border-[#1D3252] bg-[#0A1526] shadow-lg overflow-visible print:border-0 print:shadow-none print:rounded-none print:bg-white">
      {/* Frozen Top Card: Toolbar + Excel Report Header */}
      <div className="sticky top-0 z-30 print:static rounded-t-2xl bg-white shadow-md print:shadow-none print:rounded-none">
        {/* Toolbar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2.5 rounded-t-2xl border-b border-[#1D3252] bg-[#0A1526] px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <input
              type="month"
              value={monthKey}
              onChange={(e) => {
                if (e.target.value) setMonthKey(e.target.value);
              }}
              aria-label="Closing stock report month"
              className="rounded-lg border border-[#243B5E] bg-[#07111F] px-2.5 py-1.5 text-xs font-medium text-[#F8FBFF] focus:border-[#00D4FF] focus:outline-none"
            />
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
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              title={isUploading ? 'Uploading...' : 'Upload Excel / CSV'}
              aria-label="Upload Excel or CSV"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-500 bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Upload className={`h-4 w-4 ${isUploading ? 'animate-pulse' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              title="Download PDF"
              aria-label="Download PDF"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500 bg-emerald-600 text-white hover:bg-emerald-700 transition-colors cursor-pointer"
            >
              <Download className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handlePrint}
              title="Print"
              aria-label="Print"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#243B5E] bg-[#0F1E34] text-[#00D4FF] hover:border-[#00D4FF] transition-colors cursor-pointer"
            >
              <Printer className="h-4 w-4" />
            </button>
          </div>
        </div>

        {uploadStatus && (
          <div
            className={`no-print flex items-center justify-between gap-2 px-3.5 py-1.5 text-xs font-medium border-b ${
              uploadStatus.kind === 'ok'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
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
        <div className="relative bg-white text-slate-900 px-4 pt-3 pb-2.5 flex flex-col items-center">
          <h3 className="text-[13px] sm:text-sm font-bold text-slate-950 leading-tight">
            Albion Rx Brand Division
          </h3>
          <p className="text-[12px] sm:text-[13px] font-bold text-slate-950 leading-tight mt-0.5">
            Closing Depot Stock Report (Month of {formatMonthLabel(monthKey)})
          </p>
          <p className="text-[12px] font-bold text-slate-950 leading-tight mt-0.5">
            Depot: {depot}
          </p>
          <div className="mt-1 sm:mt-0 sm:absolute sm:right-4 sm:bottom-2 flex items-center gap-1 text-[11px] font-bold text-slate-900">
            <span>Date :</span>
            <input
              type="text"
              value={report.date ?? defaultDateForMonth(monthKey)}
              onChange={(e) => updateDate(e.target.value)}
              aria-label="Report date"
              className="w-[82px] rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-center text-[11px] font-bold text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none"
            />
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
                <StockTableHeadRows />
              </thead>
            </table>
          </div>
        </div>
      </div>

      {/* Exact Spreadsheet Card Paper Body */}
      <div className="rounded-b-2xl bg-white text-slate-900 px-2.5 sm:px-4 pt-0 pb-4">
        {/* Horizontally Scrollable Spreadsheet Table */}
        <div
          ref={bodyScrollRef}
          onScroll={handleBodyScroll}
          className="relative z-0 overflow-x-auto border-b border-l border-r border-slate-800 print:border-t print:overflow-visible"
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
              {computedRows.map(({ product, values, metrics }) => (
                <tr key={product.sl} className="group hover:bg-slate-50">
                  <td className="sticky left-0 z-10 bg-white border-b border-r border-slate-700 px-1 py-0.5 text-center font-mono-num text-slate-900">
                    {product.sl}
                  </td>
                  <td className="sticky left-[34px] z-10 bg-white border-b border-r border-slate-700 px-1.5 py-0.5 text-left font-medium text-slate-900 whitespace-nowrap">
                    {product.name}
                  </td>
                  <td className="border-b border-r border-slate-700 px-1 py-0.5 text-center font-mono-num text-slate-800 whitespace-nowrap">
                    {product.code}
                  </td>
                  <td className="border-b border-r border-slate-700 px-1 py-0.5 text-center text-slate-800 whitespace-nowrap">
                    {product.packSize}
                  </td>
                  <td className="border-b border-r border-slate-700 p-0">
                    <input
                      type="number"
                      step="any"
                      value={fmtCell(values.valueTpVat)}
                      onChange={(e) => updateCell(product.sl, 'valueTpVat', e.target.value)}
                      aria-label={`${product.name} Value (TP+VAT)`}
                      className={NUMERIC_INPUT_BASE}
                    />
                  </td>
                  <td className="border-b border-r border-slate-700 p-0">
                    <input
                      type="number"
                      step="any"
                      value={fmtCell(values.openingStock)}
                      onChange={(e) => updateCell(product.sl, 'openingStock', e.target.value)}
                      aria-label={`${product.name} Opening Stock`}
                      className={NUMERIC_INPUT_BASE}
                    />
                  </td>
                  <td className="border-b border-r border-slate-700 p-0">
                    <input
                      type="number"
                      step="any"
                      value={fmtCell(values.factoryToDepot)}
                      onChange={(e) => updateCell(product.sl, 'factoryToDepot', e.target.value)}
                      onBlur={() => commitFactoryToDepot(product.sl)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          commitFactoryToDepot(product.sl);
                          (e.target as HTMLInputElement).blur();
                        }
                      }}
                      aria-label={`${product.name} Factory To Depot`}
                      className={NUMERIC_INPUT_BASE}
                    />
                  </td>
                  <td className="border-b border-r border-slate-700 p-0">
                    <input
                      type="number"
                      step="any"
                      value={fmtCell(values.marketReturns)}
                      onChange={(e) => updateCell(product.sl, 'marketReturns', e.target.value)}
                      aria-label={`${product.name} Market Returns`}
                      className={NUMERIC_INPUT_BASE}
                    />
                  </td>
                  <td className="border-b border-r border-slate-700 p-0">
                    <input
                      type="number"
                      step="any"
                      value={fmtCell(values.depotReceived)}
                      onChange={(e) => updateCell(product.sl, 'depotReceived', e.target.value)}
                      aria-label={`${product.name} Depot Received`}
                      className={NUMERIC_INPUT_BASE}
                    />
                  </td>
                  <td className="border-b border-r border-slate-700 p-0">
                    <input
                      type="number"
                      step="any"
                      value={fmtCell(values.sales)}
                      onChange={(e) => updateCell(product.sl, 'sales', e.target.value)}
                      aria-label={`${product.name} Sales`}
                      className={NUMERIC_INPUT_BASE}
                    />
                  </td>
                  <td className="border-b border-r border-slate-700 p-0">
                    <input
                      type="number"
                      step="any"
                      value={fmtCell(values.damageExpiry)}
                      onChange={(e) => updateCell(product.sl, 'damageExpiry', e.target.value)}
                      aria-label={`${product.name} Damage & Date Expiry`}
                      className={NUMERIC_INPUT_BASE}
                    />
                  </td>
                  <td className="border-b border-r border-slate-700 p-0">
                    <input
                      type="number"
                      step="any"
                      value={fmtCell(values.depotTransfer)}
                      onChange={(e) => updateCell(product.sl, 'depotTransfer', e.target.value)}
                      aria-label={`${product.name} Depot Transfer`}
                      className={NUMERIC_INPUT_BASE}
                    />
                  </td>
                  <td className="border-b border-r border-slate-700 p-0">
                    <input
                      type="number"
                      step="any"
                      value={fmtCell(values.sample)}
                      onChange={(e) => updateCell(product.sl, 'sample', e.target.value)}
                      aria-label={`${product.name} Sample`}
                      className={NUMERIC_INPUT_BASE}
                    />
                  </td>
                  <td className="border-b border-r border-slate-700 bg-slate-50 px-1 py-0.5 text-center font-mono-num font-bold text-slate-950">
                    {fmtTotal(metrics.totalNet)}
                  </td>
                  <td
                    className="border-b border-r border-slate-700 bg-slate-50 px-1 py-0.5 text-center font-mono-num text-slate-900"
                    title="Auto-synced with Opening Stock"
                  >
                    {fmtCell(values.openingStock)}
                  </td>
                  <td
                    className={`border-b border-r border-slate-700 bg-red-50 px-1 py-0.5 text-center font-mono-num font-bold ${
                      metrics.diff !== 0 ? 'text-red-600' : 'text-red-700'
                    }`}
                  >
                    {fmtTotal(metrics.diff)}
                  </td>
                  <td className="sticky right-[190px] z-20 w-[58px] min-w-[58px] max-w-[58px] bg-white group-hover:bg-slate-50 border-b border-l border-r border-l-slate-800 border-b-slate-700 border-r-slate-700 p-0 shadow-[-2px_0_4px_rgba(15,23,42,0.08)]">
                    <input
                      type="number"
                      step="any"
                      value={fmtCell(values.physical)}
                      onChange={(e) => updateCell(product.sl, 'physical', e.target.value)}
                      aria-label={`${product.name} Physical`}
                      className={NUMERIC_INPUT_BASE}
                    />
                  </td>
                  <td className="sticky right-[128px] z-20 w-[62px] min-w-[62px] max-w-[62px] bg-white group-hover:bg-slate-50 border-b border-r border-slate-700 p-0">
                    <input
                      type="number"
                      step="any"
                      value={fmtCell(values.physicalDamageExpiry)}
                      onChange={(e) => updateCell(product.sl, 'physicalDamageExpiry', e.target.value)}
                      aria-label={`${product.name} Physical Damage / Expiry`}
                      className={NUMERIC_INPUT_BASE}
                    />
                  </td>
                  <td className="sticky right-[74px] z-20 w-[54px] min-w-[54px] max-w-[54px] bg-white group-hover:bg-slate-50 border-b border-r border-slate-700 p-0">
                    <input
                      type="number"
                      step="any"
                      value={fmtCell(values.physicalOthers)}
                      onChange={(e) => updateCell(product.sl, 'physicalOthers', e.target.value)}
                      aria-label={`${product.name} Physical Others`}
                      className={NUMERIC_INPUT_BASE}
                    />
                  </td>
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
                  <td colSpan={20} className="px-4 py-8 text-center text-xs text-slate-500">
                    No matching products found.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot className="sticky bottom-0 z-30 print:static">
              <tr className="bg-slate-100 font-bold text-slate-950">
                <td
                  colSpan={4}
                  className="sticky bottom-0 left-0 z-50 bg-slate-100 border-t-2 border-r border-slate-800 px-2 py-1.5 text-center"
                >
                  Grand Total
                </td>
                <td className="sticky bottom-0 z-30 bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
                  {grandTotals.valueTpVat ? fmtTotal(grandTotals.valueTpVat) : ''}
                </td>
                <td className="sticky bottom-0 z-30 bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
                  {fmtTotal(grandTotals.openingStock)}
                </td>
                <td className="sticky bottom-0 z-30 bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
                  {fmtTotal(grandTotals.factoryToDepot)}
                </td>
                <td className="sticky bottom-0 z-30 bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
                  {fmtTotal(grandTotals.marketReturns)}
                </td>
                <td className="sticky bottom-0 z-30 bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
                  {fmtTotal(grandTotals.depotReceived)}
                </td>
                <td className="sticky bottom-0 z-30 bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
                  {fmtTotal(grandTotals.sales)}
                </td>
                <td className="sticky bottom-0 z-30 bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
                  {fmtTotal(grandTotals.damageExpiry)}
                </td>
                <td className="sticky bottom-0 z-30 bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
                  {fmtTotal(grandTotals.depotTransfer)}
                </td>
                <td className="sticky bottom-0 z-30 bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
                  {fmtTotal(grandTotals.sample)}
                </td>
                <td className="sticky bottom-0 z-30 bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
                  {fmtTotal(grandTotals.totalNet)}
                </td>
                <td className="sticky bottom-0 z-30 bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
                  {fmtTotal(grandTotals.softwareStock)}
                </td>
                <td
                  className={`sticky bottom-0 z-30 bg-red-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num font-bold ${
                    grandTotals.diff !== 0 ? 'text-red-600' : 'text-red-700'
                  }`}
                >
                  {fmtTotal(grandTotals.diff)}
                </td>
                <td className="sticky bottom-0 right-[190px] z-50 w-[58px] min-w-[58px] max-w-[58px] bg-slate-100 border-t-2 border-l border-r border-t-slate-800 border-l-slate-800 border-r-slate-800 px-1 py-1.5 text-center font-mono-num shadow-[-2px_0_4px_rgba(15,23,42,0.08)]">
                  {fmtTotal(grandTotals.physical)}
                </td>
                <td className="sticky bottom-0 right-[128px] z-50 w-[62px] min-w-[62px] max-w-[62px] bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
                  {fmtTotal(grandTotals.physicalDamageExpiry)}
                </td>
                <td className="sticky bottom-0 right-[74px] z-50 w-[54px] min-w-[54px] max-w-[54px] bg-slate-100 border-t-2 border-r border-slate-800 px-1 py-1.5 text-center font-mono-num">
                  {fmtTotal(grandTotals.physicalOthers)}
                </td>
                <td
                  className={`sticky bottom-0 right-0 z-50 w-[74px] min-w-[74px] max-w-[74px] bg-red-100 border-t-2 border-slate-800 px-1 py-1.5 text-center font-mono-num font-bold ${
                    grandTotals.physicalDiff !== 0 ? 'text-red-600' : 'text-red-700'
                  }`}
                >
                  {fmtTotal(grandTotals.physicalDiff)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Attachment Notes & Signatures Centered Beside It */}
        <div className="mt-4 pb-2 flex flex-col lg:flex-row print:flex-row lg:items-center print:items-center lg:justify-between print:justify-between gap-6">
          <div className="shrink-0 text-[11px] text-slate-900 space-y-0.5 leading-snug">
            <p className="font-bold">Attachment.</p>
            <p>* Factory to Depot Products Received Challan (Troyee &amp; Biz motion Software)</p>
            <p>* All Products Returns Summary</p>
            <p>* Depot To Depot Products Transfer &amp; Receiving Challan (Software)</p>
            <p>* Products Wise Sales Summary (Software)</p>
            <p>* Damage &amp; Date Expiry All Document</p>
            <p>* All Signatures, Dates &amp; Seals Must Be Ensured.</p>
          </div>

          <div className="flex-1 flex flex-wrap items-end justify-center gap-x-8 sm:gap-x-10 gap-y-4 text-center text-[11px] font-bold text-slate-900">
            {(['preparedBy', 'checkedBy', 'rsmAsm'] as SignatureRole[]).map((role) => {
              const sig = signatures[role];
              const dateStr = sigDates[role] || report.date || defaultDateForMonth(monthKey);
              const hwStyle = SIGNATURE_HANDWRITING_STYLES[role];
              return (
                <button
                  key={role}
                  type="button"
                  onClick={() => setActiveSigRole(role)}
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
                      <span className="no-print inline-flex items-center gap-1 pb-1.5 text-[10px] font-medium text-slate-500 group-hover:text-sky-700 whitespace-nowrap">
                        <PenTool className="h-3 w-3 shrink-0" />
                        <span>Sign</span>
                      </span>
                    )}
                  </div>
                  <span className="w-[184px] border-t border-slate-900 pt-1 group-hover:text-sky-700 transition-colors">
                    {SIGNATURE_ROLE_LABELS[role]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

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
