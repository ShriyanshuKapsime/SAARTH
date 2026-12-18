const mongoose = require('mongoose');

const assessmentEvidenceSchema = new mongoose.Schema({
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  sessionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'AssessmentSession',
    required: true
  },
  responseId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'AssessmentResponse',
    required: true
  },
  dimensionId: { type: Number, min: 1, max: 12, required: true },
  dimensionKey: { type: String, required: true },
  taskFamily: { type: String, required: true },
  evidenceSummary: { type: String, required: true },
  score01: { type: Number, min: 0, max: 1, required: true },
  qualityScore: { type: Number, min: 0, max: 1, default: 0.8 },
  contextValidity: { type: Boolean, default: true },
  supportBarrierObserved: { type: String, default: null },
  recordedAt: { type: Date, default: Date.now }
}, { timestamps: false });

assessmentEvidenceSchema.index({ studentId: 1, dimensionKey: 1, recordedAt: -1 });

module.exports = mongoose.model('AssessmentEvidence', assessmentEvidenceSchema);
