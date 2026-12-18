const crypto = require('crypto');
const mongoose = require('mongoose');
const SkillProgress = require('../../models/SkillProgress');
const SkillCodeProject = require('../../models/SkillCodeProject');
const SkillFinanceSnapshot = require('../../models/SkillFinanceSnapshot');
const TeacherClassAssignment = require('../../models/TeacherClassAssignment');
const StudentClassEnrolment = require('../../models/StudentClassEnrolment');
const UserProfile = require('../../models/UserProfile');
const TutorLearningEvent = require('../../models/TutorLearningEvent');
const { AppError } = require('../../utils/errors');
const { resolveStudentAcademicContext } = require('../tutor/tutorRetrievalService');
const { interpretCnvProfileForTutor } = require('../tutor/tutorPersonalizationService');
const {
  CODING_PATHS,
  FUTURE_CODING_PATHS,
  CODING_EXERCISES,
  CODING_PROJECTS,
  DEV_SETUP_MODULE,
  FINANCE_MODULES,
  EDUCATIONAL_MUTUAL_FUNDS,
  SYNTHETIC_MARKET_SCENARIOS,
  getCodingPathById,
  getCodingExerciseById,
  getCodingProjectSpecById,
  getFinanceModuleById
} = require('./skillCatalogDefinitions');
const { getExecutionCapabilities, sanitizeRelativePath } = require('./skillCodeExecutionService');

function makeSkillId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

/**
 * Translates SAARTH 12-CNV profile into Skill Lab UI & scaffolding settings
 * without altering academic standards or exposing raw CNV numeric scores.
 */
function buildCnvSkillAdaptations(cnvProfile) {
  const cnv = interpretCnvProfileForTutor(cnvProfile);
  const supportSet = new Set(cnv.activeSupports.map((s) => s.dimensionKey));
  const accSet = new Set(cnv.accessibilityPreferences || []);

  const flags = {
    stepBreakdown: supportSet.has('workingMemory') || supportSet.has('executiveFunction'),
    vocabularyHelper: supportSet.has('languageComprehension'),
    readableCards: supportSet.has('readingAndDecoding') || accSet.has('preferred_larger_text_during_tasks'),
    calculationBreakdown: supportSet.has('numericalProcessing'),
    taskChecklist: supportSet.has('executiveFunction'),
    focusedCalmWorkspace: supportSet.has('attentionRegulation'),
    visualFlowAndCharts: supportSet.has('visualSpatialProcessing'),
    untimedPractice: true, // Never speed-penalize in Skill Lab
    voiceGlossaryReady: supportSet.has('phonologicalProcessing') || accSet.has('benefited_from_audio_narration'),
    structuredRationalePrompt: supportSet.has('writtenExpression'),
    highContrastDefault: accSet.has('preferred_high_contrast_during_tasks')
  };

  const studyGuidance = [];
  if (flags.stepBreakdown) studyGuidance.push('Multi-step tasks are chunked cleanly with expandable step checklists.');
  if (flags.calculationBreakdown) studyGuidance.push('Financial formulas display explicit intermediate steps alongside charts.');
  if (flags.focusedCalmWorkspace) studyGuidance.push('Distraction-free single-workspace focus mode is enabled.');
  if (flags.voiceGlossaryReady) studyGuidance.push('Technical & financial terms include instant Sarvam voice explanations.');

  return {
    assessmentCompleted: cnv.available,
    preferredLanguage: cnv.languageContext?.preferredLanguage || 'en',
    flags,
    studyGuidance
  };
}

async function ensureProgressDoc(studentUserId, domain, institutionId = null) {
  let doc = await SkillProgress.findOne({ studentId: studentUserId, domain });
  if (!doc) {
    doc = await SkillProgress.create({
      studentId: studentUserId,
      institutionId: institutionId || null,
      domain,
      currentLevel: 'beginner',
      enrolledTracks: []
    });
  }
  return doc;
}

