const { getSkillLabHome } = require('../../skill/skillProgressionService');
const { askSkillLabMentor } = require('../../skill/skillMentorService');

const CODING_PATH_ALIASES = [
  { pathId: 'java', title: 'Java Programming', pattern: /\b(java|oop in java)\b/i },
  { pathId: 'python', title: 'Python Development', pattern: /\b(python|py)\b/i },
  { pathId: 'c_programming', title: 'C Programming', pattern: /\b(c programming|c language|in c)\b|\bc\b/i },
  { pathId: 'web_dev', title: 'Web Development', pattern: /\b(web|html|css|javascript|js|frontend)\b/i },
  { pathId: 'dsa', title: 'Data Structures & Algorithms', pattern: /\b(dsa|data structure|algorithm|sorting|recursion)\b/i },
  { pathId: 'fundamentals', title: 'Programming Fundamentals', pattern: /\b(fundamental|beginner|basics)\b/i }
];

function resolveCodingPath(pathQuery = '') {
  const q = String(pathQuery || '').trim();
  if (!q) return null;
  for (const p of CODING_PATH_ALIASES) {
    if (p.pattern.test(q)) return { pathId: p.pathId, title: p.title };
  }
  return null;
}

const TOOLS = [
  {
    name: 'open_skill_lab_workspace',
    description: 'Compound action: Open Skill Lab directly into Coding Studio OR Finance Studio, and optionally jump directly into a specific coding language/path (java, python, c_programming, web_dev, dsa, fundamentals) in one step.',
    category: 'category_2',
    allowedRoles: ['student'],
    inputSchema: { studio: 'coding|finance?', pathQuery: 'string?', openFirstLesson: 'boolean?' },
    requiresConfirmation: false,
    handler: async ({ user, args }) => {
      const studio = String(args.studio || '').toLowerCase() === 'finance' ? 'finance' : 'coding';
      const matchedPath = studio === 'coding' ? resolveCodingPath(args.pathQuery) : null;
      const home = await getSkillLabHome(user._id);
      const coding = home.domains?.coding || {};
      const finance = home.domains?.finance || {};

      return {
        verified: true,
        studio,
        pathId: matchedPath?.pathId || null,
        pathTitle: matchedPath?.title || null,
        currentLevel: studio === 'finance' ? finance.currentLevel : coding.currentLevel,
        recommendedNextTitle: studio === 'finance' ? finance.recommendedNext?.title : coding.recommendedNext?.title,
        solvedCount: coding.solvedProblemsCount || 0,
        uiActions: [
          {
            actionType: 'open_skill_studio',
            studio,
            pathId: matchedPath?.pathId || null,
            pathTitle: matchedPath?.title || null,
            openFirstLesson: Boolean(args.openFirstLesson),
            description: `Open ${studio === 'finance' ? 'Finance Studio' : 'Coding Studio'}${matchedPath ? ` -> ${matchedPath.title}` : ''}`
          }
        ]
      };
    }
  },
  {
    name: 'get_skill_lab_overview',
    description: 'Retrieve student Coding Studio (6 paths, saved IDE projects, level) and Finance Studio (7 modules, simulations, level) progress.',
    category: 'category_1',
    allowedRoles: ['student'],
    inputSchema: {},
    requiresConfirmation: false,
    handler: async ({ user }) => {
      const home = await getSkillLabHome(user._id);
      return {
        verified: true,
        coding: {
          level: home.domains.coding.currentLevel,
          solvedProblems: home.domains.coding.solvedProblemsCount,
          projectsCompleted: home.domains.coding.completedProjectsCount,
          savedProjects: home.domains.coding.savedProjects.map((p) => ({ projectId: p.projectId, title: p.title, language: p.language })),
          recommendedNext: home.domains.coding.recommendedNext
        },
        finance: {
          level: home.domains.finance.currentLevel,
          modulesCompleted: home.domains.finance.completedLessonsCount,
          simulationsCompleted: home.domains.finance.completedSimulationsCount,
          recommendedNext: home.domains.finance.recommendedNext
        }
      };
    }
  },
  {
    name: 'explain_coding_or_finance_workspace',
    description: 'Explain the active Coding Studio code/compiler error or Finance Studio simulation outputs on the current screen.',
    category: 'category_1',
    allowedRoles: ['student'],
    inputSchema: { question: 'string', domain: 'coding|finance?', hintTier: 'number?' },
    requiresConfirmation: false,
    handler: async ({ user, args, screenSnapshot, allowExternalApi = true, language = 'auto' }) => {
      const app = screenSnapshot.applicationState || {};
      const domain = args.domain || (app.financeStudio ? 'finance' : 'coding');
      const res = await askSkillLabMentor({
        studentUserId: user._id,
        domain,
        question: String(args.question || 'Explain what is happening in my workspace.'),
        contextPayload: domain === 'coding' ? (app.codingStudio || {}) : (app.financeStudio || {}),
        hintTier: Number(args.hintTier || 1),
        allowExternalApi,
        explicitLanguage: language
      });
      return {
        verified: true,
        domain,
        hintTier: res.hintTier,
        explanation: res.reply.message,
        steps: res.reply.steps || []
      };
    }
  }
];

module.exports = TOOLS;
