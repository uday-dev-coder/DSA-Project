import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import {
  CampusSurveyRecord,
  Department,
  GraphNode,
  Location,
  NavigationSession,
  Pathway,
  PathwayReport,
  Photo,
  Review,
  User
} from '../models/index.js';
import { requireRole, signAuthToken } from '../middleware/auth.js';
import { imageUpload } from '../middleware/upload.js';
import { polylineLengthMeters } from '../routing/dijkstra.js';
import { exportAsCSV, exportAsGeoJSON, generateDataQualityReport } from '../services/dataQuality.js';
import { syncFromOpenStreetMap } from '../services/osmSync.js';
import { broadcastCampusEvent } from '../services/socketHub.js';

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please wait a few minutes.' }
});

// POST /api/admin/login
router.post('/login', loginLimiter, async (req, res) => {
  try {
    const { username = 'admin', password, credential } = req.body || {};
    const rawInput = password || credential;
    if (!rawInput || typeof rawInput !== 'string') {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const user = await User.findOne({ username: String(username).trim() });
    if (!user || !['admin', 'surveyor'].includes(user.role)) {
      return res.status(401).json({ error: 'Invalid admin or surveyor credentials.' });
    }

    const valid = await bcrypt.compare(rawInput, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid admin or surveyor credentials.' });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const isProd = process.env.NODE_ENV === 'production';
    const token = signAuthToken(user);
    res.cookie('pm_token', token, {
      httpOnly: true,
      sameSite: isProd ? 'none' : 'lax',
      secure: isProd,
      maxAge: 4 * 60 * 60 * 1000
    });

    res.json({
      token,
      user: {
        username: user.username,
        role: user.role,
        displayName: user.displayName
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/logout
router.post('/logout', (_req, res) => {
  const isProd = process.env.NODE_ENV === 'production';
  res.clearCookie('pm_token', {
    httpOnly: true,
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd
  });
  res.json({ success: true });
});

// GET /api/admin/me
router.get('/me', requireRole('admin', 'surveyor'), (req, res) => {
  res.json({ user: req.user });
});

// GET /api/admin/dashboard — Analytics + Data Quality Report
router.get('/dashboard', requireRole('admin', 'surveyor'), async (_req, res) => {
  try {
    const [
      popularDestinations,
      topSearched,
      recentSessions,
      totalSessions,
      totalReports,
      pendingReports,
      dataQuality,
      allReviews,
      rerouteAgg
    ] = await Promise.all([
      Location.find({ popularityCount: { $gt: 0 } })
        .sort({ popularityCount: -1 })
        .limit(8)
        .select('locationId officialName category popularityCount')
        .lean(),
      Location.find({ searchCount: { $gt: 0 } })
        .sort({ searchCount: -1 })
        .limit(8)
        .select('locationId officialName category searchCount')
        .lean(),
      NavigationSession.find({}).sort({ createdAt: -1 }).limit(10).lean(),
      NavigationSession.countDocuments(),
      PathwayReport.countDocuments(),
      PathwayReport.countDocuments({ status: 'Pending' }),
      generateDataQualityReport(),
      Review.find({}).sort({ createdAt: -1 }).limit(25).lean(),
      NavigationSession.aggregate([
        {
          $group: {
            _id: null,
            totalReroutes: { $sum: { $ifNull: ['$rerouteCount', 0] } },
            avgDistanceMeters: { $avg: '$distanceMeters' }
          }
        }
      ])
    ]);

    const revTotal = allReviews.length;
    const revSum = allReviews.reduce((acc, r) => acc + Number(r.rating || 0), 0);
    const reviewSummary = {
      recentCount: revTotal,
      averageRating: revTotal > 0 ? Math.round((revSum / revTotal) * 10) / 10 : 0,
      recentReviews: allReviews
    };

    res.json({
      analytics: {
        totalNavigationSessions: totalSessions,
        totalReroutes: rerouteAgg[0]?.totalReroutes || 0,
        avgRouteDistanceMeters: rerouteAgg[0]?.avgDistanceMeters ? Math.round(rerouteAgg[0].avgDistanceMeters) : 0,
        totalReports,
        pendingReports,
        popularDestinations,
        topSearched,
        recentSessions
      },
      reviewSummary,
      dataQuality
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/reports — list all user-submitted reports
router.get('/reports', requireRole('admin', 'surveyor'), async (_req, res) => {
  try {
    const reports = await PathwayReport.find({}).sort({ createdAt: -1 }).lean();
    res.json({ count: reports.length, reports });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/admin/reports/:id — approve/reject/resolve report (if approved pathway closure, updates graph + broadcasts!)
router.put('/reports/:id', requireRole('admin'), async (req, res) => {
  try {
    const report = await PathwayReport.findOne({ reportId: req.params.id });
    if (!report) return res.status(404).json({ error: 'Report not found.' });

    const { status, adminNotes, applyPathwayStatus } = req.body || {};
    if (status) report.status = status;
    if (adminNotes !== undefined) report.adminNotes = String(adminNotes);
    report.reviewedBy = req.user.username;
    report.reviewedAt = new Date();
    await report.save();

    let updatedPathway = null;
    if (status === 'Approved' && report.targetPathwayId) {
      const nextEdgeStatus = applyPathwayStatus || report.suggestedStatus || 'Temporarily Blocked';
      updatedPathway = await Pathway.findOneAndUpdate(
        { edgeId: report.targetPathwayId },
        { status: nextEdgeStatus },
        { new: true }
      ).lean();

      if (updatedPathway) {
        broadcastCampusEvent('pathway:updated', {
          action: 'report_approved',
          pathway: updatedPathway,
          requiresReroute: nextEdgeStatus !== 'Open'
        });
      }
    }

    res.json({ report, updatedPathway });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// GET /api/admin/export?format=geojson|csv
router.get('/export', requireRole('admin', 'surveyor'), async (req, res) => {
  try {
    const format = String(req.query.format || 'geojson').toLowerCase();
    const [nodes, pathways, locations] = await Promise.all([
      GraphNode.find({}).lean(),
      Pathway.find({}).lean(),
      Location.find({}).lean()
    ]);

    if (format === 'csv') {
      const csv = exportAsCSV(nodes, pathways);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="presidency_campus_graph.csv"');
      return res.send(csv);
    }

    const geojson = exportAsGeoJSON(nodes, pathways, locations);
    res.setHeader('Content-Type', 'application/geo+json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="presidency_campus_graph.geojson"');
    return res.json(geojson);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/sync/osm — Controlled OSM sync (never overwrites verified records)
router.post('/sync/osm', requireRole('admin'), async (_req, res) => {
  try {
    const summary = await syncFromOpenStreetMap();
    res.json(summary);
  } catch (err) {
    res.status(502).json({ error: `Controlled OSM synchronization failed: ${err.message}` });
  }
});

// --- CAMPUS SURVEY TOOL ENDPOINTS (supports /api/admin/survey/records and /api/survey/records) ---
router.get(['/survey/records', '/records'], requireRole('admin', 'surveyor'), async (_req, res) => {
  try {
    const records = await CampusSurveyRecord.find({}).sort({ createdAt: -1 }).lean();
    res.json({ count: records.length, records });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post(
  ['/survey/records', '/records'],
  requireRole('admin', 'surveyor'),
  imageUpload.single('photo'),
  async (req, res) => {
    try {
      const {
        recordType,
        targetId,
        name,
        capturedLatitude,
        capturedLongitude,
        gpsAccuracyMeters,
        measuredDistanceMeters,
        geometry,
        measurementMethod,
        notes
      } = req.body || {};

      if (!recordType || !name) {
        return res.status(400).json({ error: 'recordType and name are required.' });
      }

      let parsedGeom = [];
      if (typeof geometry === 'string' && geometry.trim()) {
        parsedGeom = JSON.parse(geometry);
      } else if (Array.isArray(geometry)) {
        parsedGeom = geometry;
      }

      const computedDist =
        measuredDistanceMeters != null && measuredDistanceMeters !== ''
          ? Number(measuredDistanceMeters)
          : parsedGeom.length >= 2
            ? Math.round(polylineLengthMeters(parsedGeom) * 100) / 100
            : null;

      const record = await CampusSurveyRecord.create({
        surveyId: `srv_${crypto.randomBytes(6).toString('hex')}`,
        surveyorName: req.user.displayName || req.user.username,
        recordType,
        targetId: targetId || '',
        name: String(name).trim(),
        capturedLatitude: capturedLatitude != null && capturedLatitude !== '' ? Number(capturedLatitude) : null,
        capturedLongitude: capturedLongitude != null && capturedLongitude !== '' ? Number(capturedLongitude) : null,
        gpsAccuracyMeters: gpsAccuracyMeters != null && gpsAccuracyMeters !== '' ? Number(gpsAccuracyMeters) : null,
        measuredDistanceMeters: computedDist,
        geometry: parsedGeom,
        measurementMethod: measurementMethod || 'Walked GPS Track',
        photoUrl: req.file ? `/uploads/user_submissions/${req.file.filename}` : '',
        notes: notes || '',
        status: 'Submitted',
        capturedAt: new Date()
      });

      res.status(201).json({ record });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }
);

// PUT /api/admin/survey/records/:id/approve — Admin approves field survey and updates campus DB
router.put('/survey/records/:id/approve', requireRole('admin'), async (req, res) => {
  try {
    const rec = await CampusSurveyRecord.findOne({ surveyId: req.params.id });
    if (!rec) return res.status(404).json({ error: 'Survey record not found.' });

    rec.status = 'Approved';
    await rec.save();

    if (rec.recordType === 'Location' && rec.targetId && rec.capturedLatitude != null && rec.capturedLongitude != null) {
      // Find nearest graph node for entrance routing
      const nodes = await GraphNode.find({}).lean();
      let nearestNodeId = null;
      let bestDist = Infinity;
      for (const n of nodes) {
        const d = polylineLengthMeters([
          [rec.capturedLatitude, rec.capturedLongitude],
          [n.latitude, n.longitude]
        ]);
        if (d < bestDist) {
          bestDist = d;
          nearestNodeId = n.nodeId;
        }
      }

      const loc = await Location.findOne({ locationId: rec.targetId });
      if (loc) {
        loc.latitude = rec.capturedLatitude;
        loc.longitude = rec.capturedLongitude;
        loc.markerCoordinates = { latitude: rec.capturedLatitude, longitude: rec.capturedLongitude };
        if (nearestNodeId) {
          const gn = nodes.find((n) => n.nodeId === nearestNodeId);
          loc.entranceCoordinates = {
            latitude: gn.latitude,
            longitude: gn.longitude,
            graphNodeId: nearestNodeId
          };
        }
        loc.provenance = {
          source: `On-Site Survey (${rec.surveyorName})`,
          verificationStatus: 'Verified',
          lastVerifiedAt: new Date(),
          verificationMethod: `${rec.measurementMethod} (±${rec.gpsAccuracyMeters ?? '?'}m)`,
          confidenceLevel: rec.gpsAccuracyMeters && rec.gpsAccuracyMeters <= 15 ? 'High' : 'Medium',
          conflictNote: ''
        };
        await loc.save();
        broadcastCampusEvent('location:updated', { action: 'survey_verified', location: loc });
      }

      if (rec.photoUrl) {
        await Photo.create({
          locationId: rec.targetId,
          imageUrl: rec.photoUrl,
          caption: `${rec.name} (Field Survey Capture)`,
          uploaderOrSource: `Field Survey (${rec.surveyorName})`,
          verificationStatus: 'Approved',
          isRecentlyUpdated: true
        });
      }
    }

    res.json({ record: rec, message: 'Survey record approved and applied to verified campus database.' });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// GET /api/admin/departments — list all campus departments
router.get('/departments', requireRole('admin', 'surveyor'), async (_req, res) => {
  try {
    const departments = await Department.find({}).sort({ name: 1 }).lean();
    res.json({ count: departments.length, departments });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/departments — add new department
router.post('/departments', requireRole('admin'), async (req, res) => {
  try {
    const { departmentId, name, shortName, schoolName, buildingLocationId, floor, roomInfo, aliases } = req.body || {};
    if (!name || !schoolName || !buildingLocationId) {
      return res.status(400).json({ error: 'name, schoolName, and buildingLocationId are required.' });
    }
    const cleanId =
      (departmentId && String(departmentId).trim()) ||
      `dept_${String(shortName || name).toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
    const created = await Department.create({
      departmentId: cleanId,
      name: String(name).trim(),
      shortName: String(shortName || '').trim(),
      schoolName: String(schoolName).trim(),
      buildingLocationId: String(buildingLocationId).trim(),
      floor: floor || 'Pending verification',
      roomInfo: roomInfo || '',
      aliases: Array.isArray(aliases)
        ? aliases
        : typeof aliases === 'string'
          ? aliases.split(',').map((s) => s.trim()).filter(Boolean)
          : [],
      provenance: {
        source: `Admin (${req.user.username})`,
        verificationStatus: 'Verified',
        lastVerifiedAt: new Date(),
        verificationMethod: 'Admin Dashboard Entry'
      }
    });
    broadcastCampusEvent('location:updated', { action: 'department_created', department: created });
    res.status(201).json({ department: created });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PUT /api/admin/departments/:id — edit department
router.put('/departments/:id', requireRole('admin'), async (req, res) => {
  try {
    const dept = await Department.findOne({ departmentId: req.params.id });
    if (!dept) return res.status(404).json({ error: 'Department not found.' });
    const fields = ['name', 'shortName', 'schoolName', 'buildingLocationId', 'floor', 'roomInfo'];
    for (const f of fields) {
      if (req.body?.[f] !== undefined) dept[f] = req.body[f];
    }
    if (req.body?.aliases !== undefined) {
      dept.aliases = Array.isArray(req.body.aliases)
        ? req.body.aliases
        : String(req.body.aliases).split(',').map((s) => s.trim()).filter(Boolean);
    }
    dept.provenance.lastVerifiedAt = new Date();
    await dept.save();
    broadcastCampusEvent('location:updated', { action: 'department_updated', department: dept });
    res.json({ department: dept });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// DELETE /api/admin/departments/:id — delete department
router.delete('/departments/:id', requireRole('admin'), async (req, res) => {
  try {
    const deleted = await Department.findOneAndDelete({ departmentId: req.params.id });
    if (!deleted) return res.status(404).json({ error: 'Department not found.' });
    broadcastCampusEvent('location:updated', { action: 'department_deleted', departmentId: req.params.id });
    res.json({ success: true, departmentId: req.params.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
