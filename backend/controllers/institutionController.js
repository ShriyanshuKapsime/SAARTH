const Institution = require('../models/Institution');
const InstitutionMembership = require('../models/InstitutionMembership');
const Class = require('../models/Class');
const TeacherClassAssignment = require('../models/TeacherClassAssignment');
const StudentClassEnrolment = require('../models/StudentClassEnrolment');
const GuardianRelationship = require('../models/GuardianRelationship');
const LearningResource = require('../models/LearningResource');
const UserProfile = require('../models/UserProfile');
const User = require('../models/User');
const { AppError, sendSuccess } = require('../utils/errors');
const { logAudit } = require('../services/auditService');

async function requireInstitutionAdmin(userId, activeRole, institutionId) {
  if (activeRole !== 'school_admin') {
    throw new AppError(
      'Only an authorised Institute account can perform this action.',
      403,
      'INSTITUTION_ADMIN_REQUIRED'
    );
  }
  const adminMembership = await InstitutionMembership.findOne({
    userId,
    institutionId,
    role: 'school_admin',
    status: 'active'
  });
  if (!adminMembership) {
    throw new AppError(
      'Access denied. You can only manage your own institution.',
      403,
      'INSTITUTION_ACCESS_DENIED'
    );
  }
  return adminMembership;
}

async function listInstitutions(req, res, next) {
  try {
    const { q = '' } = req.query;
    const filter = { status: 'active' };
    if (q && String(q).trim()) {
      const escaped = String(q).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.name = { $regex: escaped, $options: 'i' };
    }
    const institutions = await Institution.find(filter)
      .select('name institutionType location academicYears status')
      .limit(25)
      .sort({ name: 1 });

    return sendSuccess(res, 200, { institutions });
  } catch (err) {
    next(err);
  }
}

async function createInstitution(req, res, next) {
  try {
    const { user, activeRole } = req.auth;
    if (activeRole !== 'school_admin') {
      throw new AppError('Only Institute accounts can register institutions.', 403, 'FORBIDDEN');
    }

    const {
      name,
      institutionType = 'school',
      address = '',
      city = '',
      state = '',
      contactEmail = '',
      contactPhone = '',
      website = '',
      academicYear = '2026-27',
      verificationPolicy = 'code_auto_active'
    } = req.body;

    if (!name || String(name).trim().length < 2) {
      throw new AppError('Institution name is required.', 400, 'INVALID_INSTITUTION_NAME');
    }

    const cleanName = String(name).trim();
    const institution = await Institution.create({
      name: cleanName,
      normalizedName: cleanName.toLowerCase(),
      institutionType: ['school', 'college', 'other'].includes(institutionType) ? institutionType : 'school',
      address: String(address || '').trim(),
      location: { city: String(city || '').trim(), state: String(state || '').trim(), country: 'India' },
      contactInfo: {
        email: String(contactEmail || '').trim().toLowerCase(),
        phone: String(contactPhone || '').trim(),
        website: String(website || '').trim()
      },
      academicYears: [{ label: String(academicYear).trim(), isCurrent: true }],
      verificationPolicy: ['admin_approval', 'code_auto_active'].includes(verificationPolicy)
        ? verificationPolicy
        : 'admin_approval',
      status: 'active',
      createdBy: user._id
    });

    await InstitutionMembership.create({
      userId: user._id,
      institutionId: institution._id,
      role: 'school_admin',
      status: 'active',
      verificationMethod: 'onboarding',
      approvedBy: user._id,
      approvedAt: new Date()
    });

    await logAudit({
      userId: user._id,
      eventType: 'INSTITUTION_CREATED',
      actorRole: activeRole,
      req,
      details: { institutionId: String(institution._id) }
    });

    return sendSuccess(res, 201, { institution }, 'Institution created.');
  } catch (err) {
    next(err);
  }
}

async function getMyInstitutions(req, res, next) {
  try {
    const { user } = req.auth;
    const memberships = await InstitutionMembership.find({ userId: user._id })
      .populate('institutionId', 'name institutionCode institutionType address location contactInfo academicYears verificationPolicy status');

    return sendSuccess(res, 200, {
      memberships: memberships.map((m) => ({
        id: String(m._id),
        role: m.role,
        status: m.status,
        joinedAt: m.joinedAt,
        institution: m.institutionId ? {
          id: String(m.institutionId._id),
          name: m.institutionId.name,
          institutionType: m.institutionId.institutionType,
          address: m.institutionId.address,
          location: m.institutionId.location,
          contactInfo: m.institutionId.contactInfo,
          academicYears: m.institutionId.academicYears,
          verificationPolicy: m.institutionId.verificationPolicy,
          status: m.institutionId.status,
          institutionCode: (m.status === 'active' || m.role === 'school_admin')
            ? m.institutionId.institutionCode
            : null
        } : null
      }))
    });
  } catch (err) {
    next(err);
  }
}

