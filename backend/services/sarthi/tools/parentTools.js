const GuardianRelationship = require('../../../models/GuardianRelationship');
const UserProfile = require('../../../models/UserProfile');
const StudentClassEnrolment = require('../../../models/StudentClassEnrolment');
const CNVProfile = require('../../../models/CNVProfile');
const LabSession = require('../../../models/LabSession');
const SkillProgress = require('../../../models/SkillProgress');
const { assertParentCanAccessStudent } = require('../sarthiPermissionService');
const { AppError } = require('../../../utils/errors');

const TOOLS = [
  {
    name: 'get_parent_linked_children',
    description: 'List ONLY approved linked student children for the authenticated parent.',
    category: 'category_1',
    allowedRoles: ['parent'],
    inputSchema: {},
    requiresConfirmation: false,
    handler: async ({ user }) => {
      const rels = await GuardianRelationship.find({ guardianUserId: user._id, status: 'approved' }).lean();
      const stuIds = rels.map((r) => r.studentUserId);
      const profiles = stuIds.length
        ? await UserProfile.find({ userId: { $in: stuIds } }).select('userId fullName studentProfile').lean()
        : [];
      const pMap = new Map(profiles.map((p) => [String(p.userId), p]));
      return {
        verified: true,
        linkedChildren: rels.map((r) => ({
          studentUserId: String(r.studentUserId),
          fullName: pMap.get(String(r.studentUserId))?.fullName || 'Student',
          grade: pMap.get(String(r.studentUserId))?.studentProfile?.gradeOrCourse || null
        }))
      };
    }
  },
  {
    name: 'get_approved_child_progress',
    description: 'Retrieve approved linked child learning indicators, enrolled classes, Digital Lab & Skill Lab summary.',
    category: 'category_1',
    allowedRoles: ['parent'],
    inputSchema: { studentId: 'string?' },
    requiresConfirmation: false,
    handler: async ({ user, args }) => {
      let targetId = args.studentId || null;
      if (!targetId) {
        const firstApproved = await GuardianRelationship.findOne({ guardianUserId: user._id, status: 'approved' }).lean();
        targetId = firstApproved ? String(firstApproved.studentUserId) : null;
      }
      if (!targetId) {
        throw new AppError('No approved child link found for your parent account.', 404, 'NO_APPROVED_CHILD');
      }
      await assertParentCanAccessStudent(user._id, targetId);

      const [profile, enrolments, cnv, labs, skills] = await Promise.all([
        UserProfile.findOne({ userId: targetId }).select('fullName studentProfile').lean(),
        StudentClassEnrolment.find({ studentId: targetId, status: 'active' }).populate('classId', 'className section').lean(),
        CNVProfile.findOne({ studentId: targetId }).select('assessmentCompletionStatus teacherReview studentFriendlySummary').lean(),
        LabSession.find({ studentId: targetId }).select('experimentId currentStage status assessmentState').lean(),
        SkillProgress.find({ studentId: targetId }).select('domain currentLevel solvedProblems completedSimulations').lean()
      ]);

      return {
        verified: true,
        childName: profile?.fullName || 'Student',
        grade: profile?.studentProfile?.gradeOrCourse || null,
        classes: enrolments.map((e) => `${e.classId?.className || ''}${e.classId?.section ? '-' + e.classId.section : ''}`),
        stage1Status: cnv?.assessmentCompletionStatus || 'not_started',
        studyStyleNotes: cnv?.studentFriendlySummary?.studyStyleNotes || [],
        labsCompleted: labs.filter((l) => l.status === 'completed').length,
        skillSummary: skills.map((s) => ({ domain: s.domain, level: s.currentLevel }))
      };
    }
  }
];

module.exports = TOOLS;
