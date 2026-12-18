const mongoose = require('mongoose');
const UserProfile = require('../models/UserProfile');
const GuardianRelationship = require('../models/GuardianRelationship');
const InstitutionMembership = require('../models/InstitutionMembership');
const TeacherClassAssignment = require('../models/TeacherClassAssignment');
const StudentClassEnrolment = require('../models/StudentClassEnrolment');
const AssessmentBlueprint = require('../models/AssessmentBlueprint');
const AssessmentItem = require('../models/AssessmentItem');
const AssessmentSession = require('../models/AssessmentSession');
const AssessmentResponse = require('../models/AssessmentResponse');
const AssessmentEvidence = require('../models/AssessmentEvidence');
const CNVProfile = require('../models/CNVProfile');
const LearningPreferenceProfile = require('../models/LearningPreferenceProfile');
const LearningResponseProfile = require('../models/LearningResponseProfile');
const config = require('../config/env');
const { AppError, sendSuccess } = require('../utils/errors');
const { logAudit } = require('../services/auditService');
const { ASSESSMENT_MODULES, resolveGradeBand } = require('../services/assessment/cnvCatalogService');
const { ensureAssessmentCatalogSeeded } = require('../services/assessment/assessmentCatalogSeeder');
const {
  SCORING_VERSION,
  scoreAssessmentItem,
  selectNextAssessmentItem,
  updateSessionDimensionState,
  deriveAndPersistProfiles
} = require('../services/assessment/scoringEngineService');
const { synthesizeSpeech, transcribeSpeech } = require('../services/voice/sarvamVoiceService');
const { translateBatch } = require('../services/translation/googleTranslateService');

function buildStudentSafeProfile(cnvProfile) {
  if (!cnvProfile) return null;
  const showDemo = Boolean(config.features.showStudentDemoCnvProfile);
  return {
    assessmentStage: cnvProfile.assessmentStage || 'stage_1',
    completionStatus: cnvProfile.assessmentCompletionStatus,
    generationSource: cnvProfile.generationSource || 'automatic_assessment',
    profileVersion: cnvProfile.profileVersion,
    gradeBand: cnvProfile.gradeContext?.gradeBand || null,
    summary: cnvProfile.studentFriendlySummary || {
      headline: 'Your learning style profile is ready.',
      strengthHighlights: [],
      studyStyleNotes: [],
      inferredLanguages: ['en'],
      preferredModeLabel: 'Balanced visual and guided learning'
    },
    learningSupportPlan: cnvProfile.learningSupportPlan || [],
    teacherReview: cnvProfile.teacherReview || { status: 'pending' },
    parentReview: cnvProfile.parentReview || { status: 'pending' },
    showDemoCnvProfile: showDemo,
    demoDimensions: showDemo
      ? (cnvProfile.dimensions || []).map((d) => ({
          dimensionId: d.dimensionId,
          dimensionKey: d.dimensionKey,
          name: d.name,
          definition: d.definition,
          category: d.category,
          isSupportDimensionOnly: Boolean(d.isSupportDimensionOnly),
          learningSupportNeedIndex: d.learningSupportNeedIndex ?? d.supportNeedIndex ?? null,
          evidenceConfidence: d.evidenceConfidence ?? d.confidence ?? 0,
          evidenceStatus: d.evidenceStatus || 'insufficient_evidence',
          performanceIndex: d.performanceIndex,
          supportNeedIndex: d.supportNeedIndex,
          confidence: d.confidence,
          evidenceCount: d.evidenceCount,
          evidenceQuality: d.evidenceQuality,
          assessmentStatus: d.assessmentStatus,
          performanceEvidence: d.performanceEvidence || null,
          behavioralEvidence: d.behavioralEvidence || null,
          learningResponseEvidence: d.learningResponseEvidence || null,
          contextualEvidence: d.contextualEvidence || null,
          supportingTaskIds: d.supportingTaskIds || [],
          excludedObservations: d.excludedObservations || [],
          recommendedAdaptations: d.recommendedAdaptations || d.supportRecommendations || [],
          scoringModelVersion: d.scoringModelVersion || 'EF-CSE-v1.0-provisional',
          evidenceSignals: d.evidenceSignals || {},
          educationalInterpretation: d.educationalInterpretation || '',
          supportRecommendations: d.supportRecommendations || []
        }))
      : null,
    nextRecommendedAction: cnvProfile.nextRecommendedAction,
    lastAssessedAt: cnvProfile.lastAssessedAt
  };
}
function sanitizeItemForClient(item) {
  if (!item) return null;
  const obj = item.toObject ? item.toObject() : { ...item };
  delete obj.correctAnswer;
  return obj;
}

