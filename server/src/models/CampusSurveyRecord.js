import mongoose from 'mongoose';

const campusSurveyRecordSchema = new mongoose.Schema(
  {
    surveyId: { type: String, required: true, unique: true, index: true },
    surveyorName: { type: String, required: true },
    recordType: { type: String, enum: ['Location', 'Pathway'], required: true },
    targetId: { type: String, default: '' },
    name: { type: String, required: true },
    capturedLatitude: { type: Number, default: null },
    capturedLongitude: { type: Number, default: null },
    gpsAccuracyMeters: { type: Number, default: null },
    measuredDistanceMeters: { type: Number, default: null },
    geometry: { type: [[Number]], default: [] },
    measurementMethod: {
      type: String,
      enum: ['Walked GPS Track', 'Measured Tape/Wheel', 'OSMSurvey', 'Manual Map Pin'],
      default: 'Walked GPS Track'
    },
    photoUrl: { type: String, default: '' },
    notes: { type: String, default: '' },
    status: {
      type: String,
      enum: ['Submitted', 'Approved', 'Rejected'],
      default: 'Submitted',
      index: true
    },
    capturedAt: { type: Date, default: Date.now }
  },
  { timestamps: true }
);

export const CampusSurveyRecord = mongoose.model('CampusSurveyRecord', campusSurveyRecordSchema);
