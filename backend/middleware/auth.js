const User = require('../models/User');
const Session = require('../models/Session');
const { verifyAccessToken, hashToken } = require('../utils/crypto');
const { AppError } = require('../utils/errors');

function extractAccessToken(req) {
  if (req.cookies && req.cookies.saartha_access) {
    return { token: req.cookies.saartha_access, source: 'cookie' };
  }
  const authHeader = req.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return { token: authHeader.slice(7).trim(), source: 'bearer' };
  }
  return { token: null, source: null };
}

async function requireAuth(req, res, next) {
  try {
    const { token, source } = extractAccessToken(req);
    if (!token) {
      return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      return next(new AppError('Invalid or expired session token.', 401, 'TOKEN_INVALID'));
    }

    const session = await Session.findOne({
      _id: payload.sessionId,
      userId: payload.userId,
      revokedAt: null,
      expiresAt: { $gt: new Date() }
    });

    if (!session) {
      return next(new AppError('Session has expired or been revoked.', 401, 'SESSION_REVOKED'));
    }

    const user = await User.findById(payload.userId);
    if (!user || user.accountStatus === 'suspended') {
      return next(new AppError('Account is unavailable or suspended.', 403, 'ACCOUNT_UNAVAILABLE'));
    }

    if (!user.roles.includes(session.activeRole)) {
      return next(new AppError('Role context is no longer valid.', 403, 'INVALID_ROLE_CONTEXT'));
    }

    session.lastUsedAt = new Date();
    await session.save();

    req.auth = {
      user,
      session,
      activeRole: session.activeRole,
      authSource: source
    };
    next();
  } catch (err) {
    next(err);
  }
}

function requireCsrf(req, res, next) {
  if (!req.auth) {
    return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
  }
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }
  // CSRF check applies when authenticated via browser cookies
  if (req.auth.authSource === 'cookie') {
    const csrfHeader = req.get('x-csrf-token');
    if (!csrfHeader || hashToken(csrfHeader) !== req.auth.session.csrfTokenHash) {
      return next(new AppError('Invalid or missing CSRF token.', 403, 'CSRF_INVALID'));
    }
  }
  next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.auth) {
      return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    }
    const { activeRole, user } = req.auth;
    if (!allowedRoles.includes(activeRole) || !user.roles.includes(activeRole)) {
      return next(new AppError('You do not have permission to access this resource.', 403, 'FORBIDDEN'));
    }
    next();
  };
}

module.exports = {
  requireAuth,
  requireCsrf,
  requireRole
};
