import express from 'express';
import {
  Building,
  Department,
  Faculty,
  Floor,
  GraphNode,
  Location,
  Pathway,
  Room
} from '../models/index.js';
import { executeCampusRoute, executeMultiStopRoute } from '../services/routeService.js';
import { buildCrowdAdvisory } from '../services/crowdAdvisor.js';

const router = express.Router();

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'to', 'from', 'in', 'on', 'at', 'of', 'for', 'is', 'are',
  'how', 'do', 'i', 'get', 'go', 'can', 'you', 'find', 'show', 'me', 'tell',
  'where', 'which', 'what', 'shortest', 'path', 'route', 'directions', 'way',
  'walk', 'navigate', 'reach', 'please', 'campus', 'building', 'block', 'room',
  'wheelchair', 'avoid', 'stairs', 'prefer', 'ramps', 'accessible', 'my', 'location',
  'current', 'gps', 'here', 'nearest', 'close', 'faculty', 'cabin', 'professor',
  'prof', 'dr', 'sir', 'madam', 'maam', 'teacher', 'department', 'school', 'floor',
  'crowd', 'crowds', 'crowded', 'busy', 'relocate', 'alternate', 'alternative', 'bypass',
  'lunch', 'break', 'morning', 'afternoon', 'evening', 'rush', 'event', 'fest', 'during'
]);

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeQuery(str) {
  return normalizeText(str)
    .split(' ')
    .filter((w) => w.length > 0 && !STOP_WORDS.has(w));
}

function scoreEntityMatch(phrase, candidates) {
  const normPhrase = normalizeText(phrase);
  if (!normPhrase) return 0;
  const tokens = tokenizeQuery(normPhrase);
  let best = 0;

  for (const raw of candidates) {
    const normCand = normalizeText(raw);
    if (!normCand) continue;
    if (normCand === normPhrase) return 1000;
    if (normCand.includes(normPhrase) && normPhrase.length >= 3) {
      best = Math.max(best, 500 + normPhrase.length);
    }
    if (normPhrase.includes(normCand) && normCand.length >= 3) {
      best = Math.max(best, 420 + normCand.length);
    }
    // Single-letter block shortcuts like "k block" / "l block"
    const blockMatch = normPhrase.match(/\b([a-z])\s*block\b/);
    if (blockMatch && normCand.includes(`${blockMatch[1]} block`)) {
      best = Math.max(best, 650);
    }
    if (tokens.length > 0) {
      const candWords = normCand.split(' ');
      let hits = 0;
      for (const tok of tokens) {
        if (candWords.some((cw) => cw === tok || (tok.length >= 3 && cw.includes(tok)))) {
          hits += 1;
        }
      }
      if (hits > 0) {
        const score = hits * 110 - Math.abs(candWords.length - hits) * 4;
        best = Math.max(best, score);
      }
    }
  }
  return best;
}

async function resolveEntityByPhrase(phrase) {
  const clean = normalizeText(phrase);
  if (!clean) return null;

  // Special shortcuts for main gate / entrance
  if (/\b(main gate|main entrance|university entrance|entrance|gate)\b/.test(clean)) {
    const mainLoc = await Location.findOne({ locationId: 'university_entrance' }).lean();
    if (mainLoc) return { kind: 'location', score: 900, location: mainLoc };
  }

  const [locations, rooms, facultyList] = await Promise.all([
    Location.find({}).lean(),
    Room.find({ roomType: { $nin: ['staircase', 'elevator', 'restroom', 'emergency_exit'] } }).lean(),
    Faculty.find({}).limit(700).lean()
  ]);

  let bestLocation = null;
  for (const loc of locations) {
    const s = scoreEntityMatch(clean, [
      loc.officialName,
      loc.locationId.replace(/_/g, ' '),
      ...(loc.alternativeNames || []),
      ...(loc.subFacilities || []).map((sf) => sf.name)
    ]);
    if (s > (bestLocation?.score || 0)) {
      bestLocation = { kind: 'location', score: s, location: loc };
    }
  }

  let bestRoom = null;
  for (const rm of rooms) {
    const s = scoreEntityMatch(clean, [rm.roomNumber, rm.name, rm.department]);
    if (s > (bestRoom?.score || 0)) {
      bestRoom = { kind: 'room', score: s, room: rm };
    }
  }

  let bestFaculty = null;
  for (const fac of facultyList) {
    const s = scoreEntityMatch(clean, [fac.name, fac.cabinNumber]);
    if (s > (bestFaculty?.score || 0)) {
      bestFaculty = { kind: 'faculty', score: s, faculty: fac };
    }
  }

  const candidates = [bestLocation, bestRoom, bestFaculty]
    .filter((c) => c && c.score >= 110)
    .sort((a, b) => b.score - a.score);

  return candidates[0] || null;
}

