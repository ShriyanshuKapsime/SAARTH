const crypto = require('crypto');

const OHM_RESISTOR_POOL = [4.0, 5.0, 6.0, 8.0, 10.0];
const TITRATION_MOLARITY_POOL = [0.08, 0.10, 0.12, 0.14];

const SAMPLE_CHEMISTRY_SOLUTIONS = {
  S1: { label: 'Sample S1', chemicalName: 'Dilute Hydrochloric Acid (HCl)', ph: 2.0, nature: 'strong_acid', hexColor: '#f8fafc' },
  S2: { label: 'Sample S2', chemicalName: 'Acetic Acid / Vinegar (CH3COOH)', ph: 4.0, nature: 'weak_acid', hexColor: '#fef9c3' },
  S3: { label: 'Sample S3', chemicalName: 'Distilled Water (H2O)', ph: 7.0, nature: 'neutral', hexColor: '#f8fafc' },
  S4: { label: 'Sample S4', chemicalName: 'Dilute Sodium Hydroxide (NaOH)', ph: 12.0, nature: 'strong_base', hexColor: '#f8fafc' }
};

function deterministicMicroVariation(seedStr, amplitude = 0.012) {
  const hash = crypto.createHash('sha1').update(String(seedStr)).digest();
  const n = (hash[0] / 255) * 2 - 1; // [-1, 1]
  return 1 + n * amplitude;
}

function createInitialBenchState(experimentId, sessionSeed = '') {
  const idxHash = crypto.createHash('sha1').update(`${experimentId}:${sessionSeed || Date.now()}`).digest();

  if (experimentId === 'phys_ohms_law') {
    const rTrue = OHM_RESISTOR_POOL[idxHash[0] % OHM_RESISTOR_POOL.length];
    return {
      placedComponents: [],
      wires: [],
      ammeterConnection: 'unconnected', // 'series' | 'parallel' | 'unconnected'
      voltmeterConnection: 'unconnected', // 'parallel' | 'series' | 'unconnected'
      switchClosed: false,
      voltageV: 3.0,
      readingTick: 0,
      measuredVoltageV: 0,
      measuredCurrentA: 0,
      faultState: null,
      faultMessage: '',
      circuitValid: false,
      trueResistanceOhm: rTrue
    };
  }

  if (experimentId === 'phys_simple_pendulum') {
    return {
      standPlaced: false,
      bobAttached: false,
      lengthM: 0.80,
      angleDeg: 10,
      isSwinging: false,
      oscillationsElapsed: 0,
      stopwatchTimeS: 0,
      periodEstimateS: null,
      angleWarning: null,
      trueGravityMs2: 9.81
    };
  }

  if (experimentId === 'chem_acid_base_indicators') {
    return {
      ppeWorn: false,
      activeSampleId: 'S1',
      activeIndicator: null,
      tubes: {
        S1: { testedIndicator: null, observedColorName: 'Colorless', observedHex: '#f8fafc', estimatedPh: null, userClassification: null },
        S2: { testedIndicator: null, observedColorName: 'Pale Yellow', observedHex: '#fef9c3', estimatedPh: null, userClassification: null },
        S3: { testedIndicator: null, observedColorName: 'Colorless', observedHex: '#f8fafc', estimatedPh: null, userClassification: null },
        S4: { testedIndicator: null, observedColorName: 'Colorless', observedHex: '#f8fafc', estimatedPh: null, userClassification: null }
      }
    };
  }

  if (experimentId === 'chem_titration') {
    const m1 = TITRATION_MOLARITY_POOL[idxHash[0] % TITRATION_MOLARITY_POOL.length];
    const v1 = 20.0;
    const m2 = 0.10;
    const eqVol = Number(((m1 * v1) / m2).toFixed(1));
    return {
      ppeWorn: false,
      buretteRinsed: false,
      buretteFilled: false,
      pipettedAnalyte: false,
      indicatorAdded: false,
      initialReadingMl: 0.0,
      currentVolumeAddedMl: 0.0,
      analyteVolumeMl: v1,
      titrantMolarity: m2,
      flaskColorHex: '#f8fafc',
      flaskColorName: 'Colorless',
      endpointStatus: 'not_started', // not_started | clear | near_endpoint | pale_pink_endpoint | overshot_magenta | blind_overshoot
      equivalenceVolumeMl: eqVol,
      trueAnalyteMolarity: m1
    };
  }

  return {};
}

function sanitizeBenchStateForClient(experimentId, benchState, revealTargets = false) {
  const copy = JSON.parse(JSON.stringify(benchState || {}));
  if (!revealTargets) {
    if (experimentId === 'phys_ohms_law') delete copy.trueResistanceOhm;
    if (experimentId === 'phys_simple_pendulum') delete copy.trueGravityMs2;
    if (experimentId === 'chem_titration') {
      delete copy.trueAnalyteMolarity;
      delete copy.equivalenceVolumeMl;
    }
  }
  return copy;
}

