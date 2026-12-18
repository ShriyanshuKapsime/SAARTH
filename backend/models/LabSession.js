const mongoose = require('mongoose');

const LAB_STAGES = [
  'introduction',
  'apparatus',
  'perform',
  'observations',
  'calculations',
  'conclusion',
  'assessment',
  'completed'
];

const labTrialSchema = new mongoose.Schema({
  _id: false,
  trialNumber: { type: Number, required: true },
  inputs: { type: mongoose.Schema.Types.Mixed, default: {} },
  measurements: { type: mongoose.Schema.Types.Mixed, default: {} },
  calculated: { type: mongoose.Schema.Types.Mixed, default: {} },
  qualitativeObservation: { type: String, default: '' },
  validated: { type: Boolean, default: true },
  recordedAt: { type: Date, default: Date.now }
});

const labSessionSchema = new mongoose.Schema({
  sessionId: { type: String, required: true, unique: true, index: true },
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  institutionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Institution', default: null },
  experimentId: { type: String, required: true, index: true },
  subject: { type: String, enum: ['physics', 'chemistry'], required: true },
  gradeOrLevel: { type: String, default: 'Class 9' },

  currentStage: { type: String, enum: LAB_STAGES, default: 'introduction' },
  completedStages: [{ type: String, enum: LAB_STAGES }],
  identifiedApparatus: [{ type: String }],

  // Domain-specific authoritative simulation state
  benchState: { type: mongoose.Schema.Types.Mixed, default: {} },
  actionHistory: [{
    _id: false,
    action: String,
    feedback: String,
    isError: { type: Boolean, default: false },
    at: { type: Date, default: Date.now }
  }],

  trials: [labTrialSchema],

  calculationWork: {
    formulaUsed: { type: String, default: '' },
    substitutionText: { type: String, default: '' },
    submittedResult: { type: Number, default: null },
    submittedSecondaryMap: { type: mongoose.Schema.Types.Mixed, default: {} },
    unit: { type: String, default: '' },
    expectedResult: { type: Number, default: null },
    percentError: { type: Number, default: null },
    isWithinTolerance: { type: Boolean, default: false },
    feedback: { type: String, default: '' },
    submittedAt: { type: Date, default: null }
  },

  conclusion: {
    observationSummary: { type: String, default: '' },
    relationshipEstablished: { type: String, default: '' },
    finalResultStatement: { type: String, default: '' },
    objectiveAchieved: { type: Boolean, default: true },
    feedback: { type: String, default: '' },
    submittedAt: { type: Date, default: null }
  },

  assessmentState: {
    passingThreshold: { type: Number, default: 60 },
    attemptsCount: { type: Number, default: 0 },
    bestScorePct: { type: Number, default: 0 },
    passed: { type: Boolean, default: false },
    completedAt: { type: Date, default: null },
    lastAnswers: [{
      _id: false,
      questionIndex: Number,
      questionText: String,
      submittedAnswer: String,
      expectedAnswer: String,
      isCorrect: Boolean,
      feedback: String
    }]
  },

  linkedConceptIds: [{ type: String }],
  report: { type: mongoose.Schema.Types.Mixed, default: null },
  status: { type: String, enum: ['in_progress', 'completed'], default: 'in_progress' }
}, { timestamps: true });

labSessionSchema.index({ studentId: 1, experimentId: 1 });
labSessionSchema.index({ studentId: 1, updatedAt: -1 });

module.exports = mongoose.model('LabSession', labSessionSchema);
module.exports.LAB_STAGES = LAB_STAGES;
