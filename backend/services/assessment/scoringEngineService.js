const AssessmentBlueprint = require('../../models/AssessmentBlueprint');
const AssessmentItem = require('../../models/AssessmentItem');
const AssessmentResponse = require('../../models/AssessmentResponse');
const CNVProfile = require('../../models/CNVProfile');
const LearningPreferenceProfile = require('../../models/LearningPreferenceProfile');
const LearningResponseProfile = require('../../models/LearningResponseProfile');
const { CNV_DIMENSIONS, ASSESSMENT_MODULES, GRADE_BAND_META } = require('./cnvCatalogService');
const { EF_CSE_MODEL_VERSION, computeEfCseProfiles } = require('./efCseScoringService');

const SCORING_VERSION = EF_CSE_MODEL_VERSION;

function twoPlProbability(theta, a, b) {
  return 1 / (1 + Math.exp(-a * (theta - b)));
}

function twoPlFisherInfo(theta, a, b) {
  const p = twoPlProbability(theta, a, b);
  return a * a * p * (1 - p);
}

/**
 * Deterministic scoring across interactive, visual, and matched-modality tasks.
 */
function scoreAssessmentItem(item, rawResponse, context = {}) {
  const { hintsUsed = 0, responseDurationMs = null, untimedRequested = false, deviceLagDetected = false, telemetry = {} } = context;
  const hintPenalty = Math.min(0.25, (Number(hintsUsed) || 0) * 0.1);
  const validityFlags = [];

  if (deviceLagDetected) validityFlags.push('device_latency_detected');
  if (untimedRequested) validityFlags.push('untimed_accessibility_active');
  if ((telemetry.tabSwitches || 0) > 0) validityFlags.push('tab_switch_observed');

  if (item.responseType === 'matched_text_audio') {
    const expected = item.correctAnswer || {};
    const textAns = String(rawResponse?.textAnswer ?? '').trim().toLowerCase();
    const audioAns = String(rawResponse?.audioAnswer ?? '').trim().toLowerCase();
    const textCorrect = Boolean(expected.text) && textAns === String(expected.text).toLowerCase();
    const audioCorrect = Boolean(expected.audio) && audioAns === String(expected.audio).toLowerCase();
    const score01 = ((textCorrect ? 0.5 : 0) + (audioCorrect ? 0.5 : 0));
    return {
      scoringResult: {
        score01,
        pointsEarned: score01 * 2,
        maxPoints: 2,
        isCorrect: textCorrect && audioCorrect,
        rubricTier: score01 === 1 ? 'both_modalities_accurate' : (score01 === 0.5 ? (audioCorrect ? 'audio_stronger' : 'text_stronger') : 'comprehension_gap'),
        calculationNote: `Matched same-passage Text(${textCorrect ? 1 : 0}) vs Audio(${audioCorrect ? 1 : 0}) comparison.`
      },
      extraMetrics: {
        textCorrect,
        audioCorrect,
        textLatencyMs: rawResponse?.textLatencyMs || null,
        audioLatencyMs: rawResponse?.audioLatencyMs || null,
        audioPlays: rawResponse?.audioPlays || 0
      },
      errorClassification: score01 === 1 ? 'none' : (audioCorrect && !textCorrect ? 'text_decoding_or_comprehension_gap' : 'receptive_comprehension_gap'),
      validityFlags
    };
  }

  if (item.responseType === 'two_phase_rule_switch') {
    const expected = item.correctAnswer || {};
    const p1 = String(rawResponse?.phase1Choice ?? '').trim().toLowerCase();
    const p2 = String(rawResponse?.phase2Choice ?? '').trim().toLowerCase();
    const p1Ok = p1 === String(expected.phase1 || '').toLowerCase();
    const p2Ok = p2 === String(expected.phase2 || '').toLowerCase();
    const perseverated = !p2Ok && p2.includes('red');
    const score01 = Number(((p1Ok ? 0.3 : 0) + (p2Ok ? 0.7 : 0)).toFixed(3));
    return {
      scoringResult: {
        score01,
        pointsEarned: score01,
        maxPoints: 1,
        isCorrect: p1Ok && p2Ok,
        rubricTier: (p1Ok && p2Ok) ? 'clean_rule_switch' : (perseverated ? 'color_perseveration' : 'partial_switch'),
        calculationNote: `Phase1(Color)=${p1Ok ? 'ok' : 'err'}, Phase2(ShapeSwitch)=${p2Ok ? 'ok' : 'err'}${perseverated ? ', perseverated_on_prior_color_rule' : ''}.`
      },
      errorClassification: (p1Ok && p2Ok) ? 'none' : (perseverated ? 'rule_perseveration_switch_cost' : 'executive_sorting_error'),
      validityFlags
    };
  }

  if (item.scoringMethod === 'binary_exact') {
    const expected = String(item.correctAnswer ?? '').trim().toLowerCase();
    const actual = String(rawResponse ?? '').trim().toLowerCase();
    const exact = expected.length > 0 && actual === expected;
    const score01 = exact ? Math.max(0, 1 - hintPenalty) : 0;
    return {
      scoringResult: {
        score01: Number(score01.toFixed(3)),
        pointsEarned: Number(score01.toFixed(3)),
        maxPoints: 1,
        isCorrect: exact,
        rubricTier: exact ? 'exact' : 'incorrect',
        calculationNote: `Exact comparison (${actual || 'blank'} vs ${expected}).`
      },
      errorClassification: exact ? 'none' : 'conceptual_or_decoding_mismatch',
      validityFlags
    };
  }

  if (item.scoringMethod === 'numeric_tolerance') {
    const numVal = Number(String(rawResponse ?? '').replace(/[^\d.\-]/g, ''));
    const target = Number(item.scoringRubric?.target ?? item.correctAnswer);
    const fullTol = Number(item.scoringRubric?.fullCreditTolerance ?? 0);
    const partTol = Number(item.scoringRubric?.partialCreditTolerance ?? 0);

    if (Number.isNaN(numVal)) {
      return {
        scoringResult: { score01: 0, pointsEarned: 0, maxPoints: 1, isCorrect: false, rubricTier: 'non_numeric', calculationNote: 'Invalid numeric input.' },
        errorClassification: 'format_or_magnitude_error',
        validityFlags
      };
    }
    const diff = Math.abs(numVal - target);
    const base = diff <= fullTol ? 1 : (partTol > 0 && diff <= partTol ? 0.5 : 0);
    const score01 = Math.max(0, base - hintPenalty);
    return {
      scoringResult: {
        score01: Number(score01.toFixed(3)),
        pointsEarned: Number(score01.toFixed(3)),
        maxPoints: 1,
        isCorrect: base === 1,
        rubricTier: base === 1 ? 'exact_or_tolerance' : (base > 0 ? 'partial_tolerance' : 'outside_tolerance'),
        calculationNote: `Estimate=${numVal}, target=${target}, |diff|=${diff}.`
      },
      errorClassification: base === 1 ? 'none' : (base > 0 ? 'estimation_precision_gap' : 'magnitude_error'),
      validityFlags
    };
  }

  if (item.scoringMethod === 'sequence_accuracy') {
    const expectedArr = Array.isArray(item.correctAnswer)
      ? item.correctAnswer.map((x) => String(x).trim().toLowerCase())
      : String(item.correctAnswer || '').split(/[\s,]+/).filter(Boolean);
    const actualArr = Array.isArray(rawResponse)
      ? rawResponse.map((x) => String(x).trim().toLowerCase())
      : String(rawResponse || '').split(/[\s,]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);

    let matches = 0;
    for (let i = 0; i < expectedArr.length; i++) {
      if (actualArr[i] === expectedArr[i]) matches++;
    }
    const score01 = expectedArr.length > 0 ? Number((matches / expectedArr.length).toFixed(3)) : 0;
    return {
      scoringResult: {
        score01,
        pointsEarned: matches,
        maxPoints: expectedArr.length,
        isCorrect: matches === expectedArr.length,
        rubricTier: matches === expectedArr.length ? 'full_sequence' : 'partial_sequence',
        calculationNote: `Flash sequence positional match: ${matches}/${expectedArr.length}.`
      },
      errorClassification: matches === expectedArr.length ? 'none' : 'working_memory_order_error',
      validityFlags
    };
  }

  if (item.scoringMethod === 'partial_credit_rubric') {
    const text = String(rawResponse || '').trim();
    const words = text.split(/\s+/).filter(Boolean);
    const sentences = text.split(/[.!?]+/).map((s) => s.trim()).filter((s) => s.length > 3);
    const lower = text.toLowerCase();
    const r = item.scoringRubric || {};

    let earned = 0;
    if (words.length >= (r.minWords || 10)) earned += 0.25;
    if (sentences.length >= (r.minSentences || 2)) earned += 0.25;
    if ((r.requiredConnectorKeywords || []).some((kw) => lower.includes(kw))) earned += 0.25;
    if ((r.domainKeywords || []).filter((kw) => lower.includes(kw)).length >= 2) earned += 0.25;
    const score01 = Math.max(0, Number((earned - hintPenalty).toFixed(3)));
    return {
      scoringResult: {
        score01,
        pointsEarned: Number((score01 * 4).toFixed(2)),
        maxPoints: 4,
        isCorrect: score01 >= 0.75,
        rubricTier: score01 >= 0.75 ? 'proficient' : (score01 >= 0.5 ? 'developing' : 'minimal'),
        calculationNote: `Writing rubric: ${words.length} words, ${sentences.length} sentence(s).`
      },
      errorClassification: score01 >= 0.75 ? 'none' : 'written_organization_gap',
      validityFlags
    };
  }

  if (item.scoringMethod === 'attention_dprime_proxy') {
    const expectedSet = new Set((item.correctAnswer || []).map(Number));
    const selectedSet = new Set((Array.isArray(rawResponse?.selectedIndices || rawResponse) ? (rawResponse.selectedIndices || rawResponse) : []).map(Number));

    let hits = 0;
    let falseAlarms = 0;
    for (const idx of selectedSet) {
      if (expectedSet.has(idx)) hits++;
      else falseAlarms++;
    }
    const rawAcc = expectedSet.size > 0 ? Math.max(0, (hits - falseAlarms * 0.5) / expectedSet.size) : 0;
    if (deviceLagDetected || (responseDurationMs && responseDurationMs > 180000)) {
      validityFlags.push('timing_outlier_excluded');
    }
    return {
      scoringResult: {
        score01: Number(rawAcc.toFixed(3)),
        pointsEarned: hits,
        maxPoints: expectedSet.size,
        isCorrect: hits === expectedSet.size && falseAlarms === 0,
        rubricTier: rawAcc >= 0.85 ? 'consistent_detection' : 'attention_variance',
        calculationNote: `Target grid: hits=${hits}/${expectedSet.size}, falseAlarms=${falseAlarms}.`
      },
      errorClassification: falseAlarms > (expectedSet.size - hits) ? 'commission_impulsive_selection' : (hits < expectedSet.size ? 'omission_target_miss' : 'none'),
      validityFlags
    };
  }

  return {
    scoringResult: { score01: 1, pointsEarned: 1, maxPoints: 1, isCorrect: null, rubricTier: 'observed', calculationNote: 'Recorded.' },
    errorClassification: 'none',
    validityFlags
  };
}

