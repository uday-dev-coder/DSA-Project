import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Building, Department, Faculty, Floor, Location, Photo, Room } from '../models/index.js';
import { requireRole } from '../middleware/auth.js';
import { haversineMeters } from '../routing/dijkstra.js';
import { broadcastCampusEvent } from '../services/socketHub.js';

const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const overlaysPath = path.join(__dirname, '..', 'seed', 'data', 'overlays.json');

// GET /api/locations/overlays — verified OSM campus boundary, lawns, fountain & building polygons
router.get('/overlays', (_req, res) => {
  try {
    const raw = fs.readFileSync(overlaysPath, 'utf-8');
    res.json(JSON.parse(raw));
  } catch (err) {
    res.status(500).json({ error: `Failed to load campus overlays: ${err.message}` });
  }
});

// GET /api/locations/departments — list all academic departments mapped to buildings
router.get('/departments', async (_req, res) => {
  try {
    const departments = await Department.find({}).sort({ name: 1 }).lean();
    res.json({ count: departments.length, departments });
  } catch (err) {
    res.status(500).json({ error: `Failed to fetch departments: ${err.message}` });
  }
});

// GET /api/locations/search?q=mca — intelligent autocomplete across Locations, Departments, Rooms & Faculty
router.get('/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const category = req.query.category ? String(req.query.category).trim() : null;

    if (!q && !category) {
      const top = await Location.find({}).sort({ popularityCount: -1, officialName: 1 }).limit(12).lean();
      return res.json({ query: '', results: top.map((l) => ({ type: 'location', location: l, title: l.officialName, subtitle: l.category })) });
    }

    const regex = q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : null;
    const locQuery = {};
    if (category && category !== 'All') locQuery.category = category;
    if (regex) {
      locQuery.$or = [
        { officialName: regex },
        { alternativeNames: regex },
        { category: regex },
        { description: regex },
        { 'subFacilities.name': regex }
      ];
    }

    const [matchedLocations, matchedDepts, matchedRooms, matchedFaculty] = await Promise.all([
      Location.find(locQuery).limit(20).lean(),
      regex
        ? Department.find({
            $or: [{ name: regex }, { shortName: regex }, { schoolName: regex }, { aliases: regex }]
          })
            .limit(8)
            .lean()
        : Promise.resolve([]),
      regex && (!category || category === 'All')
        ? Room.find({
            roomType: { $nin: ['staircase', 'elevator', 'restroom', 'emergency_exit'] },
            $or: [
              { name: regex },
              { roomNumber: regex },
              { department: regex },
              { aliases: regex },
              { description: regex }
            ]
          })
            .limit(12)
            .lean()
        : Promise.resolve([]),
      regex && (!category || category === 'All')
        ? Faculty.find({
            $or: [
              { name: regex },
              { designation: regex },
              { school: regex },
              { department: regex },
              { cabinNumber: regex }
            ]
          })
            .sort({ verificationStatus: 1, name: 1 })
            .limit(8)
            .lean()
        : Promise.resolve([])
    ]);

    const buildingIds = [
      ...new Set([
        ...matchedRooms.map((r) => r.buildingId),
        ...matchedFaculty.map((f) => f.buildingId).filter(Boolean)
      ])
    ];
    const floorIds = [
      ...new Set([
        ...matchedRooms.map((r) => r.floorId),
        ...matchedFaculty.map((f) => f.floorId).filter(Boolean)
      ])
    ];

    const [buildings, floors, allLinkedLocs] = await Promise.all([
      buildingIds.length ? Building.find({ buildingId: { $in: buildingIds } }).lean() : Promise.resolve([]),
      floorIds.length ? Floor.find({ floorId: { $in: floorIds } }).lean() : Promise.resolve([]),
      buildingIds.length ? Location.find({ locationId: { $in: buildingIds } }).lean() : Promise.resolve([])
    ]);
    const buildingMap = new Map(buildings.map((b) => [b.buildingId, b]));
    const floorMap = new Map(floors.map((f) => [f.floorId, f]));
    const locMap = new Map(allLinkedLocs.map((l) => [l.locationId, l]));

    const results = [];
    const seen = new Set();

    // Prioritize Department matches (e.g. MCA -> MCA Department - School of Management)
    for (const dept of matchedDepts) {
      const parentLoc = await Location.findOne({ locationId: dept.buildingLocationId }).lean();
      if (!parentLoc) continue;
      if (q) {
        await Location.updateOne({ locationId: parentLoc.locationId }, { $inc: { searchCount: 1 } });
      }
      const key = `dept:${dept.departmentId}`;
      if (!seen.has(key)) {
        seen.add(key);
        results.push({
          type: 'department',
          id: dept.departmentId,
          locationId: parentLoc.locationId,
          buildingId: parentLoc.locationId,
          title: `${dept.shortName ? dept.shortName + ' Department' : dept.name}`,
          subtitle: `${dept.schoolName} • ${parentLoc.officialName}`,
          badge: dept.provenance?.verificationStatus || 'Verified',
          location: parentLoc
        });
      }
    }

    // Room, classroom, laboratory, seminar hall & verified office matches
    for (const rm of matchedRooms) {
      const bld = buildingMap.get(rm.buildingId);
      const flr = floorMap.get(rm.floorId);
      const parentLoc = locMap.get(bld?.locationId || rm.buildingId) || (await Location.findOne({ locationId: bld?.locationId || rm.buildingId }).lean());
      if (!parentLoc) continue;
      const key = `room:${rm.roomId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({
        type: 'room',
        id: rm.roomId,
        roomId: rm.roomId,
        buildingId: rm.buildingId,
        floorId: rm.floorId,
        locationId: parentLoc.locationId,
        title: rm.roomNumber ? `${rm.roomNumber} — ${rm.name}` : rm.name,
        subtitle: `${bld?.officialName || parentLoc.officialName} • ${flr?.floorName || 'Floor pending survey'}`,
        badge: rm.provenance?.verificationStatus || 'Estimated',
        room: rm,
        location: parentLoc
      });
    }

    // Official Faculty matches
    for (const fac of matchedFaculty) {
      const bld = fac.buildingId ? buildingMap.get(fac.buildingId) : null;
      const flr = fac.floorId ? floorMap.get(fac.floorId) : null;
      const parentLoc = fac.buildingId
        ? locMap.get(bld?.locationId || fac.buildingId) || (await Location.findOne({ locationId: bld?.locationId || fac.buildingId }).lean())
        : null;
      const key = `faculty:${fac.facultyId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const isVerified = fac.verificationStatus === 'Verified' && fac.cabinNumber;
      const isProvisional = (fac.verificationStatus === 'Provisional' || fac.isProvisional) && fac.cabinNumber;
      const subtitle = isVerified
        ? `${fac.designation || 'Faculty'} • ${fac.school} • ${bld?.officialName || ''} • ${flr?.floorName || ''} • Cabin ${fac.cabinNumber}`
        : isProvisional
          ? `${fac.designation || 'Faculty'} • ${fac.school} • ${bld?.officialName || ''} (${flr?.floorName || ''}) • ${fac.cabinNumber} — PROVISIONAL — NOT VERIFIED`
          : `${fac.designation || 'Faculty'} • ${fac.school} • Cabin location not yet verified.`;
      results.push({
        type: 'faculty',
        id: fac.facultyId,
        facultyId: fac.facultyId,
        buildingId: fac.buildingId,
        floorId: fac.floorId,
        roomId: fac.roomId,
        locationId: parentLoc?.locationId || null,
        title: fac.name,
        subtitle,
        badge: isProvisional ? 'PROVISIONAL' : fac.verificationStatus,
        faculty: {
          ...fac,
          building: bld || null,
          floor: flr || null
        },
        location: parentLoc
      });
    }

    // Flatten matching sub-facilities (e.g., Seminar Hall 1, MCA Department) & parent locations
    for (const loc of matchedLocations) {
      const matchedSubs = regex
        ? (loc.subFacilities || []).filter((s) => regex.test(s.name) || regex.test(s.floor || ''))
        : [];

      if (matchedSubs.length > 0) {
        for (const sub of matchedSubs) {
          const key = `sub:${loc.locationId}:${sub.id || sub.name}`;
          if (seen.has(key)) continue;
          seen.add(key);
          results.push({
            type: 'sub_facility',
            id: sub.id || sub.name,
            locationId: loc.locationId,
            buildingId: loc.locationId,
            title: sub.name,
            subtitle: `${loc.officialName} (${sub.floor || 'Floor pending verification'})`,
            badge: sub.verificationStatus || loc.provenance?.verificationStatus,
            location: loc
          });
        }
      }

      const locKey = `loc:${loc.locationId}`;
      if (!seen.has(locKey)) {
        seen.add(locKey);
        results.push({
          type: 'location',
          id: loc.locationId,
          locationId: loc.locationId,
          title: loc.officialName,
          subtitle: `${loc.category}${loc.latitude == null ? ' • Pending GPS verification' : ''}`,
          badge: loc.provenance?.verificationStatus || 'Pending verification',
          location: loc
        });
      }
    }

    res.json({ query: q, count: results.length, results });
  } catch (err) {
    res.status(500).json({ error: `Search failed: ${err.message}` });
  }
});

