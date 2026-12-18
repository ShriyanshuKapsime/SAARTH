const crypto = require('crypto');
const LearningBlock = require('../../models/LearningBlock');
const KnowledgeGraphNode = require('../../models/KnowledgeGraphNode');
const KnowledgeGraphEdge = require('../../models/KnowledgeGraphEdge');
const { AiCallBudgetManager } = require('./educationalMapperService');
const {
  cleanOcrText,
  buildTimedAudioSegments,
  buildTopicMermaidGraph,
  generateBlockSvgAssets,
  generateBlockAudioAsset
} = require('./blockAssetGeneratorService');
const config = require('../../config/env');

function deterministicBlockId(documentId, subtopicId, orderIndex, blockType) {
  const hash = crypto
    .createHash('sha1')
    .update(`${String(documentId)}:${String(subtopicId || 'ch')}:${orderIndex}:${String(blockType || '')}`)
    .digest('hex')
    .slice(0, 10);
  return `blk_${hash}`;
}

/**
 * Computes evidence-backed cognitive-demand metadata across ALL 12 CNV dimensions
 * purely from measurable properties of the block and its components.
 * Never infers student ability or diagnosis.
 */
function analyze12CnvCognitiveDemand(block) {
  const expl = String(block.explanation || '');
  const words = expl.trim().split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const sentences = expl.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
  const avgSentenceWords = sentences.length > 0 ? Math.round(wordCount / sentences.length) : wordCount;
  const longWordsCount = words.filter((w) => w.replace(/[^a-zA-Z]/g, '').length >= 9).length;

  const termCount = (block.keyTerminology || []).length;
  const stepCount = (block.stepByStepExplanation || []).length;
  const formulaCount = (block.formulasAndDerivations || []).length;
  const exampleCount = (block.workedExamples || []).length;
  const visualCount = (block.visualReferences || []).length;
  const misconceptionCount = (block.misconceptionsAndCorrections || []).length;
  const questionCount = (block.practiceQuestions || []).length;
  const openQuestions = (block.practiceQuestions || []).filter((q) => !['mcq'].includes(q.questionType)).length;
  const numericQuestions = (block.practiceQuestions || []).filter((q) => q.questionType === 'numerical').length;
  const prereqCount = (block.prerequisites || block.prerequisiteConceptIds || []).length;
  const conceptCount = (block.linkedConceptIds || []).length;

  const hasDiagram = (block.visualReferences || []).some((v) => v.assetType === 'diagram' || v.assetType === 'mermaid');
  const hasTable = (block.visualReferences || []).some((v) => v.assetType === 'table');

  const estimatedMinutes = Math.max(
    4,
    Math.min(25, Math.round(3 + wordCount / 65 + formulaCount * 2 + exampleCount * 2.5 + questionCount * 1.5 + visualCount * 1.5))
  );

  // 1. Phonological Processing
  const phonologicalProcessing = {
    demandLevel: termCount >= 4 || longWordsCount >= 18 ? 'moderate' : (termCount >= 1 ? 'low' : 'minimal'),
    reason: termCount >= 1
      ? `Introduces ${termCount} specialized academic term(s) and ${longWordsCount} multisyllabic words requiring phonological decoding.`
      : 'Uses primarily everyday vocabulary with minimal unfamiliar technical terms.',
    evidence: `Terms: ${(block.keyTerminology || []).slice(0, 4).map((t) => t.term).join(', ') || 'None'}; Long words (>=9 chars): ${longWordsCount}`,
    appliesTo: 'keyTerminology',
    confidence: 0.85,
    transformationHooks: ['audio_read_aloud', 'syllable_or_pronunciation_hint', 'vocabulary_preview']
  };

  // 2. Language Comprehension
  const languageComprehension = {
    demandLevel: avgSentenceWords >= 22 || wordCount >= 260 ? 'high' : (avgSentenceWords >= 14 || wordCount >= 120 ? 'moderate' : 'low'),
    reason: `Expository text averages ${avgSentenceWords} words/sentence across ${wordCount} words with ${misconceptionCount > 0 ? 'contrastive/conceptual nuance' : 'factual exposition'}.`,
    evidence: `${wordCount} words across ${sentences.length || 1} sentence(s), avg ${avgSentenceWords} words/sentence`,
    appliesTo: 'explanation',
    confidence: 0.88,
    transformationHooks: ['sentence_segmentation', 'plain_language_parallel_gloss', 'vocabulary_explanations']
  };

  // 3. Reading and Decoding
  const readingAndDecoding = {
    demandLevel: wordCount >= 280 ? 'high' : (wordCount >= 130 ? 'moderate' : 'low'),
    reason: `Requires sustained text decoding of ${wordCount} words${hasTable ? ' plus structured table cells' : ''}.`,
    evidence: `${wordCount} total words${termCount ? `, ${termCount} defined terms` : ''}`,
    appliesTo: 'explanation',
    confidence: 0.88,
    transformationHooks: ['chunked_paragraphs', 'keyword_highlighting', 'audio_narration']
  };

  // 4. Written Expression
  const writtenExpression = {
    demandLevel: openQuestions >= 3 ? 'high' : (openQuestions >= 1 ? 'moderate' : 'minimal'),
    reason: openQuestions >= 1
      ? `Includes ${openQuestions} constructed-response or numerical practice prompt(s) requiring written formulation.`
      : 'Passive/guided comprehension block with no open-ended written output required.',
    evidence: `${openQuestions} open/short-answer/numerical question(s) out of ${questionCount} total`,
    appliesTo: 'practiceQuestions',
    confidence: 0.84,
    transformationHooks: ['sentence_starters', 'structured_answer_scaffolding', 'voice_input_ready']
  };

  // 5. Numerical Processing
  const numericalProcessing = {
    demandLevel: (formulaCount >= 2 || numericQuestions >= 2) ? 'high' : ((formulaCount === 1 || numericQuestions === 1 || exampleCount >= 1) ? 'moderate' : 'minimal'),
    reason: (formulaCount + numericQuestions) > 0
      ? `Requires symbolic/quantitative manipulation across ${formulaCount} formula(s) and ${numericQuestions} numerical problem(s).`
      : 'Qualitative conceptual content without symbolic equation solving.',
    evidence: `Formulas: ${formulaCount}; Worked examples: ${exampleCount}; Numerical questions: ${numericQuestions}`,
    appliesTo: formulaCount > 0 ? 'formulasAndDerivations' : 'practiceQuestions',
    confidence: 0.9,
    transformationHooks: ['intermediate_calculations', 'variable_legend_pinned', 'step_by_step_substitution']
  };

  // 6. Working Memory
  const wmLoadUnits = conceptCount + stepCount + formulaCount + prereqCount;
  const workingMemory = {
    demandLevel: wmLoadUnits >= 8 ? 'high' : (wmLoadUnits >= 4 ? 'moderate' : 'low'),
    reason: `Learner must coordinate ${conceptCount} concept(s), ${stepCount} sequential step(s), ${formulaCount} formula(s), and ${prereqCount} prerequisite link(s).`,
    evidence: `Combined cognitive span index=${wmLoadUnits} (concepts=${conceptCount}, steps=${stepCount}, formulas=${formulaCount}, prereqs=${prereqCount})`,
    appliesTo: stepCount > 0 ? 'stepByStepExplanation' : 'whole_block',
    confidence: 0.86,
    transformationHooks: ['smaller_step_checkpoints', 'persistent_formula_reference', 'prerequisite_recap_card']
  };

  // 7. Attention Regulation
  const attentionRegulation = {
    demandLevel: estimatedMinutes >= 12 || (wordCount >= 260 && questionCount >= 3) ? 'high' : (estimatedMinutes >= 7 ? 'moderate' : 'low'),
    reason: `Estimated ${estimatedMinutes}-minute focused engagement across ${[wordCount > 0 && 'reading', stepCount > 0 && 'steps', visualCount > 0 && 'visuals', questionCount > 0 && 'questions'].filter(Boolean).join(', ')}.`,
    evidence: `Est. duration ${estimatedMinutes} min; sections present: ${[expl && 'explanation', stepCount && 'steps', exampleCount && 'examples', visualCount && 'visuals', questionCount && 'questions'].filter(Boolean).join(' + ')}`,
    appliesTo: 'whole_block',
    confidence: 0.82,
    transformationHooks: ['clear_task_boundaries', 'single_focus_card_mode', 'progress_checkpoints']
  };

  // 8. Executive Function
  const executiveFunction = {
    demandLevel: (stepCount >= 4 || (exampleCount >= 1 && questionCount >= 2)) ? 'high' : ((stepCount >= 2 || prereqCount >= 1 || questionCount >= 1) ? 'moderate' : 'low'),
    reason: stepCount >= 2
      ? `Requires multi-step planning and tracking across ${stepCount} ordered reasoning/experimental steps.`
      : 'Low procedural branching; linear conceptual flow with bounded practice.',
    evidence: `Ordered steps: ${stepCount}; Worked examples: ${exampleCount}; Prereqs: ${prereqCount}`,
    appliesTo: stepCount > 0 ? 'stepByStepExplanation' : 'workedExamples',
    confidence: 0.85,
    transformationHooks: ['explicit_step_checklist', 'planning_prompts', 'self_paced_progress_markers']
  };

  // 9. Processing Speed and Automaticity
  const processingSpeedAndAutomaticity = {
    demandLevel: (formulaCount >= 1 && numericQuestions >= 2) || wordCount >= 300 ? 'moderate' : 'low',
    reason: 'Designed for self-paced comprehension with zero timed pressure; fluency helps only when integrating multi-step equations or dense prose.',
    evidence: `Word count=${wordCount}, Formulas=${formulaCount}, Numerical items=${numericQuestions}`,
    appliesTo: 'whole_block',
    confidence: 0.83,
    transformationHooks: ['untimed_self_paced_delivery', 'no_countdown_timers', 'paused_step_reveal']
  };

  // 10. Fluid Reasoning and Transfer
  const hasTransferTask = misconceptionCount > 0 || (block.practicalApplications || []).length > 0 || ['concept_comparison', 'misconception_correction', 'real_world_application', 'formula_derivation'].includes(block.blockType);
  const fluidReasoningAndTransfer = {
    demandLevel: (prereqCount >= 2 || (hasTransferTask && questionCount >= 1)) ? 'high' : (hasTransferTask || prereqCount >= 1 ? 'moderate' : 'low'),
    reason: hasTransferTask
      ? `Asks learner to transfer principles to applications/comparisons or resolve ${misconceptionCount} misconception(s).`
      : 'Focuses primarily on foundational concept acquisition within a single subtopic.',
    evidence: `BlockType=${block.blockType}; Applications=${(block.practicalApplications || []).length}; Misconceptions=${misconceptionCount}; Prereqs=${prereqCount}`,
    appliesTo: misconceptionCount > 0 ? 'misconceptionsAndCorrections' : 'practicalApplications',
    confidence: 0.85,
    transformationHooks: ['concrete_examples_before_formal_rule', 'analogy_bridge', 'contrastive_highlight']
  };

  // 11. Visual-Spatial Processing
  const visualSpatialProcessing = {
    demandLevel: hasDiagram && visualCount >= 2 ? 'high' : (visualCount >= 1 ? 'moderate' : 'minimal'),
    reason: visualCount > 0
      ? `Integrates ${visualCount} diagram/table/flowchart representation(s) requiring spatial label-to-concept mapping.`
      : 'Text-primary unit with no required diagram or spatial chart interpretation.',
    evidence: `Visual refs (${visualCount}): ${(block.visualReferences || []).map((v) => `${v.assetType}:${v.caption}`).join('; ') || 'None'}`,
    appliesTo: 'visualReferences',
    confidence: 0.9,
    transformationHooks: ['labelled_diagram_walkthrough', 'zoomable_visual_regions', 'alt_text_spatial_narration']
  };

  // 12. Sensory and Access Support
  const sensoryAndAccessSupport = {
    demandLevel: (visualCount >= 1 || formulaCount >= 1 || wordCount >= 180) ? 'moderate' : 'low',
    reason: 'Requires accessible rendering of prose, structured tables/diagrams, and equations across visual/auditory modalities.',
    evidence: `Audio script ready=${Boolean(block.audioReadyScript)}; Visual assets=${visualCount}; Equations=${formulaCount}`,
    appliesTo: 'whole_block',
    confidence: 0.88,
    transformationHooks: ['adjustable_font_and_spacing', 'high_contrast_mode', 'screen_reader_alt_and_audio_script']
  };

  // Component-level demand breakdown
  const componentDemands = [];
  if (expl) {
    componentDemands.push({
      componentType: 'explanation',
      componentTitle: `${block.title} — Explanation`,
      primaryCnvs: ['Language Comprehension', 'Reading and Decoding', 'Working Memory'],
      demandLevel: languageComprehension.demandLevel,
      reason: languageComprehension.reason,
      evidence: languageComprehension.evidence,
      confidence: 0.87
    });
  }
  if (formulaCount > 0) {
    componentDemands.push({
      componentType: 'formulasAndDerivations',
      componentTitle: 'Formulas & Derivations',
      primaryCnvs: ['Numerical Processing', 'Fluid Reasoning and Transfer', 'Working Memory'],
      demandLevel: numericalProcessing.demandLevel,
      reason: numericalProcessing.reason,
      evidence: numericalProcessing.evidence,
      confidence: 0.9
    });
  }
  if (visualCount > 0) {
    componentDemands.push({
      componentType: 'visualReferences',
      componentTitle: 'Diagrams & Structured Tables',
      primaryCnvs: ['Visual-Spatial Processing', 'Sensory and Access Support'],
      demandLevel: visualSpatialProcessing.demandLevel,
      reason: visualSpatialProcessing.reason,
      evidence: visualSpatialProcessing.evidence,
      confidence: 0.9
    });
  }
  if (questionCount > 0) {
    componentDemands.push({
      componentType: 'practiceQuestions',
      componentTitle: 'Questions & Practice Tasks',
      primaryCnvs: ['Written Expression', 'Fluid Reasoning and Transfer', 'Executive Function'],
      demandLevel: writtenExpression.demandLevel === 'minimal' ? 'low' : writtenExpression.demandLevel,
      reason: writtenExpression.reason,
      evidence: writtenExpression.evidence,
      confidence: 0.85
    });
  }

  // Backward-compatible summary object
  const cnvMetadata = {
    textComplexity: readingAndDecoding.demandLevel === 'high' ? 'high' : (readingAndDecoding.demandLevel === 'moderate' ? 'medium' : 'low'),
    conceptualAbstractionLevel: (formulaCount > 0 || prereqCount >= 2) ? 'abstract' : (visualCount > 0 ? 'moderate' : 'concrete'),
    sequentialStepsCount: stepCount,
    informationDensity: workingMemory.demandLevel === 'high' ? 'high' : (workingMemory.demandLevel === 'moderate' ? 'medium' : 'low'),
    visualDependency: visualSpatialProcessing.demandLevel === 'high' ? 'high' : (visualSpatialProcessing.demandLevel === 'moderate' ? 'medium' : 'low'),
    numericalComplexity: numericalProcessing.demandLevel === 'minimal' ? 'none' : (numericalProcessing.demandLevel === 'high' ? 'high' : 'medium'),
    prerequisiteDependency: prereqCount >= 2 ? 'high' : (prereqCount === 1 ? 'moderate' : 'none'),
    vocabularyComplexity: phonologicalProcessing.demandLevel === 'moderate' ? 'advanced' : (termCount > 0 ? 'intermediate' : 'basic'),
    interactionRequirements: [
      visualCount > 0 && 'diagram_inspection',
      stepCount > 0 && 'step_by_step_walkthrough',
      formulaCount > 0 && 'formula_practice',
      questionCount > 0 && 'recall_check'
    ].filter(Boolean),
    estimatedCognitiveDemand: workingMemory.demandLevel === 'high' ? 'high' : (workingMemory.demandLevel === 'moderate' ? 'medium' : 'low'),
    estimatedMinutes
  };

  if (cnvMetadata.interactionRequirements.length === 0) {
    cnvMetadata.interactionRequirements.push('guided_reading');
  }

  return {
    cognitiveDemand: {
      phonologicalProcessing,
      languageComprehension,
      readingAndDecoding,
      writtenExpression,
      numericalProcessing,
      workingMemory,
      attentionRegulation,
      executiveFunction,
      processingSpeedAndAutomaticity,
      fluidReasoningAndTransfer,
      visualSpatialProcessing,
      sensoryAndAccessSupport,
      componentDemands,
      transformationReadiness: {
        supportsSentenceSegmentation: true,
        supportsAudioScript: Boolean(block.audioReadyScript),
        supportsStepChunking: stepCount > 0 || exampleCount > 0,
        supportsVisualWalkthrough: visualCount > 0,
        supportsIntermediateCalculations: formulaCount > 0 || numericQuestions > 0,
        supportsConcreteScaffolding: exampleCount > 0 || (block.practicalApplications || []).length > 0
      },
      estimatedMinutes
    },
    cnvMetadata
  };
}

