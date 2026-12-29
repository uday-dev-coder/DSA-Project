import express from 'express';
import { Location, NavigationSession, Pathway } from '../models/index.js';
import {
  checkRouteDeviation,
  findNearestWalkableEdge,
  haversineMeters
} from '../routing/dijkstra.js';
import { executeCampusRoute, executeMultiStopRoute } from '../services/routeService.js';
import { buildCrowdAdvisory } from '../services/crowdAdvisor.js';

const router = express.Router();

// POST /api/navigation/route — Calculate shortest pedestrian path (outdoor + indoor) using independent Dijkstra engine
router.post('/route', async (req, res) => {
  try {
    const {
      startLocationId,
      startCoordinates,
      startLabel,
      destinationLocationId,
      destinationNodeId,
      destinationRoomId,
      destinationFacultyId,
      allowProvisionalDemo = false,
      preferences = {},
      timeSlot = null
    } = req.body || {};

    const execution = await executeCampusRoute({
      startLocationId,
      startCoordinates,
      startLabel,
      destinationLocationId,
      destinationNodeId,
      destinationRoomId,
      destinationFacultyId,
      allowProvisionalDemo,
      preferences,
      timeSlot
    });

    if (!execution.ok) {
      return res.status(execution.status).json({
        error: execution.error,
        requiresProvisionalConfirmation: Boolean(execution.requiresProvisionalConfirmation),
        ...(execution.code ? { code: execution.code } : {}),
        ...(execution.accessibleRouteAvailable !== undefined
          ? { accessibleRouteAvailable: execution.accessibleRouteAvailable }
          : {})
      });
    }

    const { routePayload, resolvedStartName, destLabel } = execution;
    if (routePayload.destination) {
      await Location.updateOne({ locationId: routePayload.destination.locationId }, { $inc: { popularityCount: 1 } });
      await NavigationSession.create({
        sessionId: routePayload.sessionId,
        startLocationName: resolvedStartName,
        destinationLocationId: routePayload.destination.locationId,
        destinationName: destLabel,
        algorithm: 'Dijkstra',
        distanceMeters: routePayload.totalDistanceMeters,
        estimatedMinutes: routePayload.estimatedMinutes,
        accessibilityPrefs: preferences
      });
    }

    res.json(routePayload);
  } catch (err) {
    res.status(500).json({ error: `Route calculation failed: ${err.message}` });
  }
});

// POST /api/navigation/multi-route — Ordered multi-stop pedestrian Dijkstra route
router.post('/multi-route', async (req, res) => {
  try {
    const {
      startLocationId,
      startCoordinates,
      startLabel,
      stops = [],
      preferences = {},
      timeSlot = null,
      optimizeOrder = false
    } = req.body || {};

    const execution = await executeMultiStopRoute({
      startLocationId,
      startCoordinates,
      startLabel,
      stops,
      preferences,
      timeSlot,
      optimizeOrder: Boolean(optimizeOrder)
    });

    if (!execution.ok) {
      return res.status(execution.status).json({
        error: execution.error,
        failedStopIndex: execution.failedStopIndex ?? null,
        requiresProvisionalConfirmation: Boolean(execution.requiresProvisionalConfirmation),
        ...(execution.code ? { code: execution.code } : {})
      });
    }

    const { routePayload, resolvedStartName, destLabel } = execution;
    const uniqueLocIds = [...new Set((routePayload.legs || []).map((l) => l.locationId).filter(Boolean))];
    if (uniqueLocIds.length > 0) {
      await Location.updateMany({ locationId: { $in: uniqueLocIds } }, { $inc: { popularityCount: 1 } });
    }
    if (routePayload.destination) {
      await NavigationSession.create({
        sessionId: routePayload.sessionId,
        startLocationName: resolvedStartName,
        destinationLocationId: routePayload.destination.locationId,
        destinationName: destLabel,
        algorithm: routePayload.algorithm,
        distanceMeters: routePayload.totalDistanceMeters,
        estimatedMinutes: routePayload.estimatedMinutes,
        accessibilityPrefs: preferences
      });
    }

    res.json(routePayload);
  } catch (err) {
    res.status(500).json({ error: `Multi-stop route calculation failed: ${err.message}` });
  }
});

