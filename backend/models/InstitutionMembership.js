const mongoose = require('mongoose');

const MEMBERSHIP_ROLES = ['student', 'teacher', 'school_admin'];
const MEMBERSHIP_STATUSES = ['pending', 'active', 'rejected', 'suspended', 'left'];

const institutionMembershipSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  institutionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institution',
    required: true
  },
  role: {
    type: String,
    enum: MEMBERSHIP_ROLES,
    required: true
  },
  status: {
    type: String,
    enum: MEMBERSHIP_STATUSES,
    default: 'pending'
  },
  institutionalIdProvided: {
    type: String,
    trim: true,
    maxlength: 80,
    default: null
  },
  verificationMethod: {
    type: String,
    enum: ['institution_code', 'invitation', 'admin_approval', 'onboarding'],
    default: 'institution_code'
  },
  joinedAt: {
    type: Date,
    default: Date.now
  },
  approvedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  approvedAt: {
    type: Date,
    default: null
  }
}, { timestamps: true });

institutionMembershipSchema.index({ userId: 1, institutionId: 1, role: 1 }, { unique: true });
institutionMembershipSchema.index({ institutionId: 1, role: 1, status: 1 });

module.exports = mongoose.model('InstitutionMembership', institutionMembershipSchema);
module.exports.MEMBERSHIP_ROLES = MEMBERSHIP_ROLES;
module.exports.MEMBERSHIP_STATUSES = MEMBERSHIP_STATUSES;