function buildProgressSummary(session, blueprint) {
  const modList = blueprint?.moduleOrder || ASSESSMENT_MODULES;
  const completedCount = session.completedModules?.length || 0;
  const currentIdx = Math.max(0, modList.findIndex((m) => m.moduleId === session.currentModuleId));
  return {
    currentModuleId: session.currentModuleId,
    completedModules: session.completedModules || [],
    totalModules: modList.length,
    modulePosition: Math.min(modList.length, currentIdx + 1),
    administeredCount: (session.administeredItemIds || []).length,
    percentByModule: Math.round((completedCount / Math.max(1, modList.length)) * 100)
  };
}

async function authorizeStudentProfileAccess(req, targetStudentId) {
  if (!mongoose.Types.ObjectId.isValid(targetStudentId)) {
    throw new AppError('Invalid student ID.', 400, 'INVALID_ID');
  }
  const { user, activeRole } = req.auth;
  if (String(user._id) === String(targetStudentId)) {
    return targetStudentId;
  }
  if (activeRole === 'parent') {
    const link = await GuardianRelationship.findOne({
      guardianUserId: user._id,
      studentUserId: targetStudentId,
      status: 'approved'
    });
    if (!link) throw new AppError('Approved guardian link required to view this learning profile.', 403, 'FORBIDDEN');
    return targetStudentId;
  }
  if (activeRole === 'teacher') {
    const [teacherAssigns, studentEnrols] = await Promise.all([
      TeacherClassAssignment.find({ teacherId: user._id, status: 'active' }).select('classId'),
      StudentClassEnrolment.find({ studentId: targetStudentId, status: 'active' }).select('classId')
    ]);
    const tSet = new Set(teacherAssigns.map((a) => String(a.classId)));
    if (!studentEnrols.some((e) => tSet.has(String(e.classId)))) {
      throw new AppError('Student is not enrolled in your assigned classes.', 403, 'FORBIDDEN');
    }
    return targetStudentId;
  }
  if (activeRole === 'school_admin') {
    const [adminMem, stuMem] = await Promise.all([
      InstitutionMembership.findOne({ userId: user._id, role: 'school_admin', status: 'active' }),
      InstitutionMembership.find({ userId: targetStudentId, role: 'student', status: 'active' })
    ]);
    if (!adminMem || !stuMem.some((m) => String(m.institutionId) === String(adminMem.institutionId))) {
      throw new AppError('Student does not belong to your institution.', 403, 'FORBIDDEN');
    }
    return targetStudentId;
  }
  throw new AppError('Access denied.', 403, 'FORBIDDEN');
}

