const { CNV_DIMENSIONS } = require('./cnvCatalogService');

const EF_CSE_MODEL_VERSION = 'EF-CSE-v1.0-provisional';
const MIN_SUFFICIENCY_CONFIDENCE = 0.28;

/**
 * Provisional log-normal latency reference parameters (ms -> log(ms)) grouped by
 * grade band, task type, and interaction modality.
 * Explicitly provisional pilot estimates; never claimed as standardized clinical norms.
 */
const GRADE_LOG_OFFSET = {
  classes_1_2: 0.38,
  classes_3_5: 0.20,
  classes_6_8: 0.0,
  classes_9_10: -0.08,
  classes_11_12: -0.15,
  adults: -0.18
};

const TASK_BASE_LOG_MS = {
  phonological_manipulation: { mu: 9.45, sigma: 0.65 },
  reading_passage_mcq: { mu: 10.35, sigma: 0.60 },
  word_nonword_decoding: { mu: 9.55, sigma: 0.62 },
  written_expression_rubric: { mu: 10.65, sigma: 0.68 },
  number_line_estimation: { mu: 9.35, sigma: 0.65 },
  math_word_problem: { mu: 10.15, sigma: 0.65 },
  sequence_memory: { mu: 9.85, sigma: 0.58 },
  rule_switch_executive: { mu: 9.75, sigma: 0.62 },
  target_detection_attention: { mu: 9.90, sigma: 0.60 },
  familiar_processing_speed: { mu: 9.15, sigma: 0.58 },
  pattern_rule_discovery: { mu: 9.80, sigma: 0.65 },
  spatial_rotation_diagram: { mu: 9.65, sigma: 0.65 },
  instructional_comparison: { mu: 10.10, sigma: 0.62 }
};

const MODALITY_LOG_OFFSET = {
  interactive: 0.0,
  text: 0.0,
  visual: -0.05,
  audio: 0.18,
  voice: 0.25
};

