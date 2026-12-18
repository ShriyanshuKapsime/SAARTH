const navigationTools = require('./tools/navigationTools');
const studentTools = require('./tools/studentTools');
const tutorTools = require('./tools/tutorTools');
const digitalLabTools = require('./tools/digitalLabTools');
const skillLabTools = require('./tools/skillLabTools');
const teacherTools = require('./tools/teacherTools');
const institutionTools = require('./tools/institutionTools');
const parentTools = require('./tools/parentTools');
const { assertToolRoleAllowed } = require('./sarthiPermissionService');

const ALL_TOOLS = [
  ...navigationTools,
  ...studentTools,
  ...tutorTools,
  ...digitalLabTools,
  ...skillLabTools,
  ...teacherTools,
  ...institutionTools,
  ...parentTools
];

const TOOL_MAP = new Map(ALL_TOOLS.map((t) => [t.name, t]));

function getToolsForRole(role) {
  return ALL_TOOLS.filter((t) => (t.allowedRoles || []).includes(role)).map((t) => ({
    name: t.name,
    description: t.description,
    category: t.category,
    requiresConfirmation: Boolean(t.requiresConfirmation),
    inputSchema: t.inputSchema
  }));
}

function getToolByName(name) {
  return TOOL_MAP.get(name) || null;
}

/**
 * Executes an authorized tool after verifying RBAC permissions.
 * For Category 3 tools (`requiresConfirmation: true`), skips direct execution unless `confirmed === true`,
 * returning a structured confirmation preview instead.
 */
async function executeAuthorizedTool({
  toolName,
  args = {},
  user,
  activeRole,
  screenSnapshot = {},
  confirmed = false,
  allowExternalApi = true,
  language = 'auto'
}) {
  const tool = getToolByName(toolName);
  assertToolRoleAllowed(activeRole, tool);

  if (tool.requiresConfirmation && !confirmed) {
    const preview = tool.buildConfirmation
      ? await tool.buildConfirmation({ user, activeRole, args, screenSnapshot })
      : {
          args,
          previewTitle: `Execute "${tool.name}"`,
          impactSummary: tool.description
        };
    return {
      requiresConfirmation: true,
      toolName: tool.name,
      args: preview.args || args,
      previewTitle: preview.previewTitle,
      impactSummary: preview.impactSummary
    };
  }

  return tool.handler({
    user,
    activeRole,
    args: args || {},
    screenSnapshot,
    confirmed,
    allowExternalApi,
    language
  });
}

module.exports = {
  ALL_TOOLS,
  getToolsForRole,
  getToolByName,
  executeAuthorizedTool
};
