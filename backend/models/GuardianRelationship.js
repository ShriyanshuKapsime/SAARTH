const mongoose = require('mongoose');

const guardianRelationshipSchema = new mongoose.Schema({
  guardianUserId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  studentUserId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  relationshipType: {
    type: String,
    enum: ['parent', 'guardian'],
    default: 'parent'
  },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'revoked'],
    default: 'pending'
  },
  verificationMethod: {
    type: String,
    enum: ['guardian_request', 'student_invitation', 'institution_mediated'],
    default: 'guardian_request'
  },
  consentGiven: {
    type: Boolean,
    default: false
  },
  consentAt: {
    type: Date,
    default: null
  },
  approvedAt: {
    type: Date,
    default: null
  },
  approvedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  verifiedByInstitutionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institution',
    default: null
  },
  revokedAt: {
    type: Date,
    default: null
  },
  revokedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  }
}, { timestamps: true });

guardianRelationshipSchema.index({ guardianUserId: 1, studentUserId: 1 }, { unique: true });
guardianRelationshipSchema.index({ studentUserId: 1, status: 1 });

module.exports = mongoose.model('GuardianRelationship', guardianRelationshipSchema);
