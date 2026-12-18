// `TCH_AXIS`: axis label set (TDbAxisLabelSet).
// TDbCurveEntity base, class version and (for version <3) a byte mode, then
// two point3d endpoints and a bulge. The label-list tail is not needed for
// the plan axis line.

import { bump } from '../../core/diagnostics.ts';
import { readBase6, openRecord } from '../../core/base6.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';
import { reader } from '../../core/bit-reader.ts';
import type { Point3 } from '../../core/bit-reader.ts';
import { parseAxisLabel } from './dimension.ts';
import type { AxisLabelData } from './dimension.ts';

export interface AxisData { start: Point3; end: Point3; bulge: number; scale: number }

export function parseAxis(record: VendorRecord, reasons: Map<string, number>): AxisData | null {
  const streams = openRecord(record);
  const main = streams.main;
  try {
    const base = readBase6(streams);
    const version = main.readByte();
    if (version < 0 || version > 7) {
      bump(reasons, 'vendor.tch.axis_unsupported_version');
      return null;
    }
    if (version < 3) main.readByte();
    else main.readBitShort();
    const start = main.read3BitDouble();
    const end = main.read3BitDouble();
    const bulge = main.readBitDouble();
    if (![start, end].every(p => [p.x, p.y, p.z].every(Number.isFinite)) || !Number.isFinite(bulge)) {
      bump(reasons, 'vendor.tch.axis_geometry_invalid');
      return null;
    }
    return { start, end, bulge, scale: base.scale };
  } catch (error) {
    bump(reasons, error instanceof Error && error.message.startsWith('vendor.tch.')
      ? error.message : 'vendor.tch.axis_layout');
    return null;
  }
}

export function axisPrimitives(data: AxisData, reasons: Map<string, number>): Primitive[] {
  return [{ kind: 0, points: [data.start, data.end] }];
}

// ---------------------------------------------------------------------------
// TCH_AXIS_LABEL
// ---------------------------------------------------------------------------

/** Metric/config assumptions for the axis bubble label (see findings). */
export const AXIS_LABEL_METRICS_PENDING = 'vendor.tch.axis_label_text_metrics_pending';

function point(x: number, y: number, z = 0): Point3 {
  return { x, y, z };
}

function circle(cx: number, cy: number, radius: number): Primitive {
  return { kind: 3, cx, cy, cz: 0, radius };
}

function addText(
  out: Primitive[],
  origin: Point3,
  height: number,
  rotation: number,
  text: string,
  attachment: number,
): void {
  out.push({ kind: 4, origin, height, rotation, wrapWidth: 0, attachment, text });
}

/** Axis-bubble label glyph ratios in 1/21 em units (default style). */
function axisLabelUnits(label: string): number {
  let units = 0;
  for (const ch of label) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === '1') units += 9;
    else if (ch === '4') units += 16;
    else if (code >= 0x30 && code <= 0x39) units += 14;
    else if (ch === 'A') units += 18;
    else if (ch === 'B') units += 17;
    else if (ch === 'C') units += 15;
    else if (ch === 'D') units += 17;
    else if (ch === 'E' || ch === 'F') units += 16;
    else if (code >= 0x41 && code <= 0x5a) units += 17;
    else if (code >= 0x61 && code <= 0x7a) units += 14;
    else if (code >= 0x80) units += 21;
    else units += 14;
  }
  return units;
}

interface AxisLabelStyle {
  fitRatio: number;
  labelUnits: (label: string) => number;
}

const CIRCLE_AXIS_STYLE: AxisLabelStyle = {
  fitRatio: 0.7,
  labelUnits: axisLabelUnits,
};

const MEP_AXIS_STYLE: AxisLabelStyle = {
  fitRatio: 0.8,
  labelUnits: label => ([...label].length * 21),
};

function axisStyleForRecord(record: VendorRecord): AxisLabelStyle {
  try {
    const baseVersion = reader(record.main, record.mainBits, record.mainSkipBits).readByte();
    if (baseVersion === 5) return MEP_AXIS_STYLE;
  } catch {
    // Fall through to the default bubble style.
  }
  return CIRCLE_AXIS_STYLE;
}

/** Fit one label inside the axis bubble using the diagonal extents rule. */
function addAxisLabelText(
  out: Primitive[],
  center: Point3,
  radius: number,
  label: string,
  style: AxisLabelStyle,
): void {
  if (label.length === 0) return;
  const fitRadius = style.fitRatio * radius;
  const ratio = style.labelUnits(label) / 21;
  const height = (2 * fitRadius) / Math.sqrt(1 + ratio * ratio);
  const offset = (ratio * height) / 2;
  addText(
    out,
    point(center.x - offset, center.y - height / 2),
    height,
    0,
    label,
    5,
  );
}