async function joinInstitutionByCode(req, res, next) {
  try {
    const { user, activeRole } = req.auth;
    if (!['teacher', 'student'].includes(activeRole)) {
      throw new AppError('Only teachers and students can request to join an institution via ID.', 403, 'FORBIDDEN');
    }

    const { institutionCode, institutionalIdProvided } = req.body;
    if (!institutionCode || !String(institutionCode).trim()) {
      throw new AppError('Institution ID is required.', 400, 'MISSING_INSTITUTION_CODE');
    }

    const cleanCode = String(institutionCode).trim().toUpperCase();
    const institution = await Institution.findOne({ institutionCode: cleanCode, status: 'active' });
    if (!institution) {
      throw new AppError('No active institution found for that Institution ID.', 404, 'INSTITUTION_NOT_FOUND');
    }

    const existing = await InstitutionMembership.findOne({
      userId: user._id,
      institutionId: institution._id,
      role: activeRole
    });

    if (existing && ['pending', 'active'].includes(existing.status)) {
      throw new AppError(
        `You already have a ${existing.status} ${activeRole} membership for this institution.`,
        409,
        'DUPLICATE_MEMBERSHIP'
      );
    }

    const nextStatus = institution.verificationPolicy === 'code_auto_active' ? 'active' : 'pending';
    let membership;
    if (existing) {
      existing.status = nextStatus;
      existing.verificationMethod = 'institution_code';
      existing.joinedAt = new Date();
      existing.institutionalIdProvided = institutionalIdProvided ? String(institutionalIdProvided).trim() : null;
      existing.approvedAt = nextStatus === 'active' ? new Date() : null;
      membership = await existing.save();
    } else {
      membership = await InstitutionMembership.create({
        userId: user._id,
        institutionId: institution._id,
        role: activeRole,
        status: nextStatus,
        verificationMethod: 'institution_code',
        institutionalIdProvided: institutionalIdProvided ? String(institutionalIdProvided).trim() : null,
        ...(nextStatus === 'active' ? { approvedAt: new Date() } : {})
      });
    }

    if (activeRole === 'teacher') {
      await UserProfile.findOneAndUpdate(
        { userId: user._id },
        { $set: { 'teacherProfile.verificationStatus': nextStatus === 'active' ? 'verified' : 'pending' } }
      );
    }

    await logAudit({
      userId: user._id,
      eventType: 'INSTITUTION_JOIN_REQUESTED',
      actorRole: activeRole,
      req,
      details: { institutionId: String(institution._id), status: nextStatus }
    });

    return sendSuccess(res, 201, {
      membership: {
        id: String(membership._id),
        institutionId: String(institution._id),
        institutionName: institution.name,
        role: membership.role,
        status: membership.status
      }
    }, nextStatus === 'active'
      ? 'Joined institution successfully.'
      : 'Membership request submitted and awaiting Institute approval.');
  } catch (err) {
    next(err);
  }
}

async function getInstitutionProfile(req, res, next) {
  try {
    const { institutionId } = req.params;
    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, institutionId);
    const institution = await Institution.findById(institutionId);
    if (!institution) throw new AppError('Institution not found.', 404, 'INSTITUTION_NOT_FOUND');
    return sendSuccess(res, 200, { institution });
  } catch (err) {
    next(err);
  }
}

