import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Pencil,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { DEPOT_STOCK_PRODUCTS } from '../data/depotStockCatalog';
import { readSpreadsheetRows } from '../utils/memberSheetParser';
import { emitActivitySms } from '../utils/adminPermission';
import { TablePaginationBar, useTablePagination } from './TablePaginationBar';

export interface ProductPriceEntry {
  tp: number;
  vat: number;
  tpVat: number;
  mrp: number;
}

export const PRODUCT_PRICES_STORAGE_KEY = 'rangpur_depot_product_prices_v1';
export const PRODUCT_PRICES_UPDATED_EVENT = 'rangpur-depot-product-prices-updated';

export function readStoredProductPrices(): Record<string, ProductPriceEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PRODUCT_PRICES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Partial<ProductPriceEntry>>;
    const out: Record<string, ProductPriceEntry> = {};
    for (const [key, entry] of Object.entries(parsed || {})) {
      const tp = Number(entry?.tp) || 0;
      const vat = Number(entry?.vat) || 0;
      const tpVat =
        entry?.tpVat !== undefined && Number.isFinite(Number(entry.tpVat))
          ? Number(entry.tpVat)
          : round2(tp + vat);
      const mrp = Number(entry?.mrp) || 0;
      out[key] = { tp: round2(tp), vat: round2(vat), tpVat: round2(tpVat), mrp: round2(mrp) };
    }
    return out;
  } catch {
    return {};
  }
}

function readStoredPrices(): Record<string, ProductPriceEntry> {
  return readStoredProductPrices();
}

