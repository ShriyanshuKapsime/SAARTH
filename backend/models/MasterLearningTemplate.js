const mongoose = require('mongoose');

const correctionEntrySchema = new mongoose.Schema({
  editedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  editedAt: { type: Date, default: Date.now },
  targetPath: { type: String, required: true },
  previousValue: { type: mongoose.Schema.Types.Mixed },
  newValue: { type: mongoose.Schema.Types.Mixed },
  note: { type: String, default: '' }
}, { _id: false });

const validationIssueSchema = new mongoose.Schema({
  severity: { type: String, enum: ['error', 'warning'], default: 'warning' },
  code: { type: String, required: true },
  message: { type: String, required: true },
  entityType: { type: String, default: 'template' },
  entityId: { type: String, default: null },
  pageNumber: { type: Number, default: null }
}, { _id: false });

const masterLearningTemplateSchema = new mongoose.Schema({
  documentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'EducationalDocument',
    required: true,
    unique: true
  },
  scope: { type: String, enum: ['institution', 'class', 'private'], required: true },
  institutionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Institution', default: null },
  ownerUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  targetClassIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Class' }],

  metadata: {
    title: { type: String, required: true },
    subject: { type: String, default: null },
    gradeOrLevel: { type: String, default: null },
    curriculumOrSyllabus: { type: String, default: null },
    language: { type: String, default: 'unknown' },
    script: { type: String, default: 'unknown' },
    pageCount: { type: Number, default: 0 },
    pdfClassification: { type: String, default: 'unknown' }
  },

  chapters: [{
    _id: false,
    id: String,
    chapterNumber: String,
    title: String,
    pageStart: Number,
    pageEnd: Number,
    confidence: Number,
    reviewStatus: { type: String, default: 'unreviewed' },
    sections: [{
      _id: false,
      id: String,
      sectionCode: String,
      title: String,
      pageStart: Number,
      pageEnd: Number,
      summary: String,
      subsections: [{
        _id: false,
        id: String,
        sectionCode: String,
        title: String,
        pageStart: Number,
        pageEnd: Number
      }]
    }]
  }],

  learningObjectives: [{
    _id: false,
    id: String,
    text: String,
    chapterTitle: String,
    sectionTitle: String,
    subtopicId: String,
    pageNumber: Number,
    confidence: Number,
    extractionMethod: String,
    reviewStatus: { type: String, default: 'unreviewed' }
  }],

  subtopics: [{
    _id: false,
    subtopicId: String,
    sectionCode: String,
    title: String,
    overview: String,
    detailedExplanation: String,
    sourceSections: [String],
    pageStart: Number,
    pageEnd: Number,
    learningObjectives: [String],
    canonicalConceptIds: [String],
    prerequisiteSubtopicIds: [String],
    relatedSubtopicIds: [String],
    terminology: [{ _id: false, term: String, definition: String, sourceDerived: { type: Boolean, default: true } }],
    extractionMethod: String,
    confidence: Number,
    reviewStatus: { type: String, default: 'unreviewed' }
  }],

  concepts: [{
    _id: false,
    id: String,
    stableConceptId: String,
    title: String,
    summary: String,
    explanation: String,
    detailedExplanation: String,
    sourceDerived: { type: Boolean, default: true },
    definitions: [String],
    subconcepts: [String],
    parentSection: String,
    primarySubtopicId: String,
    subtopicIds: [String],
    chapterTitle: String,
    learningObjectives: [String],
    pageStart: Number,
    pageEnd: Number,
    skills: [String],
    misconceptions: [String],
    misconceptionCorrections: [{ _id: false, misconception: String, correction: String }],
    processSteps: [String],
    causeEffects: [{ _id: false, cause: String, effect: String }],
    applications: [String],
    revisionPrompts: [{ _id: false, fact: String, prompt: String, answer: String }],
    extractionMethod: String,
    confidence: Number,
    reviewStatus: { type: String, default: 'unreviewed' }
  }],

  formulas: [{
    _id: false,
    id: String,
    title: String,
    expression: String,
    derivation: String,
    variables: [{ _id: false, symbol: String, meaning: String }],
    associatedConcept: String,
    associatedConceptId: String,
    subtopicId: String,
    pageNumber: Number,
    extractionMethod: String,
    confidence: Number,
    reviewStatus: { type: String, default: 'unreviewed' }
  }],

  comparisons: [{
    _id: false,
    id: String,
    title: String,
    itemsCompared: [String],
    similarities: [String],
    differences: [String],
    associatedConceptIds: [String],
    subtopicIds: [String],
    pageNumber: Number
  }],

  workedExamples: [{
    _id: false,
    id: String,
    title: String,
    problemStatement: String,
    solutionSteps: [String],
    associatedConcept: String,
    subtopicId: String,
    pageNumber: Number,
    extractionMethod: String,
    confidence: Number,
    reviewStatus: { type: String, default: 'unreviewed' }
  }],

  experimentsAndActivities: [{
    _id: false,
    id: String,
    kind: { type: String, enum: ['experiment', 'activity', 'demonstration', 'project'], default: 'activity' },
    title: String,
    description: String,
    associatedConcepts: [String],
    subtopicId: String,
    pageNumber: Number,
    extractionMethod: String,
    confidence: Number,
    reviewStatus: { type: String, default: 'unreviewed' }
  }],

  visualAssets: [{
    _id: false,
    id: String,
    assetType: { type: String, enum: ['diagram', 'table'], required: true },
    labelCode: String,
    caption: String,
    description: String,
    labels: [String],
    associatedConcepts: [String],
    subtopicIds: [String],
    pageNumber: Number,
    boundingBox: { x: Number, y: Number, width: Number, height: Number },
    imageFilename: String,
    tableData: {
      headers: [String],
      rows: [[String]]
    },
    extractionMethod: String,
    confidence: Number,
    reviewStatus: { type: String, default: 'unreviewed' }
  }],

  assessments: [{
    _id: false,
    id: String,
    questionText: String,
    questionType: {
      type: String,
      enum: ['conceptual', 'numerical', 'practice', 'assertion_reason', 'short_answer', 'mcq'],
      default: 'conceptual'
    },
    associatedConcepts: [String],
    subtopicId: String,
    pageNumber: Number,
    difficultyEstimate: { type: String, enum: ['easy', 'medium', 'hard', 'unknown'], default: 'unknown' },
    answerOrSolution: { type: String, default: null },
    solutionSource: { type: String, enum: ['textbook_explicit', 'ai_generated', 'none'], default: 'none' },
    extractionMethod: String,
    confidence: Number,
    reviewStatus: { type: String, default: 'unreviewed' }
  }],

  prerequisites: [{
    _id: false,
    id: String,
    fromConcept: String,
    toConcept: String,
    evidence: String,
    pageNumber: Number,
    isInferred: Boolean,
    confidence: Number,
    reviewStatus: { type: String, default: 'unreviewed' }
  }],

  validationReport: {
    status: { type: String, enum: ['validated', 'needs_review', 'failed'], default: 'needs_review' },
    qualityScore: { type: Number, default: 0 },
    issues: [validationIssueSchema],
    stats: {
      chapterCount: { type: Number, default: 0 },
      sectionCount: { type: Number, default: 0 },
      conceptCount: { type: Number, default: 0 },
      diagramCount: { type: Number, default: 0 },
      tableCount: { type: Number, default: 0 },
      formulaCount: { type: Number, default: 0 },
      questionCount: { type: Number, default: 0 },
      activityCount: { type: Number, default: 0 },
      prerequisiteCount: { type: Number, default: 0 },
      lowConfidenceCount: { type: Number, default: 0 },
      rejectedNoiseCount: { type: Number, default: 0 }
    }
  },

  correctionHistory: [correctionEntrySchema]
}, { timestamps: true });

masterLearningTemplateSchema.index({ scope: 1, institutionId: 1 });
masterLearningTemplateSchema.index({ ownerUserId: 1, scope: 1 });

module.exports = mongoose.model('MasterLearningTemplate', masterLearningTemplateSchema);
