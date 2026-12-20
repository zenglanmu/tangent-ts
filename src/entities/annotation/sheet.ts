// `TCH_SHEET`: table/sheet grid (columns, rows, ranges, cells, title).
//
// The record is a base-6 TCH object followed by the official grid structures:
//
//   version(byte) → grid style → divider styles → title
//   → columns → rows → ranges → rows×columns cells
//   → cell size(BD) → byte → origin(3×BD) → ...
//
// `TGridStyle` is a flag byte plus conditional fields; `TDividerStyle` is a
// type plus conditional int16/handle/double; columns carry a width, rows a
// height, and cells a text string (when they start their own style). This
// module rebuilds the grid at the sheet origin and draws cell borders + text.
// Values are parameters; the drawing is recomputed from them on every pass.

import { MAX_POINT_ABS } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

const MAX_COLUMNS = 512;
const MAX_ROWS = 4096;
const MAX_CELLS = 20000;

export interface GridStyle {
  flags: number;
  valueA: number;
  valueB: number;
  shortA: number;
  byteA: number;
  doubleA: number;
  doubleB: number;
  tail: number;
}

export interface DividerStyle {
  type: number;
  shortA: number;
  doubleA: number;
}

interface SheetColumn {
  style: GridStyle;
  divider: DividerStyle;
  width: number;
}

interface SheetRow {
  divider: DividerStyle;
  height: number;
}

interface SheetCell {
  text: string;
  style: GridStyle | null;
  rangeIndex?: number;
}

interface SheetRange {
  row1: number;
  col1: number;
  row2: number;
  col2: number;
  text: string;
  style: GridStyle | null;
}

export interface SheetData {
  version: number;
  columns: SheetColumn[];
  rows: SheetRow[];
  cells: SheetCell[];
  origin: Point3;
  cellSize: number;
  scale: number;
  grid: GridStyle;
  borderDivider: DividerStyle;
  rowDivider: DividerStyle;
  colDivider: DividerStyle;
  title: { height: number; divider: DividerStyle; cell: SheetCell };
  rangeCount: number;
  ranges: SheetRange[];
}

/** Read `TGridStyle` for plain versions 1…2. */
function readGridStyle(main: import('../../core/bit-reader.ts').BitReader, reasons: Map<string, number>): GridStyle | null {
  const version = main.readByte();
  if (version >= 3) {
    bump(reasons, `vendor.tch.sheet_grid_version_${version}`);
    return null;
  }
  const flags = main.readByte();
  let valueA = 0;
  let valueB = 0;
  let shortA = 0;
  let byteA = 0;
  let doubleA = 0;
  let doubleB = 0;
  let tail = 0;
  if (flags & 1) valueA = main.readByte();
  if (flags & 2) valueB = main.readByte();
  if (flags & 4) {
    // style handle lives in the handle stream
  }
  if (flags & 8) shortA = main.readBitShort();
  if (flags & 0x10) byteA = main.readByte();
  if (flags & 0x20) doubleA = main.readBitDouble();
  if (flags & 0x40) doubleB = main.readBitDouble();
  if (version >= 2) tail = main.readByte();
  return { flags, valueA, valueB, shortA, byteA, doubleA, doubleB, tail };
}

/** Read `TDividerStyle` for plain version 1. */
function readDividerStyle(
  main: import('../../core/bit-reader.ts').BitReader,
  reasons: Map<string, number>,
): DividerStyle | null {
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, `vendor.tch.sheet_divider_version_${version}`);
    return null;
  }
  const type = main.readByte();
  let shortA = 0;
  let doubleA = 0;
  if (type === 1) {
    shortA = main.readBitShort();
    // The divider style handle lives in the handle stream, not in main.
    doubleA = main.readBitDouble();
  }
  return { type, shortA, doubleA };
}

