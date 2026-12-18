// `TCH_TEXT` / `TCH_MTEXT`: base-6 text fields. `TCH_MTEXTNEW` is unsupported.
import type { Point3 } from '../../core/bit-reader.ts';
import { ClassText, openRecord, readBase6 } from '../../core/base6.ts';
import { isBase14Record, openBase14, readBase14Point3d } from '../../core/base14.ts';
import { bump } from '../../core/diagnostics.ts';
import type { Primitive, VendorRecord } from '../../abi/types.ts';

const MAX_TEXT_BYTES = 4096;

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
      // TDbMText::dwgInFields appends its own fields after TDbText; there is no
      // base-14 MTEXT fixture yet, so do not misread the text prefix as the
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
  stream.nextInt(); // opaque trailing byte at TDbText + 0x18c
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
  return [{
    kind: 4,
    origin: data.origin,
    height: data.height,
    rotation: data.rotation,
    wrapWidth: data.wrapWidth,
    attachment: data.attachment,
    text: data.text,
  }];
}