const mongoose = require('mongoose');

const syncEventRecordSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  eventId: { type: String, required: true, trim: true, maxlength: 120 },
  role: { type: String, required: true },
  eventType: {
    type: String,
    required: true,
    enum: [
      'SUBTOPIC_PROGRESS',
      'SUBTOPIC_QUIZ_ATTEMPT',
      'LAB_ACTIVITY_SNAPSHOT',
      'FINANCE_SIM_SAVED',
      'CODING_PROJECT_SAVED',
      'SKILL_ACTIVITY_SUBMITTED'
    ]
  },
  targetId: { type: String, default: '' },
  contentVersion: { type: String, default: '' },
  attemptId: { type: String, default: null },
  deviceId: { type: String, default: 'browser_unknown', maxlength: 100 },
  clientTimestamp: { type: Date, default: null },
  serverProcessedAt: { type: Date, default: Date.now },
  status: {
    type: String,
    enum: ['processed', 'conflict_resolved', 'rejected'],
    required: true
  },
  conflictNote: { type: String, default: null },
  resultSummary: { type: mongoose.Schema.Types.Mixed, default: null }
}, { timestamps: true });

syncEventRecordSchema.index({ userId: 1, eventId: 1 }, { unique: true });

module.exports = mongoose.model('SyncEventRecord', syncEventRecordSchema);
