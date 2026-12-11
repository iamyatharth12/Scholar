export type SupportedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB
export const MIN_PHOTO_BYTES = 100;

export interface SanitizedImageResult {
  buffer: Buffer;
  mimeType: SupportedImageMime;
  extension: 'jpg' | 'png' | 'webp';
  originalBytes: number;
  sanitizedBytes: number;
  metadataStripped: boolean;
}

export class ImageValidationError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 400, code = 'INVALID_IMAGE') {
    super(message);
    this.name = 'ImageValidationError';
    this.status = status;
    this.code = code;
  }
}

export function detectImageMime(buf: Buffer): SupportedImageMime | null {
  if (buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

/**
 * Strips EXIF, GPS, XMP, IPTC, comments, and APP1-APP15 metadata segments from a JPEG buffer
 * while keeping quantization tables, Huffman tables, frame headers, and entropy-coded scan data.
 */
function stripJpegMetadata(buf: Buffer): Buffer {
  const chunks: Buffer[] = [buf.subarray(0, 2)]; // SOI (FF D8)
  let offset = 2;

  while (offset < buf.length) {
    if (buf[offset] !== 0xff) {
      throw new ImageValidationError('Corrupted JPEG structure.', 400, 'CORRUPT_JPEG');
    }

    // Skip padding 0xFF bytes
    while (offset < buf.length && buf[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= buf.length) break;

    const marker = buf[offset];
    offset += 1;

    // EOI (End of Image)
    if (marker === 0xd9) {
      chunks.push(Buffer.from([0xff, 0xd9]));
      break;
    }

    // Standalone markers without length (RST0..RST7, TEM)
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      chunks.push(Buffer.from([0xff, marker]));
      continue;
    }

    if (offset + 2 > buf.length) {
      throw new ImageValidationError('Truncated JPEG marker segment.', 400, 'CORRUPT_JPEG');
    }

    const segmentLength = buf.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buf.length) {
      throw new ImageValidationError('Invalid JPEG segment length.', 400, 'CORRUPT_JPEG');
    }

    // Start of Scan (FF DA): copy header + remainder of image bitstream up to EOF
    if (marker === 0xda) {
      chunks.push(Buffer.from([0xff, marker]));
      chunks.push(buf.subarray(offset));
      break;
    }

    // Drop APP1..APP15 (EXIF/GPS/XMP/IPTC/Adobe/etc.) and COM (FF FE)
    const isMetadataMarker = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isMetadataMarker) {
      chunks.push(Buffer.from([0xff, marker]));
      chunks.push(buf.subarray(offset, offset + segmentLength));
    }

    offset += segmentLength;
  }

  return Buffer.concat(chunks);
}

const PNG_SAFE_CHUNKS = new Set([
  'IHDR',
  'PLTE',
  'IDAT',
  'IEND',
  'tRNS',
  'gAMA',
  'cHRM',
  'sRGB',
  'bKGD',
  'pHYs',
  'sBIT',
]);

/**
 * Strips eXIf, tEXt, zTXt, iTXt (XMP/GPS/comments), and tIME chunks from PNG files.
 */
function stripPngMetadata(buf: Buffer): Buffer {
  const chunks: Buffer[] = [buf.subarray(0, 8)]; // PNG signature
  let offset = 8;
  let sawIend = false;

  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const totalChunkSize = 12 + length;

    if (offset + totalChunkSize > buf.length) {
      throw new ImageValidationError('Truncated PNG chunk.', 400, 'CORRUPT_PNG');
    }

    if (PNG_SAFE_CHUNKS.has(type)) {
      chunks.push(buf.subarray(offset, offset + totalChunkSize));
    }

    offset += totalChunkSize;
    if (type === 'IEND') {
      sawIend = true;
      break;
    }
  }

  if (!sawIend) {
    throw new ImageValidationError('Incomplete PNG image.', 400, 'CORRUPT_PNG');
  }

  return Buffer.concat(chunks);
}

/**
 * Strips EXIF and XMP metadata chunks from RIFF/WebP files and updates VP8X flags & RIFF size.
 */