async function getAssessmentStatus(req, res, next) {
  try {
    await ensureAssessmentCatalogSeeded();
    const { user } = req.auth;
    const [userProfile, cnvProfile, activeSession] = await Promise.all([
      UserProfile.findOne({ userId: user._id }),
      CNVProfile.findOne({ studentId: user._id }),
      AssessmentSession.findOne({ studentId: user._id, status: { $in: ['in_progress', 'paused'] } }).sort({ updatedAt: -1 })
    ]);

    const suggestedGradeBand = resolveGradeBand({
      grade: userProfile?.studentProfile?.gradeOrCourse,
      educationalStage: userProfile?.studentProfile?.educationalStage,
      ageRange: userProfile?.ageRange
    });

    let activeSessionPayload = null;
    if (activeSession) {
      const [bp, item] = await Promise.all([
        AssessmentBlueprint.findOne({ blueprintId: activeSession.blueprintId }),
        activeSession.currentItemId ? AssessmentItem.findOne({ itemId: activeSession.currentItemId }) : null
      ]);
      if (!bp || !bp.isActive || !item || activeSession.scoringVersion !== SCORING_VERSION) {
        activeSession.status = 'abandoned';
        await activeSession.save();
      } else {
        activeSessionPayload = {
          sessionId: String(activeSession._id),
          status: activeSession.status,
          gradeBand: activeSession.gradeBand,
          currentModuleId: activeSession.currentModuleId,
          moduleMeta: ASSESSMENT_MODULES.find((m) => m.moduleId === activeSession.currentModuleId) || null,
          currentItem: sanitizeItemForClient(item),
          progress: buildProgressSummary(activeSession, bp)
        };
      }
    }

    return sendSuccess(res, 200, {
      needsInitialAssessment: !cnvProfile || cnvProfile.assessmentCompletionStatus !== 'completed',
      completionStatus: cnvProfile?.assessmentCompletionStatus || 'not_started',
      suggestedGradeBand,
      learnerDefaults: {
        grade: userProfile?.studentProfile?.gradeOrCourse || '',
        educationalStage: userProfile?.studentProfile?.educationalStage || '',
        preferredLanguage: userProfile?.preferredLanguage || 'en',
        ageRange: userProfile?.ageRange || null
      },
      activeSession: activeSessionPayload,
      studentSummary: buildStudentSafeProfile(cnvProfile),
      catalogMeta: {
        assessmentStage: config.features.assessmentStage,
        showDemoCnvProfile: config.features.showStudentDemoCnvProfile,
        modules: ASSESSMENT_MODULES,
        sarvamVoiceConfigured: config.sarvam.isConfigured
      }
    });
  } catch (err) {
    next(err);
  }
}

async function startOrResumeAssessment(req, res, next) {
  try {
    await ensureAssessmentCatalogSeeded();
    const { user } = req.auth;
    const {
      resumeIfAvailable = true,
      age = null,
      grade = null,
      boardOrCurriculum = null,
      preferredLanguage = 'en',
      languagesSpoken = [],
      instructionLanguage = 'en',
      educationalExposure = 'standard',
      accessibilityRequirements = [],
      preferredFormat = 'multimodal',
      interactionPreference = 'guided',
      pacingPreference = 'self_paced_untimed',
      explicitGradeBand = null,
      deviceType = 'web'
    } = req.body || {};

    if (resumeIfAvailable) {
      const existing = await AssessmentSession.findOne({
        studentId: user._id,
        status: { $in: ['in_progress', 'paused'] }
      }).sort({ updatedAt: -1 });
      if (existing) {
        const bp = await AssessmentBlueprint.findOne({ blueprintId: existing.blueprintId });
        let currentItem = existing.currentItemId
          ? await AssessmentItem.findOne({ itemId: existing.currentItemId })
          : null;
        if (!bp || !bp.isActive || !currentItem || existing.scoringVersion !== SCORING_VERSION) {
          existing.status = 'abandoned';
          await existing.save();
        } else {
          if (existing.status === 'paused') {
            existing.status = 'in_progress';
            existing.resumedAt = new Date();
          }
          await existing.save();
          return sendSuccess(res, 200, {
            session: existing,
            currentItem: sanitizeItemForClient(currentItem),
            moduleMeta: ASSESSMENT_MODULES.find((m) => m.moduleId === existing.currentModuleId) || null,
            progress: buildProgressSummary(existing, bp)
          }, 'Assessment session resumed.');
        }
      }
    }

    const userProfile = await UserProfile.findOne({ userId: user._id });
    const resolvedGrade = grade || userProfile?.studentProfile?.gradeOrCourse || null;
    const gradeBand = explicitGradeBand || resolveGradeBand({
      grade: resolvedGrade,
      educationalStage: userProfile?.studentProfile?.educationalStage,
      ageRange: userProfile?.ageRange,
      age
    });

    const blueprint = await AssessmentBlueprint.findOne({ gradeBand, isActive: true })
      || await AssessmentBlueprint.findOne({ isActive: true });
    if (!blueprint) {
      throw new AppError('Assessment blueprint not found.', 500, 'BLUEPRINT_MISSING');
    }

    const session = new AssessmentSession({
      studentId: user._id,
      blueprintId: blueprint.blueprintId,
      gradeBand: blueprint.gradeBand,
      learnerContext: {
        age: age ? Number(age) : null,
        grade: resolvedGrade,
        boardOrCurriculum: boardOrCurriculum ? String(boardOrCurriculum).trim() : null,
        preferredLanguage: String(preferredLanguage || userProfile?.preferredLanguage || 'en').trim(),
        languagesSpoken: Array.isArray(languagesSpoken)
          ? languagesSpoken.map(String)
          : String(languagesSpoken || '').split(',').map((s) => s.trim()).filter(Boolean),
        instructionLanguage: String(instructionLanguage || preferredLanguage || 'en').trim(),
        educationalExposure: String(educationalExposure || 'standard').trim(),
        accessibilityRequirements: Array.isArray(accessibilityRequirements) ? accessibilityRequirements.map(String) : [],
        preferredFormat,
        interactionPreference,
        pacingPreference
      },
      validityContext: {
        deviceType,
        timedConditionsReliable: !accessibilityRequirements.includes('untimed_only')
      },
      scoringVersion: SCORING_VERSION
    });

    const sel = await selectNextAssessmentItem(session, blueprint);
    await session.save();

    await logAudit({
      userId: user._id,
      eventType: 'ASSESSMENT_STARTED',
      actorRole: 'student',
      req,
      details: { sessionId: String(session._id), gradeBand: session.gradeBand }
    });

    return sendSuccess(res, 201, {
      session,
      currentItem: sanitizeItemForClient(sel.item),
      moduleMeta: sel.moduleMeta,
      progress: buildProgressSummary(session, blueprint)
    }, 'Universal Learning Profile Assessment started.');
  } catch (err) {
    next(err);
  }
}

