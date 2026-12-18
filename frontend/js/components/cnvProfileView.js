import { apiRequest } from '../services/apiClient.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getSupportBadge(dim) {
  const status = dim.evidenceStatus || (dim.learningSupportNeedIndex == null ? 'insufficient_evidence' : 'provisional_sufficient');
  const lsni = dim.learningSupportNeedIndex ?? dim.supportNeedIndex;

  if (status === 'insufficient_evidence' || lsni === null || lsni === undefined) {
    return { label: 'Pending', pillCls: 'cnv-pill--pending', scoreText: 'Pending', meterPct: 0 };
  }
  if (lsni >= 45) {
    return { label: 'Higher Support', pillCls: 'cnv-pill--higher', scoreText: `${lsni}/100`, meterPct: lsni };
  }
  if (lsni >= 22) {
    return { label: 'Mild Support', pillCls: 'cnv-pill--mild', scoreText: `${lsni}/100`, meterPct: lsni };
  }
  return { label: 'Minimal Support', pillCls: 'cnv-pill--minimal', scoreText: `${lsni}/100`, meterPct: Math.max(8, lsni) };
}

function formatConfidenceAndStatus(dim) {
  const confPct = Math.round(((dim.evidenceConfidence ?? dim.confidence) || 0) * 100);
  const tasks = (dim.supportingTaskIds || []).length;
  return `Confidence ${confPct}%${tasks ? ` · ${tasks} task${tasks > 1 ? 's' : ''}` : ''}`;
}

/**
 * Translucent representative SVG artwork per CNV dimension (1–12)
 * so every card visually communicates its cognitive area without clutter.
 */
function getCnvWatermarkSvg(dimensionId) {
  const id = Number(dimensionId);
  const paths = {
    // 1. Phonological Processing: Acoustic waveform & ear arc
    1: '<path d="M4 18v-4M9 22V10M14 26V6M19 21V11M24 17v-2M28 19v-6" stroke-width="2.2"/><path d="M12 4a12 12 0 0 1 16 12" stroke-width="1.4" stroke-dasharray="2 2"/>',
    // 2. Language Comprehension: Twin dialogue bubbles & clarity lines
    2: '<path d="M5 7h15a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H11l-5 4v-4H5a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3z" stroke-width="1.8"/><path d="M8 12h9M8 16h6" stroke-width="1.6"/>',
    // 3. Reading & Decoding: Open book + scanning lens
    3: '<path d="M3 6h8a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H3zM27 6h-8a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h9z" stroke-width="1.7"/><circle cx="21" cy="18" r="5" stroke-width="1.8"/><path d="m25 22 4 4" stroke-width="2"/>',
    // 4. Written Expression: Fountain nib & flowing manuscript lines
    4: '<path d="M18 4 26 12 13 25H5v-8L18 4z" stroke-width="1.7"/><path d="M15 7l8 8M4 28h24" stroke-width="1.7"/>',
    // 5. Numerical Processing: Grid + mathematical operators
    5: '<rect x="4" y="4" width="24" height="24" rx="4" stroke-width="1.7"/><path d="M16 4v24M4 16h24M8 10h4M10 8v4M20 10h4M8 22l4-4M12 22l-4-4M20 20h4M20 23h4" stroke-width="1.7"/>',
    // 6. Working Memory: Linked memory nodes
    6: '<circle cx="8" cy="10" r="4" stroke-width="1.8"/><circle cx="24" cy="9" r="3.5" stroke-width="1.8"/><circle cx="16" cy="23" r="4.5" stroke-width="1.8"/><path d="M11.5 11.8 20.5 9.8M10 13.6 13.5 19.2M22.2 12.2 18.6 19.2" stroke-width="1.6"/>',
    // 7. Attention Regulation: Concentric focus target rings
    7: '<circle cx="16" cy="16" r="12" stroke-width="1.6"/><circle cx="16" cy="16" r="7.5" stroke-width="1.7"/><circle cx="16" cy="16" r="3" stroke-width="2"/><path d="M16 2v4M16 26v4M2 16h4M26 16h4" stroke-width="1.6"/>',
    // 8. Executive Function: Stepped roadmap & compass
    8: '<circle cx="22" cy="10" r="6" stroke-width="1.7"/><polygon points="22,6 24,10 22,14 20,10" stroke-width="1.4"/><path d="M4 25h8v-6h6v-5h4" stroke-width="2"/>',
    // 9. Processing Speed & Automaticity: Chronometer / speed arcs
    9: '<circle cx="16" cy="17" r="10" stroke-width="1.8"/><path d="M16 17 21 12M13 4h6M16 4v3M4 12h4M3 17h3" stroke-width="1.8"/>',
    // 10. Fluid Reasoning & Transfer: Interlocking pattern tiles
    10: '<rect x="4" y="4" width="10" height="10" rx="2" stroke-width="1.7"/><rect x="18" y="4" width="10" height="10" rx="2" stroke-width="1.7" stroke-dasharray="2.5 2"/><rect x="4" y="18" width="10" height="10" rx="2" stroke-width="1.7"/><polygon points="23,17 29,28 17,28" stroke-width="1.7"/>',
    // 11. Visual-Spatial Processing: Isometric 3D cube wireframe
    11: '<polygon points="16,3 27,9.5 27,22.5 16,29 5,22.5 5,9.5" stroke-width="1.7"/><path d="M5 9.5 16 16 27 9.5M16 16v13" stroke-width="1.6"/>',
    // 12. Sensory & Access Support: Light prism beam & waves
    12: '<polygon points="14,5 25,25 3,25" stroke-width="1.7"/><path d="M2 15h8M20 13l9-3M21 16l9 0M20 19l9 3" stroke-width="1.6"/>'
  };

  return `<svg class="cnv-card-watermark" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[id] || paths[7]}</svg>`;
}

