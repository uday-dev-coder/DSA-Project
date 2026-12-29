import express from 'express';
import crypto from 'crypto';
import { Building, Floor, GraphNode, Location, Pathway, Room, Faculty } from '../models/index.js';
import { requireRole } from '../middleware/auth.js';
import { broadcastCampusEvent } from '../services/socketHub.js';

const router = express.Router();

const ROOM_NODE_TYPE_MAP = {
  classroom: 'classroom',
  laboratory: 'laboratory',
  faculty_cabin: 'faculty_cabin',
  staircase: 'staircase',
  elevator: 'elevator',
  department_office: 'office',
  staff_room: 'office',
  admin_office: 'office',
  reception: 'building_entrance',
  seminar_hall: 'facility',
  meeting_room: 'office',
  library: 'facility',
  restroom: 'facility',
  emergency_exit: 'facility',
  facility: 'facility'
};

// GET /api/buildings — list all campus buildings with floor and room summary
router.get('/', async (_req, res) => {
  try {
    const [buildings, floors, rooms] = await Promise.all([
      Building.find({}).sort({ officialName: 1 }).lean(),
      Floor.find({}).sort({ floorNumber: 1 }).lean(),
      Room.find({}).lean()
    ]);

    const floorsByBuilding = new Map();
    for (const f of floors) {
      if (!floorsByBuilding.has(f.buildingId)) floorsByBuilding.set(f.buildingId, []);
      floorsByBuilding.get(f.buildingId).push(f);
    }

    const roomCountByBuilding = new Map();
    for (const r of rooms) {
      roomCountByBuilding.set(r.buildingId, (roomCountByBuilding.get(r.buildingId) || 0) + 1);
    }

    const enriched = buildings.map((b) => ({
      ...b,
      floors: floorsByBuilding.get(b.buildingId) || [],
      roomCount: roomCountByBuilding.get(b.buildingId) || 0
    }));

    res.json({ count: enriched.length, buildings: enriched });
  } catch (err) {
    res.status(500).json({ error: `Failed to fetch buildings: ${err.message}` });
  }
});

// GET /api/buildings/rooms/search?q=... — search rooms, classrooms, labs, halls, cabins
router.get('/rooms/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const roomType = req.query.roomType ? String(req.query.roomType).trim() : null;
    const buildingId = req.query.buildingId ? String(req.query.buildingId).trim() : null;

    const filter = {};
    if (roomType && roomType !== 'all') filter.roomType = roomType;
    if (buildingId) filter.buildingId = buildingId;
    if (q) {
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [
        { name: regex },
        { roomNumber: regex },
        { department: regex },
        { aliases: regex },
        { description: regex }
      ];
    }

    const [rooms, buildings, floors] = await Promise.all([
      Room.find(filter).sort({ name: 1 }).limit(40).lean(),
      Building.find({}).lean(),
      Floor.find({}).lean()
    ]);

    const bMap = new Map(buildings.map((b) => [b.buildingId, b]));
    const fMap = new Map(floors.map((f) => [f.floorId, f]));

    const enriched = rooms.map((r) => ({
      ...r,
      building: bMap.get(r.buildingId) || null,
      floor: fMap.get(r.floorId) || null
    }));

    res.json({ count: enriched.length, rooms: enriched });
  } catch (err) {
    res.status(500).json({ error: `Room search failed: ${err.message}` });
  }
});

// GET /api/buildings/:buildingId — detailed building record with all floors and rooms
router.get('/:buildingId', async (req, res) => {
  try {
    const building = await Building.findOne({ buildingId: req.params.buildingId }).lean();
    if (!building) {
      return res.status(404).json({ error: 'Building not found.' });
    }

    const [floors, rooms, location, faculty] = await Promise.all([
      Floor.find({ buildingId: building.buildingId }).sort({ floorNumber: 1 }).lean(),
      Room.find({ buildingId: building.buildingId }).sort({ roomNumber: 1, name: 1 }).lean(),
      Location.findOne({ locationId: building.locationId }).lean(),
      Faculty.find({ buildingId: building.buildingId }).lean()
    ]);

    res.json({
      building,
      location,
      floors,
      rooms,
      verifiedFaculty: faculty.filter((f) => f.verificationStatus === 'Verified')
    });
  } catch (err) {
    res.status(500).json({ error: `Failed to fetch building details: ${err.message}` });
  }
});

