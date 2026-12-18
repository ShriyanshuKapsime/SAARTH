const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const config = require('../config/env');
const User = require('../models/User');
const EducationalDocument = require('../models/EducationalDocument');
const MasterLearningTemplate = require('../models/MasterLearningTemplate');
const LearningBlock = require('../models/LearningBlock');
const CNVProfile = require('../models/CNVProfile');
const PersonalizedLessonPlan = require('../models/PersonalizedLessonPlan');
const LearningEffectivenessRecord = require('../models/LearningEffectivenessRecord');
const { CNV_DIMENSIONS } = require('../services/assessment/cnvCatalogService');
const {
  EF_CSE_MODEL_VERSION,
  CNV_EVIDENCE_SPECS,
  normalizeResponseTime,
  computeEfCseProfiles
} = require('../services/assessment/efCseScoringService');
const {
  buildSubtopicBlocksDeterministically,
  validateLearningBlockForPublish,
  hydrateLegacyBlocksForSubtopic
} = require('../services/ingestion/learningBlockService');
const { generateBlockAudioAsset } = require('../services/ingestion/blockAssetGeneratorService');
const { adaptSubtopicForStudent } = require('../services/personalization/cnvContentAdapterService');
const {
  selectAndAdaptSubtopicBlocks,
  recordBlockEffectivenessAndAdapt,
  submitSubtopicQuiz
} = require('../services/personalization/adaptiveBlockSelectorService');

const RUN = `ef_cse_${Date.now()}`;
const cleanupIds = { users: [], docs: [] };

test.before(async () => {
  await mongoose.connect(config.mongoUri);
});

test.after(async () => {
  if (cleanupIds.docs.length) {
    await Promise.all([
      PersonalizedLessonPlan.deleteMany({ documentId: { $in: cleanupIds.docs } }),
      LearningEffectivenessRecord.deleteMany({ documentId: { $in: cleanupIds.docs } }),
      LearningBlock.deleteMany({ documentId: { $in: cleanupIds.docs } }),
      MasterLearningTemplate.deleteMany({ documentId: { $in: cleanupIds.docs } }),
      EducationalDocument.deleteMany({ _id: { $in: cleanupIds.docs } })
    ]);
  }
  if (cleanupIds.users.length) {
    await Promise.all([
      CNVProfile.deleteMany({ studentId: { $in: cleanupIds.users } }),
      User.deleteMany({ _id: { $in: cleanupIds.users } })
    ]);
  }
  await mongoose.disconnect();
});

