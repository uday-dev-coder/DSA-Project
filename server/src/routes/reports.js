import express from 'express';
import crypto from 'crypto';
import { PathwayReport } from '../models/index.js';
import { imageUpload } from '../middleware/upload.js';
import { broadcastCampusEvent } from '../services/socketHub.js';

const router = express.Router();

// POST /api/reports/pathway — Submit blocked pathway or location issue for admin verification
router.post('/pathway', imageUpload.single('photo'), async (req, res) => {
  try {
    const {
      reportType,
      targetPathwayId,
      targetLocationId,
      latitude,
      longitude,
      description,
      reporterName,
      suggestedStatus
    } = req.body || {};

    if (!description || !String(description).trim()) {
      return res.status(400).json({ error: 'Issue description is required.' });
    }

    const report = await PathwayReport.create({
      reportId: `rep_${crypto.randomBytes(6).toString('hex')}`,
      reportType: reportType || 'Blocked Pathway',
      targetPathwayId: targetPathwayId || null,
      targetLocationId: targetLocationId || null,
      latitude: latitude != null && latitude !== '' ? Number(latitude) : null,
      longitude: longitude != null && longitude !== '' ? Number(longitude) : null,
      description: String(description).trim(),
      photoUrl: req.file ? `/uploads/user_submissions/${req.file.filename}` : '',
      reporterName: reporterName ? String(reporterName).trim() : 'Campus User',
      suggestedStatus: suggestedStatus || 'Temporarily Blocked',
      status: 'Pending'
    });

    broadcastCampusEvent('report:submitted', {
      reportId: report.reportId,
      reportType: report.reportType,
      status: report.status
    });

    res.status(201).json({
      report,
      message: 'Report submitted. An administrator will review and verify before updating live campus pathways.'
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
