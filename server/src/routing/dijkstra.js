/**
 * Multi-Level Outdoor + Indoor Dijkstra Shortest-Path Routing Engine for Presidency Maps.
 * Implements a Binary Min-Heap + Adjacency List across outdoor pedestrian walkways,
 * building entrances, indoor floor corridors, staircases, elevators, and rooms/cabins.
 */

export const WALKING_SPEED_METERS_PER_SECOND = 1.3333; // ~80 m/min (4.8 km/h)
export const DEFAULT_MAX_GPS_ACCESS_METERS = 300;
export const DEFAULT_DEVIATION_THRESHOLD_METERS = 22;

export class BinaryMinHeap {
  constructor() {
    this.heap = [];
  }

  get size() {
    return this.heap.length;
  }

  isEmpty() {
    return this.heap.length === 0;
  }

  push(item) {
    this.heap.push(item);
    this.#bubbleUp(this.heap.length - 1);
  }

  pop() {
    if (this.heap.length === 0) return null;
    const min = this.heap[0];
    const end = this.heap.pop();
    if (this.heap.length > 0) {
      this.heap[0] = end;
      this.#sinkDown(0);
    }
    return min;
  }

  #bubbleUp(idx) {
    const element = this.heap[idx];
    while (idx > 0) {
      const parentIdx = Math.floor((idx - 1) / 2);
      const parent = this.heap[parentIdx];
      if (element.priority >= parent.priority) break;
      this.heap[parentIdx] = element;
      this.heap[idx] = parent;
      idx = parentIdx;
    }
  }

  #sinkDown(idx) {
    const length = this.heap.length;
    const element = this.heap[idx];
    while (true) {
      const leftIdx = 2 * idx + 1;
      const rightIdx = 2 * idx + 2;
      let swapIdx = null;

      if (leftIdx < length && this.heap[leftIdx].priority < element.priority) {
        swapIdx = leftIdx;
      }
      if (
        rightIdx < length &&
        this.heap[rightIdx].priority <
          (swapIdx === null ? element.priority : this.heap[swapIdx].priority)
      ) {
        swapIdx = rightIdx;
      }
      if (swapIdx === null) break;
      this.heap[idx] = this.heap[swapIdx];
      this.heap[swapIdx] = element;
      idx = swapIdx;
    }
  }
}

export function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const p1 = toRad(lat1);
  const p2 = toRad(lat2);
  const dp = toRad(lat2 - lat1);
  const dl = toRad(lon2 - lon1);
  const a =
    Math.sin(dp / 2) ** 2 +
    Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  const c = 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a))));
  return R * c;
}

export function polylineLengthMeters(coords) {
  let total = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    total += haversineMeters(
      coords[i][0],
      coords[i][1],
      coords[i + 1][0],
      coords[i + 1][1]
    );
  }
  return total;
}

export function projectPointToSegment(point, segStart, segEnd) {
  const [pLat, pLon] = point;
  const latScale = 110574;
  const lonScale = 111320 * Math.cos((pLat * Math.PI) / 180);

  const sx = (segStart[1] - pLon) * lonScale;
  const sy = (segStart[0] - pLat) * latScale;
  const ex = (segEnd[1] - pLon) * lonScale;
  const ey = (segEnd[0] - pLat) * latScale;

  const dx = ex - sx;
  const dy = ey - sy;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : -(sx * dx + sy * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));

  const projected = [
    segStart[0] + (segEnd[0] - segStart[0]) * t,
    segStart[1] + (segEnd[1] - segStart[1]) * t
  ];
  const distanceMeters = haversineMeters(pLat, pLon, projected[0], projected[1]);
  return { point: projected, distanceMeters, fraction: t };
}

function pointAtDistance(coords, targetDist) {
  let walked = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];
    const segLen = haversineMeters(a[0], a[1], b[0], b[1]);
    if (walked + segLen >= targetDist) {
      const frac = segLen === 0 ? 0 : (targetDist - walked) / segLen;
      return [a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac];
    }
    walked += segLen;
  }
  return coords[coords.length - 1];
}

export function slicePolyline(coords, startDist, endDist) {
  if (startDist > endDist) {
    return slicePolyline(coords, endDist, startDist).reverse();
  }
  const result = [pointAtDistance(coords, startDist)];
  let walked = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const segLen = haversineMeters(
      coords[i][0],
      coords[i][1],
      coords[i + 1][0],
      coords[i + 1][1]
    );
    walked += segLen;
    if (walked > startDist && walked < endDist) {
      result.push(coords[i + 1]);
    }
  }
  result.push(pointAtDistance(coords, endDist));
  return result;
}

export function isOutdoorPathway(pathway) {
  if (pathway.floorId) return false;
  const edgeType = pathway.edgeType || 'outdoor_path';
  return edgeType === 'outdoor_path' || edgeType === 'accessible_ramp';
}

