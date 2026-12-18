const crypto = require('crypto');
const mongoose = require('mongoose');

function generateClassCode() {
  return `CLS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

const classSchema = new mongoose.Schema({
  institutionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institution',
    required: true
  },
  className: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80
  },
  normalizedClassName: {
    type: String,
    required: true,
    lowercase: true,
    trim: true
  },
  section: {
    type: String,
    trim: true,
    maxlength: 40,
    default: ''
  },
  normalizedSection: {
    type: String,
    lowercase: true,
    trim: true,
    default: ''
  },
  academicYear: {
    type: String,
    required: true,
    trim: true,
    maxlength: 20
  },
  subjects: {
    type: [{ type: String, trim: true, maxlength: 80 }],
    default: []
  },
  classCode: {
    type: String,
    required: true,
    unique: true,
    uppercase: true,
    trim: true,
    default: generateClassCode
  },
  status: {
    type: String,
    enum: ['active', 'archived'],
    default: 'active'
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }
}, { timestamps: true });

classSchema.index(
  { institutionId: 1, normalizedClassName: 1, normalizedSection: 1, academicYear: 1 },
  { unique: true }
);
classSchema.index({ institutionId: 1, academicYear: 1, status: 1 });

module.exports = mongoose.model('Class', classSchema);
module.exports.generateClassCode = generateClassCode;
