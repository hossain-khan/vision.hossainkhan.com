/**
 * Zero-dependency JPEG EXIF reader for build-time metadata extraction.
 * Parses APP1 (`Exif\0\0`) TIFF IFD0 + ExifIFD tags directly from JPEG bytes.
 */
import fs from 'node:fs';

const TAG_MAKE = 0x010f;
const TAG_MODEL = 0x0110;
const TAG_EXIF_IFD = 0x8769;
const TAG_EXPOSURE_TIME = 0x829a;
const TAG_F_NUMBER = 0x829d;
const TAG_ISO = 0x8827;
const TAG_FOCAL_LENGTH = 0x920a;

const TYPE_SIZES = {
  1: 1, // BYTE
  2: 1, // ASCII
  3: 2, // SHORT
  4: 4, // LONG
  5: 8, // RATIONAL
  7: 1, // UNDEFINED
  9: 4, // SLONG
  10: 8, // SRATIONAL
};

function findExifTiffSlice(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let pos = 2;
  while (pos + 4 <= buf.length) {
    if (buf[pos] !== 0xff) break;
    const marker = buf[pos + 1];
    // Start of scan or end of image
    if (marker === 0xda || marker === 0xd9) break;
    // Standalone markers without length
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      pos += 2;
      continue;
    }
    const segLen = buf.readUInt16BE(pos + 2);
    if (segLen < 2 || pos + 2 + segLen > buf.length) break;
    if (
      marker === 0xe1 &&
      segLen >= 8 &&
      buf.toString('ascii', pos + 4, pos + 10) === 'Exif\0\0'
    ) {
      return buf.subarray(pos + 10, pos + 2 + segLen);
    }
    pos += 2 + segLen;
  }
  return null;
}

function makeReaders(tiff) {
  if (tiff.length < 8) return null;
  const order = tiff.toString('ascii', 0, 2);
  const le = order === 'II';
  if (!le && order !== 'MM') return null;

  const u16 = (off) => (le ? tiff.readUInt16LE(off) : tiff.readUInt16BE(off));
  const u32 = (off) => (le ? tiff.readUInt32LE(off) : tiff.readUInt32BE(off));
  const magic = u16(2);
  if (magic !== 42) return null;

  return { u16, u32, ifd0Offset: u32(4) };
}

function readTagValue(tiff, readers, type, count, valueOffsetField) {
  const unitSize = TYPE_SIZES[type];
  if (!unitSize || count <= 0) return null;
  const byteSize = unitSize * count;
  const dataOffset = byteSize <= 4 ? valueOffsetField : readers.u32(valueOffsetField);
  if (dataOffset < 0 || dataOffset + byteSize > tiff.length) return null;

  if (type === 2) {
    // ASCII string
    const raw = tiff.toString('utf8', dataOffset, dataOffset + count);
    return raw.replace(/\0+$/, '').trim() || null;
  }
  if (type === 3) {
    // SHORT
    return readers.u16(dataOffset);
  }
  if (type === 4) {
    // LONG
    return readers.u32(dataOffset);
  }
  if (type === 5) {
    // RATIONAL
    const num = readers.u32(dataOffset);
    const den = readers.u32(dataOffset + 4);
    return den ? { num, den, value: num / den } : null;
  }
  return null;
}

function parseIfd(tiff, readers, offset, wantedTags) {
  const out = {};
  if (!offset || offset + 2 > tiff.length) return out;
  const entryCount = readers.u16(offset);
  for (let i = 0; i < entryCount; i += 1) {
    const entryOffset = offset + 2 + i * 12;
    if (entryOffset + 12 > tiff.length) break;
    const tag = readers.u16(entryOffset);
    if (!wantedTags.has(tag)) continue;
    const type = readers.u16(entryOffset + 2);
    const count = readers.u32(entryOffset + 4);
    out[tag] = readTagValue(tiff, readers, type, count, entryOffset + 8);
  }
  return out;
}

function formatNumber(n, maxDecimals = 2) {
  if (!Number.isFinite(n)) return null;
  return String(Number(n.toFixed(maxDecimals)));
}

