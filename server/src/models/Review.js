import mongoose from 'mongoose';

const reviewSchema = new mongoose.Schema(
  {
    reviewId: { type: String, required: true, unique: true, index: true },
    rating: { type: Number, required: true, min: 1, max: 5, index: true },
    comment: { type: String, trim: true, maxlength: 500, default: '' },
    experienceTag: {
      type: String,
      enum: ['General', 'Routing Accuracy', 'Indoor Maps', 'Campus AI', 'Step Tracker', 'UI & Mobile'],
      default: 'General'
    },
    userRole: {
      type: String,
      enum: ['visitor', 'student', 'faculty'],
      default: 'visitor',
      index: true
    },
    authorName: { type: String, trim: true, maxlength: 80, default: 'Campus Visitor' },
    idNumber: { type: String, trim: true, default: '' },
    username: { type: String, default: null }
  },
  { timestamps: true }
);

export const Review = mongoose.model('Review', reviewSchema);
