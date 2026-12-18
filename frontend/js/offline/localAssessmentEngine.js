// Deterministic Local Engines for Device-Offline Operation (Level 1):
// 1. Subtopic Quiz Grader (preserves SAARTH passing threshold & per-question feedback)
// 2. Digital Laboratory Simulation Math (Ohm's Law, Pendulum, Acid-Base, Titration)
// 3. Finance Studio Deterministic Calculators (SIP, Interest+Inflation, Portfolio, Decision Games)
// 4. Local Grounded AI Tutor Reference (searches downloaded concepts, formulas, definitions, worked examples)
// 5. Limited Offline Sarthi Command Handler (portal navigation, opening downloaded lessons, reading content)

/**
 * 1. Deterministic Subtopic Quiz Evaluation (mirrors server grading rules)
 */
export function gradeOfflineSubtopicQuiz({ quizDef, answers = [], previousBestPct = 0, previousPassed = false }) {
  const questions = quizDef?.questions || [];
  const totalCount = questions.length;
  let correctCount = 0;

  const feedback = questions.map((qi, idx) => {
    const subObj = Array.isArray(answers)
      ? (answers.find((a) => Number(a?.questionIndex) === idx) ?? answers[idx])
      : null;
    const submittedRaw = typeof subObj === 'string'
      ? subObj.trim()
      : String(subObj?.answer ?? subObj?.selectedOption ?? '').trim();

    const normSub = submittedRaw.toLowerCase();
    const normExp = String(qi.correctOption || '').trim().toLowerCase();
    const isCorrect = Boolean(normSub) && Boolean(normExp) && (
      normSub === normExp
      || (normSub.length >= 6 && (normExp.includes(normSub) || normSub.includes(normExp)))
    );
    if (isCorrect) correctCount += 1;

    return {
      questionIndex: idx,
      questionText: qi.questionText,
      submittedAnswer: submittedRaw,
      isCorrect,
      feedback: isCorrect
        ? `Correct: ${qi.explanation || qi.correctOption}`
        : `Review needed. Expected: ${qi.explanation || qi.correctOption}`
    };
  });

  const scorePct = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 100;
  const threshold = Number(quizDef?.passingThreshold || 60);
  const passed = scorePct >= threshold;

  return {
    scorePct,
    correctCount,
    totalCount,
    passingThreshold: threshold,
    passed,
    bestScorePct: Math.max(Number(previousBestPct || 0), scorePct),
    subtopicCompleted: Boolean(previousPassed || passed),
    feedback,
    gradedLocally: true
  };
}

/**
 * 2. Deterministic Digital Laboratory Bench Actions & Equations (100% client-local science math)
 */
export function createOfflineLabSession(userId, exp, existingSnapshot = null) {
  if (existingSnapshot && existingSnapshot.experimentId === exp.experimentId) {
    return structuredClone(existingSnapshot);
  }
  const initialBench = {};
  if (exp.experimentId === 'phys_ohms_law') {
    Object.assign(initialBench, {
      placedComponents: [],
      ammeterConnection: 'unconnected',
      voltmeterConnection: 'unconnected',
      switchClosed: false,
      voltageV: 3.0,
      measuredVoltageV: 0,
      measuredCurrentA: 0,
      trueResistanceOhm: 4.0,
      faultState: null,
      circuitValid: false
    });
  } else if (exp.experimentId === 'phys_simple_pendulum') {
    Object.assign(initialBench, {
      setupReady: false,
      placedComponents: [],
      lengthM: 0.6,
      massG: 50,
      oscillationsTarget: 10,
      measuredTotalTimeS: 0,
      measuredPeriodT: 0,
      bobAngleDeg: 10,
      isRunning: false
    });
  } else if (exp.experimentId === 'chem_acid_base_indicators') {
    Object.assign(initialBench, {
      ppeWorn: false,
      selectedSampleId: 'S1',
      testedSamples: {}
    });
  } else {
    Object.assign(initialBench, {
      ppeWorn: false,
      buretteFilled: false,
      pipettedAnalyte: false,
      indicatorAdded: false,
      titrantVolumeMl: 0,
      flaskColorName: 'Flask Empty',
      flaskColorHex: '#f1f5f9',
      endpointReached: false,
      equivalenceVolumeMl: 20.0
    });
  }

  return {
    sessionId: `offlab_${exp.experimentId}_${String(userId || 'local').slice(-6)}`,
    experimentId: exp.experimentId,
    subject: exp.subject,
    currentStage: 'introduction',
    completedStages: [],
    identifiedApparatus: [],
    benchState: initialBench,
    trials: [],
    calculationWork: {},
    conclusion: {},
    assessmentState: { passingThreshold: 60, attemptsCount: 0, bestScorePct: 0, passed: false, lastAnswers: [] },
    status: 'in_progress',
    offlineMode: true,
    experiment: exp
  };
}

