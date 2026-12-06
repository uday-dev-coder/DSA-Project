import mongoose from 'mongoose';

const roomSchema = new mongoose.Schema(
  {
    roomId: { type: String, required: true, unique: true, index: true },
    buildingId: { type: String, required: true, index: true },
    floorId: { type: String, required: true, index: true },
    roomNumber: { type: String, default: '' },
    name: { type: String, required: true, index: true },
    roomType: {
      type: String,
      enum: [
        'classroom',
        'laboratory',
        'department_office',
        'faculty_cabin',
        'staff_room',
        'seminar_hall',
        'meeting_room',
        'library',
        'admin_office',
        'reception',
        'restroom',
        'elevator',
        'staircase',
        'emergency_exit',
        'facility'
      ],
      required: true,
      index: true
    },
    department: { type: String, default: '' },
    description: { type: String, default: '' },
    aliases: { type: [String], default: [] },
    x: { type: Number, required: true },
    y: { type: Number, required: true },
    width: { type: Number, default: 110 },
    height: { type: Number, default: 70 },
    graphNodeId: { type: String, default: null, index: true },
    photoUrl: { type: String, default: '' },
    accessibility: {
      wheelchairAccessible: { type: Boolean, default: false },
      notes: { type: String, default: 'Accessibility pending floor survey' }
    },
    provenance: {
      source: { type: String, required: true },
      verificationStatus: {
        type: String,
        enum: ['Verified', 'Provisional', 'Pending verification', 'Estimated', 'Needs correction'],
        default: 'Pending verification'
      },
      lastVerifiedAt: { type: Date, default: null }
    }
  },
  { timestamps: true }
);

roomSchema.index({ name: 'text', roomNumber: 'text', department: 'text', aliases: 'text' });

export const Room = mongoose.model('Room', roomSchema);