async function submitAssessmentResponse(req, res, next) {
  try {
    const { user } = req.auth;
    const { sessionId } = req.params;
    const {
      itemId,
      rawResponse,
      voiceTranscript = null,
      attempts = 1,
      firstAttemptScore01 = null,
      improvementAfterFeedback = 0,
      replaysCount = 0,
      instructionTimeMs = null,
      responseQuality = null,
      interrupted = false,
      telemetryAvailable = true,
      hintsUsed = 0,
      responseDurationMs = null,
      ttsUsed = false,
      voiceInputUsed = false,
      untimedRequested = false,
      deviceLagDetected = false,
      accessibilityFlags = [],
      languageUsed = 'en',
      telemetry = {}
    } = req.body || {};

    const session = await AssessmentSession.findOne({ _id: sessionId, studentId: user._id });
    if (!session) {
      throw new AppError('Assessment session not found.', 404, 'SESSION_NOT_FOUND');
    }
    if (session.status === 'completed') {
      throw new AppError('This assessment session is already completed.', 400, 'SESSION_COMPLETED');
    }
    if (session.status === 'paused') {
      session.status = 'in_progress';
      session.resumedAt = new Date();
    }

    const targetItemId = itemId || session.currentItemId;
    const item = await AssessmentItem.findOne({ itemId: targetItemId });
    if (!item) {
      throw new AppError('Assessment item not found.', 404, 'ITEM_NOT_FOUND');
    }

    if (session.administeredItemIds.includes(targetItemId)) {
      const blueprint = await AssessmentBlueprint.findOne({ blueprintId: session.blueprintId });
      const nextItem = session.currentItemId ? await AssessmentItem.findOne({ itemId: session.currentItemId }) : null;
      return sendSuccess(res, 200, {
        duplicateIgnored: true,
        completed: session.status === 'completed',
        session,
        currentItem: sanitizeItemForClient(nextItem),
        moduleMeta: ASSESSMENT_MODULES.find((m) => m.moduleId === session.currentModuleId) || null,
        progress: buildProgressSummary(session, blueprint),
        studentSummary: null
      });
    }

    const scroll = telemetry.scrollBehavior || {};
    const touch = telemetry.touchDynamics || {};
    const clicks = telemetry.clickPatterns || {};

    const normalizedTel = {
      mouseClicks: Number(telemetry.mouseClicks) || 0,
      erraticClicks: Number(telemetry.erraticClicks) || 0,
      answerChanges: Number(telemetry.answerChanges) || 0,
      tabSwitches: Number(telemetry.tabSwitches) || 0,
      focusChanges: Number(telemetry.focusChanges) || 0,
      idleGapsMs: Number(telemetry.idleGapsMs) || 0,
      hesitationTimeMs: telemetry.hesitationTimeMs != null ? Number(telemetry.hesitationTimeMs) : null,
      preSubmitPauseMs: telemetry.preSubmitPauseMs != null ? Number(telemetry.preSubmitPauseMs) : null,
      readingVelocityWpm: telemetry.readingVelocityWpm != null ? Number(telemetry.readingVelocityWpm) : null,
      scrollBehavior: {
        scrollEvents: Number(scroll.scrollEvents) || 0,
        totalScrollDistancePx: Number(scroll.totalScrollDistancePx) || 0,
        scrollReversals: Number(scroll.scrollReversals) || 0,
        maxScrollDepthPct: Number(scroll.maxScrollDepthPct) || 0
      },
      touchDynamics: {
        pointerType: String(touch.pointerType || 'mouse'),
        touchCount: Number(touch.touchCount) || 0,
        meanTouchDurationMs: touch.meanTouchDurationMs != null ? Number(touch.meanTouchDurationMs) : null,
        touchSlipCount: Number(touch.touchSlipCount) || 0
      },
      clickPatterns: {
        meanInterClickMs: clicks.meanInterClickMs != null ? Number(clicks.meanInterClickMs) : null,
        burstClicksCount: Number(clicks.burstClicksCount) || 0,
        blankAreaClicks: Number(clicks.blankAreaClicks) || 0
      },
      ttsPlayCount: Number(telemetry.ttsPlayCount) || (ttsUsed ? 1 : 0),
      languagesUsed: Array.isArray(telemetry.languagesUsed) && telemetry.languagesUsed.length
        ? telemetry.languagesUsed.map(String)
        : [String(languageUsed || session.learnerContext?.preferredLanguage || 'en')]
    };

    const { scoringResult, errorClassification, validityFlags } = scoreAssessmentItem(item, rawResponse, {
      hintsUsed,
      responseDurationMs,
      untimedRequested,
      deviceLagDetected,
      telemetry: normalizedTel
    });

    const respDoc = await AssessmentResponse.create({
      studentId: user._id,
      sessionId: session._id,
      itemId: item.itemId,
      dimensionId: item.dimensionId,
      dimensionKey: item.dimensionKey,
      moduleId: item.moduleId,
      rawResponse,
      voiceTranscript: voiceTranscript ? String(voiceTranscript).slice(0, 1500) : null,
      scoringResult,
      errorClassification,
      attempts: Math.max(1, Number(attempts) || 1),
      firstAttemptScore01: firstAttemptScore01 != null ? Number(firstAttemptScore01) : null,
      improvementAfterFeedback: Number(improvementAfterFeedback) || 0,
      hintsUsed: Number(hintsUsed) || 0,
      replaysCount: Number(replaysCount || normalizedTel.ttsPlayCount || 0),
      instructionTimeMs: instructionTimeMs != null ? Number(instructionTimeMs) : null,
      responseDurationMs: responseDurationMs != null ? Number(responseDurationMs) : null,
      responseQuality: responseQuality != null ? Number(responseQuality) : null,
      taskComplexity: item.difficultyLevel || 2,
      modality: voiceInputUsed ? 'voice' : (ttsUsed ? 'audio' : 'interactive'),
      interrupted: Boolean(interrupted),
      telemetryAvailable: Boolean(telemetryAvailable),
      language: String(languageUsed || session.learnerContext?.preferredLanguage || 'en'),
      gradeBand: session.gradeBand,
      deviceAccessibilityContext: {
        deviceType: session.validityContext?.deviceType || 'web',
        ttsUsed: Boolean(ttsUsed),
        voiceInputUsed: Boolean(voiceInputUsed),
        untimedRequested: Boolean(untimedRequested),
        accessibilityFlags: Array.isArray(accessibilityFlags) ? accessibilityFlags.map(String) : []
      },
      telemetry: normalizedTel,
      validityFlags,
      scoringVersion: SCORING_VERSION
    });

    const prevSum = session.behavioralSummary || {};
    const prevCount = Math.max(0, (session.administeredItemIds || []).length);
    const prevHes = prevSum.meanHesitationTimeMs;
    const nextHes = normalizedTel.hesitationTimeMs != null
      ? Math.round(((prevHes ?? normalizedTel.hesitationTimeMs) * prevCount + normalizedTel.hesitationTimeMs) / (prevCount + 1))
      : prevHes;
    const prevWpm = prevSum.meanReadingVelocityWpm;
    const nextWpm = normalizedTel.readingVelocityWpm != null
      ? Math.round(((prevWpm ?? normalizedTel.readingVelocityWpm) + normalizedTel.readingVelocityWpm) / (prevWpm ? 2 : 1))
      : prevWpm;

    session.behavioralSummary = {
      languagesUsed: [...new Set([...(prevSum.languagesUsed || []), ...normalizedTel.languagesUsed])],
      totalMouseClicks: (prevSum.totalMouseClicks || 0) + normalizedTel.mouseClicks,
      totalErraticClicks: (prevSum.totalErraticClicks || 0) + normalizedTel.erraticClicks,
      totalTabSwitches: (prevSum.totalTabSwitches || 0) + normalizedTel.tabSwitches,
      totalFocusChanges: (prevSum.totalFocusChanges || 0) + normalizedTel.focusChanges,
      totalAnswerChanges: (prevSum.totalAnswerChanges || 0) + normalizedTel.answerChanges,
      totalScrollReversals: (prevSum.totalScrollReversals || 0) + normalizedTel.scrollBehavior.scrollReversals,
      totalScrollDistancePx: (prevSum.totalScrollDistancePx || 0) + normalizedTel.scrollBehavior.totalScrollDistancePx,
      totalTouchEvents: (prevSum.totalTouchEvents || 0) + normalizedTel.touchDynamics.touchCount,
      totalTouchSlips: (prevSum.totalTouchSlips || 0) + normalizedTel.touchDynamics.touchSlipCount,
      meanHesitationTimeMs: nextHes ?? null,
      meanReadingVelocityWpm: nextWpm ?? null,
      totalTtsPlays: (prevSum.totalTtsPlays || 0) + normalizedTel.ttsPlayCount,
      largerTextToggled: Boolean(prevSum.largerTextToggled || accessibilityFlags.includes('large_text')),
      highContrastToggled: Boolean(prevSum.highContrastToggled || accessibilityFlags.includes('high_contrast'))
    };

    await AssessmentEvidence.create({
      studentId: user._id,
      sessionId: session._id,
      responseId: respDoc._id,
      dimensionId: item.dimensionId,
      dimensionKey: item.dimensionKey,
      taskFamily: item.taskType,
      evidenceSummary: `${item.construct}: ${scoringResult.calculationNote}`,
      score01: scoringResult.score01,
      qualityScore: validityFlags.includes('timing_outlier_excluded') ? 0.5 : 0.85,
      contextValidity: !validityFlags.includes('timing_outlier_excluded'),
      supportBarrierObserved: item.taskType === 'accessibility_inventory' && rawResponse !== 'none' ? String(rawResponse) : null
    });

    if (!session.administeredItemIds.includes(item.itemId)) {
      session.administeredItemIds.push(item.itemId);
    }
    updateSessionDimensionState(session, item, scoringResult);

    const blueprint = await AssessmentBlueprint.findOne({ blueprintId: session.blueprintId });
    const nextSel = await selectNextAssessmentItem(session, blueprint);
    session.markModified('dimensionState');
    await session.save();

    const derived = await deriveAndPersistProfiles(session);
    if (nextSel.completed) {
      await logAudit({
        userId: user._id,
        eventType: 'ASSESSMENT_COMPLETED',
        actorRole: 'student',
        req,
        details: { sessionId: String(session._id), recommendations: derived.recommendationsCount }
      });
    }

    return sendSuccess(res, 200, {
      completed: nextSel.completed,
      session,
      currentItem: sanitizeItemForClient(nextSel.item),
      moduleMeta: nextSel.moduleMeta,
      progress: buildProgressSummary(session, blueprint),
      studentSummary: nextSel.completed ? buildStudentSafeProfile(derived.cnvProfile) : null
    });
  } catch (err) {
    next(err);
  }
}

