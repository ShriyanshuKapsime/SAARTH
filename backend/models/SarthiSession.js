const mongoose = require('mongoose');

const sarthiTurnSchema = new mongoose.Schema({
  _id: false,
  role: { type: String, enum: ['user', 'assistant', 'tool'], required: true },
  text: { type: String, default: '', maxlength: 4000 },
  language: { type: String, default: 'en' },
  toolName: { type: String, default: null },
  toolSuccess: { type: Boolean, default: null },
  uiActions: { type: [mongoose.Schema.Types.Mixed], default: [] },
  at: { type: Date, default: Date.now }
});

const sarthiPendingConfirmSchema = new mongoose.Schema({
  _id: false,
  confirmId: { type: String, required: true },
  toolName: { type: String, required: true },
  args: { type: mongoose.Schema.Types.Mixed, default: {} },
  uiAction: { type: mongoose.Schema.Types.Mixed, default: null },
  previewTitle: { type: String, required: true },
  impactSummary: { type: String, required: true },
  roleAtCreation: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
  consumed: { type: Boolean, default: false }
});

const sarthiSessionSchema = new mongoose.Schema({
  sessionId: { type: String, required: true, unique: true, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  role: { type: String, enum: ['student', 'teacher', 'school_admin', 'parent'], required: true },
  institutionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Institution', default: null },
  preferredLanguage: { type: String, default: 'en' },

  screenSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
  screenUpdatedAt: { type: Date, default: null },

  turns: { type: [sarthiTurnSchema], default: [] },
  pendingConfirmations: { type: [sarthiPendingConfirmSchema], default: [] }
}, { timestamps: true });

sarthiSessionSchema.index({ userId: 1, role: 1 }, { unique: true });

module.exports = mongoose.model('SarthiSession', sarthiSessionSchema);
