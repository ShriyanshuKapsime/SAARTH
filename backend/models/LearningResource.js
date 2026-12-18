const mongoose = require('mongoose');

const learningResourceSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 160
  },
  description: {
    type: String,
    trim: true,
    maxlength: 2000,
    default: ''
  },
  resourceType: {
    type: String,
    enum: ['note', 'document', 'link', 'exercise'],
    default: 'note'
  },
  subject: {
    type: String,
    trim: true,
    maxlength: 80,
    default: 'General'
  },
  language: {
    type: String,
    trim: true,
    maxlength: 32,
    default: 'en'
  },
  scope: {
    type: String,
    enum: ['class', 'independent'],
    required: true
  },
  institutionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institution',
    default: null
  },
  classId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class',
    default: null
  },
  academicYear: {
    type: String,
    trim: true,
    maxlength: 20,
    default: null
  },
  ownerUserId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  contentText: {
    type: String,
    trim: true,
    maxlength: 10000,
    default: ''
  },
  externalUrl: {
    type: String,
    trim: true,
    maxlength: 500,
    default: ''
  },
  attachment: {
    filename: { type: String, default: null },
    originalName: { type: String, default: null },
    mimeType: { type: String, default: null },
    sizeBytes: { type: Number, default: null }
  },
  status: {
    type: String,
    enum: ['published', 'archived'],
    default: 'published'
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }
}, { timestamps: true });

learningResourceSchema.pre('validate', function (next) {
  if (this.scope === 'class' && (!this.institutionId || !this.classId)) {
    return next(new Error('Class-scoped resources require institutionId and classId.'));
  }
  if (this.scope === 'independent' && !this.ownerUserId) {
    return next(new Error('Independent resources require ownerUserId.'));
  }
  next();
});

learningResourceSchema.index({ scope: 1, classId: 1, status: 1, createdAt: -1 });
learningResourceSchema.index({ scope: 1, ownerUserId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('LearningResource', learningResourceSchema);
