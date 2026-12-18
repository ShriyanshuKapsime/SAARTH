const mongoose = require('mongoose');

const NODE_TYPES = [
  'DOCUMENT',
  'SUBJECT',
  'CHAPTER',
  'SUBTOPIC',
  'SECTION',
  'SUBSECTION',
  'LEARNING_OBJECTIVE',
  'CONCEPT',
  'SUBCONCEPT',
  'DEFINITION',
  'EXPLANATION',
  'FORMULA',
  'EXAMPLE',
  'EXPERIMENT',
  'DIAGRAM',
  'TABLE',
  'ACTIVITY',
  'QUESTION',
  'ASSESSMENT',
  'SKILL',
  'MISCONCEPTION',
  'PROCESS_STEP',
  'COMPARISON',
  'APPLICATION',
  'REVISION_FACT',
  'DERIVATION'
];

const sourceProvenanceSchema = new mongoose.Schema({
  documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'EducationalDocument', required: true },
  elementId: { type: mongoose.Schema.Types.ObjectId, ref: 'EducationalElement', default: null },
  templateEntityId: { type: String, default: null },
  pageStart: { type: Number, required: true },
  pageEnd: { type: Number, required: true },
  boundingBox: {
    x: { type: Number, default: null },
    y: { type: Number, default: null },
    width: { type: Number, default: null },
    height: { type: Number, default: null }
  },
  supportingText: { type: String, required: true },
  extractionMethod: { type: String, required: true },
  confidence: { type: Number, default: 0.75 },
  isInferred: { type: Boolean, default: false }
}, { _id: false });

const knowledgeGraphNodeSchema = new mongoose.Schema({
  stableId: { type: String, required: true },
  nodeKey: { type: String, required: true },
  nodeType: {
    type: String,
    enum: NODE_TYPES,
    required: true
  },
  label: { type: String, required: true, trim: true, maxlength: 240 },
  normalizedLabel: { type: String, required: true, lowercase: true, trim: true },
  aliases: [{
    _id: false,
    text: String,
    language: String
  }],
  description: { type: String, default: '' },
  parentStableId: { type: String, default: null },
  primarySubtopicId: { type: String, default: null },
  subtopicIds: [{ type: String }],
  curriculumMeta: {
    subject: { type: String, default: null },
    gradeOrLevel: { type: String, default: null },
    chapterTitle: { type: String, default: null },
    learningObjectives: [{ type: String }]
  },
  language: { type: String, default: 'unknown' },
  script: { type: String, default: 'unknown' },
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
  primaryDocumentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'EducationalDocument',
    required: true
  },
  sources: {
    type: [sourceProvenanceSchema],
    validate: {
      validator: (arr) => Array.isArray(arr) && arr.length > 0,
      message: 'Every knowledge graph node must have source provenance.'
    }
  },
  canonicalConceptId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'KnowledgeGraphNode',
    default: null
  },
  reviewStatus: {
    type: String,
    enum: ['unreviewed', 'verified', 'corrected', 'rejected'],
    default: 'unreviewed'
  },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true });

knowledgeGraphNodeSchema.index({ primaryDocumentId: 1, nodeType: 1 });
knowledgeGraphNodeSchema.index({ nodeKey: 1, scope: 1, institutionId: 1, ownerUserId: 1 });
knowledgeGraphNodeSchema.index({ normalizedLabel: 1, scope: 1, institutionId: 1 });

module.exports = mongoose.model('KnowledgeGraphNode', knowledgeGraphNodeSchema);
module.exports.NODE_TYPES = NODE_TYPES;