function detectRequestedTimeSlot(text) {
  const lower = text.toLowerCase();
  if (/\b(lunch|noon)\b/.test(lower)) return 'lunch_break';
  if (/\b(afternoon break|tea break|evening break)\b/.test(lower)) return 'afternoon_break';
  if (/\b(morning break|short break)\b/.test(lower)) return 'morning_break';
  if (/\b(break)\b/.test(lower)) return 'morning_break';
  if (/\b(morning rush|morning)\b/.test(lower)) return 'morning_rush';
  if (/\b(evening|dispersal)\b/.test(lower)) return 'evening_dispersal';
  if (/\b(event|fest|auditorium|gathering|seminar)\b/.test(lower)) return 'campus_event';
  if (/\b(off[- ]?peak|quiet|normal hours)\b/.test(lower)) return 'off_peak';
  return null;
}

function extractPreferences(text) {
  const lower = text.toLowerCase();
  const avoidStairs = /\b(avoid stairs|no stairs|elevator|lift)\b/.test(lower);
  const wheelchairOnly = /\b(wheelchair|step[- ]?free)\b/.test(lower);
  const preferRamps = /\b(ramp|ramps)\b/.test(lower) || wheelchairOnly;
  const avoidCrowds =
    /\b(avoid crowd|avoid crowds|avoid crowded|relocate|bypass crowd|less crowded|quiet route|skip crowd|reroute)\b/.test(
      lower
    );
  const detectedSlot = detectRequestedTimeSlot(lower);
  return {
    avoidStairs: avoidStairs || wheelchairOnly,
    preferRamps,
    wheelchairOnly,
    avoidCrowds: avoidCrowds || Boolean(detectedSlot),
    timeSlot: detectedSlot || 'auto',
    avoidRestricted: true
  };
}

function parseRouteClauses(message) {
  // Handle "from X to Y" or "X to Y" or "to Y"
  const fromTo = message.match(/\bfrom\s+(.+?)\s+\bto\s+(.+?)(?:[?.!]|$)/i);
  if (fromTo) {
    return { startPhrase: fromTo[1].trim(), destPhrase: fromTo[2].trim() };
  }
  const arrowSplit = message.match(/(.+?)\s*(?:->|→)\s*(.+)/);
  if (arrowSplit) {
    return {
      startPhrase: arrowSplit[1].replace(/^(?:route|directions|path)\s*:?\s*/i, '').trim(),
      destPhrase: arrowSplit[2].trim()
    };
  }
  const bareTo = message.match(
    /(?:route|directions|shortest path|how (?:do i |can i |to )?(?:get|go|reach|walk)|navigate|way)\s+(?:to|for)\s+(.+?)(?:[?.!]|$)/i
  );
  if (bareTo) {
    return { startPhrase: null, destPhrase: bareTo[1].trim() };
  }
  const simpleTo = message.match(/^(.+?)\s+\bto\s+(.+?)(?:[?.!]|$)/i);
  if (simpleTo && tokenizeQuery(simpleTo[1]).length > 0) {
    return { startPhrase: simpleTo[1].trim(), destPhrase: simpleTo[2].trim() };
  }
  return null;
}

function formatFacultyStatus(member) {
  if (member.verificationStatus === 'Verified') return 'Verified';
  if (member.verificationStatus === 'Provisional' || member.isProvisional) {
    return 'PROVISIONAL — NOT VERIFIED';
  }
  return member.verificationStatus || 'Pending verification';
}

function parseMultiStopClauses(message) {
  const clean = String(message || '').replace(/[?.!]+$/g, '').trim();
  // Detect "from A to B then C [then D]" or "A to B then C"
  if (!/\b(then|and then|after that)\b/i.test(clean)) return null;
  const parts = clean.split(/\s+(?:and then|then|after that)\s+/i).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;

  const first = parseRouteClauses(parts[0]);
  if (!first?.destPhrase) return null;
  const stopPhrases = [first.destPhrase];
  for (let i = 1; i < parts.length; i++) {
    const cleanedStop = parts[i]
      .replace(/^(?:go to|walk to|head to|visit|to)\s+/i, '')
      .trim();
    if (cleanedStop) stopPhrases.push(cleanedStop);
  }
  return stopPhrases.length >= 2 ? { startPhrase: first.startPhrase || null, stopPhrases } : null;
}