async function updateInstitutionProfile(req, res, next) {
  try {
    const { institutionId } = req.params;
    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, institutionId);

    const institution = await Institution.findById(institutionId);
    if (!institution) throw new AppError('Institution not found.', 404, 'INSTITUTION_NOT_FOUND');

    const { name, institutionType, address, city, state, contactEmail, contactPhone, website, status, verificationPolicy } = req.body;
    if (name && String(name).trim().length >= 2) {
      institution.name = String(name).trim();
      institution.normalizedName = institution.name.toLowerCase();
    }
    if (institutionType && ['school', 'college', 'other'].includes(institutionType)) {
      institution.institutionType = institutionType;
    }
    if (address !== undefined) institution.address = String(address || '').trim();
    if (city !== undefined) institution.location.city = String(city || '').trim();
    if (state !== undefined) institution.location.state = String(state || '').trim();
    if (contactEmail !== undefined) institution.contactInfo.email = String(contactEmail || '').trim().toLowerCase();
    if (contactPhone !== undefined) institution.contactInfo.phone = String(contactPhone || '').trim();
    if (website !== undefined) institution.contactInfo.website = String(website || '').trim();
    if (status && ['active', 'inactive'].includes(status)) {
      institution.status = status;
    }
    if (verificationPolicy && ['admin_approval', 'code_auto_active'].includes(verificationPolicy)) {
      institution.verificationPolicy = verificationPolicy;
    }

    await institution.save();
    return sendSuccess(res, 200, { institution }, 'Institution profile updated.');
  } catch (err) {
    next(err);
  }
}

async function listInstitutionMemberships(req, res, next) {
  try {
    const { institutionId } = req.params;
    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, institutionId);

    const { role, status } = req.query;
    const filter = { institutionId };
    if (role) filter.role = role;
    if (status) filter.status = status;

    const memberships = await InstitutionMembership.find(filter).sort({ createdAt: -1 });
    const userIds = memberships.map((m) => m.userId);
    const [profiles, users] = await Promise.all([
      UserProfile.find({ userId: { $in: userIds } }).select('userId fullName preferredLanguage teacherProfile studentProfile'),
      User.find({ _id: { $in: userIds } }).select('email mobile accountStatus')
    ]);
    const profileMap = new Map(profiles.map((p) => [String(p.userId), p]));
    const userMap = new Map(users.map((u) => [String(u._id), u]));

    return sendSuccess(res, 200, {
      memberships: memberships.map((m) => {
        const p = profileMap.get(String(m.userId));
        const u = userMap.get(String(m.userId));
        return {
          id: String(m._id),
          userId: String(m.userId),
          fullName: p?.fullName || 'SAARTH Member',
          email: u?.email || null,
          mobile: u?.mobile || null,
          role: m.role,
          status: m.status,
          institutionalIdProvided: m.institutionalIdProvided,
          teacherProfile: m.role === 'teacher' ? p?.teacherProfile : undefined,
          studentProfile: m.role === 'student' ? p?.studentProfile : undefined,
          joinedAt: m.joinedAt,
          approvedAt: m.approvedAt
        };
      })
    });
  } catch (err) {
    next(err);
  }
}

async function reviewMembership(req, res, next) {
  try {
    const { institutionId, membershipId } = req.params;
    const { decision } = req.body; // 'active' | 'rejected' | 'suspended'

    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, institutionId);

    if (!['active', 'rejected', 'suspended'].includes(decision)) {
      throw new AppError('Decision must be active, rejected, or suspended.', 400, 'INVALID_DECISION');
    }

    const membership = await InstitutionMembership.findOne({ _id: membershipId, institutionId });
    if (!membership) {
      throw new AppError('Membership record not found for this institution.', 404, 'MEMBERSHIP_NOT_FOUND');
    }

    membership.status = decision;
    membership.approvedBy = req.auth.user._id;
    membership.approvedAt = decision === 'active' ? new Date() : membership.approvedAt;
    await membership.save();

    if (membership.role === 'teacher') {
      await UserProfile.findOneAndUpdate(
        { userId: membership.userId },
        {
          $set: {
            'teacherProfile.verificationStatus':
              decision === 'active' ? 'verified' : (decision === 'rejected' ? 'rejected' : 'pending')
          }
        }
      );
      if (decision === 'suspended' || decision === 'rejected') {
        await TeacherClassAssignment.updateMany(
          { institutionId, teacherId: membership.userId, status: 'active' },
          { $set: { status: 'inactive' } }
        );
      }
    }

    await logAudit({
      userId: req.auth.user._id,
      eventType: `MEMBERSHIP_${decision.toUpperCase()}`,
      actorRole: req.auth.activeRole,
      req,
      details: { institutionId, membershipId: String(membership._id), targetUserId: String(membership.userId) }
    });

    return sendSuccess(res, 200, { membership }, `Membership updated to ${decision}.`);
  } catch (err) {
    next(err);
  }
}

