// `TCH_TEXT` / `TCH_MTEXT`: base-6 text fields. `TCH_MTEXTNEW` is unsupported.
import type { Point3 } from '../../core/bit-reader.ts';
import { ClassText, openRecord, readBase6 } from '../../core/base6.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

const MAX_TEXT_BYTES = 4096;

/**
 * TCH text layout metric assumptions.
 *
 * The TCH text records carry a style handle, but the frame ABI does not
 * include the referenced text-style table (font glyph metrics, CJK/ASCII
 * height and width factors).  These defaults reproduce the T30 default style
 * seen in the generated `TCH_TEXT` frame and the plain MTEXT style; other
 * drawings can override them on the host side.  The decode path reports
 * `vendor.tch.text_metrics_pending` so the assumption is never silent.
 */
export const TEXT_METRICS_PENDING = 'vendor.tch.text_metrics_pending';

const MTEXT_ASCII_HEIGHT_FACTOR = 0.85;
const MTEXT_ASCII_WIDTH_FACTOR = 336 / 595;
const WIDE_WIDTH_FACTOR = 0.8;
const LINE_SPACING_FACTOR = 1.4;

/** Per-glyph advance in 1/21 em units (wide glyphs are 21 units). */
function glyphUnits(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  if (code >= 0x80) return 21;
  if (code === 0x20) return 10;
  if (code >= 0x30 && code <= 0x39) return ch === '1' ? 16 : 20;
  switch (ch) {
    case '.': return 10;
    case ',': return 10;
    case '-': return 26;
    case '/': return 22;
    case 'm': return 30;
    case 's': return 17;
    case 'i': return 12;
    case 'n': return 15;
    case 'a': return 22;
    case 'B': return 20;
    case 'G': return 22;
    case 'M': return 24;
    case 'P': return 18;
    case 'S': return 21;
    case 'Z': return 23;
    case 'Y': return 24;
    case 'A': return 22;
    case 'C': return 24;
    case 'R': return 26;
    case 'T': return 19;
    case 'E': return 18;
    case 'X': return 19;
    case 'H': return 32;
    default: break;
  }
  if (code >= 0x41 && code <= 0x5a) return 20;
  if (code >= 0x61 && code <= 0x7a) return 15;
  return 15;
}

function isWide(ch: string): boolean {
  return (ch.codePointAt(0) ?? 0) >= 0x80;
}

interface TextRun {
  text: string;
  wide: boolean;
  superscript: boolean;
  height: number;
  widthFactor: number;
  advance: number;
  yOffset: number;
}

interface TextItem {
  run?: TextRun;
  spaceAdvance?: number;
}

interface TextLine {
  items: TextItem[];
  width: number;
}

interface TextStyleAssumption {
  wideHeightFactor: number;
  wideWidthFactor: number;
  asciiHeightFactor: number;
  asciiWidthFactor: number;
}

function styleFor(mtext: boolean): TextStyleAssumption {
  return mtext
    ? {
      wideHeightFactor: 1,
      wideWidthFactor: WIDE_WIDTH_FACTOR,
      asciiHeightFactor: MTEXT_ASCII_HEIGHT_FACTOR,
      asciiWidthFactor: MTEXT_ASCII_WIDTH_FACTOR,
    }
    : {
      wideHeightFactor: 1,
      wideWidthFactor: WIDE_WIDTH_FACTOR,
      asciiHeightFactor: 1,
      asciiWidthFactor: 1,
    };
}

function runMetrics(
  text: string,
  wide: boolean,
  superscript: boolean,
  baseHeight: number,
  style: TextStyleAssumption,
): TextRun {
  const rawHeight = baseHeight * (wide ? style.wideHeightFactor : style.asciiHeightFactor);
  const height = superscript ? rawHeight * 0.5 : rawHeight;
  const widthFactor = wide ? style.wideWidthFactor : style.asciiWidthFactor;
  // Superscript runs are narrower: 0.7 x the glyph advance at the reduced height.
  const em = (height * widthFactor) / 21 * (superscript ? 0.7 : 1);
  let units = 0;
  for (const ch of text) units += glyphUnits(ch);
  return {
    text, wide, superscript, height, widthFactor,
    advance: units * em,
    yOffset: superscript ? baseHeight * 0.5 : 0,
  };
}

