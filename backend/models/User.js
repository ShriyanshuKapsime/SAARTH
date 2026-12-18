const mongoose = require('mongoose');

// Only the four SAARTH portal roles exist: student, teacher, parent, school_admin (Institute)
const VALID_ROLES = ['student', 'teacher', 'parent', 'school_admin'];
const ACCOUNT_STATUSES = ['pending_verification', 'active', 'suspended'];

const userSchema = new mongoose.Schema({
  email: {
    type: String,
    lowercase: true,
    trim: true,
    sparse: true,
    unique: true
  },
  mobile: {
    type: String,
    trim: true,
    sparse: true,
    unique: true
  },
  passwordHash: {
    type: String,
    required: true,
    select: false
  },
  roles: {
    type: [{
      type: String,
      enum: VALID_ROLES
    }],
    required: true,
    validate: {
      validator: (arr) => Array.isArray(arr) && arr.length > 0,
      message: 'User must have at least one valid role.'
    }
  },
  accountStatus: {
    type: String,
    enum: ACCOUNT_STATUSES,
    default: 'pending_verification'
  },
  emailVerified: {
    type: Boolean,
    default: false
  },
  mobileVerified: {
    type: Boolean,
    default: false
  },
  failedLoginAttempts: {
    type: Number,
    default: 0
  },
  lockUntil: {
    type: Date,
    default: null
  },
  lastLoginAt: {
    type: Date,
    default: null
  }
}, { timestamps: true });

userSchema.pre('validate', function (next) {
  if (!this.email && !this.mobile) {
    return next(new Error('Either email or mobile number is required.'));
  }
  next();
});

userSchema.index({ accountStatus: 1 });
userSchema.index({ roles: 1 });

module.exports = mongoose.model('User', userSchema);
module.exports.VALID_ROLES = VALID_ROLES;
module.exports.ACCOUNT_STATUSES = ACCOUNT_STATUSES;