function computeOhmReadings(state) {
  const placed = new Set(state.placedComponents || []);
  const required = ['battery', 'resistor', 'ammeter', 'voltmeter', 'switch_key'];
  const missing = required.filter((r) => !placed.has(r));

  if (missing.length > 0) {
    return {
      ...state,
      circuitValid: false,
      measuredVoltageV: 0,
      measuredCurrentA: 0,
      faultState: 'incomplete_circuit',
      faultMessage: `Place remaining apparatus before testing: ${missing.join(', ')}.`
    };
  }

  if (state.ammeterConnection === 'unconnected' || state.voltmeterConnection === 'unconnected') {
    return {
      ...state,
      circuitValid: false,
      measuredVoltageV: 0,
      measuredCurrentA: 0,
      faultState: 'unconnected_meter',
      faultMessage: 'Connect both the Ammeter and Voltmeter terminals before reading meters.'
    };
  }

  if (!state.switchClosed) {
    return {
      ...state,
      circuitValid: false,
      measuredVoltageV: 0,
      measuredCurrentA: 0,
      faultState: 'open_switch',
      faultMessage: 'Switch K is open. Close the switch to complete the circuit.'
    };
  }

  if (state.ammeterConnection === 'parallel') {
    return {
      ...state,
      circuitValid: false,
      measuredVoltageV: Number(state.voltageV.toFixed(2)),
      measuredCurrentA: 9.99,
      faultState: 'short_circuit_ammeter',
      faultMessage: 'Short-circuit alert! Ammeter has very low resistance and must NEVER be placed in parallel. Reconnect Ammeter in series.'
    };
  }

  if (state.voltmeterConnection === 'series') {
    return {
      ...state,
      circuitValid: false,
      measuredVoltageV: Number(state.voltageV.toFixed(2)),
      measuredCurrentA: 0.0,
      faultState: 'open_path_voltmeter',
      faultMessage: 'Zero current! Voltmeter has very high resistance; placing it in series blocks loop current. Reconnect Voltmeter in parallel across R.'
    };
  }

  // Valid series ammeter + parallel voltmeter + closed switch -> Ohm's Law I = V / R
  const vSet = Math.min(12, Math.max(0.5, Number(state.voltageV) || 2.0));
  const tick = Number(state.readingTick || 0) + 1;
  const noiseFactor = deterministicMicroVariation(`ohm:${vSet}:${state.trueResistanceOhm}:${tick}`, 0.018);
  const currentA = Number(((vSet / state.trueResistanceOhm) * noiseFactor).toFixed(2));
  return {
    ...state,
    voltageV: vSet,
    readingTick: tick,
    circuitValid: true,
    measuredVoltageV: Number(vSet.toFixed(2)),
    measuredCurrentA: currentA,
    faultState: null,
    faultMessage: `Circuit valid! Reading V = ${vSet.toFixed(2)} V, I = ${currentA.toFixed(2)} A. Vary voltage cleanly across trials.`
  };
}

function getIndicatorReaction(sampleId, indicator) {
  const sol = SAMPLE_CHEMISTRY_SOLUTIONS[sampleId];
  if (!sol) return null;

  if (indicator === 'blue_litmus') {
    if (sol.ph < 6.5) return { colorName: 'Turns Red (Acidic)', hex: '#dc2626', pHLabel: `Acidic (pH ~${sol.ph})` };
    return { colorName: 'Remains Blue (No Change)', hex: '#2563eb', pHLabel: sol.ph === 7 ? 'Neutral or Basic' : 'Basic' };
  }
  if (indicator === 'red_litmus') {
    if (sol.ph > 7.5) return { colorName: 'Turns Blue (Basic)', hex: '#2563eb', pHLabel: `Basic (pH ~${sol.ph})` };
    return { colorName: 'Remains Red (No Change)', hex: '#dc2626', pHLabel: sol.ph === 7 ? 'Neutral or Acidic' : 'Acidic' };
  }
  if (indicator === 'phenolphthalein') {
    if (sol.ph >= 8.2) return { colorName: 'Bright Pink / Magenta', hex: '#ec4899', pHLabel: 'Basic (pH > 8.2)' };
    return { colorName: 'Remains Colorless', hex: '#f1f5f9', pHLabel: 'Acidic or Neutral (pH < 8.2)' };
  }
  if (indicator === 'methyl_orange') {
    if (sol.ph <= 4.4) return { colorName: 'Red / Pinkish-Red', hex: '#e11d48', pHLabel: 'Acidic (pH <= 4.4)' };
    return { colorName: 'Yellow / Orange-Yellow', hex: '#eab308', pHLabel: 'Neutral or Basic (pH > 4.4)' };
  }
  if (indicator === 'universal_ph') {
    if (sol.ph <= 2.5) return { colorName: `Deep Red (pH ~${sol.ph})`, hex: '#dc2626', pHLabel: `pH ${sol.ph} (Strong Acid)` };
    if (sol.ph <= 5.5) return { colorName: `Orange-Yellow (pH ~${sol.ph})`, hex: '#f97316', pHLabel: `pH ${sol.ph} (Weak Acid)` };
    if (sol.ph >= 6.5 && sol.ph <= 7.5) return { colorName: 'Apple Green (pH 7)', hex: '#22c55e', pHLabel: 'pH 7 (Neutral)' };
    return { colorName: `Dark Violet-Blue (pH ~${sol.ph})`, hex: '#7c3aed', pHLabel: `pH ${sol.ph} (Strong Base)` };
  }
  return null;
}