/** Split decoded TCH rich text into lines and word runs. */
function layoutTextLines(
  value: string,
  baseHeight: number,
  wrapWidth: number,
  mtext: boolean,
  style: TextStyleAssumption,
): TextLine[] {
  const lines: TextLine[] = [];
  let current: TextLine = { items: [], width: 0 };
  let runText = '';
  let runWide = false;
  let runSuper = false;
  let superscript = false;

  const finishRun = (): void => {
    if (runText.length === 0) return;
    let remaining = Array.from(runText);
    while (remaining.length > 0) {
      const full = remaining.join('');
      const run = runMetrics(full, runWide, runSuper, baseHeight, style);
      if (wrapWidth <= 0 || current.width + run.advance <= wrapWidth) {
        current.items.push({ run });
        current.width += run.advance;
        break;
      }
      const room = wrapWidth - current.width;
      if (room <= 0 && current.items.length > 0) {
        lines.push(current);
        current = { items: [], width: 0 };
        continue;
      }
      // Split the run at a character boundary to fill the remaining line.
      let count = 0;
      let width = 0;
      for (const ch of remaining) {
        const next = runMetrics(ch, runWide, runSuper, baseHeight, style).advance;
        if (count > 0 && width + next > room) break;
        count += 1;
        width += next;
      }
      if (count === 0) count = 1;
      const prefix = remaining.slice(0, count).join('');
      const prefixRun = runMetrics(prefix, runWide, runSuper, baseHeight, style);
      current.items.push({ run: prefixRun });
      current.width += prefixRun.advance;
      lines.push(current);
      current = { items: [], width: 0 };
      remaining = remaining.slice(count);
    }
    runText = '';
  };

  const pushSpace = (): void => {
    finishRun();
    const space = runMetrics(' ', false, false, baseHeight, style);
    current.items.push({ spaceAdvance: space.advance });
    current.width += space.advance;
  };

  const breakLine = (): void => {
    finishRun();
    lines.push(current);
    current = { items: [], width: 0 };
  };

  for (let index = 0; index < value.length; index += 1) {
    if (value.startsWith('^U', index)) {
      finishRun();
      superscript = !superscript;
      index += 1;
      continue;
    }
    const ch = value[index];
    if (ch === '\r') {
      if (value[index + 1] === '\n') index += 1;
      breakLine();
      continue;
    }
    if (ch === '\n') {
      breakLine();
      continue;
    }
    if (ch === ' ' || ch === '\t') {
      pushSpace();
      continue;
    }
    const wide = isWide(ch);
    if (runText.length > 0 && (wide !== runWide || superscript !== runSuper)) {
      finishRun();
    }
    if (runText.length === 0) {
      runWide = wide;
      runSuper = superscript;
    }
    runText += ch;
  }
  finishRun();
  lines.push(current);
  return lines;
}

function primitiveLine(from: Point3, to: Point3): Primitive {
  return { kind: 0, points: [from, to] };
}

function rotateOffset(x: number, y: number, rotation: number): { x: number; y: number } {
  if (rotation === 0) return { x, y };
  const cosine = Math.cos(rotation);
  const sine = Math.sin(rotation);
  return { x: x * cosine - y * sine, y: x * sine + y * cosine };
}

/** Build word/line primitives (and the 2D extent cross for TCH_TEXT). */
export function textPrimitives(
  data: TextData,
  options: { mtext?: boolean; reasons?: Map<string, number> } = {},
): Primitive[] {
  const mtext = options.mtext ?? data.wrapWidth > 0;
  const style = styleFor(mtext);
  const lines = layoutTextLines(data.text, data.height, mtext ? data.wrapWidth : 0, mtext, style);
  const lineStep = data.height * LINE_SPACING_FACTOR;
  let boxWidth = 0;
  let boxHeight = 0;
  for (const line of lines) {
    if (line.width > boxWidth) boxWidth = line.width;
    for (const item of line.items) {
      if (item.run && item.run.height > boxHeight) boxHeight = item.run.height;
    }
  }

  const primitives: Primitive[] = [];
  let baseX = data.origin.x;
  let baseY = data.origin.y;
  if (mtext) {
    const vertical = Math.trunc((data.attachment - 1) / 3); // 0 top, 1 middle, 2 bottom
    const horizontal = (data.attachment - 1) % 3; // 0 left, 1 center, 2 right
    const blockHeight = data.height + (lines.length - 1) * lineStep;
    if (vertical === 0) baseY = data.origin.y - data.height;
    else if (vertical === 1) baseY = data.origin.y + data.height / 2 - blockHeight / 2 + data.height / 2;
    else baseY = data.origin.y + data.height;
    // For attachment 7 (bottom-left) the native baseline sits one text height
    // below the decoded origin; keep that convention for the common cases.
    if (data.attachment === 7) baseY = data.origin.y - data.height;
    if (horizontal === 2) baseX = data.origin.x - boxWidth;
    else if (horizontal === 1) baseX = data.origin.x - boxWidth / 2;
  } else {
    const vertical = Math.trunc((data.attachment - 1) / 3);
    const horizontal = (data.attachment - 1) % 3;
    if (horizontal === 1) baseX = data.origin.x - boxWidth / 2;
    else if (horizontal === 2) baseX = data.origin.x - boxWidth;
    if (vertical === 1) baseY = data.origin.y - boxHeight / 2;
    else if (vertical === 0) baseY = data.origin.y - boxHeight;
  }

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    let lineX = 0;
    if (mtext && data.attachment !== 0) {
      const horizontal = (data.attachment - 1) % 3;
      if (horizontal === 1) lineX = (boxWidth - line.width) / 2;
      else if (horizontal === 2) lineX = boxWidth - line.width;
    }
    let cursor = lineX;
    for (const item of line.items) {
      if (item.run) {
        const offset = rotateOffset(
          baseX - data.origin.x + cursor,
          baseY - data.origin.y - lineIndex * lineStep + item.run.yOffset,
          data.rotation,
        );
        primitives.push({
          kind: 4,
          origin: { x: data.origin.x + offset.x, y: data.origin.y + offset.y, z: data.origin.z },
          height: item.run.height,
          rotation: data.rotation,
          wrapWidth: data.wrapWidth,
          attachment: data.attachment,
          text: item.run.text,
        });
        cursor += item.run.advance;
      } else if (item.spaceAdvance) {
        cursor += item.spaceAdvance;
      }
    }
  }

  if (!mtext) {
    // The 2D text extent is emitted as the two diagonals of its box.
    // The first diagonal carries the text height in Z in the stored drawing.
    const loc = data.origin;
    const x1 = { x: loc.x, y: loc.y, z: loc.z };
    const x2 = { x: loc.x + boxWidth, y: loc.y + boxHeight, z: loc.z + boxHeight };
    const x3 = { x: loc.x, y: loc.y + boxHeight, z: loc.z };
    const x4 = { x: loc.x + boxWidth, y: loc.y, z: loc.z };
    primitives.unshift(primitiveLine(x1, x2), primitiveLine(x3, x4));
  }

  if (options.reasons) {
    const reasons = options.reasons;
    reasons.set(TEXT_METRICS_PENDING, (reasons.get(TEXT_METRICS_PENDING) ?? 0) + 1);
  }
  return primitives;
}

