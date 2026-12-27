import express from 'express';
import crypto from 'crypto';
import { DailyStepLog, Location, Pathway, PathwayReport, User } from '../models/index.js';
import { buildCrowdAdvisory } from '../services/crowdAdvisor.js';
import { getIstDateKey } from './steps.js';
import { broadcastCampusEvent } from '../services/socketHub.js';

const router = express.Router();

// GET /api/campus/pulse — Real-time campus operations, gate guide, closures & step community board
router.get('/', async (req, res) => {
  try {
    const timeSlot = req.query.timeSlot ? String(req.query.timeSlot) : 'auto';
    const dateKey = getIstDateKey();

    const [pathways, locations, recentReports, pendingReportCount, todayStepLogs, usersList] =
      await Promise.all([
        Pathway.find({}).lean(),
        Location.find({}).lean(),
        PathwayReport.find({})
          .sort({ createdAt: -1 })
          .limit(6)
          .select('reportId reportType targetLocationId targetPathwayId status suggestedStatus createdAt -_id')
          .lean(),
        PathwayReport.countDocuments({ status: 'Pending' }),
        DailyStepLog.find({ dateKey }).sort({ steps: -1 }).limit(25).lean(),
        User.find({ role: { $in: ['student', 'faculty'] } })
          .select('username displayName role department -_id')
          .lean()
      ]);

    const outdoorPathways = pathways.filter((p) => !p.floorId);
    const openCount = outdoorPathways.filter((p) => p.status === 'Open').length;
    const closedOrMaint = outdoorPathways.filter((p) =>
      ['Closed', 'Under Maintenance', 'Temporarily Blocked'].includes(p.status)
    );
    const restricted = outdoorPathways.filter((p) => p.status === 'Restricted');
    const congested = outdoorPathways.filter(
      (p) => p.status === 'Open' && ['Moderate', 'High'].includes(p.congestion)
    );

    const advisory = buildCrowdAdvisory({ timeSlot, pathways, locations });

    const gates = locations
      .filter((l) => l.category === 'Entrance' && l.latitude != null && l.longitude != null)
      .map((g) => ({
        locationId: g.locationId,
        officialName: g.officialName,
        description: g.description,
        openingHours: g.openingHours || 'Campus Hours',
        latitude: g.latitude,
        longitude: g.longitude
      }));

    const parking = locations
      .filter((l) => l.category === 'Parking')
      .map((p) => ({
        locationId: p.locationId,
        officialName: p.officialName,
        mapped: p.latitude != null && p.longitude != null,
        verificationStatus: p.provenance?.verificationStatus || 'Pending verification'
      }));

    const userMap = new Map(usersList.map((u) => [u.username, u]));
    const leaderboard = todayStepLogs
      .map((log, idx) => {
        const u = userMap.get(log.username);
        const rawName = u?.displayName || log.username;
        const firstPart = rawName.split(' ').slice(0, 2).join(' ');
        return {
          rank: idx + 1,
          displayName: firstPart,
          role: u?.role || 'member',
          department: u?.department || '',
          steps: log.steps || 0,
          targetSteps: log.targetSteps || 10000,
          goalReached: (log.steps || 0) >= (log.targetSteps || 10000)
        };
      })
      .slice(0, 5);

    const totalCommunitySteps = todayStepLogs.reduce((acc, l) => acc + (l.steps || 0), 0);

    res.json({
      generatedAt: new Date().toISOString(),
      dateKey,
      network: {
        totalOutdoorPathways: outdoorPathways.length,
        openCount,
        closedCount: closedOrMaint.length,
        restrictedCount: restricted.length,
        congestedCount: congested.length,
        alerts: [...closedOrMaint, ...restricted].slice(0, 8).map((p) => ({
          edgeId: p.edgeId,
          status: p.status,
          fromNode: p.fromNode,
          toNode: p.toNode
        }))
      },
      pendingReportCount,
      recentReports,
      crowd: {
        timeSlot: advisory.timeSlot,
        label: advisory.label,
        windowText: advisory.windowText,
        clockTimeIst: advisory.clockTimeIst,
        crowdedAreas: advisory.crowdedAreas
      },
      gates,
      parking,
      communitySteps: {
        totalStepsToday: totalCommunitySteps,
        activeWalkersToday: todayStepLogs.length,
        leaderboard
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/campus/pulse/checkin — Quick 1-tap crowd/blockage report for real-world campus awareness
router.post('/checkin', async (req, res) => {
  try {
    const {
      locationId = null,
      statusType = 'Crowded Area',
      latitude = null,
      longitude = null,
      notes = ''
    } = req.body || {};

    const TYPE_MAP = {
      'Crowded Area': 'Congestion',
      Congestion: 'Congestion',
      'Blocked Pathway': 'Blocked Pathway',
      'Access Verified': 'Other',
      Maintenance: 'Under Maintenance'
    };
    const cleanType = TYPE_MAP[statusType] || 'Congestion';

    const report = await PathwayReport.create({
      reportId: `chk_${crypto.randomBytes(5).toString('hex')}`,
      reportType: cleanType,
      targetLocationId: locationId || null,
      latitude: typeof latitude === 'number' ? latitude : null,
      longitude: typeof longitude === 'number' ? longitude : null,
      description: notes ? String(notes).trim().slice(0, 240) : `Quick live check-in: ${statusType}`,
      reporterName: 'Campus Field Check-in',
      suggestedStatus: cleanType === 'Blocked Pathway' ? 'Temporarily Blocked' : 'Open',
      status: 'Pending'
    });

    broadcastCampusEvent('report:submitted', {
      reportId: report.reportId,
      reportType: report.reportType,
      status: report.status
    });

    res.status(201).json({
      reportId: report.reportId,
      message: 'Live campus check-in logged for administrator review.'
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
