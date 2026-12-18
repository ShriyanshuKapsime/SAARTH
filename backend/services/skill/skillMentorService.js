const { buildTutorTurnContext } = require('../tutor/tutorContextService');
const { generateTutorReply, toNaturalVoiceText } = require('../tutor/groqTutorService');
const {
  getCodingPathById,
  getCodingExerciseById,
  getFinanceModuleById
} = require('./skillCatalogDefinitions');

const HINT_STAGE_LABELS = {
  1: 'Level 1 — Conceptual Hint: Explain the underlying concept/rule without giving code.',
  2: 'Level 2 — Directional Hint: Point out which part of logic/structure/variables needs adjustment.',
  3: 'Level 3 — Syntax / API Hint: Give the relevant construct or method name without solving the full problem.',
  4: 'Level 4 — Partial Scaffold: Provide a short skeletal outline with blanks for the student to finish.',
  5: 'Level 5 — Detailed Walkthrough: Explain the complete reasoning clearly step-by-step.'
};

/**
 * Contextual, CNV-aware AI Mentor for both Coding Studio and Finance Studio.
 * Reuses SAARTH's existing Groq/Qwen Tutor Context & Voice Engine.
 */
async function askSkillLabMentor({
  studentUserId,
  domain,
  question,
  contextPayload = {},
  hintTier = 1,
  conversationId = null,
  allowExternalApi = true,
  explicitLanguage = 'auto'
}) {
  const baseCtx = await buildTutorTurnContext({
    studentUserId,
    documentId: null,
    question,
    explicitLanguage
  });

  if (domain === 'coding') {
    const pathDef = getCodingPathById(contextPayload.pathId);
    const exDef = getCodingExerciseById(contextPayload.exerciseId);
    const safeFiles = Array.isArray(contextPayload.files)
      ? contextPayload.files.slice(0, 4).map((f) => ({ path: f.path, preview: String(f.content || '').slice(0, 1200) }))
      : [];
    const tierNum = Math.min(5, Math.max(1, parseInt(hintTier || '1', 10)));

    baseCtx.grounded.isLabContext = true;
    baseCtx.grounded.socraticPromptHint =
      `You are the SAARTH (System for Accessible, Adaptive, Responsive and Transformative Holistic Learning) AI Coding Mentor (${contextPayload.language || pathDef?.language || 'python'}). `
      + `${HINT_STAGE_LABELS[tierNum]} `
      + `NEVER dump a full copy-paste solution code immediately when hintTier < 5! `
      + `Diagnose exact compiler/runtime error lines cleanly and connect hints to the student's code.`;

    baseCtx.grounded.activeSubtopic = {
      subtopicId: exDef?.exerciseId || pathDef?.pathId || 'coding_ide',
      title: `Coding Studio — ${exDef?.title || pathDef?.title || 'IDE Workspace'}`,
      overview: exDef?.prompt || pathDef?.summary || 'Hands-on software development inside SAARTH Coding IDE.',
      learningObjectives: exDef?.hints || [],
      terminology: [{ term: 'Compiler vs Interpreter', definition: 'Compilers verify types/syntax before execution; interpreters run step by step.' }],
      pageStart: 1,
      pageEnd: 1
    };
    baseCtx.grounded.relevantExamples = [
      {
        title: `Live Coding Workspace (Hint Tier ${tierNum}/5)`,
        problemStatement: JSON.stringify({
          language: contextPayload.language || exDef?.language,
          files: safeFiles,
          lastCompileOrRuntimeError: String(contextPayload.lastError || '').slice(0, 700),
          lastStdout: String(contextPayload.lastStdout || '').slice(0, 400),
          failingTestCase: contextPayload.failingCase || null
        }).slice(0, 1800),
        steps: [],
        finalAnswer: ''
      }
    ];
  } else {
    const modDef = getFinanceModuleById(contextPayload.moduleId);
    baseCtx.grounded.isLabContext = true;
    baseCtx.grounded.socraticPromptHint =
      `You are the SAARTH (System for Accessible, Adaptive, Responsive and Transformative Holistic Learning) Educational Finance Mentor. Explain financial concepts, deterministic simulation numbers, risk vs return, inflation real value, and diversification clearly. `
      + `STRICT COMPLIANCE RULE: Never give personalised instructions to invest real money, never recommend specific real mutual funds/stocks/brokerages, and clarify returns are hypothetical illustrations only.`;

    baseCtx.grounded.activeSubtopic = {
      subtopicId: modDef?.moduleId || contextPayload.simulatorType || 'finance_studio',
      title: `Finance Studio — ${modDef?.title || contextPayload.simulatorType || 'Financial Literacy'}`,
      overview: modDef?.explanation || 'Interactive INR financial simulation & risk literacy.',
      learningObjectives: modDef?.topics || [],
      terminology: [
        { term: 'Rupee Cost Averaging', definition: 'Investing fixed amounts regularly buys more units when prices are low and fewer when high.' },
        { term: 'Real Purchasing Power', definition: 'Nominal rupee amount adjusted downward for annual inflation.' }
      ],
      pageStart: 1,
      pageEnd: 1
    };
    baseCtx.grounded.relevantExamples = [
      {
        title: `Live Deterministic Finance Simulation (${contextPayload.simulatorType || 'general'})`,
        problemStatement: JSON.stringify({
          simulatorType: contextPayload.simulatorType,
          inputs: contextPayload.inputs || {},
          deterministicOutputs: contextPayload.deterministicOutputs || {}
        }).slice(0, 1600),
        steps: [],
        finalAnswer: ''
      }
    ];
  }

  const reply = await generateTutorReply({
    context: baseCtx,
    question,
    allowExternalApi
  });

  reply.voice_text = toNaturalVoiceText(reply.voice_text || reply.message, reply.message);
  return {
    conversationId: conversationId || `skill_mentor_${domain}_${Date.now()}`,
    domain,
    hintTier: domain === 'coding' ? Math.min(5, Math.max(1, parseInt(hintTier || '1', 10))) : null,
    language: reply.language || baseCtx.targetLanguage,
    reply
  };
}

module.exports = {
  askSkillLabMentor
};
