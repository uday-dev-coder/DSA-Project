import express from 'express';
import { Building, Faculty, Floor, GraphNode, Pathway, Room } from '../models/index.js';
import { requireRole } from '../middleware/auth.js';
import { broadcastCampusEvent } from '../services/socketHub.js';

const router = express.Router();

function formatCabinStatusLabel(f) {
  if (f.verificationStatus === 'Verified' && f.cabinNumber) {
    return `Verified Cabin ${f.cabinNumber}`;
  }
  if ((f.verificationStatus === 'Provisional' || f.isProvisional) && f.cabinNumber) {
    return `PROVISIONAL — NOT VERIFIED (${f.cabinNumber})`;
  }
  return 'Cabin location not yet verified.';
}

// GET /api/faculty?q=...&school=...&department=...&buildingId=...&floorId=...&status=...&verifiedOnly=true
router.get('/', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const school = req.query.school ? String(req.query.school).trim() : '';
    const department = req.query.department ? String(req.query.department).trim() : '';
    const buildingId = req.query.buildingId ? String(req.query.buildingId).trim() : '';
    const floorId = req.query.floorId ? String(req.query.floorId).trim() : '';
    const status = req.query.status ? String(req.query.status).trim() : '';
    const verifiedOnly = String(req.query.verifiedOnly || '') === 'true';
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));
    const page = Math.max(1, Number(req.query.page) || 1);

    const filter = {};
    if (school && school !== 'All') filter.school = school;
    if (department && department !== 'All') filter.department = department;
    if (buildingId && buildingId !== 'All') filter.buildingId = buildingId;
    if (floorId && floorId !== 'All') filter.floorId = floorId;
    if (verifiedOnly) filter.verificationStatus = 'Verified';
    else if (status && status !== 'All') filter.verificationStatus = status;

    if (q) {
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [
        { name: regex },
        { designation: regex },
        { school: regex },
        { department: regex },
        { cabinNumber: regex },
        { demoZoneName: regex }
      ];
    }

    const [
      total,
      verifiedCount,
      provisionalCount,
      schools,
      departments,
      allBuildings,
      allFloors,
      faculty
    ] = await Promise.all([
      Faculty.countDocuments(filter),
      Faculty.countDocuments({ verificationStatus: 'Verified' }),
      Faculty.countDocuments({ verificationStatus: 'Provisional' }),
      Faculty.distinct('school'),
      Faculty.distinct('department', school && school !== 'All' ? { school } : {}),
      Building.find({}).sort({ officialName: 1 }).lean(),
      Floor.find(buildingId && buildingId !== 'All' ? { buildingId } : {}).sort({ floorNumber: 1 }).lean(),
      Faculty.find(filter)
        .sort({ verificationStatus: 1, name: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
    ]);

    const roomIds = [...new Set(faculty.map((f) => f.roomId).filter(Boolean))];
    const rooms = roomIds.length ? await Room.find({ roomId: { $in: roomIds } }).lean() : [];
    const bMap = new Map(allBuildings.map((b) => [b.buildingId, b]));
    const fMap = new Map(allFloors.map((f) => [f.floorId, f]));
    const rMap = new Map(rooms.map((r) => [r.roomId, r]));

    const enriched = faculty.map((f) => {
      const room = f.roomId ? rMap.get(f.roomId) || null : null;
      const floor = f.floorId ? fMap.get(f.floorId) || null : null;
      const building = f.buildingId ? bMap.get(f.buildingId) || null : null;
      return {
        ...f,
        cabinStatusLabel: formatCabinStatusLabel(f),
        hasRoutableGraphNode: Boolean(floor && (f.graphNodeId || room?.graphNodeId)),
        building,
        floor,
        room
      };
    });

    res.json({
      total,
      verifiedTotal: verifiedCount,
      provisionalTotal: provisionalCount,
      page,
      limit,
      schools: schools.filter(Boolean).sort(),
      departments: departments.filter(Boolean).sort(),
      buildings: allBuildings,
      floors: allFloors,
      faculty: enriched
    });
  } catch (err) {
    res.status(500).json({ error: `Failed to search faculty directory: ${err.message}` });
  }
});

