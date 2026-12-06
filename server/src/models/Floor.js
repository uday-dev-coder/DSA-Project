import mongoose from 'mongoose';

const floorSchema = new mongoose.Schema(
  {
    floorId: { type: String, required: true, unique: true, index: true },
    buildingId: { type: String, required: true, index: true },
    floorNumber: { type: Number, required: true }, // -1=Basement, 0=Ground, 1=First, etc.
    floorName: { type: String, required: true },
    svgWidth: { type: Number, default: 800 },
    svgHeight: { type: Number, default: 500 },
    corridors: {
      type: [
        {
          id: String,
          label: String,
          points: [[Number]] // [[x, y], ...]
        }
      ],
      default: []
    },
    floorPlanImageUrl: { type: String, default: '' },
    provenance: {
      source: { type: String, required: true },
      verificationStatus: {
        type: String,
        enum: ['Verified', 'Provisional', 'Pending verification', 'Estimated', 'Needs correction'],
        default: 'Pending verification'
      },
      lastVerifiedAt: { type: Date, default: null },
      notes: { type: String, default: '' }
    }
  },
  { timestamps: true }
);

export const Floor = mongoose.model('Floor', floorSchema);
