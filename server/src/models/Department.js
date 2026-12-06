import mongoose from 'mongoose';

const departmentSchema = new mongoose.Schema(
  {
    departmentId: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, index: true },
    shortName: { type: String, default: '' },
    schoolName: { type: String, required: true },
    buildingLocationId: { type: String, required: true, index: true },
    floor: { type: String, default: 'Pending verification' },
    roomInfo: { type: String, default: 'Pending on-site verification' },
    aliases: { type: [String], default: [] },
    provenance: {
      source: { type: String, required: true },
      verificationStatus: {
        type: String,
        enum: ['Verified', 'Pending verification', 'Estimated', 'Needs correction'],
        default: 'Verified'
      },
      lastVerifiedAt: { type: Date, default: Date.now },
      verificationMethod: { type: String, default: 'Official University Website & 2026 PDF' }
    }
  },
  { timestamps: true }
);

departmentSchema.index({ name: 'text', shortName: 'text', schoolName: 'text', aliases: 'text' });

export const Department = mongoose.model('Department', departmentSchema);
