const User = require('../models/User');
const UserProfile = require('../models/UserProfile');
const Institution = require('../models/Institution');
const InstitutionMembership = require('../models/InstitutionMembership');
const Class = require('../models/Class');
const TeacherClassAssignment = require('../models/TeacherClassAssignment');
const StudentClassEnrolment = require('../models/StudentClassEnrolment');
const Session = require('../models/Session');
const config = require('../config/env');
const {
  hashPassword,
  verifyPassword,
  generateRandomToken,
  hashToken,
  signAccessToken
} = require('../utils/crypto');
const { AppError, sendSuccess } = require('../utils/errors');
const { logAudit } = require('../services/auditService');
const { createVerification, consumeVerification } = require('../services/verificationService');
const { processAndSaveAvatar } = require('../services/imageService');
const {
  normalizeIdentifier,
  validatePassword,
  resolveAgeAndMinor
} = require('../validators/authValidators');

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

function cookieOptions(maxAgeMs) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProduction,
    path: '/',
    maxAge: maxAgeMs
  };
}

async function createSessionAndAttachCookies({ res, user, activeRole, req }) {
  const refreshToken = generateRandomToken(32);
  const csrfToken = generateRandomToken(24);
  const expiresAt = new Date(Date.now() + config.refreshTokenTtlDays * 24 * 60 * 60 * 1000);

  const session = await Session.create({
    userId: user._id,
    refreshTokenHash: hashToken(refreshToken),
    csrfTokenHash: hashToken(csrfToken),
    activeRole,
    userAgent: (req.get('user-agent') || '').slice(0, 250),
    ipAddress: req.ip || req.socket?.remoteAddress || '',
    expiresAt
  });

  const accessToken = signAccessToken({
    userId: String(user._id),
    sessionId: String(session._id),
    activeRole
  });

  res.cookie('saartha_access', accessToken, cookieOptions(15 * 60 * 1000));
  res.cookie('saartha_refresh', refreshToken, cookieOptions(config.refreshTokenTtlDays * 24 * 60 * 60 * 1000));

  return { session, accessToken, csrfToken };
}

function formatUserPayload(user, profile, activeRole, memberships = []) {
  return {
    id: String(user._id),
    email: user.email || null,
    mobile: user.mobile || null,
    roles: user.roles,
    activeRole,
    accountStatus: user.accountStatus,
    emailVerified: user.emailVerified,
    mobileVerified: user.mobileVerified,
    fullName: profile?.fullName || '',
    preferredLanguage: profile?.preferredLanguage || 'en',
    isMinor: Boolean(profile?.isMinor),
    minorConsentStatus: profile?.minorConsentStatus || 'not_applicable',
    studentProfile: profile?.studentProfile || null,
    teacherProfile: profile?.teacherProfile || null,
    avatarUrl: profile?.avatar?.filename ? `/api/uploads/avatars/${profile.avatar.filename}` : null,
    memberships: memberships.map((m) => ({
      id: String(m._id),
      institutionId: m.institutionId?._id ? String(m.institutionId._id) : String(m.institutionId),
      institutionName: m.institutionId?.name || null,
      institutionCode: (m.status === 'active' || m.role === 'school_admin')
        ? (m.institutionId?.institutionCode || null)
        : null,
      role: m.role,
      status: m.status,
      institutionalIdProvided: m.institutionalIdProvided || null
    }))
  };
}

async function lookupActiveInstitution({ institutionCode, institutionId }) {
  if (institutionCode) {
    const cleanCode = String(institutionCode).trim().toUpperCase();
    const inst = await Institution.findOne({ institutionCode: cleanCode, status: 'active' });
    if (!inst) {
      throw new AppError('Invalid or inactive institution code.', 404, 'INSTITUTION_NOT_FOUND');
    }
    return inst;
  }
  if (institutionId) {
    const inst = await Institution.findOne({ _id: institutionId, status: 'active' });
    if (!inst) {
      throw new AppError('Selected institution was not found or is inactive.', 404, 'INSTITUTION_NOT_FOUND');
    }
    return inst;
  }
  throw new AppError('A valid institution code is required to associate with an institution.', 400, 'INSTITUTION_CODE_REQUIRED');
}