function summarizeConciseInsight(dim) {
  const recs = dim.recommendedAdaptations || dim.supportRecommendations || [];
  if (recs.length && recs[0]) return recs[0];
  return dim.educationalInterpretation || 'Calibrated Stage 1 learning support signal.';
}

/**
 * Shared Stage 1 EF-CSE 12-CNV Profile renderer for Student, Teacher Review, and Parent Portal.
 */
export function renderCnvProfilePanel(container, profileData, {
  role = 'student',
  studentId = null,
  onReviewSaved = null
} = {}) {
  if (!container) return;

  if (!profileData) {
    container.innerHTML = '<div class="portal-block"><p class="form-hint">Complete the Stage 1 assessment to view your 12 learning dimensions.</p></div>';
    return;
  }

  const dims = role === 'student'
    ? (profileData.demoDimensions || [])
    : (profileData.dimensions || []);

  const completion = profileData.assessmentCompletionStatus || profileData.completionStatus || 'not_started';
  const teacherRev = profileData.teacherReview || { status: 'pending' };
  const parentRev = profileData.parentReview || { status: 'pending' };
  const supportPlan = (profileData.learningSupportPlan || []).slice(0, 3);

  const reviewBannerHtml = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:0.65rem; flex-wrap:wrap;">
      <div>
        <strong style="font-size:1.02rem;">12 Cognitive &amp; Access Dimensions</strong>
        ${profileData.studentInfo ? `
          <div class="form-hint">
            ${escapeHtml(profileData.studentInfo.fullName)}
            ${profileData.studentInfo.gradeOrCourse ? ` · ${escapeHtml(profileData.studentInfo.gradeOrCourse)}` : ''}
          </div>` : ''}
      </div>
      <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
        <span class="status-badge ${completion === 'completed' ? 'status-badge--active' : 'status-badge--warning'}">
          ${completion === 'completed' ? 'Profile Ready' : escapeHtml(completion)}
        </span>
        <span class="status-badge ${teacherRev.status === 'reviewed' ? 'status-badge--active' : 'status-badge--warning'}">
          ${teacherRev.status === 'reviewed' ? 'Teacher Verified' : 'Teacher Review Pending'}
        </span>
        <span class="status-badge ${parentRev.status === 'acknowledged' ? 'status-badge--active' : 'status-badge--warning'}">
          ${parentRev.status === 'acknowledged' ? 'Parent Acknowledged' : 'Parent Pending'}
        </span>
      </div>
    </div>
  `;

  if (role === 'student' && !dims.length) {
    const s = profileData.summary || {};
    container.innerHTML = `
      <div class="portal-block stack-sm">
        ${reviewBannerHtml}
        <p>${escapeHtml(s.headline || 'Your Stage 1 learning preferences are active across your lessons.')}</p>
      </div>
    `;
    return;
  }

  const cardsHtml = dims.map((dim) => {
    const badge = getSupportBadge(dim);
    const pEv = dim.performanceEvidence;
    const bEv = dim.behavioralEvidence;
    const lEv = dim.learningResponseEvidence;

    const evidenceParts = [];
    if (pEv?.observationCount) evidenceParts.push(`Direct P=${Math.round((pEv.score01 || 0) * 100)}%`);
    if (bEv?.observationCount) evidenceParts.push(`Process B=${Math.round((bEv.score01 || 0) * 100)}%`);
    if (lEv?.observationCount) evidenceParts.push(`Response L=${Math.round((lEv.score01 || 0) * 100)}%`);
    if (dim.excludedObservations?.length && role !== 'student') {
      evidenceParts.push(`Excluded: ${dim.excludedObservations[0].reason}`);
    }

    const conciseText = summarizeConciseInsight(dim);

    return `
      <article class="cnv-card">
        ${getCnvWatermarkSvg(dim.dimensionId)}
        <div class="cnv-card-head">
          <div class="cnv-card-title-row">
            <div class="cnv-card-title">${dim.dimensionId}. ${escapeHtml(dim.name)}</div>
            <span class="cnv-support-pill ${badge.pillCls}">${escapeHtml(badge.label)}</span>
          </div>
          <div class="cnv-score-box">
            <span class="cnv-score-num">LSNI ${escapeHtml(badge.scoreText)}</span>
            ${dim.isSupportDimensionOnly ? '<span class="cnv-chip">Access</span>' : ''}
          </div>
        </div>
        <div class="cnv-meter" aria-hidden="true">
          <div class="cnv-meter-fill" style="width:${badge.meterPct}%;"></div>
        </div>
        <p class="cnv-takeaway">${escapeHtml(conciseText)}</p>
        <details class="cnv-meta-foot">
          <summary style="cursor:pointer;">${escapeHtml(formatConfidenceAndStatus(dim))}</summary>
          <div style="margin-top:0.28rem;">${escapeHtml(dim.definition || '')}</div>
          ${evidenceParts.length ? `<div style="margin-top:0.2rem;">${escapeHtml(evidenceParts.join(' · '))}</div>` : ''}
        </details>
      </article>
    `;
  }).join('');

  const canReview = (role === 'teacher' || role === 'parent') && studentId && completion === 'completed';
  const currentReviewObj = role === 'teacher' ? teacherRev : parentRev;

  container.innerHTML = `
    <div class="stack-md">
      ${reviewBannerHtml}

      ${role !== 'student' && supportPlan.length ? `
        <div class="portal-callout stack-sm">
          <strong>Key Classroom &amp; Home Adaptations</strong>
          <ul class="portal-bullet-list">
            ${supportPlan.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
          </ul>
        </div>
      ` : ''}

      <div class="cnv-12-grid">
        ${cardsHtml}
      </div>

      ${canReview ? `
        <form class="cnv-review-form portal-callout stack-sm">
          <h4>${role === 'teacher' ? 'Teacher Verification & Review Note' : 'Parent / Guardian Acknowledgement'}</h4>
          <p class="form-hint">
            Support indices above are read-only.
            ${currentReviewObj.reviewedAt ? `Last saved by ${escapeHtml(currentReviewObj.reviewerName || role)} on ${new Date(currentReviewObj.reviewedAt).toLocaleDateString()}.` : ''}
          </p>
          <div class="form-field">
            <label class="form-label">${role === 'teacher' ? 'Teacher Note (Optional)' : 'Parent Note (Optional)'}</label>
            <textarea name="notes" class="form-input" rows="2" placeholder="${role === 'teacher' ? 'Add observation notes...' : 'Add context from home study...'}">${escapeHtml(currentReviewObj.notes || '')}</textarea>
          </div>
          <div style="display:flex; gap:0.5rem; align-items:center; flex-wrap:wrap;">
            <button type="submit" class="btn btn--primary btn--sm">
              ${role === 'teacher'
                ? (teacherRev.status === 'reviewed' ? 'Update Teacher Verification' : 'Verify & Acknowledge Profile')
                : (parentRev.status === 'acknowledged' ? 'Update Acknowledgement' : 'Acknowledge Learning Profile')}
            </button>
            <span class="cnv-review-feedback form-hint"></span>
          </div>
        </form>
      ` : ''}
    </div>
  `;

  const reviewForm = container.querySelector('.cnv-review-form');
  if (reviewForm && studentId) {
    reviewForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fb = reviewForm.querySelector('.cnv-review-feedback');
      const notes = reviewForm.querySelector('textarea[name="notes"]').value.trim();
      try {
        const res = await apiRequest(`/assessments/profile/${studentId}/review`, {
          method: 'PATCH',
          body: JSON.stringify({ notes })
        });
        if (fb) fb.textContent = res.message || 'Saved.';
        if (onReviewSaved) await onReviewSaved(res.data);
      } catch (err) {
        if (fb) fb.textContent = err.message;
      }
    });
  }
}
