import express from 'express';
import { GraphNode, Pathway } from '../models/index.js';
import { requireRole } from '../middleware/auth.js';
import { polylineLengthMeters } from '../routing/dijkstra.js';
import { broadcastCampusEvent } from '../services/socketHub.js';

const router = express.Router();

// GET /api/pathways — list all graph nodes & weighted pathways
router.get('/', async (_req, res) => {
  try {
    const [nodes, pathways] = await Promise.all([
      GraphNode.find({}).sort({ nodeId: 1 }).lean(),
      Pathway.find({}).sort({ edgeId: 1 }).lean()
    ]);
    res.json({ nodesCount: nodes.length, pathwaysCount: pathways.length, nodes, pathways });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/pathways (Admin only) — add a new campus walkway edge
router.post('/', requireRole('admin', 'surveyor'), async (req, res) => {
  try {
    const { edgeId, fromNode, toNode, geometry, distanceMeters, status, congestion, accessibility, surfaceType } =
      req.body || {};

    if (!fromNode || !toNode || !Array.isArray(geometry) || geometry.length < 2) {
      return res.status(400).json({ error: 'fromNode, toNode, and geometry (>=2 points) are required.' });
    }

    const [nodeA, nodeB] = await Promise.all([
      GraphNode.findOne({ nodeId: fromNode }).lean(),
      GraphNode.findOne({ nodeId: toNode }).lean()
    ]);
    if (!nodeA || !nodeB) {
      return res.status(400).json({ error: 'Both fromNode and toNode must exist in GraphNodes.' });
    }

    const computedMeters = Number(distanceMeters) > 0
      ? Number(distanceMeters)
      : Math.round(polylineLengthMeters(geometry) * 100) / 100;

    const created = await Pathway.create({
      edgeId: edgeId || `edge_${Date.now()}`,
      fromNode,
      toNode,
      geometry,
      distanceMeters: computedMeters,
      status: status || 'Open',
      congestion: congestion || 'Low',
      surfaceType: surfaceType || 'paved',
      accessibility: accessibility || {
        hasStairs: false,
        hasRamp: false,
        wheelchairAccessible: false,
        accessibilityVerified: false
      },
      provenance: {
        source: `Admin/Surveyor (${req.user.username})`,
        verificationStatus: req.user.role === 'admin' ? 'Verified' : 'Pending verification',
        lastVerifiedAt: new Date(),
        verificationMethod: Number(distanceMeters) > 0 ? 'Surveyed Measurement' : 'Polyline Geometry Measurement',
        measurementMethod: Number(distanceMeters) > 0 ? 'Entered Measured Distance' : 'Haversine Polyline',
        confidenceLevel: req.user.role === 'admin' ? 'High' : 'Medium'
      }
    });

    broadcastCampusEvent('pathway:updated', { action: 'created', pathway: created });
    res.status(201).json({ pathway: created });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PUT /api/pathways/:id (Admin only) — update status, congestion, geometry, or accessibility & broadcast live
router.put('/:id', requireRole('admin'), async (req, res) => {
  try {
    const pathway = await Pathway.findOne({ edgeId: req.params.id });
    if (!pathway) return res.status(404).json({ error: 'Pathway not found.' });

    const { status, congestion, geometry, distanceMeters, accessibility, surfaceType, verificationStatus } =
      req.body || {};

    if (status) pathway.status = status;
    if (congestion) pathway.congestion = congestion;
    if (surfaceType) pathway.surfaceType = surfaceType;
    if (Array.isArray(geometry) && geometry.length >= 2) {
      pathway.geometry = geometry;
      if (!distanceMeters) {
        pathway.distanceMeters = Math.round(polylineLengthMeters(geometry) * 100) / 100;
      }
    }
    if (Number(distanceMeters) > 0) pathway.distanceMeters = Number(distanceMeters);
    if (accessibility) {
      pathway.accessibility = { ...pathway.accessibility.toObject(), ...accessibility };
    }
    if (verificationStatus) {
      pathway.provenance.verificationStatus = verificationStatus;
      pathway.provenance.lastVerifiedAt = new Date();
    }

    await pathway.save();

    broadcastCampusEvent('pathway:updated', {
      action: 'updated',
      pathway,
      requiresReroute: pathway.status !== 'Open'
    });

    res.json({ pathway });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// DELETE /api/pathways/:id (Admin only)
router.delete('/:id', requireRole('admin'), async (req, res) => {
  try {
    const deleted = await Pathway.findOneAndDelete({ edgeId: req.params.id });
    if (!deleted) return res.status(404).json({ error: 'Pathway not found.' });
    broadcastCampusEvent('pathway:updated', {
      action: 'deleted',
      edgeId: req.params.id,
      requiresReroute: true
    });
    res.json({ success: true, edgeId: req.params.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