async function registerStudent(req, res, next) {
  try {
    const {
      fullName,
      email,
      mobile,
      password,
      studentType = 'independent',
      dateOfBirth,
      ageRange,
      preferredLanguage = 'en',
      educationalStage,
      gradeOrCourse,
      institutionCode,
      institutionId,
      classCode,
      institutionalIdProvided,
      guardianContact
    } = req.body;

    if (!fullName || String(fullName).trim().length < 2) {
      throw new AppError('Full name is required (at least 2 characters).', 400, 'INVALID_NAME');
    }
    if (!['independent', 'institution'].includes(studentType)) {
      throw new AppError('Invalid student registration pathway.', 400, 'INVALID_STUDENT_TYPE');
    }

    const { email: cleanEmail, mobile: cleanMobile } = normalizeIdentifier({ email, mobile });
    validatePassword(password);
    const { dateOfBirth: parsedDob, ageRange: cleanRange, isMinor } = resolveAgeAndMinor({ dateOfBirth, ageRange });

    const duplicateQuery = [];
    if (cleanEmail) duplicateQuery.push({ email: cleanEmail });
    if (cleanMobile) duplicateQuery.push({ mobile: cleanMobile });
    const existing = await User.findOne({ $or: duplicateQuery });
    if (existing) {
      throw new AppError('An account with this email or mobile number already exists.', 409, 'ACCOUNT_EXISTS');
    }

    let targetInstitution = null;
    let targetClass = null;
    if (studentType === 'institution') {
      // Students cannot create institutions; they must provide a valid institutionCode or verified institutionId
      targetInstitution = await lookupActiveInstitution({ institutionCode, institutionId });
      if (classCode && String(classCode).trim()) {
        const cleanClassCode = String(classCode).trim().toUpperCase();
        targetClass = await Class.findOne({
          classCode: cleanClassCode,
          institutionId: targetInstitution._id,
          status: 'active'
        });
        if (!targetClass) {
          throw new AppError('Invalid class code for the selected institution.', 404, 'CLASS_NOT_FOUND');
        }
      }
    }

    let avatarMeta = null;
    if (req.file) {
      avatarMeta = await processAndSaveAvatar(req.file);
    }

    const passwordHash = await hashPassword(password);
    const user = await User.create({
      email: cleanEmail || undefined,
      mobile: cleanMobile || undefined,
      passwordHash,
      roles: ['student'],
      accountStatus: 'active'
    });

    const profile = await UserProfile.create({
      userId: user._id,
      fullName: String(fullName).trim(),
      preferredLanguage: String(preferredLanguage || 'en').trim(),
      dateOfBirth: parsedDob,
      ageRange: cleanRange,
      isMinor,
      minorConsentStatus: isMinor ? 'pending_guardian' : 'not_applicable',
      studentProfile: {
        studentType,
        educationalStage: educationalStage ? String(educationalStage).trim() : null,
        gradeOrCourse: gradeOrCourse ? String(gradeOrCourse).trim() : null
      },
      avatar: avatarMeta || undefined
    });

    const memberships = [];
    if (targetInstitution) {
      const initialStatus = targetInstitution.verificationPolicy === 'code_auto_active' ? 'active' : 'pending';
      const membership = await InstitutionMembership.create({
        userId: user._id,
        institutionId: targetInstitution._id,
        role: 'student',
        status: initialStatus,
        institutionalIdProvided: institutionalIdProvided ? String(institutionalIdProvided).trim() : null,
        verificationMethod: 'institution_code',
        ...(initialStatus === 'active' ? { approvedAt: new Date() } : {})
      });
      await membership.populate('institutionId', 'name institutionCode');
      memberships.push(membership);

      if (targetClass) {
        await StudentClassEnrolment.create({
          institutionId: targetInstitution._id,
          classId: targetClass._id,
          studentId: user._id,
          academicYear: targetClass.academicYear,
          status: initialStatus === 'active' ? 'active' : 'pending',
          enrolmentMethod: 'class_code'
        });
      }
    }

    const verifyChannel = cleanEmail ? 'email' : 'mobile';
    const verifyTarget = cleanEmail || cleanMobile;
    const verification = await createVerification({
      userId: user._id,
      channel: verifyChannel,
      target: verifyTarget
    });

    let guardianConsentNotice = null;
    if (isMinor && guardianContact) {
      const gConsent = await createVerification({
        userId: user._id,
        channel: 'guardian_consent',
        target: String(guardianContact).trim(),
        ttlMinutes: 1440
      });
      guardianConsentNotice = {
        deliveryMode: gConsent.deliveryMode,
        ...(gConsent.devToken ? { devToken: gConsent.devToken } : {})
      };
    }

    const { accessToken, csrfToken } = await createSessionAndAttachCookies({
      res,
      user,
      activeRole: 'student',
      req
    });

    await logAudit({
      userId: user._id,
      eventType: 'REGISTER_STUDENT',
      actorRole: 'student',
      req,
      details: { studentType, isMinor, hasAvatar: Boolean(avatarMeta) }
    });

    return sendSuccess(res, 201, {
      user: formatUserPayload(user, profile, 'student', memberships),
      accessToken,
      csrfToken,
      verification: {
        channel: verifyChannel,
        deliveryMode: verification.deliveryMode,
        message: verification.message,
        ...(verification.devToken ? { devToken: verification.devToken } : {})
      },
      ...(guardianConsentNotice ? { guardianConsent: guardianConsentNotice } : {})
    }, 'Student account created.');
  } catch (err) {
    next(err);
  }
}

