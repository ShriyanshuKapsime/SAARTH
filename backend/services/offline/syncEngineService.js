const crypto = require('crypto');
const mongoose = require('mongoose');
const SyncEventRecord = require('../../models/SyncEventRecord');
const EducationalDocument = require('../../models/EducationalDocument');
const MasterLearningTemplate = require('../../models/MasterLearningTemplate');
const LearningBlock = require('../../models/LearningBlock');
const PersonalizedLessonPlan = require('../../models/PersonalizedLessonPlan');
const LabSession = require('../../models/LabSession');
const SkillProgress = require('../../models/SkillProgress');
const SkillCodeProject = require('../../models/SkillCodeProject');
const SkillFinanceSnapshot = require('../../models/SkillFinanceSnapshot');
const { authorizeDocumentAccess, buildBackwardCompatibleSubtopics } = require('../../controllers/documentController');
const { getStudentCNVProfile } = require('../personalization/cnvContentAdapterService');
const { submitSubtopicQuiz } = require('../personalization/adaptiveBlockSelectorService');
const { startOrResumeLabSession, identifyApparatusItem, performBenchAction, recordObservationTrial, submitLabCalculation, submitLabConclusion } = require('../lab/labProgressService');
const { submitLabAssessment } = require('../lab/labAssessmentService');
const { calculateSipProjection, calculateInterestAndInflation, simulatePortfolioAllocation, evaluateFinancialDecisionGame } = require('../skill/skillFinanceEngineService');
const { buildChapterContentVersion } = require('./offlinePackageService');
const config = require('../../config/env');
const { AppError } = require('../../utils/errors');

function makeProjectId() {
  return `proj_${crypto.randomBytes(6).toString('hex')}`;
}

/**
 * Processes a single queued offline event idempotently after validating RBAC,
 * payload structure, ownership, and content version conflicts.
 */
