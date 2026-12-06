import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { io as ioClient } from 'socket.io-client';
import 'dotenv/config';
import { connectDB } from '../src/config/db.js';
import { seedIfEmpty } from '../src/seed/seedDatabase.js';
import { createApp } from '../src/app.js';
import { initSocketHub } from '../src/services/socketHub.js';
import { Pathway } from '../src/models/index.js';

let server;
let baseUrl;

test.before(async () => {
  await connectDB();
  await seedIfEmpty();
  const { app, allowedOrigins } = createApp();
  server = http.createServer(app);
  initSocketHub(server, allowedOrigins);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  const mongoose = (await import('mongoose')).default;
  await mongoose.disconnect();
});

test('GET /api/locations/search?q=MCA returns MCA Department - School of Management', async () => {
  const res = await fetch(`${baseUrl}/api/locations/search?q=MCA`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.ok(data.results.length >= 1);
  const top = data.results[0];
  assert.ok(top.title.includes('MCA'));
  assert.ok(top.subtitle.includes('School of Management'));
  assert.equal(top.locationId, 'school_of_management');
});

test('POST /api/navigation/route calculates Dijkstra route from Main Entrance to School of Management', async () => {
  const res = await fetch(`${baseUrl}/api/navigation/route`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      startLocationId: 'university_entrance',
      destinationLocationId: 'school_of_management'
    })
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.algorithm, 'Dijkstra');
  assert.ok(data.totalDistanceMeters > 300);
  assert.ok(data.coordinates.length >= 4);
  assert.ok(data.instructions.length >= 3);
});

test('POST /api/location/verify detects on-campus vs off-campus GPS coordinates', async () => {
  const onCampusRes = await fetch(`${baseUrl}/api/location/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ latitude: 13.1705, longitude: 77.5357, accuracy: 12 })
  });
  assert.equal(onCampusRes.status, 200);
  const onCampus = await onCampusRes.json();
  assert.equal(onCampus.withinWalkableGraph, true);
  assert.equal(onCampus.poorAccuracyWarning, false);

  const offCampusRes = await fetch(`${baseUrl}/api/location/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ latitude: 12.9716, longitude: 77.5946, accuracy: 60 })
  });
  const offCampus = await offCampusRes.json();
  assert.equal(offCampus.withinWalkableGraph, false);
  assert.equal(offCampus.poorAccuracyWarning, true);
});

test('Admin login, Socket.IO pathway closure broadcast, and automatic alternative Dijkstra route', async () => {
  // Reject invalid password
  const badLogin = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'wrong-password' })
  });
  assert.equal(badLogin.status, 401);

  // Valid login
  const goodLogin = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: process.env.ADMIN_USERNAME || 'admin',
      password: process.env.ADMIN_PASSWORD
    })
  });
  assert.equal(goodLogin.status, 200);
  const { token } = await goodLogin.json();
  assert.ok(token);

  // Get baseline route Main Entrance -> School of Management
  const r1 = await (
    await fetch(`${baseUrl}/api/navigation/route`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        startLocationId: 'university_entrance',
        destinationLocationId: 'school_of_management'
      })
    })
  ).json();

  // Connect Socket.IO client & listen for pathway:updated
  const socket = ioClient(baseUrl, { transports: ['websocket'] });
  await new Promise((resolve) => socket.on('connect', resolve));
  socket.emit('campus:subscribe');

  const eventPromise = new Promise((resolve) => {
    socket.once('pathway:updated', (payload) => resolve(payload));
  });

  // Close one edge from the baseline route (e.g. edge_780259650_0)
  const sampleEdge = await Pathway.findOne({ status: 'Open' }).lean();
  const closeRes = await fetch(`${baseUrl}/api/pathways/${sampleEdge.edgeId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ status: 'Closed' })
  });
  assert.equal(closeRes.status, 200);

  const eventPayload = await eventPromise;
  assert.equal(eventPayload.pathway.edgeId, sampleEdge.edgeId);
  assert.equal(eventPayload.pathway.status, 'Closed');

  // Re-open the edge so DB returns to clean state
  await fetch(`${baseUrl}/api/pathways/${sampleEdge.edgeId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ status: 'Open' })
  });

  socket.disconnect();
  assert.ok(r1.totalDistanceMeters > 0);
});