function clamp01(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function getNormalizationParams(gradeBand = 'classes_6_8', taskType = 'word_nonword_decoding', modality = 'interactive') {
  const base = TASK_BASE_LOG_MS[taskType] || { mu: 9.7, sigma: 0.65 };
  const gOff = GRADE_LOG_OFFSET[gradeBand] ?? 0;
  const mOff = MODALITY_LOG_OFFSET[modality] ?? 0;
  return {
    mu: Number((base.mu + gOff + mOff).toFixed(4)),
    sigma: base.sigma,
    provenance: 'provisional_pilot_v1'
  };
}

/**
 * z_t = (ln(t) - mu[g,i,m]) / sigma[g,i,m]
 * Safely excludes zero, negative, missing, interrupted, or device-lagged timings.
 */
function normalizeResponseTime({
  responseDurationMs,
  instructionTimeMs = 0,
  gradeBand = 'classes_6_8',
  taskType = 'word_nonword_decoding',
  modality = 'interactive',
  interrupted = false,
  deviceLagDetected = false,
  tabSwitches = 0
}) {
  if (interrupted) return { valid: false, z: null, reason: 'task_interrupted' };
  if (deviceLagDetected) return { valid: false, z: null, reason: 'device_latency_detected' };
  if ((Number(tabSwitches) || 0) >= 3) return { valid: false, z: null, reason: 'excessive_tab_switching_noise' };
  if (responseDurationMs == null || !Number.isFinite(Number(responseDurationMs))) {
    return { valid: false, z: null, reason: 'missing_response_time' };
  }

  const rawMs = Number(responseDurationMs);
  if (rawMs <= 0 || rawMs > 600000) {
    return { valid: false, z: null, reason: 'out_of_bounds_response_time' };
  }

  const instMs = Math.max(0, Number(instructionTimeMs) || 0);
  const effectiveT = Math.max(500, rawMs - Math.min(rawMs * 0.7, instMs));
  const params = getNormalizationParams(gradeBand, taskType, modality);
  const z = Number(((Math.log(effectiveT) - params.mu) / params.sigma).toFixed(3));

  return {
    valid: true,
    effectiveMs: effectiveT,
    z,
    params
  };
}

/**
 * Distinct EF-CSE evidence specification for each of the 12 CNVs.
 * Weights are configurable provisional hypotheses (never clinical norms).
 */
const CNV_EVIDENCE_SPECS = {
  phonologicalProcessing: {
    primaryDimKey: 'phonologicalProcessing',
    secondaryTaskTypes: ['reading_passage_mcq'],
    weights: { perf: 0.60, beh: 0.20, learn: 0.20 },
    supportsBehSignals: ['latency', 'replays']
  },
  languageComprehension: {
    primaryDimKey: 'languageComprehension',
    secondaryTaskTypes: ['written_expression_rubric', 'word_nonword_decoding'],
    weights: { perf: 0.56, beh: 0.22, learn: 0.22 },
    supportsBehSignals: ['latency', 'replays', 'scroll_rechecks']
  },
  readingAndDecoding: {
    primaryDimKey: 'readingAndDecoding',
    secondaryTaskTypes: ['reading_passage_mcq'],
    weights: { perf: 0.58, beh: 0.24, learn: 0.18 },
    supportsBehSignals: ['reading_velocity', 'latency', 'scroll_rechecks']
  },
  writtenExpression: {
    primaryDimKey: 'writtenExpression',
    secondaryTaskTypes: [],
    weights: { perf: 0.62, beh: 0.20, learn: 0.18 },
    supportsBehSignals: ['latency', 'revisions']
  },
  numericalProcessing: {
    primaryDimKey: 'numericalProcessing',
    secondaryTaskTypes: ['instructional_comparison'],
    weights: { perf: 0.64, beh: 0.18, learn: 0.18 },
    supportsBehSignals: ['latency', 'revisions']
  },
  workingMemory: {
    primaryDimKey: 'workingMemory',
    secondaryTaskTypes: ['instructional_comparison', 'math_word_problem'],
    weights: { perf: 0.58, beh: 0.24, learn: 0.18 },
    supportsBehSignals: ['latency', 'replays', 'uncertain_clicks']
  },
  attentionRegulation: {
    primaryDimKey: 'attentionRegulation',
    secondaryTaskTypes: ['familiar_processing_speed'],
    weights: { perf: 0.52, beh: 0.30, learn: 0.18 },
    supportsBehSignals: ['multi_task_tabs', 'burst_clicks', 'latency']
  },
  executiveFunction: {
    primaryDimKey: 'executiveFunction',
    secondaryTaskTypes: ['sequence_memory', 'math_word_problem'],
    weights: { perf: 0.56, beh: 0.24, learn: 0.20 },
    supportsBehSignals: ['revisions', 'impulsive_latency']
  },
  processingSpeedAndAutomaticity: {
    primaryDimKey: 'processingSpeedAndAutomaticity',
    secondaryTaskTypes: ['target_detection_attention'],
    weights: { perf: 0.48, beh: 0.38, learn: 0.14 },
    supportsBehSignals: ['latency_with_accuracy']
  },
  fluidReasoningAndTransfer: {
    primaryDimKey: 'fluidReasoningAndTransfer',
    secondaryTaskTypes: ['instructional_comparison'],
    weights: { perf: 0.60, beh: 0.18, learn: 0.22 },
    supportsBehSignals: ['latency', 'strategy_switch']
  },
  visualSpatialProcessing: {
    primaryDimKey: 'visualSpatialProcessing',
    secondaryTaskTypes: ['number_line_estimation', 'pattern_rule_discovery'],
    weights: { perf: 0.64, beh: 0.18, learn: 0.18 },
    supportsBehSignals: ['latency']
  },
  sensoryAndAccessSupport: {
    primaryDimKey: 'sensoryAndAccessSupport',
    secondaryTaskTypes: ['reading_passage_mcq'],
    weights: { perf: 0.20, beh: 0.25, learn: 0.55 },
    supportsBehSignals: ['accessibility_toggles', 'audio_preference', 'tts_replays']
  }
};

function isResponseAnswered(resp) {
  if (!resp) return false;
  const raw = resp.rawResponse;
  if (raw === null || raw === undefined) return false;
  if (typeof raw === 'string' && raw.trim() === '') return false;
  if (Array.isArray(raw) && raw.length === 0) return false;
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    if ('textAnswer' in raw && !raw.textAnswer && !raw.audioAnswer) return false;
    if ('phase1Choice' in raw && !raw.phase1Choice && !raw.phase2Choice) return false;
    if ('selectedIndices' in raw && (!Array.isArray(raw.selectedIndices) || raw.selectedIndices.length === 0)) return false;
  }
  return resp.scoringResult && resp.scoringResult.isCorrect !== undefined;
}

