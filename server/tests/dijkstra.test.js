import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BinaryMinHeap,
  computeDijkstraRoute,
  checkRouteDeviation
} from '../src/routing/dijkstra.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const seedDir = path.join(__dirname, '..', 'src', 'seed', 'data');
const realNodes = JSON.parse(fs.readFileSync(path.join(seedDir, 'graphNodes.json'), 'utf-8'));
const realPathways = JSON.parse(fs.readFileSync(path.join(seedDir, 'pathways.json'), 'utf-8'));

// Controlled synthetic diamond graph for deterministic shortest-path verification
const syntheticNodes = [
  { nodeId: 'A', name: 'Node A', type: 'entrance', latitude: 13.1700, longitude: 77.5350 },
  { nodeId: 'B', name: 'Node B', type: 'junction', latitude: 13.1700, longitude: 77.5355 },
  { nodeId: 'C', name: 'Node C', type: 'junction', latitude: 13.1705, longitude: 77.5352 },
  { nodeId: 'D', name: 'Node D', type: 'building_entrance', latitude: 13.1700, longitude: 77.5360 },
  { nodeId: 'E', name: 'Isolated Node E', type: 'junction', latitude: 13.1720, longitude: 77.5370 }
];

const syntheticPathways = [
  {
    edgeId: 'e_AB',
    fromNode: 'A',
    toNode: 'B',
    geometry: [[13.1700, 77.5350], [13.1700, 77.5355]],
    status: 'Open',
    accessibility: { hasStairs: false, hasRamp: true, wheelchairAccessible: true, accessibilityVerified: true }
  },
  {
    edgeId: 'e_BD',
    fromNode: 'B',
    toNode: 'D',
    geometry: [[13.1700, 77.5355], [13.1700, 77.5360]],
    status: 'Open',
    accessibility: { hasStairs: false, hasRamp: true, wheelchairAccessible: true, accessibilityVerified: true }
  },
  {
    edgeId: 'e_AC',
    fromNode: 'A',
    toNode: 'C',
    geometry: [[13.1700, 77.5350], [13.1705, 77.5352]],
    status: 'Open',
    accessibility: { hasStairs: false, hasRamp: false, wheelchairAccessible: true, accessibilityVerified: true }
  },
  {
    edgeId: 'e_CD',
    fromNode: 'C',
    toNode: 'D',
    geometry: [[13.1705, 77.5352], [13.1700, 77.5360]],
    status: 'Open',
    accessibility: { hasStairs: false, hasRamp: false, wheelchairAccessible: true, accessibilityVerified: true }
  }
];

test('BinaryMinHeap extracts minimum priority elements in order', () => {
  const heap = new BinaryMinHeap();
  heap.push({ nodeId: 'x', priority: 40 });
  heap.push({ nodeId: 'y', priority: 10 });
  heap.push({ nodeId: 'z', priority: 25 });
  assert.equal(heap.pop().nodeId, 'y');
  assert.equal(heap.pop().nodeId, 'z');
  assert.equal(heap.pop().nodeId, 'x');
  assert.equal(heap.isEmpty(), true);
});

test('Dijkstra: direct route', () => {
  const res = computeDijkstraRoute({
    nodesList: syntheticNodes,
    pathways: syntheticPathways,
    source: { nodeId: 'A' },
    destination: { nodeId: 'B' }
  });
  assert.equal(res.ok, true);
  assert.equal(res.algorithm, 'Dijkstra');
  assert.deepEqual(res.orderedNodes.map((n) => n.nodeId), ['A', 'B']);
  assert.equal(res.segmentCount, 1);
  assert.ok(res.totalDistanceMeters > 45 && res.totalDistanceMeters < 65);
});

test('Dijkstra: multi-segment shortest route among alternatives', () => {
  // Direct A -> B -> D (~108m) is shorter than A -> C -> D (~162m)
  const res = computeDijkstraRoute({
    nodesList: syntheticNodes,
    pathways: syntheticPathways,
    source: { nodeId: 'A' },
    destination: { nodeId: 'D' }
  });
  assert.equal(res.ok, true);
  assert.deepEqual(res.orderedNodes.map((n) => n.nodeId), ['A', 'B', 'D']);
  assert.equal(res.segmentCount, 2);
});

test('Dijkstra: closed pathway triggers automatic alternative route', () => {
  const modified = syntheticPathways.map((p) =>
    p.edgeId === 'e_AB' ? { ...p, status: 'Closed' } : p
  );
  const res = computeDijkstraRoute({
    nodesList: syntheticNodes,
    pathways: modified,
    source: { nodeId: 'A' },
    destination: { nodeId: 'D' }
  });
  assert.equal(res.ok, true);
  assert.deepEqual(res.orderedNodes.map((n) => n.nodeId), ['A', 'C', 'D']);
});

