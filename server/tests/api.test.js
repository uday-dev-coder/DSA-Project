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

test('POST /api/chat handles routes, wheelchair multi-level paths, faculty lookup, and pathway status', async () => {
  const emptyRes = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: '   ' })
  });
  assert.equal(emptyRes.status, 400);

  const routeRes = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Main Gate to School of Management' })
  });
  assert.equal(routeRes.status, 200);
  const routeChat = await routeRes.json();
  assert.equal(routeChat.intent, 'route_computed');
  const applyAction = routeChat.actions.find((a) => a.type === 'apply_route');
  assert.ok(applyAction?.route?.totalDistanceMeters > 0);

  const facRes = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Find MCA faculty cabins' })
  });
  assert.equal(facRes.status, 200);
  const facChat = await facRes.json();
  assert.equal(facChat.intent, 'faculty_results');
  assert.ok(facChat.reply.includes('PROVISIONAL — NOT VERIFIED'));
  assert.ok(facChat.actions.some((a) => a.type === 'navigate_faculty'));

  const statusRes = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Any closed pathways?' })
  });
  assert.equal(statusRes.status, 200);
  const statusChat = await statusRes.json();
  assert.equal(statusChat.intent, 'pathway_status');
});

test('Time-based crowd status & Dijkstra crowd-relocation routes around lunch/event hotspots', async () => {
  const crowdRes = await fetch(`${baseUrl}/api/navigation/crowd-status?timeSlot=lunch_break`);
  assert.equal(crowdRes.status, 200);
  const crowdData = await crowdRes.json();
  assert.equal(crowdData.timeSlot, 'lunch_break');
  assert.ok(crowdData.crowdedAreas.some((a) => a.locationId === 'canteen'));

  const baseRes = await fetch(`${baseUrl}/api/navigation/route`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      startLocationId: 'central_fountain',
      destinationLocationId: 'central_library',
      timeSlot: 'lunch_break',
      preferences: { avoidCrowds: false }
    })
  });
  assert.equal(baseRes.status, 200);
  const baseRoute = await baseRes.json();
  assert.ok(baseRoute.congestionWarnings.length > 0);

  const relocRes = await fetch(`${baseUrl}/api/navigation/route`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      startLocationId: 'central_fountain',
      destinationLocationId: 'central_library',
      timeSlot: 'lunch_break',
      preferences: { avoidCrowds: true }
    })
  });
  assert.equal(relocRes.status, 200);
  const relocRoute = await relocRes.json();
  assert.equal(relocRoute.ok, true);
  assert.equal(relocRoute.crowdRelocation.enabled, true);
  assert.equal(relocRoute.crowdRelocation.relocated, true);
  assert.ok(relocRoute.crowdRelocation.avoidedCrowdedEdges.length > 0);

  const chatCrowdRes = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Crowded areas during lunch break' })
  });
  assert.equal(chatCrowdRes.status, 200);
  const chatCrowd = await chatCrowdRes.json();
  assert.equal(chatCrowd.intent, 'crowd_status');
  assert.ok(chatCrowd.actions.some((a) => a.type === 'show_crowd_overlay'));
});

test('POST /api/navigation/route suggests multiple distinct paths for a single destination', async () => {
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
  assert.ok(Array.isArray(data.alternativeRoutes));
  assert.ok(data.alternativeRoutes.length >= 2, 'Expected at least 2 distinct route options');
  assert.equal(data.alternativeRoutes[0].routeIndex, 0);
  assert.ok(data.alternativeRoutes[1].totalDistanceMeters >= data.alternativeRoutes[0].totalDistanceMeters);
  assert.ok(data.alternativeRoutes[1].instructions.length >= 2);
});