// GET /api/locations — list all locations
router.get('/', async (req, res) => {
  try {
    const filter = {};
    if (req.query.category && req.query.category !== 'All') {
      filter.category = String(req.query.category);
    }
    if (req.query.verificationStatus) {
      filter['provenance.verificationStatus'] = String(req.query.verificationStatus);
    }
    const locations = await Location.find(filter).sort({ officialName: 1 }).lean();
    res.json({ count: locations.length, locations });
  } catch (err) {
    res.status(500).json({ error: `Failed to fetch locations: ${err.message}` });
  }
});

// GET /api/locations/:id — detailed location card with photos & nearby mapped locations
router.get('/:id', async (req, res) => {
  try {
    const loc = await Location.findOne({ locationId: req.params.id }).lean();
    if (!loc) {
      return res.status(404).json({ error: 'Campus location not found.' });
    }

    const [photos, allMapped] = await Promise.all([
      Photo.find({ locationId: loc.locationId, verificationStatus: 'Approved' })
        .sort({ uploadDate: -1 })
        .lean(),
      Location.find({ latitude: { $ne: null }, longitude: { $ne: null }, locationId: { $ne: loc.locationId } }).lean()
    ]);

    let nearby = [];
    if (loc.latitude != null && loc.longitude != null) {
      nearby = allMapped
        .map((other) => ({
          locationId: other.locationId,
          officialName: other.officialName,
          category: other.category,
          distanceMeters: Math.round(haversineMeters(loc.latitude, loc.longitude, other.latitude, other.longitude)),
          verificationStatus: other.provenance?.verificationStatus
        }))
        .sort((a, b) => a.distanceMeters - b.distanceMeters)
        .slice(0, 5);
    }

    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const enrichedPhotos = photos.map((p) => ({
      ...p,
      isRecentlyUpdated: p.isRecentlyUpdated || (Date.now() - new Date(p.uploadDate).getTime() < sevenDaysMs)
    }));

    res.json({ location: loc, photos: enrichedPhotos, nearby });
  } catch (err) {
    res.status(500).json({ error: `Failed to fetch location details: ${err.message}` });
  }
});