async function registerTeacher(req, res, next) {
  try {
    const {
      fullName,
      email,
      mobile,
      password,
      teachingRole,
      subjectArea,
      institutionCode,
      institutionId,
      classCode,
      preferredLanguage = 'en'
    } = req.body;

    if (!fullName || String(fullName).trim().length < 2) {
      throw new AppError('Full name is required.', 400, 'INVALID_NAME');
    }
    if (!teachingRole || !subjectArea) {
      throw new AppError('Teaching role and subject area are required.', 400, 'MISSING_TEACHER_FIELDS');
    }

    const { email: cleanEmail, mobile: cleanMobile } = normalizeIdentifier({ email, mobile });
    validatePassword(password);

    const duplicateQuery = [];
    if (cleanEmail) duplicateQuery.push({ email: cleanEmail });
    if (cleanMobile) duplicateQuery.push({ mobile: cleanMobile });
    const existing = await User.findOne({ $or: duplicateQuery });
    if (existing) {
      throw new AppError('An account with this email or mobile number already exists.', 409, 'ACCOUNT_EXISTS');
    }

    let targetInstitution = null;
    let targetClass = null;
    if (institutionCode || institutionId) {
      targetInstitution = await lookupActiveInstitution({ institutionCode, institutionId });
      if (classCode && String(classCode).trim()) {
        targetClass = await Class.findOne({
          classCode: String(classCode).trim().toUpperCase(),
          institutionId: targetInstitution._id,
          status: 'active'
        });
        if (!targetClass) {
          throw new AppError('Invalid class code for the selected institution.', 404, 'CLASS_NOT_FOUND');
        }
      }
    }

    let avatarMeta = null;
    if (req.file) {
      avatarMeta = await processAndSaveAvatar(req.file);
    }

    const membershipStatus = targetInstitution
      ? (targetInstitution.verificationPolicy === 'code_auto_active' ? 'active' : 'pending')
      : 'pending';
    const teacherVerification = targetInstitution && membershipStatus === 'active' ? 'verified' : 'pending';

    const passwordHash = await hashPassword(password);
    const user = await User.create({
      email: cleanEmail || undefined,
      mobile: cleanMobile || undefined,
      passwordHash,
      roles: ['teacher'],
      accountStatus: 'active'
    });

    const profile = await UserProfile.create({
      userId: user._id,
      fullName: String(fullName).trim(),
      preferredLanguage: String(preferredLanguage || 'en').trim(),
      teacherProfile: {
        teachingRole: String(teachingRole).trim(),
        subjectArea: String(subjectArea).trim(),
        verificationStatus: teacherVerification
      },
      avatar: avatarMeta || undefined
    });

    const memberships = [];
    if (targetInstitution) {
      const membership = await InstitutionMembership.create({
        userId: user._id,
        institutionId: targetInstitution._id,
        role: 'teacher',
        status: membershipStatus,
        verificationMethod: 'institution_code',
        ...(membershipStatus === 'active' ? { approvedAt: new Date() } : {})
      });
      await membership.populate('institutionId', 'name institutionCode');
      memberships.push(membership);

      if (targetClass && membershipStatus === 'active') {
        await TeacherClassAssignment.create({
          institutionId: targetInstitution._id,
          classId: targetClass._id,
          teacherId: user._id,
          subject: String(subjectArea).trim(),
          academicYear: targetClass.academicYear,
          assignmentRole: 'subject_teacher',
          status: 'active',
          assignedBy: user._id
        });
      }
    }

    const verifyChannel = cleanEmail ? 'email' : 'mobile';
    const verification = await createVerification({
      userId: user._id,
      channel: verifyChannel,
      target: cleanEmail || cleanMobile
    });

    const { accessToken, csrfToken } = await createSessionAndAttachCookies({
      res,
      user,
      activeRole: 'teacher',
      req
    });

    await logAudit({
      userId: user._id,
      eventType: 'REGISTER_TEACHER',
      actorRole: 'teacher',
      req,
      details: {
        institutionId: targetInstitution ? String(targetInstitution._id) : null,
        membershipStatus
      }
    });

    return sendSuccess(res, 201, {
      user: formatUserPayload(user, profile, 'teacher', memberships),
      accessToken,
      csrfToken,
      verification: {
        channel: verifyChannel,
        deliveryMode: verification.deliveryMode,
        message: verification.message,
        ...(verification.devToken ? { devToken: verification.devToken } : {})
      }
    }, membershipStatus === 'active'
      ? 'Teacher account created and linked to institution.'
      : 'Teacher account created and pending institutional verification.');
  } catch (err) {
    next(err);
  }
}

