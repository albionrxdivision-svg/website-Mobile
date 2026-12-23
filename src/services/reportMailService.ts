import { DepotDetailReportData } from '../types/depot';

export const REPORT_MAIL_STORAGE_KEY = 'rangpur_depot_report_mail_v1:config';
export const REPORT_MAIL_PREFIX = 'rangpur_depot_report_mail_v1:';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface ReportMailConfig {
  recipients: string[];
  enabled: boolean;
  sendTime: string; // HH:MM (24h, Asia/Dhaka)
  timezone: string; // 'Asia/Dhaka'
  lastSentDate?: string; // YYYY-MM-DD
  lastSentAtMs?: number;
  lastError?: string;
}

export const DEFAULT_REPORT_MAIL_CONFIG: ReportMailConfig = {
  recipients: [],
  enabled: false,
  sendTime: '09:00',
  timezone: 'Asia/Dhaka',
};

export function isValidEmailAddress(raw: string): boolean {
  return EMAIL_RE.test(raw.trim());
}

export function readReportMailConfig(): ReportMailConfig {
  try {
    const raw = localStorage.getItem(REPORT_MAIL_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_REPORT_MAIL_CONFIG };
    const parsed = JSON.parse(raw) as Partial<ReportMailConfig>;
    const recipients = Array.isArray(parsed.recipients)
      ? Array.from(
          new Set(
            parsed.recipients
              .map((e) => String(e || '').trim().toLowerCase())
              .filter((e) => isValidEmailAddress(e))
          )
        )
      : [];
    const rawTime = String(parsed.sendTime || '09:00').trim();
    const sendTime = /^\d{2}:\d{2}$/.test(rawTime) ? rawTime : '09:00';
    return {
      recipients,
      enabled: Boolean(parsed.enabled),
      sendTime,
      timezone: 'Asia/Dhaka',
      ...(parsed.lastSentDate ? { lastSentDate: String(parsed.lastSentDate) } : {}),
      ...(parsed.lastSentAtMs ? { lastSentAtMs: Number(parsed.lastSentAtMs) } : {}),
      ...(parsed.lastError ? { lastError: String(parsed.lastError) } : {}),
    };
  } catch {
    return { ...DEFAULT_REPORT_MAIL_CONFIG };
  }
}

