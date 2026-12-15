import { DepotDetailReportData } from '../types/depot';

function csvCell(val: string | number): string {
  return `"${String(val ?? '').replaceAll('"', '""')}"`;
}

function fmtNum(val: number): string {
  const n = Number(val) || 0;
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: n % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

function triggerPngDownload(canvas: HTMLCanvasElement, filename: string): void {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }, 'image/png');
}

function slug(raw: string): string {
  return (
    String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'depot'
  );
}

export function exportEmployeeDuesCollectionCsv(data: DepotDetailReportData): string {
  const header = [
    'Code',
    'Employee Name',
    'Designation',
    'Area',
    'Opening Balance',
    'Sales',
    'Total',
    'Return',
    'Salary',
    'Settlement',
    'Others',
    'Bank Collection',
    'Dues Balance',
  ];
  const lines = [header.map(csvCell).join(',')];

  for (const r of data.rows) {
    lines.push(
      [
        r.code,
        r.name,
        r.designation,
        r.area,
        r.openingBalance,
        r.sales,
        r.total,
        r.returnAmt,
        r.salaryAmt,
        r.settlementAmt,
        r.othersAmt,
        r.bankCollection,
        r.duesBalance,
      ]
        .map(csvCell)
        .join(',')
    );
  }

  lines.push(
    [
      '',
      'Grand Total',
      '',
      '',
      data.totalOpeningBalance,
      data.totalSales,
      data.totalCombined,
      data.totalReturn,
      data.totalSalary,
      data.totalSettlement,
      data.totalOthers,
      data.grandTotalCollection,
      data.totalDuesBalance,
    ]
      .map(csvCell)
      .join(',')
  );

  return `\uFEFF${lines.join('\n')}`;
}

export function exportDayWiseCollectionMatrixCsv(data: DepotDetailReportData): string {
  const dateLabels = data.dateColumns.map((c) => c.label);
  const topRow = [
    'All Region Collection',
    '',
    '',
    '',
    ...data.dateColumns.map((c) => data.allDateTotals[c.isoDate] || 0),
    data.grandTotalCollection,
  ];
  const header = ['SL', 'Employee Name', 'Desig.', 'Area', ...dateLabels, 'Total'];

  const lines = [topRow.map(csvCell).join(','), header.map(csvCell).join(',')];

  for (const r of data.rows) {
    lines.push(
      [
        r.code,
        r.name,
        r.designation,
        r.area,
        ...data.dateColumns.map((c) => r.dailyAmounts[c.isoDate] || 0),
        r.bankCollection,
      ]
        .map(csvCell)
        .join(',')
    );
  }

  if (data.regionSummaryRows.length > 0) {
    lines.push('');
    lines.push(csvCell('All Region Collection'));
    for (const reg of data.regionSummaryRows) {
      lines.push(
        [
          reg.code,
          reg.name,
          reg.designation,
          reg.area || reg.regionName,
          ...data.dateColumns.map((c) => reg.dailyAmounts[c.isoDate] || 0),
          reg.bankCollection,
        ]
          .map(csvCell)
          .join(',')
      );
    }
  }

  return `\uFEFF${lines.join('\n')}`;
}

export function exportDateWiseBankLogCsv(data: DepotDetailReportData): string {
  const header = [
    'Date',
    'Name Of Bank & Branch Name',
    'Region Name',
    'Amount',
    'Code',
    'Profile',
    'Remarks',
  ];
  const lines = [header.map(csvCell).join(',')];

  for (const row of data.dateLogRows) {
    lines.push(
      [
        row.displayDate,
        row.bankAndBranch,
        row.regionName,
        row.amount,
        row.code,
        row.profile,
        row.remarks,
      ]
        .map(csvCell)
        .join(',')
    );
  }

  lines.push(
    ['Grand Total Bank Deposit', '', '', data.grandTotalCollection, '', '', '']
      .map(csvCell)
      .join(',')
  );

  return `\uFEFF${lines.join('\n')}`;
}