function recomputeProgressionLevel(progressDoc) {
  if (progressDoc.domain === 'coding') {
    const solvedCount = (progressDoc.solvedProblems || []).length;
    const lessonCount = (progressDoc.completedLessons || []).length;
    const projCount = (progressDoc.completedProjects || []).length;
    const evidenceUnits = solvedCount + projCount * 2;
    if (evidenceUnits >= 5 && (projCount >= 1 || solvedCount >= 4)) {
      progressDoc.currentLevel = 'advanced';
    } else if (evidenceUnits >= 2 || (solvedCount >= 1 && lessonCount >= 1)) {
      progressDoc.currentLevel = 'intermediate';
    } else {
      progressDoc.currentLevel = 'beginner';
    }
    return progressDoc.currentLevel;
  }

  // Finance progression based on decision evaluations + rationales + simulations
  const simCount = (progressDoc.completedSimulations || []).filter((s) => (s.decisionScorePct ?? 60) >= 60).length;
  const lessonCount = (progressDoc.completedLessons || []).length;
  if (simCount >= 4 && lessonCount >= 4) {
    progressDoc.currentLevel = 'advanced';
  } else if (simCount >= 2 || (simCount >= 1 && lessonCount >= 2)) {
    progressDoc.currentLevel = 'intermediate';
  } else {
    progressDoc.currentLevel = 'beginner';
  }
  return progressDoc.currentLevel;
}

function addCompetency(progressDoc, code, label, level = 'beginner') {
  if (!progressDoc.demonstratedCompetencies.some((c) => c.code === code)) {
    progressDoc.demonstratedCompetencies.push({ code, label, level, demonstratedAt: new Date() });
  }
}

async function getSkillLabHome(studentUserId) {
  const ctx = await resolveStudentAcademicContext(studentUserId);
  const [codingProg, financeProg, projects, finSnapshots] = await Promise.all([
    ensureProgressDoc(studentUserId, 'coding', ctx.institutionId),
    ensureProgressDoc(studentUserId, 'finance', ctx.institutionId),
    SkillCodeProject.find({ studentId: studentUserId }).sort({ updatedAt: -1 }).limit(12).lean(),
    SkillFinanceSnapshot.find({ studentId: studentUserId }).sort({ createdAt: -1 }).limit(10).lean()
  ]);

  const levelOrder = { beginner: 0, intermediate: 1, advanced: 2 };
  const codingCurRank = levelOrder[codingProg.currentLevel] || 0;
  const financeCurRank = levelOrder[financeProg.currentLevel] || 0;

  const codingSolvedIds = new Set((codingProg.solvedProblems || []).map((s) => s.exerciseId));
  const recommendedCodingPath = CODING_PATHS.find((p) =>
    p.modules.some((m) => m.lessons.some((l) => !codingSolvedIds.has(l.exerciseId)))
  ) || CODING_PATHS[0];

  const completedFinLessonIds = new Set((financeProg.completedLessons || []).map((l) => l.lessonId));
  const recommendedFinModule = FINANCE_MODULES.find((m) => !completedFinLessonIds.has(m.moduleId)) || FINANCE_MODULES[0];

  return {
    student: {
      fullName: ctx.fullName,
      gradeOrLevel: ctx.gradeOrLevel,
      numericGrade: ctx.numericGrade,
      preferredLanguage: ctx.preferredLanguage
    },
    cnvAdaptations: buildCnvSkillAdaptations(ctx.cnvProfile),
    executionCapabilities: getExecutionCapabilities(),
    domains: {
      coding: {
        domain: 'coding',
        title: 'Coding Studio',
        tagline: 'Learn programming, edit multi-file projects in an IDE, compile/run in an isolated sandbox, and build real software.',
        currentLevel: codingProg.currentLevel,
        solvedProblemsCount: codingProg.solvedProblems.length,
        completedLessonsCount: codingProg.completedLessons.length,
        completedProjectsCount: codingProg.completedProjects.length,
        demonstratedCompetencies: codingProg.demonstratedCompetencies,
        devSetupChecklist: codingProg.devSetupChecklist || [],
        recommendedNext: {
          pathId: recommendedCodingPath.pathId,
          title: recommendedCodingPath.title,
          reason: codingSolvedIds.size === 0 ? 'Start with Programming Fundamentals & live code execution.' : 'Continue solving exercises to unlock higher levels.'
        },
        paths: CODING_PATHS.map((p) => ({
          pathId: p.pathId,
          title: p.title,
          level: p.level,
          language: p.language,
          summary: p.summary,
          unlocked: (levelOrder[p.level] || 0) <= codingCurRank + 0, // beginner paths always unlocked; intermediate+ unlocked by mastery
          lessonCount: p.modules.reduce((s, m) => s + m.lessons.length, 0),
          completedCount: p.modules.reduce((s, m) => s + m.lessons.filter((l) => codingSolvedIds.has(l.exerciseId)).length, 0)
        })),
        futurePaths: FUTURE_CODING_PATHS,
        projectsCatalog: CODING_PROJECTS.map((pr) => ({
          ...pr,
          unlocked: (levelOrder[pr.level] || 0) <= codingCurRank,
          completed: codingProg.completedProjects.some((c) => c.projectSpecId === pr.projectSpecId)
        })),
        savedProjects: projects.map((p) => ({
          projectId: p.projectId,
          title: p.title,
          language: p.language,
          pathId: p.pathId,
          lessonId: p.lessonId,
          exerciseId: p.exerciseId,
          filesCount: (p.files || []).length,
          lastRunSummary: p.lastRunSummary,
          updatedAt: p.updatedAt
        }))
      },
      finance: {
        domain: 'finance',
        title: 'Finance Studio',
        tagline: 'Experiment with deterministic INR SIPs, banking inflation math, mutual fund comparisons, ₹1,00,000 portfolios, and budgeting scenarios.',
        currentLevel: financeProg.currentLevel,
        completedLessonsCount: financeProg.completedLessons.length,
        completedSimulationsCount: financeProg.completedSimulations.length,
        demonstratedCompetencies: financeProg.demonstratedCompetencies,
        recommendedNext: {
          moduleId: recommendedFinModule.moduleId,
          title: recommendedFinModule.title,
          reason: completedFinLessonIds.size === 0 ? 'Begin with Understanding Money & the Monthly Budget Challenge.' : 'Continue practicing simulations and financial decision reasoning.'
        },
        modules: FINANCE_MODULES.map((m) => ({
          ...m,
          unlocked: (levelOrder[m.level] || 0) <= financeCurRank || m.level === 'beginner',
          completed: completedFinLessonIds.has(m.moduleId)
        })),
        educationalMutualFunds: EDUCATIONAL_MUTUAL_FUNDS,
        syntheticMarketScenarios: Object.values(SYNTHETIC_MARKET_SCENARIOS),
        recentSnapshots: finSnapshots
      }
    },
    devSetupModule: DEV_SETUP_MODULE
  };
}

