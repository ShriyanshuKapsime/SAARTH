const mongoose = require('mongoose');

const sourceRefSchema = new mongoose.Schema({
  _id: false,
  documentId: { type: String, default: null },
  chapterTitle: { type: String, default: null },
  subtopicId: { type: String, default: null },
  subtopicTitle: { type: String, default: null },
  blockId: { type: String, default: null },
  blockFormat: { type: String, default: null },
  pageStart: { type: Number, default: null },
  pageEnd: { type: Number, default: null },
  kgView: { type: String, default: null },
  label: { type: String, default: '' }
});

const tutorMessageSchema = new mongoose.Schema({
  _id: false,
  messageId: { type: String, required: true },
  role: { type: String, enum: ['student', 'tutor'], required: true },
  text: { type: String, required: true },
  rawTranscript: { type: String, default: null },
  inputModality: { type: String, enum: ['text', 'voice'], default: 'text' },
  language: { type: String, default: 'en' },
  conceptIds: [{ type: String }],
  voiceText: { type: String, default: '' },
  structuredResponse: {
    responseType: {
      type: String,
      enum: [
        'explanation',
        'problem_solution',
        'clarification',
        'guided_practice',
        'comprehension_check',
        'redirection'
      ],
      default: 'explanation'
    },
    conceptIds: [{ type: String }],
    steps: [{ type: String }],
    formulas: [{
      _id: false,
      title: { type: String, default: '' },
      expression: { type: String, default: '' },
      explanation: { type: String, default: '' }
    }],
    examples: [{ type: String }],
    checkUnderstanding: { type: String, default: null },
    sourceReferences: [sourceRefSchema],
    suggestedFollowUp: { type: String, default: null },
    recommendedBlock: {
      blockId: { type: String, default: null },
      format: { type: String, default: null },
      title: { type: String, default: null },
      reason: { type: String, default: null }
    },
    adaptationStrategy: { type: String, default: 'cnv_adaptive_explanation' },
    scopeLevel: {
      type: String,
      enum: ['level_1_current', 'level_2_related_subject', 'level_3_same_grade', 'bounded_preview', 'out_of_scope'],
      default: 'level_1_current'
    },
    beyondCurrentSyllabus: { type: Boolean, default: false },
    fallbackUsed: { type: Boolean, default: false },
    providerError: {
      code: { type: String, default: null },
      model: { type: String, default: null },
      message: { type: String, default: null }
    }
  },
  createdAt: { type: Date, default: Date.now }
});

const tutorConversationSchema = new mongoose.Schema({
  conversationId: { type: String, required: true, unique: true, index: true },
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  institutionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Institution', default: null },
  title: { type: String, default: 'SAARTH AI Tutor Session', maxlength: 180 },
  mode: { type: String, enum: ['subtopic', 'chapter', 'subject_general'], default: 'subject_general' },
  contextBinding: {
    documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'EducationalDocument', default: null },
    chapterTitle: { type: String, default: null },
    subtopicId: { type: String, default: null },
    subtopicTitle: { type: String, default: null },
    activeBlockId: { type: String, default: null },
    activeBlockFormat: { type: String, default: null },
    activeConceptIds: [{ type: String }],
    subject: { type: String, default: null },
    gradeOrLevel: { type: String, default: null }
  },
  preferredLanguage: { type: String, default: 'en' },
  lastDetectedLanguage: { type: String, default: 'en' },
  learningSignals: {
    struggledConceptIds: [{ type: String }],
    masteredConceptIds: [{ type: String }],
    lastStrategiesUsed: [{ type: String }],
    helpfulStrategies: [{ type: String }],
    examplesUsed: [{ type: String }],
    recommendedBlockIds: [{ type: String }]
  },
  messages: [tutorMessageSchema],
  status: { type: String, enum: ['active', 'archived'], default: 'active' }
}, { timestamps: true });

tutorConversationSchema.index({ studentId: 1, updatedAt: -1 });
tutorConversationSchema.index({ studentId: 1, 'contextBinding.documentId': 1, 'contextBinding.subtopicId': 1 });

module.exports = mongoose.model('TutorConversation', tutorConversationSchema);
