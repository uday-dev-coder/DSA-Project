import fs from 'fs';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'path';
import { fileURLToPath } from 'url';

import locationsRouter from './routes/locations.js';
import navigationRouter from './routes/navigation.js';
import pathwaysRouter from './routes/pathways.js';
import photosRouter from './routes/photos.js';
import reportsRouter from './routes/reports.js';
import adminRouter from './routes/admin.js';
import sharingRouter from './routes/sharing.js';
import buildingsRouter from './routes/buildings.js';
import facultyRouter from './routes/faculty.js';
import chatRouter from './routes/chat.js';
import authRouter from './routes/auth.js';
import stepsRouter from './routes/steps.js';
import reviewsRouter from './routes/reviews.js';
import pulseRouter from './routes/pulse.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const isProd = process.env.NODE_ENV === 'production';
  const allowVercelPreviews = process.env.ALLOW_VERCEL_PREVIEWS === 'true';
  const corsOriginChecker = (origin, callback) => {
    if (!origin) return callback(null, true);
    const normalized = origin.replace(/\/+$/, '');
    if (allowedOrigins.includes(normalized)) return callback(null, true);
    if (!isProd && /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(normalized)) {
      return callback(null, true);
    }
    if (allowVercelPreviews && /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(normalized)) {
      return callback(null, true);
    }
    return callback(new Error(`Origin not allowed by CORS: ${origin}`));
  };

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: [
            "'self'",
            'data:',
            'blob:',
            'https://presidencyuniversity.in',
            'https://*.tile.openstreetmap.org',
            'https://server.arcgisonline.com',
            'https://*.basemaps.cartocdn.com'
          ],
          connectSrc: ["'self'", 'ws:', 'wss:', 'https://api.openstreetmap.org']
        }
      }
    })
  );
  app.use(
    cors({
      origin: corsOriginChecker,
      credentials: true
    })
  );
  app.use(express.json({ limit: '2mb' }));

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false
  });
  app.use('/api', apiLimiter);

  // Serve verified campus & uploaded photos
  app.use('/uploads', express.static(path.resolve(__dirname, '..', 'public', 'uploads')));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'Presidency Maps API',
      routingEngine: 'Dijkstra (Adjacency List + Binary Min-Heap)'
    });
  });

  app.use('/api/locations', locationsRouter);
  app.use('/api/navigation', navigationRouter);
  app.use('/api', navigationRouter); // also mounts /api/location/verify & /api/location/nearby
  app.use('/api/pathways', pathwaysRouter);
  app.use('/api/photos', photosRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/survey', adminRouter); // mounts /api/survey/records
  app.use('/api/sharing', sharingRouter);
  app.use('/api/buildings', buildingsRouter);
  app.use('/api/faculty', facultyRouter);
  app.use('/api/chat', chatRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/steps', stepsRouter);
  app.use('/api/reviews', reviewsRouter);
  app.use('/api/campus/pulse', pulseRouter);

  const clientDist = path.resolve(__dirname, '..', '..', 'client', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        status: 'ok',
        service: 'Presidency Maps API',
        health: '/api/health'
      });
    });
  }

  // Safe error handler (Multer file-size/type & validation errors)
  app.use((err, _req, res, _next) => {
    const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 400);
    res.status(status).json({
      error: err.message || 'An unexpected server error occurred.'
    });
  });

  return { app, allowedOrigins: allowVercelPreviews ? corsOriginChecker : allowedOrigins };
}