function formatShutterSpeed(rational) {
  if (!rational || !Number.isFinite(rational.value) || rational.value <= 0) return null;
  const v = rational.value;
  if (v >= 1) {
    return `${formatNumber(v, 1)}s`;
  }
  const denom = Math.round(1 / v);
  return denom > 0 ? `1/${denom}` : null;
}

function formatCamera(make, model) {
  const m = model ? String(model).trim() : '';
  const mk = make ? String(make).trim() : '';
  if (!m && !mk) return null;
  if (!mk) return m;
  if (!m) return mk;
  return m.toLowerCase().startsWith(mk.toLowerCase()) ? m : `${mk} ${m}`;
}

/**
 * Extracts normalized EXIF metadata from a local JPEG file.
 * Returns null if the file does not exist, is not a JPEG, or has no relevant EXIF tags.
 */
export function readJpegExif(filePath) {
  if (!filePath || !/\.jpe?g$/i.test(filePath) || !fs.existsSync(filePath)) return null;

  let buf;
  let fd;
  try {
    // EXIF APP1 sits near the start of the JPEG; read up to 256 KiB.
    fd = fs.openSync(filePath, 'r');
    const chunk = Buffer.alloc(256 * 1024);
    const bytesRead = fs.readSync(fd, chunk, 0, chunk.length, 0);
    buf = chunk.subarray(0, bytesRead);
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close error
      }
    }
  }

  const tiff = findExifTiffSlice(buf);
  if (!tiff) return null;

  const readers = makeReaders(tiff);
  if (!readers) return null;

  const ifd0 = parseIfd(tiff, readers, readers.ifd0Offset, new Set([TAG_MAKE, TAG_MODEL, TAG_EXIF_IFD]));
  const exifOffset = typeof ifd0[TAG_EXIF_IFD] === 'number' ? ifd0[TAG_EXIF_IFD] : null;
  const exifIfd = exifOffset
    ? parseIfd(
        tiff,
        readers,
        exifOffset,
        new Set([TAG_EXPOSURE_TIME, TAG_F_NUMBER, TAG_ISO, TAG_FOCAL_LENGTH])
      )
    : {};

  const camera = formatCamera(ifd0[TAG_MAKE], ifd0[TAG_MODEL]);
  const aperture = exifIfd[TAG_F_NUMBER]?.value ? formatNumber(exifIfd[TAG_F_NUMBER].value, 2) : null;
  const shutterSpeed = formatShutterSpeed(exifIfd[TAG_EXPOSURE_TIME]);
  const focalLength = exifIfd[TAG_FOCAL_LENGTH]?.value
    ? `${formatNumber(exifIfd[TAG_FOCAL_LENGTH].value, 1)}mm`
    : null;
  const iso =
    typeof exifIfd[TAG_ISO] === 'number' && exifIfd[TAG_ISO] > 0 ? String(exifIfd[TAG_ISO]) : null;

  if (!camera && !aperture && !shutterSpeed && !focalLength && !iso) {
    return null;
  }

  const rawParts = [];
  if (aperture) rawParts.push(`f: ${aperture}`);
  if (shutterSpeed) rawParts.push(`t: ${shutterSpeed}`);
  if (focalLength) rawParts.push(`l: ${focalLength}`);
  if (iso) rawParts.push(`ISO ${iso}`);
  if (camera) rawParts.push(camera);

  return {
    raw: rawParts.join(', '),
    aperture,
    shutter_speed: shutterSpeed,
    focal_length: focalLength,
    iso,
    camera,
  };
}

/**
 * Merges primary EXIF (e.g. from project subtitle) with fallback EXIF (e.g. from JPEG),
 * keeping primary values when present and filling any null fields from the fallback.
 */
export function mergeExif(primary, fallback) {
  if (!primary && !fallback) return null;
  if (!primary) return fallback;
  if (!fallback) return primary;
  return {
    raw: primary.raw || fallback.raw || null,
    aperture: primary.aperture ?? fallback.aperture ?? null,
    shutter_speed: primary.shutter_speed ?? fallback.shutter_speed ?? null,
    focal_length: primary.focal_length ?? fallback.focal_length ?? null,
    iso: primary.iso ?? fallback.iso ?? null,
    camera: primary.camera ?? fallback.camera ?? null,
  };
}