async function listInstitutionEnrolments(req, res, next) {
  try {
    const { institutionId } = req.params;
    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, institutionId);

    const { status, classId } = req.query;
    const filter = { institutionId };
    if (status) filter.status = status;
    if (classId) filter.classId = classId;

    const enrolments = await StudentClassEnrolment.find(filter)
      .populate('classId', 'className section academicYear classCode')
      .sort({ createdAt: -1 });

    const studentIds = enrolments.map((e) => e.studentId);
    const profiles = await UserProfile.find({ userId: { $in: studentIds } }).select('userId fullName studentProfile');
    const profileMap = new Map(profiles.map((p) => [String(p.userId), p]));

    return sendSuccess(res, 200, {
      enrolments: enrolments.map((e) => ({
        id: String(e._id),
        studentId: String(e.studentId),
        studentName: profileMap.get(String(e.studentId))?.fullName || 'Student',
        classId: e.classId?._id ? String(e.classId._id) : String(e.classId),
        className: e.classId?.className || '',
        section: e.classId?.section || '',
        academicYear: e.academicYear,
        status: e.status,
        rollNumber: e.rollNumber,
        enrolledAt: e.enrolledAt
      }))
    });
  } catch (err) {
    next(err);
  }
}

async function reviewEnrolment(req, res, next) {
  try {
    const { institutionId, enrolmentId } = req.params;
    const { decision } = req.body; // 'active' | 'rejected'

    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, institutionId);

    if (!['active', 'rejected'].includes(decision)) {
      throw new AppError('Decision must be active or rejected.', 400, 'INVALID_DECISION');
    }

    const enrolment = await StudentClassEnrolment.findOne({ _id: enrolmentId, institutionId });
    if (!enrolment) {
      throw new AppError('Class enrolment record not found for this institution.', 404, 'ENROLMENT_NOT_FOUND');
    }

    if (decision === 'active') {
      const stuMembership = await InstitutionMembership.findOne({
        userId: enrolment.studentId,
        institutionId,
        role: 'student'
      });
      if (!stuMembership || stuMembership.status !== 'active') {
        if (stuMembership) {
          stuMembership.status = 'active';
          stuMembership.approvedBy = req.auth.user._id;
          stuMembership.approvedAt = new Date();
          await stuMembership.save();
        } else {
          throw new AppError('Student does not hold an institutional membership.', 400, 'MEMBERSHIP_REQUIRED');
        }
      }
    }

    enrolment.status = decision;
    enrolment.approvedBy = req.auth.user._id;
    await enrolment.save();

    await logAudit({
      userId: req.auth.user._id,
      eventType: `ENROLMENT_${decision.toUpperCase()}`,
      actorRole: req.auth.activeRole,
      req,
      details: { institutionId, enrolmentId: String(enrolment._id), studentId: String(enrolment.studentId) }
    });

    return sendSuccess(res, 200, { enrolment }, `Student enrolment ${decision}.`);
  } catch (err) {
    next(err);
  }
}

async function transferStudentClass(req, res, next) {
  try {
    const { institutionId, studentId } = req.params;
    const { fromClassId, toClassId, rollNumber = null } = req.body;

    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, institutionId);

    if (!toClassId) {
      throw new AppError('Target class ID is required.', 400, 'MISSING_TARGET_CLASS');
    }

    const stuMembership = await InstitutionMembership.findOne({
      userId: studentId,
      institutionId,
      role: 'student',
      status: 'active'
    });
    if (!stuMembership) {
      throw new AppError('Student must hold an active membership in this institution.', 403, 'INSTITUTION_MEMBERSHIP_REQUIRED');
    }

    const targetClass = await Class.findOne({ _id: toClassId, institutionId, status: 'active' });
    if (!targetClass) {
      throw new AppError('Target active class not found in this institution.', 404, 'CLASS_NOT_FOUND');
    }

    if (fromClassId) {
      await StudentClassEnrolment.findOneAndUpdate(
        { institutionId, classId: fromClassId, studentId },
        { $set: { status: 'dropped' } }
      );
    }

    const newEnrolment = await StudentClassEnrolment.findOneAndUpdate(
      { classId: targetClass._id, studentId },
      {
        $set: {
          institutionId,
          academicYear: targetClass.academicYear,
          status: 'active',
          enrolmentMethod: 'admin_enrolled',
          rollNumber,
          approvedBy: req.auth.user._id,
          enrolledAt: new Date()
        }
      },
      { upsert: true, new: true }
    );

    await logAudit({
      userId: req.auth.user._id,
      eventType: 'STUDENT_TRANSFERRED_CLASS',
      actorRole: req.auth.activeRole,
      req,
      details: { institutionId, studentId, fromClassId: fromClassId || null, toClassId: String(targetClass._id) }
    });

    return sendSuccess(res, 200, { enrolment: newEnrolment }, 'Student transferred to new class.');
  } catch (err) {
    next(err);
  }
}