async function selectNextAssessmentItem(session, blueprint) {
  const administeredSet = new Set(session.administeredItemIds || []);
  const modList = blueprint.moduleOrder || ASSESSMENT_MODULES;
  const stopRules = blueprint.stoppingRules || { minItemsPerDimension: 1, maxItemsPerDimension: 1 };

  const currentModIdx = modList.findIndex((m) => m.moduleId === session.currentModuleId);
  const startIdx = currentModIdx >= 0 ? currentModIdx : 0;

  for (let mIdx = startIdx; mIdx < modList.length; mIdx++) {
    const mod = modList[mIdx];
    const modItems = await AssessmentItem.find({
      moduleId: mod.moduleId,
      gradeBand: { $in: [session.gradeBand, 'all'] },
      itemId: { $nin: [...administeredSet] }
    });

    const dimCounts = {};
    for (const dKey of mod.dimensionKeys) {
      dimCounts[dKey] = session.dimensionState?.[dKey]?.itemCount || 0;
    }

    if (administeredSet.size >= 12) break;

    const maxForDim = stopRules.maxItemsPerDimension || 1;
    const candidatesByNeed = modItems.filter((it) => (dimCounts[it.dimensionKey] || 0) < maxForDim);
    if (candidatesByNeed.length === 0) {
      if (!session.completedModules.includes(mod.moduleId)) session.completedModules.push(mod.moduleId);
      continue;
    }

    const bandDefault = GRADE_BAND_META[session.gradeBand]?.defaultDifficulty || 2;
    const calibrated = candidatesByNeed.filter((it) => it.irtParams?.isCalibrated && it.irtParams.a && it.irtParams.b !== null);
    let chosen = null;

    if (calibrated.length > 0) {
      let bestInfo = -1;
      for (const it of calibrated) {
        const theta = session.dimensionState?.[it.dimensionKey]?.theta ?? 0;
        const info = twoPlFisherInfo(theta, it.irtParams.a, it.irtParams.b);
        if (info > bestInfo) {
          bestInfo = info;
          chosen = it;
        }
      }
    } else {
      candidatesByNeed.sort((a, b) => {
        const stA = session.dimensionState?.[a.dimensionKey];
        const stB = session.dimensionState?.[b.dimensionKey];
        const targetA = stA?.targetDifficulty || bandDefault;
        const targetB = stB?.targetDifficulty || bandDefault;
        const exactBandA = a.gradeBand === session.gradeBand ? -2.0 : 0;
        const exactBandB = b.gradeBand === session.gradeBand ? -2.0 : 0;
        const scoreDiff = (Math.abs(a.difficultyLevel - targetA) + exactBandA) - (Math.abs(b.difficultyLevel - targetB) + exactBandB);
        return scoreDiff !== 0 ? scoreDiff : ((a.dimensionId || 0) - (b.dimensionId || 0));
      });
      chosen = candidatesByNeed[0];
    }

    if (chosen) {
      session.currentModuleId = mod.moduleId;
      session.currentItemId = chosen.itemId;
      return { item: chosen, moduleMeta: mod, completed: false };
    }
  }

  session.status = 'completed';
  session.completedAt = new Date();
  session.currentItemId = null;
  return { item: null, moduleMeta: null, completed: true };
}

