import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, trim: true, index: true },
    email: { type: String, trim: true, lowercase: true, default: '' },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ['admin', 'surveyor', 'faculty', 'student'],
      default: 'student',
      index: true
    },
    displayName: { type: String, default: '' },
    idNumber: { type: String, trim: true, default: '', index: true },
    department: { type: String, default: '' },
    buildingId: { type: String, default: null },
    dailyStepGoal: { type: Number, default: 10000, min: 500, max: 100000 },
    favorites: { type: [String], default: [] },
    lastLoginAt: { type: Date, default: null }
  },
  { timestamps: true }
);

export const User = mongoose.model('User', userSchema);