// POST /api/locations (Admin only)
router.post('/', requireRole('admin'), async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.locationId || !body.officialName || !body.category) {
      return res.status(400).json({ error: 'locationId, officialName, and category are required.' });
    }

    const created = await Location.create({
      ...body,
      provenance: {
        source: body.provenance?.source || `Admin (${req.user.username})`,
        verificationStatus:
          body.latitude != null && body.longitude != null
            ? body.provenance?.verificationStatus || 'Verified'
            : 'Pending verification',
        lastVerifiedAt: body.latitude != null ? new Date() : null,
        verificationMethod: body.provenance?.verificationMethod || 'Admin Dashboard Entry',
        confidenceLevel: body.latitude != null ? 'High' : 'Unverified'
      }
    });

    broadcastCampusEvent('location:updated', { action: 'created', location: created });
    res.status(201).json({ location: created });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PUT /api/locations/:id (Admin only)
router.put('/:id', requireRole('admin'), async (req, res) => {
  try {
    const loc = await Location.findOne({ locationId: req.params.id });
    if (!loc) return res.status(404).json({ error: 'Location not found.' });

    const updates = req.body || {};
    const editableFields = [
      'officialName',
      'alternativeNames',
      'category',
      'description',
      'latitude',
      'longitude',
      'entranceCoordinates',
      'markerCoordinates',
      'openingHours',
      'accessibilityDetails',
      'subFacilities'
    ];
    for (const field of editableFields) {
      if (updates[field] !== undefined) {
        loc[field] = updates[field];
      }
    }
    if (updates.provenance) {
      loc.provenance = { ...loc.provenance.toObject(), ...updates.provenance };
    }
    if (updates.markVerified && loc.latitude != null && loc.longitude != null) {
      loc.provenance.verificationStatus = 'Verified';
      loc.provenance.lastVerifiedAt = new Date();
      loc.provenance.verificationMethod = updates.verificationMethod || 'Admin Map Verification';
      loc.provenance.confidenceLevel = 'High';
    }

    await loc.save();
    broadcastCampusEvent('location:updated', { action: 'updated', location: loc });
    res.json({ location: loc });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// DELETE /api/locations/:id (Admin only)
router.delete('/:id', requireRole('admin'), async (req, res) => {
  try {
    const deleted = await Location.findOneAndDelete({ locationId: req.params.id });
    if (!deleted) return res.status(404).json({ error: 'Location not found.' });
    broadcastCampusEvent('location:updated', { action: 'deleted', locationId: req.params.id });
    res.json({ success: true, locationId: req.params.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