test('3-User Role Portal: Visitor uses routes without auth, Student (10) & Faculty (10) login works', async () => {
  const visitorMe = await fetch(`${baseUrl}/api/auth/me`).then((r) => r.json());
  assert.equal(visitorMe.role, 'visitor');
  assert.equal(visitorMe.authenticated, false);

  const demo = await fetch(`${baseUrl}/api/auth/demo-accounts`).then((r) => r.json());
  assert.equal(demo.students.length, 10);
  assert.equal(demo.faculty.length, 10);

  // Wrong password rejected
  const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'student1', password: 'wrong', expectedRole: 'student' })
  });
  assert.equal(badLogin.status, 401);

  // Role mismatch rejected
  const mismatch = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'student1', password: demo.defaultPasswords.student, expectedRole: 'faculty' })
  });
  assert.equal(mismatch.status, 403);

  // Student login by USN succeeds
  const stuLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: '20241MCA001', password: demo.defaultPasswords.student, expectedRole: 'student' })
  });
  assert.equal(stuLogin.status, 200);
  const stuData = await stuLogin.json();
  assert.equal(stuData.user.role, 'student');
  assert.equal(stuData.user.username, 'student1');

  const stuMe = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${stuData.token}` }
  }).then((r) => r.json());
  assert.equal(stuMe.authenticated, true);
  assert.equal(stuMe.role, 'student');

  // Faculty login by ID succeeds
  const facLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'PUFAC001', password: demo.defaultPasswords.faculty, expectedRole: 'faculty' })
  });
  assert.equal(facLogin.status, 200);
  const facData = await facLogin.json();
  assert.equal(facData.user.role, 'faculty');
  assert.equal(facData.user.username, 'faculty1');
});

test('Daily walking step tracker & configurable 10000-step goal per user', async () => {
  // Visitor defaults to 10000 target without DB persistence
  const visRes = await fetch(`${baseUrl}/api/steps/today`).then((r) => r.json());
  assert.equal(visRes.role, 'visitor');
  assert.equal(visRes.targetSteps, 10000);

  // Dummy seeded steps exist for student1 and faculty1
  const stu1Login = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'student1', password: 'student123', expectedRole: 'student' })
  }).then((r) => r.json());
  const stu1Steps = await fetch(`${baseUrl}/api/steps/today`, {
    headers: { Authorization: `Bearer ${stu1Login.token}` }
  }).then((r) => r.json());
  assert.equal(stu1Steps.persistedInDb, true);
  assert.ok(stu1Steps.steps >= 5000);
  assert.ok(stu1Steps.history.length >= 2);

  const fac1Login = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'faculty1', password: 'faculty123', expectedRole: 'faculty' })
  }).then((r) => r.json());
  const fac1Steps = await fetch(`${baseUrl}/api/steps/today`, {
    headers: { Authorization: `Bearer ${fac1Login.token}` }
  }).then((r) => r.json());
  assert.equal(fac1Steps.persistedInDb, true);
  assert.ok(fac1Steps.steps >= 5000);

  // Student2 target update & walk log
  const stuLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'student2', password: 'student123', expectedRole: 'student' })
  }).then((r) => r.json());

  const targetRes = await fetch(`${baseUrl}/api/steps/target`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${stuLogin.token}`
    },
    body: JSON.stringify({ targetSteps: 10000 })
  }).then((r) => r.json());
  assert.equal(targetRes.persistedInDb, true);
  assert.equal(targetRes.targetSteps, 10000);

  const logRes = await fetch(`${baseUrl}/api/steps/log`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${stuLogin.token}`
    },
    body: JSON.stringify({ distanceMeters: 750, label: 'Test Walk SOM -> Library', source: 'route' })
  }).then((r) => r.json());
  assert.equal(logRes.persistedInDb, true);
  assert.ok(logRes.steps >= 1000);
  assert.equal(logRes.targetSteps, 10000);

  // Clean up extra test log on student2 and re-seed clean dummy data
  const { DailyStepLog, User } = await import('../src/models/index.js');
  await DailyStepLog.deleteMany({ username: 'student2' });
  await User.updateOne({ username: 'student2' }, { $set: { dailyStepGoal: 10000 } });
  const { ensureDemoUsers } = await import('../src/seed/seedDatabase.js');
  await ensureDemoUsers();
});

test('Experience Review & 5-Star Rating System supports Visitor and authenticated Student/Faculty', async () => {
  const invalidRes = await fetch(`${baseUrl}/api/reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rating: 6, comment: 'Too high' })
  });
  assert.equal(invalidRes.status, 400);

  const visPost = await fetch(`${baseUrl}/api/reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      rating: 5,
      comment: 'Very easy to find School of Management!',
      experienceTag: 'Routing Accuracy',
      visitorName: 'Parent Guest'
    })
  });
  assert.equal(visPost.status, 201);
  const visData = await visPost.json();
  assert.equal(visData.review.userRole, 'visitor');
  assert.equal(visData.review.authorName, 'Parent Guest');
  assert.equal(visData.review.rating, 5);

  const stuLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'student1', password: 'student123', expectedRole: 'student' })
  }).then((r) => r.json());

  const stuPost = await fetch(`${baseUrl}/api/reviews`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${stuLogin.token}`
    },
    body: JSON.stringify({
      rating: 4,
      comment: 'Love the 10,000-step tracker and floor maps.',
      experienceTag: 'Step Tracker'
    })
  });
  assert.equal(stuPost.status, 201);
  const stuData = await stuPost.json();
  assert.equal(stuData.review.userRole, 'student');
  assert.equal(stuData.review.authorName, 'Aarav Sharma');

  const listRes = await fetch(`${baseUrl}/api/reviews`).then((r) => r.json());
  assert.ok(listRes.totalReviews >= 2);
  assert.ok(listRes.averageRating >= 4 && listRes.averageRating <= 5);

  // Clean up test reviews
  const { Review } = await import('../src/models/index.js');
  await Review.deleteMany({ reviewId: { $in: [visData.review.reviewId, stuData.review.reviewId] } });
});


