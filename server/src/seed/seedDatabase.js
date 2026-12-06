import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import { connectDB } from '../config/db.js';
import {
  Building,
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

export async function seedIfEmpty({ force = false } = {}) {
  const existingLocations = await Location.countDocuments();
  const existingBuildings = await Building.countDocuments();
  const existingFaculty = await Faculty.countDocuments();
  if (existingLocations > 0 && existingBuildings > 0 && existingFaculty > 0 && !force) {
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

  // Seed admin and surveyor accounts from environment variables (never hardcoded in production)
  const isProd = process.env.NODE_ENV === 'production';
  const adminUser = process.env.ADMIN_USERNAME || (isProd ? null : 'admin');
  const adminPass = process.env.ADMIN_PASSWORD;
  if (adminUser && adminPass) {
    const existingAdmin = await User.findOne({ username: adminUser });
    if (!existingAdmin) {
      await User.create({
        username: adminUser,
        email: 'admin@presidencyuniversity.in',
        passwordHash: await bcrypt.hash(adminPass, 10),
        role: 'admin',
        displayName: 'Campus GIS Administrator'
      });
    }
  }

  const surveyorUser = process.env.SURVEYOR_USERNAME || (isProd ? null : 'surveyor');
  const surveyorPass = process.env.SURVEYOR_PASSWORD;
  if (surveyorUser && surveyorPass) {
    const existingSurveyor = await User.findOne({ username: surveyorUser });
    if (!existingSurveyor) {
      await User.create({
        username: surveyorUser,
        email: 'surveyor@presidencyuniversity.in',
        passwordHash: await bcrypt.hash(surveyorPass, 10),
        role: 'surveyor',
        displayName: 'Campus Field Surveyor'
      });
    }
  }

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