const FORMAT_CNV_AFFINITY = {
  detailed_explanation: {
    languageComprehension: 0.75, readingAndDecoding: 0.65, workingMemory: 0.45,
    fluidReasoningAndTransfer: 0.60, attentionRegulation: 0.35, executiveFunction: 0.50,
    phonologicalProcessing: 0.35, writtenExpression: 0.35, numericalProcessing: 0.35,
    processingSpeedAndAutomaticity: 0.40, visualSpatialProcessing: 0.30, sensoryAndAccessSupport: 0.45
  },
  concise_summary: {
    workingMemory: 0.92, attentionRegulation: 0.90, executiveFunction: 0.85,
    readingAndDecoding: 0.80, processingSpeedAndAutomaticity: 0.82, languageComprehension: 0.72,
    sensoryAndAccessSupport: 0.75, fluidReasoningAndTransfer: 0.55, phonologicalProcessing: 0.40,
    writtenExpression: 0.40, numericalProcessing: 0.45, visualSpatialProcessing: 0.45
  },
  story_narrative: {
    languageComprehension: 0.92, fluidReasoningAndTransfer: 0.84, attentionRegulation: 0.78,
    readingAndDecoding: 0.70, phonologicalProcessing: 0.62, workingMemory: 0.66,
    executiveFunction: 0.55, sensoryAndAccessSupport: 0.65, visualSpatialProcessing: 0.50,
    writtenExpression: 0.52, processingSpeedAndAutomaticity: 0.60, numericalProcessing: 0.30
  },
  diagram_visual: {
    visualSpatialProcessing: 0.95, workingMemory: 0.84, sensoryAndAccessSupport: 0.86,
    fluidReasoningAndTransfer: 0.78, attentionRegulation: 0.76, readingAndDecoding: 0.72,
    languageComprehension: 0.68, numericalProcessing: 0.65, executiveFunction: 0.70,
    processingSpeedAndAutomaticity: 0.68, phonologicalProcessing: 0.35, writtenExpression: 0.35
  },
  audio_lesson: {
    phonologicalProcessing: 0.94, readingAndDecoding: 0.90, sensoryAndAccessSupport: 0.95,
    languageComprehension: 0.85, attentionRegulation: 0.72, processingSpeedAndAutomaticity: 0.76,
    workingMemory: 0.65, executiveFunction: 0.55, writtenExpression: 0.58,
    fluidReasoningAndTransfer: 0.55, numericalProcessing: 0.40, visualSpatialProcessing: 0.30
  },
  worked_example: {
    numericalProcessing: 0.95, executiveFunction: 0.88, workingMemory: 0.86,
    fluidReasoningAndTransfer: 0.82, processingSpeedAndAutomaticity: 0.78, attentionRegulation: 0.70,
    languageComprehension: 0.65, readingAndDecoding: 0.60, visualSpatialProcessing: 0.65,
    writtenExpression: 0.55, sensoryAndAccessSupport: 0.62, phonologicalProcessing: 0.30
  },
  comparison_table: {
    fluidReasoningAndTransfer: 0.88, visualSpatialProcessing: 0.84, workingMemory: 0.85,
    executiveFunction: 0.80, languageComprehension: 0.76, readingAndDecoding: 0.74,
    attentionRegulation: 0.72, processingSpeedAndAutomaticity: 0.70, numericalProcessing: 0.50,
    sensoryAndAccessSupport: 0.68, writtenExpression: 0.45, phonologicalProcessing: 0.30
  },
  guided_practice: {
    writtenExpression: 0.90, executiveFunction: 0.88, workingMemory: 0.84,
    numericalProcessing: 0.82, processingSpeedAndAutomaticity: 0.76, attentionRegulation: 0.80,
    fluidReasoningAndTransfer: 0.78, languageComprehension: 0.72, readingAndDecoding: 0.68,
    sensoryAndAccessSupport: 0.70, phonologicalProcessing: 0.48, visualSpatialProcessing: 0.55
  },
  independent_quiz: {
    fluidReasoningAndTransfer: 0.84, executiveFunction: 0.78, writtenExpression: 0.76,
    numericalProcessing: 0.76, readingAndDecoding: 0.72, processingSpeedAndAutomaticity: 0.65,
    workingMemory: 0.64, attentionRegulation: 0.60, languageComprehension: 0.70,
    visualSpatialProcessing: 0.52, phonologicalProcessing: 0.40, sensoryAndAccessSupport: 0.45
  },
  process_walkthrough: {
    executiveFunction: 0.90, workingMemory: 0.86, visualSpatialProcessing: 0.78,
    attentionRegulation: 0.78, languageComprehension: 0.72, readingAndDecoding: 0.70,
    fluidReasoningAndTransfer: 0.76, processingSpeedAndAutomaticity: 0.74, sensoryAndAccessSupport: 0.72,
    numericalProcessing: 0.45, writtenExpression: 0.40, phonologicalProcessing: 0.38
  },
  formula_derivation: {
    numericalProcessing: 0.95, executiveFunction: 0.88, workingMemory: 0.88,
    fluidReasoningAndTransfer: 0.84, processingSpeedAndAutomaticity: 0.78, attentionRegulation: 0.70,
    languageComprehension: 0.65, readingAndDecoding: 0.60, visualSpatialProcessing: 0.65,
    writtenExpression: 0.52, sensoryAndAccessSupport: 0.64, phonologicalProcessing: 0.30
  },
  recall_application: {
    fluidReasoningAndTransfer: 0.92, languageComprehension: 0.80, workingMemory: 0.78,
    writtenExpression: 0.75, executiveFunction: 0.74, attentionRegulation: 0.70,
    visualSpatialProcessing: 0.62, numericalProcessing: 0.64, readingAndDecoding: 0.60,
    processingSpeedAndAutomaticity: 0.62, phonologicalProcessing: 0.42, sensoryAndAccessSupport: 0.58
  }
};

const FORMAT_PERSONALIZATION_POLICIES = {
  detailed_explanation: {
    scope: ['concept_segmentation', 'explanation_scaffolding', 'sentence_segmentation', 'audio_pronunciation', 'pacing', 'accessibility'],
    strategies: ['segment_into_sections', 'add_plain_language_bridge', 'highlight_key_terms', 'offer_read_aloud']
  },
  concise_summary: {
    scope: ['concept_segmentation', 'visual_grouping', 'pacing', 'accessibility'],
    strategies: ['pin_memory_anchors', 'hierarchical_bullets', 'keep_untimed']
  },
  story_narrative: {
    scope: ['explanation_scaffolding', 'audio_pronunciation', 'sentence_segmentation', 'pacing', 'accessibility'],
    strategies: ['concrete_story_bridge', 'voice_narration_support', 'chunk_paragraphs']
  },
  diagram_visual: {
    scope: ['visual_support', 'concept_segmentation', 'explanation_scaffolding', 'accessibility'],
    strategies: ['label_visual_relationships', 'break_process_into_stages', 'provide_short_explanations']
  },
  audio_lesson: {
    scope: ['audio_support', 'audio_pronunciation', 'pacing', 'concept_segmentation', 'accessibility'],
    strategies: ['segmented_playback', 'adjustable_playback_speed', 'synchronized_transcript_highlight', 'pronunciation_cues']
  },
  worked_example: {
    scope: ['worked_example_depth', 'step_hints', 'explanation_scaffolding', 'concept_segmentation', 'pacing', 'accessibility'],
    strategies: ['expand_intermediate_steps', 'pin_variable_definitions', 'progressive_step_reveal']
  },
  formula_derivation: {
    scope: ['worked_example_depth', 'step_hints', 'concept_segmentation', 'visual_support', 'accessibility'],
    strategies: ['separate_substitution_and_derivation', 'explicit_units_badges', 'pin_formula_card']
  },
  process_walkthrough: {
    scope: ['visual_support', 'concept_segmentation', 'step_hints', 'pacing', 'accessibility'],
    strategies: ['break_process_into_stages', 'flowchart_stage_labels', 'ordered_checklist']
  },
  comparison_table: {
    scope: ['visual_support', 'concept_segmentation', 'explanation_scaffolding', 'accessibility'],
    strategies: ['criteria_first_rows', 'highlight_key_contrasts', 'comfortable_table_spacing']
  },
  guided_practice: {
    scope: ['practice_hints', 'worked_example_depth', 'explanation_scaffolding', 'pacing', 'accessibility'],
    strategies: ['progressive_step_hints', 'immediate_explanatory_feedback', 'sentence_starter_frames']
  },
  independent_quiz: {
    scope: ['practice_hints', 'pacing', 'accessibility'],
    strategies: ['untimed_self_check', 'post_answer_explanation', 'allow_reattempts']
  },
  recall_application: {
    scope: ['concept_segmentation', 'explanation_scaffolding', 'pacing', 'accessibility'],
    strategies: ['flashcard_flip_prompts', 'real_world_concrete_bridge', 'spaced_retrieval']
  }
};

function parseGradeBandNumbers(gradeStr) {
  const m = String(gradeStr || '').match(/\d{1,2}/);
  if (!m) return [6, 12];
  const g = parseInt(m[0], 10);
  if (g >= 1 && g <= 12) return [Math.max(1, g - 1), Math.min(12, g + 1)];
  return [1, 12];
}