async function processSingleSyncEvent({ user, activeRole, evt }) {
  const eventId = String(evt?.eventId || '').trim();
  const eventType = String(evt?.eventType || '').trim();
  const deviceId = String(evt?.deviceId || 'browser_unknown').slice(0, 90);
  const clientTimestamp = evt?.clientTimestamp ? new Date(evt.clientTimestamp) : new Date();

  if (!eventId || !eventType) {
    return { eventId: eventId || 'invalid', status: 'rejected', ack: true, retryable: false, message: 'Missing eventId or eventType.' };
  }

  // 1. Idempotency check: if already recorded for this user, acknowledge immediately without re-executing
  const existing = await SyncEventRecord.findOne({ userId: user._id, eventId }).lean();
  if (existing) {
    return {
      eventId,
      status: 'duplicate_ignored',
      ack: true,
      retryable: false,
      conflictNote: existing.conflictNote || null,
      resultSummary: existing.resultSummary || null
    };
  }

  const p = evt.payload && typeof evt.payload === 'object' ? evt.payload : {};
  let recordStatus = 'processed';
  let conflictNote = null;
  let resultSummary = null;

  try {
    if (eventType === 'SUBTOPIC_PROGRESS') {
      if (activeRole !== 'student') throw new AppError('Only students can sync subtopic learning progress.', 403, 'ROLE_FORBIDDEN');
      const { documentId, subtopicId, action, blockId } = p;
      const doc = await authorizeDocumentAccess({ auth: { user, activeRole } }, documentId);
      const template = await MasterLearningTemplate.findOne({ documentId: doc._id });
      const subtopic = buildBackwardCompatibleSubtopics(doc, template).find((s) => s.subtopicId === subtopicId);
      if (!subtopic) throw new AppError('Subtopic not found.', 404, 'SUBTOPIC_NOT_FOUND');
      if (p.lessonStatus === 'completed' || p.passed === true || action === 'complete') {
        throw new AppError('Completion requires passing the subtopic quiz.', 400, 'QUIZ_REQUIRED_FOR_COMPLETION');
      }

      let plan = await PersonalizedLessonPlan.findOne({ studentId: user._id, documentId: doc._id, subtopicId });
      if (!plan) {
        plan = new PersonalizedLessonPlan({ studentId: user._id, documentId: doc._id, subtopicId, lessonStatus: 'in_progress' });
      }
      if (action === 'switch_block' && blockId) {
        const blk = await LearningBlock.findOne({ documentId: doc._id, subtopicId, blockId: String(blockId), publicationState: 'published' });
        if (blk) {
          plan.activeBlockId = blk.blockId;
          if (!(plan.viewedBlockIds || []).includes(blk.blockId)) plan.viewedBlockIds = [...(plan.viewedBlockIds || []), blk.blockId];
        }
      } else if (action === 'ready_for_quiz' && !plan.quizState?.passed) {
        plan.lessonStatus = 'quiz_ready';
      }
      await plan.save();
      resultSummary = { documentId: String(doc._id), subtopicId, lessonStatus: plan.lessonStatus };
    } else if (eventType === 'SUBTOPIC_QUIZ_ATTEMPT') {
      if (activeRole !== 'student') throw new AppError('Only students can sync quiz attempts.', 403, 'ROLE_FORBIDDEN');
      const { documentId, subtopicId, answers = [], contentVersion: clientVer = '' } = p;
      const doc = await authorizeDocumentAccess({ auth: { user, activeRole } }, documentId);
      const template = await MasterLearningTemplate.findOne({ documentId: doc._id });
      const subtopic = buildBackwardCompatibleSubtopics(doc, template).find((s) => s.subtopicId === subtopicId);
      if (!subtopic) throw new AppError('Subtopic not found.', 404, 'SUBTOPIC_NOT_FOUND');

      const [allDocBlocks, cnvProfile] = await Promise.all([
        LearningBlock.find({ documentId: doc._id, publicationState: 'published' }).lean(),
        getStudentCNVProfile(user._id)
      ]);
      const currentVer = buildChapterContentVersion(doc, template, allDocBlocks);
      if (clientVer && clientVer !== currentVer) {
        recordStatus = 'conflict_resolved';
        conflictNote = `Offline quiz submitted against content version "${clientVer}" while server is on "${currentVer}". Attempt history preserved and graded safely.`;
      }

      const plainSub = subtopic.toObject ? subtopic.toObject() : { ...subtopic };
      const subBlocks = allDocBlocks.filter((b) => b.subtopicId === subtopicId);
      const pStart = plainSub.pageStart || 1;
      const pEnd = plainSub.pageEnd || pStart;
      let concepts = (template.concepts || []).filter(
        (c) => c.primarySubtopicId === subtopicId || (c.subtopicIds || []).includes(subtopicId) || (plainSub.canonicalConceptIds || []).includes(c.stableConceptId || c.id)
      );
      if (!concepts.length) {
        concepts = (template.concepts || []).filter((c) => c.pageStart >= pStart && c.pageStart <= pEnd);
      }

      // Authoritative server-side grading (never trust client scorePct blindly)
      const quizOut = await submitSubtopicQuiz({
        studentId: user._id,
        document: doc,
        template,
        subtopic: plainSub,
        subBlocks,
        concepts,
        answers,
        cnvProfile
      });

      resultSummary = {
        documentId: String(doc._id),
        subtopicId,
        scorePct: quizOut.scorePct,
        passed: quizOut.passed,
        bestScorePct: quizOut.bestScorePct,
        attemptsCount: quizOut.attemptsCount,
        chapterProgress: quizOut.chapterProgress
      };
    } else if (eventType === 'LAB_ACTIVITY_SNAPSHOT') {
      if (activeRole !== 'student') throw new AppError('Only students can sync Digital Lab actions.', 403, 'ROLE_FORBIDDEN');
      const { experimentId, operation, data = {} } = p;
      const session = await startOrResumeLabSession({ studentUserId: user._id, experimentId });
      const sid = session.sessionId;

      if (operation === 'identify_apparatus' && data.apparatusId) {
        await identifyApparatusItem({ studentUserId: user._id, sessionId: sid, apparatusId: data.apparatusId });
      } else if (operation === 'bench_action' && data.action) {
        await performBenchAction({ studentUserId: user._id, sessionId: sid, action: data.action, payload: data.payload || {} });
      } else if (operation === 'record_trial') {
        await recordObservationTrial({ studentUserId: user._id, sessionId: sid, notes: data.notes || '' });
      } else if (operation === 'submit_calculation') {
        await submitLabCalculation({ studentUserId: user._id, sessionId: sid, body: data });
      } else if (operation === 'submit_conclusion') {
        await submitLabConclusion({ studentUserId: user._id, sessionId: sid, body: data });
      } else if (operation === 'submit_assessment') {
        const assessOut = await submitLabAssessment({ studentUserId: user._id, sessionId: sid, answers: data.answers || [] });
        resultSummary = { experimentId, passed: assessOut.passed, scorePct: assessOut.scorePct };
      }

      if (!resultSummary) {
        const latest = await LabSession.findOne({ studentId: user._id, sessionId: sid }).lean();
        resultSummary = { experimentId, sessionId: sid, currentStage: latest?.currentStage, trialsCount: (latest?.trials || []).length };
      }
    } else if (eventType === 'FINANCE_SIM_SAVED') {
      if (activeRole !== 'student') throw new AppError('Only students can sync Finance Studio simulations.', 403, 'ROLE_FORBIDDEN');
      const { simulatorType, inputs = {} } = p;
      let computed = null;
      if (simulatorType === 'sip') computed = calculateSipProjection(inputs);
      else if (simulatorType === 'interest_inflation') computed = calculateInterestAndInflation(inputs);
      else if (simulatorType === 'portfolio') computed = simulatePortfolioAllocation(inputs);
      else if (simulatorType === 'decision_game') computed = evaluateFinancialDecisionGame(inputs);
      else throw new AppError('Unsupported offline finance simulatorType.', 400, 'INVALID_FINANCE_SIM');

      const snapshotId = `finsim_${crypto.randomBytes(6).toString('hex')}`;
      await SkillFinanceSnapshot.create({
        snapshotId,
        studentId: user._id,
        simulatorType,
        title: `Offline ${simulatorType.replace(/_/g, ' ')} Simulation`,
        inputs,
        deterministicOutputs: computed
      });
      await SkillProgress.findOneAndUpdate(
        { studentId: user._id, domain: 'finance' },
        {
          $addToSet: {
            completedSimulations: {
              simulatorType,
              scenarioId: `${simulatorType}_offline`,
              decisionScorePct: computed.scorePct ?? 100,
              summary: 'Synced from offline workspace'
            }
          }
        },
        { upsert: true }
      );
      resultSummary = { snapshotId, simulatorType, verified: true };
    } else if (eventType === 'CODING_PROJECT_SAVED') {
      if (activeRole !== 'student') throw new AppError('Only students can sync Coding projects.', 403, 'ROLE_FORBIDDEN');
      const { projectId = null, title = 'Offline Project', language = 'web', files = [] } = p;
      if (projectId) {
        const existingProj = await SkillCodeProject.findOne({ studentId: user._id, projectId });
        if (existingProj) {
          if (existingProj.updatedAt && new Date(existingProj.updatedAt).getTime() > clientTimestamp.getTime() + 2000) {
            // Preserve newer server edits; save offline version cleanly as a separate copy!
            const copyId = makeProjectId();
            await SkillCodeProject.create({
              studentId: user._id,
              projectId: copyId,
              title: `${String(title).slice(0, 60)} (Offline Sync Copy)`,
              language,
              files
            });
            recordStatus = 'conflict_resolved';
            conflictNote = `Server project "${existingProj.title}" had newer edits; saved offline changes separately as "${title} (Offline Sync Copy)" without overwriting.`;
            resultSummary = { projectId: copyId, conflictCopy: true };
          } else {
            existingProj.title = title;
            existingProj.files = files;
            await existingProj.save();
            resultSummary = { projectId: existingProj.projectId, updated: true };
          }
        }
      }
      if (!resultSummary) {
        const pid = makeProjectId();
        await SkillCodeProject.create({ studentId: user._id, projectId: pid, title, language, files });
        resultSummary = { projectId: pid, created: true };
      }
    } else if (eventType === 'SKILL_ACTIVITY_SUBMITTED') {
      if (activeRole !== 'student') throw new AppError('Only students can sync Skill activities.', 403, 'ROLE_FORBIDDEN');
      const { domain = 'coding', pathId = 'fundamentals', activityId, isCorrect = false } = p;
      if (!activityId) throw new AppError('activityId is required.', 400, 'MISSING_ACTIVITY_ID');
      await SkillProgress.findOneAndUpdate(
        { studentId: user._id, domain },
        {
          $push: {
            activityAttempts: {
              activityId: String(activityId),
              pathId: String(pathId),
              activityType: 'offline_exercise',
              passed: Boolean(isCorrect),
              scorePct: isCorrect ? 100 : 0,
              evidenceSummary: 'Synced from offline Skill Lab',
              attemptedAt: clientTimestamp
            }
          }
        },
        { upsert: true }
      );
      resultSummary = { domain, pathId, activityId };
    } else {
      throw new AppError(`Unsupported sync event type "${eventType}".`, 400, 'UNSUPPORTED_SYNC_EVENT');
    }

    await SyncEventRecord.create({
      userId: user._id,
      eventId,
      role: activeRole,
      eventType,
      targetId: String(p.documentId || p.experimentId || p.projectId || p.lessonId || ''),
      contentVersion: String(p.contentVersion || ''),
      attemptId: p.attemptId ? String(p.attemptId) : null,
      deviceId,
      clientTimestamp,
      status: recordStatus,
      conflictNote,
      resultSummary
    });

    return {
      eventId,
      status: recordStatus,
      ack: true,
      retryable: false,
      conflictNote,
      resultSummary
    };
  } catch (err) {
    const isClientRejection = err instanceof AppError && err.statusCode >= 400 && err.statusCode < 500;
    if (isClientRejection) {
      await SyncEventRecord.create({
        userId: user._id,
        eventId,
        role: activeRole,
        eventType,
        targetId: String(p.documentId || p.experimentId || ''),
        contentVersion: String(p.contentVersion || ''),
        deviceId,
        clientTimestamp,
        status: 'rejected',
        conflictNote: err.message
      }).catch(() => {});
    }
    return {
      eventId,
      status: 'rejected',
      ack: isClientRejection, // Retry only if transient 5xx / DB glitch; discard malformed 4xx events after recording
      retryable: !isClientRejection,
      code: err.code || 'SYNC_EVENT_ERROR',
      message: err.message
    };
  }
}

/**
 * Ingests an ordered batch of queued offline events with per-event partial acknowledgement.
 */
async function ingestSyncBatch({ user, activeRole, events = [] }) {
  if (!Array.isArray(events)) {
    throw new AppError('events must be an array.', 400, 'INVALID_SYNC_PAYLOAD');
  }
  const cap = config.offlineHub?.maxSyncBatchSize || 40;
  const sliced = events.slice(0, cap);
  const results = [];

  for (const evt of sliced) {
    const outcome = await processSingleSyncEvent({ user, activeRole, evt });
    results.push(outcome);
  }

  return {
    processedCount: results.filter((r) => r.status === 'processed' || r.status === 'conflict_resolved').length,
    duplicateCount: results.filter((r) => r.status === 'duplicate_ignored').length,
    rejectedCount: results.filter((r) => r.status === 'rejected').length,
    results,
    syncedAt: new Date().toISOString()
  };
}

module.exports = {
  processSingleSyncEvent,
  ingestSyncBatch
};