async function getCodingPathDetail(studentUserId, pathId) {
  const pathDef = getCodingPathById(pathId);
  if (!pathDef) throw new AppError('Coding learning path not found.', 404, 'PATH_NOT_FOUND');

  const ctx = await resolveStudentAcademicContext(studentUserId);
  const progress = await ensureProgressDoc(studentUserId, 'coding', ctx.institutionId);
  const levelOrder = { beginner: 0, intermediate: 1, advanced: 2 };
  const unlocked = (levelOrder[pathDef.level] || 0) <= (levelOrder[progress.currentLevel] || 0);

  const enrichedModules = pathDef.modules.map((m) => ({
    ...m,
    lessons: m.lessons.map((l) => ({
      ...l,
      exercise: getCodingExerciseById(l.exerciseId),
      completed: progress.completedLessons.some((c) => c.lessonId === l.lessonId),
      exerciseSolved: progress.solvedProblems.some((s) => s.exerciseId === l.exerciseId)
    }))
  }));

  return {
    path: { ...pathDef, modules: enrichedModules },
    unlocked,
    currentLevel: progress.currentLevel,
    requiredLevel: pathDef.level
  };
}

async function submitInteractiveActivity({ studentUserId, domain, pathId, moduleId, lessonId, activityId, answer }) {
  if (!['coding', 'finance'].includes(domain)) {
    throw new AppError('Domain must be coding or finance.', 400, 'INVALID_DOMAIN');
  }
  const progress = await ensureProgressDoc(studentUserId, domain);

  let activitySpec = null;
  if (domain === 'coding') {
    const p = getCodingPathById(pathId);
    for (const m of p?.modules || []) {
      for (const l of m.lessons || []) {
        const hit = (l.interactiveActivities || []).find((a) => a.activityId === activityId);
        if (hit) activitySpec = hit;
      }
    }
  } else {
    const mod = getFinanceModuleById(moduleId || lessonId);
    if (mod?.conceptCheck?.activityId === activityId) {
      activitySpec = mod.conceptCheck;
    }
  }

  if (!activitySpec) {
    throw new AppError('Interactive activity not found.', 404, 'ACTIVITY_NOT_FOUND');
  }

  const submitted = String(answer || '').trim();
  const passed = submitted.toLowerCase() === String(activitySpec.correctAnswer).trim().toLowerCase();

  progress.activityAttempts.push({
    activityId,
    pathId: pathId || moduleId || domain,
    activityType: activitySpec.type || 'concept_check',
    passed,
    scorePct: passed ? 100 : 0,
    evidenceSummary: submitted.slice(0, 120),
    attemptedAt: new Date()
  });

  if (passed && lessonId && !progress.completedLessons.some((l) => l.lessonId === lessonId)) {
    progress.completedLessons.push({
      pathId: pathId || domain,
      moduleId: moduleId || lessonId,
      lessonId,
      verificationType: 'interactive_activity',
      scorePct: 100,
      completedAt: new Date()
    });
    if (domain === 'finance') {
      addCompetency(progress, `fin_${lessonId}`, `Understood ${lessonId}`, 'beginner');
    }
  }

  recomputeProgressionLevel(progress);
  await progress.save();

  return {
    passed,
    feedback: passed ? `Correct! ${activitySpec.explanation}` : `Review: ${activitySpec.explanation}`,
    currentLevel: progress.currentLevel,
    progress
  };
}