function executeBenchAction(experimentId, rawState, action, payload = {}) {
  const state = JSON.parse(JSON.stringify(rawState || {}));

  // ---------------- PHYSICS 1: OHM'S LAW ----------------
  if (experimentId === 'phys_ohms_law') {
    if (action === 'place_component') {
      const comp = String(payload.componentId || '');
      const valid = ['battery', 'resistor', 'ammeter', 'voltmeter', 'switch_key'];
      if (!valid.includes(comp)) return { state, feedback: 'Unknown circuit component.', isError: true };
      const set = new Set(state.placedComponents || []);
      set.add(comp);
      state.placedComponents = [...set];
      const next = computeOhmReadings(state);
      return { state: next, feedback: `${comp.replace('_', ' ')} placed on circuit board.`, isError: false };
    }
    if (action === 'connect_wire') {
      if (Array.isArray(payload.wires)) {
        // Real terminal-to-terminal drag wiring topology evaluator
        const wireEdges = payload.wires
          .map((w) => [String(w.from || ''), String(w.to || '')].sort().join('--'))
          .filter(Boolean);
        state.wires = [...new Set(wireEdges)];
        const hasEdge = (a, b) => state.wires.includes([a, b].sort().join('--'));

        const ammeterInSeries = (hasEdge('switch_out', 'ammeter_pos') || hasEdge('battery_pos', 'ammeter_pos'))
          && (hasEdge('ammeter_neg', 'resistor_in') || hasEdge('ammeter_neg', 'switch_in'));
        const ammeterInParallel = hasEdge('ammeter_pos', 'resistor_in') && hasEdge('ammeter_neg', 'resistor_out');

        const voltmeterInParallel = (hasEdge('voltmeter_pos', 'resistor_in') && hasEdge('voltmeter_neg', 'resistor_out'))
          || (hasEdge('voltmeter_pos', 'resistor_out') && hasEdge('voltmeter_neg', 'resistor_in'));
        const voltmeterInSeries = (hasEdge('ammeter_neg', 'voltmeter_pos') && hasEdge('voltmeter_neg', 'resistor_in'))
          || (hasEdge('switch_out', 'voltmeter_pos') && hasEdge('voltmeter_neg', 'resistor_in'));

        if (ammeterInParallel) state.ammeterConnection = 'parallel';
        else if (ammeterInSeries) state.ammeterConnection = 'series';
        else state.ammeterConnection = 'unconnected';

        if (voltmeterInSeries) state.voltmeterConnection = 'series';
        else if (voltmeterInParallel) state.voltmeterConnection = 'parallel';
        else state.voltmeterConnection = 'unconnected';
      } else {
        const meter = String(payload.meter || '');
        const mode = String(payload.mode || '');
        if (meter === 'ammeter' && ['series', 'parallel'].includes(mode)) {
          state.ammeterConnection = mode;
        } else if (meter === 'voltmeter' && ['parallel', 'series'].includes(mode)) {
          state.voltmeterConnection = mode;
        } else {
          return { state, feedback: 'Connect wires between component terminals.', isError: true };
        }
      }
      const next = computeOhmReadings(state);
      return { state: next, feedback: next.faultMessage, isError: next.faultState === 'short_circuit_ammeter' || next.faultState === 'open_path_voltmeter' };
    }
    if (action === 'toggle_switch') {
      state.switchClosed = payload.closed !== undefined ? Boolean(payload.closed) : !state.switchClosed;
      const next = computeOhmReadings(state);
      return { state: next, feedback: next.faultMessage, isError: Boolean(next.faultState && next.faultState !== 'open_switch') };
    }
    if (action === 'set_voltage') {
      const v = Number(payload.voltageV);
      if (!Number.isFinite(v) || v < 0.5 || v > 12) {
        return { state, feedback: 'Set battery voltage between 0.5 V and 12.0 V.', isError: true };
      }
      state.voltageV = Number(v.toFixed(1));
      const next = computeOhmReadings(state);
      return { state: next, feedback: next.faultMessage, isError: Boolean(next.faultState && next.faultState !== 'open_switch') };
    }
    if (action === 'reset_bench') {
      const fresh = createInitialBenchState('phys_ohms_law');
      fresh.trueResistanceOhm = state.trueResistanceOhm || fresh.trueResistanceOhm;
      return { state: fresh, feedback: 'Circuit bench reset cleanly.', isError: false };
    }
  }

  // ---------------- PHYSICS 2: SIMPLE PENDULUM ----------------
  if (experimentId === 'phys_simple_pendulum') {
    if (action === 'place_apparatus') {
      state.standPlaced = true;
      state.bobAttached = true;
      return { state, feedback: 'Retort stand and metallic bob assembled cleanly.', isError: false };
    }
    if (action === 'set_length') {
      const len = Number(payload.lengthM);
      if (!Number.isFinite(len) || len < 0.4 || len > 1.4) {
        return { state, feedback: 'Select effective string length between 0.40 m and 1.40 m.', isError: true };
      }
      state.lengthM = Number(len.toFixed(2));
      state.isSwinging = false;
      state.oscillationsElapsed = 0;
      state.stopwatchTimeS = 0;
      return { state, feedback: `Pendulum length set to ${state.lengthM.toFixed(2)} m.`, isError: false };
    }
    if (action === 'set_angle') {
      const ang = Number(payload.angleDeg);
      if (!Number.isFinite(ang) || ang < 3 || ang > 45) {
        return { state, feedback: 'Select release angle between 3° and 45°.', isError: true };
      }
      state.angleDeg = Math.round(ang);
      state.angleWarning = state.angleDeg > 15
        ? `Release angle ${state.angleDeg}° exceeds 15°! Small-angle approximation (T = 2π√(L/g)) becomes less accurate.`
        : null;
      return {
        state,
        feedback: state.angleWarning || `Small release angle set to ${state.angleDeg}° (valid SHM range).`,
        isError: Boolean(state.angleWarning)
      };
    }
    if (action === 'run_oscillations') {
      if (!state.standPlaced || !state.bobAttached) {
        return { state, feedback: 'Assemble the retort stand and metallic bob before releasing the pendulum.', isError: true };
      }
      const nCount = Math.min(30, Math.max(1, parseInt(payload.oscillationsN || '20', 10)));
      const g = state.trueGravityMs2 || 9.81;
      // Nonlinear correction if angle > 15 deg so physics authentically reflects large-angle error!
      const rad = (state.angleDeg * Math.PI) / 180;
      const largeAngleFactor = 1 + (rad * rad) / 16;
      const reactionError = deterministicMicroVariation(`pend:${state.lengthM}:${nCount}`, 0.008);
      const exactT = 2 * Math.PI * Math.sqrt(state.lengthM / g) * largeAngleFactor;
      const totalTime = Number((exactT * nCount * reactionError).toFixed(2));

      state.isSwinging = false;
      state.oscillationsElapsed = nCount;
      state.stopwatchTimeS = totalTime;
      state.periodEstimateS = Number((totalTime / nCount).toFixed(3));

      const lowCountMsg = nCount < 10
        ? `Timed ${nCount} oscillation(s) = ${totalTime} s. Timing 10–20 oscillations gives much lower reaction error!`
        : `Timed ${nCount} oscillations = ${totalTime} s (T ≈ ${state.periodEstimateS} s). Ready to record Trial.`;
      return { state, feedback: lowCountMsg, isError: false };
    }
    if (action === 'reset_bench') {
      const fresh = createInitialBenchState('phys_simple_pendulum');
      fresh.trueGravityMs2 = state.trueGravityMs2 || 9.81;
      return { state: fresh, feedback: 'Pendulum bench reset.', isError: false };
    }
  }

  // ---------------- CHEMISTRY 1: ACID-BASE INDICATORS ----------------
  if (experimentId === 'chem_acid_base_indicators') {
    if (action === 'wear_ppe') {
      state.ppeWorn = true;
      return { state, feedback: 'Safety goggles and gloves equipped. Safe to begin indicator tests.', isError: false };
    }
    if (!state.ppeWorn && action !== 'reset_bench') {
      return { state, feedback: 'Safety first: put on safety goggles & gloves before handling solutions.', isError: true };
    }
    if (action === 'select_sample') {
      const sid = String(payload.sampleId || '');
      if (!SAMPLE_CHEMISTRY_SOLUTIONS[sid]) return { state, feedback: 'Invalid sample tube.', isError: true };
      state.activeSampleId = sid;
      return { state, feedback: `Selected ${sid} test tube.`, isError: false };
    }
    if (action === 'add_indicator') {
      const sid = String(payload.sampleId || state.activeSampleId || 'S1');
      const indicator = String(payload.indicator || '');
      const tube = state.tubes?.[sid];
      if (!tube) return { state, feedback: 'Invalid sample tube.', isError: true };
      if (tube.testedIndicator && tube.testedIndicator !== indicator) {
        return {
          state,
          feedback: `${sid} already contains ${tube.testedIndicator.replace('_', ' ')}! Rinse the test tube before testing another indicator to avoid false colors.`,
          isError: true
        };
      }
      const rxn = getIndicatorReaction(sid, indicator);
      if (!rxn) return { state, feedback: 'Unknown indicator selected.', isError: true };
      state.activeSampleId = sid;
      state.activeIndicator = indicator;
      state.tubes[sid] = {
        ...tube,
        testedIndicator: indicator,
        observedColorName: rxn.colorName,
        observedHex: rxn.hex,
        estimatedPh: rxn.pHLabel
      };
      return { state, feedback: `${sid} + ${indicator.replace(/_/g, ' ')} -> ${rxn.colorName}. Record this observation.`, isError: false };
    }
    if (action === 'rinse_tube') {
      const sid = String(payload.sampleId || state.activeSampleId || 'S1');
      const sol = SAMPLE_CHEMISTRY_SOLUTIONS[sid];
      if (!sol) return { state, feedback: 'Invalid sample tube.', isError: true };
      state.tubes[sid] = {
        testedIndicator: null,
        observedColorName: sid === 'S2' ? 'Pale Yellow' : 'Colorless',
        observedHex: sol.hexColor,
        estimatedPh: null,
        userClassification: state.tubes[sid]?.userClassification || null
      };
      return { state, feedback: `Rinsed ${sid} cleanly with distilled water and refilled fresh sample.`, isError: false };
    }
    if (action === 'classify_sample') {
      const sid = String(payload.sampleId || state.activeSampleId || 'S1');
      const cls = String(payload.classification || '');
      if (!['strong_acid', 'weak_acid', 'neutral', 'strong_base'].includes(cls)) {
        return { state, feedback: 'Choose Strong Acid, Weak Acid, Neutral, or Strong Base.', isError: true };
      }
      if (!state.tubes[sid]?.testedIndicator) {
        return { state, feedback: `Test ${sid} with an indicator before classifying it!`, isError: true };
      }
      state.tubes[sid].userClassification = cls;
      return { state, feedback: `Recorded classification for ${sid}.`, isError: false };
    }
    if (action === 'reset_bench') {
      return { state: createInitialBenchState('chem_acid_base_indicators'), feedback: 'Chemistry rack cleaned and reset.', isError: false };
    }
  }

  // ---------------- CHEMISTRY 2: VOLUMETRIC TITRATION ----------------
  if (experimentId === 'chem_titration') {
    if (action === 'wear_ppe') {
      state.ppeWorn = true;
      return { state, feedback: 'Safety goggles and lab coat confirmed.', isError: false };
    }
    if (!state.ppeWorn && action !== 'reset_bench') {
      return { state, feedback: 'Safety precaution: confirm PPE (goggles & coat) before starting titration.', isError: true };
    }
    if (action === 'rinse_and_fill_burette') {
      state.buretteRinsed = true;
      state.buretteFilled = true;
      state.initialReadingMl = 0.0;
      state.currentVolumeAddedMl = 0.0;
      return { state, feedback: 'Burette rinsed and filled with 0.10 M NaOH to 0.0 mL zero mark.', isError: false };
    }
    if (action === 'pipette_analyte') {
      state.pipettedAnalyte = true;
      return { state, feedback: 'Pipetted 20.0 mL unknown HCl into the conical flask.', isError: false };
    }
    if (action === 'add_indicator') {
      if (!state.pipettedAnalyte) {
        return { state, feedback: 'Pipette 20.0 mL HCl into the conical flask before adding Phenolphthalein.', isError: true };
      }
      state.indicatorAdded = true;
      state.flaskColorHex = '#f8fafc';
      state.flaskColorName = 'Colorless (with Phenolphthalein)';
      return { state, feedback: 'Added 2 drops of Phenolphthalein. Flask remains colorless in acid.', isError: false };
    }
    if (action === 'release_titrant') {
      if (!state.buretteFilled || !state.pipettedAnalyte) {
        return { state, feedback: 'Fill the burette and pipette 20.0 mL HCl first.', isError: true };
      }
      const stepMl = Number(payload.volumeMl || 1.0);
      if (!Number.isFinite(stepMl) || stepMl <= 0 || stepMl > 10) {
        return { state, feedback: 'Release between 0.1 mL and 10.0 mL at a time.', isError: true };
      }
      const nextVol = Number(Math.min(50.0, state.currentVolumeAddedMl + stepMl).toFixed(1));
      state.currentVolumeAddedMl = nextVol;

      const eqVol = state.equivalenceVolumeMl || 24.0;
      if (!state.indicatorAdded) {
        state.flaskColorHex = '#f8fafc';
        state.flaskColorName = 'Colorless (NO INDICATOR)';
        state.endpointStatus = nextVol >= eqVol ? 'blind_overshoot' : 'clear';
        return {
          state,
          feedback: nextVol >= eqVol
            ? 'Notice both solutions stay colorless even past neutralisation because Phenolphthalein was not added! Reset or add indicator next trial.'
            : `Released ${stepMl.toFixed(1)} mL (Total: ${nextVol.toFixed(1)} mL). Solution looks clear—did you add indicator?`,
          isError: nextVol >= eqVol
        };
      }

      if (nextVol < eqVol - 0.8) {
        state.flaskColorHex = '#f8fafc';
        state.flaskColorName = 'Colorless (acid excess)';
        state.endpointStatus = 'clear';
      } else if (nextVol < eqVol - 0.1) {
        state.flaskColorHex = '#fdf2f8';
        state.flaskColorName = 'Momentary Pink Fades on Swirling (Near Endpoint!)';
        state.endpointStatus = 'near_endpoint';
      } else if (nextVol <= eqVol + 0.3) {
        state.flaskColorHex = '#fbcfe8';
        state.flaskColorName = 'Persistent Faint Pale Pink (Endpoint Reached!)';
        state.endpointStatus = 'pale_pink_endpoint';
      } else {
        state.flaskColorHex = '#db2777';
        state.flaskColorName = 'Deep Magenta (Endpoint Overshot!)';
        state.endpointStatus = 'overshot_magenta';
      }

      return {
        state,
        feedback: `Burette reading: ${nextVol.toFixed(1)} mL — Flask is ${state.flaskColorName}.`,
        isError: state.endpointStatus === 'overshot_magenta'
      };
    }
    if (action === 'reset_flask_next_trial') {
      state.pipettedAnalyte = false;
      state.indicatorAdded = false;
      state.initialReadingMl = 0.0;
      state.currentVolumeAddedMl = 0.0;
      state.flaskColorHex = '#f8fafc';
      state.flaskColorName = 'Colorless';
      state.endpointStatus = 'not_started';
      return { state, feedback: 'Conical flask rinsed and burette refilled to 0.0 mL for next concordant trial.', isError: false };
    }
    if (action === 'reset_bench') {
      const fresh = createInitialBenchState('chem_titration');
      fresh.trueAnalyteMolarity = state.trueAnalyteMolarity;
      fresh.equivalenceVolumeMl = state.equivalenceVolumeMl;
      return { state: fresh, feedback: 'Titration bench reset cleanly.', isError: false };
    }
  }

  return { state, feedback: 'Unsupported action for this experiment.', isError: true };
}

