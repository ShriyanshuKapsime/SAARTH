const User = require('../models/User');
const UserProfile = require('../models/UserProfile');
const GuardianRelationship = require('../models/GuardianRelationship');
const { AppError, sendSuccess } = require('../utils/errors');
const { logAudit } = require('../services/auditService');

async function requestGuardianLink(req, res, next) {
  try {
    const { user } = req.auth;
    const { studentIdentifier, relationshipType = 'parent' } = req.body;

    if (!studentIdentifier) {
      throw new AppError('Student email or mobile number is required to request a link.', 400, 'MISSING_STUDENT_IDENTIFIER');
    }

    const trimmed = String(studentIdentifier).trim();
    const isEmail = trimmed.includes('@');
    const query = isEmail
      ? { email: trimmed.toLowerCase(), roles: 'student' }
      : { mobile: trimmed.replace(/[\s-]/g, ''), roles: 'student' };

    const studentUser = await User.findOne(query);
    if (!studentUser) {
      // Do not leak detailed student info; return generic error or pending notice
      throw new AppError('No matching student account was found for that contact.', 404, 'STUDENT_NOT_FOUND');
    }

    if (String(studentUser._id) === String(user._id)) {
      throw new AppError('You cannot link yourself as your own guardian.', 400, 'INVALID_RELATIONSHIP');
    }

    let rel = await GuardianRelationship.findOne({
      guardianUserId: user._id,
      studentUserId: studentUser._id
    });

    if (rel && rel.status === 'approved') {
      throw new AppError('You are already linked to this student.', 409, 'ALREADY_LINKED');
    }

    if (rel) {
      rel.status = 'pending';
      rel.relationshipType = relationshipType === 'guardian' ? 'guardian' : 'parent';
      rel.revokedAt = null;
      rel.revokedBy = null;
      await rel.save();
    } else {
      rel = await GuardianRelationship.create({
        guardianUserId: user._id,
        studentUserId: studentUser._id,
        relationshipType: relationshipType === 'guardian' ? 'guardian' : 'parent',
        status: 'pending',
        verificationMethod: 'guardian_request'
      });
    }

    await logAudit({
      userId: user._id,
      eventType: 'GUARDIAN_LINK_REQUESTED',
      actorRole: req.auth.activeRole,
      req,
      details: { relationshipId: String(rel._id) }
    });

    return sendSuccess(res, 201, {
      relationshipId: String(rel._id),
      status: rel.status
    }, 'Guardian link request sent. Waiting for student or institution verification.');
  } catch (err) {
    next(err);
  }
}

async function listMyGuardianLinks(req, res, next) {
  try {
    const { user, activeRole } = req.auth;
    const filter = activeRole === 'parent'
      ? { guardianUserId: user._id }
      : { studentUserId: user._id };

    const links = await GuardianRelationship.find(filter);
    const otherIds = links.map((l) => (activeRole === 'parent' ? l.studentUserId : l.guardianUserId));
    const profiles = await UserProfile.find({ userId: { $in: otherIds } }).select('userId fullName');
    const nameMap = new Map(profiles.map((p) => [String(p.userId), p.fullName]));

    return sendSuccess(res, 200, {
      links: links.map((l) => {
        const otherId = activeRole === 'parent' ? l.studentUserId : l.guardianUserId;
        return {
          id: String(l._id),
          status: l.status,
          relationshipType: l.relationshipType,
          // Only reveal student fullName to parent once approved
          counterpartName: (activeRole === 'parent' && l.status !== 'approved')
            ? 'Pending Approval'
            : (nameMap.get(String(otherId)) || 'SAARTH User'),
          createdAt: l.createdAt,
          approvedAt: l.approvedAt
        };
      })
    });
  } catch (err) {
    next(err);
  }
}

async function respondToGuardianLink(req, res, next) {
  try {
    const { user, activeRole } = req.auth;
    const { relationshipId } = req.params;
    const { decision } = req.body; // 'approved' | 'rejected'

    if (!['approved', 'rejected'].includes(decision)) {
      throw new AppError('Decision must be approved or rejected.', 400, 'INVALID_DECISION');
    }

    const rel = await GuardianRelationship.findOne({
      _id: relationshipId,
      studentUserId: user._id,
      status: 'pending'
    });

    if (!rel) {
      throw new AppError('Pending guardian request not found.', 404, 'REQUEST_NOT_FOUND');
    }

    rel.status = decision;
    if (decision === 'approved') {
      rel.approvedAt = new Date();
      rel.consentGiven = true;
      rel.consentAt = new Date();

      await UserProfile.findOneAndUpdate(
        { userId: user._id, isMinor: true },
        { $set: { minorConsentStatus: 'approved' } }
      );
    }
    await rel.save();

    await logAudit({
      userId: user._id,
      eventType: decision === 'approved' ? 'GUARDIAN_LINK_APPROVED' : 'GUARDIAN_LINK_REJECTED',
      actorRole: activeRole,
      req,
      details: { relationshipId: String(rel._id) }
    });

    return sendSuccess(res, 200, {
      relationshipId: String(rel._id),
      status: rel.status
    }, `Guardian request ${decision}.`);
  } catch (err) {
    next(err);
  }
}

async function revokeGuardianLink(req, res, next) {
  try {
    const { user, activeRole } = req.auth;
    const { relationshipId } = req.params;

    const rel = await GuardianRelationship.findOne({
      _id: relationshipId,
      $or: [{ studentUserId: user._id }, { guardianUserId: user._id }],
      status: { $in: ['pending', 'approved'] }
    });

    if (!rel) {
      throw new AppError('Active guardian relationship not found.', 404, 'RELATIONSHIP_NOT_FOUND');
    }

    rel.status = 'revoked';
    rel.revokedAt = new Date();
    rel.revokedBy = user._id;
    await rel.save();

    await logAudit({
      userId: user._id,
      eventType: 'GUARDIAN_LINK_REVOKED',
      actorRole: activeRole,
      req,
      details: { relationshipId: String(rel._id) }
    });

    return sendSuccess(res, 200, {
      relationshipId: String(rel._id),
      status: rel.status
    }, 'Guardian access revoked.');
  } catch (err) {
    next(err);
  }
}

module.exports = {
  requestGuardianLink,
  listMyGuardianLinks,
  respondToGuardianLink,
  revokeGuardianLink
};
