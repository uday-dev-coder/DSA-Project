import express from 'express';
import crypto from 'crypto';
import { LocationSharingSession } from '../models/index.js';

const router = express.Router();

// POST /api/sharing/create — Explicit opt-in temporary location sharing session
router.post('/create', async (req, res) => {
  try {
    const { ownerName, durationMinutes = 30 } = req.body || {};
    const clampedMinutes = Math.min(120, Math.max(5, Number(durationMinutes) || 30));
    const shareId = crypto.randomBytes(12).toString('hex');
    const expiresAt = new Date(Date.now() + clampedMinutes * 60 * 1000);

    const session = await LocationSharingSession.create({
      shareId,
      ownerName: ownerName ? String(ownerName).trim().slice(0, 60) : 'Campus Navigator',
      active: true,
      expiresAt
    });

    res.status(201).json({
      shareId: session.shareId,
      ownerName: session.ownerName,
      expiresAt: session.expiresAt
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// GET /api/sharing/:shareId — Check session validity without leaking public list
router.get('/:shareId', async (req, res) => {
  try {
    const session = await LocationSharingSession.findOne({
      shareId: req.params.shareId,
      active: true,
      expiresAt: { $gt: new Date() }
    }).lean();

    if (!session) {
      return res.status(404).json({ error: 'Sharing session not found or expired.' });
    }

    res.json({
      shareId: session.shareId,
      ownerName: session.ownerName,
      active: session.active,
      lastLatitude: session.lastLatitude,
      lastLongitude: session.lastLongitude,
      lastAccuracy: session.lastAccuracy,
      lastUpdated: session.lastUpdated,
      expiresAt: session.expiresAt
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/sharing/:shareId/stop — Immediately terminate sharing session
router.post('/:shareId/stop', async (req, res) => {
  try {
    await LocationSharingSession.updateOne(
      { shareId: req.params.shareId },
      { active: false, lastLatitude: null, lastLongitude: null }
    );
    res.json({ success: true, shareId: req.params.shareId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