export function runOfflineLabBenchAction(session, action, payload = {}) {
  const s = structuredClone(session);
  const b = s.benchState;
  let feedback = 'Action applied offline.';
  let isError = false;

  if (s.experimentId === 'phys_ohms_law') {
    const placed = new Set(b.placedComponents || []);
    if (action === 'place_component' && payload.component) {
      placed.add(payload.component);
      b.placedComponents = [...placed];
      feedback = `Placed ${payload.component} on the bench.`;
    } else if (action === 'wire_ammeter') {
      b.ammeterConnection = payload.mode === 'parallel' ? 'parallel' : 'series';
    } else if (action === 'wire_voltmeter') {
      b.voltmeterConnection = payload.mode === 'series' ? 'series' : 'parallel';
    } else if (action === 'toggle_switch') {
      b.switchClosed = !b.switchClosed;
    } else if (action === 'set_voltage') {
      b.voltageV = Math.min(10, Math.max(1.0, Number(payload.voltageV || 3)));
    } else if (action === 'reset_bench') {
      Object.assign(b, { placedComponents: [], ammeterConnection: 'unconnected', voltmeterConnection: 'unconnected', switchClosed: false, measuredVoltageV: 0, measuredCurrentA: 0, faultState: null, circuitValid: false });
    }

    const ready = ['battery', 'resistor', 'ammeter', 'voltmeter', 'switch_key'].every((k) => placed.has(k));
    if (b.switchClosed && ready && b.ammeterConnection === 'parallel') {
      b.faultState = 'short_circuit_ammeter';
      b.circuitValid = false;
      isError = true;
      feedback = 'Short circuit! Ammeter must be in series, never parallel.';
    } else if (b.switchClosed && ready && b.ammeterConnection === 'series' && b.voltmeterConnection === 'parallel') {
      b.faultState = null;
      b.circuitValid = true;
      const noise = ((Math.round(b.voltageV * 10) % 3) - 1) * 0.01;
      b.measuredVoltageV = Number(b.voltageV.toFixed(2));
      b.measuredCurrentA = Number(Math.max(0.05, (b.voltageV / (b.trueResistanceOhm || 4.0)) + noise).toFixed(2));
      feedback = `Circuit valid: V = ${b.measuredVoltageV.toFixed(2)} V, I = ${b.measuredCurrentA.toFixed(2)} A.`;
    } else {
      b.circuitValid = false;
      b.measuredVoltageV = 0;
      b.measuredCurrentA = 0;
    }
  } else if (s.experimentId === 'phys_simple_pendulum') {
    const placed = new Set(b.placedComponents || []);
    if (action === 'place_component' && payload.component) {
      placed.add(payload.component);
      b.placedComponents = [...placed];
      b.setupReady = ['retort_stand', 'pendulum_bob', 'meter_scale', 'stopwatch'].every((k) => placed.has(k));
    } else if (action === 'set_length') {
      b.lengthM = Math.min(1.4, Math.max(0.4, Number(payload.lengthM || 0.6)));
    } else if (action === 'measure_oscillations') {
      if (!b.setupReady) {
        isError = true;
        feedback = 'Place retort stand, bob, scale, and stopwatch first.';
      } else {
        const trueT = 2 * Math.PI * Math.sqrt(b.lengthM / 9.81);
        const osc = Number(payload.oscillations || b.oscillationsTarget || 10);
        b.oscillationsTarget = osc;
        b.measuredTotalTimeS = Number((trueT * osc).toFixed(2));
        b.measuredPeriodT = Number(trueT.toFixed(3));
        feedback = `Measured ${osc} oscillations in ${b.measuredTotalTimeS} s (T = ${b.measuredPeriodT} s).`;
      }
    } else if (action === 'reset_bench') {
      Object.assign(b, { setupReady: false, placedComponents: [], measuredTotalTimeS: 0, measuredPeriodT: 0 });
    }
  } else if (s.experimentId === 'chem_acid_base_indicators') {
    if (action === 'wear_ppe') b.ppeWorn = true;
    else if (action === 'select_sample') b.selectedSampleId = payload.sampleId || 'S1';
    else if (action === 'apply_reagent') {
      if (!b.ppeWorn) { isError = true; feedback = 'Put on safety goggles & gloves first.'; }
      else {
        const sid = payload.sampleId || b.selectedSampleId || 'S1';
        const trueType = sid === 'S1' || sid === 'S3' ? 'Acidic' : (sid === 'S2' ? 'Basic' : 'Neutral');
        b.testedSamples = { ...(b.testedSamples || {}), [sid]: { tested: true, inference: trueType } };
        feedback = `Sample ${sid} tested offline: shows ${trueType} behavior.`;
      }
    }
  } else if (s.experimentId === 'chem_titration') {
    if (action === 'wear_ppe') b.ppeWorn = true;
    else if (action === 'fill_burette') b.buretteFilled = true;
    else if (action === 'pipette_analyte') b.pipettedAnalyte = true;
    else if (action === 'add_indicator') {
      b.indicatorAdded = true;
      b.flaskColorName = 'Colorless (Acidic)';
      b.flaskColorHex = '#f8fafc';
    } else if (action === 'add_titrant_step') {
      const step = Math.min(5, Math.max(0.5, Number(payload.volumeMl || 1)));
      b.titrantVolumeMl = Number(Math.min(35, Number(b.titrantVolumeMl || 0) + step).toFixed(1));
      if (b.titrantVolumeMl >= 20.0) {
        b.endpointReached = true;
        b.flaskColorName = b.titrantVolumeMl <= 20.6 ? 'Permanent Faint Pink (Endpoint!)' : 'Deep Magenta (Overshot)';
        b.flaskColorHex = b.titrantVolumeMl <= 20.6 ? '#fbcfe8' : '#db2777';
      }
      feedback = `Added +${step} mL NaOH (Total: ${b.titrantVolumeMl.toFixed(1)} mL, ${b.flaskColorName}).`;
    }
  }

  return { session: s, feedback, isError };
}

