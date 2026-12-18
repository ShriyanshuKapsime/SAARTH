const path = require('path');
const fs = require('fs/promises');
const User = require('../models/User');
const UserProfile = require('../models/UserProfile');
const InstitutionMembership = require('../models/InstitutionMembership');
const GuardianRelationship = require('../models/GuardianRelationship');
const TeacherClassAssignment = require('../models/TeacherClassAssignment');
const StudentClassEnrolment = require('../models/StudentClassEnrolment');
const LearningResource = require('../models/LearningResource');
const EducationalDocument = require('../models/EducationalDocument');
const MasterLearningTemplate = require('../models/MasterLearningTemplate');
const PersonalizedLessonPlan = require('../models/PersonalizedLessonPlan');
const CNVProfile = require('../models/CNVProfile');
const config = require('../config/env');
const { AppError, sendSuccess } = require('../utils/errors');
const { processAndSaveAvatar, deleteAvatarFile } = require('../services/imageService');
const { logAudit } = require('../services/auditService');

async function getStudentDashboard(req, res, next) {
  try {
    const { user } = req.auth;
    const [profile, memberships, guardians, enrolments, independentLibrary] = await Promise.all([
      UserProfile.findOne({ userId: user._id }),
      InstitutionMembership.find({ userId: user._id, role: 'student' }).populate('institutionId', 'name institutionType status'),
      GuardianRelationship.find({ studentUserId: user._id }).populate('guardianUserId', 'email mobile'),
      StudentClassEnrolment.find({ studentId: user._id, status: 'active' })
        .populate('classId', 'className section academicYear subjects status')
        .populate('institutionId', 'name'),
      LearningResource.find({ scope: 'independent', ownerUserId: user._id, status: 'published' }).sort({ createdAt: -1 })
    ]);

    const guardianIds = guardians.map((g) => g.guardianUserId?._id).filter(Boolean);
    const guardianProfiles = await UserProfile.find({ userId: { $in: guardianIds } }).select('userId fullName');
    const guardianNameMap = new Map(guardianProfiles.map((p) => [String(p.userId), p.fullName]));

    const enrolledClassIds = enrolments.map((e) => e.classId?._id).filter(Boolean);
    const activeInstitutionIds = memberships
      .filter((m) => m.status === 'active' && m.institutionId?._id)
      .map((m) => m.institutionId._id);

    const docOr = [];
    if (enrolledClassIds.length > 0) {
      docOr.push({ scope: 'class', publicationStatus: 'published', targetClassIds: { $in: enrolledClassIds } });
    }
    if (activeInstitutionIds.length > 0) {
      docOr.push({ scope: 'institution', visibility: 'institution_wide', publicationStatus: 'published', institutionId: { $in: activeInstitutionIds } });
    }

    const [classResources, assignedDocuments, teacherAssignments, classmateEnrolments] = await Promise.all([
      enrolledClassIds.length > 0
        ? LearningResource.find({
            scope: 'class',
            classId: { $in: enrolledClassIds },
            status: 'published'
          })
            .populate('classId', 'className section academicYear')
            .sort({ createdAt: -1 })
        : [],
      docOr.length > 0
        ? EducationalDocument.find({ $or: docOr })
            .select('title educationalMetadata processingStatus inspection targetClassIds createdAt')
            .populate('targetClassIds', 'className section')
            .sort({ createdAt: -1 })
        : [],
      enrolledClassIds.length > 0
        ? TeacherClassAssignment.find({ classId: { $in: enrolledClassIds }, status: 'active' })
            .select('classId teacherId subject assignmentRole')
        : [],
      enrolledClassIds.length > 0
        ? StudentClassEnrolment.find({
            classId: { $in: enrolledClassIds },
            status: 'active',
            studentId: { $ne: user._id }
          }).select('classId studentId')
        : []
    ]);

    const peerUserIds = [
      ...new Set([
        ...teacherAssignments.map((a) => String(a.teacherId)),
        ...classmateEnrolments.map((e) => String(e.studentId))
      ])
    ];
    const [peerProfiles, peerUsers] = peerUserIds.length > 0
      ? await Promise.all([
          UserProfile.find({ userId: { $in: peerUserIds } })
            .select('userId fullName avatar.filename teacherProfile.teachingRole')
            .lean(),
          User.find({ _id: { $in: peerUserIds } })
            .select('email mobile accountStatus')
            .lean()
        ])
      : [[], []];
    const peerProfileMap = new Map(peerProfiles.map((p) => [String(p.userId), p]));
    const peerUserMap = new Map(peerUsers.map((u) => [String(u._id), u]));

    const resolvePeerName = (prof, peerUser, fallback) => {
      if (prof?.fullName && String(prof.fullName).trim()) return String(prof.fullName).trim();
      if (peerUser?.email) {
        const prefix = String(peerUser.email).split('@')[0].replace(/[._-]+/g, ' ').trim();
        if (prefix) {
          return prefix.replace(/\b\w/g, (c) => c.toUpperCase());
        }
      }
      if (peerUser?.mobile) return `${fallback} (${String(peerUser.mobile).slice(-4)})`;
      return fallback;
    };

    const classTeachers = teacherAssignments
      .filter((a) => {
        const pu = peerUserMap.get(String(a.teacherId));
        return pu && pu.accountStatus !== 'suspended';
      })
      .map((a) => {
        const tp = peerProfileMap.get(String(a.teacherId));
        const tu = peerUserMap.get(String(a.teacherId));
        return {
          classId: String(a.classId),
          teacherId: String(a.teacherId),
          fullName: resolvePeerName(tp, tu, 'Teacher'),
          avatarUrl: tp?.avatar?.filename ? `/api/uploads/avatars/${tp.avatar.filename}` : null,
          subject: a.subject,
          assignmentRole: a.assignmentRole,
          teachingRole: tp?.teacherProfile?.teachingRole || null
        };
      });

    const ownNameNorm = profile?.fullName ? String(profile.fullName).trim().toLowerCase() : '';
    const ownEmailNorm = user?.email ? String(user.email).trim().toLowerCase() : '';
    const seenClassmates = new Set();
    const seenClassmateNames = new Set();
    const classmates = [];
    for (const ce of classmateEnrolments) {
      if (String(ce.studentId) === String(user._id)) continue;
      const key = `${ce.classId}:${ce.studentId}`;
      if (seenClassmates.has(key)) continue;
      const su = peerUserMap.get(String(ce.studentId));
      if (!su || su.accountStatus === 'suspended') continue;
      if (ownEmailNorm && su.email && String(su.email).trim().toLowerCase() === ownEmailNorm) continue;
      seenClassmates.add(key);
      const sp = peerProfileMap.get(String(ce.studentId));
      const fullName = resolvePeerName(sp, su, 'Student');
      const nameNorm = fullName.trim().toLowerCase();
      if (ownNameNorm && nameNorm === ownNameNorm) continue;
      if (seenClassmateNames.has(`${ce.classId}:${nameNorm}`)) continue;
      seenClassmateNames.add(`${ce.classId}:${nameNorm}`);
      classmates.push({
        classId: String(ce.classId),
        studentId: String(ce.studentId),
        fullName,
        avatarUrl: sp?.avatar?.filename ? `/api/uploads/avatars/${sp.avatar.filename}` : null
      });
    }

    const docIds = assignedDocuments.map((d) => d._id);
    const [docTemplates, docPlans] = docIds.length > 0
      ? await Promise.all([
          MasterLearningTemplate.find({ documentId: { $in: docIds } }).select('documentId chapters subtopics summaryStats'),
          PersonalizedLessonPlan.find({ studentId: user._id, documentId: { $in: docIds } }).select('documentId subtopicId quizState lessonStatus').lean()
        ])
      : [[], []];
    const tplMap = new Map(docTemplates.map((t) => [String(t.documentId), t]));

    const assignedChapters = assignedDocuments.map((d) => {
      const tpl = tplMap.get(String(d._id));
      const subtopics = tpl?.subtopics || [];
      const subCount = subtopics.length;
      const plansForDoc = docPlans.filter((p) => String(p.documentId) === String(d._id));
      const completedCount = subtopics.filter((s) => plansForDoc.some((p) => p.subtopicId === s.subtopicId && p.quizState?.passed)).length;
      const progressPct = subCount > 0 ? Math.round((completedCount / subCount) * 100) : 0;
      const nextSub = subtopics.find((s) => !plansForDoc.some((p) => p.subtopicId === s.subtopicId && p.quizState?.passed));
      return {
        documentId: String(d._id),
        title: tpl?.chapters?.[0]?.title || d.title,
        subject: d.educationalMetadata?.subject || null,
        gradeOrLevel: d.educationalMetadata?.gradeOrLevel || null,
        processingStatus: d.processingStatus,
        pageCount: d.inspection?.pageCount || 0,
        subtopicCount: subCount,
        completedSubtopics: completedCount,
        progressPct,
        isChapterCompleted: subCount > 0 && completedCount === subCount,
        resumeSubtopicId: nextSub?.subtopicId || subtopics[0]?.subtopicId || null,
        targetClasses: (d.targetClassIds || []).map((c) => `${c.className}${c.section ? '-' + c.section : ''}`),
        createdAt: d.createdAt
      };
    });

    return sendSuccess(res, 200, {
      overview: {
        fullName: profile?.fullName || '',
        studentType: profile?.studentProfile?.studentType || 'independent',
        educationalStage: profile?.studentProfile?.educationalStage || null,
        gradeOrCourse: profile?.studentProfile?.gradeOrCourse || null,
        preferredLanguage: profile?.preferredLanguage || 'en',
        isMinor: Boolean(profile?.isMinor),
        minorConsentStatus: profile?.minorConsentStatus || 'not_applicable',
        accountStatus: user.accountStatus,
        emailVerified: user.emailVerified,
        mobileVerified: user.mobileVerified
      },
      memberships: memberships.map((m) => ({
        id: String(m._id),
        institutionId: String(m.institutionId?._id || m.institutionId),
        institutionName: m.institutionId?.name || 'Institution',
        status: m.status,
        institutionalIdProvided: m.institutionalIdProvided || null
      })),
      enrolledClasses: enrolments
        .filter((e) => e.classId && e.classId.status === 'active')
        .map((e) => ({
          enrolmentId: String(e._id),
          classId: String(e.classId._id),
          className: e.classId.className,
          section: e.classId.section,
          academicYear: e.classId.academicYear,
          subjects: e.classId.subjects,
          institutionName: e.institutionId?.name || ''
        })),
      assignedChapters,
      classTeachers,
      classmates,
      classResources,
      independentLibrary,
      guardians: guardians.map((g) => ({
        id: String(g._id),
        guardianName: guardianNameMap.get(String(g.guardianUserId?._id)) || 'Parent / Guardian',
        status: g.status,
        relationshipType: g.relationshipType
      }))
    });
  } catch (err) {
    next(err);
  }
}

