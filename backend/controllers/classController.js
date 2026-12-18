const Class = require('../models/Class');
const Institution = require('../models/Institution');
const InstitutionMembership = require('../models/InstitutionMembership');
const TeacherClassAssignment = require('../models/TeacherClassAssignment');
const StudentClassEnrolment = require('../models/StudentClassEnrolment');
const LearningResource = require('../models/LearningResource');
const UserProfile = require('../models/UserProfile');
const User = require('../models/User');
const { AppError, sendSuccess } = require('../utils/errors');
const { logAudit } = require('../services/auditService');
const { requireInstitutionAdmin } = require('./institutionController');

async function createClass(req, res, next) {
  try {
    const { institutionId, className, section = '', academicYear, subjects = [] } = req.body;
    if (!institutionId || !className || !academicYear) {
      throw new AppError('Institution, class name, and academic year are required.', 400, 'MISSING_CLASS_FIELDS');
    }

    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, institutionId);

    const institution = await Institution.findOne({ _id: institutionId, status: 'active' });
    if (!institution) {
      throw new AppError('Active institution not found.', 404, 'INSTITUTION_NOT_FOUND');
    }

    const cleanName = String(className).trim();
    const cleanSection = String(section || '').trim();
    const cleanYear = String(academicYear).trim();
    const cleanSubjects = Array.isArray(subjects)
      ? subjects.map((s) => String(s).trim()).filter(Boolean)
      : String(subjects || '').split(',').map((s) => s.trim()).filter(Boolean);

    const created = await Class.create({
      institutionId,
      className: cleanName,
      normalizedClassName: cleanName.toLowerCase(),
      section: cleanSection,
      normalizedSection: cleanSection.toLowerCase(),
      academicYear: cleanYear,
      subjects: cleanSubjects,
      createdBy: req.auth.user._id
    });

    await logAudit({
      userId: req.auth.user._id,
      eventType: 'CLASS_CREATED',
      actorRole: req.auth.activeRole,
      req,
      details: { institutionId, classId: String(created._id), academicYear: cleanYear }
    });

    return sendSuccess(res, 201, { classItem: created }, 'Class created.');
  } catch (err) {
    if (err && err.code === 11000) {
      return next(new AppError(
        'A class with this grade, section, and academic year already exists in this institution.',
        409,
        'DUPLICATE_CLASS'
      ));
    }
    next(err);
  }
}

async function updateClass(req, res, next) {
  try {
    const { classId } = req.params;
    const { className, section, academicYear, subjects, status } = req.body;

    const cls = await Class.findById(classId);
    if (!cls) throw new AppError('Class not found.', 404, 'CLASS_NOT_FOUND');

    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, cls.institutionId);

    if (className !== undefined) {
      const clean = String(className).trim();
      cls.className = clean;
      cls.normalizedClassName = clean.toLowerCase();
    }
    if (section !== undefined) {
      const cleanSec = String(section).trim();
      cls.section = cleanSec;
      cls.normalizedSection = cleanSec.toLowerCase();
    }
    if (academicYear !== undefined) {
      cls.academicYear = String(academicYear).trim();
    }
    if (subjects !== undefined) {
      cls.subjects = Array.isArray(subjects)
        ? subjects.map((s) => String(s).trim()).filter(Boolean)
        : String(subjects).split(',').map((s) => s.trim()).filter(Boolean);
    }
    if (status && ['active', 'archived'].includes(status)) {
      cls.status = status;
    }

    await cls.save();
    return sendSuccess(res, 200, { classItem: cls }, 'Class updated.');
  } catch (err) {
    if (err && err.code === 11000) {
      return next(new AppError('Duplicate class configuration for this academic year.', 409, 'DUPLICATE_CLASS'));
    }
    next(err);
  }
}

async function listInstitutionClasses(req, res, next) {
  try {
    const { institutionId } = req.params;
    const { user, activeRole } = req.auth;

    if (activeRole === 'school_admin') {
      await requireInstitutionAdmin(user._id, activeRole, institutionId);
      const classes = await Class.find({ institutionId }).sort({ academicYear: -1, className: 1, section: 1 });
      return sendSuccess(res, 200, { classes });
    }

    // Teachers can only list classes they are actively assigned to within this institution
    const assignments = await TeacherClassAssignment.find({
      institutionId,
      teacherId: user._id,
      status: 'active'
    }).populate('classId');
    return sendSuccess(res, 200, {
      classes: assignments.map((a) => a.classId).filter(Boolean)
    });
  } catch (err) {
    next(err);
  }
}