async function pauseAssessment(req, res, next) {
  try {
    const session = await AssessmentSession.findOne({
      _id: req.params.sessionId,
      studentId: req.auth.user._id,
      status: 'in_progress'
    });
    if (!session) throw new AppError('Active assessment session not found.', 404, 'SESSION_NOT_FOUND');
    session.status = 'paused';
    session.pausedAt = new Date();
    session.validityContext.interruptionsCount = (session.validityContext.interruptionsCount || 0) + 1;
    await session.save();
    return sendSuccess(res, 200, { session }, 'Assessment paused. You can resume anytime.');
  } catch (err) {
    next(err);
  }
}

async function resumeAssessment(req, res, next) {
  try {
    const session = await AssessmentSession.findOne({
      _id: req.params.sessionId,
      studentId: req.auth.user._id,
      status: { $in: ['paused', 'in_progress'] }
    });
    if (!session) throw new AppError('Resumable assessment session not found.', 404, 'SESSION_NOT_FOUND');
    session.status = 'in_progress';
    session.resumedAt = new Date();
    const bp = await AssessmentBlueprint.findOne({ blueprintId: session.blueprintId });
    let item = session.currentItemId ? await AssessmentItem.findOne({ itemId: session.currentItemId }) : null;
    if (!item) {
      const sel = await selectNextAssessmentItem(session, bp);
      item = sel.item;
    }
    await session.save();
    return sendSuccess(res, 200, {
      session,
      currentItem: sanitizeItemForClient(item),
      moduleMeta: ASSESSMENT_MODULES.find((m) => m.moduleId === session.currentModuleId) || null,
      progress: buildProgressSummary(session, bp)
    }, 'Assessment resumed.');
  } catch (err) {
    next(err);
  }
}

