import mongoose from 'mongoose';

const graphNodeSchema = new mongoose.Schema(
  {
    nodeId: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    type: {
      type: String,
      enum: [
        'entrance',
        'junction',
        'building_entrance',
        'landmark',
        'corridor_intersection',
        'classroom',
        'faculty_cabin',
        'laboratory',
        'staircase',
        'elevator',
        'floor_transition',
        'office',
        'facility'
      ],
      default: 'junction'
    },
    levelType: {
      type: String,
      enum: ['outdoor', 'indoor'],
      default: 'outdoor',
      index: true
    },
    buildingId: { type: String, default: null, index: true },
    floorId: { type: String, default: null, index: true },
    floorNumber: { type: Number, default: null },
    latitude: { type: Number, required: true, min: -90, max: 90 },
    longitude: { type: Number, required: true, min: -180, max: 180 },
    indoorX: { type: Number, default: null },
    indoorY: { type: Number, default: null },
    osmNodeId: { type: Number, default: null },
    connectedLocationId: { type: String, default: null, index: true },
    connectedRoomId: { type: String, default: null, index: true },
    provenance: {
      source: { type: String, required: true },
      verificationStatus: {
        type: String,
        enum: ['Verified', 'Pending verification', 'Estimated', 'Needs correction'],
        default: 'Verified'
      },
      lastVerifiedAt: { type: Date, default: Date.now },
      verificationMethod: { type: String, default: 'OpenStreetMap Survey' },
      confidenceLevel: {
        type: String,
        enum: ['High', 'Medium', 'Low', 'Unverified'],
        default: 'High'
      }
    }
  },
  { timestamps: true }
);

export const GraphNode = mongoose.model('GraphNode', graphNodeSchema);