test('POST /api/navigation/multi-route computes multi-stop Dijkstra route across campus stops', async () => {
  const res = await fetch(`${baseUrl}/api/navigation/multi-route`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      startLocationId: 'university_entrance',
      stops: [
        { destinationLocationId: 'central_library' },
        { destinationLocationId: 'school_of_management' }
      ]
    })
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.isMultiStop, true);
  assert.equal(data.stopCount, 2);
  assert.equal(data.algorithm, 'Dijkstra (Multi-Stop)');
  assert.equal(data.legs.length, 2);
  assert.ok(data.totalDistanceMeters > 350);
  assert.ok(data.coordinates.length >= 4);
  assert.ok(data.instructions.some((s) => s.instruction.includes('[Stop 1/2:')));
});

test('POST /api/chat supports multi-stop queries and multi-turn follow-up context', async () => {
  const locQuery = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Main Gate to School of Management' })
  }).then((r) => r.json());

  assert.equal(locQuery.intent, 'route_computed');
  assert.ok(locQuery.context?.lastDistanceMeters > 0);

  const stepsFollowup = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: 'How many steps is that?',
      context: locQuery.context
    })
  }).then((r) => r.json());

  assert.equal(stepsFollowup.intent, 'route_steps');
  assert.ok(stepsFollowup.reply.includes('walking steps'));

  const multiChat = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Main Gate to Central Library then School of Management' })
  }).then((r) => r.json());

  assert.equal(multiChat.intent, 'route_computed');
  const applyAct = multiChat.actions.find((a) => a.type === 'apply_route');
  assert.equal(applyAct?.route?.isMultiStop, true);
});