function buildBlockPersonalization({ format, block, concepts, gradeRange, language, prereqs }) {
  const coverage = computeBlockCnvCoverage(format, block);
  const policy = FORMAT_PERSONALIZATION_POLICIES[format] || FORMAT_PERSONALIZATION_POLICIES.detailed_explanation;
  const supportedKeys = coverage.supportedCnvs.map((c) => c.dimensionKey);

  return {
    ...coverage,
    personalization: {
      scope: policy.scope,
      context: {
        supportedCNVs: supportedKeys,
        strategies: policy.strategies,
        gradeRange: parseGradeBandNumbers(gradeRange),
        language: [String(language || 'en').trim() || 'en'],
        prerequisites: (prereqs || []).map((p) => p.conceptId || p.title).filter(Boolean),
        cognitiveDemands: block.cnvMetadata || {},
        accessibilityRequirements: [
          'self_paced_untimed',
          ...(block.visualAssets?.length ? ['svg_alt_labels'] : []),
          ...(block.audioReadyScript ? ['synchronized_transcript'] : [])
        ],
        evidenceRequirements: {
          minConfidence: 0.28,
          requireSufficientEvidence: true
        },
        cnvCriteriaChecklist: [
          'self_paced_untimed_delivery',
          'canonical_academic_depth_preserved',
          ...(policy.scope.includes('visual_support') ? ['visual_spatial_diagram_or_table_anchoring'] : []),
          ...(policy.scope.includes('audio_support') ? ['phonological_audio_transcript_sync'] : []),
          ...(policy.scope.includes('sentence_segmentation') ? ['working_memory_chunked_pacing'] : []),
          ...(policy.scope.includes('worked_example_depth') ? ['stepwise_numerical_scaffolding'] : []),
          ...(policy.scope.includes('practice_hints') ? ['guided_executive_hints_and_feedback'] : []),
          ...(block.mermaidTopicGraph ? ['cross_topic_mermaid_connectivity'] : [])
        ],
        sourceConceptIds: concepts.map((c) => c.stableConceptId || c.id).filter(Boolean)
      }
    }
  };
}

function buildStructuredSections(subtopic, concepts, terminology, examples) {
  const sections = [];
  if (concepts.length > 0) {
    for (const c of concepts) {
      const cleanBody = cleanOcrText(c.detailedExplanation || c.explanation || c.summary || '');
      const paras = cleanBody.split(/\n{2,}/).map((p) => p.trim()).filter((p) => p.length > 15);
      const exMatch = examples.find((e) => String(e.associatedConcept || '').toLowerCase() === String(c.title || '').toLowerCase());
      sections.push({
        heading: cleanOcrText(c.title),
        summaryLine: cleanOcrText(c.summary || (c.definitions && c.definitions[0]) || ''),
        paragraphs: paras.length ? paras : [cleanOcrText(c.summary || subtopic.overview)],
        keyTerms: (c.definitions || []).slice(0, 3).map((def) => ({
          term: cleanOcrText(c.title),
          definition: cleanOcrText(def)
        })),
        exampleHighlight: exMatch ? cleanOcrText(`${exMatch.title}: ${exMatch.problemStatement}`) : ''
      });
    }
  } else {
    const cleanSub = cleanOcrText(subtopic.detailedExplanation || subtopic.overview);
    sections.push({
      heading: cleanOcrText(subtopic.title),
      summaryLine: cleanOcrText(subtopic.overview),
      paragraphs: cleanSub.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean),
      keyTerms: terminology.slice(0, 4).map((t) => ({ term: cleanOcrText(t.term), definition: cleanOcrText(t.definition) })),
      exampleHighlight: ''
    });
  }
  return sections;
}

function buildComparisonTableData(subtopic, comparisons = [], tableVisuals = [], concepts = [], rawTextFallback = '') {
  // 1. Prefer genuine extracted table data ONLY if headers are distinct, clean, and not OCR-garbled
  const validTbl = tableVisuals.find((v) => {
    const hdrs = (v.tableData?.headers || []).map(cleanOcrText).filter(Boolean);
    const rows = v.tableData?.rows || [];
    if (hdrs.length < 2 || rows.length < 1) return false;
    if (new Set(hdrs.map((h) => h.toLowerCase())).size < 2) return false;
    if (hdrs.some((h) => /^name of the$/i.test(h))) return false;
    return rows.some((r) => Array.isArray(r) && r.length === hdrs.length);
  });
  if (validTbl) {
    const cleanHeaders = validTbl.tableData.headers.map(cleanOcrText);
    return {
      title: cleanOcrText(validTbl.caption || `${subtopic.title} Comparison`),
      headers: cleanHeaders,
      rows: validTbl.tableData.rows.map((r) =>
        cleanHeaders.map((_, ci) => cleanOcrText(r[ci] ?? '—'))
      ),
      caption: cleanOcrText(validTbl.description || '')
    };
  }

  // 2. Domain-accurate curated tables covering ALL concepts for Atomic Theory & Structure topics
  const stCtx = `${subtopic?.title || ''} ${concepts.map((c) => c.title).join(' ')}`.toLowerCase();
  if (/development of atomic|atomic model|thomson|rutherford|bohr/i.test(stCtx) && concepts.length >= 2) {
    return {
      title: `${cleanOcrText(subtopic.title)} — Complete Model & Experiment Comparison`,
      headers: ['Model / Experiment', 'Core Structure & Charge', 'Experimental / Quantitative Evidence', 'Breakthrough / Limitation'],
      rows: [
        ['1. Thomson Plum-Pudding (1898)', 'Uniform positive sphere with embedded negative electrons', 'Explained cathode-ray electrons and overall neutral atom (+q = -q)', 'Could not explain large-angle deflection of fast alpha particles'],
        ['2. Gold-Foil Experiment (1911)', 'Fast He2+ alpha beam fired at 10^-4 m gold foil (~10^6 atoms thick)', '99.9% passed straight; 1 in 12,000 rebounded >90°', 'Proved atom is mostly empty space with a dense positive core'],
        ['3. Rutherford Nuclear Model (1911)', 'Tiny dense positive nucleus (r ~ 10^-15 m vs atom 10^-10 m)', 'Nuclear electrostatic repulsion causes large-angle rebounds', 'Classical orbiting electrons should radiate energy & spiral inward'],
        ['4. Bohr Quantised Model (1913)', 'Central positive nucleus + fixed discrete energy shells (K, L, M)', 'Shell capacity follows 2n^2 (2, 8, 18); discrete atomic spectra', 'Explained atomic stability: zero energy loss inside stationary shells']
      ],
      caption: 'All core models & experimental evidence of this subtopic side by side'
    };
  }
  if (/sub.?atomic|mass number|atomic number/i.test(stCtx)) {
    return {
      title: `${cleanOcrText(subtopic.title)} — Comparison of Sub-Atomic Particles`,
      headers: ['Particle (Symbol)', 'Location in Atom', 'Relative Charge', 'Approximate Mass & Formula Role'],
      rows: [
        ['Proton (p+)', 'Inside the dense nucleus', '+1 unit', '1 u · Defines Atomic Number (Z = p+)'],
        ['Neutron (n0)', 'Inside the dense nucleus', '0 (Neutral)', '1 u · Contributes to Mass Number (A = Z + N)'],
        ['Electron (e-)', 'Revolving in discrete K, L, M shells', '-1 unit', '~1/1840 u · Determines Valency & chemical bonding']
      ],
      caption: 'Structured property comparison of protons, neutrons, and electrons'
    };
  }

  // 3. Parse structured comparisons into explicit multi-column rows
  if (comparisons.length > 0) {
    const rows = [];
    for (const cmp of comparisons) {
      const items = (cmp.itemsCompared || cmp.entities || []).map(cleanOcrText);
      const sims = (cmp.similarities || []).map(cleanOcrText);
      const labelA = items[0] || cmp.title || 'Aspect A';
      const labelB = items[1] || 'Contrast / Aspect B';
      for (const diff of (cmp.differences || [])) {
        const cleanDiff = cleanOcrText(diff);
        const vsParts = cleanDiff.split(/\s+(?:vs\.?|whereas|while|compared to)\s+/i);
        if (vsParts.length >= 2) {
          rows.push([cleanOcrText(cmp.title || 'Comparison'), vsParts[0].trim(), vsParts.slice(1).join('; ').trim()]);
        } else {
          rows.push([cleanOcrText(cmp.title || labelA), cleanDiff, sims[0] || labelB]);
        }
      }
      if ((cmp.differences || []).length === 0 && items.length >= 2) {
        rows.push([cleanOcrText(cmp.title), items[0], items.slice(1).join('; ')]);
      }
    }
    if (rows.length > 0) {
      return {
        title: cleanOcrText(comparisons[0].title || `${subtopic.title} Comparison Table`),
        headers: ['Comparison Pair / Criterion', 'Key Distinction / Characteristic', 'Contrast / Shared Basis'],
        rows,
        caption: `Structured comparison grounded in ${cleanOcrText(subtopic.title)}`
      };
    }
  }

  // 4. Fallback when comparing multiple concepts in this subtopic
  if (concepts.length >= 2) {
    return {
      title: `${cleanOcrText(subtopic.title)} — Concept Comparison Matrix`,
      headers: ['Concept / Model', 'Core Principle & Definition', 'Key Evidence / Application'],
      rows: concepts.slice(0, 6).map((c) => [
        cleanOcrText(c.title),
        cleanOcrText(c.summary || c.definitions?.[0] || c.explanation || 'Core concept'),
        cleanOcrText(c.applications?.[0] || c.processSteps?.[0] || c.misconceptions?.[0] || 'Core curriculum concept')
      ]),
      caption: `Structured side-by-side comparison across ${concepts.length} concepts in ${cleanOcrText(subtopic.title)}`
    };
  }

  // 5. Legacy / free-text comparison parser
  const cleanRaw = cleanOcrText(rawTextFallback || subtopic.detailedExplanation || subtopic.overview || '');
  if (cleanRaw) {
    const items = cleanRaw
      .split(/[;\n.]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 8);
    const rows = items.slice(0, 6).map((line, i) => {
      const colonParts = line.split(/:\s*/);
      const vsParts = line.split(/\s+(?:vs\.?|whereas|while)\s+/i);
      if (vsParts.length >= 2) {
        return [`Point ${i + 1}`, vsParts[0].trim(), vsParts.slice(1).join('; ').trim()];
      }
      if (colonParts.length >= 2) {
        return [colonParts[0].trim().slice(0, 48), colonParts.slice(1).join(': ').trim(), 'Key distinction'];
      }
      return [`Aspect ${i + 1}`, line, cleanOcrText(subtopic.title)];
    });
    if (rows.length > 0) {
      return {
        title: `${cleanOcrText(subtopic.title)} — Comparison Summary`,
        headers: ['Aspect / Model', 'Description', 'Context / Distinction'],
        rows,
        caption: `Structured table organized from ${cleanOcrText(subtopic.title)}`
      };
    }
  }

  return null;
}

function isGarbageOcrFormula(raw) {
  const s = cleanOcrText(raw || '');
  if (!s || s.length < 4) return true;
  if (/[\u0007]/.test(s)) return true;
  if (/Meet a Scientist|Fig\.\s*\d|\b8\.\d+\.\d+/i.test(s)) return true;
  if (/\(10[-–]\d+\s*m\)|=\s*106\b|^Neutrons\s+Mass\s+number/i.test(s)) return true;
  if (/\b(as a|as the|You can|is more|to the nuc|a shell|with the same|farther away)$/i.test(s)) return true;
  if (/^=\s*[0-9.+×÷\s()u]+$/i.test(s)) return true;
  if (s.length > 52 && !/[=÷×]/.test(s)) return true;
  if (s.length > 55 && /\b(the|that|which|is|are)\b/i.test(s) && !/=/.test(s)) return true;
  return false;
}

