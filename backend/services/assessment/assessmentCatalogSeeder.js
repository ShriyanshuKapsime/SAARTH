const AssessmentBlueprint = require('../../models/AssessmentBlueprint');
const AssessmentItem = require('../../models/AssessmentItem');
const { ASSESSMENT_MODULES, GRADE_BAND_META } = require('./cnvCatalogService');

function buildBlueprints() {
  return Object.entries(GRADE_BAND_META).map(([gradeBand, meta]) => ({
    blueprintId: `bp_${gradeBand}_v2`,
    gradeBand,
    title: `Stage 1 Universal Learning Discovery — ${meta.title}`,
    description: `12-task grade-aware educational discovery calibrated for ${meta.ageRangeLabel}. Non-diagnostic Stage 1 baseline.`,
    ageRangeLabel: meta.ageRangeLabel,
    moduleOrder: ASSESSMENT_MODULES.map((m) => ({
      moduleId: m.moduleId,
      title: m.title,
      dimensionKeys: m.dimensionKeys,
      minItems: 1,
      maxItems: m.moduleId === 'A' ? 4 : 2,
      estimatedMinutes: m.estimatedMinutes
    })),
    stoppingRules: {
      minItemsPerDimension: 1,
      maxItemsPerDimension: 1,
      sufficientEvidenceMinCount: 1,
      sufficientEvidenceMinConfidence: 0.65,
      targetInformation: 1.5
    },
    scoringVersion: 'v2.1-stage1-demo',
    calibrationPolicy: 'Provisional Stage 1 uncalibrated educational indicator; not a standardized or clinical score.',
    isActive: true
  }));
}

function makeItem(spec) {
  return {
    ageRange: 'all',
    language: 'en',
    difficultyLevel: 2,
    instructions: '',
    stimulus: {},
    partialCreditRules: [],
    errorCategories: ['conceptual_error', 'decoding_slip', 'impulsive_slip'],
    estimatedDurationSec: 35,
    isTimedConstruct: false,
    irtParams: { model: 'none', a: null, b: null, thresholds: [], isCalibrated: false },
    evidenceFields: ['rawResponse', 'telemetry', 'scoringResult', 'responseDurationMs'],
    accessibilityOptions: {
      supportsAudioTts: true,
      supportsVoiceInput: true,
      supportsUntimedMode: true,
      visualAlternativeText: ''
    },
    sourceReferences: ['SAARTH Stage 1 Grade-Aware Educational Bank'],
    calibrationStatus: 'provisional_uncalibrated',
    ...spec
  };
}

