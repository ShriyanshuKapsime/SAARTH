const mongoose = require('mongoose');

const studentClassEnrolmentSchema = new mongoose.Schema({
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
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  academicYear: {
    type: String,
    required: true,
    trim: true,
    maxlength: 20
  },
  status: {
    type: String,
    enum: ['pending', 'active', 'rejected', 'completed', 'dropped'],
    default: 'active'
  },
  enrolmentMethod: {
    type: String,
    enum: ['class_code', 'admin_enrolled', 'teacher_enrolled'],
    default: 'class_code'
  },
  rollNumber: {
    type: String,
    trim: true,
    maxlength: 40,
    default: null
  },
  enrolledAt: {
    type: Date,
    default: Date.now
  },
  approvedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  }
}, { timestamps: true });

studentClassEnrolmentSchema.index({ classId: 1, studentId: 1 }, { unique: true });
studentClassEnrolmentSchema.index({ studentId: 1, academicYear: 1, status: 1 });
studentClassEnrolmentSchema.index({ institutionId: 1, classId: 1, status: 1 });

module.exports = mongoose.model('StudentClassEnrolment', studentClassEnrolmentSchema);