/**
 * 3. Deterministic Offline Finance Studio Calculators (INR math matches backend)
 */
export function calcSipOffline({ monthlyAmountInr = 2500, years = 10, annualReturnPct = 11, inflationPct = 6 }) {
  const mAmt = Math.max(100, Number(monthlyAmountInr));
  const yrs = Math.min(40, Math.max(1, Number(years)));
  const r = Number(annualReturnPct) / 100 / 12;
  const inf = Number(inflationPct) / 100;
  const schedule = [];
  let fv = 0;
  let invested = 0;
  for (let yr = 1; yr <= yrs; yr++) {
    for (let m = 0; m < 12; m++) {
      fv = (fv + mAmt) * (1 + r);
      invested += mAmt;
    }
    const real = fv / Math.pow(1 + inf, yr);
    schedule.push({
      year: yr,
      investedInr: Math.round(invested),
      estimatedValueInr: Math.round(fv),
      realPurchasingPowerInr: Math.round(real)
    });
  }
  const last = schedule[schedule.length - 1] || { investedInr: 0, estimatedValueInr: 0, realPurchasingPowerInr: 0 };
  return {
    totalInvestedInr: last.investedInr,
    estimatedValueInr: last.estimatedValueInr,
    wealthGainedInr: last.estimatedValueInr - last.investedInr,
    realPurchasingPowerInr: last.realPurchasingPowerInr,
    schedule,
    educationalTakeaway: 'Offline deterministic projection: compounding accelerates most in the later years of consistent investing.',
    disclaimer: 'Educational simulation only — not financial advice.'
  };
}

/**
 * 4. Offline Grounded AI Tutor Fallback (Strictly from downloaded chapters — zero hallucination)
 */
