import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import { connectDB } from '../config/db.js';
import {
  Building,
  DailyStepLog,
  Department,
  Faculty,
  Floor,
  GraphNode,
  Location,
  Pathway,
  Photo,
  Room,
  User
} from '../models/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, 'data');

function readJson(filename) {
  return JSON.parse(fs.readFileSync(path.join(dataDir, filename), 'utf-8'));
}

export async function ensureDemoUsers() {
  const demo = readJson('demoUsers.json');
  const defaultStudentPass = process.env.DEMO_STUDENT_PASSWORD || 'student123';
  const defaultFacultyPass = process.env.DEMO_FACULTY_PASSWORD || 'faculty123';

  const existingUsers = await User.find({
    role: { $in: ['student', 'faculty'] }
  })
    .select('username')
    .lean();
  const existingSet = new Set(existingUsers.map((u) => u.username));

  const missingStudents = (demo.students || []).filter((s) => !existingSet.has(s.username));
  const missingFaculty = (demo.faculty || []).filter((f) => !existingSet.has(f.username));

  if (missingStudents.length > 0) {
    const studentHash = await bcrypt.hash(defaultStudentPass, 10);
    await User.insertMany(
      missingStudents.map((s) => ({
        username: s.username,
        email: s.email,
        passwordHash: studentHash,
        role: 'student',
        displayName: s.displayName,
        idNumber: s.idNumber,
        department: s.department,
        buildingId: s.buildingId || null,
        dailyStepGoal: s.dailyStepGoal || 10000
      })),
      { ordered: false }
    ).catch(() => {});
  }

  if (missingFaculty.length > 0) {
    const facultyHash = await bcrypt.hash(defaultFacultyPass, 10);
    await User.insertMany(
      missingFaculty.map((f) => ({
        username: f.username,
        email: f.email,
        passwordHash: facultyHash,
        role: 'faculty',
        displayName: f.displayName,
        idNumber: f.idNumber,
        department: f.department,
        buildingId: f.buildingId || null,
        dailyStepGoal: f.dailyStepGoal || 10000
      })),
      { ordered: false }
    ).catch(() => {});
  }

  // Ensure dummy daily walking steps & 3-day history exist for all 10 students & 10 faculty
  const now = new Date();
  const istMs = now.getTime() + 330 * 60 * 1000;
  const dateKeyToday = new Date(istMs).toISOString().slice(0, 10);
  const dateKeyYest = new Date(istMs - 86400000).toISOString().slice(0, 10);
  const dateKey2Days = new Date(istMs - 2 * 86400000).toISOString().slice(0, 10);

  const allDummy = [...(demo.students || []), ...(demo.faculty || [])];
  // Clear empty 0-step auto-created placeholders before seeding dummy steps (preserves any logged steps)
  await DailyStepLog.deleteMany({
    username: { $in: allDummy.map((u) => u.username) },
    dateKey: dateKeyToday,
    steps: 0,
    'walks.0': { $exists: false }
  });

  const stepOps = [];
  for (let i = 0; i < allDummy.length; i++) {
    const u = allDummy[i];
    const goal = u.dailyStepGoal || 10000;
    const todaySteps = u.dummySteps || 7000;
    const todayDist = u.dummyDistanceMeters || Math.round(todaySteps * 0.75);
    const walks = (u.dummyWalks || []).map((w, idx) => ({
      ...w,
      loggedAt: new Date(now.getTime() - (u.dummyWalks.length - idx) * 45 * 60 * 1000)
    }));

    stepOps.push({
      updateOne: {
        filter: { username: u.username, dateKey: dateKeyToday },
        update: {
          $setOnInsert: {
            username: u.username,
            dateKey: dateKeyToday,
            steps: todaySteps,
            distanceMeters: todayDist,
            targetSteps: goal,
            walks
          }
        },
        upsert: true
      }
    });

    const yestSteps = Math.max(3200, Math.round(todaySteps * (0.86 + (i % 3) * 0.11)));
    stepOps.push({
      updateOne: {
        filter: { username: u.username, dateKey: dateKeyYest },
        update: {
          $setOnInsert: {
            username: u.username,
            dateKey: dateKeyYest,
            steps: yestSteps,
            distanceMeters: Math.round(yestSteps * 0.75),
            targetSteps: goal,
            walks: [{ label: 'Previous Day Campus Walks', distanceMeters: Math.round(yestSteps * 0.75), steps: yestSteps, source: 'gps' }]
          }
        },
        upsert: true
      }
    });

    const twoDaySteps = Math.max(2900, Math.round(todaySteps * (0.78 + ((i + 1) % 3) * 0.12)));
    stepOps.push({
      updateOne: {
        filter: { username: u.username, dateKey: dateKey2Days },
        update: {
          $setOnInsert: {
            username: u.username,
            dateKey: dateKey2Days,
            steps: twoDaySteps,
            distanceMeters: Math.round(twoDaySteps * 0.75),
            targetSteps: goal,
            walks: [{ label: 'Campus Walks (2 Days Ago)', distanceMeters: Math.round(twoDaySteps * 0.75), steps: twoDaySteps, source: 'gps' }]
          }
        },
        upsert: true
      }
    });
  }

  if (stepOps.length > 0) {
    await DailyStepLog.bulkWrite(stepOps, { ordered: false }).catch(() => {});
  }

  return {
    addedStudents: missingStudents.length,
    addedFaculty: missingFaculty.length
  };
}