function buildAssessmentItems() {
  const items = [];

  // =========================================================================
  // DIM 1: Phonological Processing (Grade-Tiered)
  // =========================================================================
  items.push(
    makeItem({
      itemId: 'v2_d1_phon_1_2',
      dimensionId: 1,
      dimensionKey: 'phonologicalProcessing',
      moduleId: 'A',
      construct: 'Early Phoneme Deletion',
      subConstruct: 'cvcc_blend_deletion',
      taskType: 'phonological_manipulation',
      gradeBand: 'classes_1_2',
      difficultyLevel: 1,
      stimulus: { visualKind: 'phoneme_tiles', tiles: ['/c/', '/l/', '/a/', '/p/'], hintNote: 'Take out the /l/ tile.' },
      prompt: 'Look at the sound tiles: [ c ] [ l ] [ a ] [ p ]. If we drop the [ l ] sound, what word do we get?',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: 'cap', value: 'cap' },
        { id: 'b', label: 'lap', value: 'lap' },
        { id: 'c', label: 'cup', value: 'cup' },
        { id: 'd', label: 'tap', value: 'tap' }
      ],
      correctAnswer: 'cap',
      scoringMethod: 'binary_exact'
    }),
    makeItem({
      itemId: 'v2_d1_phon_3_8',
      dimensionId: 1,
      dimensionKey: 'phonologicalProcessing',
      moduleId: 'A',
      construct: 'Sound Blending & Deletion',
      subConstruct: 'sound_tile_synthesis',
      taskType: 'phonological_manipulation',
      gradeBand: 'classes_3_5',
      difficultyLevel: 2,
      stimulus: { visualKind: 'phoneme_tiles', tiles: ['/s/', '/t/', '/r/', '/ee/', '/m/'], hintNote: 'Remove the /r/ sound tile from the middle.' },
      prompt: 'Look at the 5 sound tiles: [ s ] [ t ] [ r ] [ ee ] [ m ]. If we drop the [ r ] sound, what real word remains?',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: 'steam', value: 'steam' },
        { id: 'b', label: 'seam', value: 'seam' },
        { id: 'c', label: 'stream', value: 'stream' },
        { id: 'd', label: 'team', value: 'team' }
      ],
      correctAnswer: 'steam',
      scoringMethod: 'binary_exact'
    }),
    makeItem({
      itemId: 'v2_d1_phon_6_8',
      dimensionId: 1,
      dimensionKey: 'phonologicalProcessing',
      moduleId: 'A',
      construct: 'Consonant Cluster Segmentation',
      subConstruct: 'internal_cluster_deletion',
      taskType: 'phonological_manipulation',
      gradeBand: 'classes_6_8',
      difficultyLevel: 3,
      stimulus: { visualKind: 'phoneme_tiles', tiles: ['/s/', '/t/', '/r/', '/a/', '/n/', '/d/'], hintNote: 'Remove the /r/ tile.' },
      prompt: 'Consider the sound sequence [ s ] [ t ] [ r ] [ a ] [ n ] [ d ]. Removing only the [ r ] phoneme produces which word?',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: 'stand', value: 'stand' },
        { id: 'b', label: 'sand', value: 'sand' },
        { id: 'c', label: 'brand', value: 'brand' },
        { id: 'd', label: 'hand', value: 'hand' }
      ],
      correctAnswer: 'stand',
      scoringMethod: 'binary_exact'
    }),
    makeItem({
      itemId: 'v2_d1_phon_senior',
      dimensionId: 1,
      dimensionKey: 'phonologicalProcessing',
      moduleId: 'A',
      construct: 'Phonemic Vowel Equivalence',
      subConstruct: 'orthographic_phoneme_match',
      taskType: 'phonological_manipulation',
      gradeBand: 'all',
      difficultyLevel: 4,
      prompt: 'Sound Judgment: Regardless of spelling, which pair shares the exact same spoken vowel sound in standard English?',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: 'freight  /  weight', value: 'freight_weight' },
        { id: 'b', label: 'flood  /  mood', value: 'flood_mood' },
        { id: 'c', label: 'break  /  peak', value: 'break_peak' },
        { id: 'd', label: 'rough  /  bough', value: 'rough_bough' }
      ],
      correctAnswer: 'freight_weight',
      scoringMethod: 'binary_exact'
    })
  );

  // =========================================================================
  // DIM 2: Language Comprehension (Same-Passage Text vs Audio, Grade-Tiered)
  // =========================================================================
  items.push(
    makeItem({
      itemId: 'v2_d2_lang_1_2',
      dimensionId: 2,
      dimensionKey: 'languageComprehension',
      moduleId: 'A',
      construct: 'Same-Passage Text vs Voice Comprehension (Early)',
      subConstruct: 'matched_text_audio_inference',
      taskType: 'reading_passage_mcq',
      gradeBand: 'classes_1_2',
      difficultyLevel: 1,
      stimulus: {
        comparisonType: 'text_vs_audio',
        sharedPassage: 'On dark summer evenings, fireflies flash tiny yellow lights under their tails to talk to other fireflies. Unlike an electric bulb, a firefly’s light stays completely cool so the little beetle never gets burned.',
        textQuestion: {
          prompt: 'Part A (Read): Why do fireflies flash yellow lights in the evening?',
          options: [
            { id: 'a', label: 'To signal and talk to other fireflies', value: 'talk' },
            { id: 'b', label: 'To heat up the night air', value: 'heat' },
            { id: 'c', label: 'To catch rain water', value: 'rain' }
          ],
          correct: 'talk'
        },
        audioSectionText: 'Unlike an electric bulb, a firefly’s light stays completely cool so the little beetle never gets burned.',
        audioQuestion: {
          prompt: 'Part B (Listen): Why does a firefly not get burned by its own light?',
          options: [
            { id: 'a', label: 'Its light stays completely cool', value: 'cool' },
            { id: 'b', label: 'It wears a thick metal shell', value: 'metal' },
            { id: 'c', label: 'It only glows underwater', value: 'water' }
          ],
          correct: 'cool'
        }
      },
      prompt: 'Complete both Part A (Read) and Part B (Listen) from the same short story.',
      responseType: 'matched_text_audio',
      correctAnswer: { text: 'talk', audio: 'cool' },
      scoringMethod: 'learning_gain_comparison'
    }),
    makeItem({
      itemId: 'v2_d2_lang_3_5',
      dimensionId: 2,
      dimensionKey: 'languageComprehension',
      moduleId: 'A',
      construct: 'Same-Passage Text vs Voice Comprehension (Primary)',
      subConstruct: 'matched_text_audio_inference',
      taskType: 'reading_passage_mcq',
      gradeBand: 'classes_3_5',
      difficultyLevel: 2,
      stimulus: {
        comparisonType: 'text_vs_audio',
        sharedPassage: 'Along tropical coastlines, mangrove trees grow tangled woody roots in salty mud that slow down ocean waves and protect shorelines from storms. Because wet mud holds very little oxygen, mangroves also send upright pencil-like breathing roots above the water to pull in fresh air.',
        textQuestion: {
          prompt: 'Part A (Read): How do tangled mangrove roots help protect nearby coastlines?',
          options: [
            { id: 'a', label: 'They slow down ocean waves', value: 'slow_waves' },
            { id: 'b', label: 'They freeze salty seawater', value: 'freeze' },
            { id: 'c', label: 'They block all sunlight from sand', value: 'sunlight' }
          ],
          correct: 'slow_waves'
        },
        audioSectionText: 'Because wet mud holds very little oxygen, mangroves send upright pencil-like breathing roots above the water to pull in fresh air.',
        audioQuestion: {
          prompt: 'Part B (Listen): Why do mangroves send upright roots above the mud?',
          options: [
            { id: 'a', label: 'To pull in fresh air where mud lacks oxygen', value: 'pull_air' },
            { id: 'b', label: 'To catch passing sea birds', value: 'birds' },
            { id: 'c', label: 'To store dry desert sand', value: 'sand' }
          ],
          correct: 'pull_air'
        }
      },
      prompt: 'Read Part A and listen to Part B from the same coastal science passage.',
      responseType: 'matched_text_audio',
      correctAnswer: { text: 'slow_waves', audio: 'pull_air' },
      scoringMethod: 'learning_gain_comparison'
    }),
    makeItem({
      itemId: 'v2_d2_lang_6_8',
      dimensionId: 2,
      dimensionKey: 'languageComprehension',
      moduleId: 'A',
      construct: 'Same-Passage Text vs Voice Comprehension (Middle)',
      subConstruct: 'matched_text_audio_inference',
      taskType: 'reading_passage_mcq',
      gradeBand: 'classes_6_8',
      difficultyLevel: 3,
      stimulus: {
        comparisonType: 'text_vs_audio',
        sharedPassage: 'Deep beneath the ocean where sunlight never arrives, many sea creatures produce their own cold light, called bioluminescence. Jellyfish and lanternfish flash this cool glow to startle or confuse predators, while anglerfish dangle a glowing lure in front of them to draw small prey closer.',
        textQuestion: {
          prompt: 'Part A (Read): How do lanternfish use bioluminescence against predators?',
          options: [
            { id: 'a', label: 'They flash light to confuse or startle predators', value: 'confuse' },
            { id: 'b', label: 'They heat surrounding ocean currents', value: 'heat' },
            { id: 'c', label: 'They reflect moonlight down to the seafloor', value: 'moon' }
          ],
          correct: 'confuse'
        },
        audioSectionText: 'Anglerfish dangle a glowing lure in front of them in the dark ocean to draw small prey within reach.',
        audioQuestion: {
          prompt: 'Part B (Listen): What function does the anglerfish lure serve?',
          options: [
            { id: 'a', label: 'It attracts small prey within reach', value: 'attract' },
            { id: 'b', label: 'It dissolves rocky seafloor vents', value: 'vents' },
            { id: 'c', label: 'It navigates surface tides', value: 'tides' }
          ],
          correct: 'attract'
        }
      },
      prompt: 'Explore the same passage in two ways: read Part A, then listen to Part B.',
      responseType: 'matched_text_audio',
      correctAnswer: { text: 'confuse', audio: 'attract' },
      scoringMethod: 'learning_gain_comparison'
    }),
    makeItem({
      itemId: 'v2_d2_lang_senior',
      dimensionId: 2,
      dimensionKey: 'languageComprehension',
      moduleId: 'A',
      construct: 'Same-Passage Text vs Voice Comprehension (Secondary / Adult)',
      subConstruct: 'matched_text_audio_inference',
      taskType: 'reading_passage_mcq',
      gradeBand: 'all',
      difficultyLevel: 4,
      stimulus: {
        comparisonType: 'text_vs_audio',
        sharedPassage: 'Dense city blocks paved with dark asphalt absorb solar energy throughout the afternoon and slowly radiate stored heat after sunset, creating urban heat islands several degrees warmer than nearby countryside. Installing vegetated rooftops cools local air because plant leaves absorb solar energy to evaporate water rather than heating concrete.',
        textQuestion: {
          prompt: 'Part A (Read): Why do dark asphalt districts remain warmer after sunset?',
          options: [
            { id: 'a', label: 'They absorb solar heat all day and release it slowly at night', value: 'release_heat' },
            { id: 'b', label: 'Streetlights trap cold air indoors', value: 'streetlights' },
            { id: 'c', label: 'Countryside soil reflects zero heat', value: 'soil' }
          ],
          correct: 'release_heat'
        },
        audioSectionText: 'Vegetated rooftops cool surrounding air because plants use incoming energy to evaporate water rather than warming solid concrete.',
        audioQuestion: {
          prompt: 'Part B (Listen): How do green rooftops reduce ambient heat compared with bare concrete?',
          options: [
            { id: 'a', label: 'Plants channel solar energy into water evaporation instead of warming concrete', value: 'evaporate' },
            { id: 'b', label: 'Plants freeze water droplets on metal roofs', value: 'freeze' },
            { id: 'c', label: 'Concrete generates electricity at dusk', value: 'electric' }
          ],
          correct: 'evaporate'
        }
      },
      prompt: 'Evaluate the same urban climate passage via reading (Part A) and listening (Part B).',
      responseType: 'matched_text_audio',
      correctAnswer: { text: 'release_heat', audio: 'evaporate' },
      scoringMethod: 'learning_gain_comparison'
    })
  );

  // =========================================================================
  // DIM 3: Reading & Decoding (Dedicated Grade-Tiered Decoding Tasks)
  // =========================================================================
  items.push(
    makeItem({
      itemId: 'v2_d3_read_1_2',
      dimensionId: 3,
      dimensionKey: 'readingAndDecoding',
      moduleId: 'A',
      construct: 'Word-Context Decoding',
      subConstruct: 'early_meaning_decoding',
      taskType: 'word_nonword_decoding',
      gradeBand: 'classes_1_2',
      difficultyLevel: 1,
      prompt: 'Read carefully: "Asha zipped up her waterproof jacket before jumping through the rain puddles." What does waterproof mean here?',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: 'Keeps water from soaking through', value: 'keeps_out' },
        { id: 'b', label: 'Made only out of thin paper', value: 'paper' },
        { id: 'c', label: 'Drinks up puddles fast', value: 'drinks' }
      ],
      correctAnswer: 'keeps_out',
      scoringMethod: 'binary_exact'
    }),
    makeItem({
      itemId: 'v2_d3_read_3_5',
      dimensionId: 3,
      dimensionKey: 'readingAndDecoding',
      moduleId: 'A',
      construct: 'Prefix & Root Word Decoding',
      subConstruct: 'morphological_decoding',
      taskType: 'word_nonword_decoding',
      gradeBand: 'classes_3_5',
      difficultyLevel: 2,
      prompt: 'Using word clues ("micro-" = tiny, "scope" = see), read: "Rohan examined the microscopic leaf pores in lab." What was true about those pores?',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: 'They were too tiny to see clearly without magnification', value: 'too_tiny' },
        { id: 'b', label: 'They stretched several meters across', value: 'meters' },
        { id: 'c', label: 'They changed leaf color in winter', value: 'winter' }
      ],
      correctAnswer: 'too_tiny',
      scoringMethod: 'binary_exact'
    }),
    makeItem({
      itemId: 'v2_d3_read_6_8',
      dimensionId: 3,
      dimensionKey: 'readingAndDecoding',
      moduleId: 'A',
      construct: 'Contextual Word & Clause Decoding',
      subConstruct: 'sentence_inference_decoding',
      taskType: 'word_nonword_decoding',
      gradeBand: 'classes_6_8',
      difficultyLevel: 3,
      prompt: 'Read: "Although early magnetic needles drifted noticeably near iron cargo, navigators cross-checked star positions to stay on course." Here, "drifted" most closely means:',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: 'Shifted gradually away from true direction', value: 'shifted' },
        { id: 'b', label: 'Sank straight to the ocean floor', value: 'sank' },
        { id: 'c', label: 'Frozen solid in winter winds', value: 'frozen' }
      ],
      correctAnswer: 'shifted',
      scoringMethod: 'binary_exact'
    }),
    makeItem({
      itemId: 'v2_d3_read_senior',
      dimensionId: 3,
      dimensionKey: 'readingAndDecoding',
      moduleId: 'A',
      construct: 'Analytical Claim Decoding',
      subConstruct: 'evidence_claim_precision',
      taskType: 'word_nonword_decoding',
      gradeBand: 'all',
      difficultyLevel: 4,
      prompt: 'Read closely: "Observational logs noted a link between late screen exposure and slower morning recall, yet only a randomized shift trial confirmed timing shifts caused the drop." Which conclusion is strictly supported?',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: 'Logs showed correlation, while the controlled trial established cause', value: 'corr_vs_cause' },
        { id: 'b', label: 'Logs alone proved all screen light permanently erases memory', value: 'permanent' },
        { id: 'c', label: 'No trial was required because observational logs always prove cause', value: 'no_trial' }
      ],
      correctAnswer: 'corr_vs_cause',
      scoringMethod: 'binary_exact'
    })
  );

  // =========================================================================
  // DIM 4: Written Expression (Visual Rain Garden Diagram, Grade-Tiered Rubrics)
  // =========================================================================
  items.push(
    makeItem({
      itemId: 'v2_d4_write_1_2',
      dimensionId: 4,
      dimensionKey: 'writtenExpression',
      moduleId: 'A',
      construct: 'Early Visual Scene Writing',
      subConstruct: 'simple_picture_sentence',
      taskType: 'written_expression_rubric',
      gradeBand: 'classes_1_2',
      difficultyLevel: 1,
      stimulus: { visualKind: 'svg_rain_garden' },
      prompt: 'Look at the rainwater picture. Write 1 or 2 short sentences telling where the rain goes.',
      instructions: 'Type or click Speak Answer to tell your story.',
      responseType: 'structured_text',
      scoringMethod: 'partial_credit_rubric',
      scoringRubric: {
        minWords: 6,
        minSentences: 1,
        requiredConnectorKeywords: ['to', 'into', 'and', 'so', 'then', 'helps', 'falls'],
        domainKeywords: ['rain', 'water', 'roof', 'pipe', 'tank', 'plants', 'garden']
      }
    }),
    makeItem({
      itemId: 'v2_d4_write_3_5',
      dimensionId: 4,
      dimensionKey: 'writtenExpression',
      moduleId: 'A',
      construct: 'Structured Visual Process Writing',
      subConstruct: 'cause_and_action_writing',
      taskType: 'written_expression_rubric',
      gradeBand: 'classes_3_5',
      difficultyLevel: 2,
      stimulus: { visualKind: 'svg_rain_garden' },
      prompt: 'Look at the rooftop rainwater garden diagram. In 2 short sentences, describe how the rainwater travels AND why this design helps the building.',
      instructions: 'Type or click Speak Answer to dictate in your own words.',
      responseType: 'structured_text',
      scoringMethod: 'partial_credit_rubric',
      scoringRubric: {
        minWords: 10,
        minSentences: 2,
        requiredConnectorKeywords: ['because', 'so', 'then', 'helps', 'into', 'which', 'collects', 'flows'],
        domainKeywords: ['rain', 'water', 'roof', 'pipe', 'tank', 'plants', 'garden', 'save', 'cool', 'reuse']
      }
    }),
    makeItem({
      itemId: 'v2_d4_write_6_8',
      dimensionId: 4,
      dimensionKey: 'writtenExpression',
      moduleId: 'A',
      construct: 'Process & Cause-Effect Diagram Writing',
      subConstruct: 'cause_and_action_writing',
      taskType: 'written_expression_rubric',
      gradeBand: 'classes_6_8',
      difficultyLevel: 3,
      stimulus: { visualKind: 'svg_rain_garden' },
      prompt: 'Study the rooftop rainwater garden diagram. In 2 clear sentences, trace the path of rainwater from cloud to storage AND explain one environmental benefit for the building.',
      instructions: 'Type or click Speak Answer to dictate in your own words.',
      responseType: 'structured_text',
      scoringMethod: 'partial_credit_rubric',
      scoringRubric: {
        minWords: 12,
        minSentences: 2,
        requiredConnectorKeywords: ['because', 'so', 'then', 'helps', 'into', 'which', 'collects', 'flows', 'while'],
        domainKeywords: ['rain', 'water', 'roof', 'pipe', 'tank', 'plants', 'garden', 'save', 'cool', 'reuse']
      }
    }),
    makeItem({
      itemId: 'v2_d4_write_senior',
      dimensionId: 4,
      dimensionKey: 'writtenExpression',
      moduleId: 'A',
      construct: 'Analytical System Explanation',
      subConstruct: 'cause_effect_synthesis',
      taskType: 'written_expression_rubric',
      gradeBand: 'all',
      difficultyLevel: 4,
      stimulus: { visualKind: 'svg_rain_garden' },
      prompt: 'Examine the rooftop rainwater garden system. In 2–3 concise sentences, trace how water moves through the system AND explain why combining rooftop plants with tank storage benefits dense cities.',
      instructions: 'Focus on clear sequence connectors and causal reasoning (or dictate via Speak Answer).',
      responseType: 'structured_text',
      scoringMethod: 'partial_credit_rubric',
      scoringRubric: {
        minWords: 14,
        minSentences: 2,
        requiredConnectorKeywords: ['because', 'therefore', 'while', 'then', 'into', 'thereby', 'so', 'reduces', 'stores'],
        domainKeywords: ['rain', 'water', 'roof', 'pipe', 'tank', 'plants', 'garden', 'storage', 'runoff', 'cool', 'reuse']
      }
    })
  );

  // =========================================================================
  // DIM 5: Numerical Processing (Grade-Tiered Visual Estimation & Balance)
  // =========================================================================
  items.push(
    makeItem({
      itemId: 'v2_d5_num_1_2',
      dimensionId: 5,
      dimensionKey: 'numericalProcessing',
      moduleId: 'B',
      construct: 'Early Number-Line Estimation',
      subConstruct: 'mental_number_line',
      taskType: 'number_line_estimation',
      gradeBand: 'classes_1_2',
      difficultyLevel: 1,
      stimulus: { min: 0, max: 100, hideValueTooltip: true, targetNumber: 38 },
      prompt: 'Place the pointer where 38 belongs on this unmarked line between 0 and 100.',
      responseType: 'slider_estimation',
      correctAnswer: 38,
      scoringMethod: 'numeric_tolerance',
      scoringRubric: { target: 38, fullCreditTolerance: 7, partialCreditTolerance: 16 }
    }),
    makeItem({
      itemId: 'v2_d5_num_3_5',
      dimensionId: 5,
      dimensionKey: 'numericalProcessing',
      moduleId: 'B',
      construct: 'Proportional Number-Line Estimation',
      subConstruct: 'mental_number_line',
      taskType: 'number_line_estimation',
      gradeBand: 'classes_3_5',
      difficultyLevel: 2,
      stimulus: { min: 0, max: 100, hideValueTooltip: true, targetNumber: 64 },
      prompt: 'Place the pointer where 64 belongs on this unmarked line between 0 and 100.',
      responseType: 'slider_estimation',
      correctAnswer: 64,
      scoringMethod: 'numeric_tolerance',
      scoringRubric: { target: 64, fullCreditTolerance: 5, partialCreditTolerance: 14 }
    }),
    makeItem({
      itemId: 'v2_d5_num_6_8',
      dimensionId: 5,
      dimensionKey: 'numericalProcessing',
      moduleId: 'B',
      construct: 'Visual Balance Reasoning',
      subConstruct: 'proportional_equivalence',
      taskType: 'math_word_problem',
      gradeBand: 'classes_6_8',
      difficultyLevel: 3,
      stimulus: { visualKind: 'svg_balance_scale', leftShapes: '2 Triangles + 4 kg', rightShapes: '16 kg' },
      prompt: 'Look at the balanced scale diagram: Two identical green Triangles plus a 4 kg block balance evenly with a 16 kg block. What is the weight of ONE green Triangle? (Number only)',
      responseType: 'numeric_input',
      correctAnswer: 6,
      scoringMethod: 'numeric_tolerance',
      scoringRubric: { target: 6, fullCreditTolerance: 0, partialCreditTolerance: 1 }
    }),
    makeItem({
      itemId: 'v2_d5_num_senior',
      dimensionId: 5,
      dimensionKey: 'numericalProcessing',
      moduleId: 'B',
      construct: 'Proportional Scaling from Visual Equality',
      subConstruct: 'proportional_scaling',
      taskType: 'math_word_problem',
      gradeBand: 'all',
      difficultyLevel: 4,
      stimulus: { visualKind: 'svg_balance_scale', leftShapes: '2 Triangles + 4 kg', rightShapes: '16 kg' },
      prompt: 'First find the mass of one Triangle from the balanced scale (2 Triangles + 4 kg = 16 kg). Next, suppose each green Triangle increases by 25% of that mass when wet. What total mass in kg would 2 wet Triangles balance? (Number only)',
      responseType: 'numeric_input',
      correctAnswer: 15,
      scoringMethod: 'numeric_tolerance',
      scoringRubric: { target: 15, fullCreditTolerance: 0, partialCreditTolerance: 1 }
    })
  );

  // =========================================================================
  // DIM 6: Working Memory (Flash Grid Sequence, Grade-Tiered Span)
  // =========================================================================
  items.push(
    makeItem({
      itemId: 'v2_d6_mem_1_2',
      dimensionId: 6,
      dimensionKey: 'workingMemory',
      moduleId: 'C',
      construct: '3-Step Reverse Flash Memory',
      subConstruct: 'flash_grid_reverse_recall',
      taskType: 'sequence_memory',
      gradeBand: 'classes_1_2',
      difficultyLevel: 1,
      stimulus: { visualKind: 'memory_flash_grid', sequence: [2, 6, 4], flashDurationMs: 2600 },
      prompt: 'Watch 3 tiles light up in order, then tap them in REVERSE (backwards) order!',
      responseType: 'memory_flash_grid',
      correctAnswer: [4, 6, 2],
      scoringMethod: 'sequence_accuracy'
    }),
    makeItem({
      itemId: 'v2_d6_mem_3_5',
      dimensionId: 6,
      dimensionKey: 'workingMemory',
      moduleId: 'C',
      construct: '4-Step Reverse Flash Memory',
      subConstruct: 'flash_grid_reverse_recall',
      taskType: 'sequence_memory',
      gradeBand: 'classes_3_5',
      difficultyLevel: 2,
      stimulus: { visualKind: 'memory_flash_grid', sequence: [2, 6, 4, 8], flashDurationMs: 2800 },
      prompt: 'Watch the 4 colored tiles light up in order, then click them in REVERSE order!',
      responseType: 'memory_flash_grid',
      correctAnswer: [8, 4, 6, 2],
      scoringMethod: 'sequence_accuracy'
    }),
    makeItem({
      itemId: 'v2_d6_mem_6_8',
      dimensionId: 6,
      dimensionKey: 'workingMemory',
      moduleId: 'C',
      construct: '4-Step Reverse Flash Memory (Middle)',
      subConstruct: 'flash_grid_reverse_recall',
      taskType: 'sequence_memory',
      gradeBand: 'classes_6_8',
      difficultyLevel: 3,
      stimulus: { visualKind: 'memory_flash_grid', sequence: [3, 7, 1, 9], flashDurationMs: 2600 },
      prompt: 'Watch the 4 tiles light up in sequence, then tap them in REVERSE order.',
      responseType: 'memory_flash_grid',
      correctAnswer: [9, 1, 7, 3],
      scoringMethod: 'sequence_accuracy'
    }),
    makeItem({
      itemId: 'v2_d6_mem_senior',
      dimensionId: 6,
      dimensionKey: 'workingMemory',
      moduleId: 'C',
      construct: '5-Step Reverse Flash Memory',
      subConstruct: 'flash_grid_reverse_recall',
      taskType: 'sequence_memory',
      gradeBand: 'all',
      difficultyLevel: 4,
      stimulus: { visualKind: 'memory_flash_grid', sequence: [1, 7, 3, 9, 5], flashDurationMs: 3200 },
      prompt: 'Memorize all 5 flashing tiles in sequence, then reconstruct the path in REVERSE order.',
      responseType: 'memory_flash_grid',
      correctAnswer: [5, 9, 3, 7, 1],
      scoringMethod: 'sequence_accuracy'
    })
  );

  // =========================================================================
  // DIM 8: Executive Function (2-Phase Rule Switch Lab)
  // =========================================================================
  items.push(
    makeItem({
      itemId: 'v2_d8_exec_all',
      dimensionId: 8,
      dimensionKey: 'executiveFunction',
      moduleId: 'C',
      construct: '2-Phase Cognitive Flexibility & Rule Switch',
      subConstruct: 'color_then_shape_switch',
      taskType: 'rule_switch_executive',
      gradeBand: 'all',
      difficultyLevel: 3,
      stimulus: {
        visualKind: 'two_phase_rule_switch',
        phase1Rule: 'Sort by COLOR: Tap the shape with the SAME COLOR as the target [Red Triangle].',
        phase1Target: { color: 'red', shape: 'triangle', label: 'Red Triangle' },
        phase1Options: [
          { id: 'red_circle', color: 'red', shape: 'circle', label: 'Red Circle' },
          { id: 'blue_triangle', color: 'blue', shape: 'triangle', label: 'Blue Triangle' },
          { id: 'green_square', color: 'green', shape: 'square', label: 'Green Square' }
        ],
        phase1Correct: 'red_circle',
        phase2Rule: 'RULE SWITCHED! Forget color — now sort by SHAPE ONLY matching [Red Triangle].',
        phase2Target: { color: 'red', shape: 'triangle', label: 'Red Triangle' },
        phase2Options: [
          { id: 'red_square', color: 'red', shape: 'square', label: 'Red Square' },
          { id: 'blue_triangle', color: 'blue', shape: 'triangle', label: 'Blue Triangle' },
          { id: 'amber_circle', color: 'amber', shape: 'circle', label: 'Amber Circle' }
        ],
        phase2Correct: 'blue_triangle'
      },
      prompt: 'Two-Step Sorting Lab: First sort by Color, then adapt immediately when the rule switches to Shape!',
      responseType: 'two_phase_rule_switch',
      correctAnswer: { phase1: 'red_circle', phase2: 'blue_triangle' },
      scoringMethod: 'partial_credit_rubric'
    })
  );

  // =========================================================================
  // DIM 7: Attention Regulation (Grade-Tiered Symbol Vigilance)
  // =========================================================================
  items.push(
    makeItem({
      itemId: 'v2_d7_attn_1_2',
      dimensionId: 7,
      dimensionKey: 'attentionRegulation',
      moduleId: 'D',
      construct: 'Early Visual Target Detection',
      subConstruct: 'geometric_vigilance',
      taskType: 'target_detection_attention',
      gradeBand: 'classes_1_2',
      difficultyLevel: 1,
      stimulus: {
        visualKind: 'colored_symbol_grid',
        targetRule: 'Tap all 3 Amber Stars (★). Ignore circles and triangles.',
        cells: [
          { sym: '●', tone: 'blue' }, { sym: '★', tone: 'amber' }, { sym: '▲', tone: 'green' },
          { sym: '★', tone: 'amber' }, { sym: '●', tone: 'amber' }, { sym: '◆', tone: 'rose' },
          { sym: '▲', tone: 'amber' }, { sym: '●', tone: 'green' }, { sym: '★', tone: 'amber' }
        ]
      },
      prompt: 'Find and tap all 3 Amber Stars (★)!',
      responseType: 'timed_target',
      correctAnswer: [1, 3, 8],
      scoringMethod: 'attention_dprime_proxy',
      isTimedConstruct: true
    }),
    makeItem({
      itemId: 'v2_d7_attn_all',
      dimensionId: 7,
      dimensionKey: 'attentionRegulation',
      moduleId: 'D',
      construct: 'Selective Visual Target Detection',
      subConstruct: 'geometric_vigilance',
      taskType: 'target_detection_attention',
      gradeBand: 'all',
      difficultyLevel: 3,
      stimulus: {
        visualKind: 'colored_symbol_grid',
        targetRule: 'Click EVERY Amber Star (★) in the grid while ignoring Circles (●), Diamonds (◆), and Triangles (▲).',
        cells: [
          { sym: '●', tone: 'blue' }, { sym: '★', tone: 'amber' }, { sym: '◆', tone: 'green' }, { sym: '▲', tone: 'rose' },
          { sym: '★', tone: 'amber' }, { sym: '●', tone: 'amber' }, { sym: '◆', tone: 'blue' }, { sym: '★', tone: 'amber' },
          { sym: '▲', tone: 'green' }, { sym: '◆', tone: 'amber' }, { sym: '★', tone: 'amber' }, { sym: '●', tone: 'rose' },
          { sym: '▲', tone: 'amber' }, { sym: '★', tone: 'amber' }, { sym: '●', tone: 'green' }, { sym: '◆', tone: 'blue' }
        ]
      },
      prompt: 'Spot all 5 Amber Stars (★) cleanly — ignore same-color circles, triangles, and diamonds!',
      responseType: 'timed_target',
      correctAnswer: [1, 4, 7, 10, 13],
      scoringMethod: 'attention_dprime_proxy',
      isTimedConstruct: true
    })
  );

  // =========================================================================
  // DIM 9: Processing Speed & Automaticity (Grade-Tiered Visual Fluency)
  // =========================================================================
  items.push(
    makeItem({
      itemId: 'v2_d9_speed_1_2',
      dimensionId: 9,
      dimensionKey: 'processingSpeedAndAutomaticity',
      moduleId: 'D',
      construct: 'Early Visual Pair Fluency',
      subConstruct: 'rapid_visual_matching',
      taskType: 'familiar_processing_speed',
      gradeBand: 'classes_1_2',
      difficultyLevel: 1,
      stimulus: { visualKind: 'svg_symbol_pairs' },
      prompt: 'Quick Scan: Which two symbol groups match in the exact same order?',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: '★ ● ▲   vs   ★ ▲ ●', value: 'a' },
        { id: 'b', label: '◆ ★ ●   vs   ◆ ★ ●', value: 'b' },
        { id: 'c', label: '● ▲ ◆   vs   ◆ ▲ ●', value: 'c' }
      ],
      correctAnswer: 'b',
      scoringMethod: 'binary_exact',
      isTimedConstruct: true,
      estimatedDurationSec: 20
    }),
    makeItem({
      itemId: 'v2_d9_speed_3_5',
      dimensionId: 9,
      dimensionKey: 'processingSpeedAndAutomaticity',
      moduleId: 'D',
      construct: '4-Symbol Visual Scan Fluency',
      subConstruct: 'rapid_visual_matching',
      taskType: 'familiar_processing_speed',
      gradeBand: 'classes_3_5',
      difficultyLevel: 2,
      stimulus: { visualKind: 'svg_symbol_pairs' },
      prompt: 'Quick Visual Scan: Which pair of geometric symbol sequences is 100% identical from left to right?',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: '★ ● ▲ ◆   vs   ★ ▲ ● ◆', value: 'a' },
        { id: 'b', label: '◆ ★ ● ▲   vs   ◆ ★ ● ▲', value: 'b' },
        { id: 'c', label: '▲ ◆ ★ ●   vs   ▲ ◆ ● ★', value: 'c' },
        { id: 'd', label: '● ▲ ◆ ★   vs   ● ▲ ★ ◆', value: 'd' }
      ],
      correctAnswer: 'b',
      scoringMethod: 'binary_exact',
      isTimedConstruct: true,
      estimatedDurationSec: 20
    }),
    makeItem({
      itemId: 'v2_d9_speed_6_8',
      dimensionId: 9,
      dimensionKey: 'processingSpeedAndAutomaticity',
      moduleId: 'D',
      construct: '4-Symbol Rapid Scan Fluency (Middle)',
      subConstruct: 'rapid_visual_matching',
      taskType: 'familiar_processing_speed',
      gradeBand: 'classes_6_8',
      difficultyLevel: 3,
      stimulus: { visualKind: 'svg_symbol_pairs' },
      prompt: 'Quick Visual Scan: Which pair matches identically left to right?',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: '★ ● ▲ ◆   vs   ★ ▲ ● ◆', value: 'a' },
        { id: 'b', label: '▲ ★ ● ◆   vs   ▲ ★ ● ◆', value: 'b' },
        { id: 'c', label: '▲ ◆ ★ ●   vs   ▲ ◆ ● ★', value: 'c' },
        { id: 'd', label: '● ▲ ◆ ★   vs   ● ▲ ★ ◆', value: 'd' }
      ],
      correctAnswer: 'b',
      scoringMethod: 'binary_exact',
      isTimedConstruct: true,
      estimatedDurationSec: 20
    }),
    makeItem({
      itemId: 'v2_d9_speed_senior',
      dimensionId: 9,
      dimensionKey: 'processingSpeedAndAutomaticity',
      moduleId: 'D',
      construct: '5-Symbol High-Accuracy Visual Scan',
      subConstruct: 'rapid_visual_matching',
      taskType: 'familiar_processing_speed',
      gradeBand: 'all',
      difficultyLevel: 4,
      stimulus: { visualKind: 'svg_symbol_pairs' },
      prompt: 'Quick Visual Scan: Identify the single pair whose 5 symbols match identically in order.',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: '◆ ★ ▲ ● ★   vs   ◆ ★ ● ▲ ★', value: 'a' },
        { id: 'b', label: '★ ● ◆ ▲ ●   vs   ★ ● ◆ ▲ ●', value: 'b' },
        { id: 'c', label: '▲ ◆ ★ ◆ ●   vs   ▲ ★ ◆ ◆ ●', value: 'c' },
        { id: 'd', label: '● ▲ ★ ◆ ▲   vs   ● ▲ ◆ ★ ▲', value: 'd' }
      ],
      correctAnswer: 'b',
      scoringMethod: 'binary_exact',
      isTimedConstruct: true,
      estimatedDurationSec: 20
    })
  );

  // =========================================================================
  // DIM 10: Fluid Reasoning & Transfer (Pattern Matrix, Grade-Tiered)
  // =========================================================================
  items.push(
    makeItem({
      itemId: 'v2_d10_fluid_1_5',
      dimensionId: 10,
      dimensionKey: 'fluidReasoningAndTransfer',
      moduleId: 'E',
      construct: 'Visual Pattern Matrix Discovery',
      subConstruct: 'nonverbal_rule_inference',
      taskType: 'pattern_rule_discovery',
      gradeBand: 'classes_1_2',
      difficultyLevel: 1,
      stimulus: { visualKind: 'svg_pattern_matrix' },
      prompt: 'Look at the 2×2 puzzle: 1 Blue Dot changes to 2 Amber Squares. What completes the bottom row starting with 2 Blue Dots?',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: '3 Amber Squares', value: '3_amber_squares' },
        { id: 'b', label: '2 Blue Squares', value: '2_blue_squares' },
        { id: 'c', label: '3 Blue Circles', value: '3_blue_circles' }
      ],
      correctAnswer: '3_amber_squares',
      scoringMethod: 'binary_exact'
    }),
    makeItem({
      itemId: 'v2_d10_fluid_3_5',
      dimensionId: 10,
      dimensionKey: 'fluidReasoningAndTransfer',
      moduleId: 'E',
      construct: 'Visual Pattern Matrix Discovery (Primary)',
      subConstruct: 'nonverbal_rule_inference',
      taskType: 'pattern_rule_discovery',
      gradeBand: 'classes_3_5',
      difficultyLevel: 2,
      stimulus: { visualKind: 'svg_pattern_matrix' },
      prompt: 'Look at the 2×2 puzzle: Top row turns 1 Blue Dot into 2 Amber Squares. Using the same rule, what replaces ? after 2 Blue Dots?',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: '3 Amber Squares', value: '3_amber_squares' },
        { id: 'b', label: '2 Blue Squares', value: '2_blue_squares' },
        { id: 'c', label: '3 Blue Circles', value: '3_blue_circles' },
        { id: 'd', label: '1 Amber Triangle', value: '1_amber_triangle' }
      ],
      correctAnswer: '3_amber_squares',
      scoringMethod: 'binary_exact'
    }),
    makeItem({
      itemId: 'v2_d10_fluid_6_8',
      dimensionId: 10,
      dimensionKey: 'fluidReasoningAndTransfer',
      moduleId: 'E',
      construct: 'Dual-Rule Visual Matrix Induction',
      subConstruct: 'nonverbal_rule_inference',
      taskType: 'pattern_rule_discovery',
      gradeBand: 'classes_6_8',
      difficultyLevel: 3,
      stimulus: { visualKind: 'svg_pattern_matrix' },
      prompt: 'Look at the 2×2 pattern puzzle: Top row transforms 1 Blue Dot → 2 Amber Squares. Applying that exact dual rule (count +1 and transform), what completes 2 Blue Dots → ?',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: '3 Amber Squares', value: '3_amber_squares' },
        { id: 'b', label: '2 Blue Squares', value: '2_blue_squares' },
        { id: 'c', label: '3 Blue Circles', value: '3_blue_circles' },
        { id: 'd', label: '1 Amber Triangle', value: '1_amber_triangle' }
      ],
      correctAnswer: '3_amber_squares',
      scoringMethod: 'binary_exact'
    }),
    makeItem({
      itemId: 'v2_d10_fluid_senior',
      dimensionId: 10,
      dimensionKey: 'fluidReasoningAndTransfer',
      moduleId: 'E',
      construct: 'Abstract Matrix Rule Extrapolation',
      subConstruct: 'matrix_extrapolation',
      taskType: 'pattern_rule_discovery',
      gradeBand: 'all',
      difficultyLevel: 4,
      stimulus: { visualKind: 'svg_pattern_matrix' },
      prompt: 'Deduce the transformation rule shown in the matrix (1 Blue Dot → 2 Amber Squares; 2 Blue Dots → ?). Now extrapolate one step further: what output corresponds to an input row starting with 4 Blue Dots?',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: '5 Amber Squares', value: '5_amber_squares' },
        { id: 'b', label: '4 Amber Squares', value: '4_amber_squares' },
        { id: 'c', label: '5 Blue Circles', value: '5_blue_circles' },
        { id: 'd', label: '8 Amber Squares', value: '8_amber_squares' }
      ],
      correctAnswer: '5_amber_squares',
      scoringMethod: 'binary_exact'
    })
  );

  // =========================================================================
  // DIM 11: Visual-Spatial Processing (SVG L-Shape Mental Rotation, Grade-Tiered)
  // =========================================================================
  items.push(
    makeItem({
      itemId: 'v2_d11_spat_1_2',
      dimensionId: 11,
      dimensionKey: 'visualSpatialProcessing',
      moduleId: 'E',
      construct: '2D Shape Rotation (90°, Early)',
      subConstruct: 'mental_rotation_svg',
      taskType: 'spatial_rotation_diagram',
      gradeBand: 'classes_1_2',
      difficultyLevel: 1,
      stimulus: { visualKind: 'svg_l_rotation' },
      prompt: 'Look at the L-Shape pointing UP with a green dot on the right. If we turn it 90° clockwise (a quarter turn right), which picture fits?',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: 'Pointing RIGHT, green dot facing DOWN', value: 'east_down' },
        { id: 'b', label: 'Pointing RIGHT, green dot facing UP', value: 'east_up' },
        { id: 'c', label: 'Pointing LEFT, green dot facing UP', value: 'west_up' }
      ],
      correctAnswer: 'east_down',
      scoringMethod: 'binary_exact'
    }),
    makeItem({
      itemId: 'v2_d11_spat_3_5',
      dimensionId: 11,
      dimensionKey: 'visualSpatialProcessing',
      moduleId: 'E',
      construct: '2D Mental Rotation (90°)',
      subConstruct: 'mental_rotation_svg',
      taskType: 'spatial_rotation_diagram',
      gradeBand: 'classes_3_5',
      difficultyLevel: 2,
      stimulus: { visualKind: 'svg_l_rotation' },
      prompt: 'Look at the Target L-Shape pointing UP with a green dot on its right arm. Which option shows the shape rotated 90° clockwise?',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: 'Pointing RIGHT, green dot facing DOWN', value: 'east_down' },
        { id: 'b', label: 'Pointing RIGHT, green dot facing UP', value: 'east_up' },
        { id: 'c', label: 'Pointing LEFT, green dot facing UP', value: 'west_up' },
        { id: 'd', label: 'Pointing DOWN, green dot facing LEFT', value: 'south_left' }
      ],
      correctAnswer: 'east_down',
      scoringMethod: 'binary_exact'
    }),
    makeItem({
      itemId: 'v2_d11_spat_6_8',
      dimensionId: 11,
      dimensionKey: 'visualSpatialProcessing',
      moduleId: 'E',
      construct: '2D Mental Rotation (90°, Middle)',
      subConstruct: 'mental_rotation_svg',
      taskType: 'spatial_rotation_diagram',
      gradeBand: 'classes_6_8',
      difficultyLevel: 3,
      stimulus: { visualKind: 'svg_l_rotation' },
      prompt: 'Look at the Target L-Shape pointing UP with its green landmark dot on the right arm. Which option matches a 90° clockwise rotation?',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: 'Pointing RIGHT, green dot facing DOWN', value: 'east_down' },
        { id: 'b', label: 'Pointing RIGHT, green dot facing UP', value: 'east_up' },
        { id: 'c', label: 'Pointing LEFT, green dot facing UP', value: 'west_up' },
        { id: 'd', label: 'Pointing DOWN, green dot facing LEFT', value: 'south_left' }
      ],
      correctAnswer: 'east_down',
      scoringMethod: 'binary_exact'
    }),
    makeItem({
      itemId: 'v2_d11_spat_senior',
      dimensionId: 11,
      dimensionKey: 'visualSpatialProcessing',
      moduleId: 'E',
      construct: '2D Mental Rotation (180°)',
      subConstruct: 'mental_rotation_svg_180',
      taskType: 'spatial_rotation_diagram',
      gradeBand: 'all',
      difficultyLevel: 4,
      stimulus: { visualKind: 'svg_l_rotation' },
      prompt: 'Start from the Target L-Shape pointing UP with its green dot on the right arm. Instead of stopping at 90°, imagine rotating it a full 180° clockwise. Which orientation results?',
      responseType: 'mcq',
      responseOptions: [
        { id: 'a', label: 'Pointing DOWN, green dot facing LEFT', value: 'south_left' },
        { id: 'b', label: 'Pointing DOWN, green dot facing RIGHT', value: 'south_right' },
        { id: 'c', label: 'Pointing RIGHT, green dot facing DOWN', value: 'east_down' },
        { id: 'd', label: 'Pointing LEFT, green dot facing DOWN', value: 'west_down' }
      ],
      correctAnswer: 'south_left',
      scoringMethod: 'binary_exact'
    })
  );

  // =========================================================================
  // DIM 12: Sensory & Access Support (Visual Step Guide Transfer + Implicit Calibration)
  // =========================================================================
  items.push(
    makeItem({
      itemId: 'v2_d12_step_1_2',
      dimensionId: 12,
      dimensionKey: 'sensoryAndAccessSupport',
      moduleId: 'F',
      construct: 'Guided Visual Step Transfer (Early)',
      subConstruct: 'step_cards_transfer',
      taskType: 'instructional_comparison',
      gradeBand: 'classes_1_2',
      difficultyLevel: 1,
      stimulus: {
        comparisonType: 'short_vs_detailed',
        visualKind: 'visual_step_cards',
        steps: [
          { step: 1, title: 'Total Books', detail: 'Suppose a shelf needs 12 books packed in small boxes.' },
          { step: 2, title: 'Box Size', detail: 'Each box holds 3 books.' },
          { step: 3, title: 'Count Boxes', detail: '12 ÷ 3 = 4 boxes needed.' }
        ]
      },
      prompt: 'Using those same 3 steps: If you have 15 books and each box holds 3 books, how many boxes do you need? (Number only)',
      responseType: 'numeric_input',
      correctAnswer: 5,
      scoringMethod: 'numeric_tolerance',
      scoringRubric: { target: 5, fullCreditTolerance: 0, partialCreditTolerance: 0 }
    }),
    makeItem({
      itemId: 'v2_d12_step_3_5',
      dimensionId: 12,
      dimensionKey: 'sensoryAndAccessSupport',
      moduleId: 'F',
      construct: 'Guided Visual Step Transfer (Primary)',
      subConstruct: 'step_cards_transfer',
      taskType: 'instructional_comparison',
      gradeBand: 'classes_3_5',
      difficultyLevel: 2,
      stimulus: {
        comparisonType: 'short_vs_detailed',
        visualKind: 'visual_step_cards',
        steps: [
          { step: 1, title: 'Count Total Items', detail: 'Suppose a camp needs 24 solar lanterns packed equally.' },
          { step: 2, title: 'Check Crate Size', detail: 'Each wooden crate holds exactly 6 solar lanterns.' },
          { step: 3, title: 'Divide to Pack', detail: '24 ÷ 6 = 4 full crates needed.' }
        ]
      },
      prompt: 'Using the 3 visual steps above, apply the pattern: A village school needs 42 solar lanterns packed, and each crate holds 7 lanterns. How many crates are needed? (Number only)',
      responseType: 'numeric_input',
      correctAnswer: 6,
      scoringMethod: 'numeric_tolerance',
      scoringRubric: { target: 6, fullCreditTolerance: 0, partialCreditTolerance: 0 }
    }),
    makeItem({
      itemId: 'v2_d12_step_6_8',
      dimensionId: 12,
      dimensionKey: 'sensoryAndAccessSupport',
      moduleId: 'F',
      construct: 'Guided Visual Step Transfer (Middle)',
      subConstruct: 'step_cards_transfer',
      taskType: 'instructional_comparison',
      gradeBand: 'classes_6_8',
      difficultyLevel: 3,
      stimulus: {
        comparisonType: 'short_vs_detailed',
        visualKind: 'visual_step_cards',
        steps: [
          { step: 1, title: 'Count Total Items', detail: 'A science club needs 24 solar cells packed equally.' },
          { step: 2, title: 'Tray Capacity', detail: 'Each protective tray holds exactly 6 solar cells.' },
          { step: 3, title: 'Divide to Pack', detail: '24 ÷ 6 = 4 full trays needed.' }
        ]
      },
      prompt: 'Following the 3 visual steps above, 54 solar cells arrive and each tray holds 9 cells. How many trays are needed? (Number only)',
      responseType: 'numeric_input',
      correctAnswer: 6,
      scoringMethod: 'numeric_tolerance',
      scoringRubric: { target: 6, fullCreditTolerance: 0, partialCreditTolerance: 0 }
    }),
    makeItem({
      itemId: 'v2_d12_step_senior',
      dimensionId: 12,
      dimensionKey: 'sensoryAndAccessSupport',
      moduleId: 'F',
      construct: 'Structured Step Transfer & Modality Calibration (Senior)',
      subConstruct: 'step_cards_transfer',
      taskType: 'instructional_comparison',
      gradeBand: 'all',
      difficultyLevel: 4,
      stimulus: {
        comparisonType: 'short_vs_detailed',
        visualKind: 'visual_step_cards',
        steps: [
          { step: 1, title: 'Total Output', detail: 'A micro-grid roof yields 240 kWh per month.' },
          { step: 2, title: 'Panel Count', detail: 'The roof holds 6 equal solar panels.' },
          { step: 3, title: 'Unit Yield', detail: '240 ÷ 6 = 40 kWh per panel.' }
        ]
      },
      prompt: 'Following the 3 visual steps above, a larger school wing generates 450 kWh per month across 9 equal panels. What is the monthly yield per panel in kWh? (Number only)',
      responseType: 'numeric_input',
      correctAnswer: 50,
      scoringMethod: 'numeric_tolerance',
      scoringRubric: { target: 50, fullCreditTolerance: 0, partialCreditTolerance: 0 }
    })
  );

  return items;
}

let seededV2 = false;
async function ensureAssessmentCatalogSeeded() {
  if (seededV2) return;
  const blueprints = buildBlueprints();
  const bpIds = blueprints.map((b) => b.blueprintId);
  await AssessmentBlueprint.updateMany({ blueprintId: { $nin: bpIds } }, { $set: { isActive: false } });
  await Promise.all(
    blueprints.map((bp) =>
      AssessmentBlueprint.findOneAndUpdate({ blueprintId: bp.blueprintId }, { $set: bp }, { upsert: true })
    )
  );

  const items = buildAssessmentItems();
  const validItemIds = items.map((i) => i.itemId);
  await AssessmentItem.deleteMany({ itemId: { $nin: validItemIds } });
  await Promise.all(
    items.map((it) =>
      AssessmentItem.findOneAndUpdate({ itemId: it.itemId }, { $set: it }, { upsert: true })
    )
  );
  seededV2 = true;
}

module.exports = {
  buildBlueprints,
  buildAssessmentItems,
  ensureAssessmentCatalogSeeded
};
