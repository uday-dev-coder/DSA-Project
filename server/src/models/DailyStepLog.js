import mongoose from 'mongoose';

const walkEntrySchema = new mongoose.Schema(
  {
    label: { type: String, required: true },
    distanceMeters: { type: Number, default: 0, min: 0 },
    steps: { type: Number, required: true, min: 1 },
    source: {
      type: String,
      enum: ['route', 'gps', 'manual_log'],
      default: 'route'
    },
    loggedAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const dailyStepLogSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, index: true },
    dateKey: { type: String, required: true, index: true }, // YYYY-MM-DD in IST
    steps: { type: Number, default: 0, min: 0 },
    distanceMeters: { type: Number, default: 0, min: 0 },
    targetSteps: { type: Number, default: 10000, min: 500, max: 100000 },
    walks: { type: [walkEntrySchema], default: [] }
  },
  { timestamps: true }
);

dailyStepLogSchema.index({ username: 1, dateKey: 1 }, { unique: true });

export const DailyStepLog = mongoose.model('DailyStepLog', dailyStepLogSchema);