export function downloadEmployeeDuesCollectionPng(data: DepotDetailReportData): void {
  const rows = data.rows.slice(0, 180);
  const colWidths = [52, 200, 74, 96, 86, 78, 84, 68, 72, 78, 68, 96, 92];
  const totalWidth = colWidths.reduce((a, b) => a + b, 0);
  const rowH = 24;
  const headerH = 66;
  const footerH = 38;
  const height = headerH + Math.max(1, rows.length) * rowH + footerH;

  const canvas = document.createElement('canvas');
  const scale = 2;
  canvas.width = totalWidth * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(scale, scale);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, totalWidth, height);

  // Title Bar
  ctx.fillStyle = '#071A36';
  ctx.fillRect(0, 0, totalWidth, 36);
  const prefix = `Albion Rx Brand ${data.depotDisplayName} — `;
  const suffix = `Employee-wise Dues & Collection Report | ${data.periodTitle}`;
  ctx.font = '700 15px system-ui, -apple-system, sans-serif';
  const pw = ctx.measureText(prefix).width;
  const sw = ctx.measureText(suffix).width;
  const startX = Math.max(12, (totalWidth - (pw + sw)) / 2);
  ctx.fillStyle = '#00B0F0';
  ctx.fillText(prefix, startX, 23);
  ctx.fillStyle = '#FF4D29';
  ctx.fillText(suffix, startX + pw, 23);

  // Header Row
  const headers = [
    'Code',
    'Employee Name',
    'Desig.',
    'Area',
    'Opening',
    'Sales',
    'Total',
    'Return',
    'Salary',
    'Settle.',
    'Others',
    'Bank Coll.',
    'Dues Bal.',
  ];
  ctx.fillStyle = '#071A36';
  ctx.fillRect(0, 36, totalWidth, 30);
  ctx.font = '700 11px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#FFFFFF';

  let x = 0;
  headers.forEach((h, i) => {
    const w = colWidths[i];
    ctx.strokeStyle = '#94A3B8';
    ctx.strokeRect(x, 36, w, 30);
    if (i >= 4) {
      ctx.textAlign = 'right';
      ctx.fillText(h, x + w - 6, 55);
    } else if (i === 1) {
      ctx.textAlign = 'left';
      ctx.fillText(h, x + 6, 55);
    } else {
      ctx.textAlign = 'center';
      ctx.fillText(h, x + w / 2, 55);
    }
    x += w;
  });

  // Rows
  rows.forEach((r, idx) => {
    const y = headerH + idx * rowH;
    const isReg = r.rowKind === 'region_subtotal';
    const isArea = r.rowKind === 'area_subtotal';
    ctx.fillStyle = isReg ? '#33C5E8' : isArea ? '#92D050' : '#FFFFFF';
    ctx.fillRect(0, y, totalWidth, rowH);

    const vals = [
      r.code || '-',
      r.name,
      r.designation,
      r.area || '-',
      fmtNum(r.openingBalance),
      isReg || isArea ? fmtNum(r.sales) : r.sales ? fmtNum(r.sales) : '',
      fmtNum(r.total),
      isReg || isArea ? fmtNum(r.returnAmt) : r.returnAmt ? fmtNum(r.returnAmt) : '',
      isReg || isArea ? fmtNum(r.salaryAmt) : r.salaryAmt ? fmtNum(r.salaryAmt) : '',
      isReg || isArea ? fmtNum(r.settlementAmt) : r.settlementAmt ? fmtNum(r.settlementAmt) : '',
      isReg || isArea ? fmtNum(r.othersAmt) : r.othersAmt ? fmtNum(r.othersAmt) : '',
      fmtNum(r.bankCollection),
      fmtNum(r.duesBalance),
    ];

    let cx = 0;
    vals.forEach((v, i) => {
      const w = colWidths[i];
      ctx.strokeStyle = '#CBD5E1';
      ctx.strokeRect(cx, y, w, rowH);
      ctx.fillStyle = '#0F172A';
      ctx.font =
        isReg || isArea
          ? '700 11px system-ui, -apple-system, sans-serif'
          : i === 11
            ? 'italic 11px system-ui, -apple-system, sans-serif'
            : '400 11px system-ui, -apple-system, sans-serif';
      if (i >= 4) {
        ctx.textAlign = 'right';
        ctx.fillText(v, cx + w - 6, y + 16);
      } else if (i === 1) {
        ctx.textAlign = 'left';
        ctx.fillText(v.slice(0, 28), cx + 6, y + 16);
      } else {
        ctx.textAlign = 'center';
        ctx.fillText(v.slice(0, 14), cx + w / 2, y + 16);
      }
      cx += w;
    });
  });

  // Footer
  const fy = headerH + Math.max(1, rows.length) * rowH;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, fy, totalWidth, footerH);
  ctx.font = '700 12px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#DC2626';
  ctx.textAlign = 'right';
  ctx.fillText(
    `Total Bank Collection = ${fmtNum(data.grandTotalCollection)}    |    Net Dues Balance = ${fmtNum(data.totalDuesBalance)}`,
    totalWidth - 14,
    fy + 24
  );

  triggerPngDownload(
    canvas,
    `${slug(data.depotDisplayName)}-employee-dues-${slug(data.periodTitle)}.png`
  );
}