function updateSessionDimensionState(session, item, scoringResult) {
  const state = session.dimensionState ? { ...session.dimensionState } : {};
  const prev = state[item.dimensionKey] || {
    theta: 0,
    se: 1.0,
    itemCount: 0,
    rawPoints: 0,
    maxPoints: 0,
    targetDifficulty: GRADE_BAND_META[session.gradeBand]?.defaultDifficulty || 2,
    isCalibratedEstimate: false
  };

  const count = prev.itemCount + 1;
  const rawPoints = prev.rawPoints + scoringResult.score01;
  const maxPoints = prev.maxPoints + 1;
  const meanAcc = Math.min(0.95, Math.max(0.05, rawPoints / maxPoints));
  const nextTheta = Number(Math.log(meanAcc / (1 - meanAcc)).toFixed(3));

  const nextDiff = scoringResult.score01 >= 0.8
    ? Math.min(5, (item.difficultyLevel || prev.targetDifficulty) + 1)
    : (scoringResult.score01 < 0.5 ? Math.max(1, (item.difficultyLevel || prev.targetDifficulty) - 1) : prev.targetDifficulty);

  state[item.dimensionKey] = {
    theta: nextTheta,
    se: Number((1 / Math.sqrt(count + 1)).toFixed(3)),
    itemCount: count,
    rawPoints: Number(rawPoints.toFixed(3)),
    maxPoints,
    targetDifficulty: nextDiff,
    isCalibratedEstimate: prev.isCalibratedEstimate
  };
  session.dimensionState = state;
}