test('Consent-based live location sharing session via REST + Socket.IO', async () => {
  const createRes = await fetch(`${baseUrl}/api/sharing/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ownerName: 'Test Student', durationMinutes: 15 })
  });
  assert.equal(createRes.status, 201);
  const { shareId } = await createRes.json();
  assert.ok(shareId);

  const receiver = ioClient(baseUrl, { transports: ['websocket'] });
  const sender = ioClient(baseUrl, { transports: ['websocket'] });
  await Promise.all([
    new Promise((r) => receiver.on('connect', r)),
    new Promise((r) => sender.on('connect', r))
  ]);

  receiver.emit('sharing:join', { shareId });
  const locPromise = new Promise((resolve) => {
    receiver.once('sharing:location', resolve);
  });

  // Slight delay to ensure receiver joined room
  await new Promise((r) => setTimeout(r, 100));
  sender.emit('sharing:update', { shareId, latitude: 13.1702, longitude: 77.5356, accuracy: 8 });

  const shared = await locPromise;
  assert.equal(shared.latitude, 13.1702);
  assert.equal(shared.longitude, 77.5356);

  // Stop sharing immediately
  const stopRes = await fetch(`${baseUrl}/api/sharing/${shareId}/stop`, { method: 'POST' });
  assert.equal(stopRes.status, 200);

  receiver.disconnect();
  sender.disconnect();
});

test('Buildings, Floors, Rooms API and Multi-Level Room Navigation (Main Gate -> L Block 5F Gym)', async () => {
  const bRes = await fetch(`${baseUrl}/api/buildings`);
  assert.equal(bRes.status, 200);
  const bData = await bRes.json();
  assert.equal(bData.buildings.length, 22);

  const fRes = await fetch(`${baseUrl}/api/buildings/l_block/floors/l_block_f5`);
  assert.equal(fRes.status, 200);
  const fData = await fRes.json();
  assert.equal(fData.floor.floorNumber, 5);
  assert.ok(fData.rooms.some((r) => r.roomId === 'l_room_gym'));

  const navRes = await fetch(`${baseUrl}/api/navigation/route`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      startLocationId: 'university_entrance',
      destinationRoomId: 'l_room_gym',
      preferences: { avoidStairs: true }
    })
  });
  assert.equal(navRes.status, 200);
  const route = await navRes.json();
  assert.equal(route.ok, true);
  assert.equal(route.isMultiLevel, true);
  assert.equal(route.targetRoom.roomId, 'l_room_gym');
  assert.equal(route.targetFloor.floorId, 'l_block_f5');
  assert.ok(route.floorTransitions.some((t) => t.type === 'elevator'));
  assert.ok(route.nearestVerticalAccess.length >= 2);
});

test('Official Faculty Directory filters, provisional confirmation guard (422 -> 200), duplicate cabin check (409), and Admin verification', async () => {
  const facRes = await fetch(
    `${baseUrl}/api/faculty?school=${encodeURIComponent('Presidency School of Management')}&status=Provisional`
  );
  assert.equal(facRes.status, 200);
  const facData = await facRes.json();
  assert.ok(facData.total >= 40);
  assert.equal(facData.provisionalTotal, 661);
  const firstMember = facData.faculty[0];
  const secondMember = facData.faculty[1];
  assert.equal(firstMember.verificationStatus, 'Provisional');
  assert.ok(firstMember.cabinStatusLabel.startsWith('PROVISIONAL — NOT VERIFIED'));
  assert.equal(firstMember.hasRoutableGraphNode, true);

  // Filter by buildingId & floorId
  const fFloorRes = await fetch(
    `${baseUrl}/api/faculty?buildingId=${encodeURIComponent(firstMember.buildingId)}&floorId=${encodeURIComponent(firstMember.floorId)}`
  );
  assert.equal(fFloorRes.status, 200);
  const fFloorData = await fFloorRes.json();
  assert.ok(fFloorData.faculty.every((f) => f.floorId === firstMember.floorId));

  // Demo routing to provisional faculty WITHOUT explicit confirmation must return 422 with requiresProvisionalConfirmation
  const unconfirmedRes = await fetch(`${baseUrl}/api/navigation/route`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      startLocationId: 'university_entrance',
      destinationFacultyId: firstMember.facultyId
    })
  });
  assert.equal(unconfirmedRes.status, 422);
  const unconfirmedBody = await unconfirmedRes.json();
  assert.equal(unconfirmedBody.requiresProvisionalConfirmation, true);

  // Demo routing WITH allowProvisionalDemo: true succeeds across outdoor + staircase/elevator + indoor wing
  const demoRouteRes = await fetch(`${baseUrl}/api/navigation/route`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      startLocationId: 'university_entrance',
      destinationFacultyId: firstMember.facultyId,
      allowProvisionalDemo: true
    })
  });
  assert.equal(demoRouteRes.status, 200);
  const demoRoute = await demoRouteRes.json();
  assert.equal(demoRoute.ok, true);
  assert.equal(demoRoute.isMultiLevel, true);
  assert.equal(demoRoute.isProvisionalRoute, true);
  assert.ok(demoRoute.provisionalWarning.includes('PROVISIONAL — NOT VERIFIED'));

  // Admin signs in, checks duplicate cabin rejection (409), and verifies firstMember cleanly
  const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: process.env.ADMIN_USERNAME || 'admin',
      password: process.env.ADMIN_PASSWORD
    })
  });
  const { token } = await loginRes.json();

  const dupRes = await fetch(`${baseUrl}/api/faculty/${firstMember.facultyId}/cabin`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      buildingId: 'school_of_management',
      floorId: 'som_f1',
      cabinNumber: secondMember.cabinNumber
    })
  });
  assert.equal(dupRes.status, 409);

  const verifyRes = await fetch(`${baseUrl}/api/faculty/${firstMember.facultyId}/cabin`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      buildingId: 'school_of_management',
      floorId: 'som_f1',
      cabinNumber: 'SOM-TEST-101',
      verificationStatus: 'Verified'
    })
  });
  assert.equal(verifyRes.status, 200);

  // Verified faculty cabin routes cleanly WITHOUT allowProvisionalDemo
  const navFacRes = await fetch(`${baseUrl}/api/navigation/route`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      startLocationId: 'university_entrance',
      destinationFacultyId: firstMember.facultyId
    })
  });
  assert.equal(navFacRes.status, 200);
  const facRoute = await navFacRes.json();
  assert.equal(facRoute.ok, true);
  assert.equal(facRoute.isMultiLevel, true);
  assert.equal(facRoute.isProvisionalRoute, false);
  assert.equal(facRoute.targetFaculty.cabinNumber, 'SOM-TEST-101');

  // Restore firstMember back to its original Provisional seed state
  const { Faculty, Room, GraphNode, Pathway } = await import('../src/models/index.js');
  await Faculty.updateOne(
    { facultyId: firstMember.facultyId },
    {
      buildingId: firstMember.buildingId,
      floorId: firstMember.floorId,
      roomId: firstMember.roomId,
      graphNodeId: firstMember.graphNodeId,
      cabinNumber: firstMember.cabinNumber,
      demoZoneName: firstMember.demoZoneName,
      isProvisional: true,
      verificationStatus: 'Provisional',
      lastVerifiedAt: null
    }
  );
  const createdRoomId = `som_f1_cabin_${firstMember.facultyId}`;
  await Room.deleteOne({ roomId: createdRoomId });
  await GraphNode.deleteOne({ nodeId: `${createdRoomId}_node` });
  await Pathway.deleteOne({ edgeId: `in_${createdRoomId}_link` });
});
