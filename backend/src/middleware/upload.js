import multer from 'multer';
import { HttpError } from '../lib/http.js';

/**
 * Accepted avatar types and the extension each one is stored with. Doubles as the
 * allow-list for `fileFilter`, so the two can never drift apart.
 */
export const AVATAR_EXTENSIONS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

/** Single in-memory avatar upload; the field name is `avatar`. */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter(req, file, cb) {
    // A cheap first pass only. `file.mimetype` is just the client's part header, so the real
    // decision is sniffImageType() on the received bytes.
    if (AVATAR_EXTENSIONS[file.mimetype]) return cb(null, true);
    cb(new HttpError(400, 'Avatar must be a PNG, JPEG or WebP image.'));
  },
});

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Identify an image from its leading bytes, or return null. The stored extension is derived
 * from this rather than from the declared mimetype, so the extension always describes the real
 * content — otherwise any signed-in account could park arbitrary bytes (phishing HTML, an
 * installer) at a stable URL on this origin by mislabelling the upload as image/png.
 */
export function sniffImageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer.subarray(0, 8).equals(PNG_MAGIC)) return 'image/png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (
    buffer.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buffer.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export default upload;