export function downloadDayWiseCollectionMatrixPng(data: DepotDetailReportData): void {
  const rows = data.rows.slice(0, 160);
  const dateCols = data.dateColumns.length > 0 ? data.dateColumns : [{ isoDate: '', label: 'Total' }];
  const baseWidths = [48, 195, 64, 92];
  const dateColW = 66;
  const totalColW = 84;
  const totalWidth =
    baseWidths.reduce((a, b) => a + b, 0) + dateCols.length * dateColW + totalColW;
  const rowH = 22;
  const headerH = 104;
  const footerBlocksH =
    data.regionSummaryRows.length > 0 ? 34 + data.regionSummaryRows.length * rowH + 14 : 14;
  const height = headerH + Math.max(1, rows.length) * rowH + footerBlocksH;

  const canvas = document.createElement('canvas');
  const scale = 2;
  canvas.width = totalWidth * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(scale, scale);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, totalWidth, height);

  ctx.fillStyle = '#0F172A';
  ctx.font = '800 18px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    `${data.depotDisplayName} Day Wise Bank Collection ${data.shortPeriodTitle}`,
    totalWidth / 2,
    25
  );

  // Top summary strip
  const leftW = baseWidths.reduce((a, b) => a + b, 0);
  ctx.strokeStyle = '#64748B';
  ctx.strokeRect(0, 36, leftW, 24);
  ctx.font = '700 11px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#0F172A';
  ctx.fillText('All Region Collection', leftW / 2, 52);

  dateCols.forEach((c, idx) => {
    const cx = leftW + idx * dateColW;
    ctx.strokeRect(cx, 36, dateColW, 24);
    ctx.textAlign = 'right';
    ctx.fillText(fmtNum(data.allDateTotals[c.isoDate] || 0), cx + dateColW - 5, 52);
  });

  ctx.fillStyle = '#000000';
  ctx.fillRect(totalWidth - totalColW, 36, totalColW, 24);
  ctx.fillStyle = '#FF3B30';
  ctx.font = '800 12px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(fmtNum(data.grandTotalCollection), totalWidth - 6, 52);

  // Column Header
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 60, totalWidth, 44);
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 11px system-ui, -apple-system, sans-serif';
  let hx = 0;
  ['SL', 'Employe Name', 'Desig.', 'Area'].forEach((label, i) => {
    const w = baseWidths[i];
    ctx.strokeStyle = '#64748B';
    ctx.strokeRect(hx, 60, w, 44);
    ctx.textAlign = 'center';
    ctx.fillText(label, hx + w / 2, 86);
    hx += w;
  });

  ctx.strokeRect(leftW, 60, dateCols.length * dateColW, 20);
  ctx.textAlign = 'center';
  ctx.fillText('Date Wise Bank Statement', leftW + (dateCols.length * dateColW) / 2, 74);

  dateCols.forEach((c, i) => {
    const cx = leftW + i * dateColW;
    ctx.strokeRect(cx, 80, dateColW, 24);
    ctx.fillText(c.label, cx + dateColW / 2, 96);
  });
  ctx.strokeRect(totalWidth - totalColW, 60, totalColW, 44);
  ctx.fillText('Total', totalWidth - totalColW / 2, 86);

  // Data rows
  rows.forEach((r, idx) => {
    const y = headerH + idx * rowH;
    const isReg = r.rowKind === 'region_subtotal';
    const isArea = r.rowKind === 'area_subtotal';
    ctx.fillStyle = isReg ? '#33C5E8' : isArea ? '#92D050' : '#FFFFFF';
    ctx.fillRect(0, y, totalWidth, rowH);

    const drawCellText = (cx: number, w: number, text: string, align: 'left' | 'center' | 'right') => {
      ctx.strokeStyle = '#CBD5E1';
      ctx.strokeRect(cx, y, w, rowH);
      ctx.fillStyle = '#0F172A';
      ctx.font = isReg || isArea ? '700 10px system-ui, sans-serif' : '400 10px system-ui, sans-serif';
      ctx.textAlign = align;
      const tx = align === 'right' ? cx + w - 5 : align === 'left' ? cx + 5 : cx + w / 2;
      ctx.fillText(text, tx, y + 15);
    };

    let rx = 0;
    drawCellText(rx, baseWidths[0], r.code || '-', 'center');
    rx += baseWidths[0];
    drawCellText(rx, baseWidths[1], r.name.slice(0, 26), 'left');
    rx += baseWidths[1];
    drawCellText(rx, baseWidths[2], r.designation, 'center');
    rx += baseWidths[2];
    drawCellText(rx, baseWidths[3], (r.area || '-').slice(0, 14), 'center');
    rx += baseWidths[3];

    dateCols.forEach((c) => {
      const val = r.dailyAmounts[c.isoDate] || 0;
      const text = isReg || isArea ? fmtNum(val) : val ? fmtNum(val) : '';
      drawCellText(rx, dateColW, text, 'right');
      rx += dateColW;
    });

    drawCellText(rx, totalColW, fmtNum(r.bankCollection), 'right');
  });

  // Bottom All Region Collection
  if (data.regionSummaryRows.length > 0) {
    const by = headerH + rows.length * rowH + 10;
    ctx.fillStyle = '#FFFF00';
    ctx.fillRect(0, by, leftW, 24);
    ctx.strokeStyle = '#64748B';
    ctx.strokeRect(0, by, leftW, 24);
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('All Region Collection', leftW / 2, by + 16);

    data.regionSummaryRows.forEach((reg, idx) => {
      const ry = by + 24 + idx * rowH;
      ctx.fillStyle = '#071A36';
      ctx.fillRect(0, ry, totalWidth, rowH);
      let cx = 0;
      const writeNavy = (w: number, text: string, align: 'left' | 'center' | 'right') => {
        ctx.strokeStyle = '#475569';
        ctx.strokeRect(cx, ry, w, rowH);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '700 10px system-ui, sans-serif';
        ctx.textAlign = align;
        const tx = align === 'right' ? cx + w - 5 : align === 'left' ? cx + 5 : cx + w / 2;
        ctx.fillText(text, tx, ry + 15);
        cx += w;
      };
      writeNavy(baseWidths[0], reg.code || '-', 'center');
      writeNavy(baseWidths[1], reg.name.slice(0, 26), 'left');
      writeNavy(baseWidths[2], reg.designation, 'center');
      writeNavy(baseWidths[3], (reg.area || reg.regionName).slice(0, 14), 'center');
      dateCols.forEach((c) => {
        writeNavy(dateColW, fmtNum(reg.dailyAmounts[c.isoDate] || 0), 'right');
      });
      writeNavy(totalColW, fmtNum(reg.bankCollection), 'right');
    });
  }

  triggerPngDownload(
    canvas,
    `${slug(data.depotDisplayName)}-day-wise-collection-${slug(data.periodTitle)}.png`
  );
}