async function getTeacherDashboard(req, res, next) {
  try {
    const { user } = req.auth;
    const [profile, memberships, assignments] = await Promise.all([
      UserProfile.findOne({ userId: user._id }),
      InstitutionMembership.find({ userId: user._id, role: 'teacher' }).populate('institutionId', 'name institutionCode status'),
      TeacherClassAssignment.find({ teacherId: user._id, status: 'active' })
        .populate('classId', 'className section academicYear subjects classCode status')
        .populate('institutionId', 'name')
    ]);

    const activeMemberships = memberships.filter((m) => m.status === 'active');
    const isVerifiedTeacher = profile?.teacherProfile?.verificationStatus === 'verified' && activeMemberships.length > 0;

    const assignedClassIds = assignments.map((a) => a.classId?._id).filter(Boolean);
    const [enrolments, publishedResources] = await Promise.all([
      assignedClassIds.length > 0
        ? StudentClassEnrolment.find({ classId: { $in: assignedClassIds }, status: 'active' })
        : [],
      assignedClassIds.length > 0
        ? LearningResource.find({ scope: 'class', classId: { $in: assignedClassIds }, status: 'published' })
            .populate('classId', 'className section')
            .sort({ createdAt: -1 })
        : []
    ]);

    const studentIds = [...new Set(enrolments.map((e) => String(e.studentId)))];
    const [studentProfiles, cnvProfiles] = studentIds.length > 0
      ? await Promise.all([
          UserProfile.find({ userId: { $in: studentIds } }).select('userId fullName preferredLanguage studentProfile'),
          CNVProfile.find({ studentId: { $in: studentIds } }).select('studentId assessmentCompletionStatus teacherReview parentReview lastAssessedAt gradeContext')
        ])
      : [[], []];
    const stuNameMap = new Map(studentProfiles.map((p) => [String(p.userId), p]));
    const stuCnvMap = new Map(cnvProfiles.map((c) => [String(c.studentId), c]));

    return sendSuccess(res, 200, {
      overview: {
        fullName: profile?.fullName || '',
        teachingRole: profile?.teacherProfile?.teachingRole || null,
        subjectArea: profile?.teacherProfile?.subjectArea || null,
        verificationStatus: profile?.teacherProfile?.verificationStatus || 'pending',
        isVerifiedTeacher,
        accountStatus: user.accountStatus
      },
      memberships: memberships.map((m) => ({
        id: String(m._id),
        institutionId: String(m.institutionId?._id || m.institutionId),
        institutionName: m.institutionId?.name || 'Institution',
        institutionCode: m.status === 'active' ? (m.institutionId?.institutionCode || null) : null,
        status: m.status
      })),
      classes: assignments
        .filter((a) => a.classId && a.classId.status === 'active')
        .map((a) => ({
          assignmentId: String(a._id),
          classId: String(a.classId._id),
          className: a.classId.className,
          section: a.classId.section,
          academicYear: a.classId.academicYear,
          classCode: a.classId.classCode,
          institutionName: a.institutionId?.name || '',
          subject: a.subject,
          assignmentRole: a.assignmentRole
        })),
      students: enrolments.map((e) => {
        const sid = String(e.studentId);
        const sp = stuNameMap.get(sid);
        const cp = stuCnvMap.get(sid);
        return {
          studentUserId: sid,
          classId: String(e.classId),
          fullName: sp?.fullName || 'Student',
          gradeOrCourse: sp?.studentProfile?.gradeOrCourse || null,
          preferredLanguage: sp?.preferredLanguage || 'en',
          assessmentStatus: cp?.assessmentCompletionStatus || 'not_started',
          teacherReviewStatus: cp?.teacherReview?.status || 'pending',
          parentReviewStatus: cp?.parentReview?.status || 'pending',
          lastAssessedAt: cp?.lastAssessedAt || null
        };
      }),
      publishedResources
    });
  } catch (err) {
    next(err);
  }
}