export async function ensureOfficialPhotos() {
  const photos = readJson('photos.json');
  if (!Array.isArray(photos) || photos.length === 0) return { inserted: 0 };

  const existing = await Photo.find({}, 'locationId imageUrl').lean();
  const existingKeys = new Set(existing.map((p) => `${p.locationId}::${p.imageUrl}`));

  const missing = photos.filter((p) => !existingKeys.has(`${p.locationId}::${p.imageUrl}`));
  if (missing.length > 0) {
    await Photo.insertMany(missing, { ordered: false }).catch(() => {});
  }
  return { inserted: missing.length };
}

export async function ensureStaffUsers() {
  const accounts = [
    {
      username: (process.env.ADMIN_USERNAME || 'admin').trim(),
      password: process.env.ADMIN_PASSWORD,
      role: 'admin',
      email: 'admin@presidencyuniversity.in',
      displayName: 'Campus GIS Administrator'
    },
    {
      username: (process.env.SURVEYOR_USERNAME || 'surveyor').trim(),
      password: process.env.SURVEYOR_PASSWORD,
      role: 'surveyor',
      email: 'surveyor@presidencyuniversity.in',
      displayName: 'Campus Field Surveyor'
    }
  ];

  let synced = 0;
  for (const acct of accounts) {
    if (!acct.username || !acct.password) continue;
    const existing = await User.findOne({ username: acct.username });
    if (!existing) {
      await User.create({
        username: acct.username,
        email: acct.email,
        passwordHash: await bcrypt.hash(acct.password, 10),
        role: acct.role,
        displayName: acct.displayName
      });
      synced += 1;
    } else {
      const passwordMatches = await bcrypt.compare(acct.password, existing.passwordHash);
      if (!passwordMatches || existing.role !== acct.role) {
        existing.passwordHash = await bcrypt.hash(acct.password, 10);
        existing.role = acct.role;
        if (!existing.displayName) existing.displayName = acct.displayName;
        await existing.save();
        synced += 1;
      }
    }
  }
  return { synced };
}

export async function seedIfEmpty({ force = false } = {}) {
  const existingLocations = await Location.countDocuments();
  const existingBuildings = await Building.countDocuments();
  const existingFaculty = await Faculty.countDocuments();
  if (existingLocations > 0 && existingBuildings > 0 && existingFaculty > 0 && !force) {
    await Promise.all([ensureDemoUsers(), ensureOfficialPhotos(), ensureStaffUsers()]);
    return { seeded: false, reason: 'Database already populated' };
  }

  const locations = readJson('locations.json');
  const graphNodes = readJson('graphNodes.json');
  const pathways = readJson('pathways.json');
  const departments = readJson('departments.json');
  const photos = readJson('photos.json');
  const buildings = readJson('buildings.json');
  const floors = readJson('floors.json');
  const rooms = readJson('rooms.json');
  const faculty = readJson('faculty.json');

  let preservedVerifiedFaculty = [];
  if (force || existingBuildings === 0 || existingFaculty === 0) {
    if (!process.argv.includes('--wipe')) {
      preservedVerifiedFaculty = await Faculty.find({ verificationStatus: 'Verified' }).lean();
    }
    await Promise.all([
      Location.deleteMany({}),
      GraphNode.deleteMany({}),
      Pathway.deleteMany({}),
      Department.deleteMany({}),
      Photo.deleteMany({}),
      Building.deleteMany({}),
      Floor.deleteMany({}),
      Room.deleteMany({}),
      Faculty.deleteMany({})
    ]);
  }

  await GraphNode.insertMany(graphNodes);
  await Pathway.insertMany(pathways);
  await Location.insertMany(locations);
  await Department.insertMany(departments);
  await Photo.insertMany(photos);
  await Building.insertMany(buildings);
  await Floor.insertMany(floors);
  await Room.insertMany(rooms);
  await Faculty.insertMany(faculty);

  for (const vf of preservedVerifiedFaculty) {
    const { _id, ...fields } = vf;
    await Faculty.updateOne({ facultyId: vf.facultyId }, { $set: fields });
  }

  await ensureStaffUsers();
  await ensureDemoUsers();

  return {
    seeded: true,
    counts: {
      locations: locations.length,
      buildings: buildings.length,
      floors: floors.length,
      rooms: rooms.length,
      faculty: faculty.length,
      graphNodes: graphNodes.length,
      pathways: pathways.length,
      departments: departments.length,
      photos: photos.length
    }
  };
}

// Allow CLI execution: node src/seed/seedDatabase.js [--force]
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const force = process.argv.includes('--force');
  connectDB()
    .then(() => seedIfEmpty({ force }))
    .then((result) => {
      console.log('Seed result:', JSON.stringify(result, null, 2));
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