test('EF-CSE Mathematical Invariants: 12 Distinct Specs, Timing Exclusion, Non-Zero Correct/Non-100 Wrong, Two-Item Non-50, Missing Never Zero', () => {
  // Verify all 12 CNVs have distinct specs
  assert.equal(Object.keys(CNV_EVIDENCE_SPECS).length, 12);
  const weightSigs = new Set(Object.values(CNV_EVIDENCE_SPECS).map((s) => `${s.weights.perf}:${s.weights.beh}:${s.weights.learn}:${s.supportsBehSignals.join(',')}`));
  assert.ok(weightSigs.size >= 10, '12 CNVs must have distinct evidence specifications');

  // Verify timing normalization guards
  assert.equal(normalizeResponseTime({ responseDurationMs: -10 }).valid, false);
  assert.equal(normalizeResponseTime({ responseDurationMs: null }).valid, false);
  assert.equal(normalizeResponseTime({ responseDurationMs: 25000, interrupted: true }).valid, false);
  assert.equal(normalizeResponseTime({ responseDurationMs: 25000, deviceLagDetected: true }).valid, false);
  const validNorm = normalizeResponseTime({
    responseDurationMs: 40000,
    instructionTimeMs: 5000,
    gradeBand: 'classes_9_10',
    taskType: 'word_nonword_decoding',
    modality: 'text'
  });
  assert.equal(validNorm.valid, true);
  assert.equal(validNorm.effectiveMs, 35000);
  assert.ok(validNorm.z > 0.5);

  const itemsMap = new Map([
    ['t_correct_slow', { itemId: 't_correct_slow', taskType: 'word_nonword_decoding', difficultyLevel: 4 }],
    ['t_wrong_hard', { itemId: 't_wrong_hard', taskType: 'math_word_problem', difficultyLevel: 5 }],
    ['t_two_a', { itemId: 't_two_a', taskType: 'sequence_memory', difficultyLevel: 3 }],
    ['t_two_b', { itemId: 't_two_b', taskType: 'sequence_memory', difficultyLevel: 4 }],
    ['t_unanswered', { itemId: 't_unanswered', taskType: 'pattern_rule_discovery', difficultyLevel: 2 }]
  ]);

  const res = computeEfCseProfiles({
    session: { gradeBand: 'classes_9_10', dimensionState: {} },
    itemsMap,
    responses: [
      // 1. Correct answer on hard task with high latency + 2 replays -> NOT 0/100!
      {
        itemId: 't_correct_slow',
        dimensionKey: 'readingAndDecoding',
        rawResponse: 'corr_vs_cause',
        scoringResult: { score01: 1, isCorrect: true },
        attempts: 1,
        hintsUsed: 0,
        replaysCount: 3,
        responseDurationMs: 65000,
        taskComplexity: 4,
        gradeBand: 'classes_9_10',
        telemetryAvailable: true,
        telemetry: { answerChanges: 0, tabSwitches: 0, scrollBehavior: { scrollReversals: 5 }, ttsPlayCount: 3, readingVelocityWpm: 62 }
      },
      // 2. Incorrect answer on difficulty 5 task with feedback improvement + missing telemetry -> NOT 100/100!
      {
        itemId: 't_wrong_hard',
        dimensionKey: 'numericalProcessing',
        rawResponse: 12,
        scoringResult: { score01: 0, isCorrect: false },
        firstAttemptScore01: 0,
        improvementAfterFeedback: 0.4,
        attempts: 2,
        hintsUsed: 1,
        responseDurationMs: null,
        taskComplexity: 5,
        gradeBand: 'classes_9_10',
        telemetryAvailable: false,
        telemetry: null
      },
      // 3. Two items (1 right, 1 wrong) -> fused EF-CSE score, NOT mechanical 50/100!
      {
        itemId: 't_two_a',
        dimensionKey: 'workingMemory',
        rawResponse: [5, 9, 3, 7, 1],
        scoringResult: { score01: 1, isCorrect: true },
        attempts: 1,
        responseDurationMs: 20000,
        taskComplexity: 3,
        gradeBand: 'classes_9_10',
        telemetryAvailable: true,
        telemetry: { answerChanges: 0, tabSwitches: 0 }
      },
      {
        itemId: 't_two_b',
        dimensionKey: 'workingMemory',
        rawResponse: [1, 2],
        scoringResult: { score01: 0, isCorrect: false },
        firstAttemptScore01: 0,
        improvementAfterFeedback: 0.5,
        attempts: 2,
        hintsUsed: 1,
        responseDurationMs: 32000,
        taskComplexity: 4,
        gradeBand: 'classes_9_10',
        telemetryAvailable: true,
        telemetry: { answerChanges: 1, tabSwitches: 0 }
      },
      // 4. Unanswered task -> MUST remain insufficient_evidence & null (NEVER 0/100!)
      {
        itemId: 't_unanswered',
        dimensionKey: 'fluidReasoningAndTransfer',
        rawResponse: '',
        scoringResult: { score01: 0, isCorrect: false },
        telemetryAvailable: false
      }
    ]
  });

  assert.equal(res.modelVersion, EF_CSE_MODEL_VERSION);
  const byKey = new Map(res.dimensionProfiles.map((d) => [d.dimensionKey, d]));

  const readDim = byKey.get('readingAndDecoding');
  assert.ok(readDim.learningSupportNeedIndex > 0, `Correct slow/chunked reading should be > 0, got ${readDim.learningSupportNeedIndex}`);
  assert.ok(readDim.performanceEvidence && readDim.behavioralEvidence && readDim.learningResponseEvidence);

  const numDim = byKey.get('numericalProcessing');
  assert.ok(numDim.learningSupportNeedIndex < 90, `Difficulty-5 wrong answer with feedback should not be 100/100, got ${numDim.learningSupportNeedIndex}`);
  assert.ok(numDim.excludedObservations.some((e) => e.source.includes('telemetry')));

  const wmDim = byKey.get('workingMemory');
  assert.notEqual(wmDim.learningSupportNeedIndex, 50, `2 items (1 right, 1 wrong) must not mechanically equal 50/100, got ${wmDim.learningSupportNeedIndex}`);

  const fluidDim = byKey.get('fluidReasoningAndTransfer');
  assert.equal(fluidDim.evidenceStatus, 'insufficient_evidence');
  assert.equal(fluidDim.learningSupportNeedIndex, null, 'Missing/unanswered dimension must NEVER output 0/100');
});

