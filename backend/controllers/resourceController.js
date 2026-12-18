const fs = require('fs/promises');
const Class = require('../models/Class');
const InstitutionMembership = require('../models/InstitutionMembership');
const TeacherClassAssignment = require('../models/TeacherClassAssignment');
const StudentClassEnrolment = require('../models/StudentClassEnrolment');
const LearningResource = require('../models/LearningResource');
const { AppError, sendSuccess } = require('../utils/errors');
const { logAudit } = require('../services/auditService');
const { processAndSaveResourceFile, getResourceFilePath } = require('../services/resourceFileService');

function validateExternalUrl(url) {
  if (!url) return '';
  const trimmed = String(url).trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new AppError('External link must use http or https.', 400, 'INVALID_URL');
    }
    return parsed.toString();
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('Please provide a valid URL.', 400, 'INVALID_URL');
  }
}

async function publishClassResource(req, res, next) {
  try {
    const { classId } = req.params;
    const { user, activeRole } = req.auth;

    const cls = await Class.findById(classId);
    if (!cls || cls.status !== 'active') {
      throw new AppError('Active class not found.', 404, 'CLASS_NOT_FOUND');
    }

    const [assignment, adminMembership] = await Promise.all([
      TeacherClassAssignment.findOne({ classId: cls._id, teacherId: user._id, status: 'active' }),
      InstitutionMembership.findOne({
        userId: user._id,
        institutionId: cls.institutionId,
        role: 'school_admin',
        status: 'active'
      })
    ]);

    if (!assignment && !adminMembership) {
      throw new AppError(
        'Only teachers assigned to this class or the Institute account can publish class resources.',
        403,
        'CLASS_RESOURCE_FORBIDDEN'
      );
    }

    const {
      title,
      description = '',
      resourceType = 'note',
      subject = assignment?.subject || 'General',
      language = 'en',
      contentText = '',
      externalUrl = ''
    } = req.body;

    if (!title || String(title).trim().length < 2) {
      throw new AppError('Resource title is required.', 400, 'INVALID_RESOURCE_TITLE');
    }

    let attachment = null;
    if (req.file) {
      attachment = await processAndSaveResourceFile(req.file);
    }

    const resource = await LearningResource.create({
      title: String(title).trim(),
      description: String(description || '').trim(),
      resourceType: ['note', 'document', 'link', 'exercise'].includes(resourceType) ? resourceType : 'note',
      subject: String(subject || 'General').trim(),
      language: String(language || 'en').trim(),
      scope: 'class',
      institutionId: cls.institutionId,
      classId: cls._id,
      academicYear: cls.academicYear,
      contentText: String(contentText || '').trim(),
      externalUrl: validateExternalUrl(externalUrl),
      attachment: attachment || undefined,
      status: 'published',
      createdBy: user._id
    });

    await logAudit({
      userId: user._id,
      eventType: 'CLASS_RESOURCE_PUBLISHED',
      actorRole: activeRole,
      req,
      details: { resourceId: String(resource._id), classId: String(cls._id) }
    });

    return sendSuccess(res, 201, { resource }, 'Learning resource published to class.');
  } catch (err) {
    next(err);
  }
}

async function createIndependentResource(req, res, next) {
  try {
    const { user, activeRole } = req.auth;
    if (activeRole !== 'student') {
      throw new AppError('Only learners can add resources to their independent library.', 403, 'FORBIDDEN');
    }

    const {
      title,
      description = '',
      resourceType = 'note',
      subject = 'Self Study',
      language = 'en',
      contentText = '',
      externalUrl = ''
    } = req.body;

    if (!title || String(title).trim().length < 2) {
      throw new AppError('Resource title is required.', 400, 'INVALID_RESOURCE_TITLE');
    }

    let attachment = null;
    if (req.file) {
      attachment = await processAndSaveResourceFile(req.file);
    }

    const resource = await LearningResource.create({
      title: String(title).trim(),
      description: String(description || '').trim(),
      resourceType: ['note', 'document', 'link', 'exercise'].includes(resourceType) ? resourceType : 'note',
      subject: String(subject || 'Self Study').trim(),
      language: String(language || 'en').trim(),
      scope: 'independent',
      ownerUserId: user._id,
      contentText: String(contentText || '').trim(),
      externalUrl: validateExternalUrl(externalUrl),
      attachment: attachment || undefined,
      status: 'published',
      createdBy: user._id
    });

    await logAudit({
      userId: user._id,
      eventType: 'INDEPENDENT_RESOURCE_CREATED',
      actorRole: activeRole,
      req,
      details: { resourceId: String(resource._id) }
    });

    return sendSuccess(res, 201, { resource }, 'Added to your independent learning library.');
  } catch (err) {
    next(err);
  }
}