async function assignTeacher(req, res, next) {
  try {
    const { classId } = req.params;
    const { teacherId, teacherIdentifier, subject, assignmentRole = 'subject_teacher' } = req.body;

    if (!subject || !String(subject).trim()) {
      throw new AppError('Subject is required for teacher assignment.', 400, 'MISSING_SUBJECT');
    }
    if (!['class_teacher', 'subject_teacher'].includes(assignmentRole)) {
      throw new AppError('Invalid assignment role.', 400, 'INVALID_ASSIGNMENT_ROLE');
    }

    const cls = await Class.findById(classId);
    if (!cls || cls.status !== 'active') {
      throw new AppError('Active class not found.', 404, 'CLASS_NOT_FOUND');
    }

    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, cls.institutionId);

    let resolvedTeacherId = teacherId;
    if (!resolvedTeacherId && teacherIdentifier) {
      const trimmed = String(teacherIdentifier).trim();
      const query = trimmed.includes('@')
        ? { email: trimmed.toLowerCase(), roles: 'teacher' }
        : { mobile: trimmed.replace(/[\s-]/g, ''), roles: 'teacher' };
      const teacherUser = await User.findOne(query);
      if (!teacherUser) throw new AppError('Teacher account not found.', 404, 'TEACHER_NOT_FOUND');
      resolvedTeacherId = teacherUser._id;
    }

    if (!resolvedTeacherId) {
      throw new AppError('Teacher ID or email/mobile is required.', 400, 'MISSING_TEACHER');
    }

    const teacherMembership = await InstitutionMembership.findOne({
      userId: resolvedTeacherId,
      institutionId: cls.institutionId,
      role: 'teacher',
      status: 'active'
    });

    if (!teacherMembership) {
      throw new AppError(
        'Teacher must hold an approved active membership in this institution before being assigned to a class.',
        403,
        'TEACHER_NOT_ACTIVE_MEMBER'
      );
    }

    const assignment = await TeacherClassAssignment.create({
      institutionId: cls.institutionId,
      classId: cls._id,
      teacherId: resolvedTeacherId,
      subject: String(subject).trim(),
      academicYear: cls.academicYear,
      assignmentRole,
      status: 'active',
      assignedBy: req.auth.user._id
    });

    await logAudit({
      userId: req.auth.user._id,
      eventType: 'TEACHER_ASSIGNED_TO_CLASS',
      actorRole: req.auth.activeRole,
      req,
      details: { classId: String(cls._id), teacherId: String(resolvedTeacherId), subject: assignment.subject }
    });

    return sendSuccess(res, 201, { assignment }, 'Teacher assigned to class.');
  } catch (err) {
    if (err && err.code === 11000) {
      return next(new AppError('This teacher is already assigned to this class and subject.', 409, 'DUPLICATE_ASSIGNMENT'));
    }
    next(err);
  }
}

async function listClassTeacherAssignments(req, res, next) {
  try {
    const { institutionId } = req.params;
    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, institutionId);

    const assignments = await TeacherClassAssignment.find({ institutionId, status: 'active' })
      .populate('classId', 'className section academicYear')
      .sort({ createdAt: -1 });
    const profiles = await UserProfile.find({ userId: { $in: assignments.map((a) => a.teacherId) } })
      .select('userId fullName');
    const nameMap = new Map(profiles.map((p) => [String(p.userId), p.fullName]));

    return sendSuccess(res, 200, {
      assignments: assignments.map((a) => ({
        id: String(a._id),
        classId: a.classId?._id ? String(a.classId._id) : String(a.classId),
        className: a.classId?.className || '',
        section: a.classId?.section || '',
        academicYear: a.academicYear,
        teacherId: String(a.teacherId),
        teacherName: nameMap.get(String(a.teacherId)) || 'Teacher',
        subject: a.subject,
        assignmentRole: a.assignmentRole
      }))
    });
  } catch (err) {
    next(err);
  }
}