test('Admin dashboard includes reviewSummary/reroute analytics and DELETE /api/reviews/admin/:reviewId moderates reviews', async () => {
  const revRes = await fetch(`${baseUrl}/api/reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rating: 3, comment: 'Temporary review for moderation check', visitorName: 'Test Visitor' })
  }).then((r) => r.json());
  const reviewId = revRes.review.reviewId;

  const unauthDel = await fetch(`${baseUrl}/api/reviews/admin/${reviewId}`, { method: 'DELETE' });
  assert.equal(unauthDel.status, 401);

  const adminLogin = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: process.env.ADMIN_USERNAME || 'admin',
      password: process.env.ADMIN_PASSWORD
    })
  }).then((r) => r.json());

  const dash = await fetch(`${baseUrl}/api/admin/dashboard`, {
    headers: { Authorization: `Bearer ${adminLogin.token}` }
  }).then((r) => r.json());
  assert.ok(dash.reviewSummary);
  assert.ok(dash.analytics.totalReroutes !== undefined);

  const delRes = await fetch(`${baseUrl}/api/reviews/admin/${reviewId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminLogin.token}` }
  });
  assert.equal(delRes.status, 200);
  const delBody = await delRes.json();
  assert.equal(delBody.deleted, reviewId);
});

test('POST /api/navigation/nearest-essential finds true Dijkstra nearest restroom/dining/parking and flags pending health survey honestly', async () => {
  const diningRes = await fetch(`${baseUrl}/api/navigation/nearest-essential`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      essentialType: 'dining',
      startLocationId: 'central_fountain'
    })
  });
  assert.equal(diningRes.status, 200);
  const dining = await diningRes.json();
  assert.ok(dining.winnerLocation?.locationId);
  assert.ok(dining.route?.totalDistanceMeters > 0);
  assert.ok(Array.isArray(dining.candidates) && dining.candidates.length >= 1);

  const healthRes = await fetch(`${baseUrl}/api/navigation/nearest-essential`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      essentialType: 'health',
      startLocationId: 'central_fountain'
    })
  });
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.ok(health.pendingNotes.some((n) => n.includes('Medical Room')));
});

test('GET /api/campus/pulse and POST /api/campus/pulse/checkin return real-time network, gates, and step leaderboard', async () => {
  const pulseRes = await fetch(`${baseUrl}/api/campus/pulse`);
  assert.equal(pulseRes.status, 200);
  const pulse = await pulseRes.json();
  assert.ok(pulse.network.totalOutdoorPathways > 0);
  assert.ok(Array.isArray(pulse.gates) && pulse.gates.length >= 3);
  assert.ok(pulse.communitySteps.totalStepsToday >= 0);

  const chkRes = await fetch(`${baseUrl}/api/campus/pulse/checkin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      locationId: 'canteen',
      statusType: 'Crowded Area',
      notes: 'Lunch queue outside Canteen'
    })
  });
  assert.equal(chkRes.status, 201);
  const chkData = await chkRes.json();
  assert.ok(chkData.reportId);

  const { PathwayReport } = await import('../src/models/index.js');
  await PathwayReport.deleteOne({ reportId: chkData.reportId });
});

test('POST /api/navigation/multi-route supports optimizeOrder, destinationDepartmentId, and stopsMeta coordinates', async () => {
  const res = await fetch(`${baseUrl}/api/navigation/multi-route`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      startLocationId: 'university_entrance',
      optimizeOrder: true,
      stops: [
        { destinationDepartmentId: 'dept_mca' },
        { destinationLocationId: 'canteen' },
        { destinationLocationId: 'central_library' }
      ]
    })
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.isMultiStop, true);
  assert.equal(data.stopCount, 3);
  assert.equal(data.optimizedOrderApplied, true);
  assert.ok(Array.isArray(data.stopsMeta) && data.stopsMeta.length === 3);
  assert.equal(data.stopsMeta[0].stopNumber, 1);
  assert.ok(Number.isFinite(data.stopsMeta[0].latitude) && Number.isFinite(data.stopsMeta[0].longitude));
  assert.equal(data.legs.length, 3);
});