async function registerParent(req, res, next) {
  try {
    const { fullName, email, mobile, password, preferredLanguage = 'en' } = req.body;

    if (!fullName || String(fullName).trim().length < 2) {
      throw new AppError('Full name is required.', 400, 'INVALID_NAME');
    }

    const { email: cleanEmail, mobile: cleanMobile } = normalizeIdentifier({ email, mobile });
    validatePassword(password);

    const duplicateQuery = [];
    if (cleanEmail) duplicateQuery.push({ email: cleanEmail });
    if (cleanMobile) duplicateQuery.push({ mobile: cleanMobile });
    const existing = await User.findOne({ $or: duplicateQuery });
    if (existing) {
      throw new AppError('An account with this email or mobile number already exists.', 409, 'ACCOUNT_EXISTS');
    }

    const passwordHash = await hashPassword(password);
    const user = await User.create({
      email: cleanEmail || undefined,
      mobile: cleanMobile || undefined,
      passwordHash,
      roles: ['parent'],
      accountStatus: 'active'
    });

    const profile = await UserProfile.create({
      userId: user._id,
      fullName: String(fullName).trim(),
      preferredLanguage: String(preferredLanguage || 'en').trim()
    });

    const verifyChannel = cleanEmail ? 'email' : 'mobile';
    const verification = await createVerification({
      userId: user._id,
      channel: verifyChannel,
      target: cleanEmail || cleanMobile
    });

    const { accessToken, csrfToken } = await createSessionAndAttachCookies({
      res,
      user,
      activeRole: 'parent',
      req
    });

    await logAudit({
      userId: user._id,
      eventType: 'REGISTER_PARENT',
      actorRole: 'parent',
      req
    });

    return sendSuccess(res, 201, {
      user: formatUserPayload(user, profile, 'parent', []),
      accessToken,
      csrfToken,
      verification: {
        channel: verifyChannel,
        deliveryMode: verification.deliveryMode,
        message: verification.message,
        ...(verification.devToken ? { devToken: verification.devToken } : {})
      }
    }, 'Parent/guardian account created.');
  } catch (err) {
    next(err);
  }
}

