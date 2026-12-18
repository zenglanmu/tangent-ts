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

interface GridStyle {
  flags: number;
  valueA: number;
  valueB: number;
  shortA: number;
  byteA: number;
  doubleA: number;
  doubleB: number;
  tail: number;
}

interface DividerStyle {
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
}

export interface SheetData {
  version: number;
  columns: SheetColumn[];
  rows: SheetRow[];
  cells: SheetCell[];
  origin: Point3;
  cellSize: number;
  scale: number;
}

/** `TGridStyle::dwgInFields` for plain versions 1…2. */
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

/** `TDividerStyle::dwgInFields` for plain version 1. */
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
  return { text: value, style };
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
  for (let index = 0; index < 2; index += 1) {
    if (!readDividerStyle(main, reasons)) return null;
  }
  if (version > 1 && !readDividerStyle(main, reasons)) return null;

  // Title: row + cell + version + byte.
  if (!readRow(main, reasons)) return null;
  if (!readCell(main, reasons, streams.text)) return null;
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
  // Ranges are TGridCell + four indices; they only override styles here.
  for (let index = 0; index < rangeCount; index += 1) {
    if (!readCell(main, reasons, streams.text)) return null;
    main.readByte();
    main.readBitShort();
    main.readBitShort();
    main.readBitShort();
    main.readBitShort();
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

  main.readBitDouble(); // cell size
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
    cellSize: 0,
    scale,
  };
}

export function sheetPrimitives(data: SheetData, reasons: Map<string, number>): Primitive[] {
  if (data.columns.length === 0 || data.rows.length === 0) {
    bump(reasons, 'vendor.tch.sheet_empty');
    return [];
  }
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