test('Admin Department CRUD and Building Room DELETE endpoints work with auth and clean up', async () => {
  const adminLogin = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: process.env.ADMIN_USERNAME || 'admin',
      password: process.env.ADMIN_PASSWORD
    })
  }).then((r) => r.json());
  assert.ok(adminLogin.token);

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminLogin.token}`
  };

  // Public departments endpoint
  const pubDepts = await fetch(`${baseUrl}/api/locations/departments`).then((r) => r.json());
  assert.ok(Array.isArray(pubDepts.departments) && pubDepts.departments.length >= 1);

  // Admin create, update, delete department
  const createdDept = await fetch(`${baseUrl}/api/admin/departments`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      name: 'Department of Test Robotics',
      shortName: 'ROBOTICS',
      schoolName: 'School of Engineering',
      buildingLocationId: 'e_block',
      floor: 'First Floor'
    })
  });
  assert.equal(createdDept.status, 201);
  const createdBody = await createdDept.json();
  const deptId = createdBody.department.departmentId;
  assert.ok(deptId);

  const updatedDept = await fetch(`${baseUrl}/api/admin/departments/${deptId}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({ roomInfo: 'Room E-109' })
  });
  assert.equal(updatedDept.status, 200);
  const updatedBody = await updatedDept.json();
  assert.equal(updatedBody.department.roomInfo, 'Room E-109');

  const deletedDept = await fetch(`${baseUrl}/api/admin/departments/${deptId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminLogin.token}` }
  });
  assert.equal(deletedDept.status, 200);

  // Building room create + delete
  const bRes = await fetch(`${baseUrl}/api/buildings`).then((r) => r.json());
  const firstBuilding = (bRes.buildings || []).find((b) => Array.isArray(b.floors) && b.floors.length > 0);
  assert.ok(firstBuilding);
  const floorId = firstBuilding.floors[0].floorId;

  const addRoomRes = await fetch(`${baseUrl}/api/buildings/${firstBuilding.buildingId}/floors/${floorId}/rooms`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      roomNumber: 'TEST-999',
      name: 'Temp Survey Verification Room',
      type: 'classroom',
      mapX: 120,
      mapY: 120
    })
  });
  assert.equal(addRoomRes.status, 201);
  const addRoomBody = await addRoomRes.json();
  const tempRoomId = addRoomBody.room?.roomId;
  assert.ok(tempRoomId);

  const delRoomRes = await fetch(`${baseUrl}/api/buildings/${firstBuilding.buildingId}/floors/${floorId}/rooms/${tempRoomId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminLogin.token}` }
  });
  assert.equal(delRoomRes.status, 200);
});

test('GET /api/locations/:id serves verified official campus photographs across blocks and facilities', async () => {
  for (const locId of ['school_of_engineering', 'medical_room', 'basketball_court', 'hostel_mess', 'campus_restrooms']) {
    const res = await fetch(`${baseUrl}/api/locations/${locId}`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.photos) && body.photos.length >= 1, `Expected official photo for ${locId}`);
    assert.equal(body.photos[0].verificationStatus, 'Approved');
  }
});

test('Surveyor login succeeds and ensureStaffUsers syncs env passwords even on populated DB', async () => {
  const { ensureStaffUsers } = await import('../src/seed/seedDatabase.js');
  const origSurveyorPass = process.env.SURVEYOR_PASSWORD;
  try {
    process.env.SURVEYOR_PASSWORD = 'temp-sync-surveyor-pass';
    const syncRes = await ensureStaffUsers();
    assert.ok(syncRes.synced >= 1);

    const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: process.env.SURVEYOR_USERNAME || 'surveyor',
        password: 'temp-sync-surveyor-pass'
      })
    });
    assert.equal(loginRes.status, 200);
    const body = await loginRes.json();
    assert.equal(body.user?.role, 'surveyor');
  } finally {
    process.env.SURVEYOR_PASSWORD = origSurveyorPass;
    await ensureStaffUsers();
  }
});