async function registerInstitutionAdmin(req, res, next) {
  try {
    const {
      fullName,
      email,
      mobile,
      password,
      preferredLanguage = 'en',
      institutionName,
      institutionType = 'school',
      city = '',
      state = '',
      address = '',
      contactEmail = '',
      contactPhone = '',
      website = '',
      academicYear = '2026-27',
      verificationPolicy = 'code_auto_active'
    } = req.body;

    if (!fullName || String(fullName).trim().length < 2) {
      throw new AppError('Administrator full name is required.', 400, 'INVALID_NAME');
    }
    if (!institutionName || String(institutionName).trim().length < 2) {
      throw new AppError('Institution name is required.', 400, 'INVALID_INSTITUTION_NAME');
    }
    if (!['school', 'college', 'other'].includes(institutionType)) {
      throw new AppError('Invalid institution type.', 400, 'INVALID_INSTITUTION_TYPE');
    }
    if (!['admin_approval', 'code_auto_active'].includes(verificationPolicy)) {
      throw new AppError('Invalid verification policy.', 400, 'INVALID_POLICY');
    }

    const { email: cleanEmail, mobile: cleanMobile } = normalizeIdentifier({ email, mobile });
    validatePassword(password);

    const duplicateQuery = [];
    if (cleanEmail) duplicateQuery.push({ email: cleanEmail });
    if (cleanMobile) duplicateQuery.push({ mobile: cleanMobile });
    const existing = await User.findOne({ $or: duplicateQuery });
    if (existing) {
      throw new AppError('An account with this email or mobile number already exists.', 409, 'ACCOUNT_EXISTS');
    }

    const passwordHash = await hashPassword(password);
    const user = await User.create({
      email: cleanEmail || undefined,
      mobile: cleanMobile || undefined,
      passwordHash,
      roles: ['school_admin'],
      accountStatus: 'active'
    });

    const profile = await UserProfile.create({
      userId: user._id,
      fullName: String(fullName).trim(),
      preferredLanguage: String(preferredLanguage || 'en').trim()
    });

    const cleanInstName = String(institutionName).trim();
    const institution = await Institution.create({
      name: cleanInstName,
      normalizedName: cleanInstName.toLowerCase(),
      institutionType,
      address: String(address || '').trim(),
      location: { city: String(city || '').trim(), state: String(state || '').trim(), country: 'India' },
      contactInfo: {
        email: String(contactEmail || cleanEmail || '').trim().toLowerCase(),
        phone: String(contactPhone || cleanMobile || '').trim(),
        website: String(website || '').trim()
      },
      academicYears: [{ label: String(academicYear).trim(), isCurrent: true }],
      verificationPolicy,
      status: 'active',
      createdBy: user._id
    });

    const membership = await InstitutionMembership.create({
      userId: user._id,
      institutionId: institution._id,
      role: 'school_admin',
      status: 'active',
      verificationMethod: 'onboarding',
      approvedBy: user._id,
      approvedAt: new Date()
    });
    await membership.populate('institutionId', 'name institutionCode');

    const verifyChannel = cleanEmail ? 'email' : 'mobile';
    const verification = await createVerification({
      userId: user._id,
      channel: verifyChannel,
      target: cleanEmail || cleanMobile
    });

    const { accessToken, csrfToken } = await createSessionAndAttachCookies({
      res,
      user,
      activeRole: 'school_admin',
      req
    });

    await logAudit({
      userId: user._id,
      eventType: 'INSTITUTION_ONBOARDED',
      actorRole: 'school_admin',
      req,
      details: { institutionId: String(institution._id) }
    });

    return sendSuccess(res, 201, {
      user: formatUserPayload(user, profile, 'school_admin', [membership]),
      institution: {
        id: String(institution._id),
        name: institution.name,
        institutionCode: institution.institutionCode,
        institutionType: institution.institutionType,
        academicYears: institution.academicYears,
        verificationPolicy: institution.verificationPolicy,
        status: institution.status
      },
      accessToken,
      csrfToken,
      verification: {
        channel: verifyChannel,
        deliveryMode: verification.deliveryMode,
        message: verification.message,
        ...(verification.devToken ? { devToken: verification.devToken } : {})
      }
    }, 'Institution and administrator account onboarded.');
  } catch (err) {
    next(err);
  }
}

