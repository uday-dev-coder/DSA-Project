import mongoose from 'mongoose';

const navigationSessionSchema = new mongoose.Schema(
  {
    sessionId: { type: String, required: true, unique: true, index: true },
    startLocationName: { type: String, default: 'Current GPS Location' },
    destinationLocationId: { type: String, required: true, index: true },
    destinationName: { type: String, required: true },
    algorithm: { type: String, default: 'Dijkstra' },
    distanceMeters: { type: Number, required: true },
    estimatedMinutes: { type: Number, required: true },
    rerouteCount: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['Active', 'Paused', 'Completed', 'Cancelled'],
      default: 'Active'
    },
    accessibilityPrefs: {
      avoidStairs: { type: Boolean, default: false },
      preferRamps: { type: Boolean, default: false },
      wheelchairOnly: { type: Boolean, default: false },
      avoidRestricted: { type: Boolean, default: true }
    }
  },
  { timestamps: true }
);

export const NavigationSession = mongoose.model('NavigationSession', navigationSessionSchema);