export function writeReportMailConfig(config: ReportMailConfig): void {
  try {
    localStorage.setItem(REPORT_MAIL_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function getDhakaNowInfo(now = new Date()): {
  isoDate: string;
  hhmm: string;
  displayDateTime: string;
} {
  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const year = dateParts.find((p) => p.type === 'year')?.value || '2026';
  const month = dateParts.find((p) => p.type === 'month')?.value || '01';
  const day = dateParts.find((p) => p.type === 'day')?.value || '01';

  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const hour = timeParts.find((p) => p.type === 'hour')?.value || '00';
  const minute = timeParts.find((p) => p.type === 'minute')?.value || '00';

  const displayDateTime = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(now);

  return {
    isoDate: `${year}-${month}-${day}`,
    hhmm: `${hour === '24' ? '00' : hour}:${minute}`,
    displayDateTime,
  };
}

function fmtNum(val: number): string {
  const n = Number(val) || 0;
  return Math.round(n).toLocaleString('en-IN');
}

function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function csvCell(val: string | number): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replaceAll('"', '""')}"`;
  return s;
}

function toBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function toBase64UrlUtf8(str: string): string {
  return toBase64Utf8(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeMimeHeader(value: string): string {
  return `=?UTF-8?B?${toBase64Utf8(value)}?=`;
}

export interface BuiltReportEmail {
  subject: string;
  htmlBody: string;
  textBody: string;
  csvFilename: string;
  csvContent: string;
}

export function buildRangpurDailyReportEmail(
  data: DepotDetailReportData,
  selectedMonth: string
): BuiltReportEmail {
  const { isoDate, displayDateTime } = getDhakaNowInfo();
  const dateCols = data.dateColumns || [];
  const monthTotalCollection = dateCols.reduce(
    (sum, col) => sum + (Number(data.allDateTotals[col.isoDate]) || 0),
    0
  );

  // Build CSV attachment for Day Wise Bank Collection
  const csvLines: string[] = [];
  csvLines.push(
    [
      'Region/Depot',
      'Area',
      'Code',
      'Employee Name',
      'Designation',
      ...dateCols.map((c) => c.label),
      'Total Collection',
    ]
      .map(csvCell)
      .join(',')
  );

  const memberRows = data.rows.filter((r) => r.rowKind === 'member');
  for (const r of memberRows) {
    const rowTotal = dateCols.reduce(
      (acc, c) => acc + (Number(r.dailyAmounts?.[c.isoDate]) || 0),
      0
    );
    csvLines.push(
      [
        r.regionName || r.depot || '',
        r.area || '',
        r.code || '',
        r.name || '',
        r.designation || '',
        ...dateCols.map((c) => Math.round(Number(r.dailyAmounts?.[c.isoDate]) || 0)),
        Math.round(rowTotal),
      ]
        .map(csvCell)
        .join(',')
    );
  }
  csvLines.push(
    [
      'GRAND TOTAL',
      '',
      '',
      `${memberRows.length} Staff`,
      '',
      ...dateCols.map((c) => Math.round(Number(data.allDateTotals[c.isoDate]) || 0)),
      Math.round(monthTotalCollection),
    ]
      .map(csvCell)
      .join(',')
  );
  const csvContent = `\uFEFF${csvLines.join('\r\n')}`;
  const csvFilename = `rangpur-depot-day-wise-${selectedMonth || isoDate}.csv`;

  // Recent 7 active day totals for clean email preview table
  const daySummaryRows = dateCols
    .map((c) => ({
      label: c.label,
      isoDate: c.isoDate,
      total: Number(data.allDateTotals[c.isoDate]) || 0,
    }))
    .filter((d) => d.total > 0);

  const lastRowsHtml =
    daySummaryRows.length > 0
      ? daySummaryRows
          .slice(-14)
          .map(
            (d) => `
          <tr>
            <td style="padding:6px 10px;border:1px solid #d5e0ee;font-size:12px;">${escapeHtml(d.label)}</td>
            <td style="padding:6px 10px;border:1px solid #d5e0ee;font-size:12px;text-align:right;font-weight:600;color:#0f766e;">৳${fmtNum(d.total)}</td>
          </tr>`
          )
          .join('')
      : `<tr><td colspan="2" style="padding:8px 10px;border:1px solid #d5e0ee;font-size:12px;color:#64748b;text-align:center;">No collections recorded yet in this period.</td></tr>`;

  const subject = `Rangpur Depot Day-Wise Collection Report (${selectedMonth || isoDate})`;

  const textLines = [
    subject,
    `Generated: ${displayDateTime} (Asia/Dhaka)`,
    `Total Staff: ${memberRows.length}`,
    `Total Day-Wise Collection: BDT ${fmtNum(monthTotalCollection)}`,
    '',
    'Date-wise Summary:',
    ...(daySummaryRows.length > 0
      ? daySummaryRows.map((d) => `- ${d.label}: BDT ${fmtNum(d.total)}`)
      : ['- No collections recorded yet.']),
    '',
    `Full sheet CSV attached: ${csvFilename}`,
  ];

  const htmlBody = `
    <div style="font-family:Arial,sans-serif;color:#0f172a;max-width:640px;margin:0 auto;">
      <div style="background:#071A36;color:#ffffff;padding:16px 20px;border-radius:8px 8px 0 0;">
        <h2 style="margin:0;font-size:18px;">Rangpur Depot — Day-Wise Collection Report</h2>
        <p style="margin:4px 0 0;font-size:12px;color:#93c5fd;">Period: ${escapeHtml(selectedMonth || isoDate)} · Sent: ${escapeHtml(displayDateTime)} (Asia/Dhaka)</p>
      </div>
      <div style="border:1px solid #cbd5e1;border-top:none;padding:16px 20px;border-radius:0 0 8px 8px;background:#ffffff;">
        <table style="width:100%;border-collapse:collapse;margin-bottom:14px;">
          <tr>
            <td style="padding:10px;background:#f0f9ff;border:1px solid #bae6fd;border-radius:6px;width:50%;">
              <div style="font-size:11px;color:#0369a1;">Total Staff</div>
              <div style="font-size:18px;font-weight:700;color:#0c4a6e;">${memberRows.length}</div>
            </td>
            <td style="padding:10px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:6px;width:50%;">
              <div style="font-size:11px;color:#047857;">Total Collection</div>
              <div style="font-size:18px;font-weight:700;color:#065f46;">৳${fmtNum(monthTotalCollection)}</div>
            </td>
          </tr>
        </table>
        <h3 style="margin:12px 0 6px;font-size:13px;color:#1e293b;">Day-Wise Collection Summary</h3>
        <table style="width:100%;border-collapse:collapse;">
          <thead>
            <tr style="background:#f1f5f9;">
              <th style="padding:6px 10px;border:1px solid #d5e0ee;font-size:12px;text-align:left;">Date</th>
              <th style="padding:6px 10px;border:1px solid #d5e0ee;font-size:12px;text-align:right;">Collection</th>
            </tr>
          </thead>
          <tbody>
            ${lastRowsHtml}
          </tbody>
        </table>
        <p style="margin:14px 0 0;font-size:11.5px;color:#475569;">
          Full day-wise report CSV is attached as <strong>${escapeHtml(csvFilename)}</strong>.
        </p>
      </div>
    </div>
  `;

  return {
    subject,
    htmlBody,
    textBody: textLines.join('\n'),
    csvFilename,
    csvContent,
  };
}

export async function sendGmailReportEmail(params: {
  accessToken: string;
  to: string[];
  subject: string;
  htmlBody: string;
  textBody: string;
  csvFilename: string;
  csvContent: string;
}): Promise<{ id: string }> {
  const { accessToken, to, subject, htmlBody, textBody, csvFilename, csvContent } = params;
  const cleanTo = to.map((e) => e.trim()).filter(isValidEmailAddress);
  if (!cleanTo.length) {
    throw new Error('Please add at least one valid recipient email address.');
  }

  const boundary = `rangpur_mixed_${Date.now()}`;
  const altBoundary = `rangpur_alt_${Date.now()}`;

  const mimeParts = [
    `To: ${cleanTo.join(', ')}`,
    `Subject: ${encodeMimeHeader(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
    '',
    `--${altBoundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    toBase64Utf8(textBody),
    '',
    `--${altBoundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    toBase64Utf8(htmlBody),
    '',
    `--${altBoundary}--`,
    '',
    `--${boundary}`,
    `Content-Type: text/csv; charset="UTF-8"; name="${csvFilename}"`,
    'Content-Transfer-Encoding: base64',
    `Content-Disposition: attachment; filename="${csvFilename}"`,
    '',
    toBase64Utf8(csvContent),
    '',
    `--${boundary}--`,
  ];

  const raw = toBase64UrlUtf8(mimeParts.join('\r\n'));

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  if (!res.ok) {
    let errText = '';
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      errText = json?.error?.message || '';
    } catch {
      errText = await res.text().catch(() => '');
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        errText
          ? `Gmail permission required (${res.status}): ${errText}`
          : 'Gmail permission required. Please reconnect Google to allow sending emails.'
      );
    }
    throw new Error(errText || `Failed to send email (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as { id?: string };
  return { id: String(data?.id || '') };
}
