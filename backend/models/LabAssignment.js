const mongoose = require('mongoose');

const labAssignmentSchema = new mongoose.Schema({
  institutionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Institution', required: true },
  classId: { type: mongoose.Schema.Types.ObjectId, ref: 'Class', required: true, index: true },
  teacherId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  experimentId: { type: String, required: true, index: true },
  subject: { type: String, enum: ['physics', 'chemistry'], required: true },
  documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'EducationalDocument', default: null },
  subtopicId: { type: String, default: null },
  instructions: { type: String, default: '', maxlength: 500 },
  status: { type: String, enum: ['active', 'archived'], default: 'active' }
}, { timestamps: true });

labAssignmentSchema.index({ classId: 1, experimentId: 1 }, { unique: true });

module.exports = mongoose.model('LabAssignment', labAssignmentSchema);
