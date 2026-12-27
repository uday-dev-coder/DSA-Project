import express from 'express';
import { DailyStepLog, User } from '../models/index.js';
import { extractPortalUser } from '../middleware/auth.js';

const router = express.Router();

export const AVERAGE_STRIDE_METERS = 0.75;
export const DEFAULT_DAILY_STEP_TARGET = 10000;

export function getIstDateKey(now = new Date()) {
  const istTime = new Date(now.getTime() + 330 * 60 * 1000);
  return istTime.toISOString().slice(0, 10);
}

export function distanceToSteps(distanceMeters) {
  const meters = Number(distanceMeters);
  if (!Number.isFinite(meters) || meters <= 0) return 0;
  return Math.max(1, Math.round(meters / AVERAGE_STRIDE_METERS));
}

function formatStepSummary(doc, fallbackTarget = DEFAULT_DAILY_STEP_TARGET, history = []) {
  const steps = Math.max(0, Math.round(doc?.steps || 0));
  const targetSteps = Math.max(500, Math.round(doc?.targetSteps || fallbackTarget || DEFAULT_DAILY_STEP_TARGET));
  const distanceMeters = Math.max(0, Math.round(doc?.distanceMeters || 0));
  const progressPercent = Math.min(100, Math.round((steps / targetSteps) * 100));
  const remainingSteps = Math.max(0, targetSteps - steps);

  return {
    dateKey: doc?.dateKey || getIstDateKey(),
    steps,
    distanceMeters,
    targetSteps,
    progressPercent,
    remainingSteps,
    goalReached: steps >= targetSteps,
    strideMeters: AVERAGE_STRIDE_METERS,
    walks: (doc?.walks || []).slice(-10).reverse(),
    history
  };
}

// GET /api/steps/today — Get today's daily step count & target for logged-in user (or visitor defaults)
router.get('/today', async (req, res) => {
  try {
    const dateKey = getIstDateKey();
    const portalUser = extractPortalUser(req);
    if (!portalUser) {
      return res.json({
        persistedInDb: false,
        role: 'visitor',
        ...formatStepSummary({ dateKey, steps: 0, distanceMeters: 0, targetSteps: DEFAULT_DAILY_STEP_TARGET })
      });
    }

    const userDoc = await User.findOne({ username: portalUser.username }).lean();
    const goal = userDoc?.dailyStepGoal || DEFAULT_DAILY_STEP_TARGET;

    let log = await DailyStepLog.findOne({ username: portalUser.username, dateKey }).lean();
    if (!log) {
      log = await DailyStepLog.create({
        username: portalUser.username,
        dateKey,
        steps: 0,
        distanceMeters: 0,
        targetSteps: goal,
        walks: []
      });
    }

    const history = await DailyStepLog.find({ username: portalUser.username })
      .sort({ dateKey: -1 })
      .limit(7)
      .select('dateKey steps targetSteps distanceMeters -_id')
      .lean();

    res.json({
      persistedInDb: true,
      role: portalUser.role,
      username: portalUser.username,
      ...formatStepSummary(log, goal, history)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/steps/target — Fix/update daily walking step target (e.g., 10,000 steps)
router.put('/target', async (req, res) => {
  try {
    const targetSteps = Math.round(Number(req.body?.targetSteps));
    if (!Number.isFinite(targetSteps) || targetSteps < 500 || targetSteps > 100000) {
      return res.status(400).json({
        error: 'Daily step target must be between 500 and 100,000 steps.'
      });
    }

    const dateKey = getIstDateKey();
    const portalUser = extractPortalUser(req);
    if (!portalUser) {
      return res.json({
        persistedInDb: false,
        role: 'visitor',
        ...formatStepSummary({ dateKey, steps: 0, distanceMeters: 0, targetSteps })
      });
    }

    await User.updateOne({ username: portalUser.username }, { $set: { dailyStepGoal: targetSteps } });
    const updated = await DailyStepLog.findOneAndUpdate(
      { username: portalUser.username, dateKey },
      { $set: { targetSteps }, $setOnInsert: { steps: 0, distanceMeters: 0, walks: [] } },
      { upsert: true, new: true }
    ).lean();

    res.json({
      persistedInDb: true,
      role: portalUser.role,
      username: portalUser.username,
      ...formatStepSummary(updated, targetSteps)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/steps/log — Record walking steps from a campus route or live GPS segment
router.post('/log', async (req, res) => {
  try {
    const {
      distanceMeters = 0,
      steps: rawSteps = null,
      label = 'Campus Walk',
      source = 'route'
    } = req.body || {};

    const cleanDistance = Math.max(0, Math.round(Number(distanceMeters) || 0));
    const computedSteps =
      rawSteps != null && Number.isFinite(Number(rawSteps))
        ? Math.round(Number(rawSteps))
        : distanceToSteps(cleanDistance);

    if (!Number.isFinite(computedSteps) || computedSteps < 1 || computedSteps > 50000) {
      return res.status(400).json({
        error: 'Valid walking distance or step count (1 – 50,000 per entry) is required.'
      });
    }

    const validSource = ['route', 'gps', 'manual_log'].includes(source) ? source : 'route';
    const cleanLabel = String(label || 'Campus Walk').trim().slice(0, 140);
    const dateKey = getIstDateKey();

    const portalUser = extractPortalUser(req);
    if (!portalUser) {
      return res.json({
        persistedInDb: false,
        role: 'visitor',
        loggedEntry: {
          label: cleanLabel,
          distanceMeters: cleanDistance,
          steps: computedSteps,
          source: validSource,
          loggedAt: new Date().toISOString()
        }
      });
    }

    const userDoc = await User.findOne({ username: portalUser.username }).lean();
    const goal = userDoc?.dailyStepGoal || DEFAULT_DAILY_STEP_TARGET;

    const updated = await DailyStepLog.findOneAndUpdate(
      { username: portalUser.username, dateKey },
      {
        $setOnInsert: { targetSteps: goal },
        $inc: { steps: computedSteps, distanceMeters: cleanDistance },
        $push: {
          walks: {
            $each: [
              {
                label: cleanLabel,
                distanceMeters: cleanDistance,
                steps: computedSteps,
                source: validSource,
                loggedAt: new Date()
              }
            ],
            $slice: -30
          }
        }
      },
      { upsert: true, new: true }
    ).lean();

    res.json({
      persistedInDb: true,
      role: portalUser.role,
      username: portalUser.username,
      ...formatStepSummary(updated, goal)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
