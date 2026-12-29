import crypto from 'crypto';
import { Building, Department, Floor, GraphNode, Location, Pathway, Room, Faculty } from '../models/index.js';
import { computeAlternativeRoutes, computeDijkstraRoute } from '../routing/dijkstra.js';
import { buildCrowdAdvisory } from './crowdAdvisor.js';

export async function resolveRouteDestination({
  destinationLocationId,
  destinationDepartmentId,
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

  if (destinationDepartmentId && !destinationLocationId && !destinationRoomId && !destinationFacultyId) {
    const dept = await Department.findOne({ departmentId: destinationDepartmentId }).lean();
    if (!dept) {
      return { status: 404, error: 'Department not found.' };
    }
    destinationLocationId = dept.buildingLocationId;
    resolvedLabel = `${dept.shortName ? `${dept.shortName} Dept` : dept.name}`;
  }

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

/**
 * Resolve source/destination and run multi-level Dijkstra routing.
 * Shared across REST navigation routes and the Campus Chatbot.
 */
export async function executeCampusRoute({
  startLocationId,
  startNodeId,
  startCoordinates,
  startLabel,
  destinationLocationId,
  destinationDepartmentId,
  destinationNodeId,
  destinationRoomId,
  destinationFacultyId,
  allowProvisionalDemo = false,
  preferences = {},
  timeSlot = null
}) {
  const resolved = await resolveRouteDestination({
    destinationLocationId,
    destinationDepartmentId,
    destinationNodeId,
    destinationRoomId,
    destinationFacultyId,
    allowProvisionalDemo
  });
  if (resolved.error) {
    return {
      ok: false,
      status: resolved.status,
      error: resolved.error,
      requiresProvisionalConfirmation: Boolean(resolved.requiresProvisionalConfirmation),
      targetFaculty: resolved.targetFaculty || null
    };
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

  const [nodesList, pathways, allLocations] = await Promise.all([
    GraphNode.find({}).lean(),
    Pathway.find({}).lean(),
    Location.find({}).lean()
  ]);

  const effectiveTimeSlot = timeSlot || preferences?.timeSlot || 'auto';
  const advisory = buildCrowdAdvisory({
    timeSlot: effectiveTimeSlot,
    pathways,
    locations: allLocations
  });

  let sourceArg;
  let resolvedStartName = startLabel || 'Current GPS Location';
  if (startNodeId) {
    resolvedStartName = startLabel || startNodeId;
    sourceArg = { nodeId: startNodeId, label: resolvedStartName };
  } else if (startLocationId) {
    const startLoc = await Location.findOne({ locationId: startLocationId }).lean();
    if (!startLoc) {
      return { ok: false, status: 404, error: 'Starting campus location not found.' };
    }
    if (startLoc.latitude == null || startLoc.longitude == null) {
      return {
        ok: false,
        status: 422,
        error: `Starting location "${startLoc.officialName}" has unverified coordinates.`
      };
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
    return {
      ok: false,
      status: 400,
      error: 'Provide either startLocationId or startCoordinates ({ latitude, longitude }).'
    };
  }

  const { primary: result, routes: routeOptions } = computeAlternativeRoutes({
    nodesList,
    pathways,
    source: sourceArg,
    destination: destArg,
    preferences,
    crowdPenalties: advisory.penaltyMap,
    maxAlternatives: 3
  });

  if (!result.ok) {
    return { ok: false, status: 422, ...result };
  }

  // Compare with unpenalized baseline when crowd relocation is enabled
  let crowdRelocation = {
    enabled: Boolean(preferences.avoidCrowds),
    relocated: false,
    avoidedCrowdedEdges: [],
    detourMeters: 0,
    baselineDistanceMeters: result.totalDistanceMeters
  };

  if (preferences.avoidCrowds && advisory.penaltyMap.size > 0) {
    const { primary: baseline } = computeAlternativeRoutes({
      nodesList,
      pathways,
      source: sourceArg,
      destination: destArg,
      preferences: { ...preferences, avoidCrowds: false },
      crowdPenalties: advisory.penaltyMap,
      maxAlternatives: 1
    });
    if (baseline.ok) {
      const relocatedEdgeSet = new Set((result.congestionWarnings || []).map((w) => w.edgeId));
      const avoidedCrowdedEdges = (baseline.congestionWarnings || []).filter(
        (w) => !relocatedEdgeSet.has(w.edgeId)
      );
      const relocated =
        avoidedCrowdedEdges.length > 0 ||
        JSON.stringify(baseline.coordinates) !== JSON.stringify(result.coordinates);
      crowdRelocation = {
        enabled: true,
        relocated,
        avoidedCrowdedEdges,
        detourMeters: Math.max(
          0,
          Math.round((result.totalDistanceMeters - baseline.totalDistanceMeters) * 10) / 10
        ),
        baselineDistanceMeters: baseline.totalDistanceMeters
      };
    }
  }

  return {
    ok: true,
    status: 200,
    resolvedStartName,
    destLabel: destArg.label,
    routePayload: {
      sessionId: `nav_${crypto.randomBytes(8).toString('hex')}`,
      destination: destLocation,
      targetRoom,
      targetFloor,
      targetFaculty,
      nearestVerticalAccess,
      isProvisionalRoute,
      provisionalWarning,
      crowdContext: {
        timeSlot: advisory.timeSlot,
        label: advisory.label,
        windowText: advisory.windowText,
        clockTimeIst: advisory.clockTimeIst,
        provenanceNote: advisory.provenanceNote,
        crowdedAreas: advisory.crowdedAreas
      },
      crowdRelocation,
      alternativeRoutes: routeOptions,
      ...result
    }
  };
}

/**
 * Generate all permutations of [0..n-1] for exact TSP optimization (n <= 5 -> max 120 perms).
 */
function buildPermutations(n) {
  const results = [];
  const used = new Array(n).fill(false);
  const cur = [];
  const backtrack = () => {
    if (cur.length === n) {
      results.push([...cur]);
      return;
    }
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      used[i] = true;
      cur.push(i);
      backtrack();
      cur.pop();
      used[i] = false;
    }
  };
  backtrack();
  return results;
}

/**
 * Multi-stop shortest path: supports manual order or automatic TSP route optimization over Dijkstra distances.
 */
export async function executeMultiStopRoute({
  startLocationId,
  startCoordinates,
  startLabel,
  stops = [],
  preferences = {},
  timeSlot = null,
  optimizeOrder = false
}) {
  if (!Array.isArray(stops) || stops.length === 0) {
    return { ok: false, status: 400, error: 'Provide at least 1 stop in stops[].' };
  }
  if (stops.length > 5) {
    return { ok: false, status: 400, error: 'Multi-stop navigation supports up to 5 stops per trip.' };
  }

  let effectiveStops = [...stops];
  let optimizedOrderApplied = false;
  let savedMeters = 0;

  if (optimizeOrder && effectiveStops.length >= 2) {
    // Resolve start + each stop once, compute pairwise Dijkstra weights, pick globally shortest order
    const [nodesList, pathways, allLocations] = await Promise.all([
      GraphNode.find({}).lean(),
      Pathway.find({}).lean(),
      Location.find({}).lean()
    ]);
    const advisory = buildCrowdAdvisory({
      timeSlot: timeSlot || preferences?.timeSlot || 'auto',
      pathways,
      locations: allLocations
    });

    let originArg = null;
    if (startLocationId) {
      const sLoc = allLocations.find((l) => l.locationId === startLocationId);
      if (sLoc && sLoc.latitude != null && sLoc.longitude != null) {
        originArg = sLoc.entranceCoordinates?.graphNodeId
          ? { nodeId: sLoc.entranceCoordinates.graphNodeId, label: sLoc.officialName }
          : { latitude: sLoc.latitude, longitude: sLoc.longitude, label: sLoc.officialName };
      }
    } else if (startCoordinates?.latitude != null && startCoordinates?.longitude != null) {
      originArg = {
        latitude: startCoordinates.latitude,
        longitude: startCoordinates.longitude,
        label: startLabel || 'Start'
      };
    }

    const resolvedStops = [];
    let allResolved = Boolean(originArg);
    for (const st of effectiveStops) {
      const res = await resolveRouteDestination({
        destinationLocationId: st.destinationLocationId,
        destinationDepartmentId: st.destinationDepartmentId,
        destinationNodeId: st.destinationNodeId,
        destinationRoomId: st.destinationRoomId,
        destinationFacultyId: st.destinationFacultyId,
        allowProvisionalDemo: Boolean(st.allowProvisionalDemo)
      });
      if (res.error) {
        allResolved = false;
        break;
      }
      resolvedStops.push({ stop: st, resolved: res });
    }

    if (allResolved) {
      const n = resolvedStops.length;
      const fromStart = new Array(n).fill(Infinity);
      const pairDist = Array.from({ length: n }, () => new Array(n).fill(Infinity));

      for (let j = 0; j < n; j++) {
        const dRes = computeDijkstraRoute({
          nodesList,
          pathways,
          source: originArg,
          destination: resolvedStops[j].resolved.destArg,
          preferences,
          crowdPenalties: advisory.penaltyMap
        });
        if (dRes.ok) fromStart[j] = dRes.totalDistanceMeters;
      }

      for (let i = 0; i < n; i++) {
        const rI = resolvedStops[i].resolved;
        const srcI =
          rI.destArg?.nodeId
            ? { nodeId: rI.destArg.nodeId, label: rI.destArg.label }
            : rI.destLocation?.entranceCoordinates?.graphNodeId
              ? { nodeId: rI.destLocation.entranceCoordinates.graphNodeId, label: rI.destLocation.officialName }
              : rI.destArg;
        for (let j = 0; j < n; j++) {
          if (i === j) continue;
          const dRes = computeDijkstraRoute({
            nodesList,
            pathways,
            source: srcI,
            destination: resolvedStops[j].resolved.destArg,
            preferences,
            crowdPenalties: advisory.penaltyMap
          });
          if (dRes.ok) pairDist[i][j] = dRes.totalDistanceMeters;
        }
      }

      const evalPerm = (perm) => {
        let sum = fromStart[perm[0]];
        for (let k = 0; k < perm.length - 1; k++) {
          sum += pairDist[perm[k]][perm[k + 1]];
        }
        return sum;
      };

      const identityPerm = Array.from({ length: n }, (_, i) => i);
      const originalDist = evalPerm(identityPerm);
      let bestPerm = identityPerm;
      let bestDist = originalDist;

      for (const perm of buildPermutations(n)) {
        const d = evalPerm(perm);
        if (d < bestDist) {
          bestDist = d;
          bestPerm = perm;
        }
      }

      if (Number.isFinite(bestDist) && bestDist <= originalDist) {
        effectiveStops = bestPerm.map((idx) => stops[idx]);
        optimizedOrderApplied = true;
        if (Number.isFinite(originalDist)) {
          savedMeters = Math.max(0, Math.round(originalDist - bestDist));
        }
      }
    }
  }

  const legs = [];
  const stopsMeta = [];
  const mergedCoordinates = [];
  const mergedOutdoorCoordinates = [];
  const mergedInstructions = [];
  const mergedFloorTransitions = [];
  const mergedCongestionWarnings = [];
  const seenWarningEdges = new Set();

  let totalDistanceMeters = 0;
  let estimatedMinutes = 0;
  let segmentCount = 0;
  let isMultiLevel = false;
  let isProvisionalRoute = false;
  const provisionalWarnings = [];

  let curStartLocationId = startLocationId;
  let curStartNodeId = null;
  let curStartCoordinates = startCoordinates;
  let curStartLabel = startLabel;
  let lastPayload = null;
  let firstStartSnapMeters = 0;

  for (let i = 0; i < effectiveStops.length; i++) {
    const stop = effectiveStops[i] || {};
    const legExec = await executeCampusRoute({
      startLocationId: curStartLocationId,
      startNodeId: curStartNodeId,
      startCoordinates: curStartCoordinates,
      startLabel: curStartLabel,
      destinationLocationId: stop.destinationLocationId,
      destinationDepartmentId: stop.destinationDepartmentId,
      destinationNodeId: stop.destinationNodeId,
      destinationRoomId: stop.destinationRoomId,
      destinationFacultyId: stop.destinationFacultyId,
      allowProvisionalDemo: Boolean(stop.allowProvisionalDemo),
      preferences,
      timeSlot
    });

    if (!legExec.ok) {
      return {
        ...legExec,
        failedStopIndex: i,
        error: `Stop ${i + 1}: ${legExec.error}`
      };
    }

    const rp = legExec.routePayload;
    lastPayload = rp;
    if (i === 0) {
      firstStartSnapMeters = rp.startSnapDistanceMeters || 0;
    }

    totalDistanceMeters += rp.totalDistanceMeters || 0;
    estimatedMinutes += rp.estimatedMinutes || 0;
    segmentCount += rp.segmentCount || 0;
    if (rp.isMultiLevel) isMultiLevel = true;
    if (rp.isProvisionalRoute) {
      isProvisionalRoute = true;
      if (rp.provisionalWarning) provisionalWarnings.push(rp.provisionalWarning);
    }

    for (const pt of rp.coordinates || []) {
      const last = mergedCoordinates[mergedCoordinates.length - 1];
      if (!last || last[0] !== pt[0] || last[1] !== pt[1]) {
        mergedCoordinates.push(pt);
      }
    }
    for (const pt of rp.outdoorCoordinates || []) {
      const last = mergedOutdoorCoordinates[mergedOutdoorCoordinates.length - 1];
      if (!last || last[0] !== pt[0] || last[1] !== pt[1]) {
        mergedOutdoorCoordinates.push(pt);
      }
    }
    for (const tr of rp.floorTransitions || []) {
      mergedFloorTransitions.push(tr);
    }
    for (const cw of rp.congestionWarnings || []) {
      if (!seenWarningEdges.has(cw.edgeId)) {
        seenWarningEdges.add(cw.edgeId);
        mergedCongestionWarnings.push(cw);
      }
    }

    const stopTag = effectiveStops.length > 1 ? `[Stop ${i + 1}/${effectiveStops.length}: ${legExec.destLabel}] ` : '';
    for (const step of rp.instructions || []) {
      mergedInstructions.push({
        ...step,
        stepIndex: mergedInstructions.length,
        legIndex: i,
        instruction: `${stopTag}${step.instruction}`
      });
    }

    const endCoord =
      rp.destination?.latitude != null && rp.destination?.longitude != null
        ? [rp.destination.latitude, rp.destination.longitude]
        : rp.outdoorCoordinates?.[rp.outdoorCoordinates.length - 1] ||
          rp.coordinates?.[rp.coordinates.length - 1] ||
          null;

    stopsMeta.push({
      stopNumber: i + 1,
      label: legExec.destLabel,
      locationId: rp.destination?.locationId || null,
      departmentId: stop.destinationDepartmentId || null,
      roomId: stop.destinationRoomId || null,
      latitude: endCoord?.[0] ?? null,
      longitude: endCoord?.[1] ?? null,
      fromPreviousMeters: rp.totalDistanceMeters,
      estimatedMinutes: rp.estimatedMinutes,
      isMultiLevel: Boolean(rp.isMultiLevel)
    });

    legs.push({
      legIndex: i,
      fromName: legExec.resolvedStartName,
      toName: legExec.destLabel,
      locationId: rp.destination?.locationId || null,
      distanceMeters: rp.totalDistanceMeters,
      estimatedMinutes: rp.estimatedMinutes,
      segmentCount: rp.segmentCount,
      isMultiLevel: Boolean(rp.isMultiLevel)
    });

    // Advance origin for next leg
    curStartLocationId = null;
    curStartCoordinates = null;
    const endNode =
      rp.orderedNodes?.[rp.orderedNodes.length - 1]?.nodeId ||
      rp.targetRoom?.graphNodeId ||
      rp.destination?.entranceCoordinates?.graphNodeId;
    if (endNode) {
      curStartNodeId = endNode;
      curStartLabel = legExec.destLabel;
    } else if (rp.destination?.locationId) {
      curStartNodeId = null;
      curStartLocationId = rp.destination.locationId;
      curStartLabel = legExec.destLabel;
    }
  }

  const roundedDist = Math.round(totalDistanceMeters * 10) / 10;
  return {
    ok: true,
    status: 200,
    resolvedStartName: legs[0]?.fromName || 'Origin',
    destLabel: legs.map((l) => l.toName).join(' → '),
    routePayload: {
      sessionId: `mnav_${crypto.randomBytes(8).toString('hex')}`,
      ok: true,
      algorithm: effectiveStops.length > 1 ? 'Dijkstra (Multi-Stop)' : 'Dijkstra',
      isMultiStop: effectiveStops.length > 1,
      stopCount: effectiveStops.length,
      optimizedOrderApplied,
      savedMeters,
      stopsMeta,
      legs,
      destination: lastPayload?.destination || null,
      targetRoom: lastPayload?.targetRoom || null,
      targetFloor: lastPayload?.targetFloor || null,
      targetFaculty: lastPayload?.targetFaculty || null,
      targetBuildingId: lastPayload?.targetBuildingId || null,
      targetFloorId: lastPayload?.targetFloorId || null,
      nearestVerticalAccess: lastPayload?.nearestVerticalAccess || [],
      isMultiLevel,
      isProvisionalRoute,
      provisionalWarning: provisionalWarnings.join(' | '),
      floorTransitions: mergedFloorTransitions,
      crowdContext: lastPayload?.crowdContext || null,
      crowdRelocation: lastPayload?.crowdRelocation || { enabled: Boolean(preferences.avoidCrowds), relocated: false, avoidedCrowdedEdges: [], detourMeters: 0 },
      congestionWarnings: mergedCongestionWarnings,
      alternativeRoutes: effectiveStops.length === 1 ? lastPayload?.alternativeRoutes || [] : [],
      coordinates: mergedCoordinates,
      outdoorCoordinates: mergedOutdoorCoordinates,
      instructions: mergedInstructions,
      totalDistanceMeters: roundedDist,
      estimatedMinutes: Math.max(1, estimatedMinutes),
      segmentCount,
      startSnapDistanceMeters: firstStartSnapMeters
    }
  };
}
