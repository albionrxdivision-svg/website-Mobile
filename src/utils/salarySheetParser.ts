import JSZip from 'jszip';

export interface ParsedSalaryRow {
  code: string;
  name: string;
  designation: string;
  area: string;
  basicSalary: number;
  allowance: number;
  deduction: number;
  netSalary: number;
  status: 'Paid' | 'Pending';
  note: string;
}

export interface ParsedSalarySheetResult {
  rows: ParsedSalaryRow[];
  billMonth?: string; // YYYY-MM from header (e.g. Month Of Nov'26 -> 2026-11)
  regionDepot?: string; // Region/Depot from header (e.g. Region: Rangpur -> Rangpur)
}

const SALARY_MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function extractSalaryDocumentMetadata(lines: string[]): {
  billMonth?: string;
  regionDepot?: string;
} {
  let billMonth: string | undefined;
  let regionDepot: string | undefined;

  for (const rawLine of lines.slice(0, 18)) {
    const line = cleanText(rawLine);
    if (!line) continue;

    if (!regionDepot) {
      const m = /\b(?:region|depot|zone)\s*[:\-]\s*([A-Za-z][A-Za-z\s-]{1,30}?)(?:\s+(?:date|month|salary|sheet)|$)/i.exec(
        line
      );
      if (m) {
        const cleaned = m[1].replace(/\bdepot\b/gi, '').replace(/\s+/g, ' ').trim();
        if (cleaned && !/^(?:all|rx|brand|division)$/i.test(cleaned)) {
          regionDepot = cleaned
            .split(' ')
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
            .join(' ');
        }
      }
    }

    if (!billMonth) {
      const mm =
        /\b(?:month\s+of|for\s+the\s+month\s+of|salary\s+of)\s+([a-z]{3,9})['’\-\s,/]*(\d{2,4})\b/i.exec(
          line
        ) ||
        /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)['’\-\s,/]+(\d{2,4})\b/i.exec(
          line
        );
      if (mm) {
        const mNum = SALARY_MONTH_MAP[mm[1].toLowerCase()];
        let year = Number.parseInt(mm[2], 10);
        if (year < 100) year += 2000;
        if (mNum && year >= 2000 && year <= 2100) {
          billMonth = `${year}-${String(mNum).padStart(2, '0')}`;
        }
      }
    }
  }

  return { billMonth, regionDepot };
}

interface PosWord {
  x0: number;
  x1: number;
  y: number;
  text: string;
}

type ColumnRole =
  | 'sl'
  | 'code'
  | 'name'
  | 'designation'
  | 'area'
  | 'joiningDate'
  | 'sales'
  | 'basic'
  | 'allowance'
  | 'deduction'
  | 'net'
  | 'status'
  | 'note'
  | 'paymentDetails';

const DESIGNATION_RE =
  /\b(RX[_\s-]?MPO|SR\.?\s*MPO|SR\.?\s*AM|SR\.?\s*ASM|SR\.?\s*RSM|SR\.?\s*EXECUTIVE|MPO|ASM|RSM|RSC|AM|DIC|DA|DGM|GM|PM|SE|AE|RM|ZM\/RSM|ZM|AREA\s*MANAGER|ZONAL\s*MANAGER|REGIONAL\s*MANAGER|DEPOT\s*IN\s*CHARGE|STORE\s*KEEPER|ACCOUNTANT|OFFICER|EXECUTIVE|MANAGER|CASHIER|DRIVER|PEON|GUARD|SECURITY|HELPER|SUPERVISOR|COORDINATOR|DELIVERY\s*ASSISTANT|MARKETING\s*OFFICER)\b/i;

const DATE_TOKEN_RE = /\b\d{1,2}\s*[/\-.]\s*\d{1,2}\s*[/\-.]\s*\d{2,4}\b/;

const SKIP_LINE_RE =
  /\b(grand\s*total|sub\s*total|page\s*total|net\s*total|^total\b|total\s*:|salary\s*sheets?|salary\s*statement|salary\s*summary|albion\s*(?:[rd]x|laboratories)|[rd]x\s*brand\s*division|region\s*:\s*\w+|for\s+the\s+month\s+of|prepared\s*by|checked\s*by|verified\s*by|approved\s*by|received\s*by|signature|sr\.?\s*executive\s*\(accounts\)|moheuddin\s*rubel|page\s+\d+)\b/i;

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

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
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
  return Number.isFinite(n) ? round2(n) : null;
}

function isPureMoneyToken(raw: string): boolean {
  const s = normalizeMoneyToken(raw);
  return /^-?\d+(?:\.\d{1,2})?$/.test(s);
}