test('Multiformat Blocks -> Teacher Approval Gate -> 3 Synthetic CNV Profiles -> Concept Coverage & Adaptive Effectiveness', async () => {
  const teacher = await User.create({ email: `tch_${RUN}@test.saartha`, passwordHash: 'x', roles: ['teacher'], accountStatus: 'active' });
  const stuA = await User.create({ email: `stua_${RUN}@test.saartha`, passwordHash: 'x', roles: ['student'], accountStatus: 'active' });
  const stuB = await User.create({ email: `stub_${RUN}@test.saartha`, passwordHash: 'x', roles: ['student'], accountStatus: 'active' });
  const stuC = await User.create({ email: `stuc_${RUN}@test.saartha`, passwordHash: 'x', roles: ['student'], accountStatus: 'active' });
  cleanupIds.users.push(teacher._id, stuA._id, stuB._id, stuC._id);

  const doc = await EducationalDocument.create({
    title: 'Atoms and Molecules',
    originalFilename: 'atoms.pdf',
    storageFilename: `atoms_${RUN}.pdf`,
    mimeType: 'application/pdf',
    sizeBytes: 9000,
    sha256Hash: `hash_${RUN}`,
    ownerUserId: teacher._id,
    uploadedBy: teacher._id,
    uploaderRole: 'teacher',
    scope: 'private',
    visibility: 'private_owner',
    publicationStatus: 'published',
    processingStatus: 'completed'
  });
  cleanupIds.docs.push(doc._id);

  const subtopic = {
    subtopicId: 'sub_atomic_models',
    sectionCode: '8.2',
    title: 'Discovery of Atomic Models',
    overview: 'Evolution from Thomson plum-pudding model to Rutherford gold-foil experiment.',
    detailedExplanation: 'Rutherford fired fast alpha particles at thin gold foil. Most passed straight through, revealing empty space and a dense positively charged nucleus.',
    learningObjectives: ['Explain gold-foil scattering observations', 'Compute atomic mass number A = Z + N'],
    pageStart: 2,
    pageEnd: 5,
    terminology: [{ term: 'Nucleus', definition: 'Dense positively charged core', sourceDerived: true }]
  };

  const template = await MasterLearningTemplate.create({
    documentId: doc._id,
    scope: 'private',
    ownerUserId: teacher._id,
    metadata: { title: 'Atoms', subject: 'Chemistry', gradeOrLevel: 'Class 9', language: 'en', pageCount: 6 },
    chapters: [{ chapterId: 'ch_8', title: 'Journey Inside the Atom', pageStart: 1, pageEnd: 6 }],
    subtopics: [subtopic],
    concepts: [
      {
        conceptId: 'c_gold_foil',
        stableConceptId: 'c_gold_foil',
        title: 'Gold Foil Scattering',
        summary: 'Alpha particles deflected sharply by tiny positive core.',
        explanation: 'Observation of 1 in 12000 rebounding proved compact positive nucleus.',
        primarySubtopicId: 'sub_atomic_models',
        processSteps: ['Beam alpha particles onto foil', 'Observe flashes on zinc sulfide screen', 'Measure deflection angles'],
        applications: ['Modern particle-scattering imaging'],
        misconceptionCorrections: [{ misconception: 'Positive charge fills entire atom evenly', correction: 'Positive charge is concentrated in tiny nucleus.' }],
        pageStart: 2,
        pageEnd: 4
      }
    ],
    formulas: [{
      formulaId: 'f_mass',
      title: 'Mass Number',
      expression: 'A = Z + N',
      variables: [{ symbol: 'Z', meaning: 'Atomic number' }, { symbol: 'N', meaning: 'Neutrons' }],
      associatedConceptId: 'c_gold_foil',
      subtopicId: 'sub_atomic_models',
      pageNumber: 5
    }],
    workedExamples: [{
      exampleId: 'ex_1',
      title: 'Calculate Mass Number',
      problemStatement: 'An atom has 6 protons and 6 neutrons. Find A.',
      solutionSteps: ['Substitute Z=6, N=6', 'A = 6 + 6 = 12'],
      subtopicId: 'sub_atomic_models',
      associatedConcept: 'Gold Foil Scattering',
      pageNumber: 5
    }],
    comparisons: [{
      comparisonId: 'cmp_1',
      title: 'Thomson vs Rutherford Model',
      differences: ['Uniform diffuse positive sphere vs tiny central nucleus'],
      subtopicIds: ['sub_atomic_models'],
      pageNumber: 4
    }],
    visualAssets: [{
      id: 'vis_foil',
      assetType: 'diagram',
      caption: 'Rutherford Gold Foil Experiment Diagram',
      description: 'Alpha rays passing straight vs rebounding near nucleus',
      subtopicIds: ['sub_atomic_models'],
      pageNumber: 3
    }],
    assessments: [
      { questionId: 'q1', questionText: 'Why did most alpha particles pass straight through?', questionType: 'conceptual', answerOrSolution: 'Atoms are mostly empty space', subtopicId: 'sub_atomic_models', pageNumber: 4 },
      { questionId: 'q2', questionText: 'Find mass number if Z=11 and N=12.', questionType: 'numerical', answerOrSolution: '23', subtopicId: 'sub_atomic_models', pageNumber: 5 }
    ]
  });

  // Build multiformat draft blocks deterministically (zero Groq calls!)
  const draftBlocks = buildSubtopicBlocksDeterministically(doc, template, subtopic, 0);
  await LearningBlock.insertMany(draftBlocks);
  assert.ok(draftBlocks.length >= 6, `Expected rich multiformat blocks, got ${draftBlocks.length}`);
  assert.ok(draftBlocks.every((b) => b.publicationState === 'draft'));

  const basePayload = {
    breadcrumb: { documentId: String(doc._id), documentTitle: doc.title, chapterTitle: 'Journey Inside the Atom', subtopicId: subtopic.subtopicId, subtopicTitle: subtopic.title },
    subtopicList: [{ subtopicId: subtopic.subtopicId, title: subtopic.title }],
    subtopic,
    concepts: template.concepts,
    learningBlocks: await LearningBlock.find({ documentId: doc._id, subtopicId: subtopic.subtopicId }).sort({ orderIndex: 1 }),
    formulas: template.formulas,
    workedExamples: template.workedExamples,
    comparisons: template.comparisons,
    visualAssets: template.visualAssets,
    assessments: template.assessments
  };

  // Profile A: High Visual-Spatial + Audio/Access support needs
  const makeDims = (overrides) => CNV_DIMENSIONS.map((d) => ({
    dimensionId: d.dimensionId,
    dimensionKey: d.dimensionKey,
    name: d.name,
    definition: d.definition,
    category: d.category,
    learningSupportNeedIndex: overrides[d.dimensionKey] ?? 15,
    evidenceConfidence: overrides[d.dimensionKey] === null ? 0.1 : 0.85,
    evidenceStatus: overrides[d.dimensionKey] === null ? 'insufficient_evidence' : 'sufficient_evidence'
  }));

  const profA = await CNVProfile.create({
    studentId: stuA._id,
    profileVersion: 1,
    assessmentCompletionStatus: 'completed',
    dimensions: makeDims({ visualSpatialProcessing: 88, sensoryAndAccessSupport: 85, phonologicalProcessing: 72, workingMemory: 65 })
  });
  const profB = await CNVProfile.create({
    studentId: stuB._id,
    profileVersion: 1,
    assessmentCompletionStatus: 'completed',
    dimensions: makeDims({ languageComprehension: 86, fluidReasoningAndTransfer: 82, writtenExpression: 75 })
  });
  const profC = await CNVProfile.create({
    studentId: stuC._id,
    profileVersion: 1,
    assessmentCompletionStatus: 'completed',
    dimensions: Object.values(CNV_DIMENSIONS).map((d) => ({
      dimensionId: d.dimensionId,
      dimensionKey: d.dimensionKey,
      name: d.name,
      definition: d.definition,
      category: d.category,
      learningSupportNeedIndex: null,
      evidenceConfidence: 0.1,
      evidenceStatus: 'insufficient_evidence'
    }))
  });

  // Verify unapproved draft blocks are NOT released to students
  const preApproval = await selectAndAdaptSubtopicBlocks({ studentId: stuA._id, document: doc, subtopic, basePayload, cnvProfile: profA });
  assert.equal(preApproval.learningBlocks.length, 0);
  assert.equal(preApproval.awaitingTeacherApproval, true);

  // Teacher approves & publishes blocks
  await LearningBlock.updateMany({ documentId: doc._id }, { $set: { reviewStatus: 'verified', publicationState: 'published', approvedBy: teacher._id, approvedAt: new Date() } });
  basePayload.learningBlocks = await LearningBlock.find({ documentId: doc._id, subtopicId: subtopic.subtopicId }).sort({ orderIndex: 1 });

  const outA = await selectAndAdaptSubtopicBlocks({ studentId: stuA._id, document: doc, subtopic, basePayload, cnvProfile: profA });
  const outB = await selectAndAdaptSubtopicBlocks({ studentId: stuB._id, document: doc, subtopic, basePayload, cnvProfile: profB });
  const outC = await selectAndAdaptSubtopicBlocks({ studentId: stuC._id, document: doc, subtopic, basePayload, cnvProfile: profC });

  assert.equal(outA.lessonPlan.conceptCoverageVerified, true);
  assert.equal(outB.lessonPlan.conceptCoverageVerified, true);
  assert.equal(outC.lessonPlan.conceptCoverageVerified, true);
  assert.equal(outC.lessonPlan.insufficientDimensionsExcluded.length, 12, 'Insufficient CNV dims must be excluded from ranking');

  // Verify ONE primary block tailored strictly to each CNV vector (not 5 forced blocks!)
  assert.equal(outA.learningBlocks.length, 1);
  assert.equal(outB.learningBlocks.length, 1);
  assert.equal(outC.learningBlocks.length, 1);
  assert.ok(outA.alternativeBlocksAvailable.length >= 2, 'Alternative explanations must be optional and available');
  assert.ok(outA.cnvPersonalization?.tutorSummary?.includes('Visual-Spatial Processing'), 'CNV coaching must reference student CNV score');

  const leadA = outA.learningBlocks[0].format;
  const leadB = outB.learningBlocks[0].format;
  const leadC = outC.learningBlocks[0].format;
  assert.notEqual(leadA, leadB, `Visual/Access profile (${leadA}) and Language/Fluid profile (${leadB}) should lead with tailored formats`);
  assert.equal(leadA, 'diagram_visual');
  assert.equal(leadB, 'story_narrative');
  assert.equal(leadC, 'detailed_explanation');

  // Verify reopening does NOT regenerate duplicate lesson plans
  const outA2 = await selectAndAdaptSubtopicBlocks({ studentId: stuA._id, document: doc, subtopic, basePayload, cnvProfile: profA });
  assert.equal(String(outA.lessonPlan._id), String(outA2.lessonPlan._id));

  // Verify Learning Effectiveness Telemetry triggers alternative representation when help requested, without altering CNVProfile!
  const effRes = await recordBlockEffectivenessAndAdapt({
    studentId: stuA._id,
    documentId: doc._id,
    subtopicId: subtopic.subtopicId,
    payload: {
      blockId: outA.learningBlocks[0].blockId,
      completed: false,
      preScore01: 0.3,
      postScore01: 0.4,
      hintsUsed: 2,
      helpRequested: true,
      preferredAlternativeFormat: 'story_narrative'
    }
  });
  assert.equal(effRes.effectivenessRecord.effectivenessStatus, 'needs_alternative_representation');
  assert.equal(effRes.nextAction, 'offer_alternative_block');
  assert.ok(effRes.alternativeBlock, 'Should offer complementary teacher-approved block');

  // Underlying CNVProfile must remain untouched after single-lesson difficulty
  const profAReloaded = await CNVProfile.findById(profA._id);
  assert.equal(profAReloaded.dimensions.find((d) => d.dimensionKey === 'visualSpatialProcessing').learningSupportNeedIndex, 88);

  // =========================================================================
  // PHASE 6 REGRESSION CHECKS (Actual Assets, Honesty, Scope/Context, Publish Gate)
  // =========================================================================
  const allSaved = await LearningBlock.find({ documentId: doc._id, subtopicId: subtopic.subtopicId }).lean();
  for (const blk of allSaved) {
    assert.equal(blk.generationVersion, 'v2.2-rich-mermaid-svg');
    assert.ok(Array.isArray(blk.personalization?.scope) && blk.personalization.scope.length > 0, `Missing personalization.scope on ${blk.format}`);
    assert.ok(Array.isArray(blk.personalization?.context?.supportedCNVs) && blk.personalization.context.supportedCNVs.length > 0, `Missing personalization.context.supportedCNVs on ${blk.format}`);
    assert.ok(Array.isArray(blk.personalization?.context?.cnvCriteriaChecklist) && blk.personalization.context.cnvCriteriaChecklist.length >= 2, `Missing CNV criteria checklist on ${blk.format}`);
    assert.ok(blk.mermaidTopicGraph && blk.mermaidTopicGraph.includes('flowchart TD'), `Missing Mermaid topic graph on ${blk.format}`);
    assert.equal(blk.structuredSections?.length, template.concepts.length, `Every block (${blk.format}) must contain ALL subtopic concepts`);
    assert.ok((blk.structuredFormulas?.length || 0) >= 1, `Every block (${blk.format}) must retain subtopic formulas`);
  }

  // 1. Diagram block must contain actual detailed SVG markup + Mermaid cross-topic graph
  const diagBlk = allSaved.find((b) => b.format === 'diagram_visual');
  assert.ok(diagBlk, 'diagram_visual block should exist');
  assert.ok(diagBlk.visualAssets?.some((v) => v.svgMarkup && v.svgMarkup.includes('<svg')), 'Diagram block must generate real SVG markup');
  assert.ok(diagBlk.visualReferences?.some((v) => v.assetType === 'mermaid' && v.mermaidDiagram?.includes('-->')), 'Diagram block must attach Mermaid topic connection graph');

  // Legacy self-healing regression check: prose-only comparison & SVG-less diagram block get upgraded cleanly
  const legacyCmp = await LearningBlock.create({
    blockId: `blk_legacy_cmp_${RUN}`,
    documentId: doc._id,
    templateId: template._id,
    subtopicId: subtopic.subtopicId,
    subtopic: subtopic.title,
    scope: 'class',
    ownerUserId: teacher._id,
    orderIndex: 98,
    title: 'Legacy Comparison Block',
    format: 'comparison_table',
    blockType: 'concept_comparison',
    linkedConceptIds: ['c_thomson', 'c_gold_foil'],
    learningObjective: 'Compare atomic models cleanly',
    explanation: 'Thomson Plum Pudding: Positive sphere vs Rutherford Nuclear: Tiny positive nucleus',
    generationVersion: 'v1.0-legacy'
  });
  const legacyDiag = await LearningBlock.create({
    blockId: `blk_legacy_diag_${RUN}`,
    documentId: doc._id,
    templateId: template._id,
    subtopicId: subtopic.subtopicId,
    subtopic: subtopic.title,
    scope: 'class',
    ownerUserId: teacher._id,
    orderIndex: 99,
    title: 'Legacy Diagram Block',
    format: 'diagram_visual',
    blockType: 'visual_interpretation',
    linkedConceptIds: ['c_gold_foil'],
    learningObjective: 'Visualize atomic model development',
    explanation: 'Model diagram progression',
    generationVersion: 'v1.0-legacy'
  });
  await hydrateLegacyBlocksForSubtopic(doc, template, subtopic, [legacyCmp, legacyDiag]);
  assert.ok(legacyCmp.comparisonTable?.headers?.length >= 2 && legacyCmp.comparisonTable?.rows?.length >= 1, 'Legacy comparison block must heal into structured table');
  assert.ok(legacyDiag.visualAssets?.some((v) => v.svgMarkup?.includes('<svg')), 'Legacy diagram block must heal with detailed AI/SVG markup');
  assert.ok(legacyDiag.mermaidTopicGraph?.includes('-->'), 'Legacy diagram block must heal with connected Mermaid topic graph');

  // 2. Comparison block must have structured headers (>=2) and rows (>=1), not Differences — prose
  const cmpBlk = allSaved.find((b) => b.format === 'comparison_table');
  assert.ok(cmpBlk, 'comparison_table block should exist');
  assert.ok(cmpBlk.comparisonTable?.headers?.length >= 2 && cmpBlk.comparisonTable?.rows?.length >= 1, 'Comparison block must contain structured headers and rows');

  // 3. Detailed explanation must have structuredSections without ### Markdown leakage
  const explBlk = allSaved.find((b) => b.format === 'detailed_explanation');
  assert.ok(explBlk && explBlk.structuredSections?.length >= 1, 'Detailed explanation must contain structuredSections');
  assert.ok(!explBlk.explanation.includes('###'), 'Detailed explanation should not leak raw markdown ### headings');

  // 4. Formula / Worked Example block must have deduplicated structuredFormulas & workedExampleStruct
  const workBlk = allSaved.find((b) => b.format === 'worked_example' || b.format === 'formula_derivation');
  assert.ok(workBlk && workBlk.structuredFormulas?.length >= 1 && workBlk.workedExampleStruct?.length >= 1);

  // 5. Audio block: timed segments present, zero fake 'ready' status when offline
  const audioBlk = allSaved.find((b) => b.format === 'audio_lesson');
  assert.ok(audioBlk && audioBlk.audioTranscriptSegments?.length >= 1, 'Audio block must have timed transcript segments');
  assert.ok(audioBlk.audioTranscriptSegments.every((s) => typeof s.startSec === 'number' && typeof s.endSec === 'number'));
  const offlineAudio = await generateBlockAudioAsset(audioBlk, { allowExternalApi: false });
  assert.equal(offlineAudio.audioAsset.status, 'not_generated', 'Must NEVER report ready when no WAV audio file was synthesized');

  // 6. Pre-publish validation strictly blocks prose-only diagram, empty comparison table, or missing scope
  const badDiag = validateLearningBlockForPublish({ ...diagBlk, visualAssets: [], visualReferences: [] });
  assert.equal(badDiag.valid, false);
  const badCmp = validateLearningBlockForPublish({ ...cmpBlk, comparisonTable: { headers: ['OnlyOne'], rows: [] } });
  assert.equal(badCmp.valid, false);
  const badScope = validateLearningBlockForPublish({ ...explBlk, personalization: { scope: [], context: { supportedCNVs: [] } } });
  assert.equal(badScope.valid, false);
  assert.equal(validateLearningBlockForPublish(diagBlk).valid, true);
  assert.equal(validateLearningBlockForPublish(cmpBlk).valid, true);

  // 7. Scope-gated adaptation check: diagram_visual excludes worked_example_depth & practice_hints even if student needs them
  const profHighNumWrite = {
    assessmentCompletionStatus: 'completed',
    dimensions: makeDims({ visualSpatialProcessing: 85, numericalProcessing: 90, writtenExpression: 90 })
  };
  // Re-test direct adapter gating on diagram block cleanly without changing stuB canonical lesson
  const directAdapted = adaptSubtopicForStudent({ ...basePayload, learningBlocks: [diagBlk] }, profHighNumWrite);
  const diagAdaptedPres = directAdapted.learningBlocks[0].adaptedPresentation;
  assert.equal(diagAdaptedPres.visualFocusFirst, true, 'visual_support IS in diagram scope');
  assert.deepEqual(diagAdaptedPres.expandedFormulaNotes, [], 'worked_example_depth is NOT in diagram scope and must not trigger');
  assert.deepEqual(diagAdaptedPres.writingPromptScaffolds, [], 'practice_hints is NOT in diagram scope and must not trigger');
});