export function isPathwayEligible(pathway, preferences = {}) {
  const blockedStatuses = new Set([
    'Closed',
    'Under Maintenance',
    'Temporarily Blocked'
  ]);
  if (blockedStatuses.has(pathway.status)) return false;

  const avoidRestricted = preferences.avoidRestricted !== false;
  if (
    avoidRestricted &&
    (pathway.status === 'Restricted' || pathway.edgeType === 'restricted_passage')
  ) {
    return false;
  }

  const isStairEdge =
    pathway.edgeType === 'staircase' || Boolean(pathway.accessibility?.hasStairs);
  if (preferences.avoidStairs && isStairEdge) {
    return false;
  }

  if (preferences.wheelchairOnly) {
    if (
      isStairEdge ||
      !pathway.accessibility?.accessibilityVerified ||
      !pathway.accessibility?.wheelchairAccessible
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Project outdoor GPS coordinate onto the nearest eligible OUTDOOR walkable edge.
 * Never snaps outdoor GPS onto indoor corridors or upper floors.
 */
export function findNearestWalkableEdge(
  gpsPoint,
  pathways,
  preferences = {},
  maxAccessMeters = DEFAULT_MAX_GPS_ACCESS_METERS
) {
  let best = null;
  for (const pw of pathways) {
    if (!isOutdoorPathway(pw)) continue;
    if (!isPathwayEligible(pw, preferences)) continue;
    const coords = pw.geometry;
    if (!coords || coords.length < 2) continue;

    let walked = 0;
    for (let i = 0; i < coords.length - 1; i++) {
      const proj = projectPointToSegment(gpsPoint, coords[i], coords[i + 1]);
      const offsetAlongEdge =
        walked +
        haversineMeters(
          coords[i][0],
          coords[i][1],
          proj.point[0],
          proj.point[1]
        );
      if (!best || proj.distanceMeters < best.accessDistanceMeters) {
        best = {
          pathway: pw,
          projectedPoint: proj.point,
          offsetMeters: offsetAlongEdge,
          accessDistanceMeters: proj.distanceMeters
        };
      }
      walked += haversineMeters(
        coords[i][0],
        coords[i][1],
        coords[i + 1][0],
        coords[i + 1][1]
      );
    }
  }

  if (!best || best.accessDistanceMeters > maxAccessMeters) {
    return null;
  }
  return best;
}

export function bearingDegrees(start, end) {
  const toRad = (d) => (d * Math.PI) / 180;
  const toDeg = (r) => (r * 180) / Math.PI;
  const lat1 = toRad(start[0]);
  const lon1 = toRad(start[1]);
  const lat2 = toRad(end[0]);
  const lon2 = toRad(end[1]);
  const dLon = lon2 - lon1;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function compassDirection(bearing) {
  const dirs = [
    'north',
    'northeast',
    'east',
    'southeast',
    'south',
    'southwest',
    'west',
    'northwest'
  ];
  return dirs[Math.round(bearing / 45) % 8];
}

export function turnAction(prevBearing, nextBearing) {
  const diff = ((nextBearing - prevBearing + 540) % 360) - 180;
  if (Math.abs(diff) < 25) return 'Continue straight';
  if (Math.abs(diff) > 150) return 'Turn around';
  if (diff >= 25 && diff < 60) return 'Keep right';
  if (diff <= -25 && diff > -60) return 'Keep left';
  return diff > 0 ? 'Turn right' : 'Turn left';
}

function generateOutdoorLegInstructions(routeCoords, orderedNodes, startLabel, arrivalLabel) {
  if (!routeCoords || routeCoords.length < 2) {
    return [];
  }

  const segments = [];
  for (let i = 0; i < routeCoords.length - 1; i++) {
    const d = haversineMeters(
      routeCoords[i][0],
      routeCoords[i][1],
      routeCoords[i + 1][0],
      routeCoords[i + 1][1]
    );
    if (d > 0.5) {
      segments.push({
        start: routeCoords[i],
        end: routeCoords[i + 1],
        distance: d,
        bearing: bearingDegrees(routeCoords[i], routeCoords[i + 1])
      });
    }
  }
  if (segments.length === 0) return [];

  const turns = [];
  let prevBearing = segments[0].bearing;
  for (let i = 1; i < segments.length; i++) {
    const nextBearing = segments[i].bearing;
    const diff = ((nextBearing - prevBearing + 540) % 360) - 180;
    if (Math.abs(diff) >= 25) {
      turns.push({
        segIdx: i,
        action: turnAction(prevBearing, nextBearing),
        coord: segments[i].start
      });
    }
    prevBearing = nextBearing;
  }

  const findNearestNamedNode = (coord) => {
    let best = null;
    for (const n of orderedNodes) {
      if (!n.name || n.nodeId.startsWith('__virtual')) continue;
      const d = haversineMeters(coord[0], coord[1], n.latitude, n.longitude);
      if (d <= 20 && (!best || d < best.d)) {
        best = { name: n.name, d };
      }
    }
    return best ? best.name : null;
  };

  const instructions = [];
  const firstEnd = turns.length > 0 ? turns[0].segIdx : segments.length;
  const firstDist = Math.max(
    1,
    Math.round(segments.slice(0, firstEnd).reduce((acc, s) => acc + s.distance, 0))
  );
  const initialDir = compassDirection(segments[0].bearing);
  const firstTarget =
    turns.length > 0 ? findNearestNamedNode(turns[0].coord) : arrivalLabel;

  instructions.push({
    stepIndex: 0,
    phase: 'outdoor',
    maneuver: 'depart',
    instruction: firstTarget
      ? `Start from ${startLabel}. Head ${initialDir} towards ${firstTarget} (${firstDist} m).`
      : `Start from ${startLabel}. Walk ${initialDir} for ${firstDist} m.`,
    distanceMeters: firstDist,
    coordinate: segments[0].start
  });

  for (let t = 0; t < turns.length; t++) {
    const turn = turns[t];
    const nextIdx = t + 1 < turns.length ? turns[t + 1].segIdx : segments.length;
    const legDist = Math.max(
      1,
      Math.round(segments.slice(turn.segIdx, nextIdx).reduce((acc, s) => acc + s.distance, 0))
    );
    const junctionName = findNearestNamedNode(turn.coord);
    const nextTarget =
      t + 1 < turns.length ? findNearestNamedNode(turns[t + 1].coord) : arrivalLabel;
    const maneuver = turn.action.toLowerCase().includes('right')
      ? 'turn-right'
      : turn.action.toLowerCase().includes('left')
        ? 'turn-left'
        : 'straight';

    instructions.push({
      stepIndex: instructions.length,
      phase: 'outdoor',
      maneuver,
      instruction: `${turn.action}${junctionName ? ` at ${junctionName}` : ''} and continue${nextTarget ? ` towards ${nextTarget}` : ''} (${legDist} m).`,
      distanceMeters: legDist,
      coordinate: turn.coord
    });
  }

  return instructions;
}

export function generateMultiLevelInstructions({
  outdoorCoords,
  orderedNodes,
  edgeLegs,
  startLabel,
  destinationLabel
}) {
  const indoorStartIdx = edgeLegs.findIndex((leg) => Boolean(leg.buildingId || leg.floorId));
  const hasIndoor = indoorStartIdx !== -1;

  const outdoorArrivalLabel = hasIndoor
    ? orderedNodes[indoorStartIdx]?.name || 'Building Entrance'
    : destinationLabel;

  const instructions = generateOutdoorLegInstructions(
    outdoorCoords,
    orderedNodes.filter((n) => n.levelType !== 'indoor'),
    startLabel,
    outdoorArrivalLabel
  );

  if (hasIndoor) {
    for (let i = indoorStartIdx; i < edgeLegs.length; i++) {
      const leg = edgeLegs[i];
      const fromN = orderedNodes[i];
      const toN = orderedNodes[i + 1];
      const dist = Math.max(1, Math.round(leg.weight));
      let maneuver = 'straight';
      let text = '';

      if (i === indoorStartIdx) {
        maneuver = 'enter';
        text = `Enter ${toN?.name || destinationLabel} (${dist} m).`;
      } else if (leg.edgeType === 'staircase') {
        maneuver = 'stairs';
        const targetFloor = toN?.floorNumber != null ? `Floor ${toN.floorNumber}` : 'next floor';
        text = `Take the staircase from ${fromN?.name} to ${toN?.name} (${targetFloor}, ${dist} m).`;
      } else if (leg.edgeType === 'elevator') {
        maneuver = 'elevator';
        const targetFloor = toN?.floorNumber != null ? `Floor ${toN.floorNumber}` : 'target floor';
        text = `Take the elevator to ${toN?.name} (${targetFloor}).`;
      } else if (leg.edgeType === 'room_entrance') {
        maneuver = 'arrive';
        text = `Proceed through doorway to ${toN?.name} (${dist} m).`;
      } else {
        text = `Walk along indoor corridor towards ${toN?.name} (${dist} m).`;
      }

      instructions.push({
        stepIndex: instructions.length,
        phase: 'indoor',
        buildingId: leg.buildingId || toN?.buildingId || null,
        floorId: toN?.floorId || leg.floorId || null,
        maneuver,
        instruction: text,
        distanceMeters: dist,
        coordinate: [toN.latitude, toN.longitude]
      });
    }
  }

  instructions.push({
    stepIndex: instructions.length,
    phase: hasIndoor ? 'indoor' : 'outdoor',
    maneuver: 'arrive',
    instruction: `${destinationLabel} is ahead. You have arrived.`,
    distanceMeters: 0,
    coordinate: outdoorCoords[outdoorCoords.length - 1] || null
  });

  return instructions.map((step, idx) => ({ ...step, stepIndex: idx }));
}

/**
 * Compute shortest multi-level (Outdoor + Indoor) pedestrian route using Dijkstra.
 */
export function computeDijkstraRoute({
  nodesList,
  pathways,
  source,
  destination,
  preferences = {},
  maxAccessMeters = DEFAULT_MAX_GPS_ACCESS_METERS,
  crowdPenalties = null
}) {
  const nodesMap = new Map();
  for (const n of nodesList) {
    nodesMap.set(n.nodeId, {
      nodeId: n.nodeId,
      name: n.name,
      type: n.type,
      levelType: n.levelType || (n.floorId ? 'indoor' : 'outdoor'),
      buildingId: n.buildingId || null,
      floorId: n.floorId || null,
      floorNumber: n.floorNumber ?? null,
      latitude: n.latitude,
      longitude: n.longitude,
      indoorX: n.indoorX ?? null,
      indoorY: n.indoorY ?? null
    });
  }

  // Validate destination node
  let destNodeId = destination?.nodeId || null;
  if (!destNodeId && destination?.latitude != null && destination?.longitude != null) {
    const snap = findNearestWalkableEdge(
      [destination.latitude, destination.longitude],
      pathways,
      preferences,
      maxAccessMeters
    );
    if (!snap) {
      return {
        ok: false,
        code: 'DESTINATION_UNREACHABLE',
        error:
          'Selected destination is outside the verified campus walking network or blocked by current accessibility/closure filters.'
      };
    }
    destNodeId = '__virtual_dest__';
    nodesMap.set(destNodeId, {
      nodeId: destNodeId,
      name: destination.label || 'Destination',
      type: 'virtual',
      levelType: 'outdoor',
      buildingId: null,
      floorId: null,
      floorNumber: null,
      latitude: snap.projectedPoint[0],
      longitude: snap.projectedPoint[1],
      indoorX: null,
      indoorY: null,
      _snap: snap
    });
  }

  if (!destNodeId || !nodesMap.has(destNodeId)) {
    return {
      ok: false,
      code: 'INVALID_DESTINATION',
      error: 'Invalid or unmapped destination node.'
    };
  }

  // Resolve source
  let sourceNodeId = source?.nodeId || null;
  let startSnapDistanceMeters = 0;

  if (!sourceNodeId) {
    if (
      typeof source?.latitude !== 'number' ||
      typeof source?.longitude !== 'number' ||
      !Number.isFinite(source.latitude) ||
      !Number.isFinite(source.longitude)
    ) {
      return {
        ok: false,
        code: 'INVALID_SOURCE',
        error: 'A valid starting node or GPS coordinates are required.'
      };
    }

    const sourceSnap = findNearestWalkableEdge(
      [source.latitude, source.longitude],
      pathways,
      preferences,
      maxAccessMeters
    );

    if (!sourceSnap) {
      return {
        ok: false,
        code: 'OUT_OF_CAMPUS_GRAPH',
        error:
          'Your GPS position is outside the verified Presidency University walking network (or all nearby pathways are restricted/closed). Please select a campus entrance such as University Main Entrance.'
      };
    }

    startSnapDistanceMeters = Math.round(sourceSnap.accessDistanceMeters * 10) / 10;
    sourceNodeId = '__virtual_source__';
    nodesMap.set(sourceNodeId, {
      nodeId: sourceNodeId,
      name: source.label || 'Current GPS Position',
      type: 'virtual',
      levelType: 'outdoor',
      buildingId: null,
      floorId: null,
      floorNumber: null,
      latitude: sourceSnap.projectedPoint[0],
      longitude: sourceSnap.projectedPoint[1],
      indoorX: null,
      indoorY: null,
      _snap: sourceSnap
    });
  } else if (!nodesMap.has(sourceNodeId)) {
    return {
      ok: false,
      code: 'INVALID_SOURCE',
      error: `Unknown starting graph node: ${sourceNodeId}`
    };
  }

  const srcNode = nodesMap.get(sourceNodeId);
  const dstNode = nodesMap.get(destNodeId);
  if (
    sourceNodeId === destNodeId ||
    (srcNode.floorId === dstNode.floorId &&
      haversineMeters(srcNode.latitude, srcNode.longitude, dstNode.latitude, dstNode.longitude) < 1.5 &&
      srcNode.levelType === 'outdoor')
  ) {
    return {
      ok: true,
      algorithm: 'Dijkstra',
      orderedNodes: [dstNode],
      coordinates: [[dstNode.latitude, dstNode.longitude]],
      outdoorCoordinates: [[dstNode.latitude, dstNode.longitude]],
      indoorSegments: [],
      floorTransitions: [],
      totalDistanceMeters: 0,
      segmentCount: 0,
      estimatedDurationSeconds: 0,
      estimatedMinutes: 0,
      startSnapDistanceMeters,
      congestionWarnings: [],
      instructions: [
        {
          stepIndex: 0,
          phase: dstNode.levelType,
          maneuver: 'arrive',
          instruction: `You are already at ${destination.label || dstNode.name}.`,
          distanceMeters: 0,
          coordinate: [dstNode.latitude, dstNode.longitude]
        }
      ]
    };
  }

  // Build weighted adjacency list
  const adjacency = new Map();
  for (const id of nodesMap.keys()) {
    adjacency.set(id, []);
  }

  const snapsByEdge = new Map();
  for (const vId of ['__virtual_source__', '__virtual_dest__']) {
    const vNode = nodesMap.get(vId);
    if (vNode?._snap) {
      const eId = vNode._snap.pathway.edgeId;
      if (!snapsByEdge.has(eId)) snapsByEdge.set(eId, []);
      snapsByEdge.get(eId).push({
        nodeId: vId,
        offset: vNode._snap.offsetMeters
      });
    }
  }

  const addArc = (u, v, geometry, meta, explicitWeight = null) => {
    const w = explicitWeight != null ? explicitWeight : Math.max(0.1, polylineLengthMeters(geometry));
    adjacency.get(u).push({
      to: v,
      weight: w,
      geometry,
      ...meta
    });
    adjacency.get(v).push({
      to: u,
      weight: w,
      geometry: [...geometry].reverse(),
      indoorGeometry: meta.indoorGeometry ? [...meta.indoorGeometry].reverse() : [],
      ...meta
    });
  };

  for (const pw of pathways) {
    if (!isPathwayEligible(pw, preferences)) continue;
    if (!nodesMap.has(pw.fromNode) || !nodesMap.has(pw.toNode)) continue;

    const meta = {
      edgeId: pw.edgeId,
      edgeType: pw.edgeType || 'outdoor_path',
      buildingId: pw.buildingId || null,
      floorId: pw.floorId || null,
      indoorGeometry: pw.indoorGeometry || [],
      congestion: pw.congestion || 'Low',
      hasRamp: Boolean(pw.accessibility?.hasRamp),
      hasStairs: Boolean(pw.accessibility?.hasStairs || pw.edgeType === 'staircase'),
      wheelchairAccessible: Boolean(pw.accessibility?.wheelchairAccessible),
      accessibilityVerified: Boolean(pw.accessibility?.accessibilityVerified)
    };

    const edgeSnaps = snapsByEdge.get(pw.edgeId);
    if (!edgeSnaps || edgeSnaps.length === 0) {
      // Preserve explicit measured distance on indoor/vertical edges when provided
      const explicitWeight = pw.floorId || pw.buildingId ? pw.distanceMeters : null;
      addArc(pw.fromNode, pw.toNode, pw.geometry, meta, explicitWeight);
    } else {
      const totalLen = polylineLengthMeters(pw.geometry);
      const sorted = [...edgeSnaps].sort((a, b) => a.offset - b.offset);
      const splitPoints = [
        { nodeId: pw.fromNode, offset: 0 },
        ...sorted,
        { nodeId: pw.toNode, offset: totalLen }
      ];
      for (let i = 0; i < splitPoints.length - 1; i++) {
        const a = splitPoints[i];
        const b = splitPoints[i + 1];
        if (a.nodeId === b.nodeId) continue;
        const subGeom = slicePolyline(pw.geometry, a.offset, b.offset);
        addArc(a.nodeId, b.nodeId, subGeom, meta);
      }
    }
  }

  // Dijkstra's Algorithm with BinaryMinHeap
  const distances = new Map();
  const predecessors = new Map();
  const visited = new Set();

  for (const nodeId of nodesMap.keys()) {
    distances.set(nodeId, Infinity);
  }
  distances.set(sourceNodeId, 0);

  const pq = new BinaryMinHeap();
  pq.push({ nodeId: sourceNodeId, priority: 0 });

  while (!pq.isEmpty()) {
    const { nodeId: current, priority: currentDist } = pq.pop();
    if (visited.has(current)) continue;
    visited.add(current);

    if (currentDist > distances.get(current)) continue;
    if (current === destNodeId) break;

    const neighbors = adjacency.get(current) || [];
    for (const edge of neighbors) {
      if (visited.has(edge.to)) continue;
      let effectiveWeight =
        preferences.preferRamps && (edge.hasRamp || edge.edgeType === 'elevator')
          ? edge.weight * 0.9
          : edge.weight;
      if (preferences.avoidCrowds && crowdPenalties) {
        const penalty = crowdPenalties.get(edge.edgeId);
        if (penalty?.factor > 1) {
          effectiveWeight *= penalty.factor;
        }
      }
      const candidateDist = currentDist + effectiveWeight;
      if (candidateDist < distances.get(edge.to)) {
        distances.set(edge.to, candidateDist);
        predecessors.set(edge.to, { prevNodeId: current, edge });
        pq.push({ nodeId: edge.to, priority: candidateDist });
      }
    }
  }

  if (!Number.isFinite(distances.get(destNodeId))) {
    const msg = preferences.wheelchairOnly || preferences.avoidStairs
      ? 'No verified step-free / wheelchair-accessible route connects these locations (some corridors or vertical transitions may still be pending accessibility verification).'
      : 'No open pedestrian route connects the starting point to the destination (some pathways or staircases may be closed or under maintenance).';
    return {
      ok: false,
      code: 'DISCONNECTED_DESTINATION',
      accessibleRouteAvailable: false,
      error: msg
    };
  }

  // Reconstruct shortest path
  const orderedNodes = [];
  const edgeLegs = [];
  let cursor = destNodeId;
  while (cursor !== sourceNodeId) {
    orderedNodes.push(nodesMap.get(cursor));
    const step = predecessors.get(cursor);
    if (!step) {
      return {
        ok: false,
        code: 'RECONSTRUCTION_ERROR',
        error: 'Failed to reconstruct shortest path.'
      };
    }
    edgeLegs.push(step.edge);
    cursor = step.prevNodeId;
  }
  orderedNodes.push(nodesMap.get(sourceNodeId));
  orderedNodes.reverse();
  edgeLegs.reverse();

  // Separate outdoor map polyline vs indoor SVG floor segments
  const outdoorCoordinates = [];
  const indoorSegments = [];
  const floorTransitions = [];
  let totalDistanceMeters = 0;
  const congestionWarnings = [];

  for (let i = 0; i < edgeLegs.length; i++) {
    const leg = edgeLegs[i];
    const fromN = orderedNodes[i];
    const toN = orderedNodes[i + 1];
    totalDistanceMeters += leg.weight;

    const penalty = crowdPenalties?.get(leg.edgeId);
    if (leg.congestion === 'High' || leg.congestion === 'Moderate' || penalty) {
      congestionWarnings.push({
        edgeId: leg.edgeId,
        congestion: penalty?.level || leg.congestion,
        reason: penalty?.reason || `Live ${leg.congestion} congestion`,
        source: penalty?.source || 'Live DB'
      });
    }

    if (!leg.floorId && (!leg.edgeType || leg.edgeType === 'outdoor_path' || leg.edgeType === 'accessible_ramp')) {
      for (const pt of leg.geometry) {
        const last = outdoorCoordinates[outdoorCoordinates.length - 1];
        if (!last || last[0] !== pt[0] || last[1] !== pt[1]) {
          outdoorCoordinates.push(pt);
        }
      }
    } else {
      // Indoor or building entry leg
      if (i === 0 || (!edgeLegs[i - 1].buildingId && leg.buildingId)) {
        // Ensure outdoor line reaches the building door node cleanly
        const doorPt = [fromN.latitude, fromN.longitude];
        const last = outdoorCoordinates[outdoorCoordinates.length - 1];
        if (!last || last[0] !== doorPt[0] || last[1] !== doorPt[1]) {
          outdoorCoordinates.push(doorPt);
        }
      }

      if (leg.edgeType === 'staircase' || leg.edgeType === 'elevator') {
        floorTransitions.push({
          type: leg.edgeType,
          fromFloorId: fromN.floorId,
          toFloorId: toN.floorId,
          fromName: fromN.name,
          toName: toN.name,
          buildingId: leg.buildingId
        });
      }

      // Collect SVG indoor polyline points per floor
      const fId = toN.floorId || leg.floorId;
      const bId = toN.buildingId || leg.buildingId;
      if (fId && fromN.indoorX != null && toN.indoorX != null && fromN.floorId === toN.floorId) {
        const pts =
          leg.indoorGeometry && leg.indoorGeometry.length >= 2
            ? leg.indoorGeometry
            : [
                [fromN.indoorX, fromN.indoorY],
                [toN.indoorX, toN.indoorY]
              ];
        let group = indoorSegments.find((g) => g.buildingId === bId && g.floorId === fId);
        if (!group) {
          group = { buildingId: bId, floorId: fId, points: [], nodeIds: [] };
          indoorSegments.push(group);
        }
        for (const p of pts) {
          const lastP = group.points[group.points.length - 1];
          if (!lastP || lastP[0] !== p[0] || lastP[1] !== p[1]) {
            group.points.push(p);
          }
        }
        if (!group.nodeIds.includes(fromN.nodeId)) group.nodeIds.push(fromN.nodeId);
        if (!group.nodeIds.includes(toN.nodeId)) group.nodeIds.push(toN.nodeId);
      } else if (toN.floorId && toN.indoorX != null) {
        let group = indoorSegments.find((g) => g.buildingId === bId && g.floorId === toN.floorId);
        if (!group) {
          group = { buildingId: bId, floorId: toN.floorId, points: [[toN.indoorX, toN.indoorY]], nodeIds: [toN.nodeId] };
          indoorSegments.push(group);
        }
      }
    }
  }

  // Fallback if route is purely indoor
  const coordinates =
    outdoorCoordinates.length >= 2
      ? outdoorCoordinates
      : [[orderedNodes[0].latitude, orderedNodes[0].longitude]];

  const roundedDist = Math.round(totalDistanceMeters);
  const estimatedDurationSeconds = Math.max(
    1,
    Math.round(totalDistanceMeters / WALKING_SPEED_METERS_PER_SECOND)
  );
  const estimatedMinutes = Math.max(1, Math.ceil(estimatedDurationSeconds / 60));

  const startLabel = source.label || srcNode.name || 'Starting Point';
  const destinationLabel = destination.label || dstNode.name || 'Destination';

  const instructions = generateMultiLevelInstructions({
    outdoorCoords: coordinates,
    orderedNodes,
    edgeLegs,
    startLabel,
    destinationLabel
  });

  return {
    ok: true,
    algorithm: 'Dijkstra',
    isMultiLevel: indoorSegments.length > 0 || floorTransitions.length > 0,
    orderedNodes: orderedNodes.map(({ _snap, ...rest }) => rest),
    coordinates,
    outdoorCoordinates: coordinates,
    indoorSegments,
    floorTransitions,
    targetBuildingId: dstNode.buildingId || null,
    targetFloorId: dstNode.floorId || null,
    totalDistanceMeters: roundedDist,
    segmentCount: edgeLegs.length,
    estimatedDurationSeconds,
    estimatedMinutes,
    startSnapDistanceMeters,
    congestionWarnings,
    usedEdgeIds: edgeLegs.map((l) => l.edgeId),
    instructions
  };
}

/**
 * Compute up to `maxAlternatives` distinct pedestrian routes (Option 1 + up to 2 alternates)
 * using progressive edge-penalization and Yen-style single-edge detour runs over Dijkstra.
 */
export function computeAlternativeRoutes({
  nodesList,
  pathways,
  source,
  destination,
  preferences = {},
  maxAccessMeters = DEFAULT_MAX_GPS_ACCESS_METERS,
  crowdPenalties = null,
  maxAlternatives = 3
}) {
  const primary = computeDijkstraRoute({
    nodesList,
    pathways,
    source,
    destination,
    preferences,
    maxAccessMeters,
    crowdPenalties
  });

  if (!primary.ok || primary.totalDistanceMeters === 0) {
    return { primary, routes: primary.ok ? [primary] : [] };
  }

  const outdoorEdgeIdSet = new Set(
    pathways
      .filter(
        (pw) =>
          !pw.floorId &&
          (!pw.edgeType || pw.edgeType === 'outdoor_path' || pw.edgeType === 'accessible_ramp')
      )
      .map((pw) => pw.edgeId)
  );

  const getOutdoorEdges = (route) =>
    (route.usedEdgeIds || []).filter((id) => outdoorEdgeIdSet.has(id));

  const kept = [primary];
  const primaryEdges = getOutdoorEdges(primary);

  const isDistinctAndReasonable = (cand) => {
    if (!cand?.ok || cand.totalDistanceMeters <= 0) return false;
    const maxAllowed = Math.max(primary.totalDistanceMeters * 2.15, primary.totalDistanceMeters + 250);
    if (cand.totalDistanceMeters > maxAllowed) return false;

    const candEdges = new Set(getOutdoorEdges(cand));
    if (candEdges.size === 0) return false;

    for (const prev of kept) {
      const prevEdges = new Set(getOutdoorEdges(prev));
      let intersection = 0;
      for (const e of candEdges) {
        if (prevEdges.has(e)) intersection += 1;
      }
      const unionSize = new Set([...candEdges, ...prevEdges]).size || 1;
      if (intersection / unionSize >= 0.85) return false;
    }
    return true;
  };

  const candidatesPool = [];

  // Candidate Strategy 1: Crowd-avoiding variant if baseline didn't enable it
  if (!preferences.avoidCrowds && crowdPenalties?.size > 0) {
    candidatesPool.push(
      computeDijkstraRoute({
        nodesList,
        pathways,
        source,
        destination,
        preferences: { ...preferences, avoidCrowds: true },
        maxAccessMeters,
        crowdPenalties
      })
    );
  }

  // Candidate Strategy 2: Progressive outdoor-edge penalties
  for (const mult of [2.6, 5.5]) {
    const penalizedMap = new Map(crowdPenalties || []);
    for (const edgeId of primaryEdges) {
      const existing = penalizedMap.get(edgeId);
      penalizedMap.set(edgeId, {
        edgeId,
        factor: Math.max(existing?.factor || 1, mult),
        level: existing?.level || 'Low',
        reason: existing?.reason || 'Alternative path exploration',
        source: existing?.source || 'Route Explorer'
      });
    }
    candidatesPool.push(
      computeDijkstraRoute({
        nodesList,
        pathways,
        source,
        destination,
        preferences: { ...preferences, avoidCrowds: true },
        maxAccessMeters,
        crowdPenalties: penalizedMap
      })
    );
  }

  // Candidate Strategy 3: Exclude evenly sampled outdoor edges on primary (Yen-style spur search)
  if (primaryEdges.length >= 2) {
    const step = Math.max(1, Math.floor(primaryEdges.length / 5));
    for (let i = 0; i < primaryEdges.length; i += step) {
      const blockedId = primaryEdges[i];
      const filteredPathways = pathways.filter((pw) => pw.edgeId !== blockedId);
      candidatesPool.push(
        computeDijkstraRoute({
          nodesList,
          pathways: filteredPathways,
          source,
          destination,
          preferences,
          maxAccessMeters,
          crowdPenalties
        })
      );
    }
  }

  // Also run a secondary exclusion pass on the first alternate edge set if we still want a 3rd route
  candidatesPool.sort((a, b) => (a.totalDistanceMeters || Infinity) - (b.totalDistanceMeters || Infinity));
  for (const cand of candidatesPool) {
    if (kept.length >= maxAlternatives) break;
    if (isDistinctAndReasonable(cand)) {
      kept.push(cand);
    }
  }

  // If still fewer than maxAlternatives and we have 2 routes, exclude a middle edge of route 2
  if (kept.length === 2 && maxAlternatives >= 3) {
    const secondEdges = getOutdoorEdges(kept[1]);
    if (secondEdges.length >= 2) {
      const midEdge = secondEdges[Math.floor(secondEdges.length / 2)];
      const comboPenalties = new Map(crowdPenalties || []);
      for (const eId of [...primaryEdges, midEdge]) {
        comboPenalties.set(eId, { edgeId: eId, factor: 4.5, level: 'Low', reason: 'Alternative path exploration' });
      }
      const third = computeDijkstraRoute({
        nodesList,
        pathways,
        source,
        destination,
        preferences: { ...preferences, avoidCrowds: true },
        maxAccessMeters,
        crowdPenalties: comboPenalties
      });
      if (isDistinctAndReasonable(third)) {
        kept.push(third);
      }
    }
  }

  // Build readable route option labels
  const primaryNodeSet = new Set((primary.orderedNodes || []).map((n) => n.name));
  const labeledRoutes = kept.map((route, idx) => {
    const deltaMeters = Math.max(0, route.totalDistanceMeters - primary.totalDistanceMeters);
    const deltaMinutes = Math.max(0, route.estimatedMinutes - primary.estimatedMinutes);

    let badge = idx === 0 ? (preferences.avoidCrowds ? 'Crowd-Relocated' : 'Fastest') : `Route ${idx + 1}`;
    let title =
      idx === 0
        ? preferences.avoidCrowds
          ? 'Optimal Crowd-Relocated Path'
          : 'Shortest Walking Route'
        : `Alternate Route ${idx + 1}`;

    if (idx > 0) {
      const fewerCrowds =
        (route.congestionWarnings?.length || 0) < (primary.congestionWarnings?.length || 0);
      const distinctLandmark = (route.orderedNodes || []).find(
        (n) =>
          n.levelType === 'outdoor' &&
          !primaryNodeSet.has(n.name) &&
          n.name &&
          !/^(Junction|Path|OSM)/i.test(n.name)
      );
      if (fewerCrowds) {
        badge = 'Less Crowded';
      } else {
        badge = 'Alternate';
      }
      if (distinctLandmark) {
        title = `Via ${distinctLandmark.name}`;
      } else if (fewerCrowds) {
        title = 'Quieter Alternate Path';
      }
    }

    return {
      ...route,
      routeIndex: idx,
      badge,
      title,
      deltaMeters,
      deltaMinutes
    };
  });

  return { primary: labeledRoutes[0], routes: labeledRoutes };
}

/**
 * Determine whether the user's live GPS location has deviated from the active outdoor route.
 */
export function checkRouteDeviation({
  currentPoint,
  accuracyMeters = 0,
  routeCoordinates,
  thresholdMeters = DEFAULT_DEVIATION_THRESHOLD_METERS
}) {
  if (!routeCoordinates || routeCoordinates.length < 2) {
    return { deviated: false, distanceFromRouteMeters: 0, effectiveThresholdMeters: thresholdMeters };
  }

  let minDist = Infinity;
  for (let i = 0; i < routeCoordinates.length - 1; i++) {
    const proj = projectPointToSegment(
      currentPoint,
      routeCoordinates[i],
      routeCoordinates[i + 1]
    );
    if (proj.distanceMeters < minDist) {
      minDist = proj.distanceMeters;
    }
  }

  const accuracyBuffer = Math.min(Math.max(0, Number(accuracyMeters) || 0) * 0.5, 25);
  const effectiveThresholdMeters = Math.round(thresholdMeters + accuracyBuffer);

  return {
    deviated: minDist > effectiveThresholdMeters,
    distanceFromRouteMeters: Math.round(minDist * 10) / 10,
    effectiveThresholdMeters
  };
}