async function toggleDevSetupItem({ studentUserId, stepId }) {
  const allSteps = new Set([
    ...DEV_SETUP_MODULE.osGuides.windows.map((s) => s.stepId),
    ...DEV_SETUP_MODULE.osGuides.macos.map((s) => s.stepId),
    ...DEV_SETUP_MODULE.osGuides.linux.map((s) => s.stepId)
  ]);
  if (!allSteps.has(stepId)) {
    throw new AppError('Invalid developer workspace step.', 400, 'INVALID_STEP_ID');
  }
  const progress = await ensureProgressDoc(studentUserId, 'coding');
  const set = new Set(progress.devSetupChecklist || []);
  if (set.has(stepId)) set.delete(stepId);
  else set.add(stepId);
  progress.devSetupChecklist = [...set];
  if (progress.devSetupChecklist.length >= 3) {
    addCompetency(progress, 'dev_workspace_setup', 'Understands IDE, PATH & Git workflow', 'beginner');
  }
  await progress.save();
  return { devSetupChecklist: progress.devSetupChecklist };
}

// ---------------- CODING PROJECT WORKSPACES (OWNERSHIP ENFORCED) ----------------

async function createCodeProject({ studentUserId, title, language, files = [], pathId = null, lessonId = null, exerciseId = null, projectSpecId = null, forkedFromProjectId = null }) {
  const ctx = await resolveStudentAcademicContext(studentUserId);
  const spec = getCodingProjectSpecById(projectSpecId);
  const ex = getCodingExerciseById(exerciseId);

  const lang = String(language || spec?.language || ex?.language || 'python').toLowerCase();
  const initialFiles = files.length
    ? files.map((f, idx) => ({ path: sanitizeRelativePath(f.path), content: String(f.content ?? ''), isEntry: idx === 0 || Boolean(f.isEntry) }))
    : (spec?.starterFiles || ex?.starterFiles || [{ path: 'main.py', content: '# Start coding in SAARTH Coding Studio\nprint("Hello SAARTH")\n', isEntry: true }]);

  const proj = await SkillCodeProject.create({
    projectId: makeSkillId('proj'),
    studentId: studentUserId,
    institutionId: ctx.institutionId || null,
    title: String(title || spec?.title || ex?.title || 'Untitled Coding Project').trim().slice(0, 140),
    description: spec?.objective || ex?.prompt || '',
    language: ['python', 'c', 'cpp', 'java', 'javascript', 'web'].includes(lang) ? lang : 'python',
    pathId,
    lessonId,
    exerciseId,
    projectSpecId,
    files: initialFiles,
    forkedFromProjectId
  });
  return proj.toObject();
}

async function getOwnedCodeProject(studentUserId, projectId) {
  const proj = await SkillCodeProject.findOne({ projectId });
  if (!proj) throw new AppError('Coding project not found.', 404, 'PROJECT_NOT_FOUND');
  if (String(proj.studentId) !== String(studentUserId)) {
    throw new AppError('Access denied: coding workspace belongs to another student.', 403, 'SKILL_PROJECT_FORBIDDEN');
  }
  return proj;
}