// GET /api/faculty/:facultyId
router.get('/:facultyId', async (req, res) => {
  try {
    const member = await Faculty.findOne({ facultyId: req.params.facultyId }).lean();
    if (!member) {
      return res.status(404).json({ error: 'Faculty member not found.' });
    }

    const [building, floor, room] = await Promise.all([
      member.buildingId ? Building.findOne({ buildingId: member.buildingId }).lean() : Promise.resolve(null),
      member.floorId ? Floor.findOne({ floorId: member.floorId }).lean() : Promise.resolve(null),
      member.roomId ? Room.findOne({ roomId: member.roomId }).lean() : Promise.resolve(null)
    ]);

    res.json({
      faculty: {
        ...member,
        cabinStatusLabel: formatCabinStatusLabel(member),
        hasRoutableGraphNode: Boolean(floor && (member.graphNodeId || room?.graphNodeId))
      },
      building,
      floor,
      room
    });
  } catch (err) {
    res.status(500).json({ error: `Failed to fetch faculty record: ${err.message}` });
  }
});

// PUT /api/faculty/:facultyId/cabin — Admin/Surveyor assigns, reassigns, or verifies a faculty cabin
router.put('/:facultyId/cabin', requireRole('admin', 'surveyor'), async (req, res) => {
  try {
    const member = await Faculty.findOne({ facultyId: req.params.facultyId });
    if (!member) {
      return res.status(404).json({ error: 'Faculty member not found.' });
    }

    const {
      buildingId,
      floorId,
      roomId,
      cabinNumber,
      department,
      demoZoneName,
      verificationStatus = 'Verified'
    } = req.body || {};

    if (!buildingId || !floorId || !cabinNumber) {
      return res.status(400).json({ error: 'buildingId, floorId, and cabinNumber are required.' });
    }

    const cleanCabin = String(cabinNumber).trim();
    const duplicate = await Faculty.findOne({
      facultyId: { $ne: member.facultyId },
      cabinNumber: cleanCabin
    }).lean();
    if (duplicate) {
      return res.status(409).json({
        error: `Cabin ID "${cleanCabin}" is already assigned to ${duplicate.name}. Choose a unique cabin ID.`
      });
    }

    const [building, floor] = await Promise.all([
      Building.findOne({ buildingId }).lean(),
      Floor.findOne({ buildingId, floorId }).lean()
    ]);
    if (!building || !floor) {
      return res.status(404).json({ error: 'Selected building or floor not found.' });
    }

    let targetRoom = roomId ? await Room.findOne({ roomId, buildingId, floorId }) : null;
    if (!targetRoom) {
      const existingByNum = await Room.findOne({ buildingId, floorId, roomNumber: cleanCabin });
      if (existingByNum) {
        targetRoom = existingByNum;
      } else {
        const newRoomId = `${floorId}_cabin_${member.facultyId}`;
        const nodeId = `${newRoomId}_node`;
        const baseLat = building.mainEntranceCoordinates?.latitude ?? building.latitude ?? 13.1682;
        const baseLon = building.mainEntranceCoordinates?.longitude ?? building.longitude ?? 77.5356;

        const floorNodes = await GraphNode.find({ buildingId, floorId }).lean();
        const x = Number.isFinite(Number(req.body?.x)) ? Number(req.body.x) : 520;
        const y = Number.isFinite(Number(req.body?.y)) ? Number(req.body.y) : 110;

        const existingNode = await GraphNode.findOne({ nodeId }).lean();
        if (!existingNode) {
          await GraphNode.create({
            nodeId,
            name: `${cleanCabin} — ${member.name}`,
            type: 'faculty_cabin',
            levelType: 'indoor',
            buildingId,
            floorId,
            floorNumber: floor.floorNumber,
            latitude: baseLat,
            longitude: baseLon,
            indoorX: x + 55,
            indoorY: y + 35,
            connectedLocationId: building.locationId,
            connectedRoomId: newRoomId,
            provenance: {
              source: `Admin Cabin Assignment (${req.user.username})`,
              verificationStatus: verificationStatus === 'Verified' ? 'Verified' : 'Pending verification',
              verificationMethod: 'Admin/Surveyor Verification',
              confidenceLevel: verificationStatus === 'Verified' ? 'High' : 'Low'
            }
          });
        }

        const existingRoom = await Room.findOne({ roomId: newRoomId });
        if (existingRoom) {
          existingRoom.roomNumber = cleanCabin;
          existingRoom.name = `${member.name} Cabin`;
          existingRoom.provenance.verificationStatus = verificationStatus;
          await existingRoom.save();
          targetRoom = existingRoom;
        } else {
          targetRoom = await Room.create({
            roomId: newRoomId,
            buildingId,
            floorId,
            roomNumber: cleanCabin,
            name: `${member.name} Cabin`,
            roomType: 'faculty_cabin',
            department: department || member.department || member.school,
            description: `${member.designation} (${member.school})`,
            aliases: [member.name, cleanCabin],
            x,
            y,
            width: 115,
            height: 68,
            graphNodeId: nodeId,
            accessibility: { wheelchairAccessible: true, notes: 'Indoor floor corridor access' },
            provenance: {
              source: `Admin Cabin Assignment (${req.user.username})`,
              verificationStatus: verificationStatus === 'Verified' ? 'Verified' : 'Provisional',
              lastVerifiedAt: verificationStatus === 'Verified' ? new Date() : null
            }
          });
        }

        const linkEdgeId = `in_${newRoomId}_link`;
        const existingLink = await Pathway.findOne({ edgeId: linkEdgeId }).lean();
        if (!existingLink && floorNodes.length > 0) {
          let anchor = floorNodes[0];
          let best = Infinity;
          for (const n of floorNodes) {
            if (n.nodeId === nodeId) continue;
            const d = Math.hypot((x + 55) - (n.indoorX ?? 400), (y + 35) - (n.indoorY ?? 240));
            if (d < best) {
              best = d;
              anchor = n;
            }
          }
          await Pathway.create({
            edgeId: linkEdgeId,
            fromNode: anchor.nodeId,
            toNode: nodeId,
            edgeType: 'room_entrance',
            buildingId,
            floorId,
            distanceMeters: Math.max(3, Math.round(best / 14)),
            geometry: [[baseLat, baseLon], [baseLat, baseLon]],
            indoorGeometry: [
              [anchor.indoorX ?? 400, anchor.indoorY ?? 240],
              [x + 55, y + 35]
            ],
            status: 'Open',
            surfaceType: 'indoor_tile',
            highwayType: 'corridor',
            accessibility: { hasStairs: false, hasRamp: false, wheelchairAccessible: true, accessibilityVerified: false },
            provenance: { source: `Admin Cabin Assignment (${req.user.username})`, verificationStatus: verificationStatus === 'Verified' ? 'Verified' : 'Pending verification' }
          });
        }
      }
    }

    member.buildingId = buildingId;
    member.floorId = floorId;
    member.roomId = targetRoom.roomId;
    member.graphNodeId = targetRoom.graphNodeId;
    member.cabinNumber = cleanCabin;
    if (department) member.department = department.trim();
    if (demoZoneName !== undefined) {
      member.demoZoneName = String(demoZoneName).trim();
    } else if (verificationStatus === 'Provisional') {
      member.demoZoneName = `Provisional Demo Zone — ${building.officialName} (${floor.floorName})`;
    } else if (verificationStatus === 'Verified') {
      member.demoZoneName = '';
    }
    member.indoorCoordinates = { x: targetRoom.x + targetRoom.width / 2, y: targetRoom.y + targetRoom.height / 2 };
    member.verificationStatus = verificationStatus;
    member.isProvisional = verificationStatus === 'Provisional';
    member.lastVerifiedAt = verificationStatus === 'Verified' ? new Date() : null;
    await member.save();

    broadcastCampusEvent('faculty:verified', {
      facultyId: member.facultyId,
      buildingId,
      floorId,
      roomId: targetRoom.roomId,
      cabinNumber: member.cabinNumber,
      verificationStatus: member.verificationStatus
    });

    res.json({
      faculty: {
        ...member.toObject(),
        cabinStatusLabel: formatCabinStatusLabel(member)
      },
      room: targetRoom,
      building,
      floor
    });
  } catch (err) {
    res.status(500).json({ error: `Failed to assign faculty cabin: ${err.message}` });
  }
});

export default router;
