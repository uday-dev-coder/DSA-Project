import express from 'express';
import { Photo, Location } from '../models/index.js';
import { optionalAuth, requireRole } from '../middleware/auth.js';
import { imageUpload } from '../middleware/upload.js';
import { broadcastCampusEvent } from '../services/socketHub.js';

const router = express.Router();

// GET /api/photos/:locationId — get approved photos for a campus building (newest first)
router.get('/:locationId', async (req, res) => {
  try {
    const photos = await Photo.find({
      locationId: req.params.locationId,
      verificationStatus: 'Approved'
    })
      .sort({ uploadDate: -1 })
      .lean();

    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const formatted = photos.map((p) => ({
      ...p,
      isRecentlyUpdated: p.isRecentlyUpdated || Date.now() - new Date(p.uploadDate).getTime() < sevenDaysMs
    }));
    res.json({ count: formatted.length, photos: formatted });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/photos/upload — verified Admin uploads auto-approve; user submissions enter moderation queue
router.post('/upload', optionalAuth, imageUpload.single('photo'), async (req, res) => {
  try {
    const { locationId, caption, uploaderOrSource } = req.body || {};
    if (!locationId || !caption) {
      return res.status(400).json({ error: 'locationId and caption are required.' });
    }
    const loc = await Location.findOne({ locationId }).lean();
    if (!loc) {
      return res.status(404).json({ error: 'Target campus location does not exist.' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Valid image file (JPEG, PNG, or WEBP <= 5MB) is required.' });
    }

    const isAdminOrSurveyor = req.user && ['admin', 'surveyor'].includes(req.user.role);
    const photo = await Photo.create({
      locationId,
      imageUrl: `/uploads/user_submissions/${req.file.filename}`,
      caption: String(caption).trim(),
      uploaderOrSource: uploaderOrSource || (isAdminOrSurveyor ? `Admin (${req.user.username})` : 'Campus User Submission'),
      license: 'Presidency Maps Verified Upload',
      verificationStatus: req.user?.role === 'admin' ? 'Approved' : 'Pending',
      isRecentlyUpdated: true,
      uploadDate: new Date(),
      lastUpdated: new Date()
    });

    if (photo.verificationStatus === 'Approved') {
      broadcastCampusEvent('photo:approved', { locationId, photo });
    }

    res.status(201).json({
      photo,
      message:
        photo.verificationStatus === 'Approved'
          ? 'Photo uploaded and published.'
          : 'Photo submitted for administrator moderation.'
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// GET /api/photos/admin/queue — list all photos for moderation (Admin only)
router.get('/admin/queue', requireRole('admin'), async (_req, res) => {
  try {
    const photos = await Photo.find({}).sort({ createdAt: -1 }).lean();
    res.json({ count: photos.length, photos });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/photos/admin/:id — approve, reject, or update caption (Admin only)
router.put('/admin/:id', requireRole('admin'), async (req, res) => {
  try {
    const photo = await Photo.findById(req.params.id);
    if (!photo) return res.status(404).json({ error: 'Photo not found.' });

    if (req.body.verificationStatus) {
      photo.verificationStatus = req.body.verificationStatus;
    }
    if (req.body.caption) {
      photo.caption = String(req.body.caption).trim();
    }
    photo.lastUpdated = new Date();
    await photo.save();

    if (photo.verificationStatus === 'Approved') {
      broadcastCampusEvent('photo:approved', { locationId: photo.locationId, photo });
    }
    res.json({ photo });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// DELETE /api/photos/admin/:id (Admin only)
router.delete('/admin/:id', requireRole('admin'), async (req, res) => {
  try {
    const deleted = await Photo.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Photo not found.' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
