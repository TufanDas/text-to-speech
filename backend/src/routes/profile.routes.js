import { Router } from 'express';
import multer from 'multer';
import authenticate from '../middleware/authenticate.js';
import upload, { AVATAR_EXTENSIONS, sniffImageType } from '../middleware/upload.js';
import { asyncRoute, badRequest, payloadTooLarge, unauthorized } from '../lib/http.js';
import { optionalString, requireString } from '../lib/validation.js';
import { hashPassword, validatePasswordStrength, verifyPassword } from '../lib/password.js';
import { deleteAvatar, saveAvatar } from '../lib/storage.js';
import {
  findUserById,
  setUserAvatar,
  toPublicUser,
  updateUserPassword,
  updateUserProfile,
} from '../services/user.service.js';

const router = Router();

router.use(authenticate);

const THEMES = ['light', 'dark', 'system'];
const MIN_RATE = 0.5;
const MAX_RATE = 2;

// Nullable free-text fields and their column limits.
const TEXT_FIELDS = { fullName: 120, bio: 500, phone: 30, location: 120, defaultVoice: 120 };

const SESSION_GONE = 'Your session is no longer valid. Please sign in again.';

/** Run the multer middleware, mapping its errors to the right status. */
function receiveAvatar(req, res, next) {
  upload.single('avatar')(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      // Too big is 413; everything else multer rejects is a malformed request.
      return next(
        err.code === 'LIMIT_FILE_SIZE'
          ? payloadTooLarge('Avatar must be 2 MB or smaller.')
          : badRequest(`Avatar upload failed: ${err.message}.`),
      );
    }
    next(err);
  });
}

async function loadUser(id) {
  const user = await findUserById(id);
  if (!user) throw unauthorized(SESSION_GONE);
  return user;
}

router.patch(
  '/',
  asyncRoute(async (req, res) => {
    const body = req.body ?? {};
    const patch = {};

    if ('displayName' in body) {
      patch.displayName = requireString(body.displayName, 'displayName', { min: 2, max: 80, trim: true });
    }
    for (const [field, max] of Object.entries(TEXT_FIELDS)) {
      if (field in body) patch[field] = optionalString(body[field], field, { max });
    }
    if ('defaultRate' in body) {
      const rate = Number(body.defaultRate);
      if (!Number.isFinite(rate) || rate < MIN_RATE || rate > MAX_RATE) {
        throw badRequest(`Field "defaultRate" must be a number between ${MIN_RATE} and ${MAX_RATE}.`);
      }
      patch.defaultRate = Math.round(rate * 100) / 100; // the column is DECIMAL(3,2)
    }
    if ('theme' in body) {
      if (!THEMES.includes(body.theme)) {
        throw badRequest(`Field "theme" must be one of ${THEMES.join(', ')}.`);
      }
      patch.theme = body.theme;
    }

    await loadUser(req.userId);
    const user = await updateUserProfile(req.userId, patch);
    res.json({ user: toPublicUser(user) });
  }),
);

router.patch(
  '/password',
  asyncRoute(async (req, res) => {
    const { currentPassword, newPassword } = req.body ?? {};
    if (typeof currentPassword !== 'string' || currentPassword.length === 0) {
      throw badRequest('Field "currentPassword" is required.');
    }
    if (typeof newPassword !== 'string') throw badRequest('Field "newPassword" is required.');

    const weakness = validatePasswordStrength(newPassword);
    if (weakness) throw badRequest(weakness);

    const user = await loadUser(req.userId);
    if (!(await verifyPassword(currentPassword, user.password_hash))) {
      throw badRequest('Your current password is incorrect.');
    }

    await updateUserPassword(req.userId, await hashPassword(newPassword));
    res.status(204).end();
  }),
);

router.post(
  '/avatar',
  receiveAvatar,
  asyncRoute(async (req, res) => {
    if (!req.file) throw badRequest('No image was uploaded. Send one file in the "avatar" field.');

    // Trust the bytes, not the declared type or the filename.
    const sniffed = sniffImageType(req.file.buffer);
    if (!sniffed) throw badRequest('Avatar must be a PNG, JPEG or WebP image.');

    const current = await loadUser(req.userId);
    const filename = await saveAvatar(req.file.buffer, AVATAR_EXTENSIONS[sniffed]);
    const user = await setUserAvatar(req.userId, filename);
    if (current.avatar_path) await deleteAvatar(current.avatar_path);

    res.json({ user: toPublicUser(user) });
  }),
);

router.delete(
  '/avatar',
  asyncRoute(async (req, res) => {
    const current = await loadUser(req.userId);
    if (!current.avatar_path) return res.json({ user: toPublicUser(current) });

    const user = await setUserAvatar(req.userId, null);
    await deleteAvatar(current.avatar_path);
    res.json({ user: toPublicUser(user) });
  }),
);

export default router;
