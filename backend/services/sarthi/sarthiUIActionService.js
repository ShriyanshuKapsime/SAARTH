const { AppError } = require('../../utils/errors');

const ALLOWED_UI_ACTION_TYPES = new Set([
  'navigate_section',
  'click_element',
  'select_option',
  'fill_input',
  'scroll_to',
  'toggle_panel',
  'open_lab_experiment',
  'open_chapter',
  'open_skill_studio',
  'route_to_ai_tutor'
]);

const PORTAL_SECTIONS_BY_ROLE = {
  student: new Set(['overview', 'labs', 'skills', 'tutor', 'classes', 'my-learning', 'progress', 'settings']),
  teacher: new Set(['classes', 'students', 'resources', 'activities', 'settings']),
  school_admin: new Set(['overview', 'classes', 'teachers', 'students', 'parents-resources', 'settings']),
  parent: new Set(['children', 'progress', 'linking', 'settings'])
};

const ALLOWED_SCROLL_IDS = new Set([
  'teacher-pdf-pipeline',
  'teacher-publish-resource-form',
  'teacher-assign-lab-form',
  'student-assigned-chapters',
  'universal-assessment-root'
]);

const SENSITIVE_BUTTON_LABELS = /delete|remove photo|revoke|sign out|logout|publish/i;
const PROTECTED_ASSESSMENT_LABELS = /submit quiz|submit assessment|submit lab assessment|verify answer|check solution/i;

