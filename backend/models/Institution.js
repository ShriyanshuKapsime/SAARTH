const crypto = require('crypto');
const mongoose = require('mongoose');

function generateInstitutionCode() {
  return `INST-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

const academicYearSubSchema = new mongoose.Schema({
  label: { type: String, required: true, trim: true, maxlength: 20 },
  startDate: { type: Date, default: null },
  endDate: { type: Date, default: null },
  isCurrent: { type: Boolean, default: false }
}, { _id: false });

const institutionSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 160
  },
  normalizedName: {
    type: String,
    required: true,
    lowercase: true,
    trim: true
  },
  institutionCode: {
    type: String,
    required: true,
    unique: true,
    uppercase: true,
    trim: true,
    default: generateInstitutionCode
  },
  institutionType: {
    type: String,
    enum: ['school', 'college', 'other'],
    default: 'school'
  },
  address: {
    type: String,
    trim: true,
    maxlength: 250,
    default: ''
  },
  location: {
    city: { type: String, trim: true, default: '' },
    state: { type: String, trim: true, default: '' },
    country: { type: String, trim: true, default: 'India' }
  },
  contactInfo: {
    email: { type: String, trim: true, lowercase: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    website: { type: String, trim: true, default: '' }
  },
  academicYears: {
    type: [academicYearSubSchema],
    default: [{ label: '2026-27', isCurrent: true }]
  },
  verificationPolicy: {
    type: String,
    enum: ['admin_approval', 'code_auto_active'],
    default: 'code_auto_active'
  },
  status: {
    type: String,
    enum: ['active', 'inactive', 'suspended'],
    default: 'active'
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  }
}, { timestamps: true });

institutionSchema.index({ normalizedName: 1 });
institutionSchema.index({ status: 1 });

module.exports = mongoose.model('Institution', institutionSchema);
module.exports.generateInstitutionCode = generateInstitutionCode;