/**
 * Evaluates all 12 CNVs via Evidence-Fusion Cognitive Support Estimation (EF-CSE):
 * E_k = [P_k, B_k, L_k, C_k]
 * w_j = r_j * q_j * c_j
 * R_k = sum(w_j * e_j) / sum(w_j)
 * LSNI_k = 100 * R_k  (null if insufficient evidence!)
 * Q_k = Coverage_k * Reliability_k
 */
function computeEfCseProfiles({ responses = [], itemsMap = new Map(), session = {}, prevDimMap = new Map() }) {
  const sessionTabTotal = responses.reduce((s, r) => s + (r.telemetry?.tabSwitches || 0), 0);
  const multiTaskTabsObserved = responses.filter((r) => (r.telemetry?.tabSwitches || 0) >= 1).length >= 2;

  const dimensionResults = [];
  const learningSupportPlan = [];
  const comparisonsSummary = {
    matchedTextScore: null,
    matchedAudioScore: null,
    totalTtsPlays: 0,
    voiceInputsUsed: 0,
    largerTextCount: 0,
    highContrastCount: 0
  };

  for (const r of responses) {
    const tel = r.telemetry || {};
    const acc = r.deviceAccessibilityContext || {};
    comparisonsSummary.totalTtsPlays += tel.ttsPlayCount || (acc.ttsUsed ? 1 : 0);
    if (acc.voiceInputUsed) comparisonsSummary.voiceInputsUsed += 1;
    if ((acc.accessibilityFlags || []).includes('large_text')) comparisonsSummary.largerTextCount += 1;
    if ((acc.accessibilityFlags || []).includes('high_contrast')) comparisonsSummary.highContrastCount += 1;
    const item = itemsMap.get(r.itemId);
    if (item?.responseType === 'matched_text_audio' && isResponseAnswered(r)) {
      const exp = item.correctAnswer || {};
      const raw = r.rawResponse || {};
      comparisonsSummary.matchedTextScore = String(raw.textAnswer || '').trim().toLowerCase() === String(exp.text || '').toLowerCase() ? 1 : 0;
      comparisonsSummary.matchedAudioScore = String(raw.audioAnswer || '').trim().toLowerCase() === String(exp.audio || '').toLowerCase() ? 1 : 0;
    }
  }

  for (const dim of CNV_DIMENSIONS) {
    const spec = CNV_EVIDENCE_SPECS[dim.dimensionKey];
    const observations = []; // { category: 'P'|'B'|'L', r_j, q_j, c_j, e_j, note }
    const excludedObservations = [];
    const supportingTaskIds = new Set();
    const contextualModalityNotes = [];
    const contextualInterruptionsExcluded = [];
    const behSignalsList = [];
    const learnSignalsList = [];
    const latencyZs = [];

    // Filter candidate responses relevant to this CNV
    const relevantResponses = responses.filter((r) => {
      const item = itemsMap.get(r.itemId);
      if (r.dimensionKey === dim.dimensionKey) return true;
      if (item && spec.secondaryTaskTypes.includes(item.taskType)) return true;
      return false;
    });

    let validPrimaryCount = 0;
    let validSecondaryCount = 0;
    const answeredTaskScores = [];

    for (const r of relevantResponses) {
      const item = itemsMap.get(r.itemId);
      const isPrimary = r.dimensionKey === dim.dimensionKey;
      const rRel = isPrimary ? 1.0 : 0.45;
      const answered = isResponseAnswered(r);

      if (!answered) {
        excludedObservations.push({
          source: r.itemId,
          reason: 'Unanswered or incomplete task excluded so missing data never becomes a 0 or deficit score.'
        });
        continue;
      }

      if (r.interrupted) {
        contextualInterruptionsExcluded.push(`${r.itemId}: session interruption noted`);
      }

      const taskType = item?.taskType || 'word_nonword_decoding';
      const difficulty = r.taskComplexity || item?.difficultyLevel || 2;
      const modality = r.modality || (r.deviceAccessibilityContext?.voiceInputUsed ? 'voice' : (r.deviceAccessibilityContext?.ttsUsed ? 'audio' : 'interactive'));
      const telAvailable = r.telemetryAvailable !== false && Boolean(r.telemetry);
      const hasLag = Boolean(r.validityFlags?.includes('device_latency_detected'));
      const contextC = clamp01(
        (r.interrupted ? 0.50 : 1.0) *
        (hasLag ? 0.72 : 1.0) *
        (r.language && r.language !== 'en' && r.deviceAccessibilityContext?.voiceInputUsed ? 0.90 : 1.0)
      );

      if (isPrimary) validPrimaryCount += 1;
      else validSecondaryCount += 1;
      supportingTaskIds.add(r.itemId);

      // ----- 1. Direct Performance Evidence (P_k) -----
      let rawTaskScore01 = clamp01(r.scoringResult?.score01 ?? 0);
      if (dim.dimensionKey === 'readingAndDecoding' && !isPrimary && item?.responseType === 'matched_text_audio' && comparisonsSummary.matchedTextScore !== null) {
        rawTaskScore01 = comparisonsSummary.matchedTextScore;
      }
      answeredTaskScores.push(rawTaskScore01);

      const responseQuality = r.responseQuality != null
        ? clamp01(r.responseQuality)
        : (rawTaskScore01 >= 0.85 ? 0.92 : (rawTaskScore01 > 0 ? 0.65 : 0.35));

      const improvement01 = clamp01(r.improvementAfterFeedback || 0);
      const diffFloor = 0.03 * Math.max(0, difficulty - 1); // higher complexity softens strict perfection/error extremes
      let ePerf;
      if (dim.dimensionKey === 'sensoryAndAccessSupport') {
        // Sensory & Access Support treats accuracy only as minor transfer context, NEVER as cognitive deficit
        ePerf = clamp01(0.18 + (1 - rawTaskScore01) * 0.35);
      } else if (rawTaskScore01 >= 0.99) {
        // Correct answer does NOT imply 0/100 support need: account for quality & effort floor
        ePerf = clamp01(0.05 + diffFloor * 0.4 + (1 - responseQuality) * 0.18);
      } else if (rawTaskScore01 <= 0.01) {
        // Incorrect answer on hard item with contextual factors/improvement does NOT imply 100/100
        ePerf = clamp01(0.84 - (difficulty - 1) * 0.045 - improvement01 * 0.18);
      } else {
        ePerf = clamp01((1 - rawTaskScore01) * 0.80 + diffFloor * 0.25 - improvement01 * 0.12);
      }

      const qPerf = clamp01((isPrimary ? 0.88 : 0.72) * (0.85 + 0.15 * responseQuality));
      observations.push({
        category: 'P',
        r_j: rRel * spec.weights.perf,
        q_j: qPerf,
        c_j: contextC,
        e_j: ePerf,
        note: `${r.itemId} score=${rawTaskScore01.toFixed(2)}, diff=${difficulty}`
      });

      // ----- 2. Task-Normalized Behavioural Telemetry (B_k) — max 1 collapsed observation per task -----
      if (!telAvailable) {
        excludedObservations.push({
          source: `${r.itemId}:telemetry`,
          reason: 'Missing telemetry excluded safely without penalizing support or ability estimates.'
        });
      } else {
        const tel = r.telemetry || {};
        const normTime = normalizeResponseTime({
          responseDurationMs: r.responseDurationMs,
          instructionTimeMs: r.instructionTimeMs,
          gradeBand: r.gradeBand || session.gradeBand || 'classes_6_8',
          taskType,
          modality,
          interrupted: Boolean(r.interrupted),
          deviceLagDetected: hasLag,
          tabSwitches: tel.tabSwitches || 0
        });

        if (!normTime.valid) {
          excludedObservations.push({
            source: `${r.itemId}:timing`,
            reason: `Timing excluded (${normTime.reason}); never misclassified as slow processing.`
          });
        } else {
          latencyZs.push(normTime.z);
        }

        // Transform relevant process indicators cleanly without counting isolated noise as deficit
        const behComponents = [];
        const answerRevs = Number(tel.answerChanges) || 0;
        const replays = Number(r.replaysCount || tel.ttsPlayCount || 0);
        const scrollRev = Number(tel.scrollBehavior?.scrollReversals || 0);
        const touchSlips = Number(tel.touchDynamics?.touchSlipCount || 0);
        const bursts = Number(tel.clickPatterns?.burstClicksCount || 0);

        if (touchSlips >= 2 && dim.dimensionKey === 'visualSpatialProcessing') {
          contextualInterruptionsExcluded.push(`${r.itemId}: ${touchSlips} touch slips excluded from spatial estimate`);
        }

        if (normTime.valid) {
          if (dim.dimensionKey === 'processingSpeedAndAutomaticity') {
            // Interpret latency alongside accuracy & complexity (slow + accurate != severe deficit; rushed + inaccurate -> impulsive support)
            if (normTime.z > 1.0 && rawTaskScore01 < 0.85) {
              behComponents.push(clamp01(0.35 + (normTime.z - 1.0) * 0.25));
              behSignalsList.push(`Normalized latency z=${normTime.z} with accuracy=${rawTaskScore01.toFixed(2)}`);
            } else if (normTime.z > 1.2 && rawTaskScore01 >= 0.85) {
              behComponents.push(0.24);
              behSignalsList.push(`Deliberate accurate pace (z=${normTime.z})`);
            } else if (normTime.z < -1.3 && rawTaskScore01 < 0.6) {
              behComponents.push(0.55);
              behSignalsList.push(`Very fast low-accuracy scan (z=${normTime.z})`);
            } else {
              behComponents.push(0.10);
            }
          } else if (normTime.z > 1.25) {
            behComponents.push(clamp01(0.22 + (normTime.z - 1.25) * 0.18));
            behSignalsList.push(`Extended normalized thinking time (z=${normTime.z})`);
          } else if (normTime.z < -1.5 && rawTaskScore01 < 0.7 && dim.dimensionKey === 'executiveFunction') {
            behComponents.push(0.48);
            behSignalsList.push(`Impulsive fast shift prior to rule verify (z=${normTime.z})`);
          } else {
            behComponents.push(0.12);
          }
        }

        if (spec.supportsBehSignals.includes('revisions') && answerRevs >= 2) {
          behComponents.push(clamp01(0.20 + Math.min(4, answerRevs - 1) * 0.14));
          behSignalsList.push(`Repeated revisions (${answerRevs})`);
        }
        if (spec.supportsBehSignals.includes('replays') && replays >= 2) {
          behComponents.push(clamp01(0.25 + Math.min(3, replays - 1) * 0.15));
          behSignalsList.push(`Repeated instruction replays (${replays})`);
        }
        if (spec.supportsBehSignals.includes('scroll_rechecks') && scrollRev >= 4) {
          behComponents.push(clamp01(0.22 + Math.min(4, scrollRev - 3) * 0.10));
          behSignalsList.push(`Repeated passage scroll-backs (${scrollRev})`);
        }
        if (spec.supportsBehSignals.includes('multi_task_tabs')) {
          if (multiTaskTabsObserved && sessionTabTotal >= 2) {
            behComponents.push(clamp01(0.30 + Math.min(4, sessionTabTotal - 1) * 0.12));
            behSignalsList.push(`Multi-task focus shifts across session (tabs=${sessionTabTotal})`);
          } else if ((tel.tabSwitches || 0) === 1 && !multiTaskTabsObserved) {
            contextualInterruptionsExcluded.push('Isolated single tab switch excluded (not a pattern)');
          }
          if (bursts >= 4) {
            behComponents.push(clamp01(0.25 + Math.min(4, bursts - 3) * 0.10));
            behSignalsList.push(`Rapid burst clicking (${bursts})`);
          }
        }
        if (spec.supportsBehSignals.includes('reading_velocity') && tel.readingVelocityWpm != null) {
          if (tel.readingVelocityWpm < 75) {
            behComponents.push(0.42);
            behSignalsList.push(`Chunked reading velocity (${tel.readingVelocityWpm} WPM)`);
          } else if (tel.readingVelocityWpm > 360 && rawTaskScore01 < 0.75) {
            behComponents.push(0.45);
            behSignalsList.push(`Rapid skimming (${tel.readingVelocityWpm} WPM) with comprehension drop`);
          }
        }
        if (dim.dimensionKey === 'sensoryAndAccessSupport') {
          const accUsed = (r.deviceAccessibilityContext?.accessibilityFlags || []).length;
          if (accUsed > 0 || r.deviceAccessibilityContext?.ttsUsed || r.deviceAccessibilityContext?.voiceInputUsed) {
            const sigVal = clamp01(accUsed * 0.28 + (r.deviceAccessibilityContext?.ttsUsed ? 0.24 : 0) + (r.deviceAccessibilityContext?.voiceInputUsed ? 0.18 : 0));
            behComponents.push(sigVal);
            contextualModalityNotes.push(`Active access features utilized on ${r.itemId}`);
          } else {
            behComponents.push(0.10);
          }
        }

        if (behComponents.length > 0) {
          const eBeh = Number((behComponents.reduce((a, b) => a + b, 0) / behComponents.length).toFixed(3));
          observations.push({
            category: 'B',
            r_j: rRel * spec.weights.beh,
            q_j: normTime.valid ? 0.78 : 0.62,
            c_j: contextC,
            e_j: eBeh,
            note: `${r.itemId} behavioural process=${eBeh}`
          });
        }
      }

      // ----- 3. Learning Response Evidence (L_k) -----
      const hints = Number(r.hintsUsed) || 0;
      const attempts = Math.max(1, Number(r.attempts) || 1);
      let eLearn = null;

      if (r.firstAttemptScore01 != null && r.firstAttemptScore01 < rawTaskScore01) {
        // Improved after feedback -> adaptive scaffolding works well; modest support helpful, NOT high deficit!
        eLearn = clamp01(0.28 - (rawTaskScore01 - r.firstAttemptScore01) * 0.20 + (hints > 0 ? 0.08 : 0));
        learnSignalsList.push(`Improved after feedback (+${Math.round((rawTaskScore01 - r.firstAttemptScore01) * 100)}%)`);
      } else if (attempts > 1 && rawTaskScore01 < 0.5) {
        eLearn = 0.68;
        learnSignalsList.push(`Repeated attempts (${attempts}) needed additional explanation`);
      } else if (hints > 0) {
        eLearn = rawTaskScore01 >= 0.7 ? 0.28 : 0.58;
        learnSignalsList.push(`Used ${hints} hint(s) with score=${rawTaskScore01.toFixed(2)}`);
      } else if (dim.dimensionKey === 'sensoryAndAccessSupport' && comparisonsSummary.matchedAudioScore !== null && comparisonsSummary.matchedTextScore !== null) {
        const audioGain = comparisonsSummary.matchedAudioScore > comparisonsSummary.matchedTextScore;
        eLearn = audioGain ? 0.62 : 0.15;
        if (audioGain) learnSignalsList.push('Audio condition improved comprehension over text alone');
      } else {
        eLearn = rawTaskScore01 >= 0.8 ? 0.12 : 0.36;
      }

      observations.push({
        category: 'L',
        r_j: rRel * spec.weights.learn,
        q_j: (r.firstAttemptScore01 != null || hints > 0 || attempts > 1) ? 0.82 : 0.60,
        c_j: contextC,
        e_j: eLearn,
        note: `${r.itemId} learning response=${eLearn}`
      });
    }

    // Separate [P_k, B_k, L_k] aggregates
    const aggByCat = (cat) => {
      const slice = observations.filter((o) => o.category === cat);
      const wSum = slice.reduce((s, o) => s + (o.r_j * o.q_j * o.c_j), 0);
      const weighted = wSum > 0
        ? slice.reduce((s, o) => s + (o.r_j * o.q_j * o.c_j * o.e_j), 0) / wSum
        : null;
      return { slice, wSum: Number(wSum.toFixed(3)), score01: weighted != null ? Number(weighted.toFixed(3)) : null };
    };

    const pAgg = aggByCat('P');
    const bAgg = aggByCat('B');
    const lAgg = aggByCat('L');

    // Total reliability-weighted evidence R_k = sum(w_j * e_j) / sum(w_j)
    let totalW = 0;
    let totalWE = 0;
    for (const o of observations) {
      const w = o.r_j * o.q_j * o.c_j;
      totalW += w;
      totalWE += w * o.e_j;
    }

    // Confidence & Evidence Sufficiency: Q_k = Coverage_k * Reliability_k
    const validTasksTotal = validPrimaryCount + validSecondaryCount;
    const sourceDiversity = [pAgg.observationCount || pAgg.slice.length, bAgg.slice.length, lAgg.slice.length].filter((n) => n > 0).length;
    const coverageK = validPrimaryCount === 0 && validSecondaryCount === 0
      ? 0
      : clamp01((validPrimaryCount * 0.60 + Math.min(2, validSecondaryCount) * 0.25) + (sourceDiversity / 3) * 0.25);

    const meanQC = observations.length > 0
      ? observations.reduce((s, o) => s + (o.q_j * o.c_j), 0) / observations.length
      : 0;
    let consistencyFactor = 1.0;
    if (answeredTaskScores.length >= 2) {
      const meanS = answeredTaskScores.reduce((a, b) => a + b, 0) / answeredTaskScores.length;
      const maxSpread = Math.max(...answeredTaskScores.map((s) => Math.abs(s - meanS)));
      consistencyFactor = clamp01(1 - maxSpread * 0.35);
    }
    const reliabilityK = clamp01(meanQC * consistencyFactor);
    const Q_k = Number((coverageK * reliabilityK).toFixed(3));

    const isSufficient = validTasksTotal > 0 && validPrimaryCount >= 1 && Q_k >= MIN_SUFFICIENCY_CONFIDENCE && totalW > 0;
    const R_k = isSufficient ? clamp01(totalWE / totalW) : null;
    const lsni = R_k !== null ? Math.round(100 * R_k) : null;
    const evidenceStatus = !isSufficient
      ? 'insufficient_evidence'
      : (validTasksTotal >= 2 && Q_k >= 0.65 ? 'sufficient_evidence' : 'provisional_sufficient');

    const prevDim = prevDimMap.get(dim.dimensionKey);
    let trend = 'baseline';
    if (lsni === null) {
      trend = 'insufficient_history';
    } else if (prevDim && prevDim.learningSupportNeedIndex != null) {
      const diff = prevDim.learningSupportNeedIndex - lsni; // lower LSNI = lower support need over time
      trend = diff >= 8 ? 'improving' : (diff <= -8 ? 'declining' : 'stable');
    }

    const needsAdaptation = isSufficient && lsni >= 30;
    const recList = !isSufficient
      ? ['Collect at least one valid task response before applying strong CNV adaptations.']
      : (needsAdaptation
          ? [dim.supportAction]
          : ['Standard clear presentation and optional self-paced tools are appropriate.']);
    if (needsAdaptation) learningSupportPlan.push(dim.supportAction);

    const meanLatZ = latencyZs.length > 0
      ? Number((latencyZs.reduce((a, b) => a + b, 0) / latencyZs.length).toFixed(3))
      : null;
    const validityMultiplier = observations.length > 0
      ? Number((observations.reduce((s, o) => s + o.c_j, 0) / observations.length).toFixed(3))
      : 1;

    const educationalInterpretation = !isSufficient
      ? 'Insufficient valid assessment evidence observed yet; no support score estimated.'
      : (lsni >= 45
          ? dim.interpretSupport
          : (lsni >= 22
              ? `Mild situational support may help: ${dim.interpretSupport}`
              : dim.interpretStrength));

    // Keep legacy performanceIndex / supportNeedIndex synced cleanly (null when insufficient, NEVER 0/100!)
    const legacyPerf = lsni === null ? null : Math.max(0, Math.min(100, 100 - lsni));

    dimensionResults.push({
      dimensionId: dim.dimensionId,
      dimensionKey: dim.dimensionKey,
      name: dim.name,
      definition: dim.definition,
      category: dim.category,
      isSupportDimensionOnly: Boolean(dim.isSupportDimensionOnly),
      learningSupportNeedIndex: lsni,
      evidenceConfidence: Q_k,
      evidenceStatus,
      performanceIndex: legacyPerf,
      supportNeedIndex: lsni,
      abilityEstimate: session.dimensionState?.[dim.dimensionKey]?.theta ?? null,
      confidence: Q_k,
      evidenceCount: validTasksTotal,
      evidenceQuality: Number(reliabilityK.toFixed(3)),
      contextValidity: validityMultiplier >= 0.7,
      trend,
      assessmentStatus: !isSufficient
        ? 'not_started'
        : (evidenceStatus === 'sufficient_evidence' ? 'sufficient_evidence' : 'provisional'),
      performanceEvidence: {
        score01: pAgg.score01,
        weightSum: pAgg.wSum,
        observationCount: pAgg.slice.length,
        summary: pAgg.slice.map((o) => o.note).join('; ') || 'No valid direct performance evidence.'
      },
      behavioralEvidence: {
        score01: bAgg.score01,
        weightSum: bAgg.wSum,
        observationCount: bAgg.slice.length,
        normalizedLatencyZ: meanLatZ,
        signals: [...new Set(behSignalsList)]
      },
      learningResponseEvidence: {
        score01: lAgg.score01,
        weightSum: lAgg.wSum,
        observationCount: lAgg.slice.length,
        signals: [...new Set(learnSignalsList)]
      },
      contextualEvidence: {
        validityMultiplier,
        interruptionsExcluded: [...new Set(contextualInterruptionsExcluded)],
        modalityNotes: [...new Set(contextualModalityNotes)]
      },
      supportingTaskIds: [...supportingTaskIds],
      excludedObservations,
      recommendedAdaptations: recList,
      scoringModelVersion: EF_CSE_MODEL_VERSION,
      evidenceSignals: {
        directTaskScore01: pAgg.score01 !== null ? Number((1 - pAgg.score01).toFixed(3)) : null,
        behavioralSignals: [...new Set(behSignalsList)],
        accessibilitySignals: [...new Set(contextualModalityNotes)],
        technicalNoiseExcluded: [...new Set([...contextualInterruptionsExcluded, ...excludedObservations.map((e) => `${e.source}: ${e.reason}`)])]
      },
      educationalInterpretation,
      supportRecommendations: recList,
      observedErrorPatterns: [...new Set(relevantResponses.map((r) => r.errorClassification).filter((e) => e && e !== 'none'))],
      identifiedBarriers: dim.dimensionKey === 'sensoryAndAccessSupport' ? [...new Set(contextualModalityNotes)] : [],
      scoringVersion: EF_CSE_MODEL_VERSION,
      calculationExplanation: !isSufficient
        ? `Insufficient evidence (Q=${Q_k}, validPrimary=${validPrimaryCount}); excluded missing/unanswered observations rather than outputting 0/100.`
        : `EF-CSE fusion R_k=${R_k.toFixed(3)} -> LSNI=${lsni}/100, Confidence Q=${Q_k} (Coverage=${coverageK.toFixed(2)} x Reliability=${reliabilityK.toFixed(2)}).`
    });
  }

  return {
    modelVersion: EF_CSE_MODEL_VERSION,
    dimensionProfiles: dimensionResults,
    learningSupportPlan: [...new Set(learningSupportPlan)].slice(0, 6),
    comparisonsSummary
  };
}

module.exports = {
  EF_CSE_MODEL_VERSION,
  MIN_SUFFICIENCY_CONFIDENCE,
  CNV_EVIDENCE_SPECS,
  RESPONSE_TIME_REFERENCE_PARAMS: { GRADE_LOG_OFFSET, TASK_BASE_LOG_MS, MODALITY_LOG_OFFSET },
  getNormalizationParams,
  normalizeResponseTime,
  computeEfCseProfiles
};