// GET /api/buildings/:buildingId/floors/:floorId — floor plan SVG corridors, rooms, nodes & indoor edges
router.get('/:buildingId/floors/:floorId', async (req, res) => {
  try {
    const { buildingId, floorId } = req.params;
    const [building, floor, rooms, nodes, pathways, facultyOnFloor] = await Promise.all([
      Building.findOne({ buildingId }).lean(),
      Floor.findOne({ buildingId, floorId }).lean(),
      Room.find({ buildingId, floorId }).sort({ roomNumber: 1, name: 1 }).lean(),
      GraphNode.find({ buildingId, floorId }).lean(),
      Pathway.find({ buildingId, floorId }).lean(),
      Faculty.find({ buildingId, floorId }).lean()
    ]);

    if (!building || !floor) {
      return res.status(404).json({ error: 'Building or floor not found.' });
    }

    res.json({
      building,
      floor,
      rooms,
      nodes,
      pathways,
      faculty: facultyOnFloor
    });
  } catch (err) {
    res.status(500).json({ error: `Failed to fetch floor layout: ${err.message}` });
  }
});

// POST /api/buildings/:buildingId/floors — Admin/Surveyor adds a new verified/surveyed floor & links vertical access
router.post('/:buildingId/floors', requireRole('admin', 'surveyor'), async (req, res) => {
  try {
    const { buildingId } = req.params;
    const building = await Building.findOne({ buildingId });
    if (!building) {
      return res.status(404).json({ error: 'Building not found.' });
    }

    const floorNumber = Number(req.body?.floorNumber);
    const floorName = String(req.body?.floorName || '').trim();
    if (!Number.isFinite(floorNumber) || !floorName) {
      return res.status(400).json({ error: 'Numeric floorNumber and floorName are required.' });
    }

    const floorId =
      req.body.floorId?.trim() || `${buildingId}_f${floorNumber < 0 ? 'b' + Math.abs(floorNumber) : floorNumber}`;
    const existing = await Floor.findOne({ floorId }).lean();
    if (existing) {
      return res.status(409).json({ error: `Floor "${floorId}" already exists.` });
    }

    const svgWidth = Number(req.body?.svgWidth) || 800;
    const svgHeight = Number(req.body?.svgHeight) || 480;
    const corridors = Array.isArray(req.body?.corridors) && req.body.corridors.length > 0
      ? req.body.corridors
      : [
          {
            id: `${floorId}_corr_main`,
            label: `${floorName} Central Corridor`,
            points: [[120, 240], [680, 240]]
          }
        ];

    const floor = await Floor.create({
      floorId,
      buildingId,
      floorNumber,
      floorName,
      svgWidth,
      svgHeight,
      corridors,
      provenance: {
        source: `Campus Survey Floor Editor (${req.user.username})`,
        verificationStatus: req.body?.verificationStatus || 'Verified',
        lastVerifiedAt: new Date(),
        notes: req.body?.notes || 'Added via Campus Survey Floor Editor'
      }
    });

    // Create central corridor hub node on this floor so rooms can attach cleanly
    const hubNodeId = `${floorId}_hub`;
    const baseLat = building.mainEntranceCoordinates?.latitude ?? building.latitude ?? 13.1682;
    const baseLon = building.mainEntranceCoordinates?.longitude ?? building.longitude ?? 77.5356;

    await GraphNode.create({
      nodeId: hubNodeId,
      name: `${building.officialName} ${floorName} Central Corridor`,
      type: 'corridor_intersection',
      levelType: 'indoor',
      buildingId,
      floorId,
      floorNumber,
      latitude: baseLat,
      longitude: baseLon,
      indoorX: 400,
      indoorY: 240,
      connectedLocationId: building.locationId,
      provenance: {
        source: `Campus Survey Floor Editor (${req.user.username})`,
        verificationStatus: 'Verified',
        verificationMethod: 'Survey Floor Editor',
        confidenceLevel: 'High'
      }
    });

    // Connect vertically via stairs (and optional elevator) to nearest existing floor in this building
    const otherFloors = await Floor.find({ buildingId, floorId: { $ne: floorId } }).sort({ floorNumber: 1 }).lean();
    if (otherFloors.length > 0) {
      let anchorFloor = otherFloors[0];
      let bestDiff = Math.abs(anchorFloor.floorNumber - floorNumber);
      for (const f of otherFloors) {
        const diff = Math.abs(f.floorNumber - floorNumber);
        if (diff < bestDiff) {
          bestDiff = diff;
          anchorFloor = f;
        }
      }

      const anchorNode =
        (await GraphNode.findOne({ buildingId, floorId: anchorFloor.floorId, type: 'staircase' }).lean()) ||
        (await GraphNode.findOne({ buildingId, floorId: anchorFloor.floorId }).lean());

      if (anchorNode) {
        const stairNodeId = `${floorId}_stairs`;
        await GraphNode.create({
          nodeId: stairNodeId,
          name: `${building.officialName} ${floorName} Staircase`,
          type: 'staircase',
          levelType: 'indoor',
          buildingId,
          floorId,
          floorNumber,
          latitude: baseLat,
          longitude: baseLon,
          indoorX: 640,
          indoorY: 240,
          connectedLocationId: building.locationId,
          provenance: {
            source: `Campus Survey Floor Editor (${req.user.username})`,
            verificationStatus: 'Verified',
            verificationMethod: 'Survey Floor Editor',
            confidenceLevel: 'High'
          }
        });

        await Room.create({
          roomId: `${floorId}_room_stairs`,
          buildingId,
          floorId,
          roomNumber: 'STAIRS',
          name: `${floorName} Main Staircase`,
          roomType: 'staircase',
          x: 615,
          y: 120,
          width: 75,
          height: 60,
          graphNodeId: stairNodeId,
          accessibility: { wheelchairAccessible: false, notes: 'Staircase access' },
          provenance: { source: `Survey (${req.user.username})`, verificationStatus: 'Verified', lastVerifiedAt: new Date() }
        });

        await Pathway.create({
          edgeId: `in_${floorId}_hub_stairs`,
          fromNode: hubNodeId,
          toNode: stairNodeId,
          edgeType: 'indoor_corridor',
          buildingId,
          floorId,
          distanceMeters: 12,
          geometry: [[baseLat, baseLon], [baseLat, baseLon]],
          indoorGeometry: [[400, 240], [640, 240]],
          status: 'Open',
          accessibility: { hasStairs: false, hasRamp: false, wheelchairAccessible: true, accessibilityVerified: true },
          provenance: { source: `Survey (${req.user.username})`, verificationStatus: 'Verified' }
        });

        await Pathway.create({
          edgeId: `vert_${anchorFloor.floorId}_to_${floorId}_stairs`,
          fromNode: anchorNode.nodeId,
          toNode: stairNodeId,
          edgeType: 'staircase',
          buildingId,
          floorId: anchorFloor.floorId,
          distanceMeters: Math.max(8, bestDiff * 8),
          geometry: [[anchorNode.latitude, anchorNode.longitude], [baseLat, baseLon]],
          indoorGeometry: [],
          status: 'Open',
          surfaceType: 'staircase',
          highwayType: 'steps',
          accessibility: { hasStairs: true, hasRamp: false, wheelchairAccessible: false, accessibilityVerified: true },
          provenance: { source: `Survey (${req.user.username})`, verificationStatus: 'Verified' }
        });
      }
    }

    const allFloors = await Floor.find({ buildingId }).sort({ floorNumber: 1 }).lean();
    building.floorNames = allFloors.map((f) => f.floorName);
    building.numberOfFloors = allFloors.length;
    await building.save();

    broadcastCampusEvent('building:updated', { buildingId, floorId });
    res.status(201).json({ floor });
  } catch (err) {
    res.status(500).json({ error: `Failed to create floor: ${err.message}` });
  }
});