function classifyHeaderRole(rawLabel: string): ColumnRole | null {
  const h = rawLabel
    .toLowerCase()
    .replace(/\(tk\.?\)|\(bdt\)|\(taka\)/g, '')
    .replace(/[^a-z0-9/+\s.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!h) return null;

  if (/^(?:sl\.?|s\/l|sn|s\.?n\.?|no\.?|serial|sr\.?)$/.test(h)) return 'sl';
  if (/\b(?:joining\s*date|join\s*date|doj|date\s*of\s*joining|joining)\b/.test(h)) {
    return 'joiningDate';
  }
  if (/\b(?:payment\s*details?|pay\s*details?|disbursement\s*details?)\b/.test(h)) {
    return 'paymentDetails';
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
  if (/\b(?:area|territory|market|zone|hq|depot|region|station|location)\b/.test(h)) {
    return 'area';
  }
  // Ignore Sales / Target / Achievement so sales figures are never treated as salary
  if (/\b(?:sales|target|achievement|achv|total\s*sales|net\s*sales|gross\s*sales)\b/.test(h)) {
    return 'sales';
  }
  if (
    /\b(?:total\s*amount\s*payable|amount\s*payable|net\s*salary|net\s*payable|net\s*pay|payable\s*salary|total\s*payable|take\s*home|net\s*amount|payable)\b|^net$/.test(
      h
    )
  ) {
    return 'net';
  }
  if (
    /\b(?:deduction\s*salary|deduct|deduction|fine|advance|loan|absent|absence|less|tax|ait|pf|penalty|return\s*ded)\b/.test(
      h
    )
  ) {
    return 'deduction';
  }
  if (
    /\b(?:allowance|ta\/da|tada|ta\b|da\b|conveyance|mobile|incentive|bonus|house\s*rent|medical|other\s*all)\b/.test(
      h
    )
  ) {
    return 'allowance';
  }
  if (/\b(?:monthly\s*salary|basic\s*salary|fixed\s*salary|gross\s*salary|basic|fixed|gross|salary|monthly)\b/.test(h)) {
    return 'basic';
  }
  if (/\b(?:status|paid|payment\s*status)\b/.test(h)) return 'status';
  if (/\b(?:remarks?|notes?|comment|account|a\/c|bank|bkash|nagad)\b/.test(h)) {
    return 'note';
  }
  return null;
}

function getHeaderScore(roles: Array<ColumnRole | null>): number {
  let score = 0;
  const seen = new Set<ColumnRole>();
  for (const r of roles) {
    if (!r || seen.has(r)) continue;
    seen.add(r);
    if (r === 'net' || r === 'basic' || r === 'deduction') score += 3;
    else if (r === 'code' || r === 'name' || r === 'designation' || r === 'allowance') score += 2;
    else score += 1;
  }
  const hasIdentity = seen.has('name') || seen.has('code');
  const hasMoney = seen.has('basic') || seen.has('net') || seen.has('allowance');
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

interface PosColumnDef {
  role: ColumnRole;
  x0: number;
  x1: number;
  cx: number;
  leftBound: number;
  rightBound: number;
  headerText: string;
}

function buildColumnBounds(cols: Array<{ role: ColumnRole; x0: number; x1: number; cx: number; headerText: string }>): PosColumnDef[] {
  const sorted = [...cols].sort((a, b) => a.cx - b.cx);
  return sorted.map((col, idx) => {
    const prev = sorted[idx - 1];
    const next = sorted[idx + 1];
    // For wide text columns like Name / Remarks give generous midpoint boundaries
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

    // 1-row header attempt
    const topRoles = topCells.map((c) => classifyHeaderRole(c.text));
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

    // 2-row wrapped header attempt (e.g., "Monthly / Salary (Tk.)", "Deduction / Salary.", "Total Amount / Payable (Tk.)")
    if (i + 1 < limit) {
      const nextCells = mergeWordsToCells(posRows[i + 1], gapThreshold);
      const nextLineText = nextCells.map((c) => c.text).join(' ');
      // Only merge if next row looks like header continuation (no employee code + date + large money)
      if (
        nextCells.length > 0 &&
        nextCells.length <= topCells.length + 2 &&
        !DATE_TOKEN_RE.test(nextLineText) &&
        !/\d{1,3},\d{3}/.test(nextLineText)
      ) {
        const merged = topCells.map((tc) => ({ ...tc }));
        for (const nc of nextCells) {
          // Find closest top cell horizontally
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
        const mergedRoles = merged.map((c) => classifyHeaderRole(c.text));
        const mergedScore = getHeaderScore(mergedRoles);
        // Prefer 2-row merge when it adds score or resolves wrapped headers ("Monthly" -> "Monthly Salary (Tk.)")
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

function assignWordsToColumns(row: PosWord[], columns: PosColumnDef[]): Map<ColumnRole, string[]> {
  const buckets = new Map<ColumnRole, string[]>();
  const addTo = (role: ColumnRole, text: string) => {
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
    // Left-aligned text in a wide Remarks column can sit close to the right edge of the numeric Payable column
    if (
      chosen &&
      (chosen.role === 'net' || chosen.role === 'basic' || chosen.role === 'deduction') &&
      !isPureMoneyToken(txt) &&
      /[A-Za-z]/.test(txt) &&
      columns[chosenIdx + 1]?.role === 'note'
    ) {
      chosen = columns[chosenIdx + 1];
    }
    // Left-aligned text in Name column can sit right near a narrow blank Code column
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
  initialHeader?: { headerEndIdx: number; columns: PosColumnDef[] }
): { rows: ParsedSalaryRow[]; header?: { headerEndIdx: number; columns: PosColumnDef[] } } {
  const header = initialHeader ?? findHeaderColumnsInPosRows(posRows, gapThreshold);
  if (!header) return { rows: [] };

  const startIdx = initialHeader ? 0 : header.headerEndIdx + 1;
  const cols = header.columns;
  const results: ParsedSalaryRow[] = [];

  for (let i = startIdx; i < posRows.length; i += 1) {
    const rowWords = posRows[i];
    if (!rowWords || rowWords.length === 0) continue;

    const fullText = cleanText(rowWords.map((w) => w.text).join(' '));
    if (!fullText) continue;

    // Footer stop/skip
    if (/^(?:grand\s*total|prepared\s*by|checked\s*by|approved\s*by)\b/i.test(fullText)) {
      if (/prepared\s*by|checked\s*by|approved\s*by/i.test(fullText)) break;
      continue;
    }
    if (SKIP_LINE_RE.test(fullText)) continue;

    const buckets = assignWordsToColumns(rowWords, cols);
    const getStr = (role: ColumnRole) => cleanCellValue((buckets.get(role) || []).join(' '));
    const getSum = (role: ColumnRole) => {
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
    const getExplicitMoney = (role: ColumnRole): number | null => {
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

    let code = getStr('code').replace(/[^\w-]/g, '');
    let name = getStr('name');
    let designation = getStr('designation');
    const area = getStr('area');
    const statusRaw = getStr('status').toLowerCase();
    const note = getStr('note');

    // Ignore repeated header text on subsequent pages
    if (
      /^(?:code|emp\.?\s*id|id)$/i.test(code) ||
      /^(?:name|employee|staff|monthly|salary)$/i.test(name) ||
      /^desg\.?$/i.test(designation)
    ) {
      continue;
    }

    // Handle merged "2465 Biplob Roy" inside name
    if (!code && name) {
      const m = /^(\d{3,6})\s+([A-Za-z].*)$/.exec(name);
      if (m) {
        code = m[1];
        name = m[2].trim();
      }
    }

    // Clean stray non-digit OCR noise in code (like leading dot/bracket)
    if (code && !/\d/.test(code)) {
      if (!name) name = code;
      code = '';
    }

    const basicSalary = getSum('basic');
    const allowance = getSum('allowance');
    const deduction = getSum('deduction');
    const explicitNet = getExplicitMoney('net');
    const netSalary =
      explicitNet !== null ? explicitNet : round2(basicSalary + allowance - deduction);

    // Multi-line Remarks continuation (e.g. "(-) Bike Service Charges - 500" on next tiny row)
    if (!name && !code && !designation && basicSalary === 0 && netSalary === 0) {
      if (note && results.length > 0 && !/grand\s*total|prepared\s*by/i.test(note)) {
        const prev = results[results.length - 1];
        prev.note = prev.note ? `${prev.note} / ${note}` : note;
      }
      continue;
    }

    if (!name && !code) continue;
    if (/^(?:grand\s*total|sub\s*total|total)\b/i.test(name)) continue;
    if (basicSalary === 0 && allowance === 0 && deduction === 0 && netSalary === 0 && !designation) {
      continue;
    }

    // Normalize minor OCR slips like "Sr. MPO" -> keep clean
    if (!designation && DESIGNATION_RE.test(name)) {
      const dm = DESIGNATION_RE.exec(name);
      if (dm) {
        designation = dm[1];
        name = name.replace(dm[0], '').replace(/\s+/g, ' ').trim();
      }
    }

    results.push({
      code,
      name,
      designation,
      area,
      basicSalary,
      allowance,
      deduction,
      netSalary,
      status: statusRaw.includes('paid') ? 'Paid' : 'Pending',
      note,
    });
  }

  return { rows: results, header };
}

/**
 * Extracts table grids and paragraph text from a .docx file using JSZip,
 * preserving exact column positions even across merged header/footer cells.
 */
export async function extractDocxContent(file: File): Promise<{
  text: string;
  tables: string[][][];
  lines: string[];
}> {
  const buf = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buf);
  const xmlFile = zip.file('word/document.xml');
  if (!xmlFile) {
    throw new Error('Invalid DOCX file: missing word/document.xml.');
  }
  const xml = await xmlFile.async('string');

  const tables: string[][][] = [];
  const lines: string[] = [];

  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, 'application/xml');
    const body = doc.getElementsByTagNameNS('*', 'body')[0] || doc.documentElement;

    const extractNodeText = (node: Element): string => {
      const texts = node.getElementsByTagNameNS('*', 't');
      const parts: string[] = [];
      for (let i = 0; i < texts.length; i += 1) {
        parts.push(texts[i].textContent || '');
      }
      return cleanText(parts.join(' '));
    };

    const children = Array.from(body.childNodes);
    for (const child of children) {
      if (child.nodeType !== 1) continue;
      const el = child as Element;
      const local = el.localName || el.nodeName.split(':').pop() || '';
      if (local === 'tbl') {
        const tblRows: string[][] = [];
        const trs = Array.from(el.getElementsByTagNameNS('*', 'tr'));
        for (const tr of trs) {
          const cells = Array.from(tr.children).filter((c) => {
            const cn = (c as Element).localName || c.nodeName.split(':').pop() || '';
            return cn === 'tc';
          }) as Element[];
          const row: string[] = [];
          for (const tc of cells) {
            const txt = extractNodeText(tc);
            let span = 1;
            const gridSpanEl = tc.getElementsByTagNameNS('*', 'gridSpan')[0];
            if (gridSpanEl) {
              const val = Number.parseInt(
                gridSpanEl.getAttribute('w:val') || gridSpanEl.getAttribute('val') || '1',
                10
              );
              if (Number.isFinite(val) && val > 1 && val <= 20) span = val;
            }
            row.push(txt);
            for (let s = 1; s < span; s += 1) row.push('');
          }
          if (row.some((v) => v.length > 0)) {
            tblRows.push(row);
            lines.push(row.join(' | '));
          }
        }
        if (tblRows.length > 0) tables.push(tblRows);
      } else if (local === 'p') {
        const pText = extractNodeText(el);
        if (pText) lines.push(pText);
      }
    }
  }

  if (lines.length === 0) {
    const stripped = decodeXmlEntities(
      xml
        .replace(/<\/w:tr>/g, '\n')
        .replace(/<\/w:tc>/g, ' | ')
        .replace(/<\/w:p>/g, '\n')
        .replace(/<[^>]+>/g, '')
    );
    for (const rawLine of stripped.split('\n')) {
      const t = cleanText(rawLine);
      if (t) lines.push(t);
    }
  }

  return { text: lines.join('\n'), tables, lines };
}

/**
 * Upscales and gently enhances contrast on a canvas image before OCR so
 * small salary-sheet table fonts and colored remark notes read accurately.
 */
async function preprocessImageToCanvas(source: File | HTMLCanvasElement): Promise<HTMLCanvasElement> {
  if (source instanceof HTMLCanvasElement) {
    enhanceCanvasContrast(source);
    return source;
  }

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
    // Upscale smaller screenshots to ~2400px wide for crisp Tesseract table OCR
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

function enhanceCanvasContrast(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  try {
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      // Preserve colored handwriting/remarks (like pink "Bike Loan - 2.5k") by weighting toward min channel
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const minCh = Math.min(r, g, b);
      const effective = lum > 228 && minCh > 210 ? 255 : Math.min(lum, minCh * 1.15);
      const boosted = effective > 225 ? 255 : Math.max(0, Math.min(255, (effective - 15) * 1.12));
      d[i] = boosted;
      d[i + 1] = boosted;
      d[i + 2] = boosted;
    }
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Skip pixel enhancement if tainted
  }
}

async function renderImageToCleanCanvas(source: File, enhance: boolean): Promise<HTMLCanvasElement> {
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
    const targetScale = imgWidth > 0 && imgWidth < 1750 ? Math.min(2.2, 1850 / imgWidth) : 1;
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
    if (enhance) enhanceCanvasContrast(canvas);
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

  // Estimate row height tolerance relative to image height
  const yTol = Math.max(6, Math.min(18, Math.round(canvas.height * 0.0085)));
  const posRows = groupWordsIntoRows(words, yTol);
  return { posRows, lines };
}

/**
 * Extracts positioned rows from a PDF using pdfjs-dist.
 * Uses X-coordinate column buckets so blank cells (Code, Deduction, Remarks)
 * never shift columns left. Falls back to tesseract.js OCR for scanned PDFs.
 */
async function extractAndParsePdf(file: File): Promise<ParsedSalaryRow[]> {
  const [pdfjsLib, workerMod] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;

  let totalChars = 0;
  const allRows: ParsedSalaryRow[] = [];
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
      // Convert PDF bottom-up Y to top-down Y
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
      const parsed = parsePositionedRows(posRows, 8, pageHeader);
      allRows.push(...parsed.rows);
    } else if (activeHeader) {
      const parsed = parsePositionedRows(posRows, 8, activeHeader);
      allRows.push(...parsed.rows);
    }
  }

  if (allRows.length > 0) return allRows;

  // Embedded text existed but header didn't match -> try smart heuristic parser
  if (totalChars >= 30) {
    const heuristic = parseRowsHeuristically(allLines);
    if (heuristic.length > 0) return heuristic;
  }

  // Scanned PDF fallback: render pages to canvas and OCR with tesseract.js
  if (totalChars < 30 && typeof document !== 'undefined') {
    const { createWorker, PSM } = await import('tesseract.js');
    const worker = await createWorker('eng');
    try {
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.AUTO,
        preserve_interword_spaces: '1',
        user_defined_dpi: '300',
      });
      const ocrRows: ParsedSalaryRow[] = [];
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
          ocrRows.push(...parsePositionedRows(posRows, 18, pageHeader).rows);
        } else if (ocrHeader) {
          ocrRows.push(...parsePositionedRows(posRows, 18, ocrHeader).rows);
        }
      }

      if (ocrRows.length > 0) return ocrRows;
      return parseRowsHeuristically(ocrLines);
    } finally {
      await worker.terminate();
    }
  }

  return [];
}

/**
 * Extracts and parses salary rows + header metadata from an uploaded Picture (PNG/JPG/WebP)
 * using dual-pass tesseract.js OCR (clean AUTO @ 300dpi -> SPARSE_TEXT/enhanced fallback).
 */
async function extractAndParseImageWithMeta(file: File): Promise<ParsedSalarySheetResult> {
  const { createWorker, PSM } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    const cleanCanvas = await renderImageToCleanCanvas(file, false);

    // Pass 1: PSM.AUTO @ 300dpi on clean canvas gives near-100% accuracy on landscape Albion salary sheets
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.AUTO,
      preserve_interword_spaces: '1',
      user_defined_dpi: '300',
    });
    const pass1 = await runOcrOnCanvas(cleanCanvas, worker);
    const pass1PosLines = pass1.posRows.map((r) => cleanText(r.map((w) => w.text).join(' ')));
    const meta1 = extractSalaryDocumentMetadata([...pass1.lines, ...pass1PosLines]);

    const p1Pos = parsePositionedRows(pass1.posRows, 18).rows;
    const p1Heur = parseRowsHeuristically(pass1PosLines);
    const p1Text = parseRowsHeuristically(pass1.lines);
    let bestRows = [p1Pos, p1Heur, p1Text].sort((a, b) => b.length - a.length)[0] || [];
    let bestMeta = meta1;

    // Pass 2: If Pass 1 produced few rows or missed remarks/headers, try SPARSE_TEXT on clean canvas
    if (bestRows.length < 2) {
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
        user_defined_dpi: '300',
      });
      const pass2 = await runOcrOnCanvas(cleanCanvas, worker);
      const pass2PosLines = pass2.posRows.map((r) => cleanText(r.map((w) => w.text).join(' ')));
      const meta2 = extractSalaryDocumentMetadata([...pass2.lines, ...pass2PosLines]);
      const p2Pos = parsePositionedRows(pass2.posRows, 18).rows;
      const p2Heur = parseRowsHeuristically(pass2PosLines);
      const candidate = p2Pos.length >= p2Heur.length ? p2Pos : p2Heur;
      if (candidate.length > bestRows.length) {
        bestRows = candidate;
        bestMeta = {
          billMonth: meta2.billMonth || bestMeta.billMonth,
          regionDepot: meta2.regionDepot || bestMeta.regionDepot,
        };
      }
    }

    // Pass 3: Contrast-enhanced canvas (preserves colored ink) if still empty
    if (bestRows.length === 0) {
      const enhancedCanvas = await preprocessImageToCanvas(file);
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.AUTO,
        preserve_interword_spaces: '1',
        user_defined_dpi: '300',
      });
      const pass3 = await runOcrOnCanvas(enhancedCanvas, worker);
      const pass3PosLines = pass3.posRows.map((r) => cleanText(r.map((w) => w.text).join(' ')));
      const meta3 = extractSalaryDocumentMetadata([...pass3.lines, ...pass3PosLines]);
      const p3Pos = parsePositionedRows(pass3.posRows, 18).rows;
      const p3Heur = parseRowsHeuristically(pass3PosLines);
      const p3Text = parseRowsHeuristically(pass3.lines);
      const candidate = [p3Pos, p3Heur, p3Text].sort((a, b) => b.length - a.length)[0] || [];
      if (candidate.length > bestRows.length) {
        bestRows = candidate;
        bestMeta = {
          billMonth: meta3.billMonth || bestMeta.billMonth,
          regionDepot: meta3.regionDepot || bestMeta.regionDepot,
        };
      }
    }

    return { rows: bestRows, ...bestMeta };
  } finally {
    await worker.terminate();
  }
}

