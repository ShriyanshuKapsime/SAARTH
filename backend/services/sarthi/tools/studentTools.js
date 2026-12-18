const User = require('../../../models/User');
const UserProfile = require('../../../models/UserProfile');
const StudentClassEnrolment = require('../../../models/StudentClassEnrolment');
const EducationalDocument = require('../../../models/EducationalDocument');
const MasterLearningTemplate = require('../../../models/MasterLearningTemplate');
const PersonalizedLessonPlan = require('../../../models/PersonalizedLessonPlan');
const CNVProfile = require('../../../models/CNVProfile');
const { AppError } = require('../../../utils/errors');

function formatGradeDisplay(g) {
  const s = String(g || '').trim();
  if (!s) return null;
  return /^\d+$/.test(s) ? `Class ${s}` : s;
}

const TOOLS = [
  {
    name: 'get_student_learning_summary',
    description: 'Retrieve authenticated student enrolled classes, classmates names, assigned chapters, lesson progress, and next resume point.',
    category: 'category_1',
    allowedRoles: ['student'],
    inputSchema: {},
    requiresConfirmation: false,
    handler: async ({ user }) => {
      const [profile, enrolments] = await Promise.all([
        UserProfile.findOne({ userId: user._id }).select('fullName preferredLanguage studentProfile').lean(),
        StudentClassEnrolment.find({ studentId: user._id, status: 'active' }).populate('classId', 'className section subjects').lean()
      ]);
      const classIds = enrolments.map((e) => e.classId?._id).filter(Boolean);
      const [docs, classmateEnrolments] = classIds.length
        ? await Promise.all([
            EducationalDocument.find({ scope: 'class', publicationStatus: 'published', targetClassIds: { $in: classIds } })
              .select('title educationalMetadata processingStatus')
              .sort({ createdAt: -1 })
              .limit(10)
              .lean(),
            StudentClassEnrolment.find({ classId: { $in: classIds }, status: 'active', studentId: { $ne: user._id } })
              .select('studentId')
              .lean()
          ])
        : [[], []];

      const peerIds = [...new Set(classmateEnrolments.map((e) => String(e.studentId)))];
      const [peerProfiles, peerUsers] = peerIds.length
        ? await Promise.all([
            UserProfile.find({ userId: { $in: peerIds } }).select('userId fullName').lean(),
            User.find({ _id: { $in: peerIds } }).select('email accountStatus').lean()
          ])
        : [[], []];
      const pMap = new Map(peerProfiles.map((p) => [String(p.userId), p]));
      const uMap = new Map(peerUsers.map((u) => [String(u._id), u]));
      const ownNameNorm = profile?.fullName ? String(profile.fullName).trim().toLowerCase() : '';
      const ownEmailNorm = user?.email ? String(user.email).trim().toLowerCase() : '';
      const seenNames = new Set();
      const classmates = [];
      for (const pid of peerIds) {
        if (pid === String(user._id)) continue;
        const pu = uMap.get(pid);
        if (!pu || pu.accountStatus === 'suspended') continue;
        if (ownEmailNorm && pu.email && String(pu.email).trim().toLowerCase() === ownEmailNorm) continue;
        const pp = pMap.get(pid);
        let name = pp?.fullName && String(pp.fullName).trim();
        if (!name && pu.email) {
          name = String(pu.email).split('@')[0].replace(/[._-]+/g, ' ').trim().replace(/\b\w/g, (c) => c.toUpperCase());
        }
        if (!name) continue;
        const norm = name.toLowerCase();
        if ((ownNameNorm && norm === ownNameNorm) || seenNames.has(norm)) continue;
        seenNames.add(norm);
        classmates.push(name);
      }

      const docIds = docs.map((d) => d._id);
      const [templates, plans] = docIds.length
        ? await Promise.all([
            MasterLearningTemplate.find({ documentId: { $in: docIds } }).select('documentId chapters subtopics').lean(),
            PersonalizedLessonPlan.find({ studentId: user._id, documentId: { $in: docIds } }).select('documentId subtopicId quizState').lean()
          ])
        : [[], []];

      const chapters = docs.map((d) => {
        const tpl = templates.find((t) => String(t.documentId) === String(d._id));
        const subs = tpl?.subtopics || [];
        const completed = subs.filter((s) => plans.some((p) => String(p.documentId) === String(d._id) && p.subtopicId === s.subtopicId && p.quizState?.passed)).length;
        return {
          documentId: String(d._id),
          title: tpl?.chapters?.[0]?.title || d.title,
          subject: d.educationalMetadata?.subject || 'General',
          subtopicsTotal: subs.length,
          completedSubtopics: completed
        };
      });

      return {
        verified: true,
        studentName: profile?.fullName || 'Student',
        grade: profile?.studentProfile?.gradeOrCourse || 'Not specified',
        classes: enrolments.map((e) => `${e.classId?.className || ''}${e.classId?.section ? '-' + e.classId.section : ''}`),
        classmates,
        chapters
      };
    }
  },
  {
    name: 'get_student_cnv_profile_summary',
    description: 'Retrieve the student Stage 1 Universal Learning Profile, top cognitive/learning support dimensions, preferred learning style, and accessibility preferences.',
    category: 'category_1',
    allowedRoles: ['student'],
    inputSchema: {},
    requiresConfirmation: false,
    handler: async ({ user }) => {
      const [profile, cnv] = await Promise.all([
        UserProfile.findOne({ userId: user._id }).select('fullName preferredLanguage studentProfile').lean(),
        CNVProfile.findOne({ studentId: user._id })
          .select('assessmentCompletionStatus dimensions studentFriendlySummary accessibilityRequirements languageContext gradeContext')
          .lean()
      ]);
      if (!cnv || cnv.assessmentCompletionStatus !== 'completed') {
        return {
          verified: true,
          completed: false,
          studentName: profile?.fullName || 'Student',
          grade: profile?.studentProfile?.gradeOrCourse || null,
          preferredLanguage: profile?.preferredLanguage || 'en',
          uiActions: []
        };
      }

      const dims = Array.isArray(cnv.dimensions) ? cnv.dimensions : [];
      const sortedByNeed = [...dims]
        .filter((d) => typeof d.learningSupportNeedIndex === 'number')
        .sort((a, b) => b.learningSupportNeedIndex - a.learningSupportNeedIndex);

      const prioritySupports = sortedByNeed.slice(0, 3).map((d) => ({
        name: d.name,
        supportScore: Math.round(d.learningSupportNeedIndex),
        tip: (d.supportRecommendations || [])[0] || ''
      }));
      const strongAreas = [...sortedByNeed].reverse().slice(0, 2).map((d) => ({
        name: d.name,
        supportScore: Math.round(d.learningSupportNeedIndex)
      }));

      return {
        verified: true,
        completed: true,
        studentName: profile?.fullName || 'Student',
        grade: formatGradeDisplay(cnv.gradeContext?.grade || profile?.studentProfile?.gradeOrCourse),
        preferredLanguage: cnv.languageContext?.preferredLanguage || profile?.preferredLanguage || 'en',
        preferredModality: cnv.studentFriendlySummary?.preferredModality || null,
        studyStyleNotes: cnv.studentFriendlySummary?.studyStyleNotes || [],
        accessibilityPreferences: cnv.accessibilityRequirements || [],
        prioritySupports,
        strongAreas
      };
    }
  },
  {
    name: 'inspect_chapter_subtopics',
    description: 'Inspect subtopics inside an accessible published chapter so student can ask about specific topics (e.g., second topic of Electricity).',
    category: 'category_1',
    allowedRoles: ['student', 'teacher'],
    inputSchema: { chapterQuery: 'string?', documentId: 'string?' },
    requiresConfirmation: false,
    handler: async ({ user, activeRole, args }) => {
      let docQuery = { publicationStatus: 'published' };
      if (args.documentId) {
        docQuery = { _id: args.documentId };
      } else if (activeRole === 'student') {
        const enrolments = await StudentClassEnrolment.find({ studentId: user._id, status: 'active' }).select('classId').lean();
        const cIds = enrolments.map((e) => e.classId);
        docQuery = { scope: 'class', publicationStatus: 'published', targetClassIds: { $in: cIds } };
      } else {
        docQuery = { uploadedBy: user._id };
      }

      const docs = await EducationalDocument.find(docQuery).select('title educationalMetadata').sort({ createdAt: -1 }).limit(15).lean();
      const q = String(args.chapterQuery || '').trim().toLowerCase();
      const matchedDoc = q
        ? docs.find((d) => `${d.title} ${d.educationalMetadata?.subject || ''}`.toLowerCase().includes(q)) || docs[0]
        : docs[0];

      if (!matchedDoc) {
        throw new AppError('No matching published chapter found in your accessible classes.', 404, 'CHAPTER_NOT_FOUND');
      }

      const tpl = await MasterLearningTemplate.findOne({ documentId: matchedDoc._id }).select('chapters subtopics').lean();
      return {
        verified: true,
        documentId: String(matchedDoc._id),
        title: tpl?.chapters?.[0]?.title || matchedDoc.title,
        subject: matchedDoc.educationalMetadata?.subject || null,
        subtopics: (tpl?.subtopics || []).map((s, idx) => ({
          index: idx + 1,
          subtopicId: s.subtopicId,
          title: s.title,
          overview: s.overview || ''
        }))
      };
    }
  }
];

module.exports = TOOLS;