// POST /api/buildings/:buildingId/floors/:floorId/rooms — Admin/Surveyor adds a room & auto-links indoor graph
router.post('/:buildingId/floors/:floorId/rooms', requireRole('admin', 'surveyor'), async (req, res) => {
  try {
    const { buildingId, floorId } = req.params;
    const [building, floor] = await Promise.all([
      Building.findOne({ buildingId }).lean(),
      Floor.findOne({ buildingId, floorId }).lean()
    ]);

    if (!building || !floor) {
      return res.status(404).json({ error: 'Building or floor not found.' });
    }

    const name = String(req.body?.name || '').trim();
    const roomType = String(req.body?.roomType || 'classroom').trim();
    if (!name) {
      return res.status(400).json({ error: 'Room name is required.' });
    }

    const roomId =
      req.body.roomId?.trim() || `${floorId}_rm_${crypto.randomBytes(3).toString('hex')}`;
    const nodeId = `${roomId}_node`;
    const x = Number.isFinite(Number(req.body?.x)) ? Number(req.body.x) : 260;
    const y = Number.isFinite(Number(req.body?.y)) ? Number(req.body.y) : 130;
    const width = Number(req.body?.width) || 120;
    const height = Number(req.body?.height) || 70;
    const baseLat = building.mainEntranceCoordinates?.latitude ?? building.latitude ?? 13.1682;
    const baseLon = building.mainEntranceCoordinates?.longitude ?? building.longitude ?? 77.5356;

    const existingNodes = await GraphNode.find({ buildingId, floorId }).lean();

    await GraphNode.create({
      nodeId,
      name: `${req.body?.roomNumber ? req.body.roomNumber + ' — ' : ''}${name}`,
      type: ROOM_NODE_TYPE_MAP[roomType] || 'facility',
      levelType: 'indoor',
      buildingId,
      floorId,
      floorNumber: floor.floorNumber,
      latitude: baseLat,
      longitude: baseLon,
      indoorX: x + Math.round(width / 2),
      indoorY: y + Math.round(height / 2),
      connectedLocationId: building.locationId,
      connectedRoomId: roomId,
      provenance: {
        source: `Survey Floor Editor (${req.user.username})`,
        verificationStatus: req.body?.verificationStatus || 'Verified',
        verificationMethod: 'Survey Floor Editor',
        confidenceLevel: 'High'
      }
    });

    const room = await Room.create({
      roomId,
      buildingId,
      floorId,
      roomNumber: String(req.body?.roomNumber || '').trim(),
      name,
      roomType,
      department: String(req.body?.department || '').trim(),
      description: String(req.body?.description || '').trim(),
      aliases: Array.isArray(req.body?.aliases) ? req.body.aliases : [],
      x,
      y,
      width,
      height,
      graphNodeId: nodeId,
      accessibility: {
        wheelchairAccessible: roomType !== 'staircase',
        notes: req.body?.accessibilityNotes || (roomType === 'staircase' ? 'Stairs only' : 'Step-free on floor')
      },
      provenance: {
        source: `Survey Floor Editor (${req.user.username})`,
        verificationStatus: req.body?.verificationStatus || 'Verified',
        lastVerifiedAt: new Date()
      }
    });

    // Auto-connect the new room node to the nearest corridor/hub node on this floor
    if (existingNodes.length > 0) {
      let anchor = existingNodes[0];
      let bestPx = Infinity;
      const cx = x + width / 2;
      const cy = y + height / 2;
      for (const n of existingNodes) {
        const nx = n.indoorX ?? 400;
        const ny = n.indoorY ?? 240;
        const dist = Math.hypot(cx - nx, cy - ny) - (n.type === 'corridor_intersection' ? 40 : 0);
        if (dist < bestPx) {
          bestPx = dist;
          anchor = n;
        }
      }

      const meters = Math.max(3, Math.round(Math.hypot(cx - (anchor.indoorX ?? 400), cy - (anchor.indoorY ?? 240)) / 14));
      await Pathway.create({
        edgeId: `in_${roomId}_link`,
        fromNode: anchor.nodeId,
        toNode: nodeId,
        edgeType: 'room_entrance',
        buildingId,
        floorId,
        distanceMeters: meters,
        geometry: [[baseLat, baseLon], [baseLat, baseLon]],
        indoorGeometry: [
          [anchor.indoorX ?? 400, anchor.indoorY ?? 240],
          [Math.round(cx), Math.round(cy)]
        ],
        status: 'Open',
        surfaceType: 'indoor_tile',
        highwayType: 'corridor',
        accessibility: {
          hasStairs: roomType === 'staircase',
          hasRamp: false,
          wheelchairAccessible: roomType !== 'staircase',
          accessibilityVerified: true
        },
        provenance: {
          source: `Survey Floor Editor (${req.user.username})`,
          verificationStatus: 'Verified'
        }
      });
    }

    // Also link elevators vertically if another floor already has an elevator
    if (roomType === 'elevator') {
      const otherElev = await GraphNode.findOne({
        buildingId,
        floorId: { $ne: floorId },
        type: 'elevator'
      }).lean();
      if (otherElev) {
        const diff = Math.abs((otherElev.floorNumber ?? 0) - floor.floorNumber);
        await Pathway.create({
          edgeId: `elev_${otherElev.floorId}_to_${floorId}`,
          fromNode: otherElev.nodeId,
          toNode: nodeId,
          edgeType: 'elevator',
          buildingId,
          floorId: otherElev.floorId,
          distanceMeters: Math.max(6, diff * 6),
          geometry: [[otherElev.latitude, otherElev.longitude], [baseLat, baseLon]],
          indoorGeometry: [],
          status: 'Open',
          surfaceType: 'elevator',
          highwayType: 'elevator',
          accessibility: {
            hasStairs: false,
            hasRamp: true,
            wheelchairAccessible: true,
            accessibilityVerified: true
          },
          provenance: {
            source: `Survey Floor Editor (${req.user.username})`,
            verificationStatus: 'Verified'
          }
        });
      }
    }

    broadcastCampusEvent('building:updated', { buildingId, floorId, roomId });
    res.status(201).json({ room, nodeId });
  } catch (err) {
    res.status(500).json({ error: `Failed to add room: ${err.message}` });
  }
});