async function login(req, res, next) {
  try {
    const { identifier, email, mobile, password, preferredRole } = req.body;
    const rawIdentifier = identifier || email || mobile;
    if (!rawIdentifier || !password) {
      throw new AppError('Email/mobile and password are required.', 400, 'MISSING_CREDENTIALS');
    }

    const trimmed = String(rawIdentifier).trim();
    const isEmail = trimmed.includes('@');
    const query = isEmail
      ? { email: trimmed.toLowerCase() }
      : { mobile: trimmed.replace(/[\s-]/g, '') };

    const user = await User.findOne(query).select('+passwordHash');
    if (!user) {
      await logAudit({ eventType: 'LOGIN_FAILED', req, details: { reason: 'unknown_identifier' } });
      throw new AppError('Invalid credentials.', 401, 'INVALID_CREDENTIALS');
    }

    if (user.accountStatus === 'suspended') {
      throw new AppError('This account has been suspended.', 403, 'ACCOUNT_SUSPENDED');
    }

    if (user.lockUntil && user.lockUntil > new Date()) {
      throw new AppError('Account temporarily locked due to repeated failed attempts. Try again later.', 423, 'ACCOUNT_LOCKED');
    }

    const valid = await verifyPassword(user.passwordHash, password);
    if (!valid) {
      user.failedLoginAttempts += 1;
      if (user.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
        user.lockUntil = new Date(Date.now() + LOCK_DURATION_MS);
      }
      await user.save();
      await logAudit({
        userId: user._id,
        eventType: 'LOGIN_FAILED',
        req,
        details: { failedLoginAttempts: user.failedLoginAttempts }
      });
      throw new AppError('Invalid credentials.', 401, 'INVALID_CREDENTIALS');
    }

    user.failedLoginAttempts = 0;
    user.lockUntil = null;
    user.lastLoginAt = new Date();
    await user.save();

    const activeRole = (preferredRole && user.roles.includes(preferredRole))
      ? preferredRole
      : user.roles[0];

    const [profile, memberships] = await Promise.all([
      UserProfile.findOne({ userId: user._id }),
      InstitutionMembership.find({ userId: user._id }).populate('institutionId', 'name institutionCode')
    ]);

    const { accessToken, csrfToken } = await createSessionAndAttachCookies({
      res,
      user,
      activeRole,
      req
    });

    await logAudit({
      userId: user._id,
      eventType: 'LOGIN_SUCCESS',
      actorRole: activeRole,
      req
    });

    return sendSuccess(res, 200, {
      user: formatUserPayload(user, profile, activeRole, memberships),
      accessToken,
      csrfToken
    }, 'Signed in successfully.');
  } catch (err) {
    next(err);
  }
}

async function switchRole(req, res, next) {
  try {
    const { role } = req.body;
    const { user, session } = req.auth;

    if (!role || !user.roles.includes(role)) {
      throw new AppError('Requested role is not assigned to this account.', 403, 'ROLE_NOT_ASSIGNED');
    }

    session.activeRole = role;
    await session.save();

    const accessToken = signAccessToken({
      userId: String(user._id),
      sessionId: String(session._id),
      activeRole: role
    });
    res.cookie('saartha_access', accessToken, cookieOptions(15 * 60 * 1000));

    await logAudit({
      userId: user._id,
      eventType: 'ROLE_SWITCHED',
      actorRole: role,
      req
    });

    return sendSuccess(res, 200, { activeRole: role, accessToken }, 'Role context switched.');
  } catch (err) {
    next(err);
  }
}