function readColumn(main: import('../../core/bit-reader.ts').BitReader, reasons: Map<string, number>): SheetColumn | null {
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, `vendor.tch.sheet_column_version_${version}`);
    return null;
  }
  const style = readGridStyle(main, reasons);
  if (!style) return null;
  const divider = readDividerStyle(main, reasons);
  if (!divider) return null;
  main.readByte();
  const width = main.readBitDouble();
  if (!Number.isFinite(width)) {
    bump(reasons, 'vendor.tch.sheet_geometry_invalid');
    return null;
  }
  return { style, divider, width };
}

function readRow(main: import('../../core/bit-reader.ts').BitReader, reasons: Map<string, number>): SheetRow | null {
  const version = main.readByte();
  if (version >= 2) {
    bump(reasons, `vendor.tch.sheet_row_version_${version}`);
    return null;
  }
  const divider = readDividerStyle(main, reasons);
  if (!divider) return null;
  main.readByte();
  const height = main.readBitDouble();
  main.readByte();
  if (!Number.isFinite(height)) {
    bump(reasons, 'vendor.tch.sheet_geometry_invalid');
    return null;
  }
  return { divider, height };
}

function readCell(main: import('../../core/bit-reader.ts').BitReader, reasons: Map<string, number>, text: import('../../core/t20.ts').TextCursor): SheetCell | null {
  const version = main.readByte();
  if (version >= 3) {
    bump(reasons, `vendor.tch.sheet_cell_version_${version}`);
    return null;
  }
  const rangeIndex = main.readBitShort();
  let style: GridStyle | null = null;
  let value = '';
  if (rangeIndex === 0) {
    style = readGridStyle(main, reasons);
    if (!style) return null;
    try {
      if (text.reader.remaining >= 8) value = text.next();
    } catch {
      bump(reasons, 'vendor.tch.sheet_text');
    }
  }
  if (version > 1) {
    // cell handle
  }
  return { text: value, style, rangeIndex };
}

export function parseSheet(record: VendorRecord, reasons: Map<string, number>): SheetData | null {
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.sheet_header_mismatch');
    return null;
  }
  const version = main.readByte();
  if (version >= 6) {
    bump(reasons, `vendor.tch.sheet_version_${version}`);
    return null;
  }
  if (version < 1) {
    bump(reasons, 'vendor.tch.sheet_unsupported_version');
    return null;
  }
  const grid = readGridStyle(main, reasons);
  if (!grid) return null;
  const borderDivider = readDividerStyle(main, reasons);
  if (!borderDivider) return null;
  const rowDivider = readDividerStyle(main, reasons);
  if (!rowDivider) return null;
  let colDivider: DividerStyle = rowDivider;
  if (version > 1) {
    const parsedColDivider = readDividerStyle(main, reasons);
    if (!parsedColDivider) return null;
    colDivider = parsedColDivider;
  }

  // Title: row + cell + version + byte.
  const titleRow = readRow(main, reasons);
  if (!titleRow) return null;
  const titleCell = readCell(main, reasons, streams.text);
  if (!titleCell) return null;
  main.readByte();
  main.readByte();

  const columnCount = version < 3 ? main.readByte() : main.readBitShort();
  if (columnCount > MAX_COLUMNS) {
    bump(reasons, 'vendor.tch.sheet_column_count');
    return null;
  }
  const columns: SheetColumn[] = [];
  for (let index = 0; index < columnCount; index += 1) {
    const column = readColumn(main, reasons);
    if (!column) return null;
    columns.push(column);
  }
  const rowCount = version < 3 ? main.readByte() : main.readBitShort();
  if (rowCount > MAX_ROWS) {
    bump(reasons, 'vendor.tch.sheet_row_count');
    return null;
  }
  const rows: SheetRow[] = [];
  for (let index = 0; index < rowCount; index += 1) {
    const row = readRow(main, reasons);
    if (!row) return null;
    rows.push(row);
  }
  const rangeCount = main.readBitShort();
  if (rangeCount < 0 || rangeCount > MAX_CELLS) {
    bump(reasons, 'vendor.tch.sheet_range_count');
    return null;
  }
  const ranges: SheetRange[] = [];
  for (let index = 0; index < rangeCount; index += 1) {
    const rangeCell = readCell(main, reasons, streams.text);
    if (!rangeCell) return null;
    main.readByte();
    const row1 = main.readBitShort();
    const col1 = main.readBitShort();
    const row2 = main.readBitShort();
    const col2 = main.readBitShort();
    ranges.push({ row1, col1, row2, col2, text: rangeCell.text, style: rangeCell.style });
  }

  const cellCount = columnCount * rowCount;
  if (cellCount > MAX_CELLS) {
    bump(reasons, 'vendor.tch.sheet_cell_count');
    return null;
  }
  const cells: SheetCell[] = [];
  for (let index = 0; index < cellCount; index += 1) {
    const cell = readCell(main, reasons, streams.text);
    if (!cell) return null;
    cells.push(cell);
  }

  const cellSize = main.readBitDouble();
  main.readByte();
  const origin = main.read3BitDouble();
  if (![origin.x, origin.y, origin.z].every(
    value => Number.isFinite(value) && Math.abs(value) <= MAX_POINT_ABS,
  )) {
    bump(reasons, 'vendor.tch.sheet_geometry_invalid');
    return null;
  }

  return {
    version,
    columns,
    rows,
    cells,
    origin,
    cellSize,
    scale,
    grid,
    borderDivider,
    rowDivider,
    colDivider,
    title: { height: titleRow.height, divider: titleRow.divider, cell: titleCell },
    rangeCount,
    ranges,
  };
}

