const mongoose = require('mongoose');

const codeFileSchema = new mongoose.Schema({
  _id: false,
  path: { type: String, required: true, trim: true, maxlength: 120 },
  content: { type: String, default: '', maxlength: 65536 },
  isEntry: { type: Boolean, default: false }
});

const skillCodeProjectSchema = new mongoose.Schema({
  projectId: { type: String, required: true, unique: true, index: true },
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  institutionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Institution', default: null },

  title: { type: String, required: true, trim: true, maxlength: 140 },
  description: { type: String, default: '', maxlength: 500 },
  language: {
    type: String,
    enum: ['python', 'c', 'cpp', 'java', 'javascript', 'web'],
    required: true
  },

  pathId: { type: String, default: null },
  lessonId: { type: String, default: null },
  exerciseId: { type: String, default: null },
  projectSpecId: { type: String, default: null },

  files: { type: [codeFileSchema], default: [] },
  lastStdin: { type: String, default: '', maxlength: 8192 },
  lastRunSummary: {
    status: { type: String, default: 'not_run' },
    exitCode: { type: Number, default: null },
    provider: { type: String, default: null },
    stdoutPreview: { type: String, default: '' },
    stderrPreview: { type: String, default: '' },
    ranAt: { type: Date, default: null }
  },
  forkedFromProjectId: { type: String, default: null }
}, { timestamps: true });

skillCodeProjectSchema.index({ studentId: 1, updatedAt: -1 });

module.exports = mongoose.model('SkillCodeProject', skillCodeProjectSchema);