// PUT /api/buildings/:buildingId/floors/:floorId/rooms/:roomId — verify or update existing room metadata
router.put('/:buildingId/floors/:floorId/rooms/:roomId', requireRole('admin', 'surveyor'), async (req, res) => {
  try {
    const room = await Room.findOne({
      buildingId: req.params.buildingId,
      floorId: req.params.floorId,
      roomId: req.params.roomId
    });
    if (!room) {
      return res.status(404).json({ error: 'Room not found.' });
    }

    const allowed = ['roomNumber', 'name', 'roomType', 'department', 'description', 'aliases', 'x', 'y', 'width', 'height'];
    for (const key of allowed) {
      if (req.body?.[key] !== undefined) room[key] = req.body[key];
    }
    if (req.body?.verificationStatus) {
      room.provenance.verificationStatus = req.body.verificationStatus;
      room.provenance.lastVerifiedAt = new Date();
    }
    await room.save();

    if (room.graphNodeId) {
      await GraphNode.updateOne(
        { nodeId: room.graphNodeId },
        {
          name: `${room.roomNumber ? room.roomNumber + ' — ' : ''}${room.name}`,
          ...(req.body?.x != null ? { indoorX: Number(req.body.x) + Math.round(room.width / 2) } : {}),
          ...(req.body?.y != null ? { indoorY: Number(req.body.y) + Math.round(room.height / 2) } : {})
        }
      );
    }

    broadcastCampusEvent('building:updated', {
      buildingId: room.buildingId,
      floorId: room.floorId,
      roomId: room.roomId
    });
    res.json({ room });
  } catch (err) {
    res.status(500).json({ error: `Failed to update room: ${err.message}` });
  }
});

// DELETE /api/buildings/:buildingId/floors/:floorId/rooms/:roomId — Admin deletes a room & unlinks indoor node
router.delete('/:buildingId/floors/:floorId/rooms/:roomId', requireRole('admin'), async (req, res) => {
  try {
    const room = await Room.findOneAndDelete({
      buildingId: req.params.buildingId,
      floorId: req.params.floorId,
      roomId: req.params.roomId
    });
    if (!room) {
      return res.status(404).json({ error: 'Room not found.' });
    }
    if (room.graphNodeId) {
      await GraphNode.deleteOne({ nodeId: room.graphNodeId });
      await Pathway.deleteMany({
        $or: [{ fromNode: room.graphNodeId }, { toNode: room.graphNodeId }]
      });
    }
    broadcastCampusEvent('building:updated', {
      buildingId: room.buildingId,
      floorId: room.floorId,
      roomId: room.roomId
    });
    res.json({ success: true, roomId: room.roomId });
  } catch (err) {
    res.status(500).json({ error: `Failed to delete room: ${err.message}` });
  }
});

export default router;