async function removeTeacherAssignment(req, res, next) {
  try {
    const { classId, assignmentId } = req.params;
    const cls = await Class.findById(classId);
    if (!cls) throw new AppError('Class not found.', 404, 'CLASS_NOT_FOUND');

    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, cls.institutionId);

    const assignment = await TeacherClassAssignment.findOneAndUpdate(
      { _id: assignmentId, classId: cls._id },
      { $set: { status: 'inactive' } },
      { new: true }
    );
    if (!assignment) throw new AppError('Assignment not found.', 404, 'ASSIGNMENT_NOT_FOUND');

    return sendSuccess(res, 200, {}, 'Teacher assignment removed.');
  } catch (err) {
    next(err);
  }
}

async function enrolByCode(req, res, next) {
  try {
    const { user, activeRole } = req.auth;
    if (activeRole !== 'student') {
      throw new AppError('Only students can request class enrolment using a class code.', 403, 'FORBIDDEN');
    }

    const { classCode } = req.body;
    if (!classCode || !String(classCode).trim()) {
      throw new AppError('Class join code is required.', 400, 'MISSING_CLASS_CODE');
    }

    const cls = await Class.findOne({
      classCode: String(classCode).trim().toUpperCase(),
      status: 'active'
    });
    if (!cls) {
      throw new AppError('Invalid or archived class join code.', 404, 'CLASS_NOT_FOUND');
    }

    const [membership, institution] = await Promise.all([
      InstitutionMembership.findOne({
        userId: user._id,
        institutionId: cls.institutionId,
        role: 'student',
        status: { $in: ['pending', 'active'] }
      }),
      Institution.findById(cls.institutionId)
    ]);

    if (!membership || !institution || institution.status !== 'active') {
      throw new AppError(
        'You must belong to this class’s institution before requesting enrolment.',
        403,
        'INSTITUTION_MEMBERSHIP_REQUIRED'
      );
    }

    const existing = await StudentClassEnrolment.findOne({
      classId: cls._id,
      studentId: user._id
    });

    if (existing && ['pending', 'active'].includes(existing.status)) {
      throw new AppError(`Your enrolment in this class is already ${existing.status}.`, 409, 'ALREADY_ENROLLED');
    }

    // Students must not approve their own enrolments under admin_approval policy
    const targetStatus = (institution.verificationPolicy === 'code_auto_active' && membership.status === 'active')
      ? 'active'
      : 'pending';

    let enrolment;
    if (existing) {
      existing.status = targetStatus;
      existing.enrolmentMethod = 'class_code';
      existing.enrolledAt = new Date();
      enrolment = await existing.save();
    } else {
      enrolment = await StudentClassEnrolment.create({
        institutionId: cls.institutionId,
        classId: cls._id,
        studentId: user._id,
        academicYear: cls.academicYear,
        status: targetStatus,
        enrolmentMethod: 'class_code'
      });
    }

    await logAudit({
      userId: user._id,
      eventType: 'STUDENT_CLASS_ENROLMENT_REQUESTED',
      actorRole: activeRole,
      req,
      details: { classId: String(cls._id), institutionId: String(cls.institutionId), status: targetStatus }
    });

    return sendSuccess(res, 201, {
      enrolment,
      classItem: {
        id: String(cls._id),
        className: cls.className,
        section: cls.section,
        academicYear: cls.academicYear
      }
    }, targetStatus === 'active'
      ? 'Enrolled in class successfully.'
      : 'Class enrolment request submitted and awaiting Institute approval.');
  } catch (err) {
    next(err);
  }
}

async function adminEnrolStudent(req, res, next) {
  try {
    const { classId } = req.params;
    const { studentId, studentIdentifier, rollNumber = null } = req.body;

    const cls = await Class.findById(classId);
    if (!cls || cls.status !== 'active') {
      throw new AppError('Active class not found.', 404, 'CLASS_NOT_FOUND');
    }

    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, cls.institutionId);

    let resolvedStudentId = studentId;
    if (!resolvedStudentId && studentIdentifier) {
      const trimmed = String(studentIdentifier).trim();
      const query = trimmed.includes('@')
        ? { email: trimmed.toLowerCase(), roles: 'student' }
        : { mobile: trimmed.replace(/[\s-]/g, ''), roles: 'student' };
      const stu = await User.findOne(query);
      if (!stu) throw new AppError('Student account not found.', 404, 'STUDENT_NOT_FOUND');
      resolvedStudentId = stu._id;
    }

    const stuMembership = await InstitutionMembership.findOne({
      userId: resolvedStudentId,
      institutionId: cls.institutionId,
      role: 'student',
      status: 'active'
    });
    if (!stuMembership) {
      throw new AppError('Student must hold an active membership in this institution.', 403, 'INSTITUTION_MEMBERSHIP_REQUIRED');
    }

    const enrolment = await StudentClassEnrolment.findOneAndUpdate(
      { classId: cls._id, studentId: resolvedStudentId },
      {
        $set: {
          institutionId: cls.institutionId,
          academicYear: cls.academicYear,
          status: 'active',
          enrolmentMethod: 'admin_enrolled',
          rollNumber,
          approvedBy: req.auth.user._id
        }
      },
      { upsert: true, new: true }
    );

    return sendSuccess(res, 201, { enrolment }, 'Student enrolled in class.');
  } catch (err) {
    next(err);
  }
}

