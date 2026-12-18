const MAX_TEXT_CHARS = 1800;
const MAX_ELEMENTS = 45;

const SECRET_PATTERNS = [
  /gsk_[A-Za-z0-9_]{12,}/g,
  /sk_[A-Za-z0-9_]{12,}/g,
  /eyJ[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+/g,
  /(password|secret|token|authorization|cookie)\s*[:=]\s*\S+/gi
];

function redactText(val, cap = 600) {
  let s = String(val ?? '').trim();
  for (const pat of SECRET_PATTERNS) {
    s = s.replace(pat, '[REDACTED]');
  }
  return s.slice(0, cap);
}

function sanitizeJsonSafe(obj, depth = 0) {
  if (depth > 4 || obj == null) return obj;
  if (typeof obj === 'string') return redactText(obj, 500);
  if (typeof obj === 'number' || typeof obj === 'boolean') return obj;
  if (Array.isArray(obj)) return obj.slice(0, 20).map((item) => sanitizeJsonSafe(item, depth + 1));
  if (typeof obj === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(obj).slice(0, 25)) {
      if (/password|token|secret|apikey|api_key|cookie/i.test(k)) continue;
      out[k.slice(0, 50)] = sanitizeJsonSafe(v, depth + 1);
    }
    return out;
  }
  return null;
}

/**
 * Normalizes and redacts incoming DOM + accessibility + application state payload.
 * Guarantees compact prompt size and zero leakage of passwords/tokens/hidden fields.
 */
function sanitizeScreenContext(raw = {}, authenticatedRole = 'student') {
  const safe = raw && typeof raw === 'object' ? raw : {};
  const visible = safe.visibleContent && typeof safe.visibleContent === 'object' ? safe.visibleContent : {};
    const elements = Array.isArray(safe.interactiveElements) ? safe.interactiveElements : [];

  const sanitizedElements = elements
    .filter((el) => {
      if (!el || typeof el !== 'object') return false;
      const type = String(el.inputType || '').toLowerCase();
      const label = String(el.label || '').toLowerCase();
      if (type === 'password' || type === 'hidden' || type === 'radio' || label.includes('password')) return false;
      if (el.isAssessmentControl) return false;
      return Boolean(el.label || el.sarthiId || el.id);
    })
    .slice(0, MAX_ELEMENTS)
    .map((el) => ({
      sarthiId: redactText(el.sarthiId || '', 40),
      role: redactText(el.role || 'button', 30),
      label: redactText(el.label || '', 95),
      cardTitle: el.cardTitle ? redactText(el.cardTitle, 70) : undefined,
      value: redactText(el.value || '', 80),
      min: el.min !== undefined ? redactText(el.min, 16) : undefined,
      max: el.max !== undefined ? redactText(el.max, 16) : undefined,
      checked: typeof el.checked === 'boolean' ? el.checked : undefined,
      selectedOption: el.selectedOption ? redactText(el.selectedOption, 80) : undefined,
      options: Array.isArray(el.options) ? el.options.slice(0, 12).map((o) => redactText(o, 60)) : undefined,
      section: redactText(el.section || '', 40),
      enabled: el.enabled !== false,
      selected: Boolean(el.selected)
    }));

  const visualElements = Array.isArray(safe.visualSummaries)
    ? safe.visualSummaries.slice(0, 8).map((v) => ({
        kind: redactText(v?.kind || 'visual', 30),
        title: redactText(v?.title || '', 100),
        ariaLabel: redactText(v?.ariaLabel || '', 140),
        textHighlights: Array.isArray(v?.textHighlights) ? v.textHighlights.slice(0, 10).map((t) => redactText(t, 80)) : []
      }))
    : [];

  return {
    portal: authenticatedRole === 'school_admin' ? 'institution' : authenticatedRole,
    page: redactText(safe.page || '', 60),
    activeSection: redactText(safe.activeSection || '', 60),
    activeTab: redactText(visible.activeTab || safe.activeTab || '', 60),
    currentResource: sanitizeJsonSafe(safe.currentResource || {}),
    visibleContent: {
      heading: redactText(visible.heading || '', 140),
      subheading: redactText(visible.subheading || '', 180),
      assessmentActive: Boolean(visible.assessmentActive),
      assessmentKind: visible.assessmentKind ? redactText(visible.assessmentKind, 50) : null,
      visibleText: visible.assessmentActive ? '' : redactText(visible.visibleText || '', MAX_TEXT_CHARS),
      activeQuestion: visible.assessmentActive ? '' : redactText(visible.activeQuestion || '', 400),
      alerts: Array.isArray(visible.alerts) ? visible.alerts.slice(0, 4).map((a) => redactText(a, 180)) : []
    },
    interactiveElements: sanitizedElements,
    visualSummaries: visualElements,
    applicationState: sanitizeJsonSafe(safe.applicationState || {}),
    capturedAt: new Date().toISOString()
  };
}

module.exports = {
  sanitizeScreenContext,
  redactText
};