interface GridColumnMap {
  sl: number;
  code: number;
  name: number;
  designation: number;
  area: number;
  joiningDate: number;
  sales: number[];
  basic: number[];
  allowance: number[];
  deduction: number[];
  net: number;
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
        code: -1,
        name: -1,
        designation: -1,
        area: -1,
        joiningDate: -1,
        sales: [],
        basic: [],
        allowance: [],
        deduction: [],
        net: -1,
        status: -1,
        note: -1,
      };
      const roles: Array<ColumnRole | null> = [];
      for (let c = 0; c < labels.length; c += 1) {
        const role = classifyHeaderRole(labels[c]);
        roles.push(role);
        if (role === 'sl' && map.sl === -1) map.sl = c;
        else if (role === 'code' && map.code === -1) map.code = c;
        else if (role === 'name' && map.name === -1) map.name = c;
        else if (role === 'designation' && map.designation === -1) map.designation = c;
        else if (role === 'area' && map.area === -1) map.area = c;
        else if (role === 'joiningDate' && map.joiningDate === -1) map.joiningDate = c;
        else if (role === 'sales') map.sales.push(c);
        else if (role === 'basic') map.basic.push(c);
        else if (role === 'allowance') map.allowance.push(c);
        else if (role === 'deduction') map.deduction.push(c);
        else if (role === 'net' && map.net === -1) map.net = c;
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
  map: GridColumnMap
): ParsedSalaryRow[] {
  const results: ParsedSalaryRow[] = [];

  for (let i = headerEndIdx + 1; i < grid.length; i += 1) {
    const row = grid[i];
    if (!row || row.length === 0) continue;
    const joined = row.join(' ').trim();
    if (!joined || SKIP_LINE_RE.test(joined)) continue;

    const getCell = (idx: number) => (idx >= 0 && idx < row.length ? cleanCellValue(row[idx]) : '');
    const sumCols = (idxs: number[]) =>
      round2(idxs.reduce((acc, idx) => acc + (parseMoney(getCell(idx)) ?? 0), 0));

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

    const basicSalary = sumCols(map.basic);
    const allowance = sumCols(map.allowance);
    const deduction = sumCols(map.deduction);
    const explicitNet = parseMoney(getCell(map.net));
    const netSalary =
      explicitNet !== null ? explicitNet : round2(basicSalary + allowance - deduction);

    if (
      basicSalary === 0 &&
      allowance === 0 &&
      deduction === 0 &&
      netSalary === 0 &&
      !designation &&
      !code
    ) {
      continue;
    }

    if (!designation && DESIGNATION_RE.test(name)) {
      const dm = DESIGNATION_RE.exec(name);
      if (dm) designation = dm[1];
    }

    results.push({
      code,
      name,
      designation,
      area,
      basicSalary,
      allowance,
      deduction,
      netSalary,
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
    const before = restText.slice(0, dm.index).replace(/[-,|/(]+$/, '').replace(/^[([|,]+/, '').trim();
    const after = restText
      .slice(dm.index + dm[0].length)
      .replace(/^[-,|/]+/, '')
      .replace(/\s*-\s*8$/, ' -B')
      .trim();
    if (before) name = before;
    if (after) area = after;
  } else {
    name = restText.replace(/^[([|,]+/, '').trim();
  }

  name = name.replace(/^[([|,]+/, '').replace(/\s+\.$/, '').trim();
  if (/^(?:total|grand|sub)\b/i.test(name)) return null;
  return { code, name, designation, area };
}

function assignSalaryAmounts(
  moneyNums: number[],
  hasDateAnchor: boolean
): { basicSalary: number; allowance: number; deduction: number; netSalary: number } {
  let basicSalary = 0;
  let allowance = 0;
  let deduction = 0;
  let netSalary = 0;

  if (moneyNums.length === 1) {
    basicSalary = moneyNums[0];
    netSalary = moneyNums[0];
  } else if (moneyNums.length === 2) {
    basicSalary = moneyNums[0];
    netSalary = moneyNums[1];
    if (netSalary < basicSalary) deduction = round2(basicSalary - netSalary);
    else if (netSalary > basicSalary) allowance = round2(netSalary - basicSalary);
  } else if (moneyNums.length === 3) {
    const [a, b, c] = moneyNums;
    if (Math.abs(b - c) <= 5 && (hasDateAnchor || a > b * 1.4)) {
      // Sales | Monthly Salary | Total Payable (no deduction)
      basicSalary = b;
      netSalary = c;
    } else if (Math.abs(a - b - c) <= 5) {
      // Monthly Salary | Deduction | Net Payable
      basicSalary = a;
      deduction = b;
      netSalary = c;
    } else if (Math.abs(a + b - c) <= 5) {
      // Basic | Allowance | Net Payable
      basicSalary = a;
      allowance = b;
      netSalary = c;
    } else if (hasDateAnchor && a > b * 1.8 && b >= 5000 && c <= b) {
      // OCR slip on Sales | Monthly | Net
      basicSalary = b;
      netSalary = c;
      deduction = round2(Math.max(0, b - c));
    } else {
      basicSalary = a;
      deduction = b;
      netSalary = c;
    }
  } else if (moneyNums.length >= 4) {
    const [a, b, c, d] = moneyNums;
    if (Math.abs(b - c - d) <= 5 && (hasDateAnchor || a > b * 1.4 || moneyNums.length === 4)) {
      // Sales | Monthly Salary | Deduction | Total Payable
      basicSalary = b;
      deduction = c;
      netSalary = d;
    } else if (Math.abs(b + c - d) <= 5) {
      // Sales | Basic | Allowance | Net
      basicSalary = b;
      allowance = c;
      netSalary = d;
    } else if (Math.abs(a + b - c - d) <= 5) {
      // Basic | Allowance | Deduction | Net
      basicSalary = a;
      allowance = b;
      deduction = c;
      netSalary = d;
    } else {
      // Fallback: ignore first large sales column if present
      basicSalary = hasDateAnchor ? b : a;
      deduction = hasDateAnchor ? c : b;
      netSalary = moneyNums[moneyNums.length - 1];
    }
  }

  return {
    basicSalary: round2(basicSalary),
    allowance: round2(allowance),
    deduction: round2(deduction),
    netSalary: round2(netSalary),
  };
}

/**
 * Smart fallback line parser for OCR photos or headerless PDF salary rows.
 * Supports sheets with Joining Date + Sales + Monthly Salary + Deduction +
 * Total Amount Payable + trailing Remarks (including blank Code rows).
 */
function parseRowsHeuristically(lines: string[]): ParsedSalaryRow[] {
  const results: ParsedSalaryRow[] = [];

  for (const rawLine of lines) {
    const line = cleanText(rawLine.replace(/[[\]{}]/g, ' '));
    if (!line || line.length < 6 || SKIP_LINE_RE.test(line)) continue;

    // Strategy A: Date-anchored Albion salary row
    // [Code?] [Name] [Desg.] [Area] [dd/mm/yyyy] [Sales] [Monthly] [Deduction?] [Payable] [Remarks?]
    const dateMatch = DATE_TOKEN_RE.exec(line);
    if (dateMatch && dateMatch.index !== undefined) {
      const leftRaw = line.slice(0, dateMatch.index).trim();
      const rightRaw = line.slice(dateMatch.index + dateMatch[0].length).trim();
      const identity = splitIdentityPart(leftRaw);

      if (identity) {
        const rTokens = rightRaw.split(/\s+/).filter(Boolean);
        const leadingNums: number[] = [];
        let noteStartIdx = rTokens.length;
        for (let t = 0; t < rTokens.length; t += 1) {
          const tok = rTokens[t];
          if (isPureMoneyToken(tok)) {
            const val = parseMoney(tok);
            if (val !== null && val >= 0 && val < 50_000_000) {
              leadingNums.push(val);
              continue;
            }
          }
          noteStartIdx = t;
          break;
        }
        if (leadingNums.length > 0 && Math.max(...leadingNums) >= 1000) {
          const rawNote = cleanCellValue(rTokens.slice(noteStartIdx).join(' '));
          // Filter tiny OCR bracket garbage on colored notes while keeping real remarks
          const noteClean =
            rawNote && (rawNote.match(/[A-Za-z0-9]{2,}/g) || []).length >= 2 && !/^[[(]/.test(rawNote)
              ? rawNote
              : '';
          const status: 'Paid' | 'Pending' = /\b(?:paid|disbursed|sent)\b/i.test(noteClean)
            ? 'Paid'
            : 'Pending';
          const amounts = assignSalaryAmounts(leadingNums, true);
          results.push({
            ...identity,
            ...amounts,
            status,
            note: noteClean,
          });
          continue;
        }
      }
    }

    // Strategy B: Trailing money numbers (standard sheets without Joining Date)
    const tokens = line.split(/\s+/);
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
    const moneyNums = trailingNumbers.filter((n) => n >= 0 && n < 50_000_000);
    if (moneyNums.length === 0 || Math.max(...moneyNums) < 100) continue;

    const identity = splitIdentityPart(tokens.slice(0, cutIdx).join(' '));
    if (!identity) continue;

    const amounts = assignSalaryAmounts(moneyNums, false);
    results.push({
      ...identity,
      ...amounts,
      status,
      note,
    });
  }

  return results;
}

function parseSalaryRowsFromGridAndLines(grid: string[][], lines: string[]): ParsedSalaryRow[] {
  const headerInfo = detectHeaderRowInGrid(grid);
  if (headerInfo) {
    const mapped = parseRowsWithGridMap(grid, headerInfo.headerEndIdx, headerInfo.map);
    if (mapped.length > 0) return mapped;
  }
  return parseRowsHeuristically(lines);
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx < 0) {
        reject(new Error('Failed to read file data.'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

function inferImageMime(file: File): string {
  const t = (file.type || '').toLowerCase();
  if (t === 'image/png' || t === 'image/jpeg' || t === 'image/webp') return t;
  if (t === 'image/jpg') return 'image/jpeg';
  const name = file.name.toLowerCase();
  if (name.endsWith('.png')) return 'image/png';
  if (name.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

async function tryServerGeminiScan(
  body: Record<string, string>
): Promise<ParsedSalarySheetResult | { unavailable: true } | { error: string }> {
  try {
    const resp = await fetch('/api/scan-salary-sheet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      rows?: ParsedSalaryRow[];
      billMonth?: string;
      regionDepot?: string;
      error?: string;
    };
    if (resp.ok && Array.isArray(data.rows)) {
      return {
        rows: data.rows,
        billMonth:
          typeof data.billMonth === 'string' && /^\d{4}-\d{2}$/.test(data.billMonth)
            ? data.billMonth
            : undefined,
        regionDepot:
          typeof data.regionDepot === 'string' && data.regionDepot.trim()
            ? data.regionDepot.trim()
            : undefined,
      };
    }
    const errText = String(data.error || '').toLowerCase();
    if (
      resp.status === 401 ||
      resp.status === 403 ||
      resp.status === 404 ||
      resp.status === 429 ||
      resp.status === 500 ||
      resp.status === 502 ||
      resp.status === 503 ||
      errText.includes('api_key') ||
      errText.includes('api key') ||
      errText.includes('not configured')
    ) {
      return { unavailable: true };
    }
    return { error: data.error || `Failed to scan salary sheet (${resp.status}).` };
  } catch {
    return { unavailable: true };
  }
}

export async function scanSalarySheetFileWithMeta(file: File): Promise<ParsedSalarySheetResult> {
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

  // 1) DOCX: structured local table parser first (preserves blank cells & merged headers)
  if (isDocx) {
    const { text, tables, lines } = await extractDocxContent(file);
    if (!text.trim()) {
      throw new Error('No readable text or table found inside this DOCX file.');
    }
    const meta = extractSalaryDocumentMetadata(lines);
    for (const tbl of tables) {
      const parsed = parseSalaryRowsFromGridAndLines(tbl, tbl.map((r) => r.join(' | ')));
      if (parsed.length > 0) return { rows: parsed, ...meta };
    }
    const localRows = parseSalaryRowsFromGridAndLines(
      lines.map((l) => l.split(/\s*\|\s*/)),
      lines
    );
    if (localRows.length > 0) return { rows: localRows, ...meta };

    const serverRes = await tryServerGeminiScan({ extractedText: text, fileName: file.name });
    if ('rows' in serverRes && serverRes.rows.length > 0) return serverRes;
    throw new Error('Could not detect salary rows in this DOCX file.');
  }

  // 2) PDF: try server AI when configured; seamlessly fall back to X-aligned pdfjs-dist + OCR
  if (isPdf) {
    const base64Data = await fileToBase64(file);
    const serverRes = await tryServerGeminiScan({
      mimeType: 'application/pdf',
      base64Data,
      fileName: file.name,
    });
    if ('rows' in serverRes && serverRes.rows.length > 0) return serverRes;
    if ('error' in serverRes) throw new Error(serverRes.error);

    const localRows = await extractAndParsePdf(file);
    if (localRows.length > 0) return { rows: localRows };
    throw new Error('No salary rows could be detected in this PDF file.');
  }

  // 3) Picture: try server AI when configured; seamlessly fall back to dual-pass OCR
  const base64Data = await fileToBase64(file);
  const serverRes = await tryServerGeminiScan({
    mimeType: inferImageMime(file),
    base64Data,
    fileName: file.name,
  });
  if ('rows' in serverRes && serverRes.rows.length > 0) return serverRes;
  if ('error' in serverRes) throw new Error(serverRes.error);

  const localResult = await extractAndParseImageWithMeta(file);
  if (localResult.rows.length > 0) return localResult;
  throw new Error('No salary rows could be read from this picture. Try a clearer image.');
}

export async function scanSalarySheetFile(file: File): Promise<ParsedSalaryRow[]> {
  const result = await scanSalarySheetFileWithMeta(file);
  return result.rows;
}