function buildValidatedTrial(experimentId, benchState, trialNumber, userNotes = '', existingTrials = []) {
  if (experimentId === 'phys_ohms_law') {
    if (!benchState.circuitValid || benchState.faultState) {
      return { ok: false, message: benchState.faultMessage || 'Complete a valid closed circuit before recording a reading.' };
    }
    const v = Number(benchState.measuredVoltageV);
    const i = Number(benchState.measuredCurrentA);
    if (!(v > 0 && i > 0)) return { ok: false, message: 'No nonzero meter reading available to record.' };
    const duplicateV = (existingTrials || []).some((t) => Math.abs(Number(t.measurements?.voltageV) - v) < 0.49);
    if (duplicateV) {
      return { ok: false, message: `You already recorded V ≈ ${v.toFixed(1)} V. Adjust the DC voltage dial by at least 0.5 V before recording your next trial!` };
    }
    return {
      ok: true,
      trial: {
        trialNumber,
        inputs: { voltageV: v },
        measurements: { voltageV: v, currentA: i },
        calculated: { ratioR: Number((v / i).toFixed(2)) },
        qualitativeObservation: userNotes || `Steady meter reading at ${v.toFixed(1)} V`,
        validated: true
      }
    };
  }

  if (experimentId === 'phys_simple_pendulum') {
    if (!benchState.oscillationsElapsed || !(benchState.stopwatchTimeS > 0)) {
      return { ok: false, message: 'Release the pendulum and measure stopwatch time before recording a trial.' };
    }
    const L = Number(benchState.lengthM);
    const duplicateL = (existingTrials || []).some((t) => Math.abs(Number(t.measurements?.lengthM) - L) < 0.09);
    if (duplicateL) {
      return { ok: false, message: `You already recorded length L = ${L.toFixed(2)} m. Change string length by at least 0.10 m and re-time before recording!` };
    }
    const N = Number(benchState.oscillationsElapsed);
    const t = Number(benchState.stopwatchTimeS);
    const T = Number((t / N).toFixed(3));
    const tSq = Number((T * T).toFixed(3));
    const calcG = Number(((4 * Math.PI * Math.PI * L) / tSq).toFixed(2));
    return {
      ok: true,
      trial: {
        trialNumber,
        inputs: { lengthM: L, angleDeg: benchState.angleDeg },
        measurements: { lengthM: L, oscillationsN: N, totalTimeS: t },
        calculated: { periodT: T, tSquared: tSq, calcG },
        qualitativeObservation: userNotes || `Measured ${N} swings at L = ${L.toFixed(2)} m`,
        validated: true
      }
    };
  }

  if (experimentId === 'chem_acid_base_indicators') {
    const sid = benchState.activeSampleId || 'S1';
    const tube = benchState.tubes?.[sid];
    if (!tube || !tube.testedIndicator) {
      return { ok: false, message: `Add an indicator to ${sid} before recording an observation.` };
    }
    const dupTest = (existingTrials || []).some((t) => t.inputs?.sampleCode === sid && t.inputs?.indicator === tube.testedIndicator);
    if (dupTest) {
      return { ok: false, message: `Already recorded ${sid} with ${tube.testedIndicator.replace(/_/g, ' ')}. Test another sample tube or rinse and try a different indicator.` };
    }
    return {
      ok: true,
      trial: {
        trialNumber,
        inputs: { sampleCode: sid, indicator: tube.testedIndicator },
        measurements: {
          sampleCode: sid,
          indicatorName: tube.testedIndicator.replace(/_/g, ' '),
          observedColor: tube.observedColorName,
          observedPh: tube.estimatedPh
        },
        calculated: { userClassification: tube.userClassification || null },
        qualitativeObservation: userNotes || `${sid}: ${tube.observedColorName}`,
        validated: true
      }
    };
  }

  if (experimentId === 'chem_titration') {
    if (!benchState.indicatorAdded || !(benchState.currentVolumeAddedMl > 0)) {
      return { ok: false, message: 'Add indicator and release NaOH from the burette before recording a titration trial.' };
    }
    if (!['pale_pink_endpoint', 'overshot_magenta'].includes(benchState.endpointStatus)) {
      return { ok: false, message: 'Continue titrating drop-by-drop until the persistent pale pink endpoint appears.' };
    }
    const vInit = Number(benchState.initialReadingMl || 0);
    const vFinal = Number(benchState.currentVolumeAddedMl);
    const vUsed = Number((vFinal - vInit).toFixed(1));
    return {
      ok: true,
      trial: {
        trialNumber,
        inputs: { analyteVolumeMl: benchState.analyteVolumeMl, titrantMolarity: benchState.titrantMolarity },
        measurements: {
          initialBuretteMl: vInit,
          finalBuretteMl: vFinal,
          volumeUsedMl: vUsed,
          endpointStatus: benchState.endpointStatus === 'pale_pink_endpoint' ? 'Pale Pink Endpoint' : 'Overshot Magenta'
        },
        calculated: { endpointValid: benchState.endpointStatus === 'pale_pink_endpoint' },
        qualitativeObservation: userNotes || `Color changed to ${benchState.flaskColorName} at ${vUsed.toFixed(1)} mL`,
        validated: true
      }
    };
  }

  return { ok: false, message: 'Unsupported experiment trial schema.' };
}

