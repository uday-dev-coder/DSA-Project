import express from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { User } from '../models/index.js';
import { extractPortalUser, signAuthToken } from '../middleware/auth.js';

const router = express.Router();

const portalLoginLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please wait a few minutes.' }
});

function serializeUser(user) {
  return {
    username: user.username,
    role: user.role,
    displayName: user.displayName || user.username,
    idNumber: user.idNumber || '',
    department: user.department || '',
    buildingId: user.buildingId || null,
    dailyStepGoal: user.dailyStepGoal || 10000,
    email: user.email || ''
  };
}

// GET /api/auth/demo-accounts — Public list of the 10 dummy students & 10 dummy faculty for login selection
router.get('/demo-accounts', async (_req, res) => {
  try {
    const [students, faculty] = await Promise.all([
      User.find({ role: 'student' })
        .sort({ idNumber: 1, username: 1 })
        .select('username email displayName idNumber department buildingId role -_id')
        .lean(),
      User.find({ role: 'faculty' })
        .sort({ idNumber: 1, username: 1 })
        .select('username email displayName idNumber department buildingId role -_id')
        .lean()
    ]);

    res.json({
      students,
      faculty,
      defaultPasswords: {
        student: process.env.DEMO_STUDENT_PASSWORD || 'student123',
        faculty: process.env.DEMO_FACULTY_PASSWORD || 'faculty123'
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/auth/login — Login for Student or Faculty accounts (Visitors do not need login)
router.post('/login', portalLoginLimiter, async (req, res) => {
  try {
    const { username, password, expectedRole = null } = req.body || {};
    if (!username || typeof username !== 'string' || !password || typeof password !== 'string') {
      return res.status(400).json({ error: 'Username/ID and password are required.' });
    }

    const identifier = username.trim();
    const user = await User.findOne({
      role: { $in: ['student', 'faculty'] },
      $or: [
        { username: identifier },
        { email: identifier.toLowerCase() },
        { idNumber: identifier.toUpperCase() }
      ]
    });

    if (!user) {
      return res.status(401).json({ error: 'Invalid campus ID/username or password.' });
    }

    if (expectedRole && ['student', 'faculty'].includes(expectedRole) && user.role !== expectedRole) {
      return res.status(403).json({
        error: `This account belongs to a ${user.role} profile. Please use the ${user.role} login tab.`
      });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid campus ID/username or password.' });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const isProd = process.env.NODE_ENV === 'production';
    const token = signAuthToken(user);
    res.cookie('pm_user_token', token, {
      httpOnly: true,
      sameSite: isProd ? 'none' : 'lax',
      secure: isProd,
      maxAge: 4 * 60 * 60 * 1000
    });

    res.json({
      token,
      user: serializeUser(user)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/auth/logout — Return to Visitor guest mode
router.post('/logout', (_req, res) => {
  const isProd = process.env.NODE_ENV === 'production';
  res.clearCookie('pm_user_token', {
    httpOnly: true,
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd
  });
  res.json({ success: true, role: 'visitor' });
});

// GET /api/auth/me — Restore active Student/Faculty session, or default cleanly to Visitor
router.get('/me', async (req, res) => {
  const payload = extractPortalUser(req);
  if (!payload) {
    return res.json({ role: 'visitor', authenticated: false, user: null });
  }
  try {
    const user = await User.findOne({ username: payload.username }).lean();
    if (!user) {
      return res.json({ role: 'visitor', authenticated: false, user: null });
    }
    return res.json({
      role: user.role,
      authenticated: true,
      user: serializeUser(user)
    });
  } catch {
    return res.json({ role: 'visitor', authenticated: false, user: null });
  }
});

export default router;
