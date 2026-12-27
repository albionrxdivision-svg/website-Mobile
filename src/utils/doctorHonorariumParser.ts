import JSZip from 'jszip';
import { readSpreadsheetRows } from './memberSheetParser';

export interface ParsedHonorariumRow {
  depot: string;
  area: string;
  doctorName: string;
  doctorId: string;
  degree: string;
  accountNumber: string;
  routingNo: string;
  branchBankName: string;
  amount: number;
  mpoGroupTotal: number;
  mpoSales: number;
  mpoName: string;
  chamberAddress: string;
  mobileNo: string;
  products: string;
  status: string; // e.g. 'Old' | 'New'
  proposalSheet: string; // e.g. 'OK' | ''
  remarks: string;
}

export interface ParsedHonorariumSheetMeta {
  depot?: string;
  area?: string;
  yearMonth?: string; // YYYY-MM
  srAmCount?: string;
  srAmName?: string;
  srRsmName?: string;
  regionLabel?: string;
  nbNote?: string;
}

export interface ParsedHonorariumResult {
  rows: ParsedHonorariumRow[];
  meta: ParsedHonorariumSheetMeta;
  sheetMetas: Record<string, ParsedHonorariumSheetMeta>;
  sourceKind: 'excel' | 'csv' | 'picture';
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

type ColKey =
  | 'sl'
  | 'doctorName'
  | 'doctorId'
  | 'degree'
  | 'accountNumber'
  | 'routingNo'
  | 'branchBankName'
  | 'amount'
  | 'total'
  | 'sales'
  | 'mpo'
  | 'chamberAddress'
  | 'mobileNo'
  | 'products'
  | 'status'
  | 'proposalSheet'
  | 'remarks';

function normText(raw: string): string {
  return String(raw || '')
    .replace(/[\u09E6-\u09EF]/g, (d) => String(d.charCodeAt(0) - 0x09e6))
    .replace(/\s+/g, ' ')
    .trim();
}

function normKey(raw: string): string {
  return normText(raw).toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function parseNumber(raw: string): number {
  const s = normText(raw).replace(/[,৳$\s]/g, '').replace(/[Oo]/g, '0');
  const m = /-?\d+(?:\.\d+)?/.exec(s);
  if (!m) return 0;
  const n = Number.parseFloat(m[0]);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function parseMonthFromText(text: string): string | undefined {
  const s = normText(text);
  // e.g. "Month Of Oct'26", "Oct 2026", "October-26"
  const m =
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s*['’\-/,\s]*(\d{2,4})\b/i.exec(
      s
    );
  if (!m) return undefined;
  const monthNum = MONTH_NAME_MAP[m[1].toLowerCase()];
  if (!monthNum) return undefined;
  let year = Number.parseInt(m[2], 10);
  if (year < 100) year += 2000;
  if (year < 2000 || year > 2100) return undefined;
  return `${year}-${String(monthNum).padStart(2, '0')}`;
}

function extractMetaFromLine(line: string, meta: ParsedHonorariumSheetMeta): void {
  const clean = normText(line);
  if (!clean) return;

  if (!meta.yearMonth && /month\s*of|honorarium/i.test(clean)) {
    const ym = parseMonthFromText(clean);
    if (ym) meta.yearMonth = ym;
  }
  const depotMatch = /\b([a-z][a-z\s\-]{1,24}?)\s+depot\b/i.exec(clean);
  if (depotMatch && !meta.depot && !/albion|brand|month/i.test(depotMatch[1])) {
    meta.depot = depotMatch[1].trim();
  }
  const areaMatch = /\barea\s*[:\-]\s*([a-z0-9\s\-_\/]{2,40})/i.exec(clean);
  if (areaMatch && !meta.area) {
    meta.area = areaMatch[1].trim();
  }
  const nbMatch = /^n\s*[:.;]?\s*b\s*[:.\-]?\s*(.*)$/i.exec(clean);
  if (nbMatch) {
    meta.nbNote = (nbMatch[1] || '').trim() || meta.nbNote;
  }
}

function detectColKey(cell: string): ColKey | null {
  const k = normKey(cell);
  if (!k) return null;
  if (k === 'sl' || k === 'sn' || k === 'serial' || k === 'slno') return 'sl';
  if (k.includes('nameofdoctor') || k.includes('doctorname') || k === 'doctor') return 'doctorName';
  if (k.includes('doctorid') || k === 'drid' || k === 'docid') return 'doctorId';
  if (k.includes('degree') || k.includes('qualification')) return 'degree';
  if (k.includes('accountno') || k.includes('accountnumber') || k.includes('accno') || k.includes('acno')) {
    return 'accountNumber';
  }
  if (k.includes('routing')) return 'routingNo';
  if (k.includes('branch') || (k.includes('bank') && !k.includes('account'))) return 'branchBankName';
  if (k === 'amount' || k.includes('honorariumamount') || k === 'tk' || k === 'amt') return 'amount';
  if (k === 'total' || k === 'mpototal' || k === 'subtotal') return 'total';
  if (k === 'sales' || k === 'sale' || k === 'tpsales') return 'sales';
  if (k === 'mpo' || k === 'mponame' || k.includes('officer')) return 'mpo';
  if (k.includes('chambar') || k.includes('chamber') || k.includes('address')) return 'chamberAddress';
  if (k.includes('mobile') || k.includes('phone') || k.includes('cell') || k.includes('contact')) {
    return 'mobileNo';
  }
  if (k.includes('product')) return 'products';
  if (k === 'status' || k === 'oldnew') return 'status';
  if (k.includes('proposal')) return 'proposalSheet';
  if (k.includes('remark') || k === 'note' || k === 'comment') return 'remarks';
  return null;
}

function colIndexFromRef(ref: string, fallback: number): number {
  const match = /^[A-Z]+/i.exec(ref);
  if (!match) return fallback;
  let col = 0;
  for (const ch of match[0].toUpperCase()) {
    col = col * 26 + (ch.charCodeAt(0) - 64);
  }
  return Math.max(0, col - 1);
}

function rowIndexFromRef(ref: string): number {
  const match = /(\d+)$/.exec(ref);
  return match ? Math.max(0, Number.parseInt(match[1], 10) - 1) : -1;
}

/**
 * Reads ALL worksheets from an .xlsx file AND expands merged cells
 * (critical for the Honorarium sheet where Total, Sales, and MPO span multiple rows).
 */
async function readAllXlsxSheetsWithMerges(
  file: File
): Promise<Array<{ name: string; rows: string[][] }>> {
  const buf = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buf);

  const sharedStrings: string[] = [];
  const ssFile = zip.file(/xl\/sharedStrings\.xml/i)[0];
  if (ssFile) {
    const ssXml = await ssFile.async('string');
    const doc = new DOMParser().parseFromString(ssXml, 'application/xml');
    for (const si of Array.from(doc.getElementsByTagName('si'))) {
      sharedStrings.push(
        Array.from(si.getElementsByTagName('t'))
          .map((t) => t.textContent || '')
          .join('')
      );
    }
  }

  // Read sheet names from workbook.xml
  const sheetNames: Record<string, string> = {};
  const wbFile = zip.file(/xl\/workbook\.xml/i)[0];
  if (wbFile) {
    const wbXml = await wbFile.async('string');
    const wbDoc = new DOMParser().parseFromString(wbXml, 'application/xml');
    const sheetEls = Array.from(wbDoc.getElementsByTagName('sheet'));
    sheetEls.forEach((el, idx) => {
      const name = el.getAttribute('name') || `Sheet${idx + 1}`;
      sheetNames[`sheet${idx + 1}.xml`] = name;
    });
  }

  const sheetFiles = zip
    .file(/xl\/worksheets\/sheet\d+\.xml/i)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  const results: Array<{ name: string; rows: string[][] }> = [];

  for (const sf of sheetFiles) {
    const xml = await sf.async('string');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const grid: string[][] = [];
    const maxColsRef = { v: 0 };

    for (const rowEl of Array.from(doc.getElementsByTagName('row'))) {
      const rAttr = Number.parseInt(rowEl.getAttribute('r') || '0', 10);
      const rIdx = rAttr > 0 ? rAttr - 1 : grid.length;
      while (grid.length <= rIdx) grid.push([]);
      const row = grid[rIdx];
      for (const cellEl of Array.from(rowEl.getElementsByTagName('c'))) {
        const ref = cellEl.getAttribute('r') || '';
        const cIdx = colIndexFromRef(ref, row.length);
        const t = cellEl.getAttribute('t') || '';
        let rawVal = '';
        if (t === 'inlineStr') {
          rawVal = Array.from(cellEl.getElementsByTagName('t'))
            .map((el) => el.textContent || '')
            .join('');
        } else {
          const v = cellEl.getElementsByTagName('v')[0];
          rawVal = v?.textContent || '';
        }
        const resolved =
          t === 's' && rawVal !== ''
            ? sharedStrings[Number.parseInt(rawVal, 10)] ?? rawVal
            : rawVal;
        while (row.length <= cIdx) row.push('');
        row[cIdx] = normText(resolved);
        if (cIdx + 1 > maxColsRef.v) maxColsRef.v = cIdx + 1;
      }
    }

    // Propagate merged cell values into every cell of the merged range
    for (const mc of Array.from(doc.getElementsByTagName('mergeCell'))) {
      const range = mc.getAttribute('ref') || '';
      const [startRef, endRef] = range.split(':');
      if (!startRef || !endRef) continue;
      const r0 = rowIndexFromRef(startRef);
      const c0 = colIndexFromRef(startRef, 0);
      const r1 = rowIndexFromRef(endRef);
      const c1 = colIndexFromRef(endRef, 0);
      if (r0 < 0 || r1 < 0) continue;
      const val = grid[r0]?.[c0] ?? '';
      if (!val) continue;
      // Only fill vertical merges for Total/Sales/MPO (avoid smearing banner headers across columns)
      if (c0 === c1 && r1 > r0) {
        for (let r = r0 + 1; r <= r1; r++) {
          while (grid.length <= r) grid.push([]);
          while (grid[r].length <= c0) grid[r].push('');
          if (!grid[r][c0]) grid[r][c0] = val;
        }
      }
    }

    const cleanedRows = grid.filter((r) => r.some((c) => normText(c) !== ''));
    if (cleanedRows.length > 0) {
      const fileKey = sf.name.split('/').pop()?.toLowerCase() || '';
      results.push({
        name: sheetNames[fileKey] || sf.name.split('/').pop() || 'Sheet',
        rows: cleanedRows,
      });
    }
  }

  return results;
}

function parseTableGrid(
  grid: string[][],
  fallbackDepot: string,
  fallbackMonth: string
): { rows: ParsedHonorariumRow[]; meta: ParsedHonorariumSheetMeta } {
  const meta: ParsedHonorariumSheetMeta = {
    depot: fallbackDepot || undefined,
    yearMonth: fallbackMonth || undefined,
  };

  // Detect header row & column mapping
  let headerIdx = -1;
  let colMap: Partial<Record<ColKey, number>> = {};

  for (let i = 0; i < Math.min(grid.length, 16); i++) {
    const row = grid[i];
    const rowText = row.join(' ');
    extractMetaFromLine(rowText, meta);

    const candidate: Partial<Record<ColKey, number>> = {};
    let hits = 0;
    row.forEach((cell, cIdx) => {
      const key = detectColKey(cell);
      if (key && candidate[key] === undefined) {
        candidate[key] = cIdx;
        hits += 1;
      }
    });
    if (hits >= 4 && (candidate.doctorName !== undefined || candidate.amount !== undefined)) {
      headerIdx = i;
      colMap = candidate;
      break;
    }
  }

  // Fallback to exact screenshot column layout (17 cols) if no header matched
  if (headerIdx === -1) {
    colMap = {
      sl: 0,
      doctorName: 1,
      doctorId: 2,
      degree: 3,
      accountNumber: 4,
      routingNo: 5,
      branchBankName: 6,
      amount: 7,
      total: 8,
      sales: 9,
      mpo: 10,
      chamberAddress: 11,
      mobileNo: 12,
      products: 13,
      status: 14,
      proposalSheet: 15,
      remarks: 16,
    };
  }

  const getCell = (row: string[], key: ColKey): string => {
    const idx = colMap[key];
    return idx !== undefined ? normText(row[idx] || '') : '';
  };

  const rows: ParsedHonorariumRow[] = [];
  let activeMpo = '';
  let activeGroupTotal = 0;
  let activeMpoSales = 0;

  for (let i = headerIdx + 1; i < grid.length; i++) {
    const row = grid[i];
    const joined = row.map(normText).filter(Boolean).join(' ');
    if (!joined) continue;

    // Footer note row
    if (/^n\s*[:.;]?\s*b\b/i.test(joined)) {
      const nbVal = joined.replace(/^n\s*[:.;]?\s*b\s*[:.\-]?\s*/i, '').trim();
      if (nbVal) meta.nbNote = nbVal;
      continue;
    }

    // Check summary rows: Sr.AM / Sr.RSM / AM / RSM
    const slVal = getCell(row, 'sl');
    const docName = getCell(row, 'doctorName');
    const degreeVal = getCell(row, 'degree');
    const mpoCell = getCell(row, 'mpo');
    const chamberVal = getCell(row, 'chamberAddress');

    if (/\bsr\.?\s*am\b/i.test(degreeVal) || /\bsr\.?\s*am\b/i.test(joined)) {
      meta.srAmCount = slVal || meta.srAmCount;
      meta.srAmName = docName || meta.srAmName || 'Vacant';
      if (chamberVal && !meta.area) meta.area = chamberVal;
      continue;
    }
    if (/\bsr\.?\s*rsm\b|\brsm\b/i.test(degreeVal)) {
      meta.srRsmName = docName || meta.srRsmName;
      if (chamberVal) meta.regionLabel = chamberVal;
      continue;
    }
    if (/^(grand\s*total|sub\s*total|total)\b/i.test(docName || slVal)) {
      continue;
    }
    if (/albion\s*laboratories|rx\s*brand|proposal\s*list/i.test(joined)) {
      extractMetaFromLine(joined, meta);
      continue;
    }

    if (!docName && !getCell(row, 'amount')) continue;

    // Track merged / grouped MPO, Total, Sales values
    if (mpoCell) activeMpo = mpoCell;
    const rawGroupTotal = parseNumber(getCell(row, 'total'));
    const rawSales = parseNumber(getCell(row, 'sales'));
    if (rawGroupTotal > 0) activeGroupTotal = rawGroupTotal;
    if (rawSales > 0) activeMpoSales = rawSales;

    const amt = parseNumber(getCell(row, 'amount'));

    rows.push({
      depot: meta.depot || fallbackDepot || 'Rangpur',
      area: meta.area || '',
      doctorName: docName,
      doctorId: getCell(row, 'doctorId'),
      degree: degreeVal,
      accountNumber: getCell(row, 'accountNumber'),
      routingNo: getCell(row, 'routingNo'),
      branchBankName: getCell(row, 'branchBankName'),
      amount: amt,
      mpoGroupTotal: rawGroupTotal || activeGroupTotal,
      mpoSales: rawSales || activeMpoSales,
      mpoName: mpoCell || activeMpo,
      chamberAddress: chamberVal,
      mobileNo: getCell(row, 'mobileNo'),
      products: getCell(row, 'products'),
      status: getCell(row, 'status') || 'Old',
      proposalSheet: getCell(row, 'proposalSheet'),
      remarks: getCell(row, 'remarks'),
    });
  }

  return { rows, meta };
}

function parseCsvText(text: string): string[][] {
  const delim = text.includes('\t') && !text.includes(',') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delim && !inQuotes) {
      row.push(normText(cell));
      cell = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(normText(cell));
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(normText(cell));
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

/**
 * OCR parser for Honorarium table Pictures (PNG / JPG / WebP) using positional word boxes.
 */
async function parseHonorariumPicture(
  file: File,
  fallbackDepot: string,
  fallbackMonth: string
): Promise<ParsedHonorariumResult> {
  const { createWorker, PSM } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
    const url = URL.createObjectURL(file);
    let data: Awaited<ReturnType<typeof worker.recognize>>['data'];
    try {
      const res = await worker.recognize(url, {}, { blocks: true });
      data = res.data;
    } finally {
      URL.revokeObjectURL(url);
    }

    const words: Array<{ x0: number; x1: number; y: number; text: string }> = [];
    for (const block of data.blocks || []) {
      for (const para of block.paragraphs || []) {
        for (const line of para.lines || []) {
          for (const w of line.words || []) {
            const t = normText(w.text || '');
            if (!t || /^[|¦[\]{}]+$/.test(t)) continue;
            words.push({
              x0: w.bbox.x0,
              x1: w.bbox.x1,
              y: (w.bbox.y0 + w.bbox.y1) / 2,
              text: t,
            });
          }
        }
      }
    }

    // Group words into horizontal lines by Y center proximity
    words.sort((a, b) => a.y - b.y || a.x0 - b.x0);
    const lines: Array<{ y: number; words: typeof words }> = [];
    for (const w of words) {
      const last = lines[lines.length - 1];
      if (!last || Math.abs(w.y - last.y) > 12) {
        lines.push({ y: w.y, words: [w] });
      } else {
        last.words.push(w);
        last.y = (last.y * (last.words.length - 1) + w.y) / last.words.length;
      }
    }
    for (const line of lines) line.words.sort((a, b) => a.x0 - b.x0);

    const meta: ParsedHonorariumSheetMeta = {
      depot: fallbackDepot || undefined,
      yearMonth: fallbackMonth || undefined,
    };

    // Detect header line & column centers
    let headerLineIdx = -1;
    const colCenters: Partial<Record<ColKey, number>> = {};

    for (let i = 0; i < Math.min(lines.length, 15); i++) {
      const lineText = lines[i].words.map((w) => w.text).join(' ');
      extractMetaFromLine(lineText, meta);

      const lower = lineText.toLowerCase();
      if (
        (lower.includes('doctor') && (lower.includes('degree') || lower.includes('amount'))) ||
        (lower.includes('mpo') && lower.includes('products'))
      ) {
        headerLineIdx = i;
        // Estimate column anchors from header words
        const lw = lines[i].words;
        const findAnchor = (re: RegExp, fallback?: number): number | undefined => {
          const hit = lw.find((w) => re.test(w.text));
          return hit ? (hit.x0 + hit.x1) / 2 : fallback;
        };
        colCenters.sl = findAnchor(/^sl$/i);
        colCenters.doctorName = findAnchor(/^doctor$|^name$/i);
        colCenters.doctorId = findAnchor(/^id$/i);
        colCenters.degree = findAnchor(/^degree$/i);
        colCenters.accountNumber = findAnchor(/^account$/i);
        colCenters.routingNo = findAnchor(/^routing$/i);
        colCenters.branchBankName = findAnchor(/^branch$|^bank$/i);
        colCenters.amount = findAnchor(/^amount$/i);
        colCenters.total = findAnchor(/^total$/i);
        colCenters.sales = findAnchor(/^sales$/i);
        colCenters.mpo = findAnchor(/^mpo$/i);
        colCenters.chamberAddress = findAnchor(/^chamb[ae]r$/i);
        colCenters.mobileNo = findAnchor(/^mobile$/i);
        colCenters.products = findAnchor(/^products?$/i);
        colCenters.status = findAnchor(/^status$/i);
        colCenters.proposalSheet = findAnchor(/^proposal$/i);
        colCenters.remarks = findAnchor(/^remarks?$/i);
        break;
      }
    }

    const orderedCols = (Object.entries(colCenters) as Array<[ColKey, number | undefined]>)
      .filter((entry): entry is [ColKey, number] => typeof entry[1] === 'number')
      .sort((a, b) => a[1] - b[1]);

    const rows: ParsedHonorariumRow[] = [];

    if (headerLineIdx !== -1 && orderedCols.length >= 4) {
      let activeMpo = '';
      let activeGroupTotal = 0;
      let activeMpoSales = 0;

      for (let i = headerLineIdx + 1; i < lines.length; i++) {
        const lineText = lines[i].words.map((w) => w.text).join(' ');
        if (/^n\s*[:.;]?\s*b\b/i.test(lineText)) {
          meta.nbNote = lineText.replace(/^n\s*[:.;]?\s*b\s*[:.\-]?\s*/i, '').trim();
          continue;
        }
        if (/\bsr\.?\s*am\b/i.test(lineText)) {
          meta.srAmName = 'Vacant';
          continue;
        }
        if (/\bsr\.?\s*rsm\b/i.test(lineText)) {
          const rsmName = lineText.replace(/\bsr\.?\s*rsm\b.*$/i, '').trim();
          if (rsmName) meta.srRsmName = rsmName;
          continue;
        }

        const bucket: Partial<Record<ColKey, string[]>> = {};
        for (const w of lines[i].words) {
          const cx = (w.x0 + w.x1) / 2;
          let bestKey = orderedCols[0][0];
          let bestDist = Math.abs(cx - orderedCols[0][1]);
          for (let k = 1; k < orderedCols.length; k++) {
            const d = Math.abs(cx - orderedCols[k][1]);
            if (d < bestDist) {
              bestDist = d;
              bestKey = orderedCols[k][0];
            }
          }
          if (!bucket[bestKey]) bucket[bestKey] = [];
          bucket[bestKey]!.push(w.text);
        }

        const get = (k: ColKey) => normText((bucket[k] || []).join(' '));
        const docName = get('doctorName');
        const amt = parseNumber(get('amount'));
        if (!docName && amt <= 0) continue;

        const mpo = get('mpo');
        const tot = parseNumber(get('total'));
        const sales = parseNumber(get('sales'));
        if (mpo) activeMpo = mpo;
        if (tot > 0) activeGroupTotal = tot;
        if (sales > 0) activeMpoSales = sales;

        rows.push({
          depot: meta.depot || fallbackDepot || 'Rangpur',
          area: meta.area || '',
          doctorName: docName,
          doctorId: get('doctorId'),
          degree: get('degree'),
          accountNumber: get('accountNumber'),
          routingNo: get('routingNo'),
          branchBankName: get('branchBankName'),
          amount: amt,
          mpoGroupTotal: tot || activeGroupTotal,
          mpoSales: sales || activeMpoSales,
          mpoName: mpo || activeMpo,
          chamberAddress: get('chamberAddress'),
          mobileNo: get('mobileNo'),
          products: get('products'),
          status: get('status') || 'Old',
          proposalSheet: get('proposalSheet'),
          remarks: get('remarks'),
        });
      }
    }

    const depotKey = (meta.depot || fallbackDepot || 'Rangpur').trim();
    return {
      rows,
      meta,
      sheetMetas: { [depotKey.toLowerCase()]: meta },
      sourceKind: 'picture',
    };
  } finally {
    await worker.terminate();
  }
}

export async function parseDoctorHonorariumFile(
  file: File,
  fallbackDepot: string,
  fallbackMonth: string
): Promise<ParsedHonorariumResult> {
  const lower = file.name.toLowerCase();
  const isImage =
    file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(lower);

  if (isImage) {
    return parseHonorariumPicture(file, fallbackDepot, fallbackMonth);
  }

  if (lower.endsWith('.xlsx')) {
    const sheets = await readAllXlsxSheetsWithMerges(file);
    const allRows: ParsedHonorariumRow[] = [];
    const sheetMetas: Record<string, ParsedHonorariumSheetMeta> = {};
    let primaryMeta: ParsedHonorariumSheetMeta = {
      depot: fallbackDepot || undefined,
      yearMonth: fallbackMonth || undefined,
    };

    for (const sheet of sheets) {
      const sheetFallbackDepot =
        !/^sheet\d*$/i.test(sheet.name) && sheet.name.trim()
          ? sheet.name.trim()
          : fallbackDepot;
      const parsed = parseTableGrid(sheet.rows, sheetFallbackDepot, fallbackMonth);
      if (parsed.rows.length > 0) {
        allRows.push(...parsed.rows);
        const depotKey = (parsed.meta.depot || sheetFallbackDepot || 'Rangpur').toLowerCase();
        sheetMetas[depotKey] = parsed.meta;
        if (!primaryMeta.yearMonth && parsed.meta.yearMonth) primaryMeta.yearMonth = parsed.meta.yearMonth;
        if (!primaryMeta.depot && parsed.meta.depot) primaryMeta.depot = parsed.meta.depot;
        if (!primaryMeta.area && parsed.meta.area) primaryMeta.area = parsed.meta.area;
        if (!primaryMeta.srRsmName && parsed.meta.srRsmName) primaryMeta = { ...parsed.meta };
      }
    }

    return { rows: allRows, meta: primaryMeta, sheetMetas, sourceKind: 'excel' };
  }

  if (lower.endsWith('.xls')) {
    const grid = await readSpreadsheetRows(file);
    if (!grid) {
      throw new Error('Could not read Excel (.xls) file. Please save as .xlsx or .csv.');
    }
    const parsed = parseTableGrid(grid, fallbackDepot, fallbackMonth);
    const depotKey = (parsed.meta.depot || fallbackDepot || 'Rangpur').toLowerCase();
    return {
      rows: parsed.rows,
      meta: parsed.meta,
      sheetMetas: { [depotKey]: parsed.meta },
      sourceKind: 'excel',
    };
  }

  const text = await file.text();
  const grid = parseCsvText(text);
  const parsed = parseTableGrid(grid, fallbackDepot, fallbackMonth);
  const depotKey = (parsed.meta.depot || fallbackDepot || 'Rangpur').toLowerCase();
  return {
    rows: parsed.rows,
    meta: parsed.meta,
    sheetMetas: { [depotKey]: parsed.meta },
    sourceKind: 'csv',
  };
}