async function addRoleContext(req, res, next) {
  try {
    const { role } = req.body;
    const { user } = req.auth;
    const allowedSelfAddedRoles = ['student', 'parent', 'teacher'];

    if (!allowedSelfAddedRoles.includes(role)) {
      throw new AppError('This role cannot be self-assigned.', 403, 'FORBIDDEN_ROLE');
    }

    if (!user.roles.includes(role)) {
      user.roles.push(role);
      await user.save();

      if (role === 'teacher') {
        await UserProfile.findOneAndUpdate(
          { userId: user._id },
          { $set: { 'teacherProfile.verificationStatus': 'pending' } }
        );
      }
      if (role === 'student') {
        await UserProfile.findOneAndUpdate(
          { userId: user._id },
          { $set: { 'studentProfile.studentType': 'independent' } }
        );
      }

      await logAudit({
        userId: user._id,
        eventType: 'ROLE_CONTEXT_ADDED',
        actorRole: req.auth.activeRole,
        req,
        details: { addedRole: role }
      });
    }

    return sendSuccess(res, 200, { roles: user.roles }, 'Role context updated.');
  } catch (err) {
    next(err);
  }
}

async function refreshSession(req, res, next) {
  try {
    const rawRefresh = req.cookies?.saartha_refresh || req.body?.refreshToken;
    if (!rawRefresh) {
      throw new AppError('Refresh token missing.', 401, 'MISSING_REFRESH_TOKEN');
    }

    const session = await Session.findOne({
      refreshTokenHash: hashToken(rawRefresh),
      revokedAt: null,
      expiresAt: { $gt: new Date() }
    });

    if (!session) {
      throw new AppError('Session is invalid or expired.', 401, 'SESSION_INVALID');
    }

    const user = await User.findById(session.userId);
    if (!user || user.accountStatus === 'suspended') {
      throw new AppError('Account unavailable.', 403, 'ACCOUNT_UNAVAILABLE');
    }

    const newRefresh = generateRandomToken(32);
    const newCsrf = generateRandomToken(24);
    session.refreshTokenHash = hashToken(newRefresh);
    session.csrfTokenHash = hashToken(newCsrf);
    session.lastUsedAt = new Date();
    await session.save();

    const accessToken = signAccessToken({
      userId: String(user._id),
      sessionId: String(session._id),
      activeRole: session.activeRole
    });

    res.cookie('saartha_access', accessToken, cookieOptions(15 * 60 * 1000));
    res.cookie('saartha_refresh', newRefresh, cookieOptions(config.refreshTokenTtlDays * 24 * 60 * 60 * 1000));

    return sendSuccess(res, 200, { accessToken, csrfToken: newCsrf }, 'Session refreshed.');
  } catch (err) {
    next(err);
  }
}

async function logout(req, res, next) {
  try {
    if (req.auth?.session) {
      req.auth.session.revokedAt = new Date();
      await req.auth.session.save();
      await logAudit({
        userId: req.auth.user._id,
        eventType: 'LOGOUT',
        actorRole: req.auth.activeRole,
        req
      });
    }
    res.clearCookie('saartha_access', { path: '/' });
    res.clearCookie('saartha_refresh', { path: '/' });
    return sendSuccess(res, 200, {}, 'Signed out.');
  } catch (err) {
    next(err);
  }
}