// POST /api/navigation/nearest-essential — Find the shortest walkable campus essential (Restroom, Food, ATM, Gate, Parking, Health) via Dijkstra
const ESSENTIAL_MAP = {
  restroom: ['campus_restrooms'],
  dining: ['canteen', 'cafe_coffee_day', 'hostel_mess'],
  atm_fees: ['federal_bank_atm', 'fee_counter'],
  gate: ['university_entrance', 'gate_2', 'entry_exit_west_gate', 'bus_point_2'],
  parking: ['student_2w_parking', 'main_student_parking', 'faculty_4w_parking', 'visitor_parking'],
  health: ['medical_room', 'university_entrance']
};

router.post('/nearest-essential', async (req, res) => {
  try {
    const {
      essentialType,
      startLocationId,
      startCoordinates,
      startLabel,
      preferences = {},
      timeSlot = null
    } = req.body || {};

    const candidateIds = ESSENTIAL_MAP[essentialType];
    if (!candidateIds) {
      return res.status(400).json({ error: 'Invalid essentialType requested.' });
    }

    const docs = await Location.find({ locationId: { $in: candidateIds } }).lean();
    const pendingNotes = docs
      .filter((d) => d.latitude == null || d.longitude == null)
      .map((d) => `${d.officialName} (coordinates pending on-site survey verification)`);

    const mappedDocs = docs.filter((d) => d.latitude != null && d.longitude != null);
    if (mappedDocs.length === 0) {
      return res.status(422).json({
        error: `No verified/mapped locations exist yet for "${essentialType}". Pending survey: ${pendingNotes.join(', ')}`,
        pendingNotes
      });
    }

    const evaluated = [];
    for (const loc of mappedDocs) {
      const exec = await executeCampusRoute({
        startLocationId: startCoordinates ? undefined : startLocationId || 'university_entrance',
        startCoordinates: startCoordinates || undefined,
        startLabel,
        destinationLocationId: loc.locationId,
        preferences,
        timeSlot
      });
      if (exec.ok) {
        evaluated.push({
          location: loc,
          route: exec.routePayload,
          distanceMeters: exec.routePayload.totalDistanceMeters,
          estimatedMinutes: exec.routePayload.estimatedMinutes
        });
      }
    }

    if (evaluated.length === 0) {
      return res.status(422).json({ error: 'No walkable route found to any candidate essential facility.' });
    }

    evaluated.sort((a, b) => a.distanceMeters - b.distanceMeters);
    const winner = evaluated[0];

    res.json({
      essentialType,
      winnerLocation: winner.location,
      route: winner.route,
      pendingNotes,
      candidates: evaluated.map((c) => ({
        locationId: c.location.locationId,
        officialName: c.location.officialName,
        distanceMeters: c.distanceMeters,
        estimatedMinutes: c.estimatedMinutes
      }))
    });
  } catch (err) {
    res.status(500).json({ error: `Nearest essential lookup failed: ${err.message}` });
  }
});

