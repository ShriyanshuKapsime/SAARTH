const mongoose = require('mongoose');

const HIERARCHY_RELATIONS = [
  'CONTAINS',
  'HAS_SUBTOPIC',
  'HAS_SECTION',
  'HAS_SUBSECTION'
];

const EDUCATIONAL_RELATIONS = [
  'PREREQUISITE_OF',
  'REQUIRES',
  'PROVIDES_EVIDENCE_FOR',
  'CONTRADICTS',
  'EXPLAINS',
  'EXPLAINED_BY',
  'HAS_DEFINITION',
  'FORMULA_FOR',
  'DERIVED_FROM',
  'ILLUSTRATED_BY',
  'REPRESENTED_BY',
  'ASSESSED_BY',
  'ASSESSES',
  'APPLIED_IN',
  'HAS_PROCESS_STEP',
  'NEXT_STEP',
  'CAUSES',
  'COMPARED_WITH',
  'CLASSIFIED_AS',
  'HAS_MISCONCEPTION',
  'CORRECTED_BY',
  'REINFORCED_BY',
  'ALIGNS_WITH_OBJECTIVE',
  'BELONGS_TO_SUBTOPIC',
  'CROSS_SUBTOPIC_LINK',
  'RELATED_TO',
  'PART_OF_CONCEPT',
  'SAME_CONCEPT_AS'
];

const RELATION_TYPES = [...HIERARCHY_RELATIONS, ...EDUCATIONAL_RELATIONS];

const knowledgeGraphEdgeSchema = new mongoose.Schema({
  fromNodeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'KnowledgeGraphNode',
    required: true
  },
  toNodeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'KnowledgeGraphNode',
    required: true
  },
  edgeCategory: {
    type: String,
    enum: ['hierarchy', 'educational'],
    required: true
  },
  scopeLevel: {
    type: String,
    enum: ['chapter', 'subtopic', 'cross_subtopic'],
    default: 'subtopic'
  },
  subtopicIds: [{ type: String }],
  relationType: {
    type: String,
    enum: RELATION_TYPES,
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
  documentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'EducationalDocument',
    required: true
  },
  pageStart: { type: Number, required: true },
  pageEnd: { type: Number, required: true },
  supportingText: { type: String, required: true },
  extractionMethod: { type: String, required: true },
  confidence: { type: Number, default: 0.75 },
  isInferred: { type: Boolean, default: false },
  reviewStatus: {
    type: String,
    enum: ['unreviewed', 'verified', 'corrected', 'rejected'],
    default: 'unreviewed'
  },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true });

knowledgeGraphEdgeSchema.index({ documentId: 1, edgeCategory: 1, relationType: 1 });
knowledgeGraphEdgeSchema.index({ fromNodeId: 1, toNodeId: 1, relationType: 1 }, { unique: true });

module.exports = mongoose.model('KnowledgeGraphEdge', knowledgeGraphEdgeSchema);
module.exports.HIERARCHY_RELATIONS = HIERARCHY_RELATIONS;
module.exports.EDUCATIONAL_RELATIONS = EDUCATIONAL_RELATIONS;
module.exports.RELATION_TYPES = RELATION_TYPES;
