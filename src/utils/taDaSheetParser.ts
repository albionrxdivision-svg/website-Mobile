import { extractDocxContent } from './salarySheetParser';

export interface ParsedTaDaRow {
  date: string; // YYYY-MM-DD (or empty to use fallback)
  code: string;
  name: string;
  designation: string;
  area: string;
  taAmount: number;
  daAmount: number;
  otherAmount: number;
  totalAmount: number;
  status: 'Paid' | 'Pending';
  note: string;
}

interface PosWord {
  x0: number;
  x1: number;
  y: number;
  text: string;
}

type TaDaColumnRole =
  | 'sl'
  | 'date'
  | 'code'
  | 'name'
  | 'designation'
  | 'area'
  | 'ta'
  | 'da'
  | 'other'
  | 'total'
  | 'status'
  | 'note';

interface PosColumnDef {
  role: TaDaColumnRole;
  x0: number;
  x1: number;
  cx: number;
  leftBound: number;
  rightBound: number;
  headerText: string;
}

const DESIGNATION_RE =
  /\b(RX[_\s-]?MPO|SR\.?\s*MPO|SR\.?\s*AM|SR\.?\s*ASM|SR\.?\s*RSM|SR\.?\s*EXECUTIVE|MPO|ASM|RSM|RSC|AM|DIC|DA|DGM|GM|PM|SE|AE|RM|ZM\/RSM|ZM|AREA\s*MANAGER|ZONAL\s*MANAGER|REGIONAL\s*MANAGER|DEPOT\s*IN\s*CHARGE|STORE\s*KEEPER|ACCOUNTANT|OFFICER|EXECUTIVE|MANAGER|CASHIER|DRIVER|PEON|GUARD|SECURITY|HELPER|SUPERVISOR|COORDINATOR|DELIVERY\s*ASSISTANT|MARKETING\s*OFFICER)\b/i;