async function getTeacherInstitutionStudents(req, res, next) {
  try {
    const { user } = req.auth;
    const { institutionId } = req.params;

    const teacherMembership = await InstitutionMembership.findOne({
      userId: user._id,
      institutionId,
      role: 'teacher',
      status: 'active'
    });

    if (!teacherMembership) {
      throw new AppError(
        'Access denied. You must be an active teacher of this institution to view its student records.',
        403,
        'INSTITUTION_ACCESS_DENIED'
      );
    }

    const studentMemberships = await InstitutionMembership.find({
      institutionId,
      role: 'student',
      status: 'active'
    });

    const studentIds = studentMemberships.map((m) => m.userId);
    const profiles = await UserProfile.find({ userId: { $in: studentIds } })
      .select('userId fullName studentProfile preferredLanguage');

    return sendSuccess(res, 200, {
      institutionId,
      students: profiles.map((p) => ({
        studentUserId: String(p.userId),
        fullName: p.fullName,
        gradeOrCourse: p.studentProfile?.gradeOrCourse || null,
        preferredLanguage: p.preferredLanguage
      }))
    });
  } catch (err) {
    next(err);
  }
}

async function getParentDashboard(req, res, next) {
  try {
    const { user } = req.auth;
    const [profile, relationships] = await Promise.all([
      UserProfile.findOne({ userId: user._id }),
      GuardianRelationship.find({ guardianUserId: user._id })
    ]);

    const approvedLinks = relationships.filter((r) => r.status === 'approved');
    const approvedStudentIds = approvedLinks.map((r) => r.studentUserId);

    const [studentProfiles, studentEnrolments, studentCnvProfiles] = await Promise.all([
      approvedStudentIds.length > 0
        ? UserProfile.find({ userId: { $in: approvedStudentIds } })
            .select('userId fullName preferredLanguage studentProfile avatar')
        : [],
      approvedStudentIds.length > 0
        ? StudentClassEnrolment.find({ studentId: { $in: approvedStudentIds }, status: 'active' })
            .populate('classId', 'className section academicYear')
            .populate('institutionId', 'name')
        : [],
      approvedStudentIds.length > 0
        ? CNVProfile.find({ studentId: { $in: approvedStudentIds } })
            .select('studentId assessmentCompletionStatus teacherReview parentReview lastAssessedAt studentFriendlySummary')
        : []
    ]);

    const profileMap = new Map(studentProfiles.map((p) => [String(p.userId), p]));
    const childCnvMap = new Map(studentCnvProfiles.map((c) => [String(c.studentId), c]));
    const enrolMap = new Map();
    studentEnrolments.forEach((e) => {
      const k = String(e.studentId);
      if (!enrolMap.has(k)) enrolMap.set(k, []);
      enrolMap.get(k).push({
        className: e.classId?.className || '',
        section: e.classId?.section || '',
        academicYear: e.classId?.academicYear || '',
        institutionName: e.institutionId?.name || ''
      });
    });

    return sendSuccess(res, 200, {
      overview: {
        fullName: profile?.fullName || '',
        preferredLanguage: profile?.preferredLanguage || 'en',
        accountStatus: user.accountStatus
      },
      linkedChildren: approvedLinks.map((link) => {
        const sid = String(link.studentUserId);
        const sp = profileMap.get(sid);
        const cp = childCnvMap.get(sid);
        return {
          relationshipId: String(link._id),
          studentUserId: sid,
          fullName: sp?.fullName || 'Student',
          studentType: sp?.studentProfile?.studentType || 'independent',
          gradeOrCourse: sp?.studentProfile?.gradeOrCourse || sp?.studentProfile?.educationalStage || null,
          preferredLanguage: sp?.preferredLanguage || 'en',
          enrolledClasses: enrolMap.get(sid) || [],
          assessmentStatus: cp?.assessmentCompletionStatus || 'not_started',
          teacherReviewStatus: cp?.teacherReview?.status || 'pending',
          parentReviewStatus: cp?.parentReview?.status || 'pending',
          lastAssessedAt: cp?.lastAssessedAt || null,
          approvedAt: link.approvedAt
        };
      }),
      pendingRequests: relationships
        .filter((r) => r.status === 'pending')
        .map((r) => ({
          relationshipId: String(r._id),
          status: r.status,
          relationshipType: r.relationshipType,
          createdAt: r.createdAt
        }))
    });
  } catch (err) {
    next(err);
  }
}