async function revokeAllSessions(req, res, next) {
  try {
    const { user, activeRole } = req.auth;
    await Session.updateMany(
      { userId: user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
    res.clearCookie('saartha_access', { path: '/' });
    res.clearCookie('saartha_refresh', { path: '/' });

    await logAudit({
      userId: user._id,
      eventType: 'ALL_SESSIONS_REVOKED',
      actorRole: activeRole,
      req
    });

    return sendSuccess(res, 200, {}, 'All active sessions revoked.');
  } catch (err) {
    next(err);
  }
}

async function verifyAccount(req, res, next) {
  try {
    const { channel, target, token } = req.body;
    if (!['email', 'mobile'].includes(channel) || !token) {
      throw new AppError('Verification channel and token are required.', 400, 'INVALID_VERIFICATION_INPUT');
    }

    const record = await consumeVerification({ channel, target, rawToken: String(token).trim() });
    if (!record) {
      throw new AppError('Verification token is invalid or expired.', 400, 'VERIFICATION_FAILED');
    }

    const user = await User.findById(record.userId);
    if (!user) {
      throw new AppError('Account not found.', 404, 'USER_NOT_FOUND');
    }

    if (channel === 'email') user.emailVerified = true;
    if (channel === 'mobile') user.mobileVerified = true;
    if (user.accountStatus === 'pending_verification') {
      user.accountStatus = 'active';
    }
    await user.save();

    await logAudit({
      userId: user._id,
      eventType: 'VERIFICATION_COMPLETED',
      req,
      details: { channel }
    });

    return sendSuccess(res, 200, {
      emailVerified: user.emailVerified,
      mobileVerified: user.mobileVerified,
      accountStatus: user.accountStatus
    }, 'Account verified successfully.');
  } catch (err) {
    next(err);
  }
}

async function forgotPassword(req, res, next) {
  try {
    const { identifier } = req.body;
    if (!identifier) {
      throw new AppError('Please provide your email or mobile number.', 400, 'MISSING_IDENTIFIER');
    }

    const trimmed = String(identifier).trim();
    const isEmail = trimmed.includes('@');
    const query = isEmail
      ? { email: trimmed.toLowerCase() }
      : { mobile: trimmed.replace(/[\s-]/g, '') };

    const user = await User.findOne(query);
    let devRecovery = null;

    if (user && user.accountStatus !== 'suspended') {
      const target = user.email || user.mobile;
      const result = await createVerification({
        userId: user._id,
        channel: 'password_reset',
        target,
        ttlMinutes: 20
      });
      await logAudit({
        userId: user._id,
        eventType: 'PASSWORD_RESET_REQUEST',
        req
      });
      if (result.devToken) {
        devRecovery = { deliveryMode: result.deliveryMode, devToken: result.devToken };
      }
    }

    return sendSuccess(res, 200, {
      ...(devRecovery ? { recovery: devRecovery } : {})
    }, 'If an account matches that contact, recovery instructions have been generated.');
  } catch (err) {
    next(err);
  }
}

async function resetPassword(req, res, next) {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) {
      throw new AppError('Recovery token and new password are required.', 400, 'MISSING_RESET_FIELDS');
    }
    validatePassword(newPassword);

    const record = await consumeVerification({
      channel: 'password_reset',
      rawToken: String(token).trim()
    });
    if (!record) {
      throw new AppError('Recovery token is invalid or expired.', 400, 'INVALID_RESET_TOKEN');
    }

    const user = await User.findById(record.userId);
    if (!user) {
      throw new AppError('Account not found.', 404, 'USER_NOT_FOUND');
    }

    user.passwordHash = await hashPassword(newPassword);
    user.failedLoginAttempts = 0;
    user.lockUntil = null;
    await user.save();

    await Session.updateMany(
      { userId: user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );

    await logAudit({
      userId: user._id,
      eventType: 'PASSWORD_RESET_COMPLETE',
      req
    });

    return sendSuccess(res, 200, {}, 'Password updated and previous sessions revoked. Please sign in.');
  } catch (err) {
    next(err);
  }
}

async function getCurrentUser(req, res, next) {
  try {
    const { user, activeRole, session } = req.auth;
    const [profile, memberships] = await Promise.all([
      UserProfile.findOne({ userId: user._id }),
      InstitutionMembership.find({ userId: user._id }).populate('institutionId', 'name institutionCode')
    ]);

    const csrfToken = generateRandomToken(24);
    session.csrfTokenHash = hashToken(csrfToken);
    await session.save();

    return sendSuccess(res, 200, {
      user: formatUserPayload(user, profile, activeRole, memberships),
      csrfToken
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  registerStudent,
  registerTeacher,
  registerParent,
  registerInstitutionAdmin,
  login,
  switchRole,
  addRoleContext,
  refreshSession,
  logout,
  revokeAllSessions,
  verifyAccount,
  forgotPassword,
  resetPassword,
  getCurrentUser
};