export function sheetPrimitives(data: SheetData, reasons: Map<string, number>): Primitive[] {
  if (data.columns.length === 0 || data.rows.length === 0) {
    bump(reasons, 'vendor.tch.sheet_empty');
    return [];
  }
  if (data.version !== 4) {
    bump(reasons, 'vendor.tch.sheet_version_pending');
    return legacySheetPrimitives(data);
  }
  return sheetGridPrimitives(data, reasons);
}

function emptyGridStyle(): GridStyle {
  return { flags: 0, valueA: 0, valueB: 0, shortA: 0, byteA: 0, doubleA: 0, doubleB: 0, tail: 0 };
}

function mergeGridStyle(base: GridStyle, override: GridStyle | null | undefined): GridStyle {
  if (!override) return base;
  const flags = override.flags;
  return {
    flags: base.flags | flags,
    valueA: (flags & 1) !== 0 ? override.valueA : base.valueA,
    valueB: (flags & 2) !== 0 ? override.valueB : base.valueB,
    shortA: (flags & 8) !== 0 ? override.shortA : base.shortA,
    byteA: (flags & 0x10) !== 0 ? override.byteA : base.byteA,
    doubleA: (flags & 0x20) !== 0 ? override.doubleA : base.doubleA,
    doubleB: (flags & 0x40) !== 0 ? override.doubleB : base.doubleB,
    tail: base.tail,
  };
}

function cellTextStyle(data: SheetData, row: number, column: number): GridStyle {
  let style = mergeGridStyle(data.grid, data.columns[column]?.style);
  const cell = data.cells[row * data.columns.length + column];
  style = mergeGridStyle(style, cell?.style);
  return style;
}

function placeTextInBox(
  left: number,
  top: number,
  width: number,
  height: number,
  lineSpace: number,
  horz: number,
  vert: number,
): { x: number; y: number; attachment: number } {
  const x = horz === 2
    ? left + width - lineSpace
    : (horz === 1 || horz === 4) ? left + width * 0.5 : left + lineSpace;
  const y = vert === 3
    ? top - lineSpace
    : vert === 2 ? top - height * 0.5 : top - height + lineSpace;
  const horizontal = horz === 2 ? 2 : (horz === 1 || horz === 4) ? 1 : 0;
  const vertical = vert === 3 ? 1 : vert === 2 ? 4 : 7;
  return { x, y, attachment: vertical + horizontal };
}