function verifyStudentCalculation(experimentId, session, { submittedResult = null, formulaUsed = '', substitutionText = '', classifications = {} } = {}) {
  const trials = session.trials || [];
  if (trials.length === 0) {
    return { ok: false, message: 'Record your experimental observations before submitting calculations.' };
  }

  if (experimentId === 'phys_ohms_law') {
    const validRatios = trials.map((t) => Number(t.calculated?.ratioR)).filter(Number.isFinite);
    const expectedMeanR = Number((validRatios.reduce((a, b) => a + b, 0) / validRatios.length).toFixed(2));
    const subNum = Number(submittedResult);
    if (!Number.isFinite(subNum) || subNum <= 0) {
      return { ok: false, message: 'Enter a valid positive numeric resistance value in Ohms (Ω).' };
    }
    const errPct = Number((Math.abs(subNum - expectedMeanR) / expectedMeanR * 100).toFixed(2));
    const within = errPct <= 6.0;
    return {
      ok: true,
      isWithinTolerance: within,
      expectedResult: expectedMeanR,
      submittedResult: subNum,
      unit: 'Ω',
      percentError: errPct,
      formulaUsed: formulaUsed || 'R = V / I',
      substitutionText,
      feedback: within
        ? `Accurate calculation! Your R = ${subNum.toFixed(2)} Ω matches trial mean ${expectedMeanR.toFixed(2)} Ω (${errPct}% difference).`
        : `Check your calculation: trial mean from your readings is ~${expectedMeanR.toFixed(2)} Ω (you entered ${subNum.toFixed(2)} Ω, ${errPct}% off). Use R = V / I for each trial and average.`
    };
  }

  if (experimentId === 'phys_simple_pendulum') {
    const validGs = trials.map((t) => Number(t.calculated?.calcG)).filter(Number.isFinite);
    const expectedMeanG = Number((validGs.reduce((a, b) => a + b, 0) / validGs.length).toFixed(2));
    const subNum = Number(submittedResult);
    if (!Number.isFinite(subNum) || subNum <= 0) {
      return { ok: false, message: 'Enter a valid numeric acceleration value in m/s².' };
    }
    const errPct = Number((Math.abs(subNum - expectedMeanG) / expectedMeanG * 100).toFixed(2));
    const within = errPct <= 6.0;
    return {
      ok: true,
      isWithinTolerance: within,
      expectedResult: expectedMeanG,
      submittedResult: subNum,
      unit: 'm/s²',
      percentError: errPct,
      formulaUsed: formulaUsed || 'g = 4π²L / T²',
      substitutionText,
      feedback: within
        ? `Verified! Your experimental g = ${subNum.toFixed(2)} m/s² aligns with your readings (mean ${expectedMeanG.toFixed(2)} m/s²).`
        : `Recheck g = 4π²L / T²: your recorded lengths and times yield mean ${expectedMeanG.toFixed(2)} m/s² (${errPct}% difference).`
    };
  }

  if (experimentId === 'chem_acid_base_indicators') {
    const testedSamples = [...new Set(trials.map((t) => t.measurements?.sampleCode).filter(Boolean))];
    let correctCount = 0;
    const details = [];
    for (const sid of testedSamples) {
      const actualNature = SAMPLE_CHEMISTRY_SOLUTIONS[sid]?.nature;
      const picked = classifications[sid] || session.benchState?.tubes?.[sid]?.userClassification || null;
      const ok = picked === actualNature;
      if (ok) correctCount += 1;
      details.push(`${sid}: ${ok ? 'Correct' : `Check indicator pattern (${picked || 'unclassified'})`}`);
    }
    const within = testedSamples.length >= 2 && correctCount >= Math.max(2, testedSamples.length - 1);
    return {
      ok: true,
      isWithinTolerance: within,
      expectedResult: testedSamples.length,
      submittedResult: correctCount,
      submittedSecondaryMap: classifications,
      unit: 'samples',
      percentError: testedSamples.length ? Number((((testedSamples.length - correctCount) / testedSamples.length) * 100).toFixed(1)) : 0,
      formulaUsed: 'Litmus / Phenolphthalein / Methyl Orange / Universal pH rules',
      substitutionText: details.join(' | '),
      feedback: within
        ? `Great chemical interpretation! ${correctCount}/${testedSamples.length} tested samples classified accurately.`
        : `Identified ${correctCount}/${testedSamples.length} samples accurately. Re-check Universal pH or Litmus results and retry.`
    };
  }

  if (experimentId === 'chem_titration') {
    const validVols = trials.map((t) => Number(t.measurements?.volumeUsedMl)).filter(Number.isFinite);
    const meanV2 = validVols.reduce((a, b) => a + b, 0) / validVols.length;
    const expectedM1 = Number(((0.10 * meanV2) / 20.0).toFixed(3));
    const subNum = Number(submittedResult);
    if (!Number.isFinite(subNum) || subNum <= 0) {
      return { ok: false, message: 'Enter a positive molarity M₁ (mol/L or M).' };
    }
    const errPct = Number((Math.abs(subNum - expectedM1) / expectedM1 * 100).toFixed(2));
    const within = errPct <= 6.5;
    return {
      ok: true,
      isWithinTolerance: within,
      expectedResult: expectedM1,
      submittedResult: subNum,
      unit: 'M',
      percentError: errPct,
      formulaUsed: formulaUsed || 'M1 = (M2 * V2) / V1',
      substitutionText,
      feedback: within
        ? `Exact stoichiometry! Your M₁ = ${subNum.toFixed(3)} M matches mean burette volume ${meanV2.toFixed(1)} mL (${expectedM1.toFixed(3)} M).`
        : `Use M₁ = (0.10 M × ${meanV2.toFixed(1)} mL) / 20.0 mL = ${expectedM1.toFixed(3)} M (entered ${subNum.toFixed(3)} M).`
    };
  }

  return { ok: false, message: 'Calculation verifier unavailable for this experiment.' };
}

module.exports = {
  SAMPLE_CHEMISTRY_SOLUTIONS,
  createInitialBenchState,
  sanitizeBenchStateForClient,
  executeBenchAction,
  buildValidatedTrial,
  verifyStudentCalculation
};