async function getLinkedChildDetail(req, res, next) {
  try {
    const { user } = req.auth;
    const { studentId } = req.params;

    const relationship = await GuardianRelationship.findOne({
      guardianUserId: user._id,
      studentUserId: studentId,
      status: 'approved'
    });

    if (!relationship) {
      throw new AppError(
        'Access denied. No verified guardian relationship exists for this student.',
        403,
        'GUARDIAN_ACCESS_DENIED'
      );
    }

    const [studentProfile, memberships, enrolments, cnvProfile] = await Promise.all([
      UserProfile.findOne({ userId: studentId }).select('userId fullName preferredLanguage studentProfile'),
      InstitutionMembership.find({ userId: studentId, role: 'student', status: 'active' }).populate('institutionId', 'name'),
      StudentClassEnrolment.find({ studentId, status: 'active' })
        .populate('classId', 'className section academicYear subjects')
        .populate('institutionId', 'name'),
      CNVProfile.findOne({ studentId })
    ]);

    const classIds = enrolments.map((e) => e.classId?._id).filter(Boolean);
    const classResources = classIds.length > 0
      ? await LearningResource.find({ scope: 'class', classId: { $in: classIds }, status: 'published' })
          .select('title subject resourceType classId createdAt')
          .sort({ createdAt: -1 })
      : [];

    return sendSuccess(res, 200, {
      student: {
        studentUserId: String(studentId),
        fullName: studentProfile?.fullName || 'Student',
        preferredLanguage: studentProfile?.preferredLanguage || 'en',
        studentProfile: studentProfile?.studentProfile || null
      },
      institutions: memberships.map((m) => ({
        institutionId: String(m.institutionId?._id || m.institutionId),
        name: m.institutionId?.name || ''
      })),
      enrolledClasses: enrolments.map((e) => ({
        classId: String(e.classId?._id || e.classId),
        className: e.classId?.className || '',
        section: e.classId?.section || '',
        academicYear: e.classId?.academicYear || '',
        subjects: e.classId?.subjects || [],
        institutionName: e.institutionId?.name || ''
      })),
      cnvProfile: cnvProfile
        ? {
            assessmentStage: cnvProfile.assessmentStage || 'stage_1',
            assessmentCompletionStatus: cnvProfile.assessmentCompletionStatus,
            dimensions: cnvProfile.dimensions || [],
            learningSupportPlan: cnvProfile.learningSupportPlan || [],
            teacherReview: cnvProfile.teacherReview || { status: 'pending' },
            parentReview: cnvProfile.parentReview || { status: 'pending' },
            lastAssessedAt: cnvProfile.lastAssessedAt || null
          }
        : null,
      recentClassResources: classResources
    });
  } catch (err) {
    next(err);
  }
}

