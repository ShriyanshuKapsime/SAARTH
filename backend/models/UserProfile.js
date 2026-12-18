const mongoose = require('mongoose');

const userProfileSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },
  fullName: {
    type: String,
    required: true,
    trim: true,
    maxlength: 120
  },
  preferredLanguage: {
    type: String,
    default: 'en',
    trim: true,
    maxlength: 32
  },
  dateOfBirth: {
    type: Date,
    default: null
  },
  ageRange: {
    type: String,
    enum: ['under_13', '13_to_17', '18_to_24', '25_plus', null],
    default: null
  },
  isMinor: {
    type: Boolean,
    default: false
  },
  minorConsentStatus: {
    type: String,
    enum: ['not_applicable', 'pending_guardian', 'approved'],
    default: 'not_applicable'
  },
  studentProfile: {
    studentType: {
      type: String,
      enum: ['independent', 'institution', null],
      default: null
    },
    educationalStage: {
      type: String,
      trim: true,
      maxlength: 80,
      default: null
    },
    gradeOrCourse: {
      type: String,
      trim: true,
      maxlength: 80,
      default: null
    }
  },
  teacherProfile: {
    teachingRole: {
      type: String,
      trim: true,
      maxlength: 80,
      default: null
    },
    subjectArea: {
      type: String,
      trim: true,
      maxlength: 120,
      default: null
    },
    verificationStatus: {
      type: String,
      enum: ['not_applicable', 'pending', 'verified', 'rejected'],
      default: 'not_applicable'
    }
  },
  avatar: {
    filename: { type: String, default: null },
    mimeType: { type: String, default: null },
    sizeBytes: { type: Number, default: null },
    updatedAt: { type: Date, default: null }
  }
}, { timestamps: true });

module.exports = mongoose.model('UserProfile', userProfileSchema);