/** Semantics-row variant: rebuild text primitives from persisted params. */
export function textRowPrimitives(
  params: Record<string, unknown>,
  mtext: boolean,
  reasons?: Map<string, number>,
): Primitive[] | null {
  const originRaw = params.origin;
  if (!Array.isArray(originRaw) || originRaw.length < 3) return null;
  const origin = originRaw.map(value => typeof value === 'number' && Number.isFinite(value) ? value : NaN);
  const height = typeof params.height === 'number' && Number.isFinite(params.height) ? params.height : NaN;
  const rotation = typeof params.rotation === 'number' && Number.isFinite(params.rotation) ? params.rotation : NaN;
  const wrapWidth = typeof params.wrapWidth === 'number' && Number.isFinite(params.wrapWidth) ? params.wrapWidth : 0;
  const attachment = typeof params.attachment === 'number' && Number.isInteger(params.attachment) ? params.attachment : NaN;
  const text = typeof params.text === 'string' ? params.text : '';
  if (![origin[0], origin[1], origin[2], height, rotation].every(Number.isFinite) ||
      !(height > 0) || !(attachment >= 1 && attachment <= 9) || text.length === 0) return null;
  return textPrimitives({
    origin: { x: origin[0], y: origin[1], z: origin[2] },
    height, rotation, wrapWidth, attachment, text,
    version: 0, scale: 1,
  }, { mtext, reasons });
}

/** Older plain text uses alignment codes 10..13; map them onto MTEXT 1..9. */
function textAttachment(align: number): number {
  return align >= 10 && align <= 13 ? (align === 13 ? 5 : align - 3) : align;
}

export interface TextData {
  origin: Point3;
  /** World height after the base scale is applied (same as the primitive). */
  height: number;
  rotation: number;
  wrapWidth: number;
  attachment: number;
  text: string;
  /** Body version (1..4) and drawing scale, for provenance only. */
  version: number;
  scale: number;
  /** TCH base version: 6 for the plain layout, 14 for the T30 v21 layout. */
  base?: number;
}