async function updateProfile(req, res, next) {
  try {
    const { user, activeRole } = req.auth;
    const { fullName, preferredLanguage, educationalStage, gradeOrCourse } = req.body;

    const profile = await UserProfile.findOne({ userId: user._id });
    if (!profile) throw new AppError('Profile not found.', 404, 'PROFILE_NOT_FOUND');

    if (fullName && String(fullName).trim().length >= 2) {
      profile.fullName = String(fullName).trim().slice(0, 120);
    }
    if (preferredLanguage) {
      profile.preferredLanguage = String(preferredLanguage).trim().slice(0, 32);
    }
    if (activeRole === 'student') {
      if (educationalStage !== undefined) {
        profile.studentProfile.educationalStage = educationalStage ? String(educationalStage).trim().slice(0, 80) : null;
      }
      if (gradeOrCourse !== undefined) {
        profile.studentProfile.gradeOrCourse = gradeOrCourse ? String(gradeOrCourse).trim().slice(0, 80) : null;
      }
    }

    await profile.save();
    return sendSuccess(res, 200, {
      fullName: profile.fullName,
      preferredLanguage: profile.preferredLanguage,
      studentProfile: profile.studentProfile
    }, 'Profile updated.');
  } catch (err) {
    next(err);
  }
}

async function uploadAvatar(req, res, next) {
  try {
    const { user, activeRole } = req.auth;
    const avatarMeta = await processAndSaveAvatar(req.file);

    const profile = await UserProfile.findOne({ userId: user._id });
    if (!profile) {
      await deleteAvatarFile(avatarMeta.filename);
      throw new AppError('Profile not found.', 404, 'PROFILE_NOT_FOUND');
    }

    const oldFilename = profile.avatar?.filename;
    profile.avatar = avatarMeta;
    await profile.save();

    if (oldFilename) {
      await deleteAvatarFile(oldFilename);
    }

    await logAudit({
      userId: user._id,
      eventType: 'AVATAR_UPLOADED',
      actorRole: activeRole,
      req
    });

    return sendSuccess(res, 200, {
      avatarUrl: `/api/uploads/avatars/${avatarMeta.filename}`
    }, 'Profile photograph updated.');
  } catch (err) {
    next(err);
  }
}