/** Axis-label plan geometry: per-axis line, circle and label. */
export function buildAxisLabelNative(
  data: AxisLabelData,
  reasons?: Map<string, number>,
  style: AxisLabelStyle = CIRCLE_AXIS_STYLE,
): Primitive[] {
  const primitives: Primitive[] = [];
  const scale = data.scale;
  const length = Math.hypot(data.end.x - data.start.x, data.end.y - data.start.y);
  const dx = (data.end.x - data.start.x) / length;
  const dy = (data.end.y - data.start.y) / length;
  const rx = dy;
  const ry = -dx;
  const radius = data.radius * scale;
  const diagonal = 3 * Math.PI / 4;
  const pushSegment = (from: Point3, to: Point3): void => {
    primitives.push({ kind: 0, points: [from, to] });
  };
  let offset = 0;

  for (let index = 0; index < data.axes.length; index += 1) {
    const axis = data.axes[index];
    const here = offset;
    offset += axis.spacing;
    if (index === 0 && (data.mode & 0x40) !== 0) continue;
    let p0 = point(data.start.x + rx * here, data.start.y + ry * here);
    let p1 = point(data.end.x + rx * here, data.end.y + ry * here);
    if ((axis.flags & 0x400) !== 0 && axis.startTrim < length + 1e-6) {
      p0 = point(p0.x + dx * axis.startTrim, p0.y + dy * axis.startTrim);
    }
    if ((axis.flags & 0x800) !== 0 && axis.endTrim < length + 1e-6) {
      p1 = point(p1.x - dx * axis.endTrim, p1.y - dy * axis.endTrim);
    }

    const sides = [
      {
        base: p0, inX: dx, inY: dy,
        hidden: (data.mode & 0x04) !== 0 || (axis.flags & 0x02) !== 0,
        leader: (axis.flags & 0x80) !== 0 ? axis.startLeader * scale : data.startExtension * scale,
        plus: 0x08, minus: 0x10,
      },
      {
        base: p1, inX: -dx, inY: -dy,
        hidden: (data.mode & 0x08) !== 0 || (axis.flags & 0x04) !== 0,
        leader: (axis.flags & 0x100) !== 0 ? axis.endLeader * scale : data.endExtension * scale,
        plus: 0x20, minus: 0x40,
      },
    ];

    for (const side of sides) {
      if (side.hidden) continue;
      const q = point(
        side.base.x - side.inX * side.leader,
        side.base.y - side.inY * side.leader,
      );
      // The axis line itself is the primary native LINE; the leader (if any)
      // is an extra line segment.
      pushSegment(side.base, q);
      let circleCenter = point(q.x - side.inX * radius, q.y - side.inY * radius);
      if ((axis.flags & (side.plus | side.minus)) !== 0) {
        const angle = Math.atan2(side.inY, side.inX)
          + ((axis.flags & side.plus) !== 0 ? diagonal : -diagonal);
        const ux = Math.cos(angle);
        const uy = Math.sin(angle);
        circleCenter = point(
          q.x + ux * Math.SQRT2 * radius,
          q.y + uy * Math.SQRT2 * radius,
        );
        if (data.startExtension > 1e-6) {
          pushSegment(
            point(circleCenter.x - ux * radius, circleCenter.y - uy * radius),
            q,
          );
        }
      }
      primitives.push(circle(circleCenter.x, circleCenter.y, radius));
      if (!data.showText || axis.label.length === 0) continue;

      const slash = axis.label.indexOf('/');
      if (slash !== -1) {
        pushSegment(
          point(circleCenter.x - radius, circleCenter.y),
          point(circleCenter.x + radius, circleCenter.y),
        );
        addText(
          primitives,
          point(circleCenter.x, circleCenter.y + 0.457 * radius),
          0.62 * radius,
          0,
          axis.label.slice(0, slash),
          5,
        );
        addText(
          primitives,
          point(circleCenter.x, circleCenter.y - 0.457 * radius),
          0.62 * radius,
          0,
          axis.label.slice(slash + 1),
          5,
        );
      } else {
        addAxisLabelText(primitives, circleCenter, radius, axis.label, style);
      }
    }
  }

  if (reasons) {
    reasons.set(
      AXIS_LABEL_METRICS_PENDING,
      (reasons.get(AXIS_LABEL_METRICS_PENDING) ?? 0) + 1,
    );
  }
  return primitives;
}

export function decodeAxisLabelNative(
  record: VendorRecord,
  reasons: Map<string, number>,
): Primitive[] | null {
  const data = parseAxisLabel(record, reasons);
  if (!data) return null;
  return buildAxisLabelNative(data, reasons, axisStyleForRecord(record));
}