function sheetGridPrimitives(data: SheetData, reasons: Map<string, number>): Primitive[] {
  const scale = Number.isFinite(data.scale) && data.scale > 0 ? data.scale : 100;
  const widths = data.columns.map(column => Math.max(column.width, 0) * scale);
  const heights = data.rows.map(row => Math.max(row.height, 0) * scale);
  const width = widths.reduce((sum, value) => sum + value, 0);
  const bodyHeight = heights.reduce((sum, value) => sum + value, 0);
  const z = data.origin.z;
  const x0 = data.origin.x;
  const grid = data.grid ?? emptyGridStyle();
  const titleCell = data.title?.cell;
  const titleText = titleCell?.text ?? '';
  const titleVisible = titleText.length > 0;
  const titleRowHeight = Math.max(data.title?.height ?? 0, 0) * scale;
  const titleDividerType = data.title?.divider?.type ?? 0;
  if (titleVisible && titleDividerType !== 0) {
    bump(reasons, 'vendor.tch.sheet_title_divider_pending');
  }
  const bodyTop = data.origin.y - (titleVisible ? titleRowHeight : 0);
  const primitives: Primitive[] = [];
  const borderType = data.borderDivider?.type ?? 1;
  if (borderType === 1 || borderType === 2) {
    primitives.push({
      kind: 0,
      points: [
        { x: x0, y: bodyTop - bodyHeight, z },
        { x: x0 + width, y: bodyTop - bodyHeight, z },
        { x: x0 + width, y: bodyTop, z },
        { x: x0, y: bodyTop, z },
        { x: x0, y: bodyTop - bodyHeight, z },
      ],
    });
  } else if (borderType !== 0) {
    bump(reasons, 'vendor.tch.sheet_divider_pending');
  }
  if (titleVisible) {
    if (titleText.includes('\n')) bump(reasons, 'vendor.tch.sheet_title_wrap_pending');
    const style = mergeGridStyle(mergeGridStyle(grid, data.title?.cell?.style), null);
    const textHeight = (style.doubleB > 0 ? style.doubleB : 3) * scale;
    const lineSpace = style.doubleA * textHeight;
    const placed = placeTextInBox(
      x0, data.origin.y, width, titleRowHeight, lineSpace, style.valueA, style.valueB,
    );
    primitives.push({
      kind: 4,
      origin: { x: placed.x, y: placed.y, z },
      height: textHeight,
      rotation: 0,
      wrapWidth: 0,
      attachment: placed.attachment,
      text: titleText,
    });
  }
  const defaultRowDivider = data.rowDivider ?? { type: 1, shortA: 0, doubleA: 0 };
  const defaultColDivider = data.colDivider ?? defaultRowDivider;
  let y = bodyTop;
  for (let row = 0; row < data.rows.length - 1; row += 1) {
    y -= heights[row];
    const divider = data.rows[row].divider;
    if (!divider || divider.type === 0) continue;
    const effective = divider.type === 1 ? divider : defaultRowDivider;
    if (effective.type !== 1 && effective.type !== 2) {
      bump(reasons, 'vendor.tch.sheet_divider_pending');
    }
    primitives.push({
      kind: 1,
      points: [{ x: x0, y, z }, { x: x0 + width, y, z }],
    });
  }
  let x = x0;
  for (let column = 0; column < data.columns.length - 1; column += 1) {
    x += widths[column];
    const divider = data.columns[column].divider;
    if (!divider || divider.type === 0) continue;
    const effective = divider.type === 1 ? divider : defaultColDivider;
    if (effective.type !== 1 && effective.type !== 2) {
      bump(reasons, 'vendor.tch.sheet_divider_pending');
    }
    const hiddenRows = new Set<number>();
    for (const range of data.ranges ?? []) {
      if (range.col1 <= column && column < range.col2) {
        for (let row = Math.max(0, range.row1); row <= Math.min(data.rows.length - 1, range.row2); row += 1) {
          hiddenRows.add(row);
        }
      }
    }
    if (hiddenRows.size === 0) {
      primitives.push({
        kind: 1,
        points: [{ x, y: bodyTop, z }, { x, y: bodyTop - bodyHeight, z }],
      });
    } else {
      let segmentTop: number | null = null;
      let cursor = bodyTop;
      for (let row = 0; row < data.rows.length; row += 1) {
        const next = cursor - heights[row];
        if (hiddenRows.has(row)) {
          if (segmentTop !== null) {
            primitives.push({ kind: 1, points: [{ x, y: segmentTop, z }, { x, y: cursor, z }] });
            segmentTop = null;
          }
        } else if (segmentTop === null) {
          segmentTop = cursor;
        }
        if (row === data.rows.length - 1 && segmentTop !== null) {
          primitives.push({ kind: 1, points: [{ x, y: segmentTop, z }, { x, y: next, z }] });
        }
        cursor = next;
      }
    }
  }
  if ((data.rangeCount ?? 0) > 0) {
    bump(reasons, 'vendor.tch.sheet_range_pending');
    for (const range of data.ranges ?? []) {
      if (range.text.length > 0) bump(reasons, 'vendor.tch.sheet_range_text_pending');
      if (range.row1 !== range.row2) bump(reasons, 'vendor.tch.sheet_range_row_pending');
    }
  }
  let top = bodyTop;
  for (let row = 0; row < data.rows.length; row += 1) {
    let left = x0;
    for (let column = 0; column < data.columns.length; column += 1) {
      const cell = data.cells[row * data.columns.length + column];
      const label = cell?.text ?? '';
      if (label.length > 0) {
        if (label.includes('\n')) bump(reasons, 'vendor.tch.sheet_cell_wrap_pending');
        const style = cellTextStyle(data, row, column);
        const textHeight = (style.doubleB > 0 ? style.doubleB : 3) * scale;
        const lineSpace = style.doubleA * textHeight;
        const placed = placeTextInBox(
          left, top, widths[column], heights[row], lineSpace, style.valueA, style.valueB,
        );
        primitives.push({
          kind: 4,
          origin: { x: placed.x, y: placed.y, z },
          height: textHeight,
          rotation: 0,
          wrapWidth: 0,
          attachment: placed.attachment,
          text: label,
        });
      }
      left += widths[column];
    }
    top -= heights[row];
  }
  return primitives;
}