export function answerTutorFromDownloadedContent({ question, downloadedChapters = [] }) {
  const q = String(question || '').trim().toLowerCase();
  const tokens = q.split(/[^a-z0-9\u0900-\u097F]+/).filter((w) => w.length >= 3);
  const matches = [];

  for (const ch of downloadedChapters || []) {
    for (const sub of ch.subtopics || []) {
      for (const c of sub.concepts || []) {
        const hay = `${c.title} ${c.summary} ${(c.definitions || []).join(' ')}`.toLowerCase();
        const hits = tokens.filter((t) => hay.includes(t)).length;
        if (hits > 0 || !tokens.length) {
          matches.push({
            score: hits + (q && hay.includes(q) ? 5 : 0),
            kind: 'Concept',
            title: `${c.title} (${sub.title})`,
            body: c.definitions?.[0] || c.summary || ''
          });
        }
      }
      for (const f of sub.formulas || []) {
        const hay = `${f.title} ${f.expression} ${f.explanation || ''}`.toLowerCase();
        const hits = tokens.filter((t) => hay.includes(t)).length;
        if (hits > 0) {
          matches.push({
            score: hits + 2,
            kind: 'Formula',
            title: f.title,
            body: `${f.expression}${f.explanation ? `: ${f.explanation}` : ''}`
          });
        }
      }
      for (const w of sub.workedExamples || []) {
        const hay = `${w.title} ${w.problemStatement} ${w.finalAnswer || ''}`.toLowerCase();
        const hits = tokens.filter((t) => hay.includes(t)).length;
        if (hits > 0) {
          matches.push({
            score: hits + 1,
            kind: 'Worked Example',
            title: w.title,
            body: `${w.problemStatement} Answer: ${w.finalAnswer || ''}`
          });
        }
      }
    }
  }

  matches.sort((a, b) => b.score - a.score);
  const top = matches.slice(0, 3);

  if (!top.length) {
    return {
      source: 'offline_study_reference',
      message: 'Cloud AI Tutor is unavailable offline, and I could not find a direct match for those words in your downloaded chapters. Try asking about a downloaded concept title or formula, or reconnect for the full AI Tutor.',
      steps: []
    };
  }

  return {
    source: 'offline_study_reference',
    message: `Offline Study Reference (from your downloaded chapters; full generative AI Tutor reconnects online):\n${top.map((m) => `- **${m.kind} (${m.title}):** ${m.body}`).join('\n')}`,
    steps: top.map((m) => `${m.title}: ${m.body}`)
  };
}

/**
 * 5. Limited Offline Sarthi Command Handler (Preserves permission & test-integrity boundaries)
 */
export function handleOfflineSarthiCommand({ message, screenContext = {}, downloadedChapters = [], pendingSyncCount = 0 }) {
  const q = String(message || '').trim();
  const ql = q.toLowerCase();

  if (screenContext.visibleContent?.assessmentActive || /\b(quiz answer|test answer|solve.*quiz|right option|which option)\b/i.test(ql)) {
    return {
      offlineHandled: true,
      responseText: 'Quizzes and assessments must be completed independently by you, even offline. Give it your best try, and your attempt will be graded and saved locally right away.',
      uiActions: []
    };
  }

  // Navigation commands offline
  const navMap = [
    { pat: /\b(digital lab|labs)\b/i, section: 'labs', name: 'Digital Laboratory' },
    { pat: /\b(skill lab|coding|finance)\b/i, section: 'skills', name: 'Skill Lab' },
    { pat: /\b(ai tutor|tutor)\b/i, section: 'tutor', name: 'AI Tutor (Offline Study Reference)' },
    { pat: /\b(continue learning|chapters|overview|home)\b/i, section: 'overview', name: 'Continue Learning' },
    { pat: /\b(classes)\b/i, section: 'classes', name: 'Classes & Resources' },
    { pat: /\b(stage 1|progress|learning profile)\b/i, section: 'progress', name: 'Stage 1 Assessment' }
  ];
  for (const nav of navMap) {
    if (/\b(open|go to|switch|show|kholo)\b/i.test(ql) && nav.pat.test(ql)) {
      return {
        offlineHandled: true,
        responseText: `You're in Device Offline mode, and I've switched to **${nav.name}** for you! Anything downloaded is ready to use.`,
        uiActions: [{ actionType: 'navigate_section', section: nav.section }]
      };
    }
  }

  if (/\b(sync|pending|download|downloaded)\b/i.test(ql)) {
    return {
      offlineHandled: true,
      responseText: `You currently have **${downloadedChapters.length}** downloaded chapter(s) stored safely on this device and **${pendingSyncCount}** pending offline activity update(s) queued to synchronize once a School Hub or Cloud connection returns.`,
      uiActions: []
    };
  }

  // Search downloaded study material as offline fallback
  if (downloadedChapters.length > 0 && /\b(what is|explain|define|formula|concept|samjhao)\b/i.test(ql)) {
    const ans = answerTutorFromDownloadedContent({ question: q, downloadedChapters });
    return {
      offlineHandled: true,
      responseText: ans.message,
      uiActions: []
    };
  }

  return {
    offlineHandled: true,
    responseText: "You're currently offline, so cloud AI reasoning and voice recognition are unavailable. You can still ask me to open **Continue Learning**, **Digital Lab**, or **Skill Lab**, check your **pending sync count**, or look up concepts from your downloaded chapters!",
    uiActions: []
  };
}
