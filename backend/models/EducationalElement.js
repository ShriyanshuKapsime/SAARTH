const mongoose = require('mongoose');

const HIERARCHY_LEVELS = [
  'document', 'chapter', 'unit', 'section', 'subsection',
  'topic', 'subtopic', 'paragraph', 'definition', 'example',
  'exercise', 'question', 'diagram_ref', 'table_ref'
];

const ELEMENT_TYPES = [
  'chapter', 'section', 'topic', 'subtopic', 'concept',
  'definition', 'formula', 'principle', 'example', 'application',
  'exercise', 'question', 'learning_objective', 'prerequisite',
  'paragraph', 'table', 'diagram'
];

const educationalElementSchema = new mongoose.Schema({
  documentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'EducationalDocument',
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
  ownerUserId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  targetClassIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class'
  }],
  hierarchyLevel: {
    type: String,
    enum: HIERARCHY_LEVELS,
    required: true
  },
  elementType: {
    type: String,
    enum: ELEMENT_TYPES,
    required: true
  },
  title: {
    type: String,
    trim: true,
    default: ''
  },
  originalText: {
    type: String,
    required: true
  },
  normalizedText: {
    type: String,
    required: true
  },
  translatedText: {
    type: String,
    default: null
  },
  language: { type: String, default: 'unknown' },
  script: { type: String, default: 'unknown' },
  pageStart: { type: Number, required: true },
  pageEnd: { type: Number, required: true },
  chapterPath: { type: String, default: '' },
  sectionPath: { type: String, default: '' },
  parentElementId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'EducationalElement',
    default: null
  },
  orderIndex: { type: Number, default: 0 },
  extractionMethod: {
    type: String,
    enum: ['native_pdf', 'ocr', 'hybrid', 'llm_groq', 'deterministic_heuristic'],
    default: 'deterministic_heuristic'
  },
  ocrConfidence: { type: Number, default: null },
  aiConfidence: { type: Number, default: null },
  isInferred: { type: Boolean, default: false },
  reviewStatus: {
    type: String,
    enum: ['unreviewed', 'verified', 'corrected', 'rejected'],
    default: 'unreviewed'
  },
  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  reviewedAt: { type: Date, default: null }
}, { timestamps: true });

educationalElementSchema.index({ documentId: 1, orderIndex: 1 });
educationalElementSchema.index({ documentId: 1, elementType: 1 });

module.exports = mongoose.model('EducationalElement', educationalElementSchema);
module.exports.HIERARCHY_LEVELS = HIERARCHY_LEVELS;
module.exports.ELEMENT_TYPES = ELEMENT_TYPES;