// POST /api/navigation/recalculate — Check route deviation & recalculate via Dijkstra
router.post('/recalculate', async (req, res) => {
  try {
    const {
      sessionId,
      currentCoordinates,
      accuracyMeters,
      activeRouteCoordinates,
      destinationLocationId,
      destinationRoomId,
      destinationFacultyId,
      destinationNodeId,
      allowProvisionalDemo = false,
      preferences = {},
      forceRecalculate = false,
      thresholdMeters = 22
    } = req.body || {};

    if (
      !currentCoordinates ||
      typeof currentCoordinates.latitude !== 'number' ||
      typeof currentCoordinates.longitude !== 'number'
    ) {
      return res.status(400).json({ error: 'currentCoordinates ({ latitude, longitude }) are required.' });
    }

    const deviation = checkRouteDeviation({
      currentPoint: [currentCoordinates.latitude, currentCoordinates.longitude],
      accuracyMeters,
      routeCoordinates: activeRouteCoordinates,
      thresholdMeters
    });

    if (!forceRecalculate && !deviation.deviated) {
      return res.json({
        recalculated: false,
        deviation
      });
    }

    const execution = await executeCampusRoute({
      startCoordinates: currentCoordinates,
      startLabel: 'Your Live GPS Position',
      destinationLocationId,
      destinationNodeId,
      destinationRoomId,
      destinationFacultyId,
      allowProvisionalDemo,
      preferences,
      timeSlot: req.body?.timeSlot || preferences?.timeSlot || null
    });

    if (!execution.ok) {
      return res.status(execution.status).json({
        recalculated: false,
        deviation,
        error: execution.error,
        requiresProvisionalConfirmation: Boolean(execution.requiresProvisionalConfirmation),
        ...(execution.code ? { code: execution.code } : {}),
        ...(execution.accessibleRouteAvailable !== undefined
          ? { accessibleRouteAvailable: execution.accessibleRouteAvailable }
          : {})
      });
    }

    const { routePayload } = execution;
    if (sessionId) {
      await NavigationSession.updateOne(
        { sessionId },
        {
          $inc: { rerouteCount: 1 },
          distanceMeters: routePayload.totalDistanceMeters,
          estimatedMinutes: routePayload.estimatedMinutes
        }
      );
      routePayload.sessionId = sessionId;
    }

    res.json({
      recalculated: true,
      deviation,
      route: routePayload
    });
  } catch (err) {
    res.status(500).json({ error: `Recalculation failed: ${err.message}` });
  }
});

// GET /api/navigation/crowd-status?timeSlot=auto — Time-based & event crowd hotspots + relocation advisories
router.get('/crowd-status', async (req, res) => {
  try {
    const timeSlot = req.query.timeSlot ? String(req.query.timeSlot) : 'auto';
    const [pathways, locations] = await Promise.all([
      Pathway.find({}).lean(),
      Location.find({}).lean()
    ]);
    const { penaltyMap: _pm, ...publicAdvisory } = buildCrowdAdvisory({
      timeSlot,
      pathways,
      locations
    });
    res.json(publicAdvisory);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/location/verify — Verify whether user GPS falls within campus walkable network
router.post('/location/verify', async (req, res) => {
  try {
    const { latitude, longitude, accuracy } = req.body || {};
    if (typeof latitude !== 'number' || typeof longitude !== 'number') {
      return res.status(400).json({ error: 'Numeric latitude and longitude are required.' });
    }

    const pathways = await Pathway.find({}).lean();
    const snap = findNearestWalkableEdge([latitude, longitude], pathways, {}, 300);

    const onCampusBounds =
      latitude >= 13.1655 && latitude <= 13.1740 && longitude >= 77.5315 && longitude <= 77.5390;

    res.json({
      latitude,
      longitude,
      accuracy: accuracy ?? null,
      poorAccuracyWarning: typeof accuracy === 'number' && accuracy > 35,
      onCampusBounds,
      withinWalkableGraph: Boolean(snap),
      snapDistanceMeters: snap ? Math.round(snap.accessDistanceMeters * 10) / 10 : null,
      snappedPoint: snap ? snap.projectedPoint : null,
      nearestPathwayId: snap ? snap.pathway.edgeId : null
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/location/nearby?lat=...&lon=... — Verified/mapped campus locations sorted by distance
router.get('/location/nearby', async (req, res) => {
  try {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return res.status(400).json({ error: 'Valid lat and lon query parameters are required.' });
    }

    const category = req.query.category ? String(req.query.category) : null;
    const filter = { latitude: { $ne: null }, longitude: { $ne: null } };
    if (category && category !== 'All') filter.category = category;

    const locations = await Location.find(filter).lean();
    const sorted = locations
      .map((loc) => ({
        ...loc,
        distanceMeters: Math.round(haversineMeters(lat, lon, loc.latitude, loc.longitude))
      }))
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, Number(req.query.limit) || 12);

    res.json({ count: sorted.length, locations: sorted });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
