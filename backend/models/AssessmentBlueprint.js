const mongoose = require('mongoose');

const assessmentBlueprintSchema = new mongoose.Schema({
  blueprintId: { type: String, required: true, unique: true, trim: true },
  gradeBand: {
    type: String,
    enum: ['classes_1_2', 'classes_3_5', 'classes_6_8', 'classes_9_10', 'classes_11_12', 'adults'],
    required: true
  },
  title: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  ageRangeLabel: { type: String, required: true },
  moduleOrder: [{
    _id: false,
    moduleId: { type: String, enum: ['A', 'B', 'C', 'D', 'E', 'F'], required: true },
    title: { type: String, required: true },
    dimensionKeys: [{ type: String }],
    minItems: { type: Number, default: 2 },
    maxItems: { type: Number, default: 5 },
    estimatedMinutes: { type: Number, default: 4 }
  }],
  stoppingRules: {
    minItemsPerDimension: { type: Number, default: 2 },
    maxItemsPerDimension: { type: Number, default: 4 },
    sufficientEvidenceMinCount: { type: Number, default: 2 },
    sufficientEvidenceMinConfidence: { type: Number, default: 0.65 },
    targetInformation: { type: Number, default: 1.5 }
  },
  scoringVersion: { type: String, default: 'v1.0-provisional-rubric' },
  calibrationPolicy: {
    type: String,
    default: 'Unverified newly authored item bank; scores marked provisional until psychometric norming.'
  },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('AssessmentBlueprint', assessmentBlueprintSchema);
