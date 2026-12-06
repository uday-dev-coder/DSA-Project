import mongoose from 'mongoose';

const photoSchema = new mongoose.Schema(
  {
    locationId: { type: String, required: true, index: true },
    imageUrl: { type: String, required: true },
    caption: { type: String, required: true },
    uploadDate: { type: Date, default: Date.now },
    uploaderOrSource: { type: String, required: true },
    license: { type: String, default: 'University / Authorized Upload' },
    verificationStatus: {
      type: String,
      enum: ['Approved', 'Pending', 'Rejected'],
      default: 'Pending',
      index: true
    },
    isRecentlyUpdated: { type: Boolean, default: false },
    lastUpdated: { type: Date, default: Date.now }
  },
  { timestamps: true }
);

export const Photo = mongoose.model('Photo', photoSchema);