async function getStudentInstitutionalProfile(req, res, next) {
  try {
    const { institutionId, studentId } = req.params;
    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, institutionId);

    const membership = await InstitutionMembership.findOne({
      userId: studentId,
      institutionId,
      role: 'student'
    });
    if (!membership) {
      throw new AppError('Student does not belong to this institution.', 404, 'STUDENT_NOT_IN_INSTITUTION');
    }

    const [profile, enrolments] = await Promise.all([
      UserProfile.findOne({ userId: studentId }).select('fullName preferredLanguage studentProfile isMinor minorConsentStatus'),
      StudentClassEnrolment.find({ institutionId, studentId })
        .populate('classId', 'className section academicYear')
    ]);

    return sendSuccess(res, 200, {
      membership,
      profile,
      enrolments
    });
  } catch (err) {
    next(err);
  }
}

async function listInstitutionGuardians(req, res, next) {
  try {
    const { institutionId } = req.params;
    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, institutionId);

    const studentMemberships = await InstitutionMembership.find({
      institutionId,
      role: 'student'
    }).select('userId');
    const studentIds = studentMemberships.map((m) => m.userId);

    const relationships = studentIds.length > 0
      ? await GuardianRelationship.find({ studentUserId: { $in: studentIds } }).sort({ createdAt: -1 })
      : [];

    const allUserIds = [
      ...new Set(relationships.flatMap((r) => [String(r.guardianUserId), String(r.studentUserId)]))
    ];
    const profiles = await UserProfile.find({ userId: { $in: allUserIds } }).select('userId fullName');
    const nameMap = new Map(profiles.map((p) => [String(p.userId), p.fullName]));

    return sendSuccess(res, 200, {
      relationships: relationships.map((r) => ({
        id: String(r._id),
        guardianUserId: String(r.guardianUserId),
        guardianName: nameMap.get(String(r.guardianUserId)) || 'Parent / Guardian',
        studentUserId: String(r.studentUserId),
        studentName: nameMap.get(String(r.studentUserId)) || 'Student',
        relationshipType: r.relationshipType,
        status: r.status,
        verificationMethod: r.verificationMethod,
        createdAt: r.createdAt,
        approvedAt: r.approvedAt
      }))
    });
  } catch (err) {
    next(err);
  }
}

async function reviewInstitutionGuardian(req, res, next) {
  try {
    const { institutionId, relationshipId } = req.params;
    const { decision } = req.body; // 'approved' | 'rejected' | 'revoked'

    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, institutionId);

    if (!['approved', 'rejected', 'revoked'].includes(decision)) {
      throw new AppError('Decision must be approved, rejected, or revoked.', 400, 'INVALID_DECISION');
    }

    const rel = await GuardianRelationship.findById(relationshipId);
    if (!rel) throw new AppError('Guardian relationship not found.', 404, 'RELATIONSHIP_NOT_FOUND');

    const stuMembership = await InstitutionMembership.findOne({
      userId: rel.studentUserId,
      institutionId,
      role: 'student'
    });
    if (!stuMembership) {
      throw new AppError('Cannot manage guardian relationships for students outside your institution.', 403, 'INSTITUTION_ACCESS_DENIED');
    }

    rel.status = decision;
    if (decision === 'approved') {
      rel.verificationMethod = 'institution_mediated';
      rel.verifiedByInstitutionId = institutionId;
      rel.approvedBy = req.auth.user._id;
      rel.approvedAt = new Date();
      rel.consentGiven = true;
      rel.consentAt = new Date();
    } else if (decision === 'revoked') {
      rel.revokedAt = new Date();
      rel.revokedBy = req.auth.user._id;
    }
    await rel.save();

    await logAudit({
      userId: req.auth.user._id,
      eventType: `INSTITUTION_GUARDIAN_${decision.toUpperCase()}`,
      actorRole: req.auth.activeRole,
      req,
      details: { institutionId, relationshipId: String(rel._id) }
    });

    return sendSuccess(res, 200, { relationship: rel }, `Guardian relationship ${decision}.`);
  } catch (err) {
    next(err);
  }
}