function writeStoredPrices(prices: Record<string, ProductPriceEntry>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PRODUCT_PRICES_STORAGE_KEY, JSON.stringify(prices));
    window.dispatchEvent(new CustomEvent(PRODUCT_PRICES_UPDATED_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function formatPrice(value: number): string {
  if (!value) return '-';
  return value.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function normText(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '').trim();
}

function normHeader(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function parsePriceNum(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const cleaned = raw.replace(/,/g, '').replace(/৳/g, '').replace(/tk/gi, '').trim();
  if (cleaned === '' || cleaned === '-') return null;
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? round2(n) : null;
}

function parseDelimitedText(text: string): string[][] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (lines.length === 0) return [];
  const sample = lines[0];
  const delim =
    sample.includes('\t') ? '\t' : sample.split(';').length > sample.split(',').length ? ';' : ',';
  return lines.map((line) => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delim && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  });
}

interface ProductPriceListReportProps {
  adjResetNonce?: number;
}

export const ProductPriceListReport: React.FC<ProductPriceListReportProps> = ({
  adjResetNonce = 0,
}) => {
  const [prices, setPrices] = useState<Record<string, ProductPriceEntry>>(() =>
    readStoredPrices()
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyWithPrice, setOnlyWithPrice] = useState(false);
  const [editingSl, setEditingSl] = useState<number | null>(null);
  const [draft, setDraft] = useState<{ tp: string; vat: string; tpVat: string; mrp: string }>({
    tp: '',
    vat: '',
    tpVat: '',
    mrp: '',
  });
  const [isUploading, setIsUploading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setEditingSl(null);
    setStatusMessage(null);
  }, [adjResetNonce]);

  const rows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return DEPOT_STOCK_PRODUCTS.map((product) => {
      const entry = prices[String(product.sl)] || { tp: 0, vat: 0, tpVat: 0, mrp: 0 };
      return { product, entry };
    }).filter(({ product, entry }) => {
      if (onlyWithPrice && entry.tp === 0 && entry.vat === 0 && entry.tpVat === 0 && entry.mrp === 0) {
        return false;
      }
      if (!q) return true;
      return (
        product.name.toLowerCase().includes(q) ||
        product.code.toLowerCase().includes(q) ||
        product.packSize.toLowerCase().includes(q) ||
        String(product.sl).includes(q)
      );
    });
  }, [prices, searchQuery, onlyWithPrice]);

  const filledCount = useMemo(
    () =>
      rows.filter(
        ({ entry }) => entry.tp > 0 || entry.vat > 0 || entry.tpVat > 0 || entry.mrp > 0
      ).length,
    [rows]
  );

  const pagination = useTablePagination(rows, 20);


  const startEdit = (sl: number) => {
    const current = prices[String(sl)] || { tp: 0, vat: 0, tpVat: 0, mrp: 0 };
    setEditingSl(sl);
    setDraft({
      tp: current.tp ? String(current.tp) : '',
      vat: current.vat ? String(current.vat) : '',
      tpVat: current.tpVat ? String(current.tpVat) : '',
      mrp: current.mrp ? String(current.mrp) : '',
    });
  };

  const cancelEdit = () => {
    setEditingSl(null);
  };

  const saveEdit = (sl: number) => {
    const tp = Math.max(0, round2(Number.parseFloat(draft.tp) || 0));
    const vat = Math.max(0, round2(Number.parseFloat(draft.vat) || 0));
    const parsedTpVat = Number.parseFloat(draft.tpVat);
    const tpVat =
      draft.tpVat.trim() !== '' && Number.isFinite(parsedTpVat)
        ? Math.max(0, round2(parsedTpVat))
        : round2(tp + vat);
    const mrp = Math.max(0, round2(Number.parseFloat(draft.mrp) || 0));

    const next = {
      ...prices,
      [String(sl)]: { tp, vat, tpVat, mrp },
    };
    setPrices(next);
    writeStoredPrices(next);
    setEditingSl(null);
    const prod = DEPOT_STOCK_PRODUCTS.find((p) => p.sl === sl);
    const prodName = prod ? prod.name : `SL ${sl}`;
    setStatusMessage({
      kind: 'ok',
      text: `Updated price for ${prodName}.`,
    });
    emitActivitySms('edit', 'Product Price Updated', `${prodName} price saved.`);
  };

  const handleDraftTpOrVatChange = (field: 'tp' | 'vat', value: string) => {
    setDraft((prev) => {
      const next = { ...prev, [field]: value };
      const tp = Number.parseFloat(next.tp) || 0;
      const vat = Number.parseFloat(next.vat) || 0;
      next.tpVat = tp || vat ? String(round2(tp + vat)) : '';
      return next;
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsUploading(true);
    setStatusMessage(null);
    try {
      let grid = await readSpreadsheetRows(file);
      if (!grid) {
        const text = await file.text();
        grid = parseDelimitedText(text);
      }
      if (!grid || grid.length < 2) {
        setStatusMessage({ kind: 'err', text: 'No readable rows found in the uploaded file.' });
        return;
      }

      // Locate header row within first 8 rows
      let headerIdx = 0;
      for (let i = 0; i < Math.min(8, grid.length); i += 1) {
        const h = grid[i].map(normHeader);
        if (
          h.some((c) => c.includes('code') || c.includes('product') || c.includes('name')) &&
          h.some((c) => c.includes('tp') || c.includes('vat') || c.includes('mrp') || c.includes('price'))
        ) {
          headerIdx = i;
          break;
        }
      }

      const headers = grid[headerIdx].map(normHeader);
      const findCol = (preds: Array<(h: string) => boolean>): number => {
        for (const pred of preds) {
          const idx = headers.findIndex(pred);
          if (idx >= 0) return idx;
        }
        return -1;
      };

      const slCol = findCol([(h) => h === 'sl' || h === 'sn' || h === 'sl no' || h === 'serial']);
      const codeCol = findCol([(h) => h.includes('code')]);
      const nameCol = findCol([(h) => h.includes('product name'), (h) => h.includes('product'), (h) => h.includes('name')]);
      const tpVatCol = findCol([
        (h) => h.includes('tp') && h.includes('vat'),
        (h) => h.includes('trade price vat'),
        (h) => h === 'tpvat',
      ]);
      const tpCol = findCol([
        (h) => (h === 'tp' || h.includes('trade price')) && !h.includes('vat'),
        (h) => h.startsWith('tp ') && !h.includes('vat'),
      ]);
      const vatCol = findCol([(h) => h === 'vat' || (h.includes('vat') && !h.includes('tp'))]);
      const mrpCol = findCol([(h) => h.includes('mrp') || h === 'retail price' || h === 'price']);

      if (codeCol < 0 && nameCol < 0 && slCol < 0) {
        setStatusMessage({
          kind: 'err',
          text: 'File must contain a Code, Product Name, or SL column.',
        });
        return;
      }

      const byCode = new Map<string, number>();
      const byName = new Map<string, number>();
      for (const p of DEPOT_STOCK_PRODUCTS) {
        byCode.set(normText(p.code), p.sl);
        byName.set(normText(p.name), p.sl);
      }

      const next = { ...prices };
      let matched = 0;

      for (let i = headerIdx + 1; i < grid.length; i += 1) {
        const row = grid[i];
        if (!row || row.every((c) => !c || !c.trim())) continue;

        let matchedSl: number | undefined;
        if (codeCol >= 0 && row[codeCol]) {
          matchedSl = byCode.get(normText(row[codeCol]));
        }
        if (!matchedSl && nameCol >= 0 && row[nameCol]) {
          matchedSl = byName.get(normText(row[nameCol]));
        }
        if (!matchedSl && slCol >= 0 && row[slCol]) {
          const parsedSl = Number.parseInt(row[slCol].trim(), 10);
          if (DEPOT_STOCK_PRODUCTS.some((p) => p.sl === parsedSl)) {
            matchedSl = parsedSl;
          }
        }
        if (!matchedSl) continue;

        const existing = next[String(matchedSl)] || { tp: 0, vat: 0, tpVat: 0, mrp: 0 };
        const newTp = tpCol >= 0 ? parsePriceNum(row[tpCol]) : null;
        const newVat = vatCol >= 0 ? parsePriceNum(row[vatCol]) : null;
        const newTpVat = tpVatCol >= 0 ? parsePriceNum(row[tpVatCol]) : null;
        const newMrp = mrpCol >= 0 ? parsePriceNum(row[mrpCol]) : null;

        if (newTp === null && newVat === null && newTpVat === null && newMrp === null) continue;

        const tp = newTp !== null ? Math.max(0, newTp) : existing.tp;
        const vat = newVat !== null ? Math.max(0, newVat) : existing.vat;
        const tpVat =
          newTpVat !== null
            ? Math.max(0, newTpVat)
            : newTp !== null || newVat !== null
              ? round2(tp + vat)
              : existing.tpVat;
        const mrp = newMrp !== null ? Math.max(0, newMrp) : existing.mrp;

        next[String(matchedSl)] = { tp, vat, tpVat, mrp };
        matched += 1;
      }

      if (matched === 0) {
        setStatusMessage({
          kind: 'err',
          text: 'No matching product prices found. Check column headers (Code, Product Name, TP, VAT, TP+VAT, MRP).',
        });
        return;
      }

      setPrices(next);
      writeStoredPrices(next);
      setStatusMessage({
        kind: 'ok',
        text: `Updated prices for ${matched} product${matched === 1 ? '' : 's'} from ${file.name}.`,
      });
      emitActivitySms(
        'upload',
        'Product Price Uploaded',
        `Updated prices for ${matched} product${matched === 1 ? '' : 's'} from ${file.name}.`
      );
    } catch {
      setStatusMessage({ kind: 'err', text: 'Could not read the uploaded file.' });
    } finally {
      setIsUploading(false);
    }
  };

  const handleExportCsv = () => {
    const header = ['SL', 'Code', 'Product Name', 'Pack Size', 'TP', 'VAT', 'TP+VAT', 'MRP'];
    const esc = (v: string | number) => {
      const s = String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [
      header.map(esc).join(','),
      ...rows.map(({ product, entry }) =>
        [
          product.sl,
          product.code,
          product.name,
          product.packSize,
          entry.tp,
          entry.vat,
          entry.tpVat,
          entry.mrp,
        ]
          .map(esc)
          .join(',')
      ),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'product-price-list.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="w-full flex flex-col h-[calc(100dvh-112px)] md:h-[calc(100dvh-48px)] print:h-auto print:overflow-visible overflow-hidden bg-white">
      <div className="shrink-0 z-30 border-b border-slate-200 bg-white px-3 py-2.5 sm:px-4 space-y-2 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1">
            <h2 className="text-base sm:text-lg font-bold text-black whitespace-nowrap shrink-0">
              Product Price
            </h2>
            <div className="relative flex-1 min-w-[160px] max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search product name, code, pack..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-black min-h-[34px] focus:border-blue-500 focus:outline-none"
              />
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer select-none whitespace-nowrap shrink-0">
              <input
                type="checkbox"
                checked={onlyWithPrice}
                onChange={(e) => setOnlyWithPrice(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Only with price</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.tsv,.txt"
              onChange={(e) => void handleFileUpload(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer disabled:opacity-60"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{isUploading ? 'Uploading...' : 'Upload'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-black hover:bg-slate-100 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV</span>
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

      <div className="w-full flex-1 min-h-0 flex flex-col overflow-hidden print:overflow-visible bg-white">
        <div className="w-full flex-1 min-h-0 overflow-auto print:overflow-visible">
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead className="sticky top-0 z-20 bg-sky-50">
              <tr className="bg-sky-50 text-black font-bold">
                <th className="sticky top-0 z-20 w-[48px] bg-sky-50 border-b border-r border-slate-300 px-2 py-2.5 text-center whitespace-nowrap">
                  SL
                </th>
                <th className="sticky top-0 z-20 w-[90px] bg-sky-50 border-b border-r border-slate-300 px-2.5 py-2.5 text-left whitespace-nowrap">
                  Code
                </th>
                <th className="sticky top-0 z-20 min-w-[200px] bg-sky-50 border-b border-r border-slate-300 px-3 py-2.5 text-left whitespace-nowrap">
                  Product Name
                </th>
                <th className="sticky top-0 z-20 w-[96px] bg-sky-50 border-b border-r border-slate-300 px-2.5 py-2.5 text-left whitespace-nowrap">
                  Pack Size
                </th>
                <th className="sticky top-0 z-20 w-[108px] bg-sky-50 border-b border-r border-slate-300 px-2.5 py-2.5 text-right whitespace-nowrap">
                  TP (৳)
                </th>
                <th className="sticky top-0 z-20 w-[100px] bg-sky-50 border-b border-r border-slate-300 px-2.5 py-2.5 text-right whitespace-nowrap">
                  VAT (৳)
                </th>
                <th className="sticky top-0 z-20 w-[116px] bg-sky-50 border-b border-r border-slate-300 px-2.5 py-2.5 text-right whitespace-nowrap">
                  TP + VAT (৳)
                </th>
                <th className="sticky top-0 z-20 w-[108px] bg-sky-50 border-b border-r border-slate-300 px-2.5 py-2.5 text-right whitespace-nowrap">
                  MRP (৳)
                </th>
                <th className="sticky top-0 z-20 w-[76px] bg-sky-50 border-b border-slate-300 px-2 py-2.5 text-center whitespace-nowrap">
                  Edit
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-sm text-slate-600">
                    No matching products found.
                  </td>
                </tr>
              ) : (
                pagination.paginatedItems.map(({ product, entry }, idx) => {
                  const isEditing = editingSl === product.sl;
                  return (
                    <tr
                      key={product.sl}
                      className={
                        isEditing
                          ? 'bg-blue-50/70'
                          : idx % 2 === 0
                            ? 'bg-white hover:bg-sky-50/60'
                            : 'bg-slate-50/70 hover:bg-sky-50/60'
                      }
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

                      {/* TP */}
                      <td className="border-b border-r border-slate-200 px-2 py-1.5 text-right font-mono-num whitespace-nowrap">
                        {isEditing ? (
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            aria-label={`TP for ${product.name}`}
                            value={draft.tp}
                            onChange={(e) => handleDraftTpOrVatChange('tp', e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') saveEdit(product.sl);
                              if (e.key === 'Escape') cancelEdit();
                            }}
                            className="w-[88px] rounded border border-blue-400 bg-white px-1.5 py-1 text-right text-xs text-black focus:outline-none focus:ring-1 focus:ring-blue-500"
                          />
                        ) : (
                          <span className={entry.tp > 0 ? 'font-medium text-black' : 'text-slate-400'}>
                            {formatPrice(entry.tp)}
                          </span>
                        )}
                      </td>

                      {/* VAT */}
                      <td className="border-b border-r border-slate-200 px-2 py-1.5 text-right font-mono-num whitespace-nowrap">
                        {isEditing ? (
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            aria-label={`VAT for ${product.name}`}
                            value={draft.vat}
                            onChange={(e) => handleDraftTpOrVatChange('vat', e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') saveEdit(product.sl);
                              if (e.key === 'Escape') cancelEdit();
                            }}
                            className="w-[82px] rounded border border-blue-400 bg-white px-1.5 py-1 text-right text-xs text-black focus:outline-none focus:ring-1 focus:ring-blue-500"
                          />
                        ) : (
                          <span className={entry.vat > 0 ? 'font-medium text-black' : 'text-slate-400'}>
                            {formatPrice(entry.vat)}
                          </span>
                        )}
                      </td>

                      {/* TP + VAT */}
                      <td className="border-b border-r border-slate-200 px-2 py-1.5 text-right font-mono-num whitespace-nowrap">
                        {isEditing ? (
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            aria-label={`TP + VAT for ${product.name}`}
                            value={draft.tpVat}
                            onChange={(e) => setDraft((p) => ({ ...p, tpVat: e.target.value }))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') saveEdit(product.sl);
                              if (e.key === 'Escape') cancelEdit();
                            }}
                            className="w-[94px] rounded border border-blue-400 bg-white px-1.5 py-1 text-right text-xs font-semibold text-black focus:outline-none focus:ring-1 focus:ring-blue-500"
                          />
                        ) : (
                          <span className={entry.tpVat > 0 ? 'font-bold text-blue-700' : 'text-slate-400'}>
                            {formatPrice(entry.tpVat)}
                          </span>
                        )}
                      </td>

                      {/* MRP */}
                      <td className="border-b border-r border-slate-200 px-2 py-1.5 text-right font-mono-num whitespace-nowrap">
                        {isEditing ? (
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            aria-label={`MRP for ${product.name}`}
                            value={draft.mrp}
                            onChange={(e) => setDraft((p) => ({ ...p, mrp: e.target.value }))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') saveEdit(product.sl);
                              if (e.key === 'Escape') cancelEdit();
                            }}
                            className="w-[88px] rounded border border-blue-400 bg-white px-1.5 py-1 text-right text-xs text-black focus:outline-none focus:ring-1 focus:ring-blue-500"
                          />
                        ) : (
                          <span className={entry.mrp > 0 ? 'font-semibold text-black' : 'text-slate-400'}>
                            {formatPrice(entry.mrp)}
                          </span>
                        )}
                      </td>

                      {/* Edit Action */}
                      <td className="border-b border-slate-200 px-2 py-1.5 text-center whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => saveEdit(product.sl)}
                              title="Save price"
                              aria-label={`Save price for ${product.name}`}
                              className="inline-flex h-6 w-6 items-center justify-center rounded border border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={cancelEdit}
                              title="Cancel"
                              aria-label={`Cancel edit for ${product.name}`}
                              className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startEdit(product.sl)}
                            title={`Update price for ${product.name}`}
                            aria-label={`Update price for ${product.name}`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded border border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-600 hover:text-white transition-colors cursor-pointer"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="shrink-0 mt-auto z-20 border-t border-slate-200 bg-white shadow-[0_-2px_6px_rgba(15,23,42,0.06)]">
          <div className="flex items-center justify-between bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900">
            <span>
              Total Priced Products: {filledCount} / {rows.length}
            </span>
          </div>
          <TablePaginationBar
            totalItems={pagination.totalItems}
            page={pagination.page}
            pageSize={pagination.pageSize}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setPageSize}
          />
        </div>
      </div>
    </div>
  );
};