function legacySheetPrimitives(data: SheetData): Primitive[] {
  const xs: number[] = [data.origin.x];
  for (const column of data.columns) xs.push(xs[xs.length - 1] + Math.max(column.width, 0));
  const ys: number[] = [data.origin.y];
  for (const row of data.rows) ys.push(ys[ys.length - 1] - Math.max(row.height, 0));

  const primitives: Primitive[] = [];
  // Horizontal and vertical cell borders.
  for (const y of ys) {
    primitives.push({
      kind: 1,
      points: [
        { x: xs[0], y, z: data.origin.z },
        { x: xs[xs.length - 1], y, z: data.origin.z },
      ],
    });
  }
  for (const x of xs) {
    primitives.push({
      kind: 1,
      points: [
        { x, y: ys[0], z: data.origin.z },
        { x, y: ys[ys.length - 1], z: data.origin.z },
      ],
    });
  }
  // Cell text at the cell centre.
  for (let row = 0; row < data.rows.length; row += 1) {
    for (let column = 0; column < data.columns.length; column += 1) {
      const cell = data.cells[row * data.columns.length + column];
      const label = cell?.text.trim() ?? '';
      if (label.length === 0) continue;
      const height = cell?.style?.doubleA && cell.style.doubleA > 0
        ? cell.style.doubleA
        : data.scale * 3;
      primitives.push({
        kind: 4,
        origin: {
          x: (xs[column] + xs[column + 1]) / 2,
          y: (ys[row] + ys[row + 1]) / 2,
          z: data.origin.z,
        },
        height,
        rotation: 0,
        wrapWidth: 0,
        attachment: 7,
        text: label,
      });
    }
  }
  return primitives;
}