async function getMyClasses(req, res, next) {
  try {
    const { user, activeRole } = req.auth;

    if (activeRole === 'teacher') {
      const assignments = await TeacherClassAssignment.find({
        teacherId: user._id,
        status: 'active'
      })
        .populate('classId', 'className section academicYear subjects classCode status')
        .populate('institutionId', 'name');

      const classIds = assignments.map((a) => a.classId?._id).filter(Boolean);
      const enrolments = await StudentClassEnrolment.find({
        classId: { $in: classIds },
        status: 'active'
      }).select('classId');
      const countMap = new Map();
      enrolments.forEach((e) => {
        const key = String(e.classId);
        countMap.set(key, (countMap.get(key) || 0) + 1);
      });

      return sendSuccess(res, 200, {
        classes: assignments
          .filter((a) => a.classId && a.classId.status === 'active')
          .map((a) => ({
            assignmentId: String(a._id),
            classId: String(a.classId._id),
            className: a.classId.className,
            section: a.classId.section,
            academicYear: a.classId.academicYear,
            classCode: a.classId.classCode,
            institutionId: String(a.institutionId?._id || a.institutionId),
            institutionName: a.institutionId?.name || '',
            subject: a.subject,
            assignmentRole: a.assignmentRole,
            studentCount: countMap.get(String(a.classId._id)) || 0
          }))
      });
    }

    if (activeRole === 'student') {
      const enrolments = await StudentClassEnrolment.find({
        studentId: user._id,
        status: 'active'
      })
        .populate('classId', 'className section academicYear subjects status')
        .populate('institutionId', 'name');

      const classIds = enrolments.map((e) => e.classId?._id).filter(Boolean);
      const resources = await LearningResource.find({
        scope: 'class',
        classId: { $in: classIds },
        status: 'published'
      }).select('classId title resourceType subject createdAt');

      const resMap = new Map();
      resources.forEach((r) => {
        const k = String(r.classId);
        if (!resMap.has(k)) resMap.set(k, []);
        resMap.get(k).push(r);
      });

      return sendSuccess(res, 200, {
        classes: enrolments
          .filter((e) => e.classId && e.classId.status === 'active')
          .map((e) => ({
            enrolmentId: String(e._id),
            classId: String(e.classId._id),
            className: e.classId.className,
            section: e.classId.section,
            academicYear: e.classId.academicYear,
            subjects: e.classId.subjects,
            institutionId: String(e.institutionId?._id || e.institutionId),
            institutionName: e.institutionId?.name || '',
            resourceCount: (resMap.get(String(e.classId._id)) || []).length
          }))
      });
    }

    return sendSuccess(res, 200, { classes: [] });
  } catch (err) {
    next(err);
  }
}