async function listMyResources(req, res, next) {
  try {
    const { user, activeRole } = req.auth;

    if (activeRole === 'student') {
      const enrolments = await StudentClassEnrolment.find({
        studentId: user._id,
        status: 'active'
      }).select('classId');
      const enrolledClassIds = enrolments.map((e) => e.classId);

      const [classResources, independentLibrary] = await Promise.all([
        enrolledClassIds.length > 0
          ? LearningResource.find({
              scope: 'class',
              classId: { $in: enrolledClassIds },
              status: 'published'
            })
              .populate('classId', 'className section academicYear')
              .sort({ createdAt: -1 })
          : [],
        LearningResource.find({
          scope: 'independent',
          ownerUserId: user._id,
          status: 'published'
        }).sort({ createdAt: -1 })
      ]);

      return sendSuccess(res, 200, { classResources, independentLibrary });
    }

    if (activeRole === 'teacher') {
      const assignments = await TeacherClassAssignment.find({
        teacherId: user._id,
        status: 'active'
      }).select('classId');
      const assignedClassIds = assignments.map((a) => a.classId);

      const classResources = assignedClassIds.length > 0
        ? await LearningResource.find({
            scope: 'class',
            classId: { $in: assignedClassIds },
            status: 'published'
          })
            .populate('classId', 'className section academicYear')
            .sort({ createdAt: -1 })
        : [];

      return sendSuccess(res, 200, { classResources });
    }

    if (activeRole === 'school_admin') {
      const adminMemberships = await InstitutionMembership.find({
        userId: user._id,
        role: 'school_admin',
        status: 'active'
      }).select('institutionId');
      const instIds = adminMemberships.map((m) => m.institutionId);

      const classResources = await LearningResource.find({
        scope: 'class',
        institutionId: { $in: instIds },
        status: 'published'
      })
        .populate('classId', 'className section academicYear')
        .sort({ createdAt: -1 });

      return sendSuccess(res, 200, { classResources });
    }

    return sendSuccess(res, 200, { classResources: [] });
  } catch (err) {
    next(err);
  }
}

async function downloadResourceAttachment(req, res, next) {
  try {
    const { resourceId } = req.params;
    const { user, activeRole } = req.auth;

    const resource = await LearningResource.findById(resourceId);
    if (!resource || resource.status !== 'published' || !resource.attachment?.filename) {
      throw new AppError('Resource attachment not found.', 404, 'ATTACHMENT_NOT_FOUND');
    }

    let authorized = false;
    if (resource.scope === 'independent') {
      authorized = String(resource.ownerUserId) === String(user._id);
    } else if (resource.scope === 'class') {
      const [enrolled, assigned, admin] = await Promise.all([
        StudentClassEnrolment.findOne({ classId: resource.classId, studentId: user._id, status: 'active' }),
        TeacherClassAssignment.findOne({ classId: resource.classId, teacherId: user._id, status: 'active' }),
        InstitutionMembership.findOne({
          userId: user._id,
          institutionId: resource.institutionId,
          role: 'school_admin',
          status: 'active'
        })
      ]);
      authorized = Boolean(enrolled || assigned || admin);
    }

    if (!authorized) {
      throw new AppError('You do not have permission to access this learning resource.', 403, 'FORBIDDEN');
    }

    const fullPath = getResourceFilePath(resource.attachment.filename);
    if (!fullPath) {
      throw new AppError('Invalid attachment reference.', 400, 'INVALID_ATTACHMENT');
    }
    try {
      await fs.access(fullPath);
    } catch {
      throw new AppError('Attachment file is missing from storage.', 404, 'FILE_MISSING');
    }

    res.setHeader('Content-Type', resource.attachment.mimeType || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${resource.attachment.originalName || resource.attachment.filename}"`);
    return res.sendFile(fullPath);
  } catch (err) {
    next(err);
  }
}

async function archiveResource(req, res, next) {
  try {
    const { resourceId } = req.params;
    const { user, activeRole } = req.auth;

    const resource = await LearningResource.findById(resourceId);
    if (!resource) throw new AppError('Resource not found.', 404, 'RESOURCE_NOT_FOUND');

    const isCreator = String(resource.createdBy) === String(user._id);
    const isAdmin = resource.institutionId
      ? await InstitutionMembership.findOne({
          userId: user._id,
          institutionId: resource.institutionId,
          role: 'school_admin',
          status: 'active'
        })
      : null;

    if (!isCreator && !isAdmin) {
      throw new AppError('You do not have permission to archive this resource.', 403, 'FORBIDDEN');
    }

    resource.status = 'archived';
    await resource.save();
    return sendSuccess(res, 200, {}, 'Resource archived.');
  } catch (err) {
    next(err);
  }
}

module.exports = {
  publishClassResource,
  createIndependentResource,
  listMyResources,
  downloadResourceAttachment,
  archiveResource
};
