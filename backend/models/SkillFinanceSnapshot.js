const mongoose = require('mongoose');

const skillFinanceSnapshotSchema = new mongoose.Schema({
  snapshotId: { type: String, required: true, unique: true, index: true },
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  institutionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Institution', default: null },

  simulatorType: {
    type: String,
    enum: ['sip', 'interest_inflation', 'mutual_funds', 'portfolio', 'budget_game', 'emergency_game', 'risk_return_game'],
    required: true,
    index: true
  },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  inputs: { type: mongoose.Schema.Types.Mixed, default: {} },
  deterministicOutputs: { type: mongoose.Schema.Types.Mixed, default: {} },
  studentReasoning: { type: String, default: '', maxlength: 1000 },
  feedback: { type: String, default: '' },
  scorePct: { type: Number, default: null }
}, { timestamps: true });

skillFinanceSnapshotSchema.index({ studentId: 1, createdAt: -1 });

module.exports = mongoose.model('SkillFinanceSnapshot', skillFinanceSnapshotSchema);
