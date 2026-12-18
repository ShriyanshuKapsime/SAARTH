const TeacherClassAssignment = require('../../../models/TeacherClassAssignment');
const StudentClassEnrolment = require('../../../models/StudentClassEnrolment');
const UserProfile = require('../../../models/UserProfile');
const CNVProfile = require('../../../models/CNVProfile');
const PersonalizedLessonPlan = require('../../../models/PersonalizedLessonPlan');
const LabSession = require('../../../models/LabSession');
const SkillProgress = require('../../../models/SkillProgress');
const EducationalDocument = require('../../../models/EducationalDocument');
const MasterLearningTemplate = require('../../../models/MasterLearningTemplate');
const KnowledgeGraphNode = require('../../../models/KnowledgeGraphNode');
const LearningResource = require('../../../models/LearningResource');
const { assignLabToClass } = require('../../lab/labProgressService');
const { assertTeacherCanAccessClass, assertTeacherCanAccessStudent } = require('../sarthiPermissionService');
const { AppError } = require('../../../utils/errors');

const TOOLS = [
  {
    name: 'get_teacher_classes_and_students',
    description: 'Retrieve teacher active assigned classes and enrolled students.',
    category: 'category_1',
    allowedRoles: ['teacher'],
    inputSchema: {},
    requiresConfirmation: false,
    handler: async ({ user }) => {
      const assigns = await TeacherClassAssignment.find({ teacherId: user._id, status: 'active' })
        .populate('classId', 'className section academicYear subjects classCode')
        .lean();
      const classIds = assigns.map((a) => a.classId?._id).filter(Boolean);
      const enrolments = classIds.length
        ? await StudentClassEnrolment.find({ classId: { $in: classIds }, status: 'active' }).lean()
        : [];
      const stuIds = [...new Set(enrolments.map((e) => e.studentId))];
      const profiles = stuIds.length
        ? await UserProfile.find({ userId: { $in: stuIds } }).select('userId fullName studentProfile').lean()
        : [];
      const pMap = new Map(profiles.map((p) => [String(p.userId), p]));

      return {
        verified: true,
        classes: assigns.map((a) => ({
          classId: String(a.classId?._id || ''),
          label: `${a.classId?.className || ''}${a.classId?.section ? '-' + a.classId.section : ''}`,
          subject: a.subject,
          classCode: a.classId?.classCode
        })),
        students: enrolments.map((e) => ({
          studentUserId: String(e.studentId),
          classId: String(e.classId),
          fullName: pMap.get(String(e.studentId))?.fullName || 'Student',
          grade: pMap.get(String(e.studentId))?.studentProfile?.gradeOrCourse || null
        }))
      };
    }
  },
  {
    name: 'get_teacher_class_support_analytics',
    description: 'Analyze class progress using measured quiz scores, lab completion, Stage 1 readiness, and Skill Lab metrics to highlight students who may benefit from extra teacher support.',
    category: 'category_1',
    allowedRoles: ['teacher'],
    inputSchema: { classId: 'string?' },
    requiresConfirmation: false,
    handler: async ({ user, args, screenSnapshot }) => {
      const targetClassId = args.classId || screenSnapshot.applicationState?.teacherPortal?.selectedClassId || null;
      let classIds = [];
      if (targetClassId) {
        await assertTeacherCanAccessClass(user._id, targetClassId);
        classIds = [targetClassId];
      } else {
        const assigns = await TeacherClassAssignment.find({ teacherId: user._id, status: 'active' }).select('classId').lean();
        classIds = assigns.map((a) => a.classId);
      }

      if (!classIds.length) {
        return { verified: true, classCount: 0, studentsNeedingSupport: [], message: 'No active assigned classes found.' };
      }

      const enrolments = await StudentClassEnrolment.find({ classId: { $in: classIds }, status: 'active' }).lean();
      const studentIds = [...new Set(enrolments.map((e) => e.studentId))];
      const [profiles, cnvs, plans, labs, skills] = studentIds.length
        ? await Promise.all([
            UserProfile.find({ userId: { $in: studentIds } }).select('userId fullName').lean(),
            CNVProfile.find({ studentId: { $in: studentIds } }).select('studentId assessmentCompletionStatus').lean(),
            PersonalizedLessonPlan.find({ studentId: { $in: studentIds } }).select('studentId quizState').lean(),
            LabSession.find({ studentId: { $in: studentIds } }).select('studentId assessmentState status').lean(),
            SkillProgress.find({ studentId: { $in: studentIds } }).select('studentId domain solvedProblems completedSimulations').lean()
          ])
        : [[], [], [], [], []];

      const summary = studentIds.map((sid) => {
        const sStr = String(sid);
        const name = profiles.find((p) => String(p.userId) === sStr)?.fullName || 'Student';
        const cnvDone = cnvs.find((c) => String(c.studentId) === sStr)?.assessmentCompletionStatus === 'completed';
        const sPlans = plans.filter((p) => String(p.studentId) === sStr);
        const failedQuizzes = sPlans.filter((p) => p.quizState && p.quizState.attemptsCount > 0 && !p.quizState.passed).length;
        const passedLabs = labs.filter((l) => String(l.studentId) === sStr && l.assessmentState?.passed).length;
        const skillRows = skills.filter((sk) => String(sk.studentId) === sStr);
        const reasons = [];
        if (!cnvDone) reasons.push('Stage 1 profile not completed');
        if (failedQuizzes > 0) reasons.push(`${failedQuizzes} subtopic quiz(zes) pending pass`);
        if (labs.some((l) => String(l.studentId) === sStr && l.status === 'in_progress') && passedLabs === 0) {
          reasons.push('Lab session started without assessment completion');
        }
        return {
          studentUserId: sStr,
          fullName: name,
          stage1Completed: cnvDone,
          passedLabs,
          skillCount: skillRows.length,
          needsAttention: reasons.length > 0,
          criteriaEvidence: reasons
        };
      });

      return {
        verified: true,
        criteriaNote: 'Based strictly on measured Stage 1 status, quiz passes, and Digital Lab completions (non-diagnostic).',
        totalStudents: summary.length,
        studentsNeedingSupport: summary.filter((s) => s.needsAttention),
        allStudents: summary
      };
    }
  },
  {
    name: 'get_authorized_student_profile',
    description: 'Retrieve an assigned student learning profile and review summary (requires active teacher class assignment).',
    category: 'category_1',
    allowedRoles: ['teacher'],
    inputSchema: { studentId: 'string?' },
    requiresConfirmation: false,
    handler: async ({ user, args, screenSnapshot }) => {
      const targetStuId = args.studentId || screenSnapshot.applicationState?.teacherPortal?.selectedStudentId;
      if (!targetStuId) {
        throw new AppError('Specify which student or open a student profile on screen first.', 400, 'STUDENT_ID_REQUIRED');
      }
      await assertTeacherCanAccessStudent(user._id, targetStuId);

      const [profile, cnv, labs] = await Promise.all([
        UserProfile.findOne({ userId: targetStuId }).select('fullName preferredLanguage studentProfile').lean(),
        CNVProfile.findOne({ studentId: targetStuId }).select('assessmentCompletionStatus teacherReview studentFriendlySummary').lean(),
        LabSession.find({ studentId: targetStuId }).select('experimentId currentStage assessmentState status').lean()
      ]);

      return {
        verified: true,
        studentUserId: targetStuId,
        fullName: profile?.fullName || 'Student',
        grade: profile?.studentProfile?.gradeOrCourse || null,
        stage1Status: cnv?.assessmentCompletionStatus || 'not_started',
        teacherReviewStatus: cnv?.teacherReview?.status || 'pending',
        studyStyleNotes: cnv?.studentFriendlySummary?.studyStyleNotes || [],
        labProgress: labs.map((l) => ({ experimentId: l.experimentId, stage: l.currentStage, status: l.status }))
      };
    }
  },
  {
    name: 'inspect_teacher_document_and_kg',
    description: 'Inspect uploaded chapter structure, subtopics, and Knowledge Graph node count for a teacher document.',
    category: 'category_1',
    allowedRoles: ['teacher'],
    inputSchema: { documentId: 'string?', chapterQuery: 'string?' },
    requiresConfirmation: false,
    handler: async ({ user, args, screenSnapshot }) => {
      const docId = args.documentId || screenSnapshot.applicationState?.teacherPortal?.activeDocumentId;
      const docs = docId
        ? await EducationalDocument.find({ _id: docId, uploadedBy: user._id }).lean()
        : await EducationalDocument.find({ uploadedBy: user._id }).sort({ createdAt: -1 }).limit(10).lean();

      const q = String(args.chapterQuery || '').trim().toLowerCase();
      const doc = q ? (docs.find((d) => d.title.toLowerCase().includes(q)) || docs[0]) : docs[0];
      if (!doc) throw new AppError('No uploaded teacher chapter found matching query.', 404, 'DOCUMENT_NOT_FOUND');

      const [tpl, nodeCount] = await Promise.all([
        MasterLearningTemplate.findOne({ documentId: doc._id }).select('chapters subtopics').lean(),
        KnowledgeGraphNode.countDocuments({ primaryDocumentId: doc._id })
      ]);

      return {
        verified: true,
        documentId: String(doc._id),
        title: doc.title,
        processingStatus: doc.processingStatus,
        subtopicsCount: (tpl?.subtopics || []).length,
        subtopics: (tpl?.subtopics || []).map((s) => s.title),
        knowledgeGraphNodesCount: nodeCount
      };
    }
  },
  {
    name: 'assign_digital_lab_to_class',
    description: 'Assign a Physics or Chemistry Digital Lab experiment to one of teacher assigned classes (Category 3: requires confirmation).',
    category: 'category_3',
    allowedRoles: ['teacher'],
    inputSchema: { classId: 'string', experimentId: 'string', instructions: 'string?' },
    requiresConfirmation: true,
    buildConfirmation: async ({ user, args, screenSnapshot }) => {
      const classId = args.classId || screenSnapshot.applicationState?.teacherPortal?.selectedClassId;
      if (!classId || !args.experimentId) {
        throw new AppError('Both classId and experimentId are required to prepare lab assignment.', 400, 'MISSING_ASSIGNMENT_PARAMS');
      }
      await assertTeacherCanAccessClass(user._id, classId);
      return {
        args: { ...args, classId },
        previewTitle: `Assign Digital Lab "${args.experimentId}"`,
        impactSummary: `This will publish Digital Lab "${args.experimentId}" to class ${classId} students.`
      };
    },
    handler: async ({ user, args }) => {
      const assignment = await assignLabToClass({
        teacherId: user._id,
        classId: args.classId,
        experimentId: args.experimentId,
        instructions: args.instructions || ''
      });
      return {
        verified: true,
        summary: `Digital Lab "${args.experimentId}" successfully assigned to class ${args.classId}.`,
        assignmentId: String(assignment._id)
      };
    }
  },
  {
    name: 'publish_class_learning_resource',
    description: 'Create and publish a class learning note, assignment, or practice prompt for an assigned class (Category 3: requires confirmation).',
    category: 'category_3',
    allowedRoles: ['teacher'],
    inputSchema: { classId: 'string', title: 'string', subject: 'string', contentText: 'string' },
    requiresConfirmation: true,
    buildConfirmation: async ({ user, args, screenSnapshot }) => {
      const classId = args.classId || screenSnapshot.applicationState?.teacherPortal?.selectedClassId;
      if (!classId || !args.title || !args.subject) {
        throw new AppError('classId, title, and subject are required to prepare class material.', 400, 'MISSING_RESOURCE_PARAMS');
      }
      await assertTeacherCanAccessClass(user._id, classId);
      return {
        args: { ...args, classId },
        previewTitle: `Publish Class Material: "${args.title}"`,
        impactSummary: `Publishes "${args.title}" (${args.subject}) to all active students in class ${classId}.`
      };
    },
    handler: async ({ user, args }) => {
      const assign = await assertTeacherCanAccessClass(user._id, args.classId);
      const resource = await LearningResource.create({
        institutionId: assign.institutionId,
        classId: args.classId,
        ownerUserId: user._id,
        createdByRole: 'teacher',
        scope: 'class',
        title: String(args.title).slice(0, 180),
        subject: String(args.subject).slice(0, 100),
        contentText: String(args.contentText || args.title).slice(0, 4000),
        status: 'published'
      });
      return {
        verified: true,
        summary: `Published "${resource.title}" cleanly to class students.`,
        resourceId: String(resource._id)
      };
    }
  }
];

module.exports = TOOLS;
