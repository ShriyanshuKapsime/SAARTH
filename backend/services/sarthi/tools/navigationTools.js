const StudentClassEnrolment = require('../../../models/StudentClassEnrolment');
const EducationalDocument = require('../../../models/EducationalDocument');
const MasterLearningTemplate = require('../../../models/MasterLearningTemplate');
const PersonalizedLessonPlan = require('../../../models/PersonalizedLessonPlan');
const { validateAndBuildUiAction } = require('../sarthiUIActionService');
const { AppError } = require('../../../utils/errors');

const SECTION_FRIENDLY_NAMES = {
  overview: 'Continue Learning',
  labs: 'Digital Laboratory',
  skills: 'Skill Lab',
  tutor: 'AI Tutor',
  classes: 'Classes & Resources',
  'my-learning': 'Personal Library',
  progress: 'Stage 1 Assessment & Learning Profile',
  settings: 'Profile Settings',
  students: 'Student Directory',
  resources: 'Class Resources & PDF Pipeline',
  activities: 'Assignments & Labs',
  teachers: 'Teacher Management',
  'parents-resources': 'Parents & Resources',
  children: 'Linked Children',
  linking: 'Guardian Linking'
};

const TOOLS = [
  {
    name: 'navigate_portal_section',
    description: 'Switch immediately to a section/tab inside the current portal (e.g. teacher: classes, students, resources [for chapter PDF upload & materials], activities, settings; student: overview [Continue Learning], labs [Digital Lab], skills [Skill Lab], tutor [AI Tutor], classes [Classes & Resources / Learning Resources / Class Materials], my-learning [Personal Library], progress [Stage 1 Assessment], settings; school_admin: overview, classes, teachers, students, parents-resources, settings; parent: children, progress, linking, settings). Optional scrollToId can scroll directly to teacher-pdf-pipeline.',
    category: 'category_2',
    allowedRoles: ['student', 'teacher', 'school_admin', 'parent'],
    inputSchema: { section: 'string', scrollToId: 'string?' },
    requiresConfirmation: false,
    handler: async ({ args, activeRole, screenSnapshot }) => {
      const uiAction = validateAndBuildUiAction({
        action: { actionType: 'navigate_section', section: args.section, scrollToId: args.scrollToId || null },
        activeRole,
        screenSnapshot
      });
      const friendly = SECTION_FRIENDLY_NAMES[args.section] || args.section;
      return {
        verified: true,
        navigatedSection: args.section,
        friendlySection: friendly,
        scrollToId: uiAction.scrollToId || null,
        uiActions: [uiAction]
      };
    }
  },
  {
    name: 'interact_with_screen_control',
    description: 'Click, select an option, fill a non-sensitive input, toggle, or scroll to a visible UI element on the active screen.',
    category: 'category_2',
    allowedRoles: ['student', 'teacher', 'school_admin', 'parent'],
    inputSchema: { actionType: 'click_element|select_option|fill_input|scroll_to|toggle_panel', sarthiId: 'string?', label: 'string?', value: 'string?' },
    requiresConfirmation: false,
    handler: async ({ args, activeRole, screenSnapshot, confirmed = false }) => {
      const built = validateAndBuildUiAction({
        action: { ...args, confirmed },
        activeRole,
        screenSnapshot
      });
      if (built?.requiresConfirmation) {
        return built;
      }
      return {
        verified: true,
        interactedLabel: String(built?.label || args.label || 'control').replace(/[→←▶✓]/g, '').trim(),
        uiActions: [built]
      };
    }
  },
  {
    name: 'open_student_chapter',
    description: 'Compound action: Open a chapter by topic, ordinal number (1st/2nd), or ongoing/current status — and optionally jump straight into the ongoing or specific subtopic in one step.',
    category: 'category_2',
    allowedRoles: ['student'],
    inputSchema: {
      chapterQuery: 'string?',
      chapterIndex: 'number?',
      ongoing: 'boolean?',
      openOngoingSubtopic: 'boolean?',
      subtopicIndex: 'number?',
      subtopicQuery: 'string?'
    },
    requiresConfirmation: false,
    handler: async ({ user, args, activeRole, screenSnapshot }) => {
      const enrolments = await StudentClassEnrolment.find({ studentId: user._id, status: 'active' }).select('classId').lean();
      const classIds = enrolments.map((e) => e.classId);
      const docs = await EducationalDocument.find({
        $or: [
          { scope: 'class', publicationStatus: 'published', targetClassIds: { $in: classIds } },
          { uploadedBy: user._id }
        ]
      })
        .select('title educationalMetadata')
        .sort({ createdAt: -1 })
        .limit(20)
        .lean();

      if (!docs.length) {
        throw new AppError('No chapters are currently available in your classes or personal library.', 404, 'CHAPTER_NOT_FOUND');
      }

      const docIds = docs.map((d) => d._id);
      const [templates, plans] = await Promise.all([
        MasterLearningTemplate.find({ documentId: { $in: docIds } }).select('documentId chapters subtopics').lean(),
        PersonalizedLessonPlan.find({ studentId: user._id, documentId: { $in: docIds } }).select('documentId subtopicId lessonStatus quizState').lean()
      ]);

      // Build chapter progress metadata matching Continue Learning ordering
      const enriched = docs.map((d) => {
        const tpl = templates.find((t) => String(t.documentId) === String(d._id));
        const subs = tpl?.subtopics || [];
        const docPlans = plans.filter((p) => String(p.documentId) === String(d._id));
        const completedCount = subs.filter((s) => docPlans.some((p) => p.subtopicId === s.subtopicId && p.quizState?.passed)).length;
        const inProgressCount = docPlans.filter((p) => !p.quizState?.passed && ['in_progress', 'quiz_ready', 'remediation_needed'].includes(p.lessonStatus)).length;
        return {
          doc: d,
          title: tpl?.chapters?.[0]?.title || d.title,
          subject: d.educationalMetadata?.subject || 'General',
          subtopics: subs,
          docPlans,
          completedCount,
          inProgressCount,
          totalSubtopics: subs.length
        };
      });

      const q = String(args.chapterQuery || '').trim().toLowerCase();
      let picked = null;
      if (args.chapterIndex && Number(args.chapterIndex) >= 1 && Number(args.chapterIndex) <= enriched.length) {
        picked = enriched[Number(args.chapterIndex) - 1];
      } else if (q) {
        picked = enriched.find((c) => `${c.title} ${c.doc.title} ${c.subject}`.toLowerCase().includes(q));
      }
      if (!picked && args.ongoing) {
        picked = enriched.find((c) => c.totalSubtopics > 0 && c.completedCount < c.totalSubtopics && (c.completedCount > 0 || c.inProgressCount > 0))
          || enriched.find((c) => c.totalSubtopics > 0 && c.completedCount < c.totalSubtopics)
          || enriched[0];
      }
      if (!picked) picked = enriched[0];

      // Resolve subtopic if user requested ongoing subtopic, ordinal subtopic, or named subtopic
      let chosenSubtopic = null;
      const subs = picked.subtopics || [];
      if (subs.length > 0 && (args.openOngoingSubtopic || args.ongoing || args.subtopicIndex || args.subtopicQuery)) {
        if (args.subtopicIndex && Number(args.subtopicIndex) >= 1 && Number(args.subtopicIndex) <= subs.length) {
          chosenSubtopic = subs[Number(args.subtopicIndex) - 1];
        } else if (args.subtopicQuery) {
          const sq = String(args.subtopicQuery).trim().toLowerCase();
          chosenSubtopic = subs.find((s) => `${s.title} ${s.overview || ''}`.toLowerCase().includes(sq)) || null;
        }
        if (!chosenSubtopic && (args.openOngoingSubtopic || args.ongoing)) {
          chosenSubtopic = subs.find((s) => {
            const p = picked.docPlans.find((pl) => pl.subtopicId === s.subtopicId);
            return p && !p.quizState?.passed && ['in_progress', 'quiz_ready', 'remediation_needed'].includes(p.lessonStatus);
          }) || subs.find((s) => {
            const p = picked.docPlans.find((pl) => pl.subtopicId === s.subtopicId);
            return !p || !p.quizState?.passed;
          }) || subs[0];
        }
      }

      const uiAction = validateAndBuildUiAction({
        action: {
          actionType: 'open_chapter',
          documentId: String(picked.doc._id),
          title: picked.title,
          subtopicId: chosenSubtopic?.subtopicId || null,
          subtopicTitle: chosenSubtopic?.title || null
        },
        activeRole,
        screenSnapshot
      });

      return {
        verified: true,
        documentId: String(picked.doc._id),
        chapterTitle: picked.title,
        subject: picked.subject,
        completedSubtopics: picked.completedCount,
        totalSubtopics: picked.totalSubtopics,
        subtopicId: chosenSubtopic?.subtopicId || null,
        subtopicTitle: chosenSubtopic?.title || null,
        uiActions: [uiAction]
      };
    }
  },
  {
    name: 'route_subject_doubt_to_tutor',
    description: 'For academic/subject questions or conceptual doubts (Physics, Chemistry, Math, Coding, etc.), switch to the Personal AI Tutor tab, enter the question, and press Send automatically.',
    category: 'category_2',
    allowedRoles: ['student'],
    inputSchema: { question: 'string' },
    requiresConfirmation: false,
    handler: async ({ args, activeRole, screenSnapshot }) => {
      const uiAction = validateAndBuildUiAction({
        action: { actionType: 'route_to_ai_tutor', question: args.question },
        activeRole,
        screenSnapshot
      });
      return {
        verified: true,
        routedQuestion: uiAction.question,
        uiActions: [uiAction]
      };
    }
  }
];

module.exports = TOOLS;