function stripWebpMetadata(buf: Buffer): Buffer {
  const keptChunks: Buffer[] = [];
  let offset = 12; // Skip RIFF + size + WEBP

  while (offset + 8 <= buf.length) {
    const fourCC = buf.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = buf.readUInt32LE(offset + 4);
    const paddedSize = chunkSize + (chunkSize % 2);
    const totalChunkSize = 8 + paddedSize;

    if (offset + 8 + chunkSize > buf.length) {
      throw new ImageValidationError('Truncated WebP chunk.', 400, 'CORRUPT_WEBP');
    }

    if (fourCC !== 'EXIF' && fourCC !== 'XMP ') {
      const slice = Buffer.from(buf.subarray(offset, Math.min(buf.length, offset + totalChunkSize)));
      // Clear EXIF (bit 3 = 0x08) and XMP (bit 2 = 0x04) feature flags in VP8X header if present
      if (fourCC === 'VP8X' && slice.length >= 12) {
        slice[8] = slice[8] & ~0x0c;
      }
      keptChunks.push(slice);
    }

    offset += totalChunkSize;
  }

  const payload = Buffer.concat(keptChunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(4 + payload.length, 4);
  header.write('WEBP', 8, 'ascii');

  return Buffer.concat([header, payload]);
}

export function decodeBase64Image(rawBase64: string): Buffer {
  const cleaned = rawBase64
    .trim()
    .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/i, '')
    .replace(/\s+/g, '');

  if (!cleaned) {
    throw new ImageValidationError('Image file data is required.', 400, 'EMPTY_IMAGE');
  }

  // Quick upper bound check before decoding (~1.37x base64 expansion)
  const maxBase64Chars = Math.ceil((MAX_PHOTO_BYTES * 4) / 3) + 64;
  if (cleaned.length > maxBase64Chars) {
    throw new ImageValidationError(
      'Photo exceeds the 5 MB file size limit.',
      413,
      'PHOTO_TOO_LARGE',
    );
  }

  return Buffer.from(cleaned, 'base64');
}

export function validateAndStripImageMetadata(
  inputBuffer: Buffer,
  declaredMime?: string,
): SanitizedImageResult {
  if (!Buffer.isBuffer(inputBuffer) || inputBuffer.length < MIN_PHOTO_BYTES) {
    throw new ImageValidationError(
      'Please upload a valid JPEG, PNG, or WebP photo.',
      400,
      'INVALID_IMAGE',
    );
  }

  if (inputBuffer.length > MAX_PHOTO_BYTES) {
    throw new ImageValidationError(
      'Photo exceeds the 5 MB file size limit.',
      413,
      'PHOTO_TOO_LARGE',
    );
  }

  const detectedMime = detectImageMime(inputBuffer);
  if (!detectedMime) {
    throw new ImageValidationError(
      'Unsupported image format. Please upload a JPEG, PNG, or WebP image.',
      400,
      'UNSUPPORTED_IMAGE_FORMAT',
    );
  }

  if (declaredMime && declaredMime.trim().toLowerCase() !== detectedMime) {
    // Allow image/jpg alias for image/jpeg
    const normalized = declaredMime.trim().toLowerCase();
    if (!(normalized === 'image/jpg' && detectedMime === 'image/jpeg')) {
      throw new ImageValidationError(
        'Image file contents do not match its declared format.',
        400,
        'MIME_MISMATCH',
      );
    }
  }

  let sanitized: Buffer;
  let extension: 'jpg' | 'png' | 'webp';

  if (detectedMime === 'image/jpeg') {
    sanitized = stripJpegMetadata(inputBuffer);
    extension = 'jpg';
  } else if (detectedMime === 'image/png') {
    sanitized = stripPngMetadata(inputBuffer);
    extension = 'png';
  } else {
    sanitized = stripWebpMetadata(inputBuffer);
    extension = 'webp';
  }

  if (sanitized.length < MIN_PHOTO_BYTES || sanitized.length > MAX_PHOTO_BYTES) {
    throw new ImageValidationError('Processed image size is invalid.', 400, 'INVALID_IMAGE');
  }

  return {
    buffer: sanitized,
    mimeType: detectedMime,
    extension,
    originalBytes: inputBuffer.length,
    sanitizedBytes: sanitized.length,
    metadataStripped: true,
  };
}
