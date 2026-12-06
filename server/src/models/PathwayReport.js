import mongoose from 'mongoose';

const pathwayReportSchema = new mongoose.Schema(
  {
    reportId: { type: String, required: true, unique: true, index: true },
    reportType: {
      type: String,
      enum: ['Blocked Pathway', 'Under Maintenance', 'Incorrect Location', 'Missing Ramp', 'Congestion', 'Other'],
      required: true
    },
    targetPathwayId: { type: String, default: null, index: true },
    targetLocationId: { type: String, default: null, index: true },
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
    description: { type: String, required: true, maxlength: 1000 },
    photoUrl: { type: String, default: '' },
    reporterName: { type: String, default: 'Anonymous Campus User' },
    suggestedStatus: {
      type: String,
      enum: ['Open', 'Closed', 'Under Maintenance', 'Restricted', 'Temporarily Blocked'],
      default: 'Temporarily Blocked'
    },
    status: {
      type: String,
      enum: ['Pending', 'Approved', 'Rejected', 'Resolved'],
      default: 'Pending',
      index: true
    },
    reviewedBy: { type: String, default: null },
    reviewedAt: { type: Date, default: null },
    adminNotes: { type: String, default: '' }
  },
  { timestamps: true }
);

export const PathwayReport = mongoose.model('PathwayReport', pathwayReportSchema);
