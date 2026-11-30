import ExcelJS from 'exceljs';
import { INJURY_REGIONS, OUTCOMES, REGION_TITLES } from './constants';

export type ReportEntry = {
  encounter_type: string;
  sex: string | null;
  body_region: string | null;
  injury: string | null;
  outcome: string | null;
  unit_name: string;
};

type Col = { key: string; title: string };
type Group = { title: string; cols: Col[] };

const GREEN = 'FFE8F3EC';
const GREY = 'FFEFEFEF';
const YELLOW = 'FFFFF8DC';
const thin = { style: 'thin' as const, color: { argb: 'FF999999' } };
const BORDER = { top: thin, left: thin, bottom: thin, right: thin };

// Column layout of the injury-wise sheet: each body region lists its injuries (ending in "Others"),
// then its own Follow-up column. Fracture and Others-if-any are separate groups with their own Follow-up.
export function injuryGroups(): Group[] {
  return Object.keys(INJURY_REGIONS).map((region) => ({
    title: REGION_TITLES[region] ?? region.toUpperCase(),
    cols: [
      ...INJURY_REGIONS[region].map((inj) => ({ key: `${region}|${inj}`, title: inj })),
      { key: `${region}|__fu`, title: 'Follow-up' },
    ],
  }));
}

const colLetter = (n: number) => {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};

function styleCell(c: ExcelJS.Cell, opts: { bold?: boolean; fill?: string; center?: boolean; wrap?: boolean; rotate?: boolean; italic?: boolean } = {}) {
  c.border = BORDER;
  c.font = { name: 'Calibri', size: 10, bold: !!opts.bold, italic: !!opts.italic };
  c.alignment = {
    vertical: 'middle',
    horizontal: opts.center ? 'center' : 'left',
    wrapText: opts.wrap ?? true,
    textRotation: opts.rotate ? 90 : 0,
  };
  if (opts.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: opts.fill } };
}

export type ReportOptions = {
  periodLabel: string; // e.g. NOVEMBER 2026
  unitLabel: string; // e.g. KOLLAM or ALL UNITS (KERALA)
  byUnit: boolean; // add a unit-wise sheet
};

export async function buildWorkbook(entries: ReportEntry[], opts: ReportOptions): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Kerala Sports Ayurveda';
  wb.created = new Date();
  addActivitySheet(wb, entries, opts);
  addInjurySheet(wb, entries, opts);
  if (opts.byUnit) addUnitSheet(wb, entries, opts);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ---------------- Sheet 1: monthly activity ----------------
function addActivitySheet(wb: ExcelJS.Workbook, entries: ReportEntry[], opts: ReportOptions) {
  const ws = wb.addWorksheet('Sheet1', {
    pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
  });
  ws.columns = [{ width: 16 }, { width: 38 }, { width: 11 }, { width: 11 }, { width: 11 }, { width: 14 }, { width: 11 }];

  ws.mergeCells('A1:G1');
  const t = ws.getCell('A1');
  t.value = `SPORTS AYURVEDA – ${opts.periodLabel} ${opts.unitLabel}`;
  t.font = { bold: true, size: 13 };
  t.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 28;

  const head = ['', 'Activity', 'Male', 'Female', 'Other', 'Sex not stated', 'Total'];
  head.forEach((h, i) => {
    const c = ws.getCell(3, i + 1);
    c.value = h;
    styleCell(c, { bold: true, fill: GREEN, center: i > 1 });
  });
  ws.pageSetup.printTitlesRow = '1:3';

  const count = (pred: (e: ReportEntry) => boolean) => {
    const r = { Male: 0, Female: 0, Other: 0, None: 0 };
    entries.filter(pred).forEach((e) => {
      if (e.sex === 'Male') r.Male++;
      else if (e.sex === 'Female') r.Female++;
      else if (e.sex === 'Other') r.Other++;
      else r.None++;
    });
    return r;
  };

  let row = 4;
  const putSex = (section: string, label: string, vals: { Male: number; Female: number; Other: number; None: number } | null) => {
    const r = row++;
    ws.getCell(r, 1).value = section;
    ws.getCell(r, 2).value = label;
    const cells = vals ? [vals.Male, vals.Female, vals.Other, vals.None] : [null, null, null, null];
    cells.forEach((v, i) => {
      const c = ws.getCell(r, 3 + i);
      c.value = v;
      styleCell(c, { center: true, fill: vals ? undefined : YELLOW });
    });
    const tot = ws.getCell(r, 7);
    tot.value = { formula: `SUM(C${r}:F${r})`, result: vals ? vals.Male + vals.Female + vals.Other + vals.None : 0 };
    styleCell(tot, { center: true, bold: true });
    styleCell(ws.getCell(r, 1), { bold: true });
    styleCell(ws.getCell(r, 2));
  };

  // OP: filled from the daily entries
  putSex('OP', 'Injury Management', count((e) => e.encounter_type === 'new_case' || e.encounter_type === 'follow_up'));
  putSex('', 'Pre-event Conditioning', count((e) => e.encounter_type === 'pre_event'));
  putSex('', 'Post-event Conditioning', count((e) => e.encounter_type === 'post_event'));
  // IP, on-field and awareness are not collected by the daily entry form: left for manual entry
  putSex('IP', 'Injury Management', null);
  putSex('', 'Pre-event Conditioning', null);

  const manualRows: [string, string, boolean][] = [
    ['On-field', 'Number of Visits', true],
    ['', 'Number of Beneficiaries', false],
    ['Awareness', 'Number of Sessions Conducted', true],
    ['', 'Number of Beneficiaries', false],
  ];
  manualRows.forEach(([section, label, single]) => {
    if (single) {
      const r = row++;
      ws.getCell(r, 1).value = section;
      ws.getCell(r, 2).value = label;
      styleCell(ws.getCell(r, 1), { bold: true });
      styleCell(ws.getCell(r, 2));
      for (let c = 3; c <= 6; c++) styleCell(ws.getCell(r, c), { fill: GREY });
      styleCell(ws.getCell(r, 7), { center: true, fill: YELLOW });
    } else {
      putSex('', label, null);
    }
  });

  const rr = row++;
  ws.getCell(rr, 1).value = 'Remarks';
  styleCell(ws.getCell(rr, 1), { bold: true });
  ws.mergeCells(rr, 2, rr, 7);
  styleCell(ws.getCell(rr, 2), { fill: YELLOW });
  ws.getRow(rr).height = 45;

  row += 1;
  ws.mergeCells(row, 1, row, 7);
  const n = ws.getCell(row, 1);
  n.value =
    'OP rows are counted from the daily entries (each entry = one visit by one person). Yellow cells are not collected by the daily entry app: enter them by hand. "Sex not stated" counts entries where sex was left blank.';
  n.font = { italic: true, size: 9, color: { argb: 'FF555555' } };
  n.alignment = { wrapText: true, vertical: 'top' };
  ws.getRow(row).height = 40;
}

