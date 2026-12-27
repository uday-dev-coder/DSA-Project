import express from 'express';
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import { Review, User } from '../models/index.js';
import { extractPortalUser, requireRole } from '../middleware/auth.js';

const router = express.Router();

const reviewLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many review submissions. Please wait a few minutes.' }
});

const ALLOWED_TAGS = new Set([
  'General',
  'Routing Accuracy',
  'Indoor Maps',
  'Campus AI',
  'Step Tracker',
  'UI & Mobile'
]);

async function computeReviewStats() {
  const all = await Review.find({}).select('rating userRole').lean();
  const totalReviews = all.length;
  const breakdown = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let sum = 0;

  for (const r of all) {
    const val = Math.min(5, Math.max(1, Math.round(r.rating)));
    breakdown[val] = (breakdown[val] || 0) + 1;
    sum += val;
  }

  const averageRating = totalReviews > 0 ? Math.round((sum / totalReviews) * 10) / 10 : 0;
  return { totalReviews, averageRating, breakdown };
}

// GET /api/reviews — Fetch overall star rating summary + recent experience reviews
router.get('/', async (req, res) => {
  try {
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const [stats, reviews] = await Promise.all([
      computeReviewStats(),
      Review.find({}).sort({ createdAt: -1 }).limit(limit).lean()
    ]);

    res.json({
      ...stats,
      reviews
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/reviews — Submit 1-5 star experience rating & feedback (works for Visitor, Student, and Faculty)
router.post('/', reviewLimiter, async (req, res) => {
  try {
    const rawRating = Number(req.body?.rating);
    const rating = Math.round(rawRating);
    if (!Number.isInteger(rawRating) || rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'Please select a valid star rating between 1 and 5.' });
    }

    const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim().slice(0, 500) : '';
    const experienceTag = ALLOWED_TAGS.has(req.body?.experienceTag) ? req.body.experienceTag : 'General';
    const portalUser = extractPortalUser(req);

    let userRole = 'visitor';
    let authorName =
      typeof req.body?.visitorName === 'string' && req.body.visitorName.trim()
        ? req.body.visitorName.trim().slice(0, 80)
        : 'Campus Visitor';
    let idNumber = '';
    let username = null;

    if (portalUser) {
      const userDoc = await User.findOne({ username: portalUser.username }).lean();
      userRole = portalUser.role;
      authorName = userDoc?.displayName || portalUser.displayName || portalUser.username;
      idNumber = userDoc?.idNumber || '';
      username = portalUser.username;
    }

    const created = await Review.create({
      reviewId: `rev_${crypto.randomBytes(6).toString('hex')}`,
      rating,
      comment,
      experienceTag,
      userRole,
      authorName,
      idNumber,
      username
    });

    const stats = await computeReviewStats();
    res.status(201).json({
      review: created.toObject(),
      ...stats
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/reviews/admin/:reviewId — Admin moderation removal of a review
router.delete('/admin/:reviewId', requireRole('admin'), async (req, res) => {
  try {
    const deleted = await Review.findOneAndDelete({ reviewId: req.params.reviewId });
    if (!deleted) {
      return res.status(404).json({ error: 'Review not found.' });
    }
    const stats = await computeReviewStats();
    res.json({ deleted: deleted.reviewId, ...stats });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