test('Dijkstra: disconnected destination returns DISCONNECTED_DESTINATION error', () => {
  const res = computeDijkstraRoute({
    nodesList: syntheticNodes,
    pathways: syntheticPathways,
    source: { nodeId: 'A' },
    destination: { nodeId: 'E' }
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'DISCONNECTED_DESTINATION');
});

test('Dijkstra: invalid node returns error', () => {
  const res = computeDijkstraRoute({
    nodesList: syntheticNodes,
    pathways: syntheticPathways,
    source: { nodeId: 'NON_EXISTENT' },
    destination: { nodeId: 'D' }
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'INVALID_SOURCE');
});

test('Dijkstra: same source and destination returns zero distance', () => {
  const res = computeDijkstraRoute({
    nodesList: syntheticNodes,
    pathways: syntheticPathways,
    source: { nodeId: 'A' },
    destination: { nodeId: 'A' }
  });
  assert.equal(res.ok, true);
  assert.equal(res.totalDistanceMeters, 0);
  assert.equal(res.segmentCount, 0);
});

test('Dijkstra: GPS virtual node snapping onto nearest walkable edge', () => {
  // GPS point slightly north of segment A-B
  const res = computeDijkstraRoute({
    nodesList: syntheticNodes,
    pathways: syntheticPathways,
    source: { latitude: 13.17005, longitude: 77.53525, label: 'Live GPS' },
    destination: { nodeId: 'D', label: 'Node D' }
  });
  assert.equal(res.ok, true);
  assert.equal(res.orderedNodes[0].nodeId, '__virtual_source__');
  assert.equal(res.orderedNodes[res.orderedNodes.length - 1].nodeId, 'D');
  assert.ok(res.startSnapDistanceMeters < 15);
  assert.ok(res.instructions.length >= 2);
});

test('Dijkstra: real Presidency University campus route Main Gate -> School of Management Entrance', () => {
  const res = computeDijkstraRoute({
    nodesList: realNodes,
    pathways: realPathways,
    source: { nodeId: 'node_main_gate', label: 'University Main Entrance' },
    destination: { nodeId: 'node_som_entrance', label: 'School of Management (MBA / MCA)' }
  });
  assert.equal(res.ok, true);
  assert.equal(res.algorithm, 'Dijkstra');
  assert.ok(res.totalDistanceMeters > 250 && res.totalDistanceMeters < 750);
  assert.ok(res.coordinates.length >= 5);
  assert.ok(res.instructions.length >= 3);
});

test('Multi-level Dijkstra: Main Gate -> L Block 5F Indoor Games & Gym (outdoor + vertical + indoor)', () => {
  const res = computeDijkstraRoute({
    nodesList: realNodes,
    pathways: realPathways,
    source: { nodeId: 'node_main_gate', label: 'Main Gate' },
    destination: { nodeId: 'l_f5_gym_node', label: 'Indoor Games & Gym (5th Floor)' }
  });
  assert.equal(res.ok, true);
  assert.equal(res.isMultiLevel, true);
  assert.equal(res.targetBuildingId, 'l_block');
  assert.equal(res.targetFloorId, 'l_block_f5');
  assert.ok(res.outdoorCoordinates.length >= 3);
  assert.ok(res.indoorSegments.length >= 1);
  assert.ok(res.floorTransitions.length >= 1);
});

test('Multi-level Dijkstra: avoidStairs uses Elevator to reach SOM First Floor MCA Classroom Wing', () => {
  const res = computeDijkstraRoute({
    nodesList: realNodes,
    pathways: realPathways,
    source: { nodeId: 'node_main_gate', label: 'Main Gate' },
    destination: { nodeId: 'som_f1_mca_class_node', label: 'MCA Classroom Wing' },
    preferences: { avoidStairs: true }
  });
  assert.equal(res.ok, true);
  assert.equal(res.isMultiLevel, true);
  assert.ok(res.floorTransitions.some((t) => t.type === 'elevator'));
  assert.equal(res.floorTransitions.some((t) => t.type === 'staircase'), false);

  const strictWheelchair = computeDijkstraRoute({
    nodesList: realNodes,
    pathways: realPathways,
    source: { nodeId: 'node_main_gate', label: 'Main Gate' },
    destination: { nodeId: 'som_f1_mca_class_node', label: 'MCA Classroom Wing' },
    preferences: { avoidStairs: true, wheelchairOnly: true }
  });
  assert.equal(strictWheelchair.ok, false);
  assert.equal(strictWheelchair.accessibleRouteAvailable, false);
});

test('Distinct entrances: N Block -> R Block produces non-zero walking path', () => {
  const res = computeDijkstraRoute({
    nodesList: realNodes,
    pathways: realPathways,
    source: { nodeId: 'node_n_block_walk', label: 'N Block' },
    destination: { nodeId: 'node_r_block_walk', label: 'R Block' }
  });
  assert.equal(res.ok, true);
  assert.ok(res.totalDistanceMeters > 10);
});

test('Outdoor GPS snapping ignores indoor corridors and snaps only to outdoor walkways', () => {
  // Coordinates inside SOM footprint — must snap to outdoor node/edge, starting outdoors
  const res = computeDijkstraRoute({
    nodesList: realNodes,
    pathways: realPathways,
    source: { latitude: 13.16826, longitude: 77.53545, label: 'User GPS near SOM' },
    destination: { nodeId: 'l_f5_gym_node', label: 'Indoor Games & Gym' }
  });
  assert.equal(res.ok, true);
  assert.ok(res.outdoorCoordinates.length >= 3);
});

test('Route deviation detection: ignores small GPS jitter and detects genuine deviation', () => {
  const route = [[13.1700, 77.5350], [13.1700, 77.5360]];
  const onTrack = checkRouteDeviation({
    currentPoint: [13.17004, 77.5355],
    accuracyMeters: 10,
    routeCoordinates: route
  });
  assert.equal(onTrack.deviated, false);

  const offTrack = checkRouteDeviation({
    currentPoint: [13.1705, 77.5355],
    accuracyMeters: 10,
    routeCoordinates: route
  });
  assert.equal(offTrack.deviated, true);
  assert.ok(offTrack.distanceFromRouteMeters > 45);
});
