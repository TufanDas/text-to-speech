import { COOKIE_NAME, verifyToken } from '../lib/tokens.js';
import { unauthorized } from '../lib/http.js';

/**
 * Populate `req.userId` from the auth cookie. Deliberately does not touch the
 * database — routes that need the row load it themselves.
 */
export default function authenticate(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return next(unauthorized('You must be signed in to do that.'));

  try {
    const { sub } = verifyToken(token);
    if (!sub) throw new Error('token has no subject');
    req.userId = sub;
    next();
  } catch {
    next(unauthorized('Your session has expired. Please sign in again.'));
  }
}
