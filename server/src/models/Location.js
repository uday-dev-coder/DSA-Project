import mongoose from 'mongoose';

const provenanceSchema = new mongoose.Schema(
  {
    source: { type: String, required: true },
    verificationStatus: {
      type: String,
      enum: ['Verified', 'Pending verification', 'Estimated', 'Needs correction'],
      default: 'Pending verification'
    },
    lastVerifiedAt: { type: Date, default: null },
    verificationMethod: { type: String, default: 'Pending Field Survey' },
    confidenceLevel: {
      type: String,
      enum: ['High', 'Medium', 'Low', 'Unverified'],
      default: 'Unverified'
    },
    conflictNote: { type: String, default: '' }
  },
  { _id: false }
);

const subFacilitySchema = new mongoose.Schema(
  {
    id: String,
    name: String,
    floor: String,
    status: String,
    source: String,
    verificationStatus: {
      type: String,
      enum: ['Verified', 'Pending verification', 'Estimated', 'Needs correction'],
      default: 'Pending verification'
    }
  },
  { _id: false }
);

const locationSchema = new mongoose.Schema(
  {
    locationId: { type: String, required: true, unique: true, index: true },
    officialName: { type: String, required: true, index: true },
    alternativeNames: { type: [String], default: [] },
    category: {
      type: String,
      required: true,
      index: true,
      enum: [
        'Academic',
        'Administrative',
        'Entrance',
        'Facility',
        'Dining',
        'Sports',
        'Parking',
        'Landmark',
        'Health',
        'Banking',
        'Restroom',
        'Hostel'
      ]
    },
    description: { type: String, default: '' },
    latitude: { type: Number, default: null, min: -90, max: 90 },
    longitude: { type: Number, default: null, min: -180, max: 180 },
    geoPoint: {
      type: { type: String, enum: ['Point'] },
      coordinates: { type: [Number] } // [lon, lat]
    },
    entranceCoordinates: {
      latitude: { type: Number, default: null },
      longitude: { type: Number, default: null },
      graphNodeId: { type: String, default: null }
    },
    markerCoordinates: {
      latitude: { type: Number, default: null },
      longitude: { type: Number, default: null }
    },
    openingHours: { type: String, default: 'Not verified' },
    accessibilityDetails: {
      wheelchairAccessible: { type: Boolean, default: false },
      hasRamp: { type: Boolean, default: false },
      hasElevator: { type: Boolean, default: false },
      accessibleRestroom: { type: Boolean, default: false },
      notes: { type: String, default: 'Accessibility pending on-site verification' },
      verified: { type: Boolean, default: false }
    },
    subFacilities: { type: [subFacilitySchema], default: [] },
    provenance: { type: provenanceSchema, required: true },
    popularityCount: { type: Number, default: 0 },
    searchCount: { type: Number, default: 0 }
  },
  { timestamps: true }
);

locationSchema.index({ geoPoint: '2dsphere' }, { sparse: true });
locationSchema.index({
  officialName: 'text',
  alternativeNames: 'text',
  category: 'text',
  description: 'text'
});

locationSchema.pre('save', function syncGeoPoint(next) {
  if (typeof this.latitude === 'number' && typeof this.longitude === 'number') {
    this.geoPoint = { type: 'Point', coordinates: [this.longitude, this.latitude] };
    if (!this.markerCoordinates?.latitude) {
      this.markerCoordinates = { latitude: this.latitude, longitude: this.longitude };
    }
  } else {
    this.geoPoint = undefined;
  }
  next();
});

export const Location = mongoose.model('Location', locationSchema);