async function updateCodeProject({ studentUserId, projectId, updates = {} }) {
  const proj = await getOwnedCodeProject(studentUserId, projectId);
  if (updates.title) proj.title = String(updates.title).trim().slice(0, 140);
  if (updates.lastStdin !== undefined) proj.lastStdin = String(updates.lastStdin).slice(0, 8192);
  if (Array.isArray(updates.files) && updates.files.length > 0) {
    if (updates.files.length > 12) throw new AppError('Maximum 12 files per project.', 400, 'TOO_MANY_FILES');
    proj.files = updates.files.map((f, idx) => ({
      path: sanitizeRelativePath(f.path),
      content: String(f.content ?? '').slice(0, 65536),
      isEntry: Boolean(f.isEntry) || idx === 0
    }));
  }
  await proj.save();
  return proj.toObject();
}

async function deleteCodeProject({ studentUserId, projectId }) {
  const proj = await getOwnedCodeProject(studentUserId, projectId);
  await SkillCodeProject.deleteOne({ _id: proj._id });
  return { deleted: true, projectId };
}

async function recordCodingExerciseResult({ studentUserId, exercise, evalResult, projectId = null }) {
  const progress = await ensureProgressDoc(studentUserId, 'coding');
  if (evalResult.allPassed) {
    if (!progress.solvedProblems.some((s) => s.exerciseId === exercise.exerciseId)) {
      progress.solvedProblems.push({
        exerciseId: exercise.exerciseId,
        pathId: exercise.pathId,
        language: exercise.language,
        passedCases: evalResult.passedCount,
        totalCases: evalResult.totalCount,
        solvedAt: new Date()
      });
    }
    const pathDef = getCodingPathById(exercise.pathId);
    for (const m of pathDef?.modules || []) {
      for (const l of m.lessons || []) {
        if (l.exerciseId === exercise.exerciseId && !progress.completedLessons.some((c) => c.lessonId === l.lessonId)) {
          progress.completedLessons.push({
            pathId: exercise.pathId,
            moduleId: m.moduleId,
            lessonId: l.lessonId,
            verificationType: 'sandbox_test_cases',
            scorePct: 100,
            completedAt: new Date()
          });
        }
      }
    }
    addCompetency(progress, `code_${exercise.exerciseId}`, `Solved: ${exercise.title}`, pathDef?.level || 'beginner');
  } else {
    progress.activityAttempts.push({
      activityId: exercise.exerciseId,
      pathId: exercise.pathId,
      activityType: 'coding_exercise',
      passed: false,
      scorePct: evalResult.scorePct,
      evidenceSummary: `${evalResult.passedCount}/${evalResult.totalCount} test cases passed`,
      attemptedAt: new Date()
    });
  }

  recomputeProgressionLevel(progress);
  await progress.save();

  await TutorLearningEvent.create({
    studentId: studentUserId,
    institutionId: progress.institutionId || null,
    conversationId: `skill_${projectId || exercise.exerciseId}`,
    conceptIds: [exercise.exerciseId],
    eventType: 'comprehension_check_response',
    adaptationStrategy: `coding_studio_${exercise.language}`,
    detectedDifficulty: !evalResult.allPassed,
    comprehensionOutcome: evalResult.allPassed ? 'understood' : 'needs_review',
    scopeLevel: 'level_1_current',
    metadata: { summary: `Coding Exercise (${exercise.title}): ${evalResult.passedCount}/${evalResult.totalCount} cases passed` }
  }).catch(() => {});

  return { currentLevel: progress.currentLevel, progress };
}

async function submitCodingProject({ studentUserId, projectSpecId, projectId, verificationNote = '' }) {
  const spec = getCodingProjectSpecById(projectSpecId);
  if (!spec) throw new AppError('Coding project specification not found.', 404, 'PROJECT_SPEC_NOT_FOUND');
  const workspace = await getOwnedCodeProject(studentUserId, projectId);
  if (!workspace.files || workspace.files.length === 0) {
    throw new AppError('Add source files before submitting project.', 400, 'EMPTY_PROJECT');
  }
  const hasMeaningfulCode = workspace.files.some((f) => String(f.content || '').trim().length >= 30);
  if (!hasMeaningfulCode) {
    throw new AppError('Write meaningful application code across your project files before submitting.', 400, 'PROJECT_INCOMPLETE');
  }

  const progress = await ensureProgressDoc(studentUserId, 'coding');
  if (!progress.completedProjects.some((p) => p.projectSpecId === spec.projectSpecId)) {
    progress.completedProjects.push({
      projectSpecId: spec.projectSpecId,
      title: spec.title,
      level: spec.level,
      workspaceProjectId: workspace.projectId,
      verificationNote: String(verificationNote || '').slice(0, 300),
      completedAt: new Date()
    });
  }
  addCompetency(progress, `proj_${spec.projectSpecId}`, `Built Project: ${spec.title}`, spec.level);
  recomputeProgressionLevel(progress);
  await progress.save();

  return { completed: true, currentLevel: progress.currentLevel, progress };
}

