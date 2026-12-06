import mongoose from 'mongoose';

const facultySchema = new mongoose.Schema(
  {
    facultyId: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, index: true },
    designation: { type: String, default: '' },
    school: { type: String, required: true, index: true },
    department: { type: String, default: '' },
    programmeArea: { type: String, default: '' },
    buildingId: { type: String, default: null, index: true },
    floorId: { type: String, default: null, index: true },
    roomId: { type: String, default: null },
    graphNodeId: { type: String, default: null },
    cabinNumber: { type: String, default: null, index: true },
    demoZoneName: { type: String, default: '' },
    isProvisional: { type: Boolean, default: false, index: true },
    indoorCoordinates: {
      x: { type: Number, default: null },
      y: { type: Number, default: null }
    },
    profileUrl: { type: String, default: '' },
    photoUrl: { type: String, default: '' },
    sourceUrl: { type: String, default: '' },
    verificationStatus: {
      type: String,
      enum: ['Verified', 'Provisional', 'Pending verification', 'Needs correction'],
      default: 'Pending verification',
      index: true
    },
    lastVerifiedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

facultySchema.index({ name: 'text', designation: 'text', school: 'text', department: 'text', cabinNumber: 'text', demoZoneName: 'text' });

export const Faculty = mongoose.model('Faculty', facultySchema);