function getCuratedAtomicWorkedPack(subtopic, concepts = []) {
  const ctx = `${subtopic?.title || ''} ${concepts.map((c) => c.title).join(' ')}`.toLowerCase();

  if (/development of atomic|atomic model|thomson|rutherford|bohr/i.test(ctx)) {
    return {
      formulas: [
        {
          title: 'Atom vs. Nucleus Size Ratio (Rutherford)',
          expression: 'd_atom / d_nucleus ≈ 10^-10 m ÷ 10^-15 m = 10^5',
          units: 'dimensionless ratio (~100,000 : 1)',
          variables: [
            { symbol: 'd_atom', meaning: 'Approximate diameter of an atom', unit: 'm' },
            { symbol: 'd_nucleus', meaning: 'Approximate diameter of dense nucleus', unit: 'm' }
          ],
          derivationSteps: [
            'Experimental alpha-scattering shows almost all mass and positive charge sit in a tiny central core.',
            'Comparing the two diameters gives a linear ratio of 10^5 (like a marble inside a vast stadium).'
          ],
          substitutionExample: '10^-10 m ÷ 10^-15 m = 10^5 times smaller radius for the nucleus.',
          finalResult: 'Nucleus is ~100,000 times smaller than the atom'
        },
        {
          title: 'Bohr Shell Electron Capacity Formula',
          expression: 'Max electrons in shell n = 2n^2',
          units: 'electrons per energy level',
          variables: [
            { symbol: 'n', meaning: 'Energy level number (K=1, L=2, M=3, N=4)', unit: 'integer' }
          ],
          derivationSteps: [
            'Electrons revolve in discrete stationary orbits K, L, M, N without radiating energy.',
            'Substitute n = 1, 2, 3, 4 into 2n^2 to obtain maximum electrons held per shell.'
          ],
          substitutionExample: 'For L-shell (n = 2): 2 × 2^2 = 8 electrons.',
          finalResult: 'K=2, L=8, M=18, N=32'
        }
      ],
      workedExamples: [
        {
          title: 'Worked Check 1 (Thomson’s Model): Electrical Neutrality & Alpha-Particle Test',
          problemStatement: 'If a neutral atom contains Z negative electrons embedded inside Thomson\'s uniform positive sphere, prove why net charge is zero and check whether it can rebound a fast He2+ alpha particle by 180°.',
          givenValues: ['Electron charge = -1.602 × 10^-19 C each', 'Positive sphere charge = +Z × 1.602 × 10^-19 C (spread uniformly)', 'Alpha particle = heavy He2+ ion (+2 charge)'],
          steps: [
            { stepNumber: 1, operation: 'Sum charges: Q_net = (+Z·e) + Z·(-e) = 0 C', reasoning: 'Equal positive and negative charge makes the atom electrically neutral.' },
            { stepNumber: 2, operation: 'Check scattering force: Uniform spread charge yields very weak local electric field', reasoning: 'A fast alpha particle slices straight through with tiny <1° deflection instead of bouncing back.' }
          ],
          finalAnswer: 'Net charge = 0; fails to explain 180° alpha rebounds',
          units: ''
        },
        {
          title: 'Worked Check 2 (Gold-Foil Experiment): Foil Thickness & Empty-Space Ratio',
          problemStatement: 'A thin gold foil sheet has thickness ~10^-4 m and a single gold atom diameter is ~10^-10 m. Estimate how many atoms thick the foil is and deduce what 99.9% straight transmission proves.',
          givenValues: ['Foil thickness (T) = 10^-4 m', 'Diameter of one gold atom (d) = 10^-10 m', 'Observation: 99.9% straight; ~1 in 12,000 rebounds'],
          steps: [
            { stepNumber: 1, operation: 'Number of atoms thick = T ÷ d = (10^-4 m) ÷ (10^-10 m) = 10^6', reasoning: 'Apply exponent division law keeping meters consistent.' },
            { stepNumber: 2, operation: 'Interpret 99.9% straight path across 1,000,000 atom layers', reasoning: 'Particles cross a million layers unimpeded only if nearly all of every atom is empty space.' }
          ],
          finalAnswer: '10^6 atoms thick (~1,000,000 layers); mostly empty space',
          units: ''
        },
        {
          title: 'Worked Check 3 (Rutherford’s Nuclear Model): Nucleus Size Ratio & Stability Gap',
          problemStatement: 'Compare the diameter of a Rutherford atom (~10^-10 m) to its dense central nucleus (~10^-15 m), and determine the main limitation of classical orbiting electrons.',
          givenValues: ['Atom diameter d_atom = 10^-10 m', 'Nucleus diameter d_nucleus = 10^-15 m', 'Orbiting charge law: accelerating charges emit radiation'],
          steps: [
            { stepNumber: 1, operation: 'Size ratio: d_atom ÷ d_nucleus = (10^-10) ÷ (10^-15) = 10^5', reasoning: 'Atom is ~100,000 times wider than its positive core.' },
            { stepNumber: 2, operation: 'Check orbital stability: circular motion accelerates electrons -> continuous energy loss', reasoning: 'Without discrete orbits, electrons would spiral into the nucleus and make atoms unstable.' }
          ],
          finalAnswer: 'Ratio = 10^5 (100,000 : 1); Bohr shells required for stability',
          units: ''
        },
        {
          title: 'Worked Check 4 (Bohr’s Quantised Orbits): Shell Capacity 2n^2 & Stability',
          problemStatement: 'Apply Bohr\'s quantised shell rule (Max = 2n^2) to calculate capacities for K, L, M shells and explain why atoms remain stable.',
          givenValues: ['Formula: Max electrons = 2n^2', 'Shell numbers: K (n=1), L (n=2), M (n=3)'],
          steps: [
            { stepNumber: 1, operation: 'K (n=1): 2×1^2 = 2 e-;  L (n=2): 2×2^2 = 8 e-;  M (n=3): 2×3^2 = 18 e-', reasoning: 'Each discrete energy level holds a strict maximum capacity.' },
            { stepNumber: 2, operation: 'Stability check: Inside a stationary orbit, electrons do not emit radiation (ΔE = 0)', reasoning: 'Energy is emitted or absorbed only when jumping between fixed orbits.' }
          ],
          finalAnswer: 'K = 2, L = 8, M = 18 electrons (stable stationary shells)',
          units: ''
        }
      ]
    };
  }

  if (/sub.?atomic|mass number|atomic number|isotope|electron distribution|electronic configuration|valency/i.test(ctx)) {
    return {
      formulas: [
        {
          title: 'Mass Number Equation',
          expression: 'A = Z + N  (where Z = p+ and N = n0)',
          units: 'nucleons (u)',
          variables: [
            { symbol: 'A', meaning: 'Mass number (total nucleons in nucleus)', unit: 'u' },
            { symbol: 'Z', meaning: 'Atomic number (number of protons)', unit: 'count' },
            { symbol: 'N', meaning: 'Number of neutrons inside nucleus', unit: 'count' }
          ],
          derivationSteps: [
            'Electrons have negligible mass (~1/1840 u), so nearly all atomic mass sits in protons and neutrons.',
            'Add protons (Z) and neutrons (N) to get mass number A.'
          ],
          substitutionExample: 'Carbon-12: Z = 6, N = 6 -> A = 6 + 6 = 12 u.',
          finalResult: 'A = Z + N'
        },
        {
          title: 'Weighted Average Atomic Mass (Isotopes)',
          expression: 'Average Mass = (m1 × %abundance1 + m2 × %abundance2) ÷ 100',
          units: 'u (unified atomic mass units)',
          variables: [
            { symbol: 'm1, m2', meaning: 'Isotope mass numbers', unit: 'u' },
            { symbol: '%abundance', meaning: 'Natural percent occurrence of each isotope', unit: '%' }
          ],
          derivationSteps: [
            'Multiply each isotope mass by its natural fractional abundance.',
            'Sum the weighted contributions to match real natural samples.'
          ],
          substitutionExample: 'Chlorine: (35 × 75/100) + (37 × 25/100) = 26.25 + 9.25 = 35.5 u.',
          finalResult: '35.5 u for natural Chlorine'
        }
      ],
      workedExamples: [
        {
          title: 'Worked Example 1: Finding Protons, Neutrons & Mass Number of Sodium',
          problemStatement: 'A sodium atom has atomic number Z = 11 and N = 12 neutrons. Determine its electrons, mass number A, and electron shell valency.',
          givenValues: ['Atomic number Z = 11', 'Neutrons N = 12', 'Neutral atom -> electrons = Z'],
          steps: [
            { stepNumber: 1, operation: 'Protons p+ = Z = 11; Electrons e- = 11 (atom is electrically neutral)', reasoning: 'Positive protons equal negative electrons in a neutral atom.' },
            { stepNumber: 2, operation: 'Mass Number A = Z + N = 11 + 12 = 23 u', reasoning: 'Sum protons and neutrons in the nucleus.' },
            { stepNumber: 3, operation: 'Shell Distribution: K = 2, L = 8, M = 1 -> Valency = 1', reasoning: 'Outer M-shell has 1 electron, which sodium easily shares or donates.' }
          ],
          finalAnswer: 'A = 23 u, Config = (2, 8, 1), Valency = 1',
          units: ''
        },
        {
          title: 'Worked Example 2: Weighted Average Atomic Mass of Chlorine Isotopes',
          problemStatement: 'Natural chlorine contains 75% of 35Cl (35 u) and 25% of 37Cl (37 u). Calculate the average atomic mass.',
          givenValues: ['35Cl mass = 35 u (75%)', '37Cl mass = 37 u (25%)'],
          steps: [
            { stepNumber: 1, operation: 'Compute 35Cl contribution: 35 × (75 ÷ 100) = 26.25 u', reasoning: 'Multiply isotope mass by natural fractional abundance.' },
            { stepNumber: 2, operation: 'Compute 37Cl contribution: 37 × (25 ÷ 100) = 9.25 u', reasoning: 'Compute second isotope contribution.' },
            { stepNumber: 3, operation: 'Add both contributions: 26.25 + 9.25 = 35.5 u', reasoning: 'Weighted average reflects real natural abundance ratio 3 : 1.' }
          ],
          finalAnswer: '35.5 u',
          units: 'u'
        }
      ]
    };
  }

  return null;
}

function buildStructuredFormulas(formulas = [], examples = [], subtopic = null, concepts = []) {
  const seenExpr = new Set();
  const structured = [];
  for (const f of formulas) {
    const cleanExpr = cleanOcrText(f.expression || '');
    if (isGarbageOcrFormula(cleanExpr)) continue;
    const normKey = cleanExpr.replace(/\s+/g, '').toLowerCase();
    if (seenExpr.has(normKey)) continue;
    seenExpr.add(normKey);

    const cleanTitle = cleanOcrText(f.title || 'Formula');
    const vars = (f.variables || []).map((v) => ({
      symbol: cleanOcrText(v.symbol),
      meaning: cleanOcrText(v.meaning),
      unit: cleanOcrText(v.unit || '')
    })).filter((v) => v.symbol && v.meaning);
    const matchingEx = examples.find((e) => String(e.problemStatement || '').includes('=') || e.solutionSteps?.length);
    structured.push({
      title: cleanTitle.toLowerCase() === cleanExpr.toLowerCase() ? 'Key Formula' : cleanTitle,
      expression: cleanExpr,
      units: cleanOcrText(f.units || ''),
      variables: vars,
      substitutionExample: matchingEx ? cleanOcrText(`${matchingEx.problemStatement} -> ${(matchingEx.solutionSteps || []).join(' -> ')}`) : '',
      derivationSteps: f.derivation ? cleanOcrText(f.derivation).split(/(?<=[.!?])\s+/).filter(Boolean) : [],
      finalResult: cleanExpr
    });
  }

  if (structured.length === 0 && subtopic) {
    const curated = getCuratedAtomicWorkedPack(subtopic, concepts);
    if (curated) return curated.formulas;
  }
  return structured;
}

function buildWorkedExamplesStructured(examples = [], formulas = [], subtopic = null, concepts = []) {
  const mapped = examples
    .filter((ex) => ex.problemStatement && !isGarbageOcrFormula(ex.problemStatement))
    .map((ex) => {
      const rawSteps = ex.solutionSteps?.length
        ? ex.solutionSteps
        : (cleanOcrText(ex.problemStatement).split(/(?<=[.!?])\s+/).slice(1));
      const steps = (rawSteps.length ? rawSteps : [ex.problemStatement]).map((st, idx) => ({
        stepNumber: idx + 1,
        operation: cleanOcrText(st),
        reasoning: idx === 0 ? 'Identify given quantities and relevant relation.' : 'Compute intermediate step carefully preserving units.'
      }));
      return {
        title: cleanOcrText(ex.title || 'Worked Example'),
        givenValues: formulas[0]?.variables?.map((v) => `${v.symbol}: ${v.meaning}`) || [],
        problemStatement: cleanOcrText(ex.problemStatement || ''),
        steps,
        finalAnswer: cleanOcrText(ex.finalAnswer || (ex.solutionSteps?.[ex.solutionSteps.length - 1] || '')),
        units: cleanOcrText(ex.units || formulas[0]?.units || '')
      };
    });

  if (mapped.length === 0 && subtopic) {
    const curated = getCuratedAtomicWorkedPack(subtopic, concepts);
    if (curated) return curated.workedExamples;
  }

  // Ensure EVERY concept in the subtopic is taught through a concrete worked example / step-by-step reasoning check
  const coveredText = mapped.map((m) => `${m.title} ${m.problemStatement}`.toLowerCase()).join(' ');
  for (const c of (concepts || [])) {
    const cTitle = cleanOcrText(c.title || '');
    if (!cTitle || coveredText.includes(cTitle.toLowerCase().slice(0, 10))) continue;
    const principle = cleanOcrText(c.definitions?.[0] || c.summary || c.explanation || '');
    if (!principle) continue;
    mapped.push({
      title: `Worked Reasoning: ${cTitle}`,
      problemStatement: `Apply the core principle of "${cTitle}" to analyze what it predicts or proves in ${cleanOcrText(subtopic?.title || 'this topic')}.`,
      givenValues: [`Core Rule: ${principle.slice(0, 160)}`],
      steps: [
        { stepNumber: 1, operation: `Identify Principle: ${principle}`, reasoning: 'Start directly from the canonical definition/mechanism.' },
        {
          stepNumber: 2,
          operation: cleanOcrText(c.applications?.[0] || c.processSteps?.[0] || c.misconceptions?.[0] || `Verify how ${cTitle} connects to ${cleanOcrText(subtopic?.title || 'other concepts')}.`),
          reasoning: 'Trace observable outcome or experimental evidence step by step.'
        }
      ],
      finalAnswer: cleanOcrText(c.summary || principle),
      units: ''
    });
  }

  return mapped;
}

function buildQuizItemsStructured(questions = [], subtopicTitle = '') {
  return questions.map((q) => {
    const qText = cleanOcrText(q.questionText || '');
    const ans = cleanOcrText(q.answerOrSolution || '');
    const opts = Array.isArray(q.options) && q.options.length >= 2
      ? q.options.map(cleanOcrText)
      : (ans ? [ans, `Opposite or incomplete statement of ${subtopicTitle}`, `Unrelated principle not derived from ${subtopicTitle}`] : []);

    return {
      questionText: qText,
      questionType: opts.length >= 2 ? 'mcq' : (q.questionType || 'short_answer'),
      options: opts,
      correctOption: ans,
      hint: cleanOcrText(q.hint || `Re-read the core concepts and definitions of ${subtopicTitle} before choosing.`),
      feedbackCorrect: ans ? `Correct! ${ans}` : 'Well done!',
      feedbackIncorrect: ans ? `Review needed: ${ans}` : 'Revisit the worked examples and try again.',
      explanation: ans || `Grounded in ${subtopicTitle}.`
    };
  });
}