async function saveFinanceSimulationResult({ studentUserId, simulatorType, title, inputs, deterministicOutputs, studentReasoning = '', feedback = '', scorePct = 85 }) {
  const ctx = await resolveStudentAcademicContext(studentUserId);
  const snap = await SkillFinanceSnapshot.create({
    snapshotId: makeSkillId('fin'),
    studentId: studentUserId,
    institutionId: ctx.institutionId || null,
    simulatorType,
    title: String(title).slice(0, 160),
    inputs,
    deterministicOutputs,
    studentReasoning: String(studentReasoning || '').slice(0, 1000),
    feedback,
    scorePct
  });

  const progress = await ensureProgressDoc(studentUserId, 'finance', ctx.institutionId);
  progress.completedSimulations.push({
    simulatorType,
    scenarioId: snap.snapshotId,
    decisionScorePct: scorePct ?? 85,
    summary: title,
    completedAt: new Date()
  });
  addCompetency(progress, `fin_${simulatorType}`, `Practised ${simulatorType.replace('_', ' ')} simulation`, scorePct >= 85 ? 'intermediate' : 'beginner');
  recomputeProgressionLevel(progress);
  await progress.save();

  return { snapshot: snap.toObject(), currentLevel: progress.currentLevel };
}

/**
 * Teacher class-scoped Skill Lab overview (strictly assigned active classes only).
 */
async function getTeacherSkillOverview(teacherId) {
  const teacherAssigns = await TeacherClassAssignment.find({ teacherId, status: 'active' })
    .populate('classId', 'className section subjects academicYear')
    .lean();
  const classIds = teacherAssigns.map((a) => a.classId?._id).filter(Boolean);
  if (!classIds.length) {
    return { classes: [], studentSkillProgress: [] };
  }

  const enrolments = await StudentClassEnrolment.find({ classId: { $in: classIds }, status: 'active' }).lean();
  const studentIds = [...new Set(enrolments.map((e) => e.studentId))];

  const [profiles, skillDocs] = studentIds.length
    ? await Promise.all([
        UserProfile.find({ userId: { $in: studentIds } }).select('userId fullName studentProfile').lean(),
        SkillProgress.find({ studentId: { $in: studentIds } }).lean()
      ])
    : [[], []];

  const profileMap = new Map(profiles.map((p) => [String(p.userId), p]));
  const progByStudent = new Map();
  for (const d of skillDocs) {
    const k = String(d.studentId);
    if (!progByStudent.has(k)) progByStudent.set(k, {});
    progByStudent.get(k)[d.domain] = d;
  }

  return {
    classes: teacherAssigns.map((a) => ({
      classId: String(a.classId._id),
      label: `${a.classId.className}${a.classId.section ? '-' + a.classId.section : ''}`
    })),
    studentSkillProgress: studentIds.map((sid) => {
      const p = profileMap.get(String(sid));
      const d = progByStudent.get(String(sid)) || {};
      return {
        studentId: String(sid),
        studentName: p?.fullName || 'Student',
        codingLevel: d.coding?.currentLevel || 'beginner',
        codingProblemsSolved: (d.coding?.solvedProblems || []).length,
        codingProjectsCompleted: (d.coding?.completedProjects || []).length,
        financeLevel: d.finance?.currentLevel || 'beginner',
        financeSimulationsCompleted: (d.finance?.completedSimulations || []).length
      };
    })
  };
}

module.exports = {
  buildCnvSkillAdaptations,
  getSkillLabHome,
  getCodingPathDetail,
  submitInteractiveActivity,
  toggleDevSetupItem,
  createCodeProject,
  getOwnedCodeProject,
  updateCodeProject,
  deleteCodeProject,
  recordCodingExerciseResult,
  submitCodingProject,
  saveFinanceSimulationResult,
  getTeacherSkillOverview
};
