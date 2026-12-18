const mongoose = require('mongoose');

const SKILL_LEVELS = ['beginner', 'intermediate', 'advanced'];

const skillProgressSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  institutionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Institution', default: null },
  domain: { type: String, enum: ['coding', 'finance'], required: true, index: true },

  currentLevel: { type: String, enum: SKILL_LEVELS, default: 'beginner' },

  enrolledTracks: [{
    _id: false,
    pathId: { type: String, required: true },
    level: { type: String, enum: SKILL_LEVELS, default: 'beginner' },
    enrolledAt: { type: Date, default: Date.now }
  }],

  completedLessons: [{
    _id: false,
    pathId: { type: String, required: true },
    moduleId: { type: String, required: true },
    lessonId: { type: String, required: true },
    verificationType: { type: String, default: 'exercise' },
    scorePct: { type: Number, default: 100 },
    completedAt: { type: Date, default: Date.now }
  }],

  activityAttempts: [{
    _id: false,
    activityId: { type: String, required: true },
    pathId: { type: String, required: true },
    activityType: { type: String, default: 'exercise' },
    passed: { type: Boolean, default: false },
    scorePct: { type: Number, default: 0 },
    evidenceSummary: { type: String, default: '' },
    attemptedAt: { type: Date, default: Date.now }
  }],

  solvedProblems: [{
    _id: false,
    exerciseId: { type: String, required: true },
    pathId: { type: String, required: true },
    language: { type: String, required: true },
    passedCases: { type: Number, default: 0 },
    totalCases: { type: Number, default: 0 },
    solvedAt: { type: Date, default: Date.now }
  }],

  completedProjects: [{
    _id: false,
    projectSpecId: { type: String, required: true },
    title: { type: String, required: true },
    level: { type: String, enum: SKILL_LEVELS, default: 'beginner' },
    workspaceProjectId: { type: String, default: null },
    verificationNote: { type: String, default: '' },
    completedAt: { type: Date, default: Date.now }
  }],

  completedSimulations: [{
    _id: false,
    simulatorType: { type: String, required: true },
    scenarioId: { type: String, required: true },
    decisionScorePct: { type: Number, default: 0 },
    summary: { type: String, default: '' },
    completedAt: { type: Date, default: Date.now }
  }],

  demonstratedCompetencies: [{
    _id: false,
    code: { type: String, required: true },
    label: { type: String, required: true },
    level: { type: String, enum: SKILL_LEVELS, default: 'beginner' },
    demonstratedAt: { type: Date, default: Date.now }
  }],

  devSetupChecklist: [{ type: String }]
}, { timestamps: true });

skillProgressSchema.index({ studentId: 1, domain: 1 }, { unique: true });

module.exports = mongoose.model('SkillProgress', skillProgressSchema);
module.exports.SKILL_LEVELS = SKILL_LEVELS;
