import mongoose from 'mongoose';

const buildingSchema = new mongoose.Schema(
  {
    buildingId: { type: String, required: true, unique: true, index: true },
    locationId: { type: String, required: true, index: true },
    officialName: { type: String, required: true, index: true },
    alternativeNames: { type: [String], default: [] },
    category: { type: String, required: true },
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
    mainEntranceCoordinates: {
      latitude: { type: Number, default: null },
      longitude: { type: Number, default: null },
      graphNodeId: { type: String, default: null }
    },
    polygon: { type: [[Number]], default: [] }, // [[lat, lon], ...]
    numberOfFloors: { type: Number, default: null }, // null when unverified
    floorNames: { type: [String], default: [] },
    floorPlanRef: { type: String, default: 'Pending official floor plan / on-site survey' },
    photoUrl: { type: String, default: '' },
    provenance: {
      source: { type: String, required: true },
      verificationStatus: {
        type: String,
        enum: ['Verified', 'Pending verification', 'Estimated', 'Needs correction'],
        default: 'Pending verification'
      },
      lastVerifiedAt: { type: Date, default: null },
      verificationMethod: { type: String, default: 'Pending Survey' },
      conflictNote: { type: String, default: '' }
    }
  },
  { timestamps: true }
);

export const Building = mongoose.model('Building', buildingSchema);