async function getPersonalizationProfile(req, res, next) {
  try {
    const targetId = req.params.studentId || String(req.auth.user._id);
    await authorizeStudentProfileAccess(req, targetId);

    const [cnvProfile, prefProfile, respProfile, studentUserProfile] = await Promise.all([
      CNVProfile.findOne({ studentId: targetId }),
      LearningPreferenceProfile.findOne({ studentId: targetId }),
      LearningResponseProfile.findOne({ studentId: targetId }),
      UserProfile.findOne({ userId: targetId }).select('fullName studentProfile preferredLanguage')
    ]);

    if (req.auth.activeRole === 'student') {
      return sendSuccess(res, 200, {
        assessmentStage: 'stage_1',
        showDemoCnvProfile: config.features.showStudentDemoCnvProfile,
        contractVersion: cnvProfile?.personalizationContractVersion || '1.1',
        studentId: String(targetId),
        studentSummary: buildStudentSafeProfile(cnvProfile)
      });
    }

    return sendSuccess(res, 200, {
      assessmentStage: cnvProfile?.assessmentStage || 'stage_1',
      generationSource: cnvProfile?.generationSource || 'automatic_assessment',
      contractVersion: cnvProfile?.personalizationContractVersion || '1.1',
      studentId: String(targetId),
      studentInfo: {
        fullName: studentUserProfile?.fullName || 'Student',
        gradeOrCourse: studentUserProfile?.studentProfile?.gradeOrCourse || null,
        educationalStage: studentUserProfile?.studentProfile?.educationalStage || null,
        preferredLanguage: studentUserProfile?.preferredLanguage || 'en'
      },
      profileVersion: cnvProfile?.profileVersion || 0,
      assessmentCompletionStatus: cnvProfile?.assessmentCompletionStatus || 'not_started',
      gradeContext: cnvProfile?.gradeContext || null,
      languageContext: cnvProfile?.languageContext || null,
      accessibilityRequirements: cnvProfile?.accessibilityRequirements || [],
      dimensions: cnvProfile?.dimensions || [],
      learningSupportPlan: cnvProfile?.learningSupportPlan || [],
      teacherReview: cnvProfile?.teacherReview || { status: 'pending' },
      parentReview: cnvProfile?.parentReview || { status: 'pending' },
      studentSummary: buildStudentSafeProfile(cnvProfile),
      learningPreferences: prefProfile || null,
      learningResponse: respProfile || null,
      nextRecommendedAction: cnvProfile?.nextRecommendedAction || null,
      lastAssessedAt: cnvProfile?.lastAssessedAt || null
    });
  } catch (err) {
    next(err);
  }
}

