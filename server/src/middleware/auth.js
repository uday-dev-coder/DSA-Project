import jwt from 'jsonwebtoken';
import crypto from 'crypto';

export function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production' && !secret) {
    throw new Error('FATAL: JWT_SECRET must be set in production.');
  }
  return secret || 'dev-presidency-maps-jwt-secret-local-only';
}

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function signAuthToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      username: user.username,
      role: user.role,
      displayName: user.displayName || user.username
    },
    getJwtSecret(),
    { expiresIn: '4h' }
  );
}

export function extractToken(req, cookieName = 'pm_token') {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieHeader = req.headers.cookie;
  if (cookieHeader) {
    for (const part of cookieHeader.split(';')) {
      const [k, ...rest] = part.trim().split('=');
      if (k === cookieName) {
        return decodeURIComponent(rest.join('='));
      }
    }
  }
  return null;
}

export function extractPortalUser(req) {
  const token = extractToken(req, 'pm_user_token');
  if (!token) return null;
  try {
    const payload = jwt.verify(token, getJwtSecret());
    if (!['student', 'faculty'].includes(payload.role)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function optionalAuth(req, _res, next) {
  const token = extractToken(req);
  if (token) {
    try {
      req.user = jwt.verify(token, getJwtSecret());
    } catch {
      req.user = null;
    }
  } else {
    req.user = null;
  }
  next();
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    try {
      const payload = jwt.verify(token, getJwtSecret());
      if (!allowedRoles.includes(payload.role)) {
        return res.status(403).json({ error: 'Insufficient role permissions.' });
      }
      req.user = payload;
      next();
    } catch {
      return res.status(401).json({ error: 'Invalid or expired authentication token.' });
    }
  };
}
