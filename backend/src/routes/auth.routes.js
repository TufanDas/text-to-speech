import { Router } from 'express';
import authenticate from '../middleware/authenticate.js';
import { asyncRoute, badRequest, unauthorized } from '../lib/http.js';
import { normalizeEmail, requireString } from '../lib/validation.js';
import { validatePasswordStrength, verifyPassword } from '../lib/password.js';
import { COOKIE_NAME, cookieOptions, signToken } from '../lib/tokens.js';
import { createUser, findUserByEmail, findUserById, toPublicUser } from '../services/user.service.js';

const router = Router();

// A real (cost 12) hash of a throwaway string. Compared against when no account
// matches, so a failed login costs the same whether or not the email exists.
const DUMMY_HASH = '$2b$12$OFybt3eysZGYuP25q8TkFeEQ6kHNZQY5E0lfvkpflzoc7YSQliWpi';

function issueSession(res, user) {
  res.cookie(COOKIE_NAME, signToken(user.id), cookieOptions());
}

router.post(
  '/signup',
  asyncRoute(async (req, res) => {
    const { email, password, displayName } = req.body ?? {};

    const normalizedEmail = normalizeEmail(email);
    const name = requireString(displayName, 'displayName', { min: 2, max: 80, trim: true });

    if (typeof password !== 'string') throw badRequest('Field "password" is required.');
    const weakness = validatePasswordStrength(password);
    if (weakness) throw badRequest(weakness);

    const user = await createUser({ email: normalizedEmail, password, displayName: name });
    issueSession(res, user);
    res.status(201).json({ user: toPublicUser(user) });
  }),
);

router.post(
  '/login',
  asyncRoute(async (req, res) => {
    const { email, password } = req.body ?? {};
    // Normalised by hand rather than with normalizeEmail(): a malformed address must
    // fail with the same generic 401 as a wrong password, not a 400.
    const lookup = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const attempt = typeof password === 'string' ? password : '';

    const user = lookup ? await findUserByEmail(lookup) : null;
    const matches = await verifyPassword(attempt, user?.password_hash ?? DUMMY_HASH);
    if (!user || !matches) throw unauthorized('Invalid email or password.');

    issueSession(res, user);
    res.json({ user: toPublicUser(user) });
  }),
);

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME, cookieOptions());
  res.status(204).end();
});

router.get(
  '/me',
  authenticate,
  asyncRoute(async (req, res) => {
    const user = await findUserById(req.userId);
    if (!user) throw unauthorized('Your session is no longer valid. Please sign in again.');
    res.json({ user: toPublicUser(user) });
  }),
);

export default router;