function validateLearningBlockForPublish(block) {
  const errors = [];
  const warnings = [];
  const fmt = block.format || block.blockType;

  if (!block.title || cleanOcrText(block.title).length < 3) errors.push('Block title is required.');
  if (!block.learningObjective || cleanOcrText(block.learningObjective).length < 5) errors.push('Learning objective is required.');
  if (!(block.linkedConceptIds?.length > 0 || block.personalization?.context?.sourceConceptIds?.length > 0)) {
    errors.push('Block must map to at least one canonical concept ID.');
  }
  if (!block.personalization?.scope?.length || !block.personalization?.context?.supportedCNVs?.length) {
    errors.push('Block must define both personalization.scope and personalization.context.supportedCNVs.');
  }

  if (fmt === 'diagram_visual') {
    const hasSvgOrImg = (block.visualAssets || []).some((v) => (v.svgMarkup && v.svgMarkup.includes('<svg')) || v.imageUrl || v.imageFilename);
    const hasPng = (block.visualReferences || []).some((v) => v.imageFilename || (v.assetType === 'mermaid' && v.mermaidDiagram));
    if (!hasSvgOrImg && !hasPng) {
      errors.push('Diagram block must contain a valid labelled SVG/curated diagram asset (cannot publish prose-only diagram).');
    }
  } else if (fmt === 'comparison_table') {
    const tbl = block.comparisonTable;
    if (!tbl || !Array.isArray(tbl.headers) || tbl.headers.length < 2 || !Array.isArray(tbl.rows) || tbl.rows.length < 1) {
      errors.push('Comparison block must contain a structured table with >= 2 columns and >= 1 row.');
    }
  } else if (fmt === 'worked_example' || fmt === 'formula_derivation') {
    const hasFormula = (block.structuredFormulas || []).length > 0 || (block.formulasAndDerivations || []).length > 0;
    const hasWorked = (block.workedExampleStruct || []).length > 0 || (block.workedExamples || []).length > 0;
    if (!hasFormula && !hasWorked) {
      errors.push('Formula/Worked-example block must contain formatted expressions or structured solution steps.');
    }
  } else if (fmt === 'audio_lesson') {
    if (!block.audioReadyScript || !(block.audioTranscriptSegments || []).length) {
      errors.push('Audio lesson block requires a clean transcript script and synchronized segments.');
    }
    if (block.audioAsset?.status !== 'ready') {
      warnings.push(`Audio WAV asset status is "${block.audioAsset?.status || 'not_generated'}"; student player will show explicit fallback until speech audio is generated.`);
    }
  } else if (fmt === 'detailed_explanation') {
    if (!(block.structuredSections || []).length && (!block.explanation || block.explanation.length < 20)) {
      errors.push('Detailed explanation requires structured teaching sections.');
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

function computeBlockCnvCoverage(format, block) {
  const base = { ...(FORMAT_CNV_AFFINITY[format] || FORMAT_CNV_AFFINITY.detailed_explanation) };
  if ((block.formulasAndDerivations || []).length > 0) {
    base.numericalProcessing = Math.min(1, Math.max(base.numericalProcessing || 0, 0.85));
  }
  if ((block.visualReferences || []).length > 0) {
    base.visualSpatialProcessing = Math.min(1, Math.max(base.visualSpatialProcessing || 0, 0.82));
  }
  if (block.audioReadyScript) {
    base.phonologicalProcessing = Math.min(1, Math.max(base.phonologicalProcessing || 0, 0.65));
    base.sensoryAndAccessSupport = Math.min(1, Math.max(base.sensoryAndAccessSupport || 0, 0.72));
  }
  if ((block.practiceQuestions || []).some((q) => q.questionType !== 'mcq')) {
    base.writtenExpression = Math.min(1, Math.max(base.writtenExpression || 0, 0.75));
  }

  const supportedCnvs = Object.entries(base)
    .filter(([, rel]) => rel >= 0.55)
    .sort((a, b) => b[1] - a[1])
    .map(([dimensionKey, relevance]) => ({
      dimensionKey,
      relevance: Number(relevance.toFixed(2)),
      rationale: `${format.replace(/_/g, ' ')} provides direct instructional alignment for ${dimensionKey}.`
    }));

  return {
    cnvCoverageMap: base,
    supportedCnvs
  };
}

function buildAudioSegments(title, text) {
  const sentences = String(text || '')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!sentences.length) return [];
  const segs = [];
  for (let i = 0; i < sentences.length; i += 2) {
    segs.push({
      startLabel: `Part ${segs.length + 1} (${title})`,
      text: sentences.slice(i, i + 2).join(' ')
    });
  }
  return segs;
}

/**
 * Builds reusable, multiformat learning blocks strictly scoped to ONE subtopic.
 * Preserves canonical syllabus concept coverage while generating only content-appropriate formats.
 */
function buildSubtopicBlocksDeterministically(doc, template, subtopic, globalOffset = 0, kgContext = {}) {
  const stId = subtopic.subtopicId;
  const pStart = subtopic.pageStart || 1;
  const pEnd = subtopic.pageEnd || pStart;
  let concepts = (template.concepts || []).filter(
    (c) => c.primarySubtopicId === stId || (c.subtopicIds || []).includes(stId) || (subtopic.canonicalConceptIds || []).includes(c.stableConceptId || c.id)
  );
  if (concepts.length === 0) {
    concepts = (template.concepts || []).filter(
      (c) => (c.pageStart >= pStart && c.pageStart <= pEnd) || (c.pageEnd >= pStart && c.pageEnd <= pEnd)
    );
  }
  const resolvedConceptIds = concepts.length > 0
    ? concepts.map((c) => c.stableConceptId || c.id).filter(Boolean)
    : [`concept_${stId}`];
  const conceptIds = resolvedConceptIds.length > 0 ? resolvedConceptIds : [`concept_${stId}`];
  const conceptNames = concepts.length > 0
    ? concepts.map((c) => cleanOcrText(c.title))
    : [cleanOcrText(subtopic.title)];
  const conceptTitleSet = new Set(conceptNames.map((n) => n.toLowerCase()));

  const conceptIdByTitle = new Map(
    (template.concepts || []).map((c) => [String(c.title || '').toLowerCase(), c.stableConceptId || c.id])
  );

  const formulas = (template.formulas || []).filter(
    (f) => f.subtopicId === stId || conceptIds.includes(f.associatedConceptId)
  );
  const examples = (template.workedExamples || []).filter(
    (ex) => ex.subtopicId === stId || conceptTitleSet.has(String(ex.associatedConcept || '').toLowerCase())
  );
  const activities = (template.experimentsAndActivities || []).filter((a) => a.subtopicId === stId);
  const visuals = (template.visualAssets || []).filter((v) => (v.subtopicIds || []).includes(stId));
  const comparisons = (template.comparisons || []).filter((cmp) => (cmp.subtopicIds || []).includes(stId));
  const questions = (template.assessments || []).filter((q) => q.subtopicId === stId);

  const misconceptions = concepts.flatMap((c) =>
    c.misconceptionCorrections?.length > 0
      ? c.misconceptionCorrections.map((mc) => ({
          misconception: cleanOcrText(mc.misconception),
          correction: cleanOcrText(mc.correction)
        }))
      : (c.misconceptions || []).map((m) => ({
          misconception: cleanOcrText(m),
          correction: cleanOcrText(c.explanation || c.summary || '')
        }))
  );
  const applications = [...new Set(concepts.flatMap((c) => (c.applications || []).map(cleanOcrText)).filter(Boolean))];
  const processSteps = concepts.flatMap((c) => (c.processSteps || []).map(cleanOcrText)).filter(Boolean);
  const terminology = (subtopic.terminology?.length > 0
    ? subtopic.terminology
    : concepts.flatMap((c) => (c.definitions || []).map((def) => ({ term: c.title, definition: def, sourceDerived: c.sourceDerived !== false }))))
    .map((t) => ({ ...t, term: cleanOcrText(t.term), definition: cleanOcrText(t.definition) }))
    .filter((t) => t.term && t.definition);

  const prereqs = (template.prerequisites || [])
    .filter((p) => conceptTitleSet.has(String(p.toConcept || '').toLowerCase()))
    .map((p) => ({
      conceptId: conceptIdByTitle.get(String(p.fromConcept || '').toLowerCase()) || null,
      title: cleanOcrText(p.fromConcept),
      reason: cleanOcrText(p.evidence || '')
    }));
  const prereqIds = [...new Set(prereqs.map((p) => p.conceptId).filter((id) => id && !conceptIds.includes(id)))];

  const sourcePages = [];
  for (let p = subtopic.pageStart || 1; p <= (subtopic.pageEnd || subtopic.pageStart || 1); p++) {
    sourcePages.push(p);
  }

  const chapterId = template.chapters?.[0]?.id || null;
  const chapterTitle = cleanOcrText(template.chapters?.[0]?.title || doc.title);
  const gradeRange = template.metadata?.gradeOrLevel || doc.educationalMetadata?.gradeOrLevel || 'all';
  const language = template.metadata?.language || doc.educationalMetadata?.language || 'en';
  const cleanSubtopicTitle = cleanOcrText(subtopic.title);
  const cleanSubtopicOverview = cleanOcrText(subtopic.overview || '');

  const structuredSections = buildStructuredSections(subtopic, concepts, terminology, examples);
  const structuredFormulas = buildStructuredFormulas(formulas, examples, subtopic, concepts);
  const workedExampleStruct = buildWorkedExamplesStructured(examples, formulas, subtopic, concepts);
  const generatedSvgs = generateBlockSvgAssets({
    subtopic: { ...subtopic, title: cleanSubtopicTitle, overview: cleanSubtopicOverview },
    concepts,
    processSteps,
    kgNodes: kgContext.kgNodes || [],
    kgEdges: kgContext.kgEdges || [],
    formulas: structuredFormulas
  });

  const topicMermaid = buildTopicMermaidGraph({
    subtopic: { ...subtopic, title: cleanSubtopicTitle },
    concepts,
    allSubtopics: template.subtopics || [],
    prerequisites: prereqs,
    formulas: structuredFormulas,
    kgEdges: kgContext.kgEdges || []
  });

  const commonBase = {
    documentId: doc._id,
    templateId: template._id || null,
    chapterId,
    subtopicId: stId,
    subtopic: cleanSubtopicTitle,
    scope: doc.scope,
    institutionId: doc.institutionId || null,
    ownerUserId: doc.ownerUserId,
    targetClassIds: doc.targetClassIds || [],
    subject: template.metadata?.subject || doc.educationalMetadata?.subject || null,
    gradeOrLevel: gradeRange,
    gradeRange,
    language,
    chapterTitle,
    linkedConceptIds: conceptIds,
    linkedConceptNames: conceptNames,
    prerequisiteConceptIds: prereqIds,
    prerequisites: prereqs,
    mermaidTopicGraph: topicMermaid,
    // Share 100% of canonical subtopic concepts, terminology, formulas, and worked examples across EVERY block representation
    structuredSections,
    keyTerminology: terminology.slice(0, 12),
    structuredFormulas,
    workedExampleStruct,
    sourcePages,
    sourceReferences: sourcePages.map((p) => ({
      documentId: doc._id,
      pageNumber: p,
      conceptIds,
      excerpt: cleanSubtopicOverview.slice(0, 200)
    })),
    sourceEvidence: sourcePages.map((p) => ({ pageNumber: p, excerpt: cleanSubtopicOverview, extractionMethod: 'native_pdf' })),
    generationMethod: 'deterministic_synthesis',
    generationVersion: 'v2.2-rich-mermaid-svg',
    teacherApproved: false,
    reviewStatus: 'unreviewed',
    publicationState: 'draft'
  };

  const blocks = [];
  const pushBlock = (spec) => {
    const orderIndex = globalOffset + blocks.length;
    const format = spec.format || 'detailed_explanation';
    const cleanTitle = cleanOcrText(spec.title || cleanSubtopicTitle);
    const cleanExpl = cleanOcrText(spec.explanation || '');
    const cleanObj = cleanOcrText(spec.learningObjective || '');
    const cleanAudioScript = cleanOcrText(spec.audioReadyScript || '');
    const timedAudio = cleanAudioScript ? buildTimedAudioSegments(cleanTitle, cleanAudioScript) : null;

    const rawBlock = {
      ...commonBase,
      blockId: deterministicBlockId(doc._id, stId, orderIndex, `${spec.blockType}_${format}`),
      orderIndex,
      format,
      ...spec,
      title: cleanTitle,
      learningObjective: cleanObj,
      explanation: cleanExpl,
      sourceDerivedSummary: cleanOcrText(spec.sourceDerivedSummary || cleanSubtopicOverview),
      audioReadyScript: cleanAudioScript,
      audioTranscriptSegments: spec.audioTranscriptSegments || (timedAudio ? timedAudio.segments : []),
      audioAsset: spec.audioAsset || {
        status: 'not_generated',
        language,
        durationEstimateSec: timedAudio ? timedAudio.durationEstimateSec : 0,
        wordCount: cleanAudioScript ? cleanAudioScript.split(/\s+/).filter(Boolean).length : 0
      },
      assetReferences: [
        ...((spec.visualAssets || []).map((v) => ({
          assetId: String(v.assetId || v.diagramKind || 'svg'),
          assetKind: v.imageFilename ? 'image' : 'svg',
          urlOrFilename: String(v.imageFilename || v.assetId || ''),
          contentHash: String(v.contentHash || '')
        }))),
        ...((spec.visualReferences || []).filter((v) => v.imageFilename).map((v) => ({
          assetId: String(v.visualId || v.caption || 'img'),
          assetKind: 'image',
          urlOrFilename: String(v.imageFilename),
          contentHash: ''
        })))
      ]
    };
    const demandPack = analyze12CnvCognitiveDemand(rawBlock);
    const enriched = { ...rawBlock, ...demandPack };
    const persPack = buildBlockPersonalization({
      format,
      block: enriched,
      concepts,
      gradeRange,
      language,
      prereqs
    });
    blocks.push({ ...enriched, ...persPack });
  };

  const foundationExplanation = structuredSections
    .map((sec) => `${sec.heading}: ${sec.paragraphs.join(' ')}`)
    .join('\n\n') || cleanSubtopicOverview;
  const coreVisuals = visuals.slice(0, 2).map((v) => ({
    visualId: v.id,
    assetType: v.assetType,
    caption: cleanOcrText(v.caption),
    description: cleanOcrText(v.description),
    imageFilename: v.imageFilename || null,
    tableData: v.tableData || undefined,
    pageNumber: v.pageNumber
  }));

  // 1. Detailed Explanation (canonical academic depth, clean structured sections — never raw Markdown/OCR)
  pushBlock({
    title: `${cleanSubtopicTitle}: Detailed Concept Explanation`,
    blockType: foundationExplanation.length > 650 ? 'detailed_explanation' : 'concept_foundation',
    format: 'detailed_explanation',
    instructionalPurpose: 'acquire',
    difficultyLevel: 3,
    learningObjective: cleanOcrText(subtopic.learningObjectives?.[0] || `Master all core concepts and terminology of ${cleanSubtopicTitle}.`),
    learningObjectives: (subtopic.learningObjectives || []).map(cleanOcrText),
    explanation: foundationExplanation,
    structuredSections,
    sourceDerivedSummary: cleanOcrText(subtopic.detailedExplanation || cleanSubtopicOverview),
    keyTerminology: terminology.slice(0, 12),
    visualReferences: coreVisuals,
    structuredFormulas,
    formulasAndDerivations: structuredFormulas.map((f) => ({
      title: f.title,
      expression: f.expression,
      variables: f.variables,
      derivationNotes: (f.derivationSteps || []).join(' ')
    })),
    audioReadyScript: `${cleanSubtopicTitle}. ${cleanSubtopicOverview} ${concepts.map((c) => `${cleanOcrText(c.title)}: ${cleanOcrText(c.summary || '')}`).join(' ')}`.trim().slice(0, 1400)
  });

  // 2. Concise Summary & Revision Notes
  const revisionPoints = [
    ...concepts.map((c) => `${cleanOcrText(c.title)}: ${cleanOcrText(c.summary || c.explanation || '')}`),
    ...structuredFormulas.map((f) => `${f.title}: ${f.expression}`)
  ].filter(Boolean);
  pushBlock({
    title: `${cleanSubtopicTitle}: Concise Summary & Revision Notes`,
    blockType: 'retrieval_revision',
    format: 'concise_summary',
    instructionalPurpose: 'summarize',
    difficultyLevel: 2,
    learningObjective: `Consolidate key takeaways, terms, and formulas of ${cleanSubtopicTitle} cleanly.`,
    learningObjectives: (subtopic.learningObjectives || []).map(cleanOcrText),
    explanation: cleanSubtopicOverview || `Structured summary of ${conceptNames.join(', ')}.`,
    conciseSummary: {
      keyTakeaways: revisionPoints.slice(0, 6),
      quickGlossary: terminology.slice(0, 6).map((t) => ({ term: t.term, definition: t.definition })),
      mustRememberFormulas: structuredFormulas.map((f) => `${f.title}: ${f.expression}`)
    },
    sourceDerivedSummary: cleanSubtopicOverview,
    keyTerminology: terminology.slice(0, 8),
    stepByStepExplanation: revisionPoints.slice(0, 6),
    structuredFormulas,
    formulasAndDerivations: structuredFormulas.map((f) => ({
      title: f.title,
      expression: f.expression,
      variables: f.variables,
      derivationNotes: (f.derivationSteps || []).join(' ')
    })),
    audioReadyScript: `Quick revision of ${cleanSubtopicTitle}. ${revisionPoints.slice(0, 4).join('. ')}`.slice(0, 1200)
  });

  // 3. Audio Lesson with Synchronized Transcript (covers 100% of concepts & key formulas naturally)
  const audioCues = ['To begin,', 'Next,', 'Following that,', 'Furthermore,', 'Finally,'];
  const audioConceptNarrations = concepts.map((c, ci) => {
    const cue = audioCues[Math.min(ci, audioCues.length - 1)];
    return `${cue} ${cleanOcrText(c.title)}: ${cleanOcrText(c.summary || c.explanation || c.definitions?.[0] || '')}.`;
  });
  const audioFormulaLine = structuredFormulas.length > 0
    ? `Important quantitative takeaway: ${structuredFormulas.map((f) => `${f.title} is ${f.expression}`).join('; ')}.`
    : '';
  const audioNarration = `Welcome to ${cleanSubtopicTitle}. ${cleanSubtopicOverview} ${audioConceptNarrations.join(' ')} ${audioFormulaLine}`.replace(/\s+/g, ' ').trim();
  const timedAudioMain = buildTimedAudioSegments(cleanSubtopicTitle, audioNarration.slice(0, 2200));
  pushBlock({
    title: `${cleanSubtopicTitle}: Audio Lesson & Synced Transcript`,
    blockType: 'concept_foundation',
    format: 'audio_lesson',
    instructionalPurpose: 'listen',
    difficultyLevel: 2,
    learningObjective: `Listen through every core concept and formula of ${cleanSubtopicTitle} with synchronized transcript cues.`,
    learningObjectives: (subtopic.learningObjectives || []).map(cleanOcrText),
    explanation: audioNarration,
    sourceDerivedSummary: cleanSubtopicOverview,
    keyTerminology: terminology.slice(0, 8),
    audioReadyScript: audioNarration.slice(0, 2200),
    audioTranscriptSegments: timedAudioMain.segments,
    audioAsset: {
      status: 'not_generated',
      language,
      durationEstimateSec: timedAudioMain.durationEstimateSec,
      wordCount: audioNarration.split(/\s+/).filter(Boolean).length
    }
  });

  // 4. Story / Narrative Teaching (covers 100% of subtopic concepts chronologically)
  const hasNarrativeFit = /discover|history|model|experiment|observation|nature|world|journey|story|why|gold|atom/i.test(`${cleanSubtopicTitle} ${cleanSubtopicOverview} ${foundationExplanation}`) || applications.length > 0 || concepts.length > 0;
  if (hasNarrativeFit) {
    const storyParts = concepts.map((c, ci) =>
      `${ci === 0 ? 'It began when' : (ci === concepts.length - 1 ? 'Eventually, this led to' : 'Building on earlier evidence,')} scientists investigated ${cleanOcrText(c.title)}: ${cleanOcrText(c.detailedExplanation || c.summary || c.explanation || '')}`
    );
    const storyText = `Imagine stepping into the lab to investigate ${cleanSubtopicTitle}. ${cleanSubtopicOverview} ${storyParts.join(' ')}`.trim();
    pushBlock({
      title: `${cleanSubtopicTitle}: Story & Intuitive Walkthrough`,
      blockType: 'real_world_application',
      format: 'story_narrative',
      instructionalPurpose: 'narrate',
      difficultyLevel: 2,
      learningObjective: `Connect intuitive reasoning and discovery stories to formal ideas in ${cleanSubtopicTitle}.`,
      learningObjectives: (subtopic.learningObjectives || []).map(cleanOcrText),
      explanation: storyText,
      sourceDerivedSummary: cleanSubtopicOverview,
      narrativeStory: {
        setting: `Investigating ${cleanSubtopicTitle}`,
        narrativeText: storyText,
        conceptTakeaway: conceptNames.join(', ')
      },
      practicalApplications: applications,
      audioReadyScript: storyText.slice(0, 1400)
    });
  }

  // 5. Diagram, Flowchart & Visual Explanation (REAL labelled SVG/curated diagrams + stage cards for EVERY concept)
  if (generatedSvgs.length > 0 || visuals.length > 0 || processSteps.length > 0 || concepts.length > 0) {
    const actText = activities.map((a) => `${cleanOcrText(a.title)}: ${cleanOcrText(a.description)}`).join('\n\n');
    const processStages = processSteps.length >= concepts.length
      ? processSteps.map((st, idx) => ({
          stageNumber: idx + 1,
          title: st.split(/[:\-]/)[0]?.trim().slice(0, 48) || `Stage ${idx + 1}`,
          description: st,
          outcome: idx === processSteps.length - 1 ? 'Leads directly to core conclusion' : 'Feeds next stage'
        }))
      : concepts.map((c, idx) => ({
          stageNumber: idx + 1,
          title: cleanOcrText(c.title).slice(0, 56),
          description: cleanOcrText(c.summary || c.definitions?.[0] || c.explanation || ''),
          outcome: cleanOcrText(c.applications?.[0] || 'Core subtopic concept')
        }));

    const diagramVisuals = [
      {
        visualId: `mmd_topic_${stId}`,
        assetType: 'mermaid',
        caption: `${cleanSubtopicTitle} — Cross-Topic & Concept Connection Graph`,
        description: 'Connects prerequisite foundations, concepts, formulas, and next subtopic',
        mermaidDiagram: topicMermaid,
        pageNumber: subtopic.pageStart || 1
      },
      ...visuals.filter((v) => v.assetType === 'diagram').slice(0, 3).map((v) => ({
        visualId: v.id,
        assetType: v.assetType,
        caption: cleanOcrText(v.caption),
        description: cleanOcrText(v.description),
        imageFilename: v.imageFilename || null,
        pageNumber: v.pageNumber
      }))
    ];

    pushBlock({
      title: `${cleanSubtopicTitle}: Labelled Visual Diagram & Flow`,
      blockType: 'visual_interpretation',
      format: 'diagram_visual',
      instructionalPurpose: 'visualize',
      difficultyLevel: 2,
      learningObjective: `Interpret labelled diagrams, spatial models, and topic connections in ${cleanSubtopicTitle}.`,
      learningObjectives: (subtopic.learningObjectives || []).map(cleanOcrText),
      explanation: actText || `Labelled visual explanation and concept graph of ${cleanSubtopicTitle}.`,
      sourceDerivedSummary: actText || cleanSubtopicOverview,
      stepByStepExplanation: processSteps,
      processStages,
      visualAssets: generatedSvgs,
      visualReferences: diagramVisuals.length > 0 ? diagramVisuals : coreVisuals,
      audioReadyScript: `${cleanSubtopicTitle} visual walkthrough. ${generatedSvgs.map((s) => `${s.caption}: ${s.labels.join(', ')}`).join('. ')}`.slice(0, 1200)
    });
  }

  // 6. Formula Derivation / Worked Examples (deduplicated formulas + structured step-by-step solving)
  if (structuredFormulas.length > 0 || workedExampleStruct.length > 0) {
    const isPrimarilyFormula = structuredFormulas.length > 0 && workedExampleStruct.length === 0;
    const summaryText = [
      ...structuredFormulas.map((f) => `${f.title}: ${f.expression}`),
      ...workedExampleStruct.map((ex) => `${ex.title}: ${ex.problemStatement}`)
    ].join('\n\n');

    pushBlock({
      title: isPrimarilyFormula
        ? `${cleanSubtopicTitle}: Formulas & Derivations`
        : `${cleanSubtopicTitle}: Worked Examples & Formulas`,
      blockType: structuredFormulas.length > 0 ? 'formula_derivation' : 'worked_example',
      format: isPrimarilyFormula ? 'formula_derivation' : 'worked_example',
      instructionalPurpose: 'work_through',
      difficultyLevel: 3,
      learningObjective: `Apply formulas and step-by-step problem solving in ${cleanSubtopicTitle}.`,
      learningObjectives: (subtopic.learningObjectives || []).map(cleanOcrText),
      explanation: summaryText,
      sourceDerivedSummary: summaryText,
      structuredFormulas,
      workedExampleStruct,
      formulasAndDerivations: structuredFormulas.map((f) => ({
        title: f.title,
        expression: f.expression,
        variables: f.variables,
        derivationNotes: (f.derivationSteps || []).join(' ')
      })),
      workedExamples: workedExampleStruct.map((ex) => ({
        title: ex.title,
        problemStatement: ex.problemStatement,
        solutionSteps: ex.steps.map((s) => s.operation)
      })),
      audioReadyScript: `${cleanSubtopicTitle} quantitative guide. ${structuredFormulas.map((f) => `${f.title} equals ${f.expression}`).join('. ')}`.slice(0, 1200)
    });
  }

  // 7. Concept Comparisons & Structured Tables (NEVER prose-only; strictly structured headers + rows)
  const tableVisuals = visuals.filter((v) => v.assetType === 'table');
  const comparisonTable = buildComparisonTableData(subtopic, comparisons, tableVisuals, concepts);
  if (comparisonTable && comparisonTable.headers?.length >= 2 && comparisonTable.rows?.length >= 1) {
    pushBlock({
      title: `${cleanSubtopicTitle}: Structured Comparison Table`,
      blockType: 'concept_comparison',
      format: 'comparison_table',
      instructionalPurpose: 'compare',
      difficultyLevel: 3,
      learningObjective: `Contrast key concepts cleanly using structured rows and criteria for ${cleanSubtopicTitle}.`,
      learningObjectives: (subtopic.learningObjectives || []).map(cleanOcrText),
      explanation: comparisonTable.caption || `Structured comparison matrix for ${cleanSubtopicTitle}.`,
      comparisonTable,
      sourceDerivedSummary: comparisonTable.rows.map((r) => r.join(' | ')).join('\n'),
      visualReferences: tableVisuals.slice(0, 2).map((v) => ({
        visualId: v.id,
        assetType: v.assetType,
        caption: cleanOcrText(v.caption),
        description: cleanOcrText(v.description),
        tableData: v.tableData || undefined,
        pageNumber: v.pageNumber
      })),
      audioReadyScript: `${comparisonTable.title}. ${comparisonTable.rows.slice(0, 4).map((r) => r.join(': ')).join('. ')}`.slice(0, 1200)
    });
  }

  // 8. Guided Practice with Hints & Feedback
  const structuredQuiz = buildQuizItemsStructured(questions, cleanSubtopicTitle);
  if (questions.length > 0 || misconceptions.length > 0) {
    const guidedHints = questions.slice(0, 4).map((q, qIdx) => ({
      stepHint: `Identify which core idea from ${conceptNames[qIdx % Math.max(1, conceptNames.length)] || cleanSubtopicTitle} applies first.`,
      checkPrompt: cleanOcrText(q.questionText),
      feedback: q.answerOrSolution ? `Explanation: ${cleanOcrText(q.answerOrSolution)}` : 'Re-check the key definitions and worked examples before finalizing.'
    }));
    pushBlock({
      title: `${cleanSubtopicTitle}: Guided Practice & Misconception Check`,
      blockType: misconceptions.length > 0 ? 'misconception_correction' : 'problem_solving_practice',
      format: 'guided_practice',
      instructionalPurpose: 'practice',
      difficultyLevel: 2,
      learningObjective: `Practice solving ${cleanSubtopicTitle} tasks step by step with targeted hints and misconception feedback.`,
      learningObjectives: (subtopic.learningObjectives || []).map(cleanOcrText),
      explanation: misconceptions.length > 0
        ? `Clarifies common misconceptions and guides practice across ${conceptNames.join(', ')}.`
        : `Step-by-step guided practice with hints for ${cleanSubtopicTitle}.`,
      misconceptionsAndCorrections: misconceptions,
      guidedPracticeHints: guidedHints,
      quizItems: structuredQuiz,
      practiceQuestions: questions.map((q) => ({
        questionText: cleanOcrText(q.questionText),
        questionType: q.questionType,
        answerOrSolution: q.answerOrSolution ? cleanOcrText(q.answerOrSolution) : null,
        solutionSource: q.solutionSource || 'none'
      })),
      audioReadyScript: `${cleanSubtopicTitle} guided practice with ${questions.length} prompt(s).`
    });
  }

  // 9. Independent Quiz & Self-Assessment
  if (questions.length >= 2) {
    pushBlock({
      title: `${cleanSubtopicTitle}: Independent Quiz Check`,
      blockType: 'retrieval_revision',
      format: 'independent_quiz',
      instructionalPurpose: 'assess',
      difficultyLevel: 3,
      learningObjective: `Check independent mastery of ${cleanSubtopicTitle} concepts without scaffolding prompts.`,
      learningObjectives: (subtopic.learningObjectives || []).map(cleanOcrText),
      explanation: `Independent review questions drawn from ${cleanSubtopicTitle} to verify retention and transfer.`,
      quizItems: structuredQuiz,
      practiceQuestions: questions.map((q) => ({
        questionText: cleanOcrText(q.questionText),
        questionType: q.questionType,
        answerOrSolution: q.answerOrSolution ? cleanOcrText(q.answerOrSolution) : null,
        solutionSource: q.solutionSource || 'none'
      })),
      independentQuizItems: structuredQuiz.map((qi) => ({
        questionText: qi.questionText,
        options: qi.options,
        correctOption: qi.correctOption,
        explanation: qi.explanation
      })),
      audioReadyScript: `${cleanSubtopicTitle} independent quiz check across ${questions.length} question(s).`
    });
  }

  // 10. Recall & Real-World Application (structured flashcards + scenarios)
  const recallItems = concepts.slice(0, 5).map((c) => ({
    prompt: `Explain ${cleanOcrText(c.title)} and state its main significance in ${cleanSubtopicTitle}.`,
    answer: cleanOcrText(c.definitions?.[0] || c.summary || c.explanation || ''),
    conceptTitle: cleanOcrText(c.title)
  })).filter((r) => r.answer);
  const realWorldScenarios = [
    ...applications.map((app, i) => ({
      title: `Practical Application ${i + 1}`,
      context: app,
      conceptLink: conceptNames[i % Math.max(1, conceptNames.length)] || cleanSubtopicTitle
    })),
    ...activities.map((act) => ({
      title: cleanOcrText(act.title),
      context: cleanOcrText(act.description),
      conceptLink: cleanSubtopicTitle
    }))
  ].filter((s) => s.context);

  if (recallItems.length > 0 || realWorldScenarios.length > 0) {
    pushBlock({
      title: `${cleanSubtopicTitle}: Real-World Application & Recall`,
      blockType: 'real_world_application',
      format: 'recall_application',
      instructionalPurpose: 'apply',
      difficultyLevel: 3,
      learningObjective: `Transfer ${cleanSubtopicTitle} principles to everyday applications and active recall.`,
      learningObjectives: (subtopic.learningObjectives || []).map(cleanOcrText),
      explanation: realWorldScenarios.map((s) => `${s.title}: ${s.context}`).join('\n\n') || `Active recall flashcards for ${cleanSubtopicTitle}.`,
      sourceDerivedSummary: applications.join('; '),
      practicalApplications: applications,
      recallItems,
      realWorldScenarios,
      audioReadyScript: `${cleanSubtopicTitle} real-world applications. ${applications.join('. ')}`.slice(0, 1200)
    });
  }

  return blocks;
}

async function generateLearningBlocksFromTemplate(doc, template, budget = null, kgContext = null) {
  const activeBudget = budget || new AiCallBudgetManager(config.ai.maxCalls);
  const subtopics = (template.subtopics && template.subtopics.length > 0)
    ? template.subtopics
    : (template.chapters?.[0]?.sections || []).map((s, idx) => ({
        subtopicId: `sub_sec_${idx}`,
        title: s.title,
        overview: s.summary || s.title,
        detailedExplanation: s.summary || '',
        pageStart: s.pageStart || 1,
        pageEnd: s.pageEnd || 1,
        learningObjectives: [],
        terminology: []
      }));

  if (subtopics.length === 0) {
    await LearningBlock.deleteMany({ documentId: doc._id });
    return { blockCount: 0, generationMethod: 'none' };
  }

  let resolvedKg = kgContext;
  if (!resolvedKg || !resolvedKg.kgNodes) {
    const [kgNodes, kgEdges] = await Promise.all([
      KnowledgeGraphNode.find({ documentId: doc._id }).lean(),
      KnowledgeGraphEdge.find({ documentId: doc._id }).lean()
    ]);
    resolvedKg = { kgNodes, kgEdges };
  }

  // Generate clean per-subtopic modular blocks deterministically first
  let allBlocks = [];
  for (const st of subtopics) {
    const stBlocks = buildSubtopicBlocksDeterministically(doc, template, st, allBlocks.length, resolvedKg);
    allBlocks.push(...stBlocks);
  }

  let usedLlm = false;

  // =========================================================================
  // CALL 4: REFINE SUBTOPIC LEARNING BLOCKS (1 single consolidated Groq call)
  // =========================================================================
  if (config.ai.isConfigured && activeBudget.remaining() > 0 && allBlocks.length > 0) {
    const compactPlan = subtopics.map((st) => ({
      subtopicId: st.subtopicId,
      subtopicTitle: st.title,
      learningObjectives: st.learningObjectives,
      conceptNames: (template.concepts || [])
        .filter((c) => c.primarySubtopicId === st.subtopicId || (c.subtopicIds || []).includes(st.subtopicId))
        .map((c) => c.title),
      blocksInSubtopic: allBlocks
        .filter((b) => b.subtopicId === st.subtopicId)
        .map((b) => ({
          blockId: b.blockId,
          blockType: b.blockType,
          currentTitle: b.title,
          excerpt: b.explanation.slice(0, 260)
        }))
    }));

    const prompt4 = `Refine the pedagogically scoped Learning Blocks below. Each block belongs strictly to ONE subtopicId and MUST teach its own specific learning objective without copying the entire chapter or mixing unrelated subtopics.
Preserve scientific depth and technical terminology.

Subtopic Block Plan:
${JSON.stringify(compactPlan).slice(0, 11000)}

Return strictly valid JSON:
{
  "blockRefinements": [{
    "blockId": "blk_...",
    "title": "Focused Learning Block Title",
    "learningObjective": "Specific measurable learning objective for THIS block",
    "aiSupplementaryExplanation": "Optional concise scaffolding/clarification preserving original academic terms",
    "mermaidDiagram": "Optional rich flowchart TD connecting concepts, formulas, prerequisites, and related topics with labelled edges like -->|REQUIRES| or -->|EXPLAINS|",
    "comparisonTable": { "title": "Optional table title for comparison blocks", "headers": ["Criterion", "Item A", "Item B"], "rows": [["Feature", "Detail A", "Detail B"]] },
    "audioReadyScript": "Voice-friendly narration for THIS block's concepts only"
  }]
}`;

    const c4 = await activeBudget.callJson('learning_block_generation', prompt4, { maxTokens: 2600 });
    if (c4.ok && Array.isArray(c4.data?.blockRefinements)) {
      usedLlm = true;
      const refMap = new Map(c4.data.blockRefinements.map((r) => [r.blockId, r]));
      allBlocks = allBlocks.map((b) => {
        const ref = refMap.get(b.blockId);
        if (!ref) return b;
        const visuals = [...(b.visualReferences || [])];
        if (ref.mermaidDiagram && typeof ref.mermaidDiagram === 'string' && ref.mermaidDiagram.includes('-->')) {
          visuals.unshift({
            visualId: `mmd_${b.blockId}`,
            assetType: 'mermaid',
            caption: `${ref.title || b.title} Concept Flow`,
            description: 'AI-connected topic and concept graph',
            mermaidDiagram: ref.mermaidDiagram.trim(),
            pageNumber: b.sourcePages?.[0] || 1
          });
        }
        const refinedComp = (ref.comparisonTable?.headers?.length >= 2 && ref.comparisonTable?.rows?.length >= 1)
          ? {
              title: cleanOcrText(ref.comparisonTable.title || b.comparisonTable?.title || b.title),
              headers: ref.comparisonTable.headers.map(cleanOcrText),
              rows: ref.comparisonTable.rows.map((r) => (Array.isArray(r) ? r.map(cleanOcrText) : [cleanOcrText(r)])),
              caption: b.comparisonTable?.caption || `Structured comparison grounded in ${b.subtopic}`
            }
          : b.comparisonTable;
        const updatedAudioScript = ref.audioReadyScript ? cleanOcrText(ref.audioReadyScript) : b.audioReadyScript;
        const timedUpdated = updatedAudioScript ? buildTimedAudioSegments(ref.title || b.title, updatedAudioScript) : null;
        const updated = {
          ...b,
          title: ref.title ? cleanOcrText(ref.title) : b.title,
          learningObjective: ref.learningObjective ? cleanOcrText(ref.learningObjective) : b.learningObjective,
          aiSupplementaryExplanation: ref.aiSupplementaryExplanation ? cleanOcrText(ref.aiSupplementaryExplanation) : b.aiSupplementaryExplanation,
          mermaidTopicGraph: (ref.mermaidDiagram && ref.mermaidDiagram.includes('-->')) ? ref.mermaidDiagram.trim() : b.mermaidTopicGraph,
          comparisonTable: refinedComp,
          visualReferences: visuals,
          audioReadyScript: updatedAudioScript,
          audioTranscriptSegments: timedUpdated ? timedUpdated.segments : b.audioTranscriptSegments,
          generationMethod: 'llm_groq'
        };
        const demandPack = analyze12CnvCognitiveDemand(updated);
        const updatedEnriched = { ...updated, ...demandPack };
        const stMatch = subtopics.find((s) => s.subtopicId === b.subtopicId) || {};
        const conceptsForSt = (template.concepts || []).filter(
          (c) => c.primarySubtopicId === b.subtopicId || (c.subtopicIds || []).includes(b.subtopicId)
        );
        return {
          ...updatedEnriched,
          ...buildBlockPersonalization({
            format: updatedEnriched.format || 'detailed_explanation',
            block: updatedEnriched,
            concepts: conceptsForSt,
            gradeRange: updatedEnriched.gradeRange || updatedEnriched.gradeOrLevel,
            language: updatedEnriched.language,
            prereqs: updatedEnriched.prerequisites || []
          })
        };
      });
    }
  }

  await LearningBlock.deleteMany({ documentId: doc._id });
  const saved = allBlocks.length > 0 ? await LearningBlock.insertMany(allBlocks) : [];

  return {
    blockCount: saved.length,
    subtopicCount: subtopics.length,
    generationMethod: usedLlm ? 'llm_groq' : 'deterministic_synthesis'
  };
}

/**
 * Safely upgrades already-stored DB blocks created prior to v2.2-rich-mermaid-svg
 * so teachers/students immediately see structured comparison tables, detailed AI/SVG diagrams,
 * connected Mermaid topic graphs, and explicit CNV criteria without re-uploading the PDF.
 */
async function hydrateLegacyBlocksForSubtopic(doc, template, subtopic, existingBlocks = [], kgContext = {}) {
  if (!existingBlocks.length || !subtopic) return existingBlocks;

  const stId = subtopic.subtopicId;
  const concepts = (template.concepts || []).filter(
    (c) => c.primarySubtopicId === stId || (c.subtopicIds || []).includes(stId) || (subtopic.canonicalConceptIds || []).includes(c.stableConceptId || c.id)
  );
  const conceptIds = concepts.map((c) => c.stableConceptId || c.id);
  const conceptNames = new Set(concepts.map((c) => String(c.title || '').toLowerCase()));
  const formulas = (template.formulas || []).filter((f) => f.subtopicId === stId || conceptIds.includes(f.associatedConceptId));
  const examples = (template.workedExamples || []).filter((ex) => ex.subtopicId === stId || conceptNames.has(String(ex.associatedConcept || '').toLowerCase()));
  const visuals = (template.visualAssets || []).filter((v) => (v.subtopicIds || []).includes(stId));
  const comparisons = (template.comparisons || []).filter((cmp) => (cmp.subtopicIds || []).includes(stId));
  const tableVisuals = visuals.filter((v) => v.assetType === 'table');
  const processSteps = concepts.flatMap((c) => (c.processSteps || []).map(cleanOcrText)).filter(Boolean);
  const terminology = (subtopic.terminology?.length > 0
    ? subtopic.terminology
    : concepts.flatMap((c) => (c.definitions || []).map((def) => ({ term: c.title, definition: def }))))
    .map((t) => ({ term: cleanOcrText(t.term), definition: cleanOcrText(t.definition) }));
  const prereqs = (template.prerequisites || [])
    .filter((p) => conceptNames.has(String(p.toConcept || '').toLowerCase()))
    .map((p) => ({ title: cleanOcrText(p.fromConcept), reason: cleanOcrText(p.evidence || '') }));

  const structuredSections = buildStructuredSections(subtopic, concepts, terminology, examples);
  const structuredFormulas = buildStructuredFormulas(formulas, examples, subtopic, concepts);
  const workedExampleStruct = buildWorkedExamplesStructured(examples, formulas, subtopic, concepts);
  const topicMermaid = buildTopicMermaidGraph({
    subtopic,
    concepts,
    allSubtopics: template.subtopics || [],
    prerequisites: prereqs,
    formulas: structuredFormulas,
    kgEdges: kgContext.kgEdges || []
  });

  const audioCues = ['To begin,', 'Next,', 'Following that,', 'Furthermore,', 'Finally,'];
  const fullAudioScript = `Welcome to ${cleanOcrText(subtopic.title)}. ${cleanOcrText(subtopic.overview || '')} ${concepts.map((c, ci) => `${audioCues[Math.min(ci, audioCues.length - 1)]} ${cleanOcrText(c.title)}: ${cleanOcrText(c.summary || c.explanation || '')}.`).join(' ')} ${structuredFormulas.length ? `Key quantitative relation: ${structuredFormulas.map((f) => `${f.title} is ${f.expression}`).join('; ')}.` : ''}`.replace(/\s+/g, ' ').trim().slice(0, 2200);

  let svgsCache = null;
  const getSvgs = () => {
    if (!svgsCache) {
      svgsCache = generateBlockSvgAssets({
        subtopic,
        concepts,
        processSteps,
        kgNodes: kgContext.kgNodes || [],
        kgEdges: kgContext.kgEdges || [],
        formulas: structuredFormulas
      });
    }
    return svgsCache;
  };

  for (const blk of existingBlocks) {
    let dirty = false;
    const fmt = blk.format || blk.blockType || 'detailed_explanation';
    const fallbackIds = conceptIds.length > 0 ? conceptIds : [`concept_${stId}`];
    const fallbackNames = concepts.length > 0 ? concepts.map((c) => cleanOcrText(c.title)) : [cleanOcrText(subtopic.title)];

    if (!(blk.linkedConceptIds || []).length || blk.linkedConceptIds.length < fallbackIds.length) {
      blk.linkedConceptIds = fallbackIds;
      blk.linkedConceptNames = fallbackNames;
      if (typeof blk.markModified === 'function') blk.markModified('linkedConceptIds');
      dirty = true;
    }

    // Ensure EVERY single block carries 100% of the subtopic's canonical concepts, terminology, formulas, and worked examples
    if (!(blk.structuredSections || []).length || blk.structuredSections.length < structuredSections.length) {
      blk.structuredSections = structuredSections;
      if (typeof blk.markModified === 'function') blk.markModified('structuredSections');
      dirty = true;
    }
    if (!(blk.keyTerminology || []).length && terminology.length > 0) {
      blk.keyTerminology = terminology.slice(0, 12);
      if (typeof blk.markModified === 'function') blk.markModified('keyTerminology');
      dirty = true;
    }
    if (structuredFormulas.length > 0 && (!(blk.structuredFormulas || []).length)) {
      blk.structuredFormulas = structuredFormulas;
      if (typeof blk.markModified === 'function') blk.markModified('structuredFormulas');
      dirty = true;
    }
    if (workedExampleStruct.length > 0 && (!(blk.workedExampleStruct || []).length)) {
      blk.workedExampleStruct = workedExampleStruct;
      if (typeof blk.markModified === 'function') blk.markModified('workedExampleStruct');
      dirty = true;
    }

    if (!blk.mermaidTopicGraph) {
      blk.mermaidTopicGraph = topicMermaid;
      dirty = true;
    }

    if (fmt === 'comparison_table') {
      const rebuiltTbl = buildComparisonTableData(subtopic, comparisons, tableVisuals, concepts, blk.explanation || blk.sourceDerivedSummary || '');
      const hasOldDupLead = (blk.comparisonTable?.rows || []).length >= 2 && blk.comparisonTable.rows[0]?.[0] === blk.comparisonTable.rows[1]?.[0];
      if (rebuiltTbl && rebuiltTbl.headers?.length >= 2 && rebuiltTbl.rows?.length >= 1 && (!blk.comparisonTable?.rows?.length || blk.comparisonTable.rows.length < rebuiltTbl.rows.length || hasOldDupLead)) {
        blk.comparisonTable = rebuiltTbl;
        if (typeof blk.markModified === 'function') blk.markModified('comparisonTable');
        dirty = true;
      }
    }

    if (fmt === 'diagram_visual') {
      if (!(blk.visualAssets || []).some((v) => v.imageUrl || (v.svgMarkup && v.svgMarkup.includes('<svg')))) {
        const newSvgs = getSvgs();
        if (newSvgs.length > 0) {
          blk.visualAssets = newSvgs;
          if (typeof blk.markModified === 'function') blk.markModified('visualAssets');
          dirty = true;
        }
      }
      const needsStages = !(blk.processStages || []).length || blk.processStages.some((s) => !s.title);
      if (needsStages && concepts.length > 0) {
        blk.processStages = concepts.map((c, idx) => ({
          stageNumber: idx + 1,
          title: cleanOcrText(c.title).slice(0, 56),
          description: cleanOcrText(c.summary || c.definitions?.[0] || c.explanation || ''),
          outcome: cleanOcrText(c.applications?.[0] || 'Core subtopic concept')
        }));
        if (typeof blk.markModified === 'function') blk.markModified('processStages');
        dirty = true;
      }
    }

    if ((fmt === 'diagram_visual' || fmt === 'detailed_explanation') && !(blk.visualReferences || []).some((v) => v.assetType === 'mermaid' && v.mermaidDiagram)) {
      blk.visualReferences = [
        {
          visualId: `mmd_topic_${stId}_${blk.blockId}`,
          assetType: 'mermaid',
          caption: `${cleanOcrText(subtopic.title)} — Topic & Concept Connection Graph`,
          description: 'Connects prerequisite foundations, concepts, formulas, and next subtopic',
          mermaidDiagram: topicMermaid,
          pageNumber: subtopic.pageStart || 1
        },
        ...(blk.visualReferences || [])
      ];
      if (typeof blk.markModified === 'function') blk.markModified('visualReferences');
      dirty = true;
    }

    if (fmt === 'detailed_explanation' && !(blk.structuredSections || []).length) {
      blk.structuredSections = buildStructuredSections(subtopic, concepts, terminology, examples);
      if (typeof blk.markModified === 'function') blk.markModified('structuredSections');
      dirty = true;
    }

    if (fmt === 'worked_example' || fmt === 'formula_derivation') {
      const hasCorruptFormula = (blk.formulasAndDerivations || []).some((f) => isGarbageOcrFormula(f.expression));
      const tooFewExamples = (blk.workedExampleStruct || []).length < Math.max(2, concepts.length);
      if (hasCorruptFormula || !(blk.structuredFormulas || []).length || tooFewExamples) {
        blk.structuredFormulas = structuredFormulas;
        blk.workedExampleStruct = workedExampleStruct;
        blk.formulasAndDerivations = structuredFormulas.map((f) => ({
          title: f.title,
          expression: f.expression,
          variables: f.variables,
          derivationNotes: (f.derivationSteps || []).join(' ')
        }));
        blk.workedExamples = workedExampleStruct.map((ex) => ({
          title: ex.title,
          problemStatement: ex.problemStatement,
          solutionSteps: (ex.steps || []).map((s) => s.operation)
        }));
        blk.explanation = [
          ...structuredFormulas.map((f) => `${f.title}: ${f.expression}`),
          ...workedExampleStruct.map((ex) => `${ex.title}: ${ex.problemStatement}`)
        ].join('\n\n') || blk.explanation;
        if (typeof blk.markModified === 'function') {
          blk.markModified('structuredFormulas');
          blk.markModified('workedExampleStruct');
          blk.markModified('formulasAndDerivations');
          blk.markModified('workedExamples');
        }
        dirty = true;
      }
    }

    if (fmt === 'story_narrative' && concepts.length > 0) {
      const hasAllConcepts = concepts.every((c) => (blk.explanation || '').toLowerCase().includes(String(c.title || '').toLowerCase().slice(0, 8)));
      if (!hasAllConcepts) {
        const storyParts = concepts.map((c, ci) =>
          `${ci === 0 ? 'It began when' : (ci === concepts.length - 1 ? 'Eventually, this led to' : 'Building on earlier evidence,')} scientists investigated ${cleanOcrText(c.title)}: ${cleanOcrText(c.detailedExplanation || c.summary || c.explanation || '')}`
        );
        const fullStory = `Imagine stepping into the lab to investigate ${cleanOcrText(subtopic.title)}. ${cleanOcrText(subtopic.overview || '')} ${storyParts.join(' ')}`.trim();
        blk.explanation = fullStory;
        blk.narrativeStory = {
          setting: `Investigating ${cleanOcrText(subtopic.title)}`,
          narrativeText: fullStory,
          conceptTakeaway: fallbackNames.join(', ')
        };
        if (typeof blk.markModified === 'function') blk.markModified('narrativeStory');
        dirty = true;
      }
    }

    if (fmt === 'audio_lesson') {
      const hasOldRepetition = /First,.*First,/i.test(blk.audioReadyScript || '');
      const needsTimedSegments = !(blk.audioTranscriptSegments || []).length ||
        blk.audioTranscriptSegments.some((s) => !s.endSec || s.endSec === 0);
      if (hasOldRepetition || needsTimedSegments) {
        const targetScript = hasOldRepetition ? fullAudioScript : (blk.audioReadyScript || fullAudioScript);
        blk.audioReadyScript = targetScript;
        blk.explanation = targetScript;
        const timed = buildTimedAudioSegments(subtopic.title || blk.title, targetScript);
        blk.audioTranscriptSegments = timed.segments;
        blk.audioAsset = {
          status: 'not_generated',
          language: blk.language || 'en',
          durationEstimateSec: timed.durationEstimateSec,
          wordCount: targetScript.split(/\s+/).filter(Boolean).length
        };
        if (typeof blk.markModified === 'function') {
          blk.markModified('audioTranscriptSegments');
          blk.markModified('audioAsset');
        }
        dirty = true;
      }
    }

    if (!blk.personalization?.scope?.length || !blk.personalization?.context?.cnvCriteriaChecklist?.length || !(blk.personalization?.context?.sourceConceptIds || []).length) {
      const pPack = buildBlockPersonalization({
        format: fmt,
        block: blk.toObject ? blk.toObject() : blk,
        concepts: concepts.length > 0 ? concepts : fallbackIds.map((id, i) => ({ stableConceptId: id, title: fallbackNames[i] || cleanOcrText(subtopic.title) })),
        gradeRange: blk.gradeRange || blk.gradeOrLevel || 'all',
        language: blk.language || 'en',
        prereqs
      });
      blk.personalization = pPack.personalization;
      if (!blk.supportedCnvs?.length) blk.supportedCnvs = pPack.supportedCnvs;
      if (typeof blk.markModified === 'function') blk.markModified('personalization');
      dirty = true;
    }

    if (dirty && typeof blk.save === 'function') {
      blk.generationVersion = 'v2.2-rich-mermaid-svg';
      await blk.save().catch(() => {});
    }
  }

  return existingBlocks;
}

module.exports = {
  FORMAT_CNV_AFFINITY,
  generateLearningBlocksFromTemplate,
  buildSubtopicBlocksDeterministically,
  analyze12CnvCognitiveDemand,
  computeBlockCnvCoverage,
  buildBlockPersonalization,
  buildComparisonTableData,
  buildStructuredFormulas,
  validateLearningBlockForPublish,
  hydrateLegacyBlocksForSubtopic
};