export function downloadDateWiseBankLogPng(data: DepotDetailReportData): void {
  const rows = data.dateLogRows.slice(0, 180);
  const widths = [92, 260, 120, 96, 76, 150, 120];
  const totalWidth = widths.reduce((a, b) => a + b, 0);
  const rowH = 24;
  const headerH = 68;
  const footerH = 34;
  const height = headerH + Math.max(1, rows.length) * rowH + footerH;

  const canvas = document.createElement('canvas');
  const scale = 2;
  canvas.width = totalWidth * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(scale, scale);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, totalWidth, height);

  ctx.fillStyle = '#071A36';
  ctx.fillRect(0, 0, totalWidth, 38);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 17px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    `Date-wise Bank Collection — ${data.periodTitle} ${data.depotDisplayName}`,
    totalWidth / 2,
    25
  );

  const headers = [
    'Date',
    'Name Of Bank & Branch Name',
    'Region Name',
    'Amount',
    'Code',
    'Profile',
    'Remarks',
  ];
  ctx.fillStyle = '#071A36';
  ctx.fillRect(0, 38, totalWidth, 30);
  ctx.font = '700 12px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#FFFFFF';
  let hx = 0;
  headers.forEach((h, i) => {
    ctx.strokeStyle = '#64748B';
    ctx.strokeRect(hx, 38, widths[i], 30);
    ctx.textAlign = 'center';
    ctx.fillText(h, hx + widths[i] / 2, 57);
    hx += widths[i];
  });

  const bandHex = ['#F9CB9C', '#9FC5E8', '#B4A7D6', '#C6E0B4', '#FFE599'];

  rows.forEach((r, idx) => {
    const y = headerH + idx * rowH;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, y, totalWidth, rowH);
    const cells = [
      r.showDateLabel ? r.displayDate : '',
      r.bankAndBranch,
      r.regionName,
      fmtNum(r.amount),
      r.code || '',
      r.profile,
      r.remarks,
    ];
    let cx = 0;
    cells.forEach((txt, i) => {
      const w = widths[i];
      if (i === 3) {
        ctx.fillStyle = bandHex[r.bandIndex % bandHex.length];
        ctx.fillRect(cx, y, w, rowH);
      }
      ctx.strokeStyle = '#64748B';
      ctx.strokeRect(cx, y, w, rowH);
      ctx.fillStyle = '#0F172A';
      ctx.font = i === 3 ? '600 11px system-ui, sans-serif' : '400 11px system-ui, sans-serif';
      ctx.textAlign = i === 3 ? 'right' : i === 1 || i === 2 || i === 6 ? 'left' : 'center';
      const tx =
        ctx.textAlign === 'right'
          ? cx + w - 8
          : ctx.textAlign === 'left'
            ? cx + 8
            : cx + w / 2;
      ctx.fillText(txt.slice(0, 38), tx, y + 16);
      cx += w;
    });
  });

  const fy = headerH + Math.max(1, rows.length) * rowH;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, fy, totalWidth, footerH);
  ctx.strokeStyle = '#475569';
  ctx.strokeRect(0, fy, widths[0] + widths[1] + widths[2], footerH);
  ctx.strokeRect(widths[0] + widths[1] + widths[2], fy, widths[3], footerH);
  ctx.strokeRect(
    widths[0] + widths[1] + widths[2] + widths[3],
    fy,
    widths[4] + widths[5] + widths[6],
    footerH
  );
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 12px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Grand Total Bank Deposit', (widths[0] + widths[1] + widths[2]) / 2, fy + 21);
  ctx.textAlign = 'right';
  ctx.fillText(
    fmtNum(data.grandTotalCollection),
    widths[0] + widths[1] + widths[2] + widths[3] - 8,
    fy + 21
  );

  triggerPngDownload(
    canvas,
    `${slug(data.depotDisplayName)}-date-wise-bank-log-${slug(data.periodTitle)}.png`
  );
}