async function getInstitutionResources(req, res, next) {
  try {
    const { institutionId } = req.params;
    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, institutionId);

    const resources = await LearningResource.find({
      scope: 'class',
      institutionId,
      status: 'published'
    })
      .populate('classId', 'className section academicYear')
      .sort({ createdAt: -1 });

    return sendSuccess(res, 200, { resources });
  } catch (err) {
    next(err);
  }
}

async function getInstitutionReports(req, res, next) {
  try {
    const { institutionId } = req.params;
    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, institutionId);

    const [memberships, classes, enrolments, assignments, resources] = await Promise.all([
      InstitutionMembership.find({ institutionId }),
      Class.find({ institutionId, status: 'active' }).sort({ academicYear: -1, className: 1, section: 1 }),
      StudentClassEnrolment.find({ institutionId }),
      TeacherClassAssignment.find({ institutionId, status: 'active' }),
      LearningResource.find({ institutionId, scope: 'class', status: 'published' }).select('classId')
    ]);

    const studentMems = memberships.filter((m) => m.role === 'student');
    const teacherMems = memberships.filter((m) => m.role === 'teacher');
    const studentIds = studentMems.map((m) => m.userId);
    const pendingGuardians = studentIds.length > 0
      ? await GuardianRelationship.countDocuments({ studentUserId: { $in: studentIds }, status: 'pending' })
      : 0;

    const classWiseEnrolments = classes.map((cls) => {
      const cid = String(cls._id);
      return {
        classId: cid,
        className: cls.className,
        section: cls.section,
        academicYear: cls.academicYear,
        classCode: cls.classCode,
        activeStudents: enrolments.filter((e) => String(e.classId) === cid && e.status === 'active').length,
        pendingEnrolments: enrolments.filter((e) => String(e.classId) === cid && e.status === 'pending').length,
        assignedTeachers: assignments.filter((a) => String(a.classId) === cid).length,
        publishedResources: resources.filter((r) => String(r.classId) === cid).length
      };
    });

    return sendSuccess(res, 200, {
      studentTotals: {
        active: studentMems.filter((m) => m.status === 'active').length,
        pending: studentMems.filter((m) => m.status === 'pending').length,
        total: studentMems.length
      },
      teacherTotals: {
        active: teacherMems.filter((m) => m.status === 'active').length,
        pending: teacherMems.filter((m) => m.status === 'pending').length,
        suspended: teacherMems.filter((m) => m.status === 'suspended').length,
        total: teacherMems.length
      },
      pendingApprovals: {
        teachers: teacherMems.filter((m) => m.status === 'pending').length,
        students: studentMems.filter((m) => m.status === 'pending').length,
        enrolments: enrolments.filter((e) => e.status === 'pending').length,
        guardians: pendingGuardians
      },
      classWiseEnrolments
    });
  } catch (err) {
    next(err);
  }
}

async function addAcademicYear(req, res, next) {
  try {
    const { institutionId } = req.params;
    const { label, isCurrent = false } = req.body;

    await requireInstitutionAdmin(req.auth.user._id, req.auth.activeRole, institutionId);

    if (!label || !String(label).trim()) {
      throw new AppError('Academic year label is required (e.g., 2026-27).', 400, 'INVALID_ACADEMIC_YEAR');
    }

    const cleanLabel = String(label).trim();
    const institution = await Institution.findById(institutionId);
    if (!institution) throw new AppError('Institution not found.', 404, 'INSTITUTION_NOT_FOUND');

    const exists = institution.academicYears.some((y) => y.label === cleanLabel);
    if (exists) {
      throw new AppError('Academic year already exists for this institution.', 409, 'DUPLICATE_ACADEMIC_YEAR');
    }

    if (isCurrent) {
      institution.academicYears.forEach((y) => { y.isCurrent = false; });
    }
    institution.academicYears.push({ label: cleanLabel, isCurrent: Boolean(isCurrent) });
    await institution.save();

    return sendSuccess(res, 201, { academicYears: institution.academicYears }, 'Academic year added.');
  } catch (err) {
    next(err);
  }
}

module.exports = {
  requireInstitutionAdmin,
  listInstitutions,
  createInstitution,
  getMyInstitutions,
  joinInstitutionByCode,
  getInstitutionProfile,
  updateInstitutionProfile,
  listInstitutionMemberships,
  reviewMembership,
  listInstitutionEnrolments,
  reviewEnrolment,
  transferStudentClass,
  getStudentInstitutionalProfile,
  listInstitutionGuardians,
  reviewInstitutionGuardian,
  getInstitutionResources,
  getInstitutionReports,
  addAcademicYear
};