async function reviewStudentProfile(req, res, next) {
  try {
    const { studentId } = req.params;
    await authorizeStudentProfileAccess(req, studentId);

    const { user, activeRole } = req.auth;
    if (!['teacher', 'parent'].includes(activeRole)) {
      throw new AppError('Only authorized teachers or parents can review or acknowledge a student profile.', 403, 'FORBIDDEN');
    }

    const cnvProfile = await CNVProfile.findOne({ studentId });
    if (!cnvProfile || cnvProfile.assessmentCompletionStatus !== 'completed') {
      throw new AppError('Completed Stage 1 assessment profile is required before review.', 400, 'ASSESSMENT_NOT_COMPLETED');
    }

    const reviewerProfile = await UserProfile.findOne({ userId: user._id }).select('fullName');
    const reviewerName = reviewerProfile?.fullName || (activeRole === 'teacher' ? 'Teacher' : 'Parent / Guardian');
    const cleanNotes = req.body?.notes ? String(req.body.notes).trim().slice(0, 800) : '';

    // Scores remain read-only; only separate review/verification metadata is recorded.
    if (activeRole === 'teacher') {
      cnvProfile.teacherReview = {
        status: 'reviewed',
        reviewedBy: user._id,
        reviewerName,
        reviewedAt: new Date(),
        notes: cleanNotes
      };
    } else if (activeRole === 'parent') {
      cnvProfile.parentReview = {
        status: 'acknowledged',
        reviewedBy: user._id,
        reviewerName,
        reviewedAt: new Date(),
        notes: cleanNotes
      };
    }

    await cnvProfile.save();

    await logAudit({
      userId: user._id,
      eventType: activeRole === 'teacher' ? 'TEACHER_REVIEWED_CNV_PROFILE' : 'PARENT_ACKNOWLEDGED_CNV_PROFILE',
      actorRole: activeRole,
      req,
      details: { studentId: String(studentId) }
    });

    return sendSuccess(res, 200, {
      studentId: String(studentId),
      teacherReview: cnvProfile.teacherReview,
      parentReview: cnvProfile.parentReview
    }, activeRole === 'teacher' ? 'Profile review verified and saved.' : 'Learning profile acknowledged.');
  } catch (err) {
    next(err);
  }
}

