const mongoose = require('mongoose');

const assessmentItemSchema = new mongoose.Schema({
  itemId: { type: String, required: true, unique: true, trim: true },
  dimensionId: { type: Number, min: 1, max: 12, required: true },
  dimensionKey: { type: String, required: true },
  moduleId: { type: String, enum: ['A', 'B', 'C', 'D', 'E', 'F'], required: true },
  construct: { type: String, required: true },
  subConstruct: { type: String, default: '' },
  taskType: {
    type: String,
    enum: [
      'phonological_manipulation',
      'vocabulary_comprehension',
      'reading_passage_mcq',
      'word_nonword_decoding',
      'written_expression_rubric',
      'magnitude_comparison',
      'number_line_estimation',
      'arithmetic_fluency',
      'math_word_problem',
      'sequence_memory',
      'rule_switch_executive',
      'planning_sequencing',
      'inhibition_stroop_like',
      'target_detection_attention',
      'familiar_processing_speed',
      'pattern_rule_discovery',
      'analogical_reasoning',
      'spatial_rotation_diagram',
      'instructional_comparison',
      'accessibility_inventory'
    ],
    required: true
  },
  gradeBand: {
    type: String,
    enum: ['classes_1_2', 'classes_3_5', 'classes_6_8', 'classes_9_10', 'classes_11_12', 'adults', 'all'],
    required: true
  },
  ageRange: { type: String, default: 'all' },
  language: { type: String, default: 'en' },
  difficultyLevel: { type: Number, min: 1, max: 5, default: 2 },
  prompt: { type: String, required: true },
  instructions: { type: String, default: '' },
  stimulus: { type: mongoose.Schema.Types.Mixed, default: {} },
  responseType: {
    type: String,
    enum: ['mcq', 'structured_text', 'sequence_input', 'numeric_input', 'slider_estimation', 'timed_target', 'preference_choice', 'comparison_pair', 'memory_flash_grid', 'two_phase_rule_switch', 'matched_text_audio'],
    required: true
  },
  responseOptions: [{
    _id: false,
    id: String,
    label: String,
    value: mongoose.Schema.Types.Mixed
  }],
  correctAnswer: { type: mongoose.Schema.Types.Mixed, default: null },
  scoringRubric: { type: mongoose.Schema.Types.Mixed, default: {} },
  partialCreditRules: [{
    _id: false,
    condition: String,
    creditFraction: Number,
    label: String
  }],
  errorCategories: [{ type: String }],
  estimatedDurationSec: { type: Number, default: 45 },
  isTimedConstruct: { type: Boolean, default: false },
  scoringMethod: {
    type: String,
    enum: ['binary_exact', 'partial_credit_rubric', 'sequence_accuracy', 'numeric_tolerance', 'attention_dprime_proxy', 'preference_non_diagnostic', 'learning_gain_comparison'],
    required: true
  },
  irtParams: {
    model: { type: String, enum: ['none', '2PL', 'GRM'], default: 'none' },
    a: { type: Number, default: null },
    b: { type: Number, default: null },
    thresholds: [{ type: Number }],
    isCalibrated: { type: Boolean, default: false }
  },
  evidenceFields: [{ type: String }],
  accessibilityOptions: {
    supportsAudioTts: { type: Boolean, default: true },
    supportsVoiceInput: { type: Boolean, default: true },
    supportsUntimedMode: { type: Boolean, default: true },
    visualAlternativeText: { type: String, default: '' }
  },
  researchBasis: {
    whatIsMeasured: { type: String, required: true },
    relevance: { type: String, required: true },
    observableEvidence: { type: String, required: true },
    rubricMeasure: { type: String, required: true },
    knownLimitations: { type: String, required: true }
  },
  sourceReferences: [{ type: String }],
  calibrationStatus: {
    type: String,
    enum: ['provisional_uncalibrated', 'pilot_review', 'calibrated'],
    default: 'provisional_uncalibrated'
  }
}, { timestamps: true });

assessmentItemSchema.index({ gradeBand: 1, moduleId: 1, dimensionKey: 1, difficultyLevel: 1 });

module.exports = mongoose.model('AssessmentItem', assessmentItemSchema);
