const mongoose = require('mongoose');

const teacherClassAssignmentSchema = new mongoose.Schema({
  institutionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institution',
    required: true
  },
  classId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class',
    required: true
  },
  teacherId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  subject: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80
  },
  academicYear: {
    type: String,
    required: true,
    trim: true,
    maxlength: 20
  },
  assignmentRole: {
    type: String,
    enum: ['class_teacher', 'subject_teacher'],
    default: 'subject_teacher'
  },
  status: {
    type: String,
    enum: ['active', 'inactive'],
    default: 'active'
  },
  assignedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  assignedAt: {
    type: Date,
    default: Date.now
  }
}, { timestamps: true });

teacherClassAssignmentSchema.index(
  { classId: 1, teacherId: 1, subject: 1, academicYear: 1 },
  { unique: true }
);
teacherClassAssignmentSchema.index({ teacherId: 1, status: 1 });
teacherClassAssignmentSchema.index({ institutionId: 1, classId: 1 });

module.exports = mongoose.model('TeacherClassAssignment', teacherClassAssignmentSchema);
