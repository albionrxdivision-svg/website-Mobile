import { extractDocxContent } from './salarySheetParser';

export interface ParsedIncentiveRow {
  date: string; // YYYY-MM-DD or ''
  code: string;
  name: string;
  region: string;
  payableAmount: number;
  quarterlyAmount: number;
  grandTotal: number;
  paymentMethod: string;
  status: 'Paid' | 'Pending';
  note: string;
}

export interface ParsedIncentiveSheetResult {
  rows: ParsedIncentiveRow[];
  documentDate?: string; // YYYY-MM-DD from sheet header (e.g. Date: 03/12/2026)
  billMonth?: string; // YYYY-MM from title (e.g. Month Of Sep '26 -> 2026-09)
  quarterlyLabel?: string; // e.g. '3rd Quarterly'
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
  | 'region'
  | 'payable'
  | 'quarterly'
  | 'grandTotal'
  | 'paymentMethod'
  | 'note';

interface PosColumnDef {
  role: ColumnRole;
  x0: number;
  x1: number;
  center: number;
}

const MONTH_NAME_MAP: Record<string, number> = {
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

const SKIP_LINE_RE =
  /\b(grand\s*total|sub\s*total|page\s*total|net\s*total|^total\b|total\s*:|in\s*word\s*:|incentive\s+month|albion\s*(?:rx|laboratories|aboratories)|rx\s*brand|prepared\s*by|checked\s*by|verified\s*by|approved\s*by|received\s*by|signature|sr\.?\s*executive\s*\(accounts\)|moheuddin\s*rubel|moh\s*euddin\s*rubel|page\s+\d+)\b/i;

const BORDER_NOISE_RE = /^[|¦[\]{}\\~_—–]+$/;

const PURE_PAID_METHOD_RE = /^(?:paid|disbursed|sent|cash|bkash|nagad|rocket|bank|ibbl|dbbl|eft|beftn|cheque|check|mfs)$/i;

const KNOWN_REGION_RE =
  /\b(?:region|dhaka|rangpur|gaibandh?a|dinajpur|mym(?:ensingh)?|tangail|kishoreg[ao]nj|bogura|bogra|rajshahi|khulna|sylhet|chittagong|chattogram|barisal|barishal|comilla|cumilla|noakhali|feni|jessore|jashore|kushtia|faridpur|pabna|sirajganj|jamalpur|sherpur|netrokona|natore|naogaon|joypurhat|kurigram|lalmonirhat|nilphamari|thakurgaon|panchagarh|gazipur|narayanganj|savar|mirpur)\b/i;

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
    .replace(/^[|¦[\]{}(\s]+|[|¦[\]{}\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanNameCell(raw: string): string {
  let s = normalizeDigits(raw)
    .replace(/[|¦]/g, ' ')
    .replace(/^\s*[\][(){},.;:~_\-]+\s*/g, '')
    .replace(/\s*[\][{},;~_]+\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Remove unmatched opening paren left by OCR border noise, e.g. "(Md. Aynul Islam"
  if (s.startsWith('(') && !s.includes(')')) {
    s = s.slice(1).trim();
  }
  return s;
}

function normalizeMoneyToken(raw: string): string {
  let s = normalizeDigits(raw)
    .replace(/[Oo](?=\d{2}\b|\d{3}\b|,)/g, '0')
    .replace(/৳/g, '')
    .replace(/\b(?:bdt|tk\.?|taka)\b/gi, '')
    .replace(/^[|¦[\]{}()\s]+|[|¦[\]{}().\s]+$/g, '')
    .trim();
  // OCR sometimes reads thousands comma as dot: "4.220" -> "4220"
  if (/^\d{1,3}(?:\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  s = s.replace(/,/g, '');
  return s;
}

function parseMoney(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = normalizeMoneyToken(raw);
  if (!cleaned || cleaned === '-' || cleaned === '--') return null;
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? round2(n) : null;
}

function isMoneyWord(raw: string): boolean {
  const s = normalizeMoneyToken(raw);
  return /^\d+(?:\.\d{1,2})?$/.test(s);
}

function isLikelyCodeToken(raw: string): boolean {
  const s = raw.replace(/^[|¦[\]{}()]|[|¦[\]{}()]$/g, '').trim();
  return /^\d{2,6}$/.test(s);
}

function normalizeDateString(raw: string | undefined): string {
  if (!raw) return '';
  const cleaned = normalizeDigits(raw).trim();
  const iso = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(cleaned);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  const dmy = /\b(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{2,4})\b/.exec(cleaned);
  if (dmy) {
    const p1 = Number(dmy[1]);
    const p2 = Number(dmy[2]);
    let y = Number(dmy[3]);
    if (y < 100) y += 2000;
    let d = p1;
    let m = p2;
    if (m > 12 && d <= 12) {
      d = p2;
      m = p1;
    }
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  return '';
}

export function extractIncentiveDocumentMetadata(lines: string[]): {
  documentDate?: string;
  billMonth?: string;
  quarterlyLabel?: string;
} {
  let documentDate: string | undefined;
  let billMonth: string | undefined;
  let quarterlyLabel: string | undefined;

  for (const rawLine of lines.slice(0, 15)) {
    const line = cleanText(rawLine);
    if (!line) continue;

    if (!documentDate) {
      const dateMatch =
        /\bdate\s*[:\-]?\s*(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\s*[/\-.]\s*\d{1,2}\s*[/\-.]\s*\d{2,4})\b/i.exec(
          line
        );
      if (dateMatch) {
        const norm = normalizeDateString(dateMatch[1]);
        if (norm) documentDate = norm;
      }
    }

    if (!billMonth) {
      const monthMatch =
        /\b(?:month\s+of|incentive\s+of|for)\s+([a-z]{3,9})['’\-\s,/]*(\d{2,4})\b/i.exec(line) ||
        /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)['’\-\s,/]+(\d{2,4})\b/i.exec(
          line
        );
      if (monthMatch) {
        const mNum = MONTH_NAME_MAP[monthMatch[1].toLowerCase()];
        let year = Number.parseInt(monthMatch[2], 10);
        if (year < 100) year += 2000;
        if (mNum && year >= 2000 && year <= 2100) {
          billMonth = `${year}-${String(mNum).padStart(2, '0')}`;
        }
      }
    }

    if (!quarterlyLabel) {
      const qMatch = /\b(\d+(?:st|nd|rd|th)\s+quarter(?:ly)?|q[1-4]\s*incentive|quarterly)\b/i.exec(
        line
      );
      if (qMatch) {
        quarterlyLabel = qMatch[1].replace(/\s+/g, ' ').trim();
      }
    }
  }

  return { documentDate, billMonth, quarterlyLabel };
}

function splitAndCleanCodeName(rawCode: string, rawName: string): { code: string; name: string } {
  let code = cleanCellValue(rawCode).replace(/[^0-9A-Za-z-]/g, '');
  let name = cleanNameCell(rawName);

  if (code && !/\d/.test(code)) {
    if (!name) name = code;
    code = '';
  }

  // Trailing parenthesized code: "Md. Humayun Kabir(1363)"
  const parenTrail = /^(.*?)\s*\(\s*(\d{2,6})\s*\)\s*$/.exec(name);
  if (parenTrail) {
    if (!code) code = parenTrail[2];
    if (parenTrail[2] === code && parenTrail[1].trim().length >= 2) {
      name = parenTrail[1].trim();
    }
  }

  // Trailing plain code: "Kamrul Islam 1415"
  const plainTrail = /^([A-Za-z][A-Za-z.\s,'()-]{2,}?)\s+(\d{3,6})\s*$/.exec(name);
  if (plainTrail) {
    if (!code) code = plainTrail[2];
    if (plainTrail[2] === code && plainTrail[1].trim().length >= 2) {
      name = plainTrail[1].trim();
    }
  }

  // Leading code inside name cell when code col empty
  if (!code && name) {
    const lead = /^(\d{2,6})\s+([A-Za-z].*)$/.exec(name);
    if (lead) {
      code = lead[1];
      name = lead[2].trim();
    }
  }

  return { code, name: cleanNameCell(name) };
}

function classifyHeaderRole(rawLabel: string): ColumnRole | null {
  const h = rawLabel
    .toLowerCase()
    .replace(/[^a-z0-9/()& ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!h) return null;

  if (/^(?:sl|s\/l|sr|no|sn|#)\.?$/.test(h) || /\bserial\b/.test(h)) return 'sl';
  if (/\b(?:code|emp\.?\s*id|id\s*no|pin)\b/.test(h)) return 'code';
  // Match printed typo "Empolyee" as well as "Employee"
  if (/\b(?:name|empolyee|employee|emp\.?\s*name|staff)\b/.test(h)) return 'name';
  if (/\b(?:region|depot|zone|area|territory|branch)\b/.test(h)) return 'region';
  // Match printed typo "Amonut" as well as "Amount"
  if (
    /\b(?:total\s*payable|payable\s*(?:amonut|amount)|incentive\s*(?:amonut|amount)|monthly\s*incentive|payable\s*\(?tk\)?)\b/.test(
      h
    )
  ) {
    return 'payable';
  }
  if (/\b(?:quarterly|quarter|3rd|2nd|1st|4th|bonus)\b/.test(h)) return 'quarterly';
  if (/\b(?:grand\s*total|net\s*total|total\s*amount|total\s*tk|^total$)\b/.test(h)) {
    return 'grandTotal';
  }
  // Match printed typo "Methood" as well as "Method"
  if (/\b(?:payment\s*metho+d|metho+d|pay\s*mode|payment\s*mode|payment\s*type|bank)\b/.test(h)) {
    return 'paymentMethod';
  }
  if (/\b(?:remarks?|note|comment|status)\b/.test(h)) return 'note';
  return null;
}

function normalizeAmounts(
  payableRaw: number | null,
  quarterlyRaw: number | null,
  grandRaw: number | null
): { payableAmount: number; quarterlyAmount: number; grandTotal: number } {
  let payableAmount = payableRaw ?? 0;
  let quarterlyAmount = quarterlyRaw ?? 0;
  let grandTotal = grandRaw ?? 0;

  if (grandTotal <= 0) {
    grandTotal = round2(payableAmount + quarterlyAmount);
  } else if (payableAmount <= 0 && quarterlyAmount <= 0) {
    payableAmount = grandTotal;
  } else if (quarterlyAmount <= 0 && grandTotal > payableAmount && grandTotal - payableAmount > 1) {
    // Only infer quarterly bonus when explicitly greater than payable
    quarterlyAmount = round2(grandTotal - payableAmount);
  }

  return {
    payableAmount: round2(payableAmount),
    quarterlyAmount: round2(quarterlyAmount),
    grandTotal: round2(grandTotal),
  };
}

function interpretMethodAndStatus(rawMethod: string): {
  paymentMethod: string;
  status: 'Paid' | 'Pending';
  note: string;
} {
  const clean = cleanCellValue(rawMethod);
  if (!clean) return { paymentMethod: '', status: 'Pending', note: '' };
  const low = clean.toLowerCase();
  if (PURE_PAID_METHOD_RE.test(clean) || /\b(?:bkash|nagad|rocket|bank|cash|ibbl|dbbl|eft)\b/.test(low)) {
    return {
      paymentMethod: clean,
      status: /\b(?:paid|disbursed|sent)\b/.test(low) ? 'Paid' : 'Pending',
      note: '',
    };
  }
  if (/\bunpaid\b|\bpending\b|\bdue\b/.test(low)) {
    return { paymentMethod: clean, status: 'Pending', note: '' };
  }
  if (/\bpaid\b/.test(low)) {
    return { paymentMethod: clean, status: 'Paid', note: '' };
  }
  return { paymentMethod: clean, status: 'Pending', note: '' };
}

function groupWordsIntoRows(words: PosWord[], yTolerance = 14): PosWord[][] {
  if (words.length === 0) return [];
  const sorted = [...words].sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const rows: PosWord[][] = [];
  let current: PosWord[] = [sorted[0]];
  let currentY = sorted[0].y;

  for (let i = 1; i < sorted.length; i += 1) {
    const w = sorted[i];
    if (Math.abs(w.y - currentY) <= yTolerance) {
      current.push(w);
      currentY = current.reduce((acc, item) => acc + item.y, 0) / current.length;
    } else {
      current.sort((a, b) => a.x0 - b.x0);
      rows.push(current);
      current = [w];
      currentY = w.y;
    }
  }
  current.sort((a, b) => a.x0 - b.x0);
  rows.push(current);
  return rows;
}

function clusterRowIntoCells(row: PosWord[], gapThreshold = 14): Array<{ x0: number; x1: number; text: string }> {
  if (row.length === 0) return [];
  const sorted = [...row].sort((a, b) => a.x0 - b.x0);
  const cells: Array<{ x0: number; x1: number; text: string }> = [];
  let curX0 = sorted[0].x0;
  let curX1 = sorted[0].x1;
  let curParts = [sorted[0].text];

  for (let i = 1; i < sorted.length; i += 1) {
    const w = sorted[i];
    if (w.x0 - curX1 <= gapThreshold) {
      curX1 = Math.max(curX1, w.x1);
      curParts.push(w.text);
    } else {
      cells.push({ x0: curX0, x1: curX1, text: curParts.join(' ').trim() });
      curX0 = w.x0;
      curX1 = w.x1;
      curParts = [w.text];
    }
  }
  cells.push({ x0: curX0, x1: curX1, text: curParts.join(' ').trim() });
  return cells;
}

function findHeaderColumnsInPosRows(
  posRows: PosWord[][],
  gapThreshold = 14
): { headerEndIdx: number; columns: PosColumnDef[] } | undefined {
  for (let idx = 0; idx < Math.min(posRows.length, 14); idx += 1) {
    const rowText = cleanText(posRows[idx].map((w) => w.text).join(' '));
    const isHeaderCandidate =
      /(?:empol?yee|name|region|payable|amon?ut|quarterly|methoo?d|code)/i.test(rowText);
    if (!isHeaderCandidate) continue;

    // Combine up to 2 consecutive header lines (handles wrapped multi-line headers)
    const combinedWords = [...posRows[idx]];
    let headerEndIdx = idx;
    if (idx + 1 < posRows.length) {
      const nextText = cleanText(posRows[idx + 1].map((w) => w.text).join(' '));
      const nextLooksHeader =
        /(?:empol?yee|amon?ut|payable|quarterly|total|methoo?d|region|code|tk\))/i.test(nextText) &&
        !/\b\d{1,3},\d{3}\b/.test(nextText);
      if (nextLooksHeader) {
        combinedWords.push(...posRows[idx + 1]);
        headerEndIdx = idx + 1;
      }
    }

    const cells = clusterRowIntoCells(combinedWords, gapThreshold);
    const cols: PosColumnDef[] = [];
    const seenRoles = new Set<ColumnRole>();

    for (const c of cells) {
      const role = classifyHeaderRole(c.text);
      if (role && !seenRoles.has(role)) {
        seenRoles.add(role);
        cols.push({ role, x0: c.x0, x1: c.x1, center: (c.x0 + c.x1) / 2 });
      }
    }

    if (cols.length >= 3 && (seenRoles.has('name') || seenRoles.has('payable') || seenRoles.has('grandTotal'))) {
      cols.sort((a, b) => a.center - b.center);
      return { headerEndIdx, columns: cols };
    }
  }
  return undefined;
}

function assignColumnRoleByX(word: PosWord, columns: PosColumnDef[]): ColumnRole | null {
  const wCenter = (word.x0 + word.x1) / 2;
  let best: PosColumnDef | null = null;
  let bestDist = Infinity;

  for (const col of columns) {
    // Check overlap first
    if (wCenter >= col.x0 - 18 && wCenter <= col.x1 + 18) {
      return col.role;
    }
    const dist = Math.abs(wCenter - col.center);
    if (dist < bestDist) {
      bestDist = dist;
      best = col;
    }
  }
  return best?.role ?? null;
}

function parsePositionedRowsWithColumns(
  posRows: PosWord[][],
  header: { headerEndIdx: number; columns: PosColumnDef[] }
): ParsedIncentiveRow[] {
  const rows: ParsedIncentiveRow[] = [];
  const { headerEndIdx, columns } = header;

  for (let i = headerEndIdx + 1; i < posRows.length; i += 1) {
    const words = posRows[i].filter((w) => !BORDER_NOISE_RE.test(w.text));
    if (words.length === 0) continue;

    const fullLine = cleanText(words.map((w) => w.text).join(' '));
    if (!fullLine) continue;
    if (SKIP_LINE_RE.test(fullLine)) {
      if (/\bgrand\s*total\b|\bin\s*word\b|\bprepared\s*by\b/i.test(fullLine)) break;
      continue;
    }

    const buckets: Partial<Record<ColumnRole, string[]>> = {};
    for (const w of words) {
      const role = assignColumnRoleByX(w, columns);
      if (!role) continue;
      if (!buckets[role]) buckets[role] = [];
      buckets[role]!.push(w.text);
    }

    const rawCode = (buckets.code || []).join(' ');
    const rawName = (buckets.name || []).join(' ');
    const rawRegion = cleanCellValue((buckets.region || []).join(' '));
    const payable = parseMoney((buckets.payable || []).join(' '));
    const quarterly = parseMoney((buckets.quarterly || []).join(' '));
    const grand = parseMoney((buckets.grandTotal || []).join(' '));
    const methodInfo = interpretMethodAndStatus((buckets.paymentMethod || []).join(' '));
    const extraNote = cleanCellValue((buckets.note || []).join(' '));

    const { code, name } = splitAndCleanCodeName(rawCode, rawName);
    if (!name && !code) continue;
    if (/^(?:grand\s*total|total|sub\s*total)$/i.test(name)) continue;

    const amounts = normalizeAmounts(payable, quarterly, grand);
    if (amounts.payableAmount === 0 && amounts.quarterlyAmount === 0 && amounts.grandTotal === 0) {
      continue;
    }

    rows.push({
      date: '',
      code,
      name,
      region: rawRegion,
      payableAmount: amounts.payableAmount,
      quarterlyAmount: amounts.quarterlyAmount,
      grandTotal: amounts.grandTotal,
      paymentMethod: methodInfo.paymentMethod,
      status: methodInfo.status,
      note: extraNote || methodInfo.note,
    });
  }

  return rows;
}

/**
 * Header-independent positional parser for bordered incentive tables where OCR
 * may garble the header row (e.g. Tesseract PSM.AUTO reading `Name Of Empolyee` as `Nora`),
 * while all data rows remain crystal-clear with stable column X coordinates.
 */
function parseIncentiveRowsByGeometry(posRows: PosWord[][]): ParsedIncentiveRow[] {
  const candidates: Array<{
    rowIdx: number;
    code: string;
    nameWords: PosWord[];
    regionWords: PosWord[];
    moneyWords: PosWord[];
    trailingWords: PosWord[];
  }> = [];

  for (let i = 0; i < posRows.length; i += 1) {
    const words = posRows[i].filter((w) => !BORDER_NOISE_RE.test(w.text.trim()));
    if (words.length < 3) continue;

    const lineText = cleanText(words.map((w) => w.text).join(' '));
    if (!lineText) continue;
    if (SKIP_LINE_RE.test(lineText)) {
      if (/\bgrand\s*total\b|\bin\s*word\b|\bprepared\s*by\b/i.test(lineText)) break;
      continue;
    }

    // Find money tokens (amounts in right-hand columns)
    const moneyIndices: number[] = [];
    for (let j = 0; j < words.length; j += 1) {
      const wText = words[j].text.trim();
      // Skip leading column (employee code) even if numeric
      if (j === 0 && isLikelyCodeToken(wText) && !/[,৳]/.test(wText) && !/\.\d{3}$/.test(wText)) {
        continue;
      }
      if (isMoneyWord(wText)) {
        const val = parseMoney(wText);
        if (val !== null && val >= 0) {
          moneyIndices.push(j);
        }
      }
    }

    // Require at least 2 money tokens on right (payable & grand total) OR 1 large amount
    if (moneyIndices.length < 2) continue;

    const firstMoneyIdx = moneyIndices[0];
    const lastMoneyIdx = moneyIndices[moneyIndices.length - 1];
    // Ignore trailing employee code glued right after name (e.g. "Kamrul Islam 1415 Dhaka 2,134 2,134")
    const rightMoneyWords = moneyIndices
      .filter((idx) => idx >= firstMoneyIdx)
      .map((idx) => words[idx])
      .filter((w) => {
        // Keep only numbers positioned in the numeric half (x0 > 45% of max row x1 or formatted with comma)
        const maxRight = Math.max(...words.map((x) => x.x1));
        return w.x0 > maxRight * 0.55 || /[,.]\d{3}$/.test(w.text);
      });

    if (rightMoneyWords.length < 2) continue;

    const numericStartX = rightMoneyWords[0].x0;
    const preMoneyWords = words.filter((w) => w.x1 <= numericStartX + 4);
    const trailingWords = words.filter((w) => w.x0 >= rightMoneyWords[rightMoneyWords.length - 1].x1 + 2 && w.x0 > words[lastMoneyIdx].x0);

    // Optional leading code
    let code = '';
    let contentWords = [...preMoneyWords];
    if (contentWords.length >= 2 && isLikelyCodeToken(contentWords[0].text)) {
      const gapToNext = contentWords[1].x0 - contentWords[0].x1;
      if (gapToNext >= 8 || !/[,৳]/.test(contentWords[0].text)) {
        code = cleanCellValue(contentWords[0].text);
        contentWords = contentWords.slice(1);
      }
    }

    if (contentWords.length === 0) continue;

    // Identify region boundary using known region keyword or rightmost word cluster before numbers
    let regionStartIdx = -1;
    for (let k = contentWords.length - 1; k >= 0; k -= 1) {
      const t = cleanCellValue(contentWords[k].text);
      if (/^region$/i.test(t) && k >= 1) {
        regionStartIdx = k - 1;
        break;
      }
      if (/^dhaka$/i.test(t)) {
        regionStartIdx = k;
        break;
      }
    }

    // Fallback: look for any known region token near the end
    if (regionStartIdx < 0) {
      for (let k = contentWords.length - 1; k >= 1; k -= 1) {
        if (KNOWN_REGION_RE.test(cleanCellValue(contentWords[k].text))) {
          regionStartIdx = k;
          break;
        }
      }
    }

    // Fallback: widest horizontal gap in contentWords
    if (regionStartIdx < 0 && contentWords.length >= 2) {
      let maxGap = 0;
      let splitAt = -1;
      for (let k = 1; k < contentWords.length; k += 1) {
        const gap = contentWords[k].x0 - contentWords[k - 1].x1;
        if (gap > maxGap) {
          maxGap = gap;
          splitAt = k;
        }
      }
      if (maxGap >= 16) regionStartIdx = splitAt;
    }

    const nameWords = regionStartIdx > 0 ? contentWords.slice(0, regionStartIdx) : contentWords;
    const regionWords = regionStartIdx > 0 ? contentWords.slice(regionStartIdx) : [];

    candidates.push({
      rowIdx: i,
      code,
      nameWords,
      regionWords,
      moneyWords: rightMoneyWords,
      trailingWords,
    });
  }

  if (candidates.length === 0) return [];

  // Infer canonical X-positions for [payable, quarterly, grandTotal] across ALL candidate rows!
  const allMoneyXs = candidates.flatMap((c) => c.moneyWords.map((w) => (w.x0 + w.x1) / 2));
  allMoneyXs.sort((a, b) => a - b);

  // Build 1D clusters separated by at least 40px (or 6% of span)
  const minX = allMoneyXs[0];
  const maxX = allMoneyXs[allMoneyXs.length - 1];
  const span = Math.max(100, maxX - minX);
  const clusterTol = Math.max(28, span * 0.16);

  const moneyClusters: number[][] = [];
  for (const x of allMoneyXs) {
    const last = moneyClusters[moneyClusters.length - 1];
    if (!last || Math.abs(x - last[last.length - 1]) > clusterTol) {
      moneyClusters.push([x]);
    } else {
      last.push(x);
    }
  }
  const colCenters = moneyClusters.map((c) => c.reduce((a, b) => a + b, 0) / c.length);

  // Map clusters: rightmost = grandTotal, leftmost = payable, middle (if 3+) = quarterly
  const payableCenter = colCenters[0];
  const grandCenter = colCenters.length >= 2 ? colCenters[colCenters.length - 1] : colCenters[0];
  const quarterlyCenter = colCenters.length >= 3 ? colCenters[1] : null;

  const result: ParsedIncentiveRow[] = [];

  for (const c of candidates) {
    const rawName = c.nameWords.map((w) => w.text).join(' ');
    const region = cleanCellValue(c.regionWords.map((w) => w.text).join(' '));
    const { code, name } = splitAndCleanCodeName(c.code, rawName);
    if (!name && !code) continue;

    let payableVal: number | null = null;
    let quarterlyVal: number | null = null;
    let grandVal: number | null = null;

    if (colCenters.length >= 3 && quarterlyCenter !== null) {
      for (const mw of c.moneyWords) {
        const cx = (mw.x0 + mw.x1) / 2;
        const val = parseMoney(mw.text);
        if (val === null) continue;
        const dPay = Math.abs(cx - payableCenter);
        const dQtr = Math.abs(cx - quarterlyCenter);
        const dGrand = Math.abs(cx - grandCenter);
        if (dPay <= dQtr && dPay <= dGrand) {
          payableVal = val;
        } else if (dQtr <= dPay && dQtr <= dGrand) {
          quarterlyVal = val;
        } else {
          grandVal = val;
        }
      }
    } else {
      const vals = c.moneyWords.map((mw) => parseMoney(mw.text)).filter((v): v is number => v !== null);
      if (vals.length >= 3) {
        payableVal = vals[0];
        quarterlyVal = vals[1];
        grandVal = vals[vals.length - 1];
      } else if (vals.length === 2) {
        payableVal = vals[0];
        grandVal = vals[1];
        if (grandVal > payableVal + 1) {
          quarterlyVal = round2(grandVal - payableVal);
        }
      } else if (vals.length === 1) {
        payableVal = vals[0];
        grandVal = vals[0];
      }
    }

    const amounts = normalizeAmounts(payableVal, quarterlyVal, grandVal);
    if (amounts.payableAmount === 0 && amounts.quarterlyAmount === 0 && amounts.grandTotal === 0) {
      continue;
    }

    const methodInfo = interpretMethodAndStatus(c.trailingWords.map((w) => w.text).join(' '));

    result.push({
      date: '',
      code,
      name,
      region,
      payableAmount: amounts.payableAmount,
      quarterlyAmount: amounts.quarterlyAmount,
      grandTotal: amounts.grandTotal,
      paymentMethod: methodInfo.paymentMethod,
      status: methodInfo.status,
      note: methodInfo.note,
    });
  }

  return result;
}

export function parseIncentiveRowsFromGridAndLines(
  grid: string[][],
  lines: string[]
): ParsedIncentiveSheetResult {
  const meta = extractIncentiveDocumentMetadata(lines);
  const rows: ParsedIncentiveRow[] = [];

  // Find header row in grid
  let headerIdx = -1;
  const colMap = new Map<ColumnRole, number>();
  for (let i = 0; i < Math.min(grid.length, 15); i += 1) {
    const cells = grid[i].map((c) => c.trim());
    const trial = new Map<ColumnRole, number>();
    cells.forEach((cell, colIdx) => {
      const role = classifyHeaderRole(cell);
      if (role && !trial.has(role)) trial.set(role, colIdx);
    });
    if (trial.size >= 3 && (trial.has('name') || trial.has('payable') || trial.has('grandTotal'))) {
      headerIdx = i;
      trial.forEach((v, k) => colMap.set(k, v));
      break;
    }
  }

  if (headerIdx >= 0) {
    for (let i = headerIdx + 1; i < grid.length; i += 1) {
      const cells = grid[i].map((c) => c.trim());
      const joined = cleanText(cells.join(' '));
      if (!joined) continue;
      if (SKIP_LINE_RE.test(joined)) {
        if (/\bgrand\s*total\b|\bin\s*word\b|\bprepared\s*by\b/i.test(joined)) break;
        continue;
      }

      const get = (role: ColumnRole): string => {
        const idx = colMap.get(role);
        return idx !== undefined && idx < cells.length ? cells[idx] : '';
      };

      const { code, name } = splitAndCleanCodeName(get('code'), get('name'));
      if (!name && !code) continue;
      if (/^(?:grand\s*total|total|sub\s*total)$/i.test(name)) continue;

      const payable = parseMoney(get('payable'));
      const quarterly = parseMoney(get('quarterly'));
      const grand = parseMoney(get('grandTotal'));
      const amounts = normalizeAmounts(payable, quarterly, grand);
      if (amounts.payableAmount === 0 && amounts.quarterlyAmount === 0 && amounts.grandTotal === 0) {
        continue;
      }

      const methodInfo = interpretMethodAndStatus(get('paymentMethod'));
      const note = cleanCellValue(get('note')) || methodInfo.note;

      rows.push({
        date: '',
        code,
        name,
        region: cleanCellValue(get('region')),
        payableAmount: amounts.payableAmount,
        quarterlyAmount: amounts.quarterlyAmount,
        grandTotal: amounts.grandTotal,
        paymentMethod: methodInfo.paymentMethod,
        status: methodInfo.status,
        note,
      });
    }
  }

  if (rows.length > 0) return { rows, ...meta };

  // Line-based heuristic fallback
  return { rows: parseRowsHeuristically(lines), ...meta };
}

function parseRowsHeuristically(lines: string[]): ParsedIncentiveRow[] {
  const rows: ParsedIncentiveRow[] = [];

  for (const rawLine of lines) {
    const line = cleanText(rawLine);
    if (!line || line.length < 8) continue;
    if (SKIP_LINE_RE.test(line)) {
      if (/\bgrand\s*total\b|\bin\s*word\b|\bprepared\s*by\b/i.test(line)) break;
      continue;
    }

    const tokens = line.split(/\s+/);
    const numIndices: number[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
      if (i === 0 && isLikelyCodeToken(tokens[i]) && !/[,৳]/.test(tokens[i])) continue;
      if (isMoneyWord(tokens[i])) {
        numIndices.push(i);
      }
    }
    if (numIndices.length < 2) continue;

    // Take trailing money cluster (2 or 3 right-most numbers)
    const moneyTokens = numIndices.slice(-3).map((i) => ({ idx: i, val: parseMoney(tokens[i]) || 0 }));
    const firstMoneyIdx = moneyTokens[0].idx;
    const vals = moneyTokens.map((m) => m.val);

    let code = '';
    let startIdx = 0;
    if (isLikelyCodeToken(tokens[0])) {
      code = cleanCellValue(tokens[0]);
      startIdx = 1;
    }

    const textPart = tokens.slice(startIdx, firstMoneyIdx).join(' ');
    if (!textPart.trim()) continue;

    const regionMatch = /\b([A-Za-z]+\s+Region|Dhaka)\s*$/i.exec(textPart);
    const region = regionMatch ? cleanCellValue(regionMatch[1]) : '';
    const rawName = regionMatch ? textPart.slice(0, regionMatch.index).trim() : textPart;
    const { code: finalCode, name } = splitAndCleanCodeName(code, rawName);
    if (!name && !finalCode) continue;

    let payable: number | null = null;
    let quarterly: number | null = null;
    let grand: number | null = null;
    if (vals.length >= 3) {
      payable = vals[0];
      quarterly = vals[1];
      grand = vals[2];
    } else if (vals.length === 2) {
      payable = vals[0];
      grand = vals[1];
    }
    const amounts = normalizeAmounts(payable, quarterly, grand);
    if (amounts.grandTotal <= 0) continue;

    const trailingText = tokens.slice(moneyTokens[moneyTokens.length - 1].idx + 1).join(' ');
    const methodInfo = interpretMethodAndStatus(trailingText);

    rows.push({
      date: '',
      code: finalCode,
      name,
      region,
      payableAmount: amounts.payableAmount,
      quarterlyAmount: amounts.quarterlyAmount,
      grandTotal: amounts.grandTotal,
      paymentMethod: methodInfo.paymentMethod,
      status: methodInfo.status,
      note: methodInfo.note,
    });
  }

  return rows;
}

export function parseIncentiveFromPosWords(words: PosWord[], yTolerance = 14): ParsedIncentiveRow[] {
  const posRows = groupWordsIntoRows(words, yTolerance);
  // First try geometric column detection (works reliably even when bordered header cells garble in OCR)
  const geoRows = parseIncentiveRowsByGeometry(posRows);
  if (geoRows.length >= 2) return geoRows;

  const header = findHeaderColumnsInPosRows(posRows, 14);
  if (header) {
    const headerRows = parsePositionedRowsWithColumns(posRows, header);
    if (headerRows.length > 0) return headerRows;
  }

  if (geoRows.length > 0) return geoRows;
  const lines = posRows.map((r) => cleanText(r.map((w) => w.text).join(' ')));
  return parseRowsHeuristically(lines);
}

async function renderImageToCanvas(
  file: File,
  opts: { enhanceContrast: boolean; minWidth: number }
): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = url;
    });
    const natW = Math.max(1, img.naturalWidth || img.width);
    const natH = Math.max(1, img.naturalHeight || img.height);
    const scale = natW < opts.minWidth ? Math.min(2.5, opts.minWidth / natW) : 1;
    const width = Math.min(3200, Math.round(natW * scale));
    const height = Math.min(4400, Math.round(natH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize image canvas.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    if (opts.enhanceContrast) {
      const imgData = ctx.getImageData(0, 0, width, height);
      const data = imgData.data;
      for (let i = 0; i < data.length; i += 4) {
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        const v = lum > 185 ? 255 : Math.max(0, Math.min(255, (lum - 30) * 1.45));
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
      }
      ctx.putImageData(imgData, 0, 0);
    }
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function runOcrOnCanvas(
  canvas: HTMLCanvasElement,
  worker: Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>
): Promise<{ words: PosWord[]; lines: string[]; posRows: PosWord[][] }> {
  const result = await worker.recognize(canvas, {}, { blocks: true });
  const words: PosWord[] = [];
  for (const block of result.data.blocks || []) {
    for (const para of block.paragraphs || []) {
      for (const line of para.lines || []) {
        for (const w of line.words || []) {
          const text = normalizeDigits(w.text || '').trim();
          if (!text) continue;
          words.push({
            x0: w.bbox.x0,
            x1: w.bbox.x1,
            y: (w.bbox.y0 + w.bbox.y1) / 2,
            text,
          });
        }
      }
    }
  }
  const posRows = groupWordsIntoRows(words, 14);
  const lines = (result.data.text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return { words, lines, posRows };
}

async function extractAndParsePdf(file: File): Promise<ParsedIncentiveSheetResult> {
  const [pdfjsLib, workerMod] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;

  let totalChars = 0;
  const allRows: ParsedIncentiveRow[] = [];
  const allLines: string[] = [];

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
    const posRows = groupWordsIntoRows(words, 4.5);
    for (const r of posRows) {
      allLines.push(cleanText(r.map((w) => w.text).join(' ')));
    }
    allRows.push(...parseIncentiveFromPosWords(words, 4.5));
  }

  const meta = extractIncentiveDocumentMetadata(allLines);
  if (allRows.length > 0) return { rows: allRows, ...meta };

  if (totalChars >= 30) {
    return { rows: parseRowsHeuristically(allLines), ...meta };
  }

  if (totalChars < 30 && typeof document !== 'undefined') {
    const { createWorker, PSM } = await import('tesseract.js');
    const worker = await createWorker('eng');
    try {
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.AUTO,
        user_defined_dpi: '300',
      });
      const ocrRows: ParsedIncentiveRow[] = [];
      const ocrLines: string[] = [];
      const maxPages = Math.min(pdf.numPages, 10);

      for (let pageNum = 1; pageNum <= maxPages; pageNum += 1) {
        const page = await pdf.getPage(pageNum);
        const viewport = page.getViewport({ scale: 2.2 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.min(2800, Math.ceil(viewport.width));
        canvas.height = Math.min(3800, Math.ceil(viewport.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;

        const { words, posRows } = await runOcrOnCanvas(canvas, worker);
        ocrLines.push(...posRows.map((r) => cleanText(r.map((w) => w.text).join(' '))));
        ocrRows.push(...parseIncentiveFromPosWords(words, 14));
      }

      const ocrMeta = extractIncentiveDocumentMetadata(ocrLines);
      if (ocrRows.length > 0) return { rows: ocrRows, ...ocrMeta };
      return { rows: parseRowsHeuristically(ocrLines), ...ocrMeta };
    } finally {
      await worker.terminate();
    }
  }

  return { rows: [], ...meta };
}

async function extractAndParseImage(file: File): Promise<ParsedIncentiveSheetResult> {
  const { createWorker, PSM } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    // Pass 1: AUTO @ 300dpi reads bordered Incentive tables accurately
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.AUTO,
      user_defined_dpi: '300',
    });
    const cleanCanvas = await renderImageToCanvas(file, { enhanceContrast: false, minWidth: 1200 });
    const pass1 = await runOcrOnCanvas(cleanCanvas, worker);
    const pass1Lines = pass1.posRows.map((r) => cleanText(r.map((w) => w.text).join(' ')));
    const meta1 = extractIncentiveDocumentMetadata(pass1Lines);
    const rows1 = parseIncentiveFromPosWords(pass1.words, 14);
    if (rows1.length > 0) return { rows: rows1, ...meta1 };

    // Pass 2: SPARSE_TEXT fallback
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SPARSE_TEXT,
      user_defined_dpi: '300',
    });
    const pass2 = await runOcrOnCanvas(cleanCanvas, worker);
    const pass2Lines = pass2.posRows.map((r) => cleanText(r.map((w) => w.text).join(' ')));
    const meta2 = extractIncentiveDocumentMetadata(pass2Lines);
    const rows2 = parseIncentiveFromPosWords(pass2.words, 14);
    if (rows2.length > 0) {
      return {
        rows: rows2,
        documentDate: meta2.documentDate || meta1.documentDate,
        billMonth: meta2.billMonth || meta1.billMonth,
        quarterlyLabel: meta2.quarterlyLabel || meta1.quarterlyLabel,
      };
    }

    // Pass 3: Contrast-enhanced AUTO fallback
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.AUTO,
      user_defined_dpi: '300',
    });
    const enhancedCanvas = await renderImageToCanvas(file, { enhanceContrast: true, minWidth: 1800 });
    const pass3 = await runOcrOnCanvas(enhancedCanvas, worker);
    const pass3Lines = pass3.posRows.map((r) => cleanText(r.map((w) => w.text).join(' ')));
    const meta3 = extractIncentiveDocumentMetadata(pass3Lines);
    const rows3 = parseIncentiveFromPosWords(pass3.words, 14);
    if (rows3.length > 0) {
      return {
        rows: rows3,
        documentDate: meta3.documentDate || meta1.documentDate,
        billMonth: meta3.billMonth || meta1.billMonth,
        quarterlyLabel: meta3.quarterlyLabel || meta1.quarterlyLabel,
      };
    }

    return {
      rows: parseRowsHeuristically(pass1Lines),
      ...meta1,
    };
  } finally {
    await worker.terminate();
  }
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
): Promise<ParsedIncentiveSheetResult | { unavailable: true } | { error: string }> {
  try {
    const resp = await fetch('/api/scan-incentive-sheet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      rows?: ParsedIncentiveRow[];
      documentDate?: string;
      billMonth?: string;
      quarterlyLabel?: string;
      error?: string;
    };
    if (resp.ok && Array.isArray(data.rows)) {
      return {
        rows: data.rows,
        documentDate:
          typeof data.documentDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.documentDate)
            ? data.documentDate
            : undefined,
        billMonth:
          typeof data.billMonth === 'string' && /^\d{4}-\d{2}$/.test(data.billMonth)
            ? data.billMonth
            : undefined,
        quarterlyLabel:
          typeof data.quarterlyLabel === 'string' && data.quarterlyLabel.trim()
            ? data.quarterlyLabel.trim()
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
    return { error: data.error || `Failed to scan incentive sheet (${resp.status}).` };
  } catch {
    return { unavailable: true };
  }
}

export async function scanIncentiveSheetFile(file: File): Promise<ParsedIncentiveSheetResult> {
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
    const meta = extractIncentiveDocumentMetadata(lines);
    for (const tbl of tables) {
      const parsed = parseIncentiveRowsFromGridAndLines(tbl, tbl.map((r) => r.join(' | ')));
      if (parsed.rows.length > 0) {
        return {
          rows: parsed.rows,
          documentDate: parsed.documentDate || meta.documentDate,
          billMonth: parsed.billMonth || meta.billMonth,
          quarterlyLabel: parsed.quarterlyLabel || meta.quarterlyLabel,
        };
      }
    }
    const localResult = parseIncentiveRowsFromGridAndLines(
      lines.map((l) => l.split(/\s*\|\s*/)),
      lines
    );
    if (localResult.rows.length > 0) return localResult;

    const serverRes = await tryServerGeminiScan({ extractedText: text, fileName: file.name });
    if ('rows' in serverRes && serverRes.rows.length > 0) return serverRes;
    throw new Error('Could not detect incentive rows in this DOCX file.');
  }

  if (isPdf) {
    const base64Data = await fileToBase64(file);
    const serverRes = await tryServerGeminiScan({
      mimeType: 'application/pdf',
      base64Data,
      fileName: file.name,
    });
    if ('rows' in serverRes && serverRes.rows.length > 0) return serverRes;
    if ('error' in serverRes) throw new Error(serverRes.error);

    const localResult = await extractAndParsePdf(file);
    if (localResult.rows.length > 0) return localResult;
    throw new Error('No incentive rows could be detected in this PDF file.');
  }

  const base64Data = await fileToBase64(file);
  const serverRes = await tryServerGeminiScan({
    mimeType: inferImageMime(file),
    base64Data,
    fileName: file.name,
  });
  if ('rows' in serverRes && serverRes.rows.length > 0) return serverRes;
  if ('error' in serverRes) throw new Error(serverRes.error);

  const localResult = await extractAndParseImage(file);
  if (localResult.rows.length > 0) return localResult;
  throw new Error('No incentive rows could be read from this picture. Try a clearer image.');
}