async function getClassDetail(req, res, next) {
  try {
    const { classId } = req.params;
    const { user, activeRole } = req.auth;

    const cls = await Class.findById(classId).populate('institutionId', 'name');
    if (!cls) throw new AppError('Class not found.', 404, 'CLASS_NOT_FOUND');

    const [isAdmin, teacherAssign, studentEnrol] = await Promise.all([
      activeRole === 'school_admin'
        ? InstitutionMembership.findOne({
            userId: user._id,
            institutionId: cls.institutionId._id,
            role: 'school_admin',
            status: 'active'
          })
        : null,
      activeRole === 'teacher'
        ? TeacherClassAssignment.findOne({ classId: cls._id, teacherId: user._id, status: 'active' })
        : null,
      activeRole === 'student'
        ? StudentClassEnrolment.findOne({ classId: cls._id, studentId: user._id, status: 'active' })
        : null
    ]);

    if (!isAdmin && !teacherAssign && !studentEnrol) {
      throw new AppError('You do not have access to this class.', 403, 'CLASS_ACCESS_DENIED');
    }

    const [teachers, resources] = await Promise.all([
      TeacherClassAssignment.find({ classId: cls._id, status: 'active' }).select('teacherId subject assignmentRole'),
      LearningResource.find({ scope: 'class', classId: cls._id, status: 'published' }).sort({ createdAt: -1 })
    ]);

    const teacherProfiles = await UserProfile.find({
      userId: { $in: teachers.map((t) => t.teacherId) }
    }).select('userId fullName');
    const teacherNameMap = new Map(teacherProfiles.map((p) => [String(p.userId), p.fullName]));

    let students = [];
    if (isAdmin || teacherAssign) {
      const enrolments = await StudentClassEnrolment.find({ classId: cls._id, status: 'active' });
      const stuProfiles = await UserProfile.find({
        userId: { $in: enrolments.map((e) => e.studentId) }
      }).select('userId fullName preferredLanguage');
      const stuMap = new Map(stuProfiles.map((p) => [String(p.userId), p]));
      students = enrolments.map((e) => ({
        studentUserId: String(e.studentId),
        fullName: stuMap.get(String(e.studentId))?.fullName || 'Student',
        rollNumber: e.rollNumber
      }));
    }

    return sendSuccess(res, 200, {
      classItem: {
        id: String(cls._id),
        className: cls.className,
        section: cls.section,
        academicYear: cls.academicYear,
        subjects: cls.subjects,
        classCode: (isAdmin || teacherAssign) ? cls.classCode : null,
        institutionName: cls.institutionId?.name || ''
      },
      teachers: teachers.map((t) => ({
        teacherId: String(t.teacherId),
        fullName: teacherNameMap.get(String(t.teacherId)) || 'Teacher',
        subject: t.subject,
        assignmentRole: t.assignmentRole
      })),
      students,
      resources
    });
  } catch (err) {
    next(err);
  }
}

async function teacherJoinClassByCode(req, res, next) {
  try {
    const { user, activeRole } = req.auth;
    if (activeRole !== 'teacher') {
      throw new AppError('Only teachers can join a class using a class code.', 403, 'FORBIDDEN');
    }

    const { classCode, subject = '' } = req.body;
    if (!classCode || !String(classCode).trim()) {
      throw new AppError('Class code is required.', 400, 'MISSING_CLASS_CODE');
    }

    const cls = await Class.findOne({
      classCode: String(classCode).trim().toUpperCase(),
      status: 'active'
    });
    if (!cls) {
      throw new AppError('Invalid or archived class code.', 404, 'CLASS_NOT_FOUND');
    }

    const membership = await InstitutionMembership.findOne({
      userId: user._id,
      institutionId: cls.institutionId,
      role: 'teacher',
      status: 'active'
    });
    if (!membership) {
      throw new AppError(
        'You must have an active teacher membership in this class’s institution first.',
        403,
        'TEACHER_NOT_ACTIVE_MEMBER'
      );
    }

    const profile = await UserProfile.findOne({ userId: user._id }).select('teacherProfile');
    const resolvedSubject = String(subject || profile?.teacherProfile?.subjectArea || 'General').trim();

    const existing = await TeacherClassAssignment.findOne({
      classId: cls._id,
      teacherId: user._id,
      subject: resolvedSubject,
      academicYear: cls.academicYear
    });

    if (existing && existing.status === 'active') {
      throw new AppError('You are already assigned to this class for this subject.', 409, 'DUPLICATE_ASSIGNMENT');
    }

    const assignment = existing
      ? await TeacherClassAssignment.findByIdAndUpdate(existing._id, { $set: { status: 'active' } }, { new: true })
      : await TeacherClassAssignment.create({
          institutionId: cls.institutionId,
          classId: cls._id,
          teacherId: user._id,
          subject: resolvedSubject,
          academicYear: cls.academicYear,
          assignmentRole: 'subject_teacher',
          status: 'active',
          assignedBy: user._id
        });

    return sendSuccess(res, 201, {
      assignment,
      classItem: {
        id: String(cls._id),
        className: cls.className,
        section: cls.section,
        academicYear: cls.academicYear
      }
    }, 'Joined class successfully.');
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createClass,
  updateClass,
  listInstitutionClasses,
  assignTeacher,
  teacherJoinClassByCode,
  listClassTeacherAssignments,
  removeTeacherAssignment,
  enrolByCode,
  adminEnrolStudent,
  getMyClasses,
  getClassDetail
};