async function removeAvatar(req, res, next) {
  try {
    const { user, activeRole } = req.auth;
    const profile = await UserProfile.findOne({ userId: user._id });
    if (!profile) throw new AppError('Profile not found.', 404, 'PROFILE_NOT_FOUND');

    const oldFilename = profile.avatar?.filename;
    profile.avatar = { filename: null, mimeType: null, sizeBytes: null, updatedAt: null };
    await profile.save();

    if (oldFilename) {
      await deleteAvatarFile(oldFilename);
    }

    await logAudit({
      userId: user._id,
      eventType: 'AVATAR_DELETED',
      actorRole: activeRole,
      req
    });

    return sendSuccess(res, 200, { avatarUrl: null }, 'Profile photograph removed.');
  } catch (err) {
    next(err);
  }
}

async function serveAvatar(req, res, next) {
  try {
    const { filename } = req.params;
    if (!/^avatar-[0-9a-f-]{36}\.webp$/i.test(filename)) {
      throw new AppError('Invalid file identifier.', 400, 'INVALID_FILENAME');
    }
    const fullPath = path.join(config.uploadDir, filename);
    try {
      await fs.access(fullPath);
    } catch {
      throw new AppError('Image not found.', 404, 'NOT_FOUND');
    }
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.sendFile(fullPath);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getStudentDashboard,
  getTeacherDashboard,
  getTeacherInstitutionStudents,
  getParentDashboard,
  getLinkedChildDetail,
  updateProfile,
  uploadAvatar,
  removeAvatar,
  serveAvatar
};
