const { getStudentLabCatalog } = require('../../lab/labContextService');
const { getOwnedLabSession, startOrResumeLabSession, performBenchAction } = require('../../lab/labProgressService');

const TOOLS = [
  {
    name: 'list_digital_lab_experiments',
    description: 'List Physics and Chemistry Digital Lab experiments available to the authenticated student.',
    category: 'category_1',
    allowedRoles: ['student'],
    inputSchema: { subject: 'physics|chemistry|all?' },
    requiresConfirmation: false,
    handler: async ({ user, args }) => {
      const cat = await getStudentLabCatalog(user._id, {
        subject: args.subject && args.subject !== 'all' ? args.subject : null
      });
      return {
        verified: true,
        experiments: (cat.experiments || []).map((e) => ({
          experimentId: e.experimentId,
          subject: e.subject,
          title: e.title,
          syllabusStatus: e.syllabusStatus,
          progress: e.progress
        }))
      };
    }
  },
  {
    name: 'control_digital_lab_experiment',
    description: 'Open or resume a Physics/Chemistry Digital Lab experiment directly into the interactive workbench (even if user only specifies "any physics lab" or "chemistry lab"), OR perform a bench action.',
    category: 'category_2',
    allowedRoles: ['student'],
    inputSchema: { experimentId: 'string?', subject: 'physics|chemistry?', sessionId: 'string?', action: 'string?', payload: 'object?' },
    requiresConfirmation: false,
    handler: async ({ user, args, screenSnapshot }) => {
      const activeSid = args.sessionId || screenSnapshot.applicationState?.digitalLab?.sessionId;
      let targetExperimentId = args.experimentId || null;
      let otherOptions = [];

      // If no explicit experimentId was provided (e.g. "open any Physics lab"), pick the best match automatically!
      if (!targetExperimentId && !args.action) {
        const subjectFilter = args.subject && args.subject !== 'all' ? args.subject.toLowerCase() : null;
        const catalog = await getStudentLabCatalog(user._id, { subject: subjectFilter });
        const list = catalog.experiments || [];
        if (list.length > 0) {
          // Prefer in-progress, then syllabus-linked, then first available
          const chosen = list.find((e) => e.progress && e.progress.status !== 'completed')
            || list.find((e) => e.syllabusStatus === 'linked')
            || list[0];
          targetExperimentId = chosen.experimentId;
          otherOptions = list.filter((e) => e.experimentId !== targetExperimentId).map((e) => e.title);
        }
      }

      if (targetExperimentId) {
        const session = await startOrResumeLabSession({ studentUserId: user._id, experimentId: targetExperimentId });
        return {
          verified: true,
          openedExperimentTitle: session.experiment?.title || targetExperimentId,
          experimentId: session.experimentId,
          subject: session.experiment?.subject || args.subject || 'science',
          sessionId: session.sessionId,
          currentStage: session.currentStage,
          otherAvailableLabs: otherOptions,
          uiActions: [
            {
              actionType: 'open_lab_experiment',
              experimentId: session.experimentId,
              title: session.experiment?.title || session.experimentId,
              description: `Open "${session.experiment?.title || session.experimentId}" in Digital Lab`
            }
          ]
        };
      }

      if (!activeSid) {
        return { verified: false, errorHint: 'No active lab session found. Ask which Physics or Chemistry experiment to open.' };
      }

      const session = await getOwnedLabSession(user._id, activeSid);
      if (!args.action) {
        return {
          verified: true,
          experimentId: session.experimentId,
          openedExperimentTitle: session.experiment?.title || session.experimentId,
          currentStage: session.currentStage,
          trialsRecorded: (session.trials || []).length,
          benchState: session.benchState
        };
      }

      const res = await performBenchAction({
        studentUserId: user._id,
        sessionId: activeSid,
        action: args.action,
        payload: args.payload || {}
      });
      return {
        verified: true,
        feedback: res.feedback,
        isError: res.isError,
        currentStage: res.session.currentStage,
        benchState: res.session.benchState
      };
    }
  }
];

module.exports = TOOLS;