// POST /api/chat — Grounded campus navigation & directory assistant
router.post('/', async (req, res) => {
  try {
    const {
      message,
      userCoordinates = null,
      manualStartId = 'university_entrance',
      context = {}
    } = req.body || {};
    const raw = typeof message === 'string' ? message.trim().slice(0, 500) : '';
    if (!raw) {
      return res.status(400).json({ error: 'Message text is required.' });
    }

    const lower = normalizeText(raw);

    // 0. Multi-turn follow-up: step count for previous route
    if (
      /\b(how many steps|step count|steps is that|steps for that|walking steps)\b/.test(lower) &&
      context?.lastDistanceMeters
    ) {
      const stepsEst = Math.max(1, Math.round(Number(context.lastDistanceMeters) / 0.75));
      return res.json({
        intent: 'route_steps',
        reply: `That route (${Math.round(Number(context.lastDistanceMeters))} m${context.lastLocationName ? ` to ${context.lastLocationName}` : ''}) is approximately ${stepsEst.toLocaleString()} walking steps towards your 10,000-step daily target.`,
        actions: [],
        context,
        suggestions: ['Avoid crowds on this route', 'Avoid stairs on this route', 'Campus stats']
      });
    }

    // 0b. Multi-turn follow-up: floor map for previous destination
    if (
      /\b(floor map|floor plan|show its floor|open floor|indoor map)\b/.test(lower) &&
      context?.lastBuildingId &&
      !parseRouteClauses(raw) &&
      tokenizeQuery(raw).length <= 2
    ) {
      return res.json({
        intent: 'floor_followup',
        reply: `Opening the indoor floor viewer for ${context.lastLocationName || context.lastBuildingId}.`,
        actions: [
          {
            type: 'open_floor',
            label: 'Open Floor Plan',
            buildingId: context.lastBuildingId,
            floorId: context.lastFloorId || null,
            roomId: context.lastRoomId || null
          }
        ],
        context
      });
    }

    // 1. Greeting / Help
    if (/^(hi|hello|hey|good morning|good afternoon|good evening|help|what can you do)$/.test(lower)) {
      return res.json({
        intent: 'help',
        reply:
          'Hi! I am the Presidency Maps Assistant. I can calculate shortest walking routes (including wheelchair/elevator routes), find campus buildings, rooms & floor plans, search the 661 faculty records, and check live pathway closures.',
        suggestions: [
          'Main Gate to School of Management',
          'Avoid stairs to School of Management',
          'Route to L Block Gym',
          'Find MCA faculty cabins',
          'Any closed pathways?'
        ],
        actions: []
      });
    }

    // 2. Time-Based & Event Crowd Hotspots Query
    const isRouteMsg =
      Boolean(parseRouteClauses(raw)) ||
      /\b(route|directions|shortest path|navigate|relocate|alternate|bypass)\b/.test(lower);
    if (
      !isRouteMsg &&
      /\b(crowd|crowded|crowds|busy|peak|lunch break|morning break|afternoon break|morning rush|evening dispersal|event)\b/.test(
        lower
      )
    ) {
      const requestedSlot = detectRequestedTimeSlot(raw) || 'auto';
      const [pathways, locations] = await Promise.all([
        Pathway.find({}).lean(),
        Location.find({}).lean()
      ]);
      const advisory = buildCrowdAdvisory({ timeSlot: requestedSlot, pathways, locations });
      const areaLines =
        advisory.crowdedAreas.length > 0
          ? advisory.crowdedAreas
              .map(
                (a) =>
                  `• ${a.officialName} [${a.level}]: ${a.reason}\n  ↳ Relocation Tip: ${a.relocationTip}`
              )
              .join('\n')
          : 'No scheduled crowd hotspots during this off-peak window.';

      return res.json({
        intent: 'crowd_status',
        reply:
          `${advisory.label} (${advisory.windowText} • ${advisory.provenanceNote}):\n` +
          `${advisory.description}\n\n` +
          areaLines,
        actions: [
          {
            type: 'show_crowd_overlay',
            label: `Show ${advisory.label} Crowds on Map`,
            timeSlot: advisory.timeSlot
          }
        ],
        suggestions: [
          'Relocate route avoiding lunch break crowd to School of Management',
          'Avoid crowd from Main Gate to Central Library',
          'Crowded areas during event'
        ]
      });
    }

    // 3. Live Pathway Status / Closures
    if (/\b(closed|closure|blocked|maintenance|congestion|pathway status|open paths)\b/.test(lower)) {
      const [totalPathways, nonOpen, congested] = await Promise.all([
        Pathway.countDocuments({}),
        Pathway.find({ status: { $ne: 'Open' } }).limit(8).lean(),
        Pathway.find({ congestion: { $in: ['Moderate', 'High'] }, status: 'Open' }).limit(8).lean()
      ]);

      const lines = [
        `Live Campus Network: ${totalPathways} pathways tracked (${nonOpen.length} non-open, ${congested.length} with Moderate/High congestion).`
      ];
      if (nonOpen.length > 0) {
        lines.push(
          `Closed/Restricted: ${nonOpen.map((p) => `${p.edgeId} (${p.status})`).join(', ')}. Dijkstra automatically routes around closed edges.`
        );
      } else {
        lines.push('All campus pathways are currently Open.');
      }
      if (congested.length > 0) {
        lines.push(
          `Congestion notices: ${congested.map((p) => `${p.edgeId} (${p.congestion})`).join(', ')}.`
        );
      }

      return res.json({
        intent: 'pathway_status',
        reply: lines.join('\n\n'),
        actions: [],
        suggestions: ['Main Gate to School of Management', 'Campus stats']
      });
    }

    // 3. Campus Dataset Statistics
    if (/\b(stats|statistics|how many|summary|overview|dataset|database)\b/.test(lower)) {
      const [locs, blds, flrs, rms, facTotal, facVerified, facProv, nodes, pws] = await Promise.all([
        Location.countDocuments({}),
        Building.countDocuments({}),
        Floor.countDocuments({}),
        Room.countDocuments({}),
        Faculty.countDocuments({}),
        Faculty.countDocuments({ verificationStatus: 'Verified' }),
        Faculty.countDocuments({ $or: [{ verificationStatus: 'Provisional' }, { isProvisional: true }] }),
        GraphNode.countDocuments({}),
        Pathway.countDocuments({})
      ]);

      return res.json({
        intent: 'stats',
        reply:
          `Live Presidency Maps Database Counts:\n` +
          `• Locations: ${locs}  |  Buildings: ${blds}  |  Floors: ${flrs}\n` +
          `• Rooms & Vertical Links: ${rms}\n` +
          `• Faculty Records: ${facTotal} (${facVerified} Verified, ${facProv} Provisional demo cabins)\n` +
          `• Routing Graph: ${nodes} GraphNodes & ${pws} Pathways`,
        actions: [],
        suggestions: ['Any closed pathways?', 'Find MCA faculty cabins']
      });
    }

    // 4a. Multi-Stop Route Intent (e.g. "Main Gate to Library then School of Management")
    const multiClauses = parseMultiStopClauses(raw);
    if (multiClauses) {
      const preferences = extractPreferences(raw);
      const stops = [];
      for (const sp of multiClauses.stopPhrases.slice(0, 5)) {
        const m = await resolveEntityByPhrase(sp);
        if (!m) {
          return res.json({
            intent: 'route_not_found',
            reply: `I couldn't match multi-stop waypoint "${sp}" to a campus building or room.`,
            actions: [],
            suggestions: ['Main Gate to Central Library then School of Management']
          });
        }
        stops.push({
          destinationLocationId: m.kind === 'location' ? m.location.locationId : undefined,
          destinationRoomId: m.kind === 'room' ? m.room.roomId : undefined,
          destinationFacultyId: m.kind === 'faculty' ? m.faculty.facultyId : undefined,
          allowProvisionalDemo: Boolean(m.faculty?.isProvisional)
        });
      }

      let mStartId = manualStartId || 'university_entrance';
      let mStartCoords = null;
      let mStartLabel = null;
      if (
        multiClauses.startPhrase &&
        /\b(my location|current location|gps|here)\b/i.test(multiClauses.startPhrase) &&
        userCoordinates?.latitude != null
      ) {
        mStartId = null;
        mStartCoords = userCoordinates;
        mStartLabel = 'Your Live GPS Position';
      } else if (multiClauses.startPhrase) {
        const sm = await resolveEntityByPhrase(multiClauses.startPhrase);
        if (sm?.kind === 'location') mStartId = sm.location.locationId;
      }

      const multiExec = await executeMultiStopRoute({
        startLocationId: mStartCoords ? undefined : mStartId,
        startCoordinates: mStartCoords || undefined,
        startLabel: mStartLabel || undefined,
        stops,
        preferences
      });

      if (!multiExec.ok) {
        return res.json({
          intent: 'route_blocked',
          reply: multiExec.error || 'Could not compute multi-stop route.',
          actions: []
        });
      }

      const mrp = multiExec.routePayload;
      const legLines = (mrp.legs || [])
        .map((l) => `  ${l.legIndex + 1}. ${l.fromName} → ${l.toName} (${Math.round(l.distanceMeters)} m, ~${l.estimatedMinutes} min)`)
        .join('\n');

      return res.json({
        intent: 'route_computed',
        reply:
          `Multi-Stop Dijkstra Route (${mrp.stopCount} stops):\n` +
          `• Total: ${Math.round(mrp.totalDistanceMeters)} m (~${mrp.estimatedMinutes} min walk)\n` +
          legLines,
        actions: [
          {
            type: 'apply_route',
            label: 'Show Multi-Stop Route on Map',
            startLocationId: mStartCoords ? null : mStartId,
            destinationLocationId: mrp.destination?.locationId || null,
            preferences,
            route: mrp
          }
        ],
        context: {
          lastLocationId: mrp.destination?.locationId || null,
          lastLocationName: multiExec.destLabel,
          lastBuildingId: mrp.targetBuildingId || mrp.destination?.locationId || null,
          lastFloorId: mrp.targetFloorId || null,
          lastRoomId: mrp.targetRoom?.roomId || null,
          lastDistanceMeters: mrp.totalDistanceMeters
        },
        suggestions: ['How many steps is that?', 'Avoid crowds on this route']
      });
    }

    // 4b. Route / Navigation Intent (with multi-turn pronoun follow-up)
    const routeClauses = parseRouteClauses(raw);
    const hasRouteKeyword =
      Boolean(routeClauses) ||
      /\b(route|directions|shortest path|navigate|wheelchair|avoid stairs|prefer ramps|relocate|avoid crowd|take me there)\b/.test(
        lower
      );

    if (hasRouteKeyword) {
      const preferences = extractPreferences(raw);
      const startPhrase = routeClauses?.startPhrase || null;
      let destPhrase = routeClauses?.destPhrase || raw;
      const isFollowupPronoun =
        /\b(there|this route|that route|same place|this building|that building|it)\b/.test(lower) &&
        !routeClauses?.destPhrase;

      let destMatch = await resolveEntityByPhrase(destPhrase);
      if (!destMatch && (isFollowupPronoun || tokenizeQuery(raw).length === 0) && context?.lastLocationId) {
        const prevLoc = await Location.findOne({ locationId: context.lastLocationId }).lean();
        if (prevLoc) {
          destMatch = { kind: 'location', score: 900, location: prevLoc };
        }
      }
      if (!destMatch && isFollowupPronoun && context?.lastRoomId) {
        const prevRoom = await Room.findOne({ roomId: context.lastRoomId }).lean();
        if (prevRoom) {
          destMatch = { kind: 'room', score: 900, room: prevRoom };
        }
      }
      if (!destMatch) {
        return res.json({
          intent: 'route_not_found',
          reply: `I couldn't match a campus building, room, or faculty cabin for "${destPhrase}". Try a building name like "School of Management", "Central Library", "K Block", or "L Block Gym".`,
          actions: [],
          suggestions: ['Main Gate to School of Management', 'Route to L Block Gym']
        });
      }

      // If destination is a provisional faculty member, preserve confirmation guard!
      if (destMatch.kind === 'faculty') {
        const fac = destMatch.faculty;
        const [bld, flr] = await Promise.all([
          fac.buildingId ? Building.findOne({ buildingId: fac.buildingId }).lean() : null,
          fac.floorId ? Floor.findOne({ floorId: fac.floorId }).lean() : null
        ]);
        const statusLbl = formatFacultyStatus(fac);
        return res.json({
          intent: 'faculty_route',
          reply:
            `${fac.name} (${fac.designation || 'Faculty'}, ${fac.department || fac.school})\n` +
            `• Location: ${bld?.officialName || fac.demoZoneName || fac.buildingId || 'Pending'} — ${flr?.floorName || fac.floorId || 'Pending'}\n` +
            `• Cabin ID: ${fac.cabinNumber || 'Unassigned'} (${statusLbl})\n` +
            (fac.verificationStatus === 'Provisional' || fac.isProvisional
              ? 'Note: Provisional cabins require your confirmation before drawing the demo route.'
              : 'Ready to calculate verified shortest path.'),
          actions: [
            {
              type: 'view_faculty',
              label: 'View on Map',
              faculty: { ...fac, building: bld, floor: flr }
            },
            {
              type: 'navigate_faculty',
              label: 'Cabin Directions',
              faculty: { ...fac, building: bld, floor: flr }
            }
          ]
        });
      }

      // Resolve start location or GPS
      let startLocationId = manualStartId || 'university_entrance';
      let startCoordinates = null;
      let startLabel = null;

      if (
        startPhrase &&
        /\b(my location|current location|gps|here)\b/i.test(startPhrase) &&
        userCoordinates?.latitude != null &&
        userCoordinates?.longitude != null
      ) {
        startLocationId = null;
        startCoordinates = userCoordinates;
        startLabel = 'Your Live GPS Position';
      } else if (startPhrase && !/\b(my location|current location|gps|here)\b/i.test(startPhrase)) {
        const startMatch = await resolveEntityByPhrase(startPhrase);
        if (startMatch?.kind === 'location') {
          startLocationId = startMatch.location.locationId;
        } else if (startMatch?.kind === 'room') {
          const sb = await Building.findOne({ buildingId: startMatch.room.buildingId }).lean();
          if (sb?.locationId) startLocationId = sb.locationId;
        }
      } else if (
        !startPhrase &&
        /\b(my location|current location|from gps)\b/i.test(raw) &&
        userCoordinates?.latitude != null &&
        userCoordinates?.longitude != null
      ) {
        startLocationId = null;
        startCoordinates = userCoordinates;
        startLabel = 'Your Live GPS Position';
      }

      const routeRequest = {
        startLocationId: startCoordinates ? undefined : startLocationId,
        startCoordinates: startCoordinates || undefined,
        startLabel: startLabel || undefined,
        destinationLocationId: destMatch.kind === 'location' ? destMatch.location.locationId : undefined,
        destinationRoomId: destMatch.kind === 'room' ? destMatch.room.roomId : undefined,
        preferences
      };

      const exec = await executeCampusRoute(routeRequest);
      if (!exec.ok) {
        return res.json({
          intent: 'route_blocked',
          reply: exec.error || 'Could not compute a route with the current accessibility or closure filters.',
          actions: []
        });
      }

      const rp = exec.routePayload;
      const accessNote = preferences.wheelchairOnly
        ? ' (Verified Wheelchair-Accessible)'
        : preferences.avoidStairs
          ? ' (Avoid Stairs / Elevator)'
          : preferences.preferRamps
            ? ' (Ramp-Preferred)'
            : '';
      const crowdNote = rp.crowdRelocation?.relocated
        ? ` [Relocated around ${rp.crowdRelocation.avoidedCrowdedEdges.length} ${rp.crowdContext?.label || ''} bottleneck(s)]`
        : preferences.avoidCrowds
          ? ` [${rp.crowdContext?.label || 'Crowd-Aware'} Checked]`
          : '';

      const actions = [
        {
          type: 'apply_route',
          label: 'Show Route on Map',
          startLocationId: startCoordinates ? null : startLocationId,
          destinationLocationId: rp.destination?.locationId || null,
          destinationRoom: rp.targetRoom
            ? {
                roomId: rp.targetRoom.roomId,
                buildingId: rp.targetRoom.buildingId,
                floorId: rp.targetRoom.floorId,
                label: exec.destLabel
              }
            : null,
          preferences,
          route: rp
        }
      ];

      if (rp.isMultiLevel && rp.targetBuildingId && rp.targetFloorId) {
        actions.push({
          type: 'open_floor',
          label: 'Open Floor Plan',
          buildingId: rp.targetBuildingId,
          floorId: rp.targetFloorId,
          roomId: rp.targetRoom?.roomId || null
        });
      }

      const altList = rp.alternativeRoutes || [];
      const altSummary =
        altList.length > 1
          ? `\n• Alternate Paths Found (${altList.length} options): ` +
            altList
              .slice(1)
              .map(
                (opt) =>
                  `${opt.title} (${Math.round(opt.totalDistanceMeters)} m, ~${opt.estimatedMinutes} min)`
              )
              .join(' | ')
          : '';

      return res.json({
        intent: 'route_computed',
        reply:
          `Shortest Dijkstra Route${accessNote}${crowdNote}:\n` +
          `• From: ${exec.resolvedStartName}\n` +
          `• To: ${exec.destLabel}\n` +
          `• Distance: ${Math.round(rp.totalDistanceMeters)} m (~${rp.estimatedMinutes} min walk, ${rp.segmentCount} segments)` +
          altSummary +
          (rp.crowdRelocation?.relocated
            ? `\n• Crowd Relocation: Avoided ${rp.crowdRelocation.avoidedCrowdedEdges.length} congested segment(s) during ${rp.crowdContext?.label} (+${rp.crowdRelocation.detourMeters} m alternate detour).`
            : '') +
          (rp.isMultiLevel && rp.floorTransitions?.length
            ? `\n• Floor Transitions: ${rp.floorTransitions.map((t) => `${t.type} (${t.fromName} → ${t.toName})`).join(', ')}`
            : ''),
        actions,
        context: {
          lastLocationId: rp.destination?.locationId || null,
          lastLocationName: exec.destLabel,
          lastBuildingId: rp.targetBuildingId || rp.destination?.locationId || null,
          lastFloorId: rp.targetFloorId || null,
          lastRoomId: rp.targetRoom?.roomId || null,
          lastDistanceMeters: rp.totalDistanceMeters
        },
        suggestions: [
          'How many steps is that?',
          'Avoid stairs on this route',
          'Avoid lunch break crowd on this route'
        ]
      });
    }

    // 5. Faculty Search Intent
    const wantsFaculty = /\b(faculty|professor|prof|cabin|cabins|hod|dean|teacher|who is)\b/.test(lower);
    const rawTokens = tokenizeQuery(raw);

    // Expand department/school aliases (e.g. MCA -> Presidency School of Management, CSE -> Computer Science)
    const SCHOOL_ALIAS_MAP = {
      mca: 'Presidency School of Management',
      mba: 'Presidency School of Management',
      bba: 'Presidency School of Management',
      som: 'Presidency School of Management',
      bca: 'Presidency School of Information Science',
      psis: 'Presidency School of Information Science',
      cse: 'Presidency School of Computer Science & Engineering',
      ise: 'Presidency School of Computer Science & Engineering',
      soe: 'Presidency School of Engineering',
      psolas: 'Presidency School of Liberal Arts & Sciences',
      solas: 'Presidency School of Liberal Arts & Sciences'
    };

    const expandedTerms = [...rawTokens];
    for (const tok of rawTokens) {
      if (SCHOOL_ALIAS_MAP[tok]) expandedTerms.push(SCHOOL_ALIAS_MAP[tok]);
    }
    if (rawTokens.length > 0) {
      const tokenRegex = new RegExp(rawTokens.map(escapeRegex).join('|'), 'i');
      const matchedDepts = await Department.find({
        $or: [{ shortName: tokenRegex }, { aliases: tokenRegex }, { name: tokenRegex }]
      }).lean();
      for (const d of matchedDepts) {
        if (d.schoolName) expandedTerms.push(d.schoolName);
      }
    }

    const searchRegex =
      expandedTerms.length > 0 ? new RegExp([...new Set(expandedTerms)].map(escapeRegex).join('|'), 'i') : null;

    if (wantsFaculty) {
      const facQuery = searchRegex
        ? {
            $or: [
              { name: searchRegex },
              { school: searchRegex },
              { department: searchRegex },
              { programmeArea: searchRegex },
              { cabinNumber: searchRegex },
              { demoZoneName: searchRegex }
            ]
          }
        : {};

      const scorePhrase = [...new Set([raw, ...expandedTerms])].join(' ');
      // Score matches by how many query tokens match
      const pool = await Faculty.find(facQuery).limit(80).lean();
      const ranked = pool
        .map((f) => ({
          f,
          score: scoreEntityMatch(scorePhrase, [
            f.name,
            f.department,
            f.school,
            f.programmeArea,
            f.cabinNumber,
            f.designation
          ])
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 4)
        .map((x) => x.f);

      if (ranked.length === 0) {
        return res.json({
          intent: 'faculty_empty',
          reply: `No matching faculty records were found for "${raw}". Try searching by faculty name, department (e.g. MCA, CSE), or school.`,
          actions: [{ type: 'open_tab', label: 'Open Faculty Directory', tab: 'faculty' }]
        });
      }

      const bldIds = [...new Set(ranked.map((f) => f.buildingId).filter(Boolean))];
      const flrIds = [...new Set(ranked.map((f) => f.floorId).filter(Boolean))];
      const [blds, flrs] = await Promise.all([
        Building.find({ buildingId: { $in: bldIds } }).lean(),
        Floor.find({ floorId: { $in: flrIds } }).lean()
      ]);
      const bMap = new Map(blds.map((b) => [b.buildingId, b]));
      const fMap = new Map(flrs.map((fl) => [fl.floorId, fl]));

      const lines = [`Found ${ranked.length} matching faculty record(s):`];
      const actions = [];
      for (const fac of ranked) {
        const b = bMap.get(fac.buildingId) || null;
        const fl = fMap.get(fac.floorId) || null;
        const st = formatFacultyStatus(fac);
        lines.push(
          `• ${fac.name} (${fac.department || fac.school}) — ${b?.officialName || fac.demoZoneName || 'Unassigned'}, ${fl?.floorName || '—'}, Cabin ${fac.cabinNumber || '—'} [${st}]`
        );
        actions.push({
          type: 'navigate_faculty',
          label: `Route: ${fac.name.split(' ').slice(0, 3).join(' ')}`,
          faculty: { ...fac, building: b, floor: fl }
        });
      }

      return res.json({
        intent: 'faculty_results',
        reply: lines.join('\n'),
        actions
      });
    }

    // 6. General Location / Room / Category Lookup Fallback
    const entity = await resolveEntityByPhrase(raw);
    if (entity?.kind === 'location') {
      const loc = entity.location;
      const status = loc.provenance?.verificationStatus || 'Pending verification';
      const bld = await Building.findOne({ $or: [{ locationId: loc.locationId }, { buildingId: loc.locationId }] }).lean();
      const firstFloor = bld ? await Floor.findOne({ buildingId: bld.buildingId }).sort({ floorNumber: 1 }).lean() : null;

      const actions = [
        { type: 'view_location', label: 'View on Map', location: loc },
        { type: 'route_to_location', label: 'Directions Here', location: loc }
      ];
      if (bld && firstFloor) {
        actions.push({
          type: 'open_floor',
          label: 'Indoor Floor Map',
          buildingId: bld.buildingId,
          floorId: firstFloor.floorId,
          roomId: null
        });
      }

      return res.json({
        intent: 'location_info',
        reply:
          `${loc.officialName} (${loc.category} • ${status})\n` +
          (loc.description ? `${loc.description}\n` : '') +
          (loc.latitude != null ? `Coordinates: ${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)}` : 'Coordinates pending verification.'),
        actions,
        context: {
          lastLocationId: loc.locationId,
          lastLocationName: loc.officialName,
          lastBuildingId: bld?.buildingId || null,
          lastFloorId: firstFloor?.floorId || null
        },
        suggestions: ['Take me there', bld && firstFloor ? 'Show its floor map' : 'Any closed pathways?']
      });
    }

    if (entity?.kind === 'room') {
      const rm = entity.room;
      const [bld, flr] = await Promise.all([
        Building.findOne({ buildingId: rm.buildingId }).lean(),
        Floor.findOne({ floorId: rm.floorId }).lean()
      ]);
      const loc = await Location.findOne({ locationId: bld?.locationId || rm.buildingId }).lean();
      return res.json({
        intent: 'room_info',
        reply:
          `${rm.roomNumber ? `${rm.roomNumber} — ` : ''}${rm.name}\n` +
          `• Building: ${bld?.officialName || rm.buildingId}\n` +
          `• Floor: ${flr?.floorName || rm.floorId}` +
          (rm.department ? `\n• Department: ${rm.department}` : ''),
        actions: [
          {
            type: 'open_floor',
            label: 'Open Floor Plan',
            buildingId: rm.buildingId,
            floorId: rm.floorId,
            roomId: rm.roomId
          },
          ...(loc
            ? [
                {
                  type: 'route_to_room',
                  label: 'Directions to Room',
                  room: rm,
                  building: bld,
                  floor: flr
                }
              ]
            : [])
        ]
      });
    }

    if (entity?.kind === 'faculty') {
      const fac = entity.faculty;
      const [bld, flr] = await Promise.all([
        fac.buildingId ? Building.findOne({ buildingId: fac.buildingId }).lean() : null,
        fac.floorId ? Floor.findOne({ floorId: fac.floorId }).lean() : null
      ]);
      return res.json({
        intent: 'faculty_results',
        reply:
          `${fac.name} (${fac.designation || 'Faculty'}, ${fac.department || fac.school})\n` +
          `• Building: ${bld?.officialName || fac.demoZoneName || 'Unassigned'} — ${flr?.floorName || '—'}\n` +
          `• Cabin: ${fac.cabinNumber || 'Unassigned'} [${formatFacultyStatus(fac)}]`,
        actions: [
          { type: 'view_faculty', label: 'View on Map', faculty: { ...fac, building: bld, floor: flr } },
          { type: 'navigate_faculty', label: 'Cabin Directions', faculty: { ...fac, building: bld, floor: flr } }
        ]
      });
    }

    return res.json({
      intent: 'fallback',
      reply:
        `I couldn't find an exact verified or provisional campus match for "${raw}".\n` +
        `Try asking for a route ("Main Gate to K Block"), a faculty member or department ("Find MCA faculty cabins"), or live status ("Any closed pathways?").`,
      actions: [],
      suggestions: [
        'Main Gate to School of Management',
        'Avoid stairs to School of Management',
        'Find MCA faculty cabins',
        'Any closed pathways?'
      ]
    });
  } catch (err) {
    res.status(500).json({ error: `Assistant error: ${err.message}` });
  }
});

export default router;