// ---------------- Sheet 2: injury-wise ----------------
function addInjurySheet(wb: ExcelJS.Workbook, entries: ReportEntry[], opts: ReportOptions) {
  const groups = injuryGroups();
  const allCols = groups.flatMap((g) => g.cols);
  const lastCol = 1 + allCols.length + 1; // label + injuries + remarks

  const ws = wb.addWorksheet('Sheet2', {
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 8 as unknown as ExcelJS.PaperSize }, // A3
  });
  ws.getColumn(1).width = 46;
  for (let c = 2; c <= lastCol - 1; c++) ws.getColumn(c).width = 5.5;
  ws.getColumn(lastCol).width = 24;

  ws.mergeCells(1, 1, 1, lastCol);
  const t = ws.getCell(1, 1);
  t.value = `INJURY WISE DATA SHEET – ${opts.periodLabel} ${opts.unitLabel}`;
  t.font = { bold: true, size: 13 };
  t.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 28;

  // Header rows 3 (group) and 4 (injury names, rotated)
  ws.mergeCells(3, 1, 4, 1);
  styleCell(ws.getCell(3, 1), { bold: true, fill: GREEN, center: true });
  ws.getCell(3, 1).value = 'TREATMENT OUTCOME';
  ws.mergeCells(3, lastCol, 4, lastCol);
  ws.getCell(3, lastCol).value = 'Remarks';
  styleCell(ws.getCell(3, lastCol), { bold: true, fill: GREEN, center: true });

  const colIndex = new Map<string, number>();
  let c = 2;
  groups.forEach((g) => {
    const start = c;
    g.cols.forEach((col) => {
      colIndex.set(col.key, c);
      const h = ws.getCell(4, c);
      h.value = col.title;
      styleCell(h, { bold: true, fill: GREEN, center: true, rotate: true });
      c++;
    });
    if (g.cols.length > 1) ws.mergeCells(3, start, 3, c - 1);
    const gc = ws.getCell(3, start);
    gc.value = g.title;
    styleCell(gc, { bold: true, fill: GREEN, center: true });
    for (let k = start; k < c; k++) styleCell(ws.getCell(3, k), { bold: true, fill: GREEN, center: true });
  });
  ws.getRow(3).height = 30;
  ws.getRow(4).height = 135;
  ws.pageSetup.printTitlesRow = '1:4';
  ws.views = [{ state: 'frozen', xSplit: 1, ySplit: 4 }];

  // Count: new cases by outcome row x injury column; follow-ups in the region's Follow-up column.
  const NONE = OUTCOMES.length; // 8 = no outcome recorded yet
  const grid = new Map<string, number>();
  let notPlaced = 0;
  entries.forEach((e) => {
    if (e.encounter_type !== 'new_case' && e.encounter_type !== 'follow_up') return;
    const key =
      e.encounter_type === 'follow_up'
        ? e.body_region
          ? `${e.body_region}|__fu`
          : null
        : e.body_region && e.injury
          ? `${e.body_region}|${e.injury}`
          : null;
    if (!key || !colIndex.has(key)) {
      notPlaced++;
      return;
    }
    const oi = e.outcome ? OUTCOMES.indexOf(e.outcome as (typeof OUTCOMES)[number]) : -1;
    const k = `${oi >= 0 ? oi : NONE}|${key}`;
    grid.set(k, (grid.get(k) ?? 0) + 1);
  });

  const firstRow = 5;
  OUTCOMES.forEach((label, oi) => {
    const r = firstRow + oi;
    const lc = ws.getCell(r, 1);
    lc.value = `${oi + 1}. ${label}`;
    styleCell(lc, { bold: true });
    ws.getRow(r).height = 30;
    allCols.forEach((col) => {
      const cell = ws.getCell(r, colIndex.get(col.key)!);
      const v = grid.get(`${oi}|${col.key}`);
      cell.value = v ?? null;
      styleCell(cell, { center: true });
    });
    styleCell(ws.getCell(r, lastCol));
  });

  // GRAND TOTAL = sum of the eight outcome rows, as formulas
  const gtRow = firstRow + OUTCOMES.length;
  const gl = ws.getCell(gtRow, 1);
  gl.value = 'GRAND TOTAL';
  styleCell(gl, { bold: true, fill: GREEN });
  allCols.forEach((col) => {
    const ci = colIndex.get(col.key)!;
    const L = colLetter(ci);
    let sum = 0;
    for (let oi = 0; oi < OUTCOMES.length; oi++) sum += grid.get(`${oi}|${col.key}`) ?? 0;
    const cell = ws.getCell(gtRow, ci);
    cell.value = { formula: `SUM(${L}${firstRow}:${L}${gtRow - 1})`, result: sum };
    styleCell(cell, { bold: true, fill: GREEN, center: true });
  });
  styleCell(ws.getCell(gtRow, lastCol), { fill: GREEN });

  // Reconciliation line below the template: visits that have no outcome yet
  const nr = gtRow + 2;
  const nl = ws.getCell(nr, 1);
  nl.value = 'Not yet given an outcome (NOT included in the totals above)';
  styleCell(nl, { italic: true, fill: GREY });
  ws.getRow(nr).height = 30;
  allCols.forEach((col) => {
    const cell = ws.getCell(nr, colIndex.get(col.key)!);
    cell.value = grid.get(`${NONE}|${col.key}`) ?? null;
    styleCell(cell, { center: true, italic: true, fill: GREY });
  });
  const pr = nr + 1;
  ws.mergeCells(pr, 1, pr, 12);
  const pl = ws.getCell(pr, 1);
  pl.value = `Injury visits with no body region / injury selected (cannot be placed in a column): ${notPlaced}`;
  pl.font = { italic: true, size: 9, color: { argb: 'FF555555' } };
}