async function voiceTextToSpeech(req, res, next) {
  try {
    const { text, language = 'en' } = req.body || {};
    const audio = await synthesizeSpeech({ text, language });
    return sendSuccess(res, 200, audio);
  } catch (err) {
    next(err);
  }
}

async function voiceSpeechToText(req, res, next) {
  try {
    if (!req.file || !req.file.buffer) {
      throw new AppError('Audio recording file is required.', 400, 'MISSING_AUDIO');
    }
    const { language = 'unknown' } = req.body || {};
    const result = await transcribeSpeech({
      fileBuffer: req.file.buffer,
      filename: req.file.originalname || 'voice_answer.webm',
      mimeType: req.file.mimetype || 'audio/webm',
      language
    });
    return sendSuccess(res, 200, result);
  } catch (err) {
    next(err);
  }
}

async function translateAssessmentContent(req, res, next) {
  try {
    const { texts = [], targetLanguage = 'en', sourceLanguage = 'en' } = req.body || {};
    if (!Array.isArray(texts) || texts.length === 0) {
      throw new AppError('Texts array is required for translation.', 400, 'EMPTY_TRANSLATION_INPUT');
    }
    const result = await translateBatch({ texts, targetLanguage, sourceLanguage });
    return sendSuccess(res, 200, result);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  authorizeStudentProfileAccess,
  getAssessmentStatus,
  startOrResumeAssessment,
  submitAssessmentResponse,
  pauseAssessment,
  resumeAssessment,
  getPersonalizationProfile,
  reviewStudentProfile,
  voiceTextToSpeech,
  voiceSpeechToText,
  translateAssessmentContent
};
