const mongoose = require('mongoose');

const PROCESSING_STATUSES = [
  'uploaded',
  'validating',
  'inspecting',
  'extracting',
  'ocr_processing',
  'structuring',
  'chunking',
  'embedding',
  'graph_creation',
  'learning_blocks',
  'completed',
  'partially_completed',
  'failed'
];

const stageRecordSchema = new mongoose.Schema({
  stage: { type: String, required: true },
  status: {
    type: String,
    enum: ['pending', 'running', 'completed', 'failed', 'skipped'],
    default: 'pending'
  },
  startedAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },
  retryCount: { type: Number, default: 0 },
  errorMessage: { type: String, default: null },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { _id: false });

const educationalDocumentSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200
  },
  originalFilename: {
    type: String,
    required: true,
    trim: true,
    maxlength: 220
  },
  storageFilename: {
    type: String,
    required: true,
    unique: true
  },
  mimeType: {
    type: String,
    required: true,
    default: 'application/pdf'
  },
  sizeBytes: {
    type: Number,
    required: true
  },
  sha256Hash: {
    type: String,
    required: true
  },
  // Separated ownership & visibility
  ownerUserId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  uploadedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  uploaderRole: {
    type: String,
    enum: ['school_admin', 'teacher', 'student'],
    required: true
  },
  scope: {
    type: String,
    enum: ['institution', 'class', 'private'],
    required: true
  },
  institutionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institution',
    default: null
  },
  targetClassIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class'
  }],
  targetAcademicYears: [{
    type: String,
    trim: true
  }],
  visibility: {
    type: String,
    enum: ['private_owner', 'assigned_classes', 'institution_wide'],
    required: true
  },
  publicationStatus: {
    type: String,
    enum: ['draft', 'published', 'archived'],
    default: 'published'
  },
  processingStatus: {
    type: String,
    enum: PROCESSING_STATUSES,
    default: 'uploaded'
  },
  lastError: {
    type: String,
    default: null
  },
  inspection: {
    pageCount: { type: Number, default: 0 },
    pdfClassification: {
      type: String,
      enum: ['text_based', 'image_scanned', 'mixed', 'unknown'],
      default: 'unknown'
    },
    hasTextLayer: { type: Boolean, default: false },
    hasEmbeddedImages: { type: Boolean, default: false },
    pageDimensions: [{
      _id: false,
      pageNumber: Number,
      width: Number,
      height: Number
    }],
    pdfMetadata: { type: mongoose.Schema.Types.Mixed, default: {} }
  },
  educationalMetadata: {
    subject: { type: String, trim: true, default: null },
    gradeOrLevel: { type: String, trim: true, default: null },
    curriculumOrSyllabus: { type: String, trim: true, default: null },
    language: { type: String, trim: true, default: 'unknown' },
    script: { type: String, trim: true, default: 'unknown' },
    metadataSource: {
      type: String,
      enum: ['document', 'user_provided', 'inferred'],
      default: 'inferred'
    },
    needsReview: { type: Boolean, default: true }
  },
  learningResourceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'LearningResource',
    default: null
  },
  stages: {
    type: [stageRecordSchema],
    default: []
  },
  aiCallTelemetry: {
    maxCallsAllowed: { type: Number, default: 5 },
    callsMade: { type: Number, default: 0 },
    provider: { type: String, default: null },
    model: { type: String, default: null },
    totalPromptTokens: { type: Number, default: 0 },
    totalCompletionTokens: { type: Number, default: 0 },
    totalTokens: { type: Number, default: 0 },
    limitReached: { type: Boolean, default: false },
    limitNote: { type: String, default: null },
    calls: [{
      _id: false,
      callIndex: Number,
      stageName: String,
      status: String,
      promptTokens: Number,
      completionTokens: Number,
      totalTokens: Number,
      durationMs: Number,
      error: String
    }]
  }
}, { timestamps: true });

educationalDocumentSchema.index({ sha256Hash: 1, scope: 1, institutionId: 1, ownerUserId: 1 });
educationalDocumentSchema.index({ scope: 1, institutionId: 1, publicationStatus: 1 });
educationalDocumentSchema.index({ targetClassIds: 1, publicationStatus: 1 });
educationalDocumentSchema.index({ ownerUserId: 1, scope: 1 });

module.exports = mongoose.model('EducationalDocument', educationalDocumentSchema);
module.exports.PROCESSING_STATUSES = PROCESSING_STATUSES;