// ---------------- Optional: unit-wise comparison ----------------
function addUnitSheet(wb: ExcelJS.Workbook, entries: ReportEntry[], opts: ReportOptions) {
  const ws = wb.addWorksheet('Unit-wise', { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = [{ width: 32 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }];
  ws.mergeCells('A1:F1');
  ws.getCell('A1').value = `UNIT-WISE COMPARISON – ${opts.periodLabel}`;
  ws.getCell('A1').font = { bold: true, size: 13 };
  ws.getCell('A1').alignment = { horizontal: 'center' };
  ['Unit', 'New cases', 'Follow-ups', 'Pre-event', 'Post-event', 'Total'].forEach((h, i) => {
    const c = ws.getCell(3, i + 1);
    c.value = h;
    styleCell(c, { bold: true, fill: GREEN, center: i > 0 });
  });
  const by = new Map<string, number[]>();
  entries.forEach((e) => {
    const a = by.get(e.unit_name) ?? [0, 0, 0, 0];
    const i = ['new_case', 'follow_up', 'pre_event', 'post_event'].indexOf(e.encounter_type);
    if (i >= 0) a[i]++;
    by.set(e.unit_name, a);
  });
  const names = Array.from(by.keys()).sort();
  names.forEach((n, i) => {
    const r = 4 + i;
    const a = by.get(n)!;
    ws.getCell(r, 1).value = n;
    styleCell(ws.getCell(r, 1));
    a.forEach((v, k) => {
      ws.getCell(r, 2 + k).value = v;
      styleCell(ws.getCell(r, 2 + k), { center: true });
    });
    ws.getCell(r, 6).value = { formula: `SUM(B${r}:E${r})`, result: a.reduce((x, y) => x + y, 0) };
    styleCell(ws.getCell(r, 6), { center: true, bold: true });
  });
  const tr = 4 + names.length;
  ws.getCell(tr, 1).value = 'TOTAL';
  styleCell(ws.getCell(tr, 1), { bold: true, fill: GREEN });
  for (let k = 2; k <= 6; k++) {
    const L = colLetter(k);
    let sum = 0;
    names.forEach((n) => {
      const a = by.get(n)!;
      sum += k === 6 ? a.reduce((x, y) => x + y, 0) : a[k - 2];
    });
    ws.getCell(tr, k).value = { formula: names.length ? `SUM(${L}4:${L}${tr - 1})` : '0', result: sum };
    styleCell(ws.getCell(tr, k), { bold: true, fill: GREEN, center: true });
  }
}
