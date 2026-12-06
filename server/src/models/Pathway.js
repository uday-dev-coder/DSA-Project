import mongoose from 'mongoose';

const pathwaySchema = new mongoose.Schema(
  {
    edgeId: { type: String, required: true, unique: true, index: true },
    fromNode: { type: String, required: true, index: true },
    toNode: { type: String, required: true, index: true },
    edgeType: {
      type: String,
      enum: [
        'outdoor_path',
        'indoor_corridor',
        'room_entrance',
        'staircase',
        'elevator',
        'accessible_ramp',
        'restricted_passage'
      ],
      default: 'outdoor_path',
      index: true
    },
    buildingId: { type: String, default: null, index: true },
    floorId: { type: String, default: null, index: true },
    distanceMeters: { type: Number, required: true, min: 0.1 },
    geometry: {
      type: [[Number]], // [[lat, lon], ...]
      required: true,
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length >= 2,
        message: 'Pathway geometry must contain at least 2 coordinate pairs'
      }
    },
    indoorGeometry: {
      type: [[Number]], // [[x, y], ...] inside floor SVG
      default: []
    },
    status: {
      type: String,
      enum: ['Open', 'Closed', 'Under Maintenance', 'Restricted', 'Temporarily Blocked'],
      default: 'Open',
      index: true
    },
    congestion: {
      type: String,
      enum: ['Low', 'Moderate', 'High'],
      default: 'Low'
    },
    surfaceType: { type: String, default: 'paved' },
    highwayType: { type: String, default: 'footway' },
    accessibility: {
      hasStairs: { type: Boolean, default: false },
      hasRamp: { type: Boolean, default: false },
      wheelchairAccessible: { type: Boolean, default: false },
      accessibilityVerified: { type: Boolean, default: false }
    },
    provenance: {
      source: { type: String, required: true },
      verificationStatus: {
        type: String,
        enum: ['Verified', 'Pending verification', 'Estimated', 'Needs correction'],
        default: 'Verified'
      },
      lastVerifiedAt: { type: Date, default: Date.now },
      verificationMethod: { type: String, default: 'OpenStreetMap Geometry' },
      measurementMethod: { type: String, default: 'Haversine Polyline Measurement' },
      confidenceLevel: {
        type: String,
        enum: ['High', 'Medium', 'Low', 'Unverified'],
        default: 'High'
      }
    }
  },
  { timestamps: true }
);

export const Pathway = mongoose.model('Pathway', pathwaySchema);
