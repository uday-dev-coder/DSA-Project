import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { getJwtSecret } from '../middleware/auth.js';
import { LocationSharingSession } from '../models/index.js';

let ioInstance = null;

export function initSocketHub(httpServer, allowedOrigins) {
  ioInstance = new Server(httpServer, {
    cors: {
      origin: allowedOrigins,
      credentials: true
    }
  });

  ioInstance.on('connection', (socket) => {
    // Optional admin room join using verified JWT
    socket.on('admin:authenticate', (token) => {
      try {
        const payload = jwt.verify(token, getJwtSecret());
        if (payload.role === 'admin' || payload.role === 'surveyor') {
          socket.join('admins');
          socket.emit('admin:authenticated', { ok: true, role: payload.role });
        }
      } catch {
        socket.emit('admin:authenticated', { ok: false });
      }
    });

    // Subscribe to live campus pathway & photo updates
    socket.on('campus:subscribe', () => {
      socket.join('campus_updates');
    });

    // Consent-based private live location sharing room (scoped by secret shareId)
    socket.on('sharing:join', async ({ shareId }) => {
      if (!shareId || typeof shareId !== 'string') return;
      const session = await LocationSharingSession.findOne({ shareId, active: true }).lean();
      if (!session || session.expiresAt < new Date()) {
        socket.emit('sharing:error', { shareId, error: 'Sharing session expired or inactive.' });
        return;
      }
      socket.join(`share:${shareId}`);
      if (session.lastLatitude != null && session.lastLongitude != null) {
        socket.emit('sharing:location', {
          shareId,
          ownerName: session.ownerName,
          latitude: session.lastLatitude,
          longitude: session.lastLongitude,
          accuracy: session.lastAccuracy,
          updatedAt: session.lastUpdated
        });
      }
    });

    socket.on('sharing:update', async ({ shareId, latitude, longitude, accuracy }) => {
      if (!shareId || typeof latitude !== 'number' || typeof longitude !== 'number') return;
      if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return;

      const updated = await LocationSharingSession.findOneAndUpdate(
        { shareId, active: true, expiresAt: { $gt: new Date() } },
        {
          lastLatitude: latitude,
          lastLongitude: longitude,
          lastAccuracy: typeof accuracy === 'number' ? Math.round(accuracy) : null,
          lastUpdated: new Date()
        },
        { new: true }
      ).lean();

      if (!updated) {
        socket.emit('sharing:ended', { shareId });
        return;
      }

      ioInstance.to(`share:${shareId}`).emit('sharing:location', {
        shareId,
        ownerName: updated.ownerName,
        latitude: updated.lastLatitude,
        longitude: updated.lastLongitude,
        accuracy: updated.lastAccuracy,
        updatedAt: updated.lastUpdated
      });
    });

    socket.on('sharing:stop', async ({ shareId }) => {
      if (!shareId) return;
      await LocationSharingSession.updateOne({ shareId }, { active: false });
      ioInstance.to(`share:${shareId}`).emit('sharing:ended', { shareId });
    });
  });

  return ioInstance;
}

export function getIO() {
  return ioInstance;
}

export function broadcastCampusEvent(eventName, payload) {
  if (ioInstance) {
    ioInstance.to('campus_updates').emit(eventName, payload);
  }
}
