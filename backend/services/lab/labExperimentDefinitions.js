const LAB_EXPERIMENTS = [
  {
    experimentId: 'phys_ohms_law',
    subject: 'physics',
    title: "Verification of Ohm's Law (V–I Characteristics)",
    chapterTopic: 'Electricity: Potential Difference, Current & Resistance',
    minGrade: 8,
    maxGrade: 12,
    difficulty: 'Intermediate',
    estimatedMinutes: 18,
    subjectAliases: ['physics', 'science', 'general science', 'electricity'],
    kgSearchTerms: ['ohm', 'current', 'voltage', 'potential difference', 'resistance', 'circuit', 'ammeter', 'voltmeter'],
    prerequisiteTopicHints: ['Electric Charge and Potential Difference', 'Electric Current (Rate of Flow of Charge)'],
    objective: 'Verify that electric current (I) flowing through a metallic conductor is directly proportional to potential difference (V) across its ends at constant temperature, and determine its resistance R.',
    principle: 'Ohm’s Law states V = I × R (where R is resistance in Ohms, Ω). A linear V vs. I graph passing through the origin confirms constant ohmic resistance.',
    safetyPrecautions: [
      'Always connect the Ammeter in series and Voltmeter in parallel across the resistor.',
      'Never connect an Ammeter directly in parallel across a battery or resistor—its negligible resistance causes a dangerous short-circuit current surge.',
      'Keep the switch/plug key open while assembling or modifying circuit connections.',
      'Avoid passing high current for extended durations so the resistor coil does not overheat and change R.'
    ],
    apparatus: [
      { id: 'battery', name: 'DC Battery Eliminator (0–12 V)', purpose: 'Supplies controllable potential difference across the circuit.', usageRule: 'Set voltage step-by-step between 1 V and 10 V.', precaution: 'Keep switch open before changing connections.' },
      { id: 'resistor', name: 'Unknown Nichrome Resistor Coil (R)', purpose: 'Conductor whose ohmic resistance is being measured.', usageRule: 'Acts as the load across which voltage drop is measured.', precaution: 'Do not exceed rated voltage.' },
      { id: 'ammeter', name: 'DC Ammeter (0–3 A)', purpose: 'Measures electric current flowing through the circuit in Amperes (A).', usageRule: 'Must be wired in SERIES with the battery and resistor.', precaution: 'Parallel connection causes overcurrent fault.' },
      { id: 'voltmeter', name: 'DC Voltmeter (0–15 V)', purpose: 'Measures potential difference across the resistor in Volts (V).', usageRule: 'Must be wired in PARALLEL across the resistor terminals.', precaution: 'Series placement blocks current because of high internal resistance.' },
      { id: 'switch_key', name: 'Plug Key / Switch (K)', purpose: 'Opens or closes the electrical path safely.', usageRule: 'Close only when connections are verified.', precaution: 'Open key between readings.' }
    ],
    procedureSteps: [
      { step: 1, title: 'Identify & Place Apparatus', instruction: 'Inspect every component, then place the Battery, Resistor, Ammeter, Voltmeter, and Switch onto the bench.' },
      { step: 2, title: 'Wire Circuit Correctly', instruction: 'Connect the Ammeter in SERIES, connect the Voltmeter in PARALLEL across the Resistor, and ensure a complete loop.' },
      { step: 3, title: 'Close Switch & Vary Voltage', instruction: 'Close the Switch, adjust DC voltage between 1.5 V and 10 V, observe stable Ammeter and Voltmeter readings, and capture at least 3 distinct trials.' },
      { step: 4, title: 'Analyze V–I Graph & Compute R', instruction: 'Inspect the V vs I graph and compute resistance R = V / I in Ohms (Ω).' }
    ],
    minTrials: 3,
    observationSchema: {
      columns: [
        { key: 'trialNumber', label: 'Trial #' },
        { key: 'voltageV', label: 'Voltmeter V (V)' },
        { key: 'currentA', label: 'Ammeter I (A)' },
        { key: 'ratioR', label: 'R = V / I (Ω)' }
      ],
      graphSpec: {
        xKey: 'currentA',
        xLabel: 'Current I (A)',
        yKey: 'voltageV',
        yLabel: 'Potential Difference V (V)',
        expectedRelation: 'Linear line passing through origin; slope = R'
      }
    },
    calculationSpec: {
      formulaDisplay: 'R = V / I  (Mean across trials or slope ΔV / ΔI)',
      targetLabel: 'Mean Experimental Resistance (R)',
      unit: 'Ω',
      tolerancePct: 6
    },
    assessmentQuestions: [
      {
        questionId: 'ohm_q1',
        category: 'apparatus',
        questionText: 'How must an Ammeter and Voltmeter be connected to measure current through and voltage across a resistor R?',
        options: [
          'Ammeter in parallel across R; Voltmeter in series',
          'Both Ammeter and Voltmeter in parallel across R',
          'Ammeter in series; Voltmeter in parallel across R',
          'Both Ammeter and Voltmeter in series'
        ],
        correctAnswer: 'Ammeter in series; Voltmeter in parallel across R',
        explanation: 'An ammeter has very low resistance and measures the same loop current in series, while a high-resistance voltmeter measures potential difference across R in parallel.'
      },
      {
        questionId: 'ohm_q2',
        category: 'error_identification',
        questionText: 'What happens if a student accidentally places the Ammeter in parallel across the resistor and closes the switch?',
        options: [
          'Current drops cleanly to 0.00 A without fault',
          'Excessive short-circuit current bypasses R and risks damaging the ammeter',
          'Voltmeter reading doubles while current halves',
          'Resistance R doubles permanently'
        ],
        correctAnswer: 'Excessive short-circuit current bypasses R and risks damaging the ammeter',
        explanation: 'Because an ammeter has near-zero internal resistance, placing it in parallel creates a short-circuit path.'
      },
      {
        questionId: 'ohm_q3',
        category: 'calculation',
        questionText: 'If a resistor reads V = 6.0 V and I = 1.20 A, what is its resistance R?',
        options: ['7.2 Ω', '0.20 Ω', '4.8 Ω', '5.0 Ω'],
        correctAnswer: '5.0 Ω',
        explanation: 'By Ohm’s Law, R = V / I = 6.0 / 1.20 = 5.0 Ω.'
      },
      {
        questionId: 'ohm_q4',
        category: 'safety_and_procedure',
        questionText: 'Why should the plug key (switch) be opened between trials during the Ohm’s Law experiment?',
        options: [
          'To increase battery EMF above 12 V',
          'To prevent heating of the resistor coil so temperature and R stay constant',
          'To turn the voltmeter into an ammeter',
          'To reverse current polarity'
        ],
        correctAnswer: 'To prevent heating of the resistor coil so temperature and R stay constant',
        explanation: 'Ohm’s law holds strictly at constant physical conditions (especially temperature); overheating increases metallic resistance.'
      }
    ]
  },

  {
    experimentId: 'phys_simple_pendulum',
    subject: 'physics',
    title: 'Simple Pendulum: Acceleration Due to Gravity (g)',
    chapterTopic: 'Motion, Oscillations & Gravitation',
    minGrade: 7,
    maxGrade: 12,
    difficulty: 'Intermediate',
    estimatedMinutes: 20,
    subjectAliases: ['physics', 'science', 'general science', 'mechanics', 'gravitation'],
    kgSearchTerms: ['pendulum', 'gravity', 'oscillation', 'time period', 'motion', 'acceleration', 'frequency'],
    prerequisiteTopicHints: ['Uniform and Non-Uniform Motion', 'Periodic Time and Frequency'],
    objective: 'Investigate how the time period T of a simple pendulum depends on string length L, verify L ∝ T², and calculate acceleration due to gravity g.',
    principle: 'For small angular amplitudes (≤ 15°), the time period is T = 2π√(L / g), independent of bob mass. Squaring gives g = 4π²L / T².',
    safetyPrecautions: [
      'Ensure the retort stand base rests firmly on the lab bench before suspending the metallic bob.',
      'Use a small angular displacement (≤ 12°) so simple harmonic motion approximation sin θ ≈ θ remains valid.',
      'Time 10 to 20 complete oscillations per trial rather than a single swing to minimize human reaction-time error.'
    ],
    apparatus: [
      { id: 'retort_stand', name: 'Heavy Retort Stand & Clamp', purpose: 'Holds the suspension thread rigidly without wobble.', usageRule: 'Place securely at the center of the bench.', precaution: 'Clamp tightly so effective length L stays constant.' },
      { id: 'pendulum_bob', name: 'Metallic Bob & Measured Thread', purpose: 'Forms the simple pendulum of adjustable length L (m).', usageRule: 'Set length L between 0.40 m and 1.40 m.', precaution: 'Release gently without lateral spin.' },
      { id: 'meter_scale', name: 'Meter Scale (0.01 m resolution)', purpose: 'Measures effective length from suspension point to center of bob.', usageRule: 'Read perpendicular to scale to avoid parallax error.', precaution: 'Record L in meters.' },
      { id: 'stopwatch', name: 'Digital Lab Stopwatch (0.01 s)', purpose: 'Measures total time t for N complete oscillations.', usageRule: 'Start as bob crosses equilibrium, count N ≥ 10 swings, then stop.', precaution: 'Avoid timing only 1 oscillation.' }
    ],
    procedureSteps: [
      { step: 1, title: 'Assemble Stand & Pendulum', instruction: 'Place the Retort Stand, attach the Metallic Bob, and set initial effective length L (e.g., 0.60 m).' },
      { step: 2, title: 'Set Small Release Angle', instruction: 'Set initial displacement angle θ ≤ 12° (small-angle SHM condition).' },
      { step: 3, title: 'Release & Time Multiple Oscillations', instruction: 'Start the pendulum and Stopwatch, count at least 10 complete oscillations (20 recommended), pause/stop stopwatch, and record Trial.' },
      { step: 4, title: 'Repeat Across Lengths & Compute g', instruction: 'Repeat for ≥ 3 distinct lengths (e.g., 0.60 m, 0.90 m, 1.20 m), plot L vs T², and calculate g = 4π²L / T².' }
    ],
    minTrials: 3,
    observationSchema: {
      columns: [
        { key: 'trialNumber', label: 'Trial #' },
        { key: 'lengthM', label: 'Length L (m)' },
        { key: 'oscillationsN', label: 'Oscillations N' },
        { key: 'totalTimeS', label: 'Total Time t (s)' },
        { key: 'periodT', label: 'Period T = t/N (s)' },
        { key: 'tSquared', label: 'T² (s²)' },
        { key: 'calcG', label: 'g = 4π²L/T² (m/s²)' }
      ],
      graphSpec: {
        xKey: 'tSquared',
        xLabel: 'T² (s²)',
        yKey: 'lengthM',
        yLabel: 'Length L (m)',
        expectedRelation: 'Straight line through origin; slope L / T² = g / 4π²'
      }
    },
    calculationSpec: {
      formulaDisplay: 'g = 4π² × (L / T²)   where T = t / N',
      targetLabel: 'Mean Experimental Gravity (g)',
      unit: 'm/s²',
      tolerancePct: 6
    },
    assessmentQuestions: [
      {
        questionId: 'pend_q1',
        category: 'procedure',
        questionText: 'Why do we measure the total time for 10–20 oscillations instead of timing just 1 oscillation?',
        options: [
          'Gravity changes after 10 oscillations',
          'The bob gains mass over multiple swings',
          'Human start/stop reaction error is divided by N, making T much more accurate',
          'Because T depends on bob mass on the first swing only'
        ],
        correctAnswer: 'Human start/stop reaction error is divided by N, making T much more accurate',
        explanation: 'If stopwatch reaction uncertainty is ~0.2 s, dividing over N = 20 swings reduces period uncertainty to ~0.01 s.'
      },
      {
        questionId: 'pend_q2',
        category: 'conceptual',
        questionText: 'If you increase the string length L of a simple pendulum four times (4L), what happens to its time period T?',
        options: [
          'T becomes four times (4T)',
          'T doubles (becomes 2T)',
          'T halves (T/2)',
          'T stays unchanged'
        ],
        correctAnswer: 'T doubles (becomes 2T)',
        explanation: 'Since T = 2π√(L/g), T is proportional to √L. So √4 = 2 times.'
      },
      {
        questionId: 'pend_q3',
        category: 'error_identification',
        questionText: 'Why must the angular amplitude of the bob be kept small (typically ≤ 15°)?',
        options: [
          'Air resistance disappears completely below 15°',
          'The stopwatch stops working above 15°',
          'String length doubles above 15°',
          'Simple harmonic formula T = 2π√(L/g) assumes sin θ ≈ θ (radians)'
        ],
        correctAnswer: 'Simple harmonic formula T = 2π√(L/g) assumes sin θ ≈ θ (radians)',
        explanation: 'At large angles, restoring torque is nonlinear and period increases beyond the small-angle formula.'
      },
      {
        questionId: 'pend_q4',
        category: 'calculation',
        questionText: 'A pendulum completes 20 oscillations in 40.0 s at L = 1.00 m. What is its period T?',
        options: ['0.50 s', '2.00 s', '20.0 s', '800 s'],
        correctAnswer: '2.00 s',
        explanation: 'T = total time / number of oscillations = 40.0 / 20 = 2.00 s.'
      }
    ]
  },

  {
    experimentId: 'chem_acid_base_indicators',
    subject: 'chemistry',
    title: 'Acid–Base Identification Using Indicators & pH',
    chapterTopic: 'Acids, Bases and Salts',
    minGrade: 7,
    maxGrade: 10,
    difficulty: 'Foundational',
    estimatedMinutes: 15,
    subjectAliases: ['chemistry', 'science', 'general science', 'acids'],
    kgSearchTerms: ['acid', 'base', 'indicator', 'litmus', 'phenolphthalein', 'ph', 'neutral', 'ion', 'hydrogen'],
    prerequisiteTopicHints: ['Solutions and Chemical Properties', 'Hydrogen and Hydroxide Ions'],
    objective: 'Identify unknown laboratory solutions as acidic, basic, or neutral by testing them systematically with Litmus, Phenolphthalein, Methyl Orange, and Universal pH paper.',
    principle: 'Acids release H⁺/H₃O⁺ ions (pH < 7, blue litmus turns red); bases release OH⁻ ions (pH > 7, red litmus turns blue, phenolphthalein turns pink); neutral water has pH = 7.',
    safetyPrecautions: [
      'Always wear safety goggles and gloves before handling dilute laboratory acids and alkalis.',
      'Never taste or touch unknown chemical solutions directly to identify acids or bases.',
      'Rinse test tubes thoroughly with distilled water between indicator tests to prevent cross-contamination.',
      'Digital simulation only: perform physical reagent tests strictly under a qualified teacher’s supervision.'
    ],
    apparatus: [
      { id: 'ppe_goggles', name: 'Safety Goggles & Lab Gloves', purpose: 'Protects eyes and skin against reagent splashes.', usageRule: 'Confirm PPE worn before pouring or testing samples.', precaution: 'Mandatory first step.' },
      { id: 'test_tubes', name: 'Rack of Test Tubes (Samples S1–S4)', purpose: 'Holds small measured aliquots of unknown sample solutions.', usageRule: 'Select one sample tube at a time and rinse after use.', precaution: 'Never mix indicators in the same unwashed tube.' },
      { id: 'litmus_strips', name: 'Blue & Red Litmus Paper', purpose: 'Distinguishes acidic (blue -> red) vs basic (red -> blue) nature.', usageRule: 'Test sample against both blue and red strips.', precaution: 'Neutral solutions cause no color change in either.' },
      { id: 'liquid_indicators', name: 'Phenolphthalein & Methyl Orange Droppers', purpose: 'Detects basic medium (pink phenolphthalein) or acidic medium (red methyl orange).', usageRule: 'Add 2–3 drops carefully using clean dropper.', precaution: 'Do not contaminate dropper tips.' },
      { id: 'universal_ph', name: 'Universal Indicator pH Strip (1–14)', purpose: 'Estimates approximate pH strength (Strong/Weak Acid, Neutral, Base).', usageRule: 'Compare resulting strip hue against standard pH chart.', precaution: 'Read promptly after wetting.' }
    ],
    procedureSteps: [
      { step: 1, title: 'Put On PPE & Inspect Rack', instruction: 'Equip Safety Goggles & Gloves and inspect unknown sample tubes S1–S4.' },
      { step: 2, title: 'Test Samples with Indicators', instruction: 'Select each Sample (S1–S4), add an Indicator (Blue/Red Litmus, Phenolphthalein, Methyl Orange, or Universal pH), observe the real chemical color change, and rinse before trying another indicator.' },
      { step: 3, title: 'Record & Classify Each Sample', instruction: 'Record your observed colors and classify at least 3 samples (Strong Acid, Weak Acid, Neutral, Strong Base).' },
      { step: 4, title: 'Summarize & Assess', instruction: 'Compare pH findings across tested samples and complete the conceptual assessment.' }
    ],
    minTrials: 3,
    observationSchema: {
      columns: [
        { key: 'trialNumber', label: 'Trial #' },
        { key: 'sampleCode', label: 'Sample' },
        { key: 'indicatorName', label: 'Indicator Used' },
        { key: 'observedColor', label: 'Observed Color' },
        { key: 'observedPh', label: 'pH / Nature Classification' }
      ],
      graphSpec: null
    },
    calculationSpec: {
      formulaDisplay: 'Correct Sample Classification Count (out of tested samples)',
      targetLabel: 'Verified Sample Identifications',
      unit: 'samples',
      tolerancePct: 0
    },
    assessmentQuestions: [
      {
        questionId: 'ab_q1',
        category: 'observation',
        questionText: 'A colorless solution turns Blue Litmus paper Red and turns Phenolphthalein colorless. What is its nature?',
        options: ['Basic / Alkaline (pH > 7)', 'Acidic (pH < 7)', 'Neutral (pH = 7)', 'Concentrated Alkali'],
        correctAnswer: 'Acidic (pH < 7)',
        explanation: 'Acids turn blue litmus red and leave phenolphthalein colorless.'
      },
      {
        questionId: 'ab_q2',
        category: 'apparatus',
        questionText: 'Which indicator turns bright pink/magenta in a basic (NaOH) solution?',
        options: ['Blue Litmus paper', 'Methyl Orange (turns pink)', 'Distilled water', 'Phenolphthalein'],
        correctAnswer: 'Phenolphthalein',
        explanation: 'Phenolphthalein is colorless in acidic/neutral media and turns bright pink above pH ~8.2.'
      },
      {
        questionId: 'ab_q3',
        category: 'procedure',
        questionText: 'Why must a test tube be rinsed before adding a different chemical indicator to the same sample label?',
        options: [
          'Water increases pH to 14',
          'Glass reacts with blue litmus',
          'Residual indicator causes mixed colors and false qualitative observations',
          'Rinsing changes HCl into NaOH'
        ],
        correctAnswer: 'Residual indicator causes mixed colors and false qualitative observations',
        explanation: 'Clean vessels prevent cross-contamination of reagents and inaccurate color readings.'
      },
      {
        questionId: 'ab_q4',
        category: 'safety',
        questionText: 'Which safety rule applies before identifying unknown laboratory solutions?',
        options: [
          'Smell directly right over concentrated acid',
          'Wear protective goggles/gloves and never taste unknown solutions',
          'Test with bare fingers for slipperiness',
          'Pour unused strong acids directly onto wooden desks'
        ],
        correctAnswer: 'Wear protective goggles/gloves and never taste unknown solutions',
        explanation: 'Dilute lab reagents can irritate skin/eyes and must never be tasted or handled without PPE.'
      }
    ]
  },

  {
    experimentId: 'chem_titration',
    subject: 'chemistry',
    title: 'Volumetric Acid–Base Titration (HCl vs NaOH)',
    chapterTopic: 'Quantitative Neutralisation & Molarity',
    minGrade: 9,
    maxGrade: 12,
    difficulty: 'Advanced',
    estimatedMinutes: 22,
    subjectAliases: ['chemistry', 'science', 'titration', 'neutralisation', 'atoms'],
    kgSearchTerms: ['neutralisation', 'molarity', 'concentration', 'acid', 'base', 'molecule', 'mole', 'titration'],
    prerequisiteTopicHints: ['Chemical Equations and Neutralisation', 'Atomic Mass and Molar Concentration'],
    objective: 'Determine the unknown molarity M₁ of dilute HCl solution by titrating 20.0 mL against standard 0.10 M NaOH using phenolphthalein indicator.',
    principle: 'At complete neutralisation (HCl + NaOH -> NaCl + H₂O), moles of acid equal moles of base: M₁V₁ = M₂V₂. Phenolphthalein shifts from colorless to persistent pale pink at the endpoint.',
    safetyPrecautions: [
      'Wear safety goggles and lab coat; rinse burette with a small portion of standard NaOH before filling.',
      'Read the lower meniscus of colorless aqueous solutions at eye level to eliminate parallax error.',
      'Add NaOH drop-by-drop near the expected endpoint—a single drop overshoot turns the solution deep magenta instead of pale pink.',
      'Simulation model only: real titrations require lab teacher supervision and proper waste neutralisation.'
    ],
    apparatus: [
      { id: 'ppe_set', name: 'Safety Goggles & Lab Coat', purpose: 'Essential laboratory eye and skin protection.', usageRule: 'Confirm PPE before starting volumetric setup.', precaution: 'Mandatory first action.' },
      { id: 'burette', name: '50.0 mL Graduated Burette + Stand', purpose: 'Delivers standard 0.10 M NaOH drop-wise with 0.1 mL precision.', usageRule: 'Rinse, fill to 0.0 mL zero mark, remove air bubble.', precaution: 'Control stopcock carefully near endpoint.' },
      { id: 'pipette_flask', name: '20.0 mL Pipette & Conical Flask', purpose: 'Measures exact 20.0 mL analyte (HCl) into the titration flask.', usageRule: 'Transfer 20.0 mL HCl accurately into clean conical flask.', precaution: 'Do not rinse conical flask with analyte.' },
      { id: 'phenolphthalein', name: 'Phenolphthalein Indicator Bottle', purpose: 'Signals endpoint by turning colorless HCl pale pink at pH ≈ 8.2.', usageRule: 'Add 2 drops to conical flask before opening burette.', precaution: 'Without indicator, endpoint cannot be seen.' }
    ],
    procedureSteps: [
      { step: 1, title: 'Equip PPE & Rinse Burette', instruction: 'Confirm PPE, rinse the burette, and fill it with standard 0.10 M NaOH to initial reading 0.0 mL.' },
      { step: 2, title: 'Pipette Analyte & Add Indicator', instruction: 'Pipette 20.0 mL unknown HCl into the conical flask and add 2 drops of Phenolphthalein.' },
      { step: 3, title: 'Titrate to Pale Pink Endpoint', instruction: 'Release NaOH in 2 mL / 0.5 mL / 0.1 mL increments while swirling until persistent pale pink appears (avoid overshooting!). Repeat for concordant readings.' },
      { step: 4, title: 'Compute Unknown Molarity M₁', instruction: 'Use M₁V₁ = M₂V₂ with your concordant burette volume V₂ to calculate the molarity of HCl.' }
    ],
    minTrials: 2,
    observationSchema: {
      columns: [
        { key: 'trialNumber', label: 'Trial #' },
        { key: 'initialBuretteMl', label: 'Initial Reading (mL)' },
        { key: 'finalBuretteMl', label: 'Final Reading (mL)' },
        { key: 'volumeUsedMl', label: 'NaOH Used V₂ (mL)' },
        { key: 'endpointStatus', label: 'Endpoint Observation' }
      ],
      graphSpec: null
    },
    calculationSpec: {
      formulaDisplay: 'M₁ = (M₂ × V₂) / V₁   where V₁ = 20.0 mL, M₂ = 0.10 M',
      targetLabel: 'Unknown HCl Molarity (M₁)',
      unit: 'M',
      tolerancePct: 6
    },
    assessmentQuestions: [
      {
        questionId: 'tit_q1',
        category: 'procedure',
        questionText: 'What is the correct color indicating the phenolphthalein endpoint during HCl titration with NaOH?',
        options: [
          'Deep dark magenta after adding 5 extra mL',
          'First persistent faint/pale pink color remaining after swirling',
          'Bright blue precipitate',
          'No color change at all'
        ],
        correctAnswer: 'First persistent faint/pale pink color remaining after swirling',
        explanation: 'Pale pink shows exact neutralisation + 1 tiny drop excess base; deep magenta signals an overshot endpoint.'
      },
      {
        questionId: 'tit_q2',
        category: 'error_identification',
        questionText: 'What happens if you forget to add Phenolphthalein to the HCl flask before titrating with NaOH?',
        options: [
          'The burette stops flowing automatically at equivalence',
          'The solution turns bright yellow at equivalence',
          'Both solutions remain colorless past equivalence, so you miss the endpoint visually',
          'HCl becomes stronger acid'
        ],
        correctAnswer: 'Both solutions remain colorless past equivalence, so you miss the endpoint visually',
        explanation: 'Both HCl and NaOH are clear colorless aqueous solutions; an indicator is essential to detect endpoint pH shift.'
      },
      {
        questionId: 'tit_q3',
        category: 'calculation',
        questionText: 'If 20.0 mL of HCl requires 24.0 mL of 0.10 M NaOH for complete neutralisation, what is the molarity of HCl?',
        options: ['0.08 M', '0.24 M', '1.20 M', '0.12 M'],
        correctAnswer: '0.12 M',
        explanation: 'M₁ = (M₂ × V₂) / V₁ = (0.10 × 24.0) / 20.0 = 0.12 M.'
      },
      {
        questionId: 'tit_q4',
        category: 'safety',
        questionText: 'Why should the burette meniscus be read strictly at eye level?',
        options: [
          'Because indicator reacts with ambient light',
          'To avoid parallax error in reading initial and final volumes',
          'To heat the NaOH inside the burette',
          'To double burette volume capacity'
        ],
        correctAnswer: 'To avoid parallax error in reading initial and final volumes',
        explanation: 'Viewing above or below eye level shifts the apparent position of the curved meniscus against graduations.'
      }
    ]
  }
];

function getExperimentById(experimentId) {
  return LAB_EXPERIMENTS.find((e) => e.experimentId === experimentId) || null;
}

module.exports = {
  LAB_EXPERIMENTS,
  getExperimentById
};
