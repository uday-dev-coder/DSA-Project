import mongoose from 'mongoose';

const locationSharingSessionSchema = new mongoose.Schema(
  {
    shareId: { type: String, required: true, unique: true, index: true },
    ownerName: { type: String, required: true },
    active: { type: Boolean, default: true, index: true },
    lastLatitude: { type: Number, default: null },
    lastLongitude: { type: Number, default: null },
    lastAccuracy: { type: Number, default: null },
    lastUpdated: { type: Date, default: null },
    expiresAt: { type: Date, required: true }
  },
  { timestamps: true }
);

// Automatically purge expired sharing sessions (minimal retention)
locationSharingSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const LocationSharingSession = mongoose.model(
  'LocationSharingSession',
  locationSharingSessionSchema
);