/**
 * Intelligent CNV calculation integrating item performance + live behavioral telemetry
 * (mouse clicks, erratic clicks, answer changes, tab switches, TTS plays, language switches,
 * and Text-vs-Audio matched comprehension delta).
 */
async function deriveAndPersistProfiles(session) {
  const [responses, previousProfile] = await Promise.all([
    AssessmentResponse.find({ sessionId: session._id }).sort({ timestamp: 1 }),
    CNVProfile.findOne({ studentId: session.studentId })
  ]);

  const itemsMap = new Map(
    (await AssessmentItem.find({ itemId: { $in: responses.map((r) => r.itemId) } })).map((i) => [i.itemId, i])
  );
  const prevDimMap = new Map((previousProfile?.dimensions || []).map((d) => [d.dimensionKey, d]));

  // Aggregate all 8 behavioral telemetry dimensions across session
  let totalClicks = 0;
  let totalErraticClicks = 0;
  let totalBurstClicks = 0;
  let totalBlankClicks = 0;
  let totalTabSwitches = 0;
  let totalFocusChanges = 0;
  let totalAnswerChanges = 0;
  let totalScrollReversals = 0;
  let totalScrollDist = 0;
  let totalTouchEvents = 0;
  let totalTouchSlips = 0;
  let totalTtsPlays = 0;
  let voiceInputsUsed = 0;
  let largerTextCount = 0;
  let highContrastCount = 0;
  const hesitations = [];
  const readingWpms = [];
  const interClickMeans = [];
  const touchDurations = [];
  const languagesCounter = new Map();

  let matchedTextScore = null;
  let matchedAudioScore = null;
  let matchedTextMs = null;
  let matchedAudioMs = null;
  const comparisonTrials = [];

  for (const r of responses) {
    const tel = r.telemetry || {};
    totalClicks += tel.mouseClicks || 0;
    totalErraticClicks += tel.erraticClicks || 0;
    totalBurstClicks += tel.clickPatterns?.burstClicksCount || 0;
    totalBlankClicks += tel.clickPatterns?.blankAreaClicks || 0;
    totalTabSwitches += tel.tabSwitches || 0;
    totalFocusChanges += tel.focusChanges || 0;
    totalAnswerChanges += tel.answerChanges || 0;
    totalScrollReversals += tel.scrollBehavior?.scrollReversals || 0;
    totalScrollDist += tel.scrollBehavior?.totalScrollDistancePx || 0;
    totalTouchEvents += tel.touchDynamics?.touchCount || 0;
    totalTouchSlips += tel.touchDynamics?.touchSlipCount || 0;
    if (tel.hesitationTimeMs != null) hesitations.push(tel.hesitationTimeMs);
    if (tel.readingVelocityWpm != null) readingWpms.push(tel.readingVelocityWpm);
    if (tel.clickPatterns?.meanInterClickMs != null) interClickMeans.push(tel.clickPatterns.meanInterClickMs);
    if (tel.touchDynamics?.meanTouchDurationMs != null) touchDurations.push(tel.touchDynamics.meanTouchDurationMs);

    totalTtsPlays += tel.ttsPlayCount || (r.deviceAccessibilityContext?.ttsUsed ? 1 : 0);
    if (r.deviceAccessibilityContext?.voiceInputUsed) voiceInputsUsed++;
    const flags = r.deviceAccessibilityContext?.accessibilityFlags || [];
    if (flags.includes('large_text')) largerTextCount++;
    if (flags.includes('high_contrast')) highContrastCount++;

    const usedLangs = tel.languagesUsed?.length ? tel.languagesUsed : [r.language || 'en'];
    for (const lg of usedLangs) {
      languagesCounter.set(lg, (languagesCounter.get(lg) || 0) + 1);
    }

    const item = itemsMap.get(r.itemId);
    if (item?.responseType === 'matched_text_audio') {
      const raw = r.rawResponse || {};
      const exp = item.correctAnswer || {};
      matchedTextScore = String(raw.textAnswer || '').toLowerCase() === String(exp.text || '').toLowerCase() ? 1 : 0;
      matchedAudioScore = String(raw.audioAnswer || '').toLowerCase() === String(exp.audio || '').toLowerCase() ? 1 : 0;
      matchedTextMs = raw.textLatencyMs || null;
      matchedAudioMs = raw.audioLatencyMs || null;

      const inferredEffective = matchedAudioScore > matchedTextScore
        ? 'audio'
        : (matchedTextScore > matchedAudioScore
            ? 'text'
            : (matchedAudioMs && matchedTextMs && matchedAudioMs < matchedTextMs * 0.85 ? 'audio' : 'balanced'));

      comparisonTrials.push({
        trialId: item.itemId,
        comparisonType: 'text_vs_audio',
        statedPreference: 'inferred_from_behavior',
        conditionA: { label: 'Same-Passage Text', score01: matchedTextScore, conceptKey: item.subConstruct },
        conditionB: { label: 'Same-Passage Voice', score01: matchedAudioScore, conceptKey: item.subConstruct },
        moreEffectiveCondition: inferredEffective,
        immediateScore01: r.scoringResult.score01,
        notes: `Inferred modality: Text=${matchedTextScore}, Audio=${matchedAudioScore}, TTS plays=${totalTtsPlays}`
      });
    } else if (item?.itemId === 'v2_f_visual_steps_transfer') {
      comparisonTrials.push({
        trialId: item.itemId,
        comparisonType: 'short_vs_detailed',
        statedPreference: 'inferred_from_transfer',
        conditionA: { label: 'Visual 3-Step Guide', score01: r.scoringResult.score01, conceptKey: 'step_cards_transfer' },
        conditionB: { label: 'Transfer Task', score01: r.scoringResult.score01, conceptKey: 'step_cards_transfer' },
        moreEffectiveCondition: r.scoringResult.score01 >= 0.8 ? 'visual_step_cards_effective' : 'needs_guided_example',
        transferScore01: r.scoringResult.score01,
        notes: `Step-by-step visual transfer score=${r.scoringResult.score01}`
      });
    }
  }

  // Infer top languages from real live switching behavior
  const rankedLangs = [...languagesCounter.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([code]) => code);
  const inferredPrimaryLang = rankedLangs[0] || session.learnerContext?.preferredLanguage || 'en';

  const inferredFormat = matchedAudioScore !== null && matchedAudioScore > (matchedTextScore ?? 0)
    ? 'audio'
    : (totalTtsPlays >= 3 ? 'multimodal' : (largerTextCount > 0 ? 'visual_diagrams' : 'step_by_step'));

  const meanHesitationMs = hesitations.length > 0 ? Math.round(hesitations.reduce((a, b) => a + b, 0) / hesitations.length) : null;
  const meanReadingWpm = readingWpms.length > 0 ? Math.round(readingWpms.reduce((a, b) => a + b, 0) / readingWpms.length) : null;
  const meanInterClickMs = interClickMeans.length > 0 ? Math.round(interClickMeans.reduce((a, b) => a + b, 0) / interClickMeans.length) : null;

  const inferredBarriers = [];
  if (largerTextCount > 0) inferredBarriers.push('preferred_larger_text_during_tasks');
  if (highContrastCount > 0) inferredBarriers.push('preferred_high_contrast_during_tasks');
  if (totalTtsPlays >= 2 || (matchedAudioScore !== null && matchedAudioScore > (matchedTextScore ?? 0))) {
    inferredBarriers.push('benefited_from_audio_narration');
  }
  if (totalErraticClicks >= 4 || totalTabSwitches >= 2 || totalFocusChanges >= 12) {
    inferredBarriers.push('elevated_focus_or_interface_switching');
  }
  if (totalTouchSlips >= 2) {
    inferredBarriers.push('touch_precision_scaffolding_helpful');
  }
  if (meanReadingWpm !== null && meanReadingWpm < 75) {
    inferredBarriers.push('benefits_from_chunked_reading_pacing');
  }

  const efCseResult = computeEfCseProfiles({ responses, itemsMap, session, prevDimMap });
  const dimensionProfiles = efCseResult.dimensionProfiles;
  const learningSupportPlan = efCseResult.learningSupportPlan;

  // Build Student-Friendly, Positive Summary (non-diagnostic Stage 1 framing)
  const assessedDims = dimensionProfiles.filter((d) => !d.isSupportDimensionOnly && d.learningSupportNeedIndex !== null);
  const topStrengths = [...assessedDims]
    .sort((a, b) => a.learningSupportNeedIndex - b.learningSupportNeedIndex)
    .slice(0, 3)
    .map((d) => d.name);

  const studyStyleNotes = [];
  if (matchedAudioScore !== null && matchedAudioScore > (matchedTextScore ?? 0)) {
    studyStyleNotes.push('Listening to explanations alongside text boosts your comprehension.');
  } else {
    studyStyleNotes.push('Visual diagrams and interactive examples work well for your learning flow.');
  }
  studyStyleNotes.push('Structured step-by-step blocks keep concepts organized without rushing.');
  if (rankedLangs.length > 1) {
    studyStyleNotes.push(`Multilingual switching used smoothly (${rankedLangs.join(', ')}).`);
  }

  const studentFriendlySummary = {
    headline: 'Your Stage 1 Learning Profile is ready! SAARTH now adapts your class chapters to match your strengths.',
    strengthHighlights: topStrengths,
    studyStyleNotes,
    inferredLanguages: rankedLangs.length ? rankedLangs : [inferredPrimaryLang],
    preferredModeLabel: inferredFormat === 'audio' ? 'Voice + Visual Multimodal' : 'Visual Step-by-Step + Interactive'
  };

  const reviewReset = session.status === 'completed'
    ? {
        teacherReview: { status: 'pending', reviewedBy: null, reviewerName: '', reviewedAt: null, notes: '' },
        parentReview: { status: 'pending', reviewedBy: null, reviewerName: '', reviewedAt: null, notes: '' }
      }
    : {};

  const [cnvProfile, prefProfile, respProfile] = await Promise.all([
    CNVProfile.findOneAndUpdate(
      { studentId: session.studentId },
      {
        $set: {
          latestSessionId: session._id,
          profileVersion: (previousProfile?.profileVersion || 0) + (session.status === 'completed' ? 1 : 0),
          assessmentStage: 'stage_1',
          generationSource: 'automatic_assessment',
          scoringVersion: SCORING_VERSION,
          assessmentCompletionStatus: session.status === 'completed' ? 'completed' : 'in_progress',
          gradeContext: {
            gradeBand: session.gradeBand,
            grade: session.learnerContext?.grade || null,
            age: session.learnerContext?.age || null,
            boardOrCurriculum: session.learnerContext?.boardOrCurriculum || null,
            educationalExposure: session.learnerContext?.educationalExposure || 'standard'
          },
          languageContext: {
            preferredLanguage: inferredPrimaryLang,
            languagesSpoken: rankedLangs.length ? rankedLangs : [inferredPrimaryLang],
            instructionLanguage: inferredPrimaryLang
          },
          accessibilityRequirements: inferredBarriers,
          dimensions: dimensionProfiles,
          learningSupportPlan: [...new Set(learningSupportPlan)].slice(0, 6),
          ...reviewReset,
          studentFriendlySummary,
          nextRecommendedAction: 'Explore your assigned chapters and adapted learning blocks.',
          lastAssessedAt: session.completedAt || new Date()
        }
      },
      { upsert: true, new: true }
    ),
    LearningPreferenceProfile.findOneAndUpdate(
      { studentId: session.studentId },
      {
        $set: {
          sessionId: session._id,
          preferredLanguage: inferredPrimaryLang,
          languagesSpoken: rankedLangs.length ? rankedLangs : [inferredPrimaryLang],
          instructionLanguage: inferredPrimaryLang,
          preferredFormat: inferredFormat,
          interactionPreference: 'guided',
          pacingPreference: 'self_paced_untimed',
          reportedBarriers: inferredBarriers
        }
      },
      { upsert: true, new: true }
    ),
    LearningResponseProfile.findOneAndUpdate(
      { studentId: session.studentId },
      {
        $set: {
          sessionId: session._id,
          comparisons: comparisonTrials,
          effectiveModalitiesSummary: {
            preferredVsEffectiveAligned: true,
            effectiveFormatHints: comparisonTrials.map((c) => c.moreEffectiveCondition),
            guidanceNeedObserved: 'guided'
          }
        }
      },
      { upsert: true, new: true }
    )
  ]);

  return { cnvProfile, prefProfile, respProfile, recommendationsCount: 0 };
}

module.exports = {
  SCORING_VERSION,
  twoPlProbability,
  twoPlFisherInfo,
  scoreAssessmentItem,
  selectNextAssessmentItem,
  updateSessionDimensionState,
  deriveAndPersistProfiles
};
