const { buildTutorTurnContext } = require('../../tutor/tutorContextService');
const { generateTutorReply } = require('../../tutor/groqTutorService');
const { askSkillLabMentor } = require('../../skill/skillMentorService');

const TOOLS = [
  {
    name: 'explain_screen_content_with_tutor',
    description: 'Use SAARTH CNV-aware AI Tutor to explain the currently visible lesson, diagram, formula, quiz question, lab observation, or coding concept.',
    category: 'category_1',
    allowedRoles: ['student'],
    inputSchema: { question: 'string', simpler: 'boolean?', giveExample: 'boolean?' },
    requiresConfirmation: false,
    handler: async ({ user, args, screenSnapshot, allowExternalApi = true, language = 'auto' }) => {
      if (screenSnapshot.visibleContent?.assessmentActive) {
        return {
          verified: true,
          assessmentBlocked: true,
          explanation: "Tests, quizzes, and assessments are meant for you to work through independently so SAARTH captures your genuine progress! Once you submit your assessment, I'll gladly walk through any topic you want to review."
        };
      }
      const appState = screenSnapshot.applicationState || {};
      const q = String(args.question || 'Explain what is shown on screen.').trim();

      if (appState.codingStudio || screenSnapshot.activeSection === 'skills') {
        const res = await askSkillLabMentor({
          studentUserId: user._id,
          domain: appState.financeStudio ? 'finance' : 'coding',
          question: q,
          contextPayload: appState.codingStudio || appState.financeStudio || {},
          hintTier: args.simpler ? 2 : 1,
          allowExternalApi,
          explicitLanguage: language
        });
        return {
          verified: true,
          mode: 'skill_mentor',
          explanation: res.reply.message,
          steps: res.reply.steps || [],
          language: res.reply.language
        };
      }

      const chap = appState.chapterReader || {};
      const ctx = await buildTutorTurnContext({
        studentUserId: user._id,
        documentId: chap.documentId || null,
        subtopicId: chap.subtopicId || null,
        blockId: chap.blockId || null,
        question: q,
        explicitLanguage: language
      });

      // Inject compact live screen text safely into grounded context
      if (screenSnapshot.visibleContent?.visibleText) {
        ctx.grounded.relevantExamples = [
          ...(ctx.grounded.relevantExamples || []),
          {
            title: `Current Screen (${screenSnapshot.visibleContent.heading || screenSnapshot.activeSection})`,
            problemStatement: screenSnapshot.visibleContent.visibleText.slice(0, 900),
            steps: [],
            finalAnswer: ''
          }
        ];
      }

      const reply = await generateTutorReply({
        context: ctx,
        question: q,
        allowExternalApi
      });

      return {
        verified: true,
        mode: 'academic_tutor',
        explanation: reply.message,
        steps: reply.steps || [],
        formulas: reply.formulas || [],
        language: reply.language
      };
    }
  }
];

module.exports = TOOLS;