function normLbl(s) {
  return String(s || '').replace(/[→←▶✓✕•—–]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Validates and builds strictly allowlisted UI interaction descriptors.
 * NEVER outputs executable JavaScript, eval strings, URLs, or unsafe selectors.
 */
function validateAndBuildUiAction({ action, activeRole, screenSnapshot = {} }) {
  if (!action || typeof action !== 'object') return null;
  const actionType = String(action.actionType || '').trim();
  if (!ALLOWED_UI_ACTION_TYPES.has(actionType)) {
    throw new AppError(`UI action "${actionType}" is not permitted.`, 400, 'SARTHI_UI_ACTION_FORBIDDEN');
  }

  if (actionType === 'navigate_section') {
    const section = String(action.section || '').trim();
    const allowedSections = PORTAL_SECTIONS_BY_ROLE[activeRole] || new Set();
    if (!allowedSections.has(section)) {
      throw new AppError(`Section "${section}" is not accessible in ${activeRole} portal.`, 403, 'SARTHI_SECTION_FORBIDDEN');
    }
    const scrollToId = ALLOWED_SCROLL_IDS.has(String(action.scrollToId || '').trim())
      ? String(action.scrollToId).trim()
      : null;
    return {
      actionType: 'navigate_section',
      section,
      scrollToId,
      description: `Switch portal view to "${section}"`
    };
  }

  if (actionType === 'open_lab_experiment') {
    if (activeRole !== 'student') {
      throw new AppError('Only students can launch Digital Lab experiments directly.', 403, 'SARTHI_ROLE_FORBIDDEN');
    }
    const experimentId = String(action.experimentId || '').trim().slice(0, 80);
    if (!experimentId) {
      throw new AppError('experimentId is required to open a lab.', 400, 'MISSING_EXPERIMENT_ID');
    }
    return {
      actionType: 'open_lab_experiment',
      experimentId,
      title: String(action.title || experimentId).slice(0, 120),
      description: `Open Digital Lab experiment "${action.title || experimentId}"`
    };
  }

  if (actionType === 'open_chapter') {
    if (activeRole !== 'student') {
      throw new AppError('Only students can open chapter lessons via Sarthi.', 403, 'SARTHI_ROLE_FORBIDDEN');
    }
    const documentId = String(action.documentId || '').trim().slice(0, 64);
    if (!documentId) {
      throw new AppError('documentId is required to open a chapter.', 400, 'MISSING_DOCUMENT_ID');
    }
    return {
      actionType: 'open_chapter',
      documentId,
      title: String(action.title || 'Chapter').slice(0, 140),
      subtopicId: action.subtopicId ? String(action.subtopicId).trim().slice(0, 80) : null,
      subtopicTitle: action.subtopicTitle ? String(action.subtopicTitle).trim().slice(0, 140) : null,
      description: `Open chapter "${action.title || documentId}"${action.subtopicTitle ? ` -> "${action.subtopicTitle}"` : ''}`
    };
  }

  if (actionType === 'open_skill_studio') {
    if (activeRole !== 'student') {
      throw new AppError('Only students can open Skill Lab studios directly.', 403, 'SARTHI_ROLE_FORBIDDEN');
    }
    const studio = String(action.studio || 'coding').toLowerCase() === 'finance' ? 'finance' : 'coding';
    return {
      actionType: 'open_skill_studio',
      studio,
      pathId: action.pathId ? String(action.pathId).trim().slice(0, 50) : null,
      pathTitle: action.pathTitle ? String(action.pathTitle).trim().slice(0, 100) : null,
      openFirstLesson: Boolean(action.openFirstLesson),
      description: `Open ${studio === 'finance' ? 'Finance Studio' : 'Coding Studio'}${action.pathTitle ? ` (${action.pathTitle})` : ''}`
    };
  }

  if (actionType === 'route_to_ai_tutor') {
    if (activeRole !== 'student') {
      throw new AppError('Only students can auto-route academic doubts to Student AI Tutor.', 403, 'SARTHI_ROLE_FORBIDDEN');
    }
    const question = String(action.question || '').trim().slice(0, 1500);
    if (!question) {
      throw new AppError('question is required to route to AI Tutor.', 400, 'EMPTY_TUTOR_QUESTION');
    }
    return {
      actionType: 'route_to_ai_tutor',
      question,
      description: 'Open AI Tutor and send subject doubt automatically'
    };
  }

  const knownElements = screenSnapshot.interactiveElements || [];
  let target = null;
  if (action.sarthiId) {
    target = knownElements.find((e) => e.sarthiId === action.sarthiId) || null;
  } else if (action.label) {
    const needle = normLbl(action.label);
    target = knownElements.find((e) => normLbl(e.label) === needle)
      || knownElements.find((e) => normLbl(e.label).includes(needle))
      || null;
  }

  if (PROTECTED_ASSESSMENT_LABELS.test(action.label || '') || PROTECTED_ASSESSMENT_LABELS.test(target?.label || '')) {
    throw new AppError(
      'Tests, quizzes, and assessments must be completed independently by the student.',
      403,
      'SARTHI_ASSESSMENT_PROTECTED'
    );
  }

  if (actionType === 'scroll_to') {
    return {
      actionType: 'scroll_to',
      sarthiId: target?.sarthiId || null,
      label: target?.label || String(action.label || 'main content').slice(0, 80),
      description: `Scroll to ${target?.label || action.label || 'target section'}`
    };
  }

  if (!target) {
    throw new AppError(
      `Could not match visible interactive control "${action.label || action.sarthiId || ''}" on current screen.`,
      400,
      'SARTHI_UI_TARGET_NOT_FOUND'
    );
  }
  if (!target.enabled) {
    throw new AppError(`Control "${target.label}" is currently disabled on screen.`, 400, 'SARTHI_UI_TARGET_DISABLED');
  }

  if (actionType === 'click_element' && SENSITIVE_BUTTON_LABELS.test(target.label || '') && !action.confirmed) {
    return {
      requiresConfirmation: true,
      previewTitle: `Click sensitive control: "${target.label}"`,
      impactSummary: `This will trigger "${target.label}" on the current ${activeRole} workspace.`,
      uiAction: {
        actionType: 'click_element',
        sarthiId: target.sarthiId,
        label: target.label
      }
    };
  }

  return {
    actionType,
    sarthiId: target.sarthiId,
    label: target.label,
    role: target.role,
    value: action.value !== undefined ? String(action.value).slice(0, 400) : undefined,
    description: `${actionType.replace('_', ' ')} on "${target.label}"`
  };
}

module.exports = {
  ALLOWED_UI_ACTION_TYPES,
  PORTAL_SECTIONS_BY_ROLE,
  validateAndBuildUiAction
};