const DATE_TOKEN_RE = /\b(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{2,4})\b/;
const ISO_DATE_RE = /\b(20\d{2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{1,2})\b/;

const SKIP_LINE_RE =
  /\b(grand\s*total|sub\s*total|page\s*total|net\s*total|^total\b|total\s*:|ta\s*\/\s*da\s*sheets?|tada\s*sheet|ta\s*&\s*da\s*statement|travel\s*allowance\s*bill|albion\s*(?:rx|laboratories)|rx\s*brand\s*division|region\s*:\s*rangpur|for\s+the\s+month\s+of|prepared\s*by|checked\s*by|verified\s*by|approved\s*by|received\s*by|signature|page\s+\d+)\b/i;

const BORDER_NOISE_RE = /^[|¦[\]{}\\~_—–]+$/;

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function normalizeDigits(raw: string): string {
  return (raw || '').replace(/[\u09E6-\u09EF]/g, (d) => String(d.charCodeAt(0) - 0x09e6));
}

function cleanText(raw: string): string {
  return normalizeDigits(raw)
    .replace(/[|¦]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanCellValue(raw: string): string {
  return normalizeDigits(raw)
    .replace(/^[|¦[\]{}\s]+|[|¦[\]{}\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeMoneyToken(raw: string): string {
  return normalizeDigits(raw)
    .replace(/[Oo](?=\d{2}\b|\d{3}\b|,)/g, '0')
    .replace(/,/g, '')
    .replace(/৳/g, '')
    .replace(/\b(?:bdt|tk\.?|taka)\b/gi, '')
    .replace(/^[|¦[\]{}()]+|[|¦[\]{}().]+$/g, '')
    .trim();
}

function parseMoney(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = normalizeMoneyToken(raw);
  if (!cleaned || cleaned === '-' || cleaned === '--') return null;
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? round2(Math.max(0, n)) : null;
}

function isPureMoneyToken(raw: string): boolean {
  const s = normalizeMoneyToken(raw);
  return /^-?\d+(?:\.\d{1,2})?$/.test(s);
}

function normalizeDateToIso(raw: string, fallbackDate: string): string {
  const text = normalizeDigits(raw || '').trim();
  if (!text) return fallbackDate;

  const isoMatch = ISO_DATE_RE.exec(text);
  if (isoMatch) {
    const y = Number.parseInt(isoMatch[1], 10);
    const m = Number.parseInt(isoMatch[2], 10);
    const d = Number.parseInt(isoMatch[3], 10);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  const dmyMatch = DATE_TOKEN_RE.exec(text);
  if (dmyMatch) {
    const d = Number.parseInt(dmyMatch[1], 10);
    const m = Number.parseInt(dmyMatch[2], 10);
    let y = Number.parseInt(dmyMatch[3], 10);
    if (y < 100) y += 2000;
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  return fallbackDate;
}

function classifyTaDaHeaderRole(rawLabel: string): TaDaColumnRole | null {
  const h = rawLabel
    .toLowerCase()
    .replace(/\(tk\.?\)|\(bdt\)|\(taka\)/g, '')
    .replace(/[^a-z0-9/+\s.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!h) return null;

  if (/^(?:sl\.?|s\/l|sn|s\.?n\.?|no\.?|serial|sr\.?)$/.test(h)) return 'sl';
  if (/\b(?:date|dt\.?|bill\s*date|tour\s*date|travel\s*date|visit\s*date)\b/.test(h)) {
    return 'date';
  }
  if (/\b(?:code|emp\.?\s*id|emp\.?\s*code|mpo\s*code|staff\s*id|pin|id\s*no)\b|^id$/.test(h)) {
    return 'code';
  }
  if (
    /\b(?:name|employee|staff|particulars|mpo\s*name)\b/.test(h) &&
    !/area|am\s*name|depot|zone|bank/.test(h)
  ) {
    return 'name';
  }
  if (/\b(?:desg\.?|desig\.?|designation|post|role|rank|position)\b/.test(h)) {
    return 'designation';
  }
  if (/\b(?:area|territory|market|zone|hq|depot|region|station|location|route|place)\b/.test(h)) {
    return 'area';
  }
  if (
    /\b(?:total\s*ta\s*\/?\s*da|total\s*amount|net\s*total|net\s*payable|amount\s*payable|grand\s*total|total|payable|net\s*pay|amount)\b/.test(
      h
    ) &&
    !/\bother\b/.test(h)
  ) {
    return 'total';
  }
  if (
    /\b(?:other|others|misc\.?|miscellaneous|mobile|phone|internet|data|bonus|extra|postage|courier|printing|stationery|medical)\b/.test(
      h
    )
  ) {
    return 'other';
  }
  if (/\b(?:da|d\.?a\.?|daily\s*allowance|daily|food|lunch|meal|hotel|lodging|allowance)\b/.test(h)) {
    return 'da';
  }
  if (
    /\b(?:ta|t\.?a\.?|travel\s*allowance|travel|transport|conveyance|fare|bus|rickshaw|fuel|petrol|octane|bike|motor\s*cycle|mileage|hq\s*ta)\b/.test(
      h
    )
  ) {
    return 'ta';
  }
  if (/\b(?:status|paid|payment\s*status)\b/.test(h)) return 'status';
  if (/\b(?:remarks?|notes?|comment|purpose|description|details|account|a\/c|bank|bkash|nagad)\b/.test(h)) {
    return 'note';
  }
  return null;
}

function getHeaderScore(roles: Array<TaDaColumnRole | null>): number {
  let score = 0;
  const seen = new Set<TaDaColumnRole>();
  for (const r of roles) {
    if (!r || seen.has(r)) continue;
    seen.add(r);
    if (r === 'ta' || r === 'da' || r === 'total') score += 3;
    else if (r === 'code' || r === 'name' || r === 'other' || r === 'date') score += 2;
    else score += 1;
  }
  const hasIdentity = seen.has('name') || seen.has('code');
  const hasMoney = seen.has('ta') || seen.has('da') || seen.has('other') || seen.has('total');
  return hasIdentity && hasMoney ? score : 0;
}

function groupWordsIntoRows(words: PosWord[], yTolerance: number): PosWord[][] {
  if (words.length === 0) return [];
  const sorted = [...words].sort((a, b) => (Math.abs(a.y - b.y) > yTolerance ? a.y - b.y : a.x0 - b.x0));
  const rows: PosWord[][] = [];
  for (const w of sorted) {
    const lastRow = rows[rows.length - 1];
    if (!lastRow || Math.abs(lastRow[0].y - w.y) > yTolerance) {
      rows.push([w]);
    } else {
      lastRow.push(w);
    }
  }
  for (const r of rows) {
    r.sort((a, b) => a.x0 - b.x0);
  }
  return rows;
}

function mergeWordsToCells(row: PosWord[], gapThreshold: number): Array<{
  x0: number;
  x1: number;
  cx: number;
  text: string;
}> {
  const cells: Array<{ x0: number; x1: number; cx: number; text: string }> = [];
  for (const w of row) {
    const cleaned = w.text.trim();
    if (!cleaned || BORDER_NOISE_RE.test(cleaned)) continue;
    const prev = cells[cells.length - 1];
    if (!prev || w.x0 - prev.x1 > gapThreshold) {
      cells.push({ x0: w.x0, x1: w.x1, cx: (w.x0 + w.x1) / 2, text: cleaned });
    } else {
      prev.text = `${prev.text} ${cleaned}`.replace(/\s+/g, ' ').trim();
      prev.x1 = Math.max(prev.x1, w.x1);
      prev.cx = (prev.x0 + prev.x1) / 2;
    }
  }
  return cells;
}

function buildColumnBounds(
  cols: Array<{ role: TaDaColumnRole; x0: number; x1: number; cx: number; headerText: string }>
): PosColumnDef[] {
  const sorted = [...cols].sort((a, b) => a.cx - b.cx);
  return sorted.map((col, idx) => {
    const prev = sorted[idx - 1];
    const next = sorted[idx + 1];
    const leftBound = prev ? (prev.x1 + col.x0) / 2 : -Infinity;
    const rightBound = next ? (col.x1 + next.x0) / 2 : Infinity;
    return { ...col, leftBound, rightBound };
  });
}

function findHeaderColumnsInPosRows(
  posRows: PosWord[][],
  gapThreshold: number
): { headerEndIdx: number; columns: PosColumnDef[] } | null {
  let bestScore = 0;
  let bestEndIdx = -1;
  let bestCols: PosColumnDef[] = [];

  const limit = Math.min(posRows.length, 30);
  for (let i = 0; i < limit; i += 1) {
    const topCells = mergeWordsToCells(posRows[i], gapThreshold);
    if (topCells.length < 3) continue;

    const topRoles = topCells.map((c) => classifyTaDaHeaderRole(c.text));
    const singleScore = getHeaderScore(topRoles);
    if (singleScore > bestScore) {
      const cols = topCells
        .map((c, idx) => {
          const role = topRoles[idx];
          return role ? { role, x0: c.x0, x1: c.x1, cx: c.cx, headerText: c.text } : null;
        })
        .filter((v): v is NonNullable<typeof v> => v !== null);
      bestScore = singleScore;
      bestEndIdx = i;
      bestCols = buildColumnBounds(cols);
    }

    if (i + 1 < limit) {
      const nextCells = mergeWordsToCells(posRows[i + 1], gapThreshold);
      const nextLineText = nextCells.map((c) => c.text).join(' ');
      if (
        nextCells.length > 0 &&
        nextCells.length <= topCells.length + 2 &&
        !DATE_TOKEN_RE.test(nextLineText) &&
        !/\d{1,3},\d{3}/.test(nextLineText)
      ) {
        const merged = topCells.map((tc) => ({ ...tc }));
        for (const nc of nextCells) {
          let nearestIdx = -1;
          let nearestDist = Infinity;
          for (let j = 0; j < merged.length; j += 1) {
            const m = merged[j];
            const overlap = Math.min(m.x1, nc.x1) - Math.max(m.x0, nc.x0);
            const dist = overlap > -4 ? 0 : Math.abs(m.cx - nc.cx);
            if (dist < nearestDist) {
              nearestDist = dist;
              nearestIdx = j;
            }
          }
          if (nearestIdx >= 0 && nearestDist < 55) {
            const target = merged[nearestIdx];
            target.text = `${target.text} ${nc.text}`.replace(/\s+/g, ' ').trim();
            target.x0 = Math.min(target.x0, nc.x0);
            target.x1 = Math.max(target.x1, nc.x1);
            target.cx = (target.x0 + target.x1) / 2;
          }
        }
        const mergedRoles = merged.map((c) => classifyTaDaHeaderRole(c.text));
        const mergedScore = getHeaderScore(mergedRoles);
        if (mergedScore >= bestScore && mergedScore >= singleScore && mergedScore >= 7) {
          const cols = merged
            .map((c, idx) => {
              const role = mergedRoles[idx];
              return role ? { role, x0: c.x0, x1: c.x1, cx: c.cx, headerText: c.text } : null;
            })
            .filter((v): v is NonNullable<typeof v> => v !== null);
          if (cols.length >= 4) {
            bestScore = mergedScore;
            bestEndIdx = i + 1;
            bestCols = buildColumnBounds(cols);
          }
        }
      }
    }
  }

  return bestEndIdx >= 0 && bestCols.length >= 3
    ? { headerEndIdx: bestEndIdx, columns: bestCols }
    : null;
}

function assignWordsToColumns(row: PosWord[], columns: PosColumnDef[]): Map<TaDaColumnRole, string[]> {
  const buckets = new Map<TaDaColumnRole, string[]>();
  const addTo = (role: TaDaColumnRole, text: string) => {
    const clean = cleanCellValue(text);
    if (!clean) return;
    const arr = buckets.get(role);
    if (arr) arr.push(clean);
    else buckets.set(role, [clean]);
  };

  for (const w of row) {
    const txt = w.text.trim();
    if (!txt || BORDER_NOISE_RE.test(txt)) continue;
    const cx = (w.x0 + w.x1) / 2;

    let chosenIdx = columns.findIndex((col) => cx >= col.leftBound && cx < col.rightBound);
    if (chosenIdx < 0) {
      let bestDist = Infinity;
      for (let i = 0; i < columns.length; i += 1) {
        const d = Math.abs(cx - columns[i].cx);
        if (d < bestDist) {
          bestDist = d;
          chosenIdx = i;
        }
      }
    }
    let chosen = chosenIdx >= 0 ? columns[chosenIdx] : undefined;
    if (
      chosen &&
      (chosen.role === 'total' || chosen.role === 'ta' || chosen.role === 'da' || chosen.role === 'other') &&
      !isPureMoneyToken(txt) &&
      /[A-Za-z]/.test(txt) &&
      columns[chosenIdx + 1]?.role === 'note'
    ) {
      chosen = columns[chosenIdx + 1];
    }
    if (
      chosen &&
      chosen.role === 'code' &&
      /[A-Za-z]{2,}/.test(txt) &&
      !/\d/.test(txt) &&
      columns[chosenIdx + 1]?.role === 'name'
    ) {
      chosen = columns[chosenIdx + 1];
    }
    if (chosen) addTo(chosen.role, txt);
  }
  return buckets;
}

function parsePositionedRows(
  posRows: PosWord[][],
  gapThreshold: number,
  fallbackDate: string,
  initialHeader?: { headerEndIdx: number; columns: PosColumnDef[] }
): { rows: ParsedTaDaRow[]; header?: { headerEndIdx: number; columns: PosColumnDef[] } } {
  const header = initialHeader ?? findHeaderColumnsInPosRows(posRows, gapThreshold);
  if (!header) return { rows: [] };

  const startIdx = initialHeader ? 0 : header.headerEndIdx + 1;
  const cols = header.columns;
  const results: ParsedTaDaRow[] = [];

  for (let i = startIdx; i < posRows.length; i += 1) {
    const rowWords = posRows[i];
    if (!rowWords || rowWords.length === 0) continue;

    const fullText = cleanText(rowWords.map((w) => w.text).join(' '));
    if (!fullText) continue;

    if (/^(?:grand\s*total|prepared\s*by|checked\s*by|approved\s*by)\b/i.test(fullText)) {
      if (/prepared\s*by|checked\s*by|approved\s*by/i.test(fullText)) break;
      continue;
    }
    if (SKIP_LINE_RE.test(fullText)) continue;

    const buckets = assignWordsToColumns(rowWords, cols);
    const getStr = (role: TaDaColumnRole) => cleanCellValue((buckets.get(role) || []).join(' '));
    const getSum = (role: TaDaColumnRole) => {
      const toks = buckets.get(role) || [];
      let sum = 0;
      let found = false;
      for (const tok of toks) {
        const v = parseMoney(tok);
        if (v !== null) {
          sum += v;
          found = true;
        }
      }
      return found ? round2(sum) : 0;
    };
    const getExplicitMoney = (role: TaDaColumnRole): number | null => {
      const joined = getStr(role);
      const direct = parseMoney(joined);
      if (direct !== null) return direct;
      const toks = buckets.get(role) || [];
      for (const tok of toks) {
        const v = parseMoney(tok);
        if (v !== null) return v;
      }
      return null;
    };

    const rawDate = getStr('date');
    let code = getStr('code').replace(/[^\w-]/g, '');
    let name = getStr('name');
    let designation = getStr('designation');
    const area = getStr('area');
    const statusRaw = getStr('status').toLowerCase();
    const note = getStr('note');

    if (
      /^(?:code|emp\.?\s*id|id)$/i.test(code) ||
      /^(?:name|employee|staff|ta|da)$/i.test(name) ||
      /^desg\.?$/i.test(designation)
    ) {
      continue;
    }

    if (!code && name) {
      const m = /^(\d{3,6})\s+([A-Za-z].*)$/.exec(name);
      if (m) {
        code = m[1];
        name = m[2].trim();
      }
    }
    if (code && !/\d/.test(code)) {
      if (!name) name = code;
      code = '';
    }

    const taAmount = getSum('ta');
    const daAmount = getSum('da');
    const otherAmount = getSum('other');
    const explicitTotal = getExplicitMoney('total');
    let finalTa = taAmount;
    const sumParts = round2(taAmount + daAmount + otherAmount);
    const totalAmount =
      explicitTotal !== null && explicitTotal > 0 ? explicitTotal : sumParts;
    if (explicitTotal !== null && explicitTotal > 0 && sumParts === 0) {
      finalTa = explicitTotal;
    }

    if (!name && !code && !designation && totalAmount === 0) {
      if (note && results.length > 0 && !/grand\s*total|prepared\s*by/i.test(note)) {
        const prev = results[results.length - 1];
        prev.note = prev.note ? `${prev.note} / ${note}` : note;
      }
      continue;
    }

    if (!name && !code) continue;
    if (/^(?:grand\s*total|sub\s*total|total)\b/i.test(name)) continue;
    if (totalAmount === 0 && !designation) continue;

    if (!designation && DESIGNATION_RE.test(name)) {
      const dm = DESIGNATION_RE.exec(name);
      if (dm) {
        designation = dm[1];
        name = name.replace(dm[0], '').replace(/\s+/g, ' ').trim();
      }
    }

    results.push({
      date: normalizeDateToIso(rawDate, fallbackDate),
      code,
      name,
      designation,
      area,
      taAmount: finalTa,
      daAmount,
      otherAmount,
      totalAmount,
      status: statusRaw.includes('paid') ? 'Paid' : 'Pending',
      note,
    });
  }

  return { rows: results, header };
}

function enhanceCanvasContrast(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  try {
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const boosted = gray > 218 ? 255 : Math.max(0, Math.min(255, (gray - 18) * 1.15));
      d[i] = boosted;
      d[i + 1] = boosted;
      d[i + 2] = boosted;
    }
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Skip pixel enhancement if tainted
  }
}

async function preprocessImageToCanvas(source: File): Promise<HTMLCanvasElement> {
  let imgWidth = 0;
  let imgHeight = 0;
  let drawSource: CanvasImageSource;
  let cleanup: (() => void) | undefined;

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(source);
    imgWidth = bitmap.width;
    imgHeight = bitmap.height;
    drawSource = bitmap;
    cleanup = () => bitmap.close();
  } else {
    const url = URL.createObjectURL(source);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load image for OCR.'));
      el.src = url;
    });
    imgWidth = img.naturalWidth || img.width;
    imgHeight = img.naturalHeight || img.height;
    drawSource = img;
    cleanup = () => URL.revokeObjectURL(url);
  }

  try {
    const targetScale = imgWidth > 0 ? Math.min(3, Math.max(1, 2400 / imgWidth)) : 1;
    const width = Math.min(3200, Math.max(1, Math.round(imgWidth * targetScale)));
    const height = Math.min(4200, Math.max(1, Math.round(imgHeight * targetScale)));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable for OCR.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(drawSource, 0, 0, width, height);
    enhanceCanvasContrast(canvas);
    return canvas;
  } finally {
    cleanup?.();
  }
}

async function runOcrOnCanvas(
  canvas: HTMLCanvasElement,
  worker: Awaited<ReturnType<(typeof import('tesseract.js'))['createWorker']>>
): Promise<{ posRows: PosWord[][]; lines: string[] }> {
  const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
  const words: PosWord[] = [];

  if (Array.isArray(data.blocks)) {
    for (const block of data.blocks) {
      for (const para of block.paragraphs || []) {
        for (const line of para.lines || []) {
          for (const w of line.words || []) {
            const text = normalizeDigits((w.text || '').trim());
            if (!text || BORDER_NOISE_RE.test(text)) continue;
            const bbox = w.bbox;
            if (!bbox) continue;
            words.push({
              x0: bbox.x0,
              x1: bbox.x1,
              y: (bbox.y0 + bbox.y1) / 2,
              text,
            });
          }
        }
      }
    }
  }

  const lines = (data.text || '')
    .split(/\r?\n/)
    .map((l) => cleanText(l))
    .filter(Boolean);

  const yTol = Math.max(6, Math.min(18, Math.round(canvas.height * 0.0085)));
  const posRows = groupWordsIntoRows(words, yTol);
  return { posRows, lines };
}

interface GridColumnMap {
  sl: number;
  date: number;
  code: number;
  name: number;
  designation: number;
  area: number;
  ta: number[];
  da: number[];
  other: number[];
  total: number;
  status: number;
  note: number;
}

function detectHeaderRowInGrid(grid: string[][]): { headerEndIdx: number; map: GridColumnMap } | null {
  let bestEndIdx = -1;
  let bestScore = 0;
  let bestMap: GridColumnMap | null = null;

  const limit = Math.min(grid.length, 25);
  for (let i = 0; i < limit; i += 1) {
    const row = grid[i];
    if (!row || row.length < 3) continue;

    const tryBuild = (labels: string[]) => {
      const map: GridColumnMap = {
        sl: -1,
        date: -1,
        code: -1,
        name: -1,
        designation: -1,
        area: -1,
        ta: [],
        da: [],
        other: [],
        total: -1,
        status: -1,
        note: -1,
      };
      const roles: Array<TaDaColumnRole | null> = [];
      for (let c = 0; c < labels.length; c += 1) {
        const role = classifyTaDaHeaderRole(labels[c]);
        roles.push(role);
        if (role === 'sl' && map.sl === -1) map.sl = c;
        else if (role === 'date' && map.date === -1) map.date = c;
        else if (role === 'code' && map.code === -1) map.code = c;
        else if (role === 'name' && map.name === -1) map.name = c;
        else if (role === 'designation' && map.designation === -1) map.designation = c;
        else if (role === 'area' && map.area === -1) map.area = c;
        else if (role === 'ta') map.ta.push(c);
        else if (role === 'da') map.da.push(c);
        else if (role === 'other') map.other.push(c);
        else if (role === 'total' && map.total === -1) map.total = c;
        else if (role === 'status' && map.status === -1) map.status = c;
        else if (role === 'note' && map.note === -1) map.note = c;
      }
      return { map, score: getHeaderScore(roles) };
    };

    const single = tryBuild(row);
    if (single.score > bestScore) {
      bestScore = single.score;
      bestEndIdx = i;
      bestMap = single.map;
    }

    if (i + 1 < limit && grid[i + 1] && grid[i + 1].length >= 2) {
      const next = grid[i + 1];
      const nextJoined = next.join(' ');
      if (!DATE_TOKEN_RE.test(nextJoined) && !/\d{1,3},\d{3}/.test(nextJoined)) {
        const maxLen = Math.max(row.length, next.length);
        const merged = Array.from({ length: maxLen }, (_, c) =>
          `${row[c] || ''} ${next[c] || ''}`.replace(/\s+/g, ' ').trim()
        );
        const combined = tryBuild(merged);
        if (combined.score >= bestScore && combined.score > single.score) {
          bestScore = combined.score;
          bestEndIdx = i + 1;
          bestMap = combined.map;
        }
      }
    }
  }

  return bestEndIdx >= 0 && bestMap ? { headerEndIdx: bestEndIdx, map: bestMap } : null;
}

function parseRowsWithGridMap(
  grid: string[][],
  headerEndIdx: number,
  map: GridColumnMap,
  fallbackDate: string
): ParsedTaDaRow[] {
  const results: ParsedTaDaRow[] = [];

  for (let i = headerEndIdx + 1; i < grid.length; i += 1) {
    const row = grid[i];
    if (!row || row.length === 0) continue;
    const joined = row.join(' ').trim();
    if (!joined || SKIP_LINE_RE.test(joined)) continue;

    const getCell = (idx: number) => (idx >= 0 && idx < row.length ? cleanCellValue(row[idx]) : '');
    const sumCols = (idxs: number[]) =>
      round2(idxs.reduce((acc, idx) => acc + (parseMoney(getCell(idx)) ?? 0), 0));

    const date = normalizeDateToIso(getCell(map.date), fallbackDate);
    let code = getCell(map.code);
    let name = getCell(map.name);
    let designation = getCell(map.designation);
    const area = getCell(map.area);
    const statusRaw = getCell(map.status).toLowerCase();
    const note = getCell(map.note);

    if (
      /^(?:code|emp\.?\s*id|id)$/i.test(code) ||
      /^(?:name|employee\s*name|staff\s*name)$/i.test(name)
    ) {
      continue;
    }

    if (!code && name) {
      const m = /^(\d{3,6})\s+([A-Za-z].*)$/.exec(name);
      if (m) {
        code = m[1];
        name = m[2].trim();
      }
    }
    if (code && !name) {
      const m = /^(\d{3,6})\s+([A-Za-z].*)$/.exec(code);
      if (m) {
        code = m[1];
        name = m[2].trim();
      }
    }

    if (!name && !code) continue;
    if (/^total\b|^sub\s*total\b|^grand\s*total\b/i.test(name || code)) continue;
    if (!name && /^\d+$/.test(code)) continue;

    let taAmount = sumCols(map.ta);
    const daAmount = sumCols(map.da);
    const otherAmount = sumCols(map.other);
    const explicitTotal = parseMoney(getCell(map.total));
    const sumParts = round2(taAmount + daAmount + otherAmount);
    const totalAmount =
      explicitTotal !== null && explicitTotal > 0 ? explicitTotal : sumParts;
    if (explicitTotal !== null && explicitTotal > 0 && sumParts === 0) {
      taAmount = explicitTotal;
    }

    if (totalAmount === 0 && !designation && !code) continue;

    if (!designation && DESIGNATION_RE.test(name)) {
      const dm = DESIGNATION_RE.exec(name);
      if (dm) designation = dm[1];
    }

    results.push({
      date,
      code,
      name,
      designation,
      area,
      taAmount,
      daAmount,
      otherAmount,
      totalAmount,
      status: statusRaw.includes('paid') ? 'Paid' : 'Pending',
      note,
    });
  }

  return results;
}

function splitIdentityPart(leftRaw: string): {
  code: string;
  name: string;
  designation: string;
  area: string;
} | null {
  const left = cleanText(leftRaw);
  if (!left || !/[A-Za-z]{2,}/.test(left)) return null;
  const tokens = left.split(/\s+/);

  let code = '';
  let startIdx = 0;
  if (tokens.length >= 2 && /^\d{1,3}\.?$/.test(tokens[0]) && /^\d{3,6}$/.test(tokens[1])) {
    code = tokens[1];
    startIdx = 2;
  } else if (/^\d{3,6}$/.test(tokens[0])) {
    code = tokens[0];
    startIdx = 1;
  } else if (tokens.length >= 2 && /^\d{1,3}\.?$/.test(tokens[0]) && /[A-Za-z]/.test(tokens[1])) {
    startIdx = 1;
  }

  const restText = tokens.slice(startIdx).join(' ').trim();
  if (!restText || !/[A-Za-z]{2,}/.test(restText)) return null;

  let name = restText;
  let designation = '';
  let area = '';

  const dm = DESIGNATION_RE.exec(restText);
  if (dm && dm.index !== undefined) {
    designation = dm[1].trim();
    const before = restText.slice(0, dm.index).replace(/[-,|/]+$/, '').trim();
    const after = restText
      .slice(dm.index + dm[0].length)
      .replace(/^[-,|/]+/, '')
      .trim();
    if (before) name = before;
    if (after) area = after;
  }

  if (/^(?:total|grand|sub)\b/i.test(name)) return null;
  return { code, name, designation, area };
}

function assignTaDaAmounts(moneyNums: number[]): {
  taAmount: number;
  daAmount: number;
  otherAmount: number;
  totalAmount: number;
} {
  let taAmount = 0;
  let daAmount = 0;
  let otherAmount = 0;
  let totalAmount = 0;

  if (moneyNums.length === 1) {
    taAmount = moneyNums[0];
    totalAmount = moneyNums[0];
  } else if (moneyNums.length === 2) {
    taAmount = moneyNums[0];
    daAmount = moneyNums[1];
    totalAmount = round2(taAmount + daAmount);
  } else if (moneyNums.length === 3) {
    const [a, b, c] = moneyNums;
    if (Math.abs(a + b - c) <= 5) {
      // TA | DA | Total
      taAmount = a;
      daAmount = b;
      totalAmount = c;
    } else {
      // TA | DA | Other
      taAmount = a;
      daAmount = b;
      otherAmount = c;
      totalAmount = round2(a + b + c);
    }
  } else if (moneyNums.length >= 4) {
    const [a, b, c, d] = moneyNums;
    if (Math.abs(a + b + c - d) <= 5) {
      taAmount = a;
      daAmount = b;
      otherAmount = c;
      totalAmount = d;
    } else {
      taAmount = a;
      daAmount = b;
      otherAmount = c;
      totalAmount = moneyNums[moneyNums.length - 1];
    }
  }

  return {
    taAmount: round2(taAmount),
    daAmount: round2(daAmount),
    otherAmount: round2(otherAmount),
    totalAmount: round2(totalAmount),
  };
}

function parseRowsHeuristically(lines: string[], fallbackDate: string): ParsedTaDaRow[] {
  const results: ParsedTaDaRow[] = [];

  for (const rawLine of lines) {
    const line = cleanText(rawLine.replace(/[[\]{}]/g, ' '));
    if (!line || line.length < 6 || SKIP_LINE_RE.test(line)) continue;

    // Extract optional leading or inline date
    let date = fallbackDate;
    let workingLine = line;
    const isoMatch = ISO_DATE_RE.exec(line);
    const dmyMatch = DATE_TOKEN_RE.exec(line);
    if (isoMatch) {
      date = normalizeDateToIso(isoMatch[0], fallbackDate);
      workingLine = line.replace(isoMatch[0], ' ').replace(/\s+/g, ' ').trim();
    } else if (dmyMatch) {
      date = normalizeDateToIso(dmyMatch[0], fallbackDate);
      workingLine = line.replace(dmyMatch[0], ' ').replace(/\s+/g, ' ').trim();
    }

    const tokens = workingLine.split(/\s+/);
    const trailingNumbers: number[] = [];
    let cutIdx = tokens.length;
    let status: 'Paid' | 'Pending' = 'Pending';
    let note = '';

    while (cutIdx > 0) {
      const t = tokens[cutIdx - 1];
      if (/^(?:paid|pending|unpaid|due|sent|disbursed)$/i.test(t)) {
        if (/^(?:paid|sent|disbursed)$/i.test(t)) status = 'Paid';
        cutIdx -= 1;
        continue;
      }
      if (isPureMoneyToken(t)) {
        const val = parseMoney(t);
        if (val !== null) {
          trailingNumbers.unshift(val);
          cutIdx -= 1;
          continue;
        }
      }
      if (trailingNumbers.length === 0 && /^01\d{9}$/.test(t)) {
        note = t;
        cutIdx -= 1;
        continue;
      }
      break;
    }

    if (trailingNumbers.length === 0) continue;
    const moneyNums = trailingNumbers.filter((n) => n >= 0 && n < 5_000_000);
    if (moneyNums.length === 0 || Math.max(...moneyNums) < 10) continue;

    const identity = splitIdentityPart(tokens.slice(0, cutIdx).join(' '));
    if (!identity) continue;

    const amounts = assignTaDaAmounts(moneyNums);
    results.push({
      date,
      ...identity,
      ...amounts,
      status,
      note,
    });
  }

  return results;
}

function parseTaDaRowsFromGridAndLines(
  grid: string[][],
  lines: string[],
  fallbackDate: string
): ParsedTaDaRow[] {
  const headerInfo = detectHeaderRowInGrid(grid);
  if (headerInfo) {
    const mapped = parseRowsWithGridMap(grid, headerInfo.headerEndIdx, headerInfo.map, fallbackDate);
    if (mapped.length > 0) return mapped;
  }
  return parseRowsHeuristically(lines, fallbackDate);
}

async function extractAndParsePdf(file: File, fallbackDate: string): Promise<ParsedTaDaRow[]> {
  const [pdfjsLib, workerMod] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;

  let totalChars = 0;
  const allRows: ParsedTaDaRow[] = [];
  const allLines: string[] = [];
  let activeHeader: { headerEndIdx: number; columns: PosColumnDef[] } | undefined;

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const words: PosWord[] = [];

    for (const rawItem of content.items) {
      if (!('str' in rawItem)) continue;
      const str = normalizeDigits(rawItem.str || '').trim();
      if (!str || BORDER_NOISE_RE.test(str)) continue;
      const transform = rawItem.transform as number[] | undefined;
      const x0 = Number(transform?.[4] ?? 0);
      const y = viewport.height - Number(transform?.[5] ?? 0);
      const width = Math.max(Number((rawItem as { width?: number }).width ?? 0), str.length * 3.5);
      words.push({ x0, x1: x0 + width, y, text: str });
      totalChars += str.length;
    }

    if (words.length === 0) continue;

    const posRows = groupWordsIntoRows(words, 4.2);
    for (const r of posRows) {
      allLines.push(cleanText(r.map((w) => w.text).join(' ')));
    }

    const pageHeader = findHeaderColumnsInPosRows(posRows, 8);
    if (pageHeader) {
      activeHeader = pageHeader;
      allRows.push(...parsePositionedRows(posRows, 8, fallbackDate, pageHeader).rows);
    } else if (activeHeader) {
      allRows.push(...parsePositionedRows(posRows, 8, fallbackDate, activeHeader).rows);
    }
  }

  if (allRows.length > 0) return allRows;

  if (totalChars >= 30) {
    const heuristic = parseRowsHeuristically(allLines, fallbackDate);
    if (heuristic.length > 0) return heuristic;
  }

  if (totalChars < 30 && typeof document !== 'undefined') {
    const { createWorker, PSM } = await import('tesseract.js');
    const worker = await createWorker('eng');
    try {
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.AUTO,
        preserve_interword_spaces: '1',
      });
      const ocrRows: ParsedTaDaRow[] = [];
      const ocrLines: string[] = [];
      let ocrHeader: { headerEndIdx: number; columns: PosColumnDef[] } | undefined;
      const maxPages = Math.min(pdf.numPages, 10);

      for (let pageNum = 1; pageNum <= maxPages; pageNum += 1) {
        const page = await pdf.getPage(pageNum);
        const viewport = page.getViewport({ scale: 2.5 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.min(3200, Math.ceil(viewport.width));
        canvas.height = Math.min(4200, Math.ceil(viewport.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        enhanceCanvasContrast(canvas);

        const { posRows, lines } = await runOcrOnCanvas(canvas, worker);
        ocrLines.push(...lines);

        const pageHeader = findHeaderColumnsInPosRows(posRows, 18);
        if (pageHeader) {
          ocrHeader = pageHeader;
          ocrRows.push(...parsePositionedRows(posRows, 18, fallbackDate, pageHeader).rows);
        } else if (ocrHeader) {
          ocrRows.push(...parsePositionedRows(posRows, 18, fallbackDate, ocrHeader).rows);
        }
      }

      if (ocrRows.length > 0) return ocrRows;
      return parseRowsHeuristically(ocrLines, fallbackDate);
    } finally {
      await worker.terminate();
    }
  }

  return [];
}

async function extractAndParseImage(file: File, fallbackDate: string): Promise<ParsedTaDaRow[]> {
  const { createWorker, PSM } = await import('tesseract.js');
  const canvas = await preprocessImageToCanvas(file);
  const worker = await createWorker('eng');
  try {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.AUTO,
      preserve_interword_spaces: '1',
    });
    const { posRows, lines } = await runOcrOnCanvas(canvas, worker);
    const parsedByPos = parsePositionedRows(posRows, 18, fallbackDate);
    if (parsedByPos.rows.length > 0) return parsedByPos.rows;

    const reconstructedLines = posRows.map((r) => cleanText(r.map((w) => w.text).join(' ')));
    const heuristicFromPos = parseRowsHeuristically(reconstructedLines, fallbackDate);
    if (heuristicFromPos.length > 0) return heuristicFromPos;
    return parseRowsHeuristically(lines, fallbackDate);
  } finally {
    await worker.terminate();
  }
}

export async function scanTaDaSheetFile(
  file: File,
  fallbackDate: string
): Promise<ParsedTaDaRow[]> {
  const lowerName = file.name.toLowerCase();
  const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');
  const isDocx =
    lowerName.endsWith('.docx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const isLegacyDoc = lowerName.endsWith('.doc') && !isDocx;
  const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(lowerName);

  if (isLegacyDoc) {
    throw new Error('Legacy .doc format is not supported. Please save as .docx or .pdf.');
  }
  if (!isDocx && !isPdf && !isImage) {
    throw new Error('Please upload a PDF, Picture (PNG/JPG/WebP), or DOCX file.');
  }

  if (isDocx) {
    const { text, tables, lines } = await extractDocxContent(file);
    if (!text.trim()) {
      throw new Error('No readable text or table found inside this DOCX file.');
    }
    for (const tbl of tables) {
      const parsed = parseTaDaRowsFromGridAndLines(
        tbl,
        tbl.map((r) => r.join(' | ')),
        fallbackDate
      );
      if (parsed.length > 0) return parsed;
    }
    return parseTaDaRowsFromGridAndLines(
      lines.map((l) => l.split(/\s*\|\s*/)),
      lines,
      fallbackDate
    );
  }

  if (isPdf) {
    return extractAndParsePdf(file, fallbackDate);
  }

  return extractAndParseImage(file, fallbackDate);
}