/** Parse and validate `TCH_TEXT` / `TCH_MTEXT` fields without building primitives. */
export function parseText(
  record: VendorRecord,
  reasons: Map<string, number>,
): TextData | null {
  if (isBase14Record(record)) {
    if (record.className !== 'TCH_TEXT') {
      // The MTEXT body appends its own fields after the text fields; there is
      // no base-14 MTEXT fixture yet, so do not misread the text prefix as the
      // whole body.
      bump(reasons, 'vendor.tch.mtext_base14_unsupported');
      return null;
    }
    return parseTextBase14(record, reasons);
  }
  const streams = openRecord(record);
  const main = streams.main;
  let scale: number;
  try {
    scale = readBase6(streams).scale;
  } catch {
    bump(reasons, 'vendor.tch.text_layout');
    return null;
  }

  const version = main.readByte();
  if (version < 1 || version > 2) {
    bump(reasons, 'vendor.tch.text_unsupported_version');
    return null;
  }

  // The base (bag + shared map) is already consumed; the value is the first
  // class string (inline in `main` for R2004).
  const value = new ClassText(streams.text).next();

  const x = main.readBitDouble();
  const y = main.readBitDouble();
  const z = main.readBitDouble();
  const height = main.readBitDouble();
  const rotation = main.readBitDouble();
  const attachment = textAttachment(main.readByte());
  if (version >= 2) main.readByte();

  let wrapWidth = 0;
  if (record.className === 'TCH_MTEXT') {
    const mversion = main.readByte();
    if (mversion > 2) {
      bump(reasons, 'vendor.tch.text_unsupported_version');
      return null;
    }
    if (mversion > 1 && main.readByte() >= 16) {
      bump(reasons, 'vendor.tch.text_encrypted');
      return null;
    }
    const boxWidth = main.readBitDouble();
    main.readBitDouble(); // line spacing is not part of the frame
    if (!Number.isFinite(boxWidth)) {
      bump(reasons, 'vendor.tch.text_geometry_invalid');
      return null;
    }
    if (boxWidth > 0) wrapWidth = boxWidth * scale;
  }

  if (main.remaining !== 0) {
    bump(reasons, 'vendor.tch.text_layout');
    return null;
  }
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(z) ||
    !Number.isFinite(height) ||
    !Number.isFinite(rotation) ||
    !Number.isFinite(wrapWidth) ||
    height <= 0 ||
    attachment < 1 ||
    attachment > 9
  ) {
    bump(reasons, 'vendor.tch.text_geometry_invalid');
    return null;
  }
  if (value.length === 0) {
    // Empty TEXT/MTEXT records exist in real drawings (cleared labels); they are
    // valid but have nothing to draw, so name the condition instead of calling
    // the geometry invalid.
    bump(reasons, 'vendor.tch.text_empty');
    return null;
  }
  const encoded = new TextEncoder().encode(value);
  if (encoded.byteLength === 0 || encoded.byteLength > MAX_TEXT_BYTES) {
    bump(reasons, 'vendor.tch.text_layout');
    return null;
  }
  return {
    origin: { x, y, z },
    height: height * scale,
    rotation,
    wrapWidth,
    attachment,
    text: value,
    version,
    scale,
  };
}


/**
 * Base-14 (`save version 21`) `TCH_TEXT`: TEntityBase header, class version 4,
 * save version byte, plain text value, rotated point3d origin, encrypted
 * height and rotation, attachment byte and the opaque trailing byte.
 */
function parseTextBase14(
  record: VendorRecord,
  reasons: Map<string, number>,
): TextData | null {
  const stream = openBase14(record);
  const main = stream.main;
  const version = main.readByte();
  if (version !== 4) {
    bump(reasons, 'vendor.tch.text_unsupported_version');
    return null;
  }
  const saveVersion = main.readByte();
  if (saveVersion < 17) {
    bump(reasons, 'vendor.tch.text_unsupported_version');
    return null;
  }
  const value = stream.nextPlain();
  const origin = readBase14Point3d(main, saveVersion);
  const height = stream.nextDouble();
  const rotation = stream.nextDouble();
  const attachment = textAttachment(stream.nextInt());
  stream.nextInt(); // opaque trailing byte
  if (main.remaining !== 0) {
    bump(reasons, 'vendor.tch.text_layout');
    return null;
  }
  if (
    !Number.isFinite(origin.x) ||
    !Number.isFinite(origin.y) ||
    !Number.isFinite(origin.z) ||
    !Number.isFinite(height) ||
    !Number.isFinite(rotation) ||
    height <= 0 ||
    attachment < 1 ||
    attachment > 9
  ) {
    bump(reasons, 'vendor.tch.text_geometry_invalid');
    return null;
  }
  if (value.length === 0) {
    bump(reasons, 'vendor.tch.text_empty');
    return null;
  }
  const encoded = new TextEncoder().encode(value);
  if (encoded.byteLength === 0 || encoded.byteLength > MAX_TEXT_BYTES) {
    bump(reasons, 'vendor.tch.text_layout');
    return null;
  }
  return {
    origin,
    height: height * stream.scale,
    rotation,
    wrapWidth: 0,
    attachment,
    text: value,
    version,
    scale: stream.scale,
    base: 14,
  };
}

export function decodeText(
  record: VendorRecord,
  reasons: Map<string, number>,
): Primitive[] | null {
  const data = parseText(record, reasons);
  if (!data) return null;
  return textPrimitives(data, {
    mtext: record.className === 'TCH_MTEXT' || record.className === 'TCH_MTEXTNEW',
    reasons,
  });
}
