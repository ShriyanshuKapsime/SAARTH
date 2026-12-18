const mongoose = require('mongoose');

const learningPreferenceProfileSchema = new mongoose.Schema({
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },
  sessionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'AssessmentSession',
    default: null
  },
  preferredLanguage: { type: String, default: 'en' },
  languagesSpoken: [{ type: String }],
  instructionLanguage: { type: String, default: 'en' },
  preferredFormat: {
    type: String,
    enum: ['text', 'audio', 'visual_diagrams', 'step_by_step', 'multimodal'],
    default: 'multimodal'
  },
  interactionPreference: {
    type: String,
    enum: ['independent', 'guided', 'interactive_practice', 'mixed'],
    default: 'guided'
  },
  pacingPreference: {
    type: String,
    enum: ['self_paced_untimed', 'structured_checkpoints', 'short_bursts'],
    default: 'self_paced_untimed'
  },
  accessibilityPreferences: {
    prefersAudioExplanation: { type: Boolean, default: false },
    prefersVoiceInput: { type: Boolean, default: false },
    prefersLargerText: { type: Boolean, default: false },
    prefersHighContrast: { type: Boolean, default: false },
    prefersReducedTimePressure: { type: Boolean, default: true }
  },
  reportedBarriers: [{ type: String }]
}, { timestamps: true });

module.exports = mongoose.model('LearningPreferenceProfile', learningPreferenceProfileSchema);
