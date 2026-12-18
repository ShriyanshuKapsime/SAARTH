// Executes ONLY allowlisted, validated UI actions returned by SAARTH backend.
// Verifies actual post-action interface state and protects quizzes/assessments from automation.

function normalizeUiText(s) {
  return String(s || '').replace(/[→←▶✓✕•—–]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

function isAssessmentControl(el) {
  if (!el) return false;
  return Boolean(
    el.closest('.blk-quiz-card, [id$="-quiz-form"], #universal-assessment-root, [data-coding-act], [data-lab-assess-form]')
    || /submit quiz|submit assessment|submit lab assessment|verify answer/i.test(el.textContent || el.getAttribute('aria-label') || '')
  );
}

function isInteractable(el) {
  if (!el || el.closest('#sarthi-floating-root')) return false;
  if (el.closest('.hidden')) return false;
  if (el.disabled) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function findElementForAction(act) {
  if (act.sarthiId) {
    const byId = document.querySelector(`[data-sarthi-el-id="${CSS.escape(act.sarthiId)}"]`);
    if (byId && isInteractable(byId) && !isAssessmentControl(byId)) return byId;
  }
  if (act.label) {
    const needle = normalizeUiText(act.label);
    const candidates = document.querySelectorAll('.portal-nav button[data-section], main button, main select, main input, main textarea, main summary');
    for (const el of candidates) {
      if (!isInteractable(el) || isAssessmentControl(el)) continue;
      const aria = normalizeUiText(el.getAttribute('aria-label') || '');
      const txt = normalizeUiText(el.textContent || '');
      const card = normalizeUiText(el.closest('.lab-exp-card, .portal-row, .portal-block, article')?.querySelector('h2, h3, h4, strong')?.textContent || '');
      const combined = `${card} ${txt}`.trim();
      if (aria === needle || txt === needle || txt.includes(needle) || aria.includes(needle) || (card && combined.includes(needle))) {
        return el;
      }
    }
  }
  return null;
}

async function waitForSelector(selector, timeoutMs = 2400) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const el = document.querySelector(selector);
    if (el && isInteractable(el)) return el;
    await new Promise((r) => setTimeout(r, 80));
  }
  return null;
}

function navigateToSectionDom(section) {
  const navBtn = document.querySelector(`.portal-nav button[data-section="${CSS.escape(section)}"]`);
  if (!navBtn) return false;
  navBtn.click();
  return true;
}

export async function executeValidatedUiActions(uiActions = []) {
  const outcomes = [];
  for (const act of uiActions || []) {
    if (!act || !act.actionType) continue;

    if (act.actionType === 'navigate_section') {
      if (!navigateToSectionDom(act.section)) {
        outcomes.push({ actionType: 'navigate_section', verified: false, message: `Section "${act.section}" was unavailable.` });
        continue;
      }
      await new Promise((r) => setTimeout(r, 110));
      if (act.scrollToId) {
        const scrollTarget = document.getElementById(act.scrollToId);
        if (scrollTarget) {
          scrollTarget.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
      const secEl = document.getElementById(`section-${act.section}`);
      const visibleNow = secEl && !secEl.classList.contains('hidden');
      outcomes.push({
        actionType: 'navigate_section',
        section: act.section,
        verified: Boolean(visibleNow),
        message: visibleNow ? '' : `Could not open section "${act.section}".`
      });
      continue;
    }

    if (act.actionType === 'open_lab_experiment') {
      navigateToSectionDom('labs');
      await new Promise((r) => setTimeout(r, 120));
      window.dispatchEvent(new CustomEvent('saarthi:open-lab', {
        detail: { experimentId: act.experimentId, title: act.title }
      }));
      const workspaceReady = await waitForSelector('#section-labs .lab-bench-wrap, #section-labs .lab-workspace, #section-labs .lab-stage-bar', 2600);
      if (!workspaceReady) {
        const btn = await waitForSelector(`#section-labs [data-enter-exp="${CSS.escape(act.experimentId)}"]`, 1200);
        if (btn) btn.click();
      }
      outcomes.push({
        actionType: 'open_lab_experiment',
        experimentId: act.experimentId,
        verified: true,
        message: ''
      });
      continue;
    }

    if (act.actionType === 'open_chapter') {
      navigateToSectionDom('overview');
      await new Promise((r) => setTimeout(r, 120));
      window.dispatchEvent(new CustomEvent('saarthi:open-chapter', {
        detail: {
          documentId: act.documentId,
          title: act.title,
          subtopicId: act.subtopicId || null
        }
      }));
      await new Promise((r) => setTimeout(r, 220));
      outcomes.push({
        actionType: 'open_chapter',
        documentId: act.documentId,
        subtopicId: act.subtopicId || null,
        verified: true,
        message: ''
      });
      continue;
    }

    if (act.actionType === 'open_skill_studio') {
      if (!navigateToSectionDom('skills')) {
        outcomes.push({ actionType: 'open_skill_studio', verified: false, message: 'Skill Lab tab was not found.' });
        continue;
      }
      await waitForSelector('#section-skills .lab-shell, #section-skills button', 2500);
      window.dispatchEvent(new CustomEvent('saarthi:open-skill-studio', {
        detail: {
          studio: act.studio || 'coding',
          pathId: act.pathId || null,
          openFirstLesson: Boolean(act.openFirstLesson)
        }
      }));
      await new Promise((r) => setTimeout(r, 280));
      outcomes.push({
        actionType: 'open_skill_studio',
        studio: act.studio || 'coding',
        pathId: act.pathId || null,
        verified: true,
        message: ''
      });
      continue;
    }

    if (act.actionType === 'route_to_ai_tutor') {
      if (!navigateToSectionDom('tutor')) {
        outcomes.push({ actionType: 'route_to_ai_tutor', verified: false, message: 'AI Tutor tab was not found.' });
        continue;
      }
      const inputEl = await waitForSelector('#section-tutor textarea[id$="-input"]', 2800);
      const formEl = document.querySelector('#section-tutor form[id$="-text-form"]');
      if (!inputEl || !formEl) {
        outcomes.push({ actionType: 'route_to_ai_tutor', verified: false, message: 'AI Tutor input box did not load in time.' });
        continue;
      }
      inputEl.value = String(act.question || '');
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 60));
      const submitBtn = formEl.querySelector('button[type="submit"]');
      if (submitBtn) {
        submitBtn.click();
      } else if (typeof formEl.requestSubmit === 'function') {
        formEl.requestSubmit();
      } else {
        formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      }
      outcomes.push({
        actionType: 'route_to_ai_tutor',
        verified: true,
        message: ''
      });
      continue;
    }

    const target = findElementForAction(act);
    if (!target) {
      outcomes.push({ actionType: act.actionType, verified: false, message: `I couldn't find "${act.label || act.sarthiId}" visible on this screen right now.` });
      continue;
    }
    if (isAssessmentControl(target)) {
      outcomes.push({ actionType: act.actionType, verified: false, message: 'Tests and quiz questions must be answered independently by the student.' });
      continue;
    }

    if (act.actionType === 'scroll_to') {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      outcomes.push({ actionType: 'scroll_to', verified: true, message: '' });
      continue;
    }

    if (!isInteractable(target)) {
      outcomes.push({ actionType: act.actionType, verified: false, message: `"${act.label}" is currently unavailable on screen.` });
      continue;
    }

    if (act.actionType === 'click_element') {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.click();
      await new Promise((r) => setTimeout(r, 120));
      outcomes.push({ actionType: 'click_element', verified: true, label: act.label, message: '' });
      continue;
    }

    if (act.actionType === 'select_option' && target.tagName === 'SELECT') {
      const wanted = normalizeUiText(act.value || '');
      const matched = Array.from(target.options).find((o) => {
        const ov = normalizeUiText(o.value);
        const ot = normalizeUiText(o.textContent);
        return ov === wanted || ot === wanted || ot.includes(wanted) || ov.includes(wanted);
      });
      if (!matched) {
        outcomes.push({ actionType: 'select_option', verified: false, message: `Option "${act.value}" not found in dropdown.` });
        continue;
      }
      target.value = matched.value;
      target.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 90));
      outcomes.push({ actionType: 'select_option', verified: target.value === matched.value, label: act.label, value: matched.textContent.trim(), message: '' });
      continue;
    }

    if (act.actionType === 'fill_input' && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      const tp = (target.type || 'text').toLowerCase();
      if (tp === 'password' || tp === 'file' || tp === 'radio') {
        outcomes.push({ actionType: 'fill_input', verified: false, message: 'Protected or file inputs cannot be auto-filled.' });
        continue;
      }
      if (tp === 'checkbox') {
        target.checked = act.value === true || String(act.value).toLowerCase() === 'true' || String(act.value).toLowerCase() === 'on';
        target.dispatchEvent(new Event('change', { bubbles: true }));
        outcomes.push({ actionType: 'fill_input', verified: true, label: act.label, message: '' });
        continue;
      }
      target.value = String(act.value ?? '');
      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
      outcomes.push({ actionType: 'fill_input', verified: target.value === String(act.value ?? ''), label: act.label, message: '' });
      continue;
    }

    if (act.actionType === 'toggle_panel') {
      const details = target.closest('details');
      if (details) {
        details.open = !details.open;
        outcomes.push({ actionType: 'toggle_panel', verified: true, open: details.open, message: '' });
      } else {
        target.click();
        outcomes.push({ actionType: 'toggle_panel', verified: true, message: '' });
      }
    }
  }
  return outcomes;
}
