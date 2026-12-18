// Collects visible DOM + Accessibility attributes + SVG/Canvas visual summaries + AppState.
// Never collects passwords, auth tokens, hidden fields, quiz answer options, or Sarthi's own widget DOM.

export function setSarthiAppState(sliceKey, payload) {
  if (!window.__SAARTHI_APP_STATE__) window.__SAARTHI_APP_STATE__ = {};
  window.__SAARTHI_APP_STATE__[sliceKey] = payload;
  window.dispatchEvent(new CustomEvent('saarthi:context-changed', { detail: { sliceKey } }));
}

function isVisible(el) {
  if (!el || el.closest('#sarthi-floating-root')) return false;
  if (el.closest('.hidden')) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function accessibleLabelFor(el) {
  const aria = el.getAttribute('aria-label');
  if (aria) return aria.trim();
  if (el.id) {
    const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (lbl?.textContent) return lbl.textContent.trim();
  }
  if (el.tagName === 'SELECT' || el.tagName === 'INPUT') {
    const wrap = el.closest('.form-field, label, div')?.querySelector('label, span, strong');
    if (wrap?.textContent && wrap !== el) return wrap.textContent.trim();
  }
  return (el.textContent || el.getAttribute('placeholder') || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
}

function detectAssessmentContext(activeSec, appState) {
  if (!activeSec) return { active: false, kind: null };
  const dlStage = appState?.digitalLab?.currentStage;
  if (dlStage === 'assessment') return { active: true, kind: 'digital_lab_assessment' };
  if (activeSec.querySelector('[id$="-quiz-form"], .blk-quiz-card')) {
    const qForm = activeSec.querySelector('[id$="-quiz-form"]');
    if (qForm && isVisible(qForm)) return { active: true, kind: 'subtopic_quiz' };
  }
  if (activeSec.querySelector('#universal-assessment-root form, .assess-prompt, .assess-option')) {
    const aEl = activeSec.querySelector('#universal-assessment-root form, .assess-prompt');
    if (aEl && isVisible(aEl)) return { active: true, kind: 'stage1_assessment' };
  }
  if (activeSec.querySelector('[data-coding-act]')) {
    const cEl = activeSec.querySelector('[data-coding-act]');
    if (cEl && isVisible(cEl)) return { active: true, kind: 'coding_check_activity' };
  }
  return { active: false, kind: null };
}

function isAssessmentDomElement(el) {
  return Boolean(
    el.closest('.blk-quiz-card, [id$="-quiz-form"], #universal-assessment-root, [data-coding-act], [data-lab-assess-form]')
    || /submit quiz|submit assessment|submit lab assessment|verify answer/i.test(el.textContent || el.getAttribute('aria-label') || '')
  );
}

export function collectScreenContext(user) {
  const activeSec = document.querySelector('.portal-section:not(.hidden)') || document.querySelector('main');
  const activeSectionId = activeSec?.id ? activeSec.id.replace(/^section-/, '') : 'overview';
  const appState = window.__SAARTHI_APP_STATE__ || {};
  const assessmentState = detectAssessmentContext(activeSec, appState);

  const headingEl = activeSec?.querySelector('h1, h2, h3');
  const heading = headingEl ? headingEl.textContent.replace(/\s+/g, ' ').trim() : document.title;

  const activeTabEl = activeSec?.querySelector('[aria-current="page"], .is-active, .lab-chip--active');
  const activeTab = activeTabEl ? activeTabEl.textContent.replace(/\s+/g, ' ').trim() : '';

  const questionEl = activeSec?.querySelector('.blk-quiz-card, .assess-prompt, .portal-callout');
  const activeQuestion = assessmentState.active
    ? '[Assessment question hidden from Sarthi — students complete tests independently]'
    : (questionEl ? questionEl.textContent.replace(/\s+/g, ' ').trim().slice(0, 380) : '');

  const alerts = Array.from(activeSec?.querySelectorAll('.alert:not(.hidden)') || [])
    .map((a) => a.textContent.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 3);

  // Extract visible readable text inside active workspace cleanly (exclude live test questions)
  const textBlocks = [];
  if (activeSec && !assessmentState.active) {
    const candidates = activeSec.querySelectorAll('h1, h2, h3, h4, p, li, .lab-stage-card, .skill-guide-card, .portal-row');
    for (const c of candidates) {
      if (!isVisible(c) || isAssessmentDomElement(c)) continue;
      const t = c.textContent.replace(/\s+/g, ' ').trim();
      if (t && t.length > 2) textBlocks.push(t);
      if (textBlocks.join(' ').length > 1500) break;
    }
  }

  // Annotate visible interactive controls across tabs, buttons, selects, sliders, checkboxes & inputs
  const interactiveElements = [];
  let seq = 1;
  const controlNodes = document.querySelectorAll('.portal-nav button[data-section], main button, main a, main input, main select, main textarea, main summary');
  for (const el of controlNodes) {
    if (!isVisible(el) && !el.dataset.section) continue;
    if (el.tagName === 'INPUT') {
      const tp = (el.type || 'text').toLowerCase();
      if (tp === 'password' || tp === 'hidden' || tp === 'file' || tp === 'radio') continue;
    }
    const assessmentCtrl = isAssessmentDomElement(el);
    if (assessmentCtrl) continue; // Keep assessment answer controls strictly off-limits

    const label = accessibleLabelFor(el);
    if (!label) continue;

    const sarthiId = `s_${seq++}`;
    el.setAttribute('data-sarthi-el-id', sarthiId);

    const tp = (el.type || '').toLowerCase();
    const role = el.dataset.section
      ? 'nav_tab'
      : (el.tagName === 'SELECT' ? 'select'
        : (el.tagName === 'INPUT' && tp === 'range' ? 'slider'
          : (el.tagName === 'INPUT' && tp === 'checkbox' ? 'checkbox'
            : (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ? 'textbox' : 'button'))));

    const cardWrap = el.closest('.lab-exp-card, .portal-row, .portal-block, article, .lab-panel-card');
    const cardHeadingEl = cardWrap?.querySelector('h2, h3, h4, strong');
    const cardTitle = cardHeadingEl && cardHeadingEl !== el
      ? cardHeadingEl.textContent.replace(/\s+/g, ' ').trim().slice(0, 65)
      : '';
    const cleanLabel = label.replace(/\s+/g, ' ').trim().slice(0, 65);
    const enrichedLabel = cardTitle && !cleanLabel.toLowerCase().includes(cardTitle.toLowerCase().slice(0, 14))
      ? `${cardTitle} — ${cleanLabel}`
      : cleanLabel;

    const item = {
      sarthiId,
      role,
      label: enrichedLabel.slice(0, 95),
      cardTitle: cardTitle || undefined,
      section: activeSectionId,
      enabled: !el.disabled,
      selected: el.getAttribute('aria-current') === 'page' || el.classList.contains('is-active') || el.classList.contains('lab-chip--active')
    };

    if (el.tagName === 'SELECT') {
      item.selectedOption = el.options[el.selectedIndex]?.text || el.value || '';
      item.options = Array.from(el.options).slice(0, 12).map((o) => o.textContent.trim());
    } else if (role === 'slider') {
      item.min = el.min || '0';
      item.max = el.max || '100';
      item.value = String(el.value ?? '');
    } else if (role === 'checkbox') {
      item.checked = Boolean(el.checked);
    } else if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      item.inputType = el.type || 'text';
      item.value = String(el.value || '').slice(0, 70);
    }

    interactiveElements.push(item);
    if (interactiveElements.length >= 45) break;
  }

  // Extract visual SVG/Canvas summaries without sending raw image bytes unnecessarily
  const visualSummaries = [];
  if (activeSec && !assessmentState.active) {
    const visuals = activeSec.querySelectorAll('svg[role="img"], svg.lab-bench-svg, canvas');
    for (const v of visuals) {
      if (!isVisible(v)) continue;
      const aria = v.getAttribute('aria-label') || '';
      const texts = Array.from(v.querySelectorAll('text'))
        .map((t) => t.textContent.trim())
        .filter(Boolean)
        .slice(0, 8);
      visualSummaries.push({
        kind: v.tagName.toLowerCase(),
        title: aria || 'Interactive Visual Diagram / Chart',
        ariaLabel: aria,
        textHighlights: texts
      });
      if (visualSummaries.length >= 6) break;
    }
  }

  return {
    portal: user?.activeRole === 'school_admin' ? 'institution' : (user?.activeRole || 'student'),
    page: window.location.pathname,
    activeSection: activeSectionId,
    activeTab,
    visibleContent: {
      heading,
      activeTab,
      activeQuestion,
      assessmentActive: assessmentState.active,
      assessmentKind: assessmentState.kind,
      alerts,
      visibleText: textBlocks.join(' | ').slice(0, 1600)
    },
    interactiveElements,
    visualSummaries,
    applicationState: appState
  };
}
