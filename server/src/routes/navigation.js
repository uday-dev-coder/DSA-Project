import express from 'express';
import crypto from 'crypto';
import { Building, Faculty, Floor, GraphNode, Location, NavigationSession, Pathway, Room } from '../models/index.js';
import {
  checkRouteDeviation,
  computeDijkstraRoute,
  findNearestWalkableEdge,
  haversineMeters
} from '../routing/dijkstra.js';

const router = express.Router();

async function resolveRouteDestination({
  destinationLocationId,
  destinationNodeId,
  destinationRoomId,
  destinationFacultyId,
  allowProvisionalDemo = false
}) {
  let destLocation = null;
  let targetRoom = null;
  let targetFaculty = null;
  let targetFloor = null;
  let resolvedNodeId = destinationNodeId || null;
  let resolvedLabel = destinationNodeId || null;
  let isProvisionalRoute = false;
  let provisionalWarning = '';

  if (destinationFacultyId) {
    targetFaculty = await Faculty.findOne({ facultyId: destinationFacultyId }).lean();
    if (!targetFaculty) {
      return { status: 404, error: 'Faculty member not found.' };
    }

    const isVerified = targetFaculty.verificationStatus === 'Verified';
    const isProvisional =
      targetFaculty.verificationStatus === 'Provisional' || Boolean(targetFaculty.isProvisional);

    if (!isVerified && !isProvisional) {
      return {
        status: 422,
        error: `Cabin location for ${targetFaculty.name} is not yet verified and has no provisional assignment.`
      };
    }

    if (isProvisional && !allowProvisionalDemo) {
      return {
        status: 422,
        requiresProvisionalConfirmation: true,
        error: `PROVISIONAL — NOT VERIFIED: ${targetFaculty.name}'s cabin (${targetFaculty.cabinNumber}) is a provisional demo assignment. Confirm demo navigation to proceed.`
      };
    }

    const floorDoc = targetFaculty.floorId
      ? await Floor.findOne({ floorId: targetFaculty.floorId }).lean()
      : null;
    const roomDoc = targetFaculty.roomId
      ? await Room.findOne({ roomId: targetFaculty.roomId }).lean()
      : null;
    const candidateNodeId = targetFaculty.graphNodeId || roomDoc?.graphNodeId || null;
    const nodeDoc = candidateNodeId
      ? await GraphNode.findOne({ nodeId: candidateNodeId }).lean()
      : null;

    if (!floorDoc || !roomDoc || !nodeDoc) {
      return {
        status: 422,
        error: `Cannot draw route to ${targetFaculty.name}: no valid floor plan and connected Dijkstra graph node exist for this cabin.`
      };
    }

    targetRoom = roomDoc;
    targetFloor = floorDoc;
    resolvedNodeId = nodeDoc.nodeId;
    destinationRoomId = roomDoc.roomId;

    if (isProvisional) {
      isProvisionalRoute = true;
      provisionalWarning = `PROVISIONAL — NOT VERIFIED: Routing to ${targetFaculty.demoZoneName || 'Demo Faculty-Room Zone'} (${targetFaculty.cabinNumber}) for demonstration only.`;
    }
  }

  if (destinationRoomId && !targetRoom) {
    targetRoom = await Room.findOne({ roomId: destinationRoomId }).lean();
    if (!targetRoom) {
      return { status: 404, error: 'Target classroom, office, or cabin not found.' };
    }
    targetFloor = await Floor.findOne({ floorId: targetRoom.floorId }).lean();
    if (!targetFloor || !targetRoom.graphNodeId) {
      return {
        status: 422,
        error: 'Cannot draw route: room lacks a valid floor plan or connected Dijkstra graph node.'
      };
    }
    resolvedNodeId = targetRoom.graphNodeId;
  }

  if (targetRoom) {
    const bld = await Building.findOne({ buildingId: targetRoom.buildingId }).lean();
    destLocation = await Location.findOne({ locationId: bld?.locationId || targetRoom.buildingId }).lean();
    resolvedLabel = targetFaculty
      ? `${targetFaculty.name} (${targetFaculty.cabinNumber}, ${bld?.officialName || ''})`
      : `${targetRoom.roomNumber ? targetRoom.roomNumber + ' — ' : ''}${targetRoom.name} (${bld?.officialName || ''})`;
  }

  if (!destLocation && destinationLocationId) {
    destLocation = await Location.findOne({ locationId: destinationLocationId }).lean();
    if (!destLocation) {
      return { status: 404, error: 'Destination location not found.' };
    }
    if (!resolvedLabel) resolvedLabel = destLocation.officialName;
  }

  if (
    !resolvedNodeId &&
    destLocation &&
    (destLocation.latitude == null || destLocation.longitude == null) &&
    !destLocation.entranceCoordinates?.graphNodeId
  ) {
    return {
      status: 422,
      error: `"${destLocation.officialName}" coordinates are currently pending on-site survey verification.`
    };
  }

  let destArg;
  if (resolvedNodeId) {
    destArg = { nodeId: resolvedNodeId, label: resolvedLabel || destLocation?.officialName || resolvedNodeId };
  } else if (destLocation?.entranceCoordinates?.graphNodeId) {
    destArg = {
      nodeId: destLocation.entranceCoordinates.graphNodeId,
      label: resolvedLabel || destLocation.officialName
    };
  } else if (destLocation?.latitude != null && destLocation?.longitude != null) {
    destArg = {
      latitude: destLocation.latitude,
      longitude: destLocation.longitude,
      label: resolvedLabel || destLocation.officialName
    };
  } else {
    return { status: 400, error: 'Valid destinationLocationId, destinationRoomId, destinationFacultyId, or destinationNodeId is required.' };
  }

  let nearestVerticalAccess = [];
  if (targetRoom?.floorId) {
    const accessRooms = await Room.find({
      floorId: targetRoom.floorId,
      roomType: { $in: ['staircase', 'elevator', 'emergency_exit'] }
    }).lean();
    nearestVerticalAccess = accessRooms.map((ar) => ({
      roomId: ar.roomId,
      name: ar.name,
      roomType: ar.roomType,
      floorId: ar.floorId
    }));
  }

  return {
    destArg,
    destLocation,
    targetRoom,
    targetFaculty,
    targetFloor,
    nearestVerticalAccess,
    isProvisionalRoute,
    provisionalWarning
  };
}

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
      preferences = {}
    } = req.body || {};

    const resolved = await resolveRouteDestination({
      destinationLocationId,
      destinationNodeId,
      destinationRoomId,
      destinationFacultyId,
      allowProvisionalDemo
    });
    if (resolved.error) {
      return res.status(resolved.status).json({
        error: resolved.error,
        requiresProvisionalConfirmation: Boolean(resolved.requiresProvisionalConfirmation)
      });
    }

    const {
      destArg,
      destLocation,
      targetRoom,
      targetFaculty,
      targetFloor,
      nearestVerticalAccess,
      isProvisionalRoute,
      provisionalWarning
    } = resolved;

    const [nodesList, pathways] = await Promise.all([
      GraphNode.find({}).lean(),
      Pathway.find({}).lean()
    ]);

    let sourceArg;
    let resolvedStartName = startLabel || 'Current GPS Location';
    if (startLocationId) {
      const startLoc = await Location.findOne({ locationId: startLocationId }).lean();
      if (!startLoc) {
        return res.status(404).json({ error: 'Starting campus location not found.' });
      }
      if (startLoc.latitude == null || startLoc.longitude == null) {
        return res.status(422).json({
          error: `Starting location "${startLoc.officialName}" has unverified coordinates.`
        });
      }
      resolvedStartName = startLoc.officialName;
      sourceArg = startLoc.entranceCoordinates?.graphNodeId
        ? { nodeId: startLoc.entranceCoordinates.graphNodeId, label: startLoc.officialName }
        : { latitude: startLoc.latitude, longitude: startLoc.longitude, label: startLoc.officialName };
    } else if (
      startCoordinates &&
      typeof startCoordinates.latitude === 'number' &&
      typeof startCoordinates.longitude === 'number'
    ) {
      sourceArg = {
        latitude: startCoordinates.latitude,
        longitude: startCoordinates.longitude,
        label: startLabel || 'Your GPS Location'
      };
    } else {
      return res.status(400).json({
        error: 'Provide either startLocationId or startCoordinates ({ latitude, longitude }).'
      });
    }

    const result = computeDijkstraRoute({
      nodesList,
      pathways,
      source: sourceArg,
      destination: destArg,
      preferences
    });

    if (!result.ok) {
      return res.status(422).json(result);
    }

    const sessionId = `nav_${crypto.randomBytes(8).toString('hex')}`;
    if (destLocation) {
      await Location.updateOne({ locationId: destLocation.locationId }, { $inc: { popularityCount: 1 } });
      await NavigationSession.create({
        sessionId,
        startLocationName: resolvedStartName,
        destinationLocationId: destLocation.locationId,
        destinationName: destArg.label,
        algorithm: 'Dijkstra',
        distanceMeters: result.totalDistanceMeters,
        estimatedMinutes: result.estimatedMinutes,
        accessibilityPrefs: preferences
      });
    }

    res.json({
      sessionId,
      destination: destLocation,
      targetRoom,
      targetFloor,
      targetFaculty,
      nearestVerticalAccess,
      isProvisionalRoute,
      provisionalWarning,
      ...result
    });
  } catch (err) {
    res.status(500).json({ error: `Route calculation failed: ${err.message}` });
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

    const resolved = await resolveRouteDestination({
      destinationLocationId,
      destinationNodeId,
      destinationRoomId,
      destinationFacultyId,
      allowProvisionalDemo
    });
    if (resolved.error) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const [nodesList, pathways] = await Promise.all([
      GraphNode.find({}).lean(),
      Pathway.find({}).lean()
    ]);

    const routeResult = computeDijkstraRoute({
      nodesList,
      pathways,
      source: {
        latitude: currentCoordinates.latitude,
        longitude: currentCoordinates.longitude,
        label: 'Your Live GPS Position'
      },
      destination: resolved.destArg,
      preferences
    });

    if (!routeResult.ok) {
      return res.status(422).json({ recalculated: false, deviation, ...routeResult });
    }

    if (sessionId) {
      await NavigationSession.updateOne(
        { sessionId },
        {
          $inc: { rerouteCount: 1 },
          distanceMeters: routeResult.totalDistanceMeters,
          estimatedMinutes: routeResult.estimatedMinutes
        }
      );
    }

    res.json({
      recalculated: true,
      deviation,
      route: routeResult
    });
  } catch (err) {
    res.status(500).json({ error: `Recalculation failed: ${err.message}` });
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
