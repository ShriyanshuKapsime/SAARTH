import { apiRequest } from '../services/apiClient.js';
import { renderLearningBlockContent, bindBlockInteractions } from './blockRenderers.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const CNV_DIMENSION_LABELS = [
  ['phonologicalProcessing', '1. Phonological Processing'],
  ['languageComprehension', '2. Language Comprehension'],
  ['readingAndDecoding', '3. Reading and Decoding'],
  ['writtenExpression', '4. Written Expression'],
  ['numericalProcessing', '5. Numerical Processing'],
  ['workingMemory', '6. Working Memory'],
  ['attentionRegulation', '7. Attention Regulation'],
  ['executiveFunction', '8. Executive Function'],
  ['processingSpeedAndAutomaticity', '9. Processing Speed & Automaticity'],
  ['fluidReasoningAndTransfer', '10. Fluid Reasoning & Transfer'],
  ['visualSpatialProcessing', '11. Visual-Spatial Processing'],
  ['sensoryAndAccessSupport', '12. Sensory & Access Support']
];

function render13ViewsWidget({ container, views, activeKey, onSelectView, bindEvidence }) {
  if (!views || !views.length) {
    container.innerHTML = '<p class="form-hint">No knowledge graph views generated yet.</p>';
    return;
  }
  const activeView = views.find((v) => v.key === activeKey) || views[0];

  container.innerHTML = `
    <div class="view-pills" role="group" aria-label="13 Pedagogical Knowledge Views">
      ${views.map((v) => `
        <button type="button" class="view-pill" data-view-key="${escapeHtml(v.key)}" aria-pressed="${String(v.key === activeView.key)}">
          ${escapeHtml(v.title)} (${v.stats.edgeCount + v.stats.itemCount})
        </button>
      `).join('')}
    </div>
    <div class="portal-block stack-sm">
      <div>
        <h4>${escapeHtml(activeView.title)} <span class="form-hint">(${escapeHtml(activeView.scope === 'subtopic' ? 'Subtopic Scope' : 'Chapter Scope')})</span></h4>
        <p class="form-hint">${escapeHtml(activeView.description)} · Canonical Concepts: ${activeView.stats.conceptCount} · Relationships: ${activeView.stats.edgeCount}${activeView.stats.crossSubtopicCount ? ` · Cross-Subtopic Links: ${activeView.stats.crossSubtopicCount}` : ''}</p>
      </div>
      ${activeView.canonicalConceptIds?.length ? `
        <div class="cnv-grid">
          ${activeView.canonicalConceptIds.map((cid) => `<span class="cnv-chip">${escapeHtml(cid)}</span>`).join('')}
        </div>` : ''}
      ${activeView.edges?.length ? `
        <div class="stack-sm">
          <strong>Relationships</strong>
          ${activeView.edges.map((ed) => `
            <div class="portal-row">
              <div>
                <span class="form-hint">[${escapeHtml(ed.fromType)}]</span> ${escapeHtml(ed.fromLabel)}
                → <strong>${escapeHtml(ed.relationType)}</strong> →
                <span class="form-hint">[${escapeHtml(ed.toType)}]</span> ${escapeHtml(ed.toLabel)}
                ${ed.isCrossSubtopic ? '<span class="status-badge status-badge--warning">Cross-Subtopic</span>' : ''}
              </div>
              <button type="button" class="btn btn--ghost btn--sm" data-ev-title="${escapeHtml(ed.relationType)}" data-ev-page="${ed.pageStart}" data-ev-method="canonical_graph" data-ev-conf="${ed.confidence ?? ''}" data-ev-text="${escapeHtml(ed.supportingText)}">p.${ed.pageStart}</button>
            </div>
          `).join('')}
        </div>` : '<p class="form-hint">No extracted relationships in this view for the selected scope.</p>'}
      ${activeView.structuredItems?.length ? `
        <div class="stack-sm">
          <strong>Linked Pedagogical Items (${activeView.structuredItems.length})</strong>
          ${activeView.structuredItems.map((it) => `
            <div class="portal-row">
              <div>
                <strong>${escapeHtml(it.title || it.caption || it.questionText || it.fact || 'Item')}</strong>
                ${it.expression ? ` <code>${escapeHtml(it.expression)}</code>` : ''}
                ${it.prompt ? `<div class="form-hint">Recall: ${escapeHtml(it.prompt)} — ${escapeHtml(it.answer || '')}</div>` : ''}
                ${it.differences?.length ? `<div class="form-hint">Differences: ${escapeHtml(it.differences.join(' | '))}</div>` : ''}
              </div>
              <span class="form-hint">p.${it.pageNumber || 1}</span>
            </div>
          `).join('')}
        </div>` : ''}
    </div>
  `;

  container.querySelectorAll('[data-view-key]').forEach((btn) => {
    btn.addEventListener('click', () => onSelectView(btn.dataset.viewKey));
  });
  bindEvidence(container);
}

/**
 * 3-Level PDF → Chapter Workspace → Subtopic Workspace Knowledge & Learning Block Manager.
 */
export function initDocumentManager({
  containerId,
  canUpload = true,
  roleMode = 'student',
  getClassOptions = () => []
}) {
  const root = document.getElementById(containerId);
  if (!root) return { refresh: async () => {} };

  root.innerHTML = `
    <div class="stack-md">
      <div id="${containerId}-alert" class="alert hidden" role="alert"></div>

      <!-- LEVEL 1: PDF Upload & Document List -->
      <div id="${containerId}-level-list" class="stack-md">
        ${canUpload ? `
        <form id="${containerId}-upload-form" class="card stack-sm" enctype="multipart/form-data">
          <h3>${roleMode === 'student' ? 'Upload PDF to Personal Library' : 'Upload Educational PDF (Chapter → Subtopics → Learning Blocks)'}</h3>
          <div class="auth-row-2">
            <div class="form-field">
              <label class="form-label" for="${containerId}-title">Document Title</label>
              <input id="${containerId}-title" class="form-input" name="title" type="text" placeholder="e.g., Chapter 8: Journey Inside the Atom" />
            </div>
            <div class="form-field">
              <label class="form-label" for="${containerId}-subject">Subject (Optional)</label>
              <input id="${containerId}-subject" class="form-input" name="subject" type="text" placeholder="Chemistry" />
            </div>
          </div>
          ${roleMode !== 'student' ? `
          <div class="auth-row-2">
            <div class="form-field">
              <label class="form-label" for="${containerId}-grade">Grade / Level (Optional)</label>
              <input id="${containerId}-grade" class="form-input" name="gradeOrLevel" type="text" placeholder="Class 9" />
            </div>
            <div class="form-field">
              <label class="form-label" for="${containerId}-curriculum">Curriculum / Board (Optional)</label>
              <input id="${containerId}-curriculum" class="form-input" name="curriculumOrSyllabus" type="text" placeholder="NCERT / CBSE" />
            </div>
          </div>
          <div class="form-field">
            <label class="form-label" for="${containerId}-classes">${roleMode === 'school_admin' ? 'Target Classes (Blank = Institution-Wide)' : 'Target Assigned Class'}</label>
            <select id="${containerId}-classes" class="form-select" name="targetClassIds" ${roleMode === 'teacher' ? 'required' : ''}></select>
          </div>` : ''}
          <div class="form-field">
            <label class="form-label" for="${containerId}-file">PDF File (max 15 MB)</label>
            <input id="${containerId}-file" class="form-input" name="document" type="file" accept=".pdf,application/pdf" required />
          </div>
          <label class="form-hint" style="display:inline-flex; align-items:center; gap:0.45rem; cursor:pointer;">
            <input id="${containerId}-allow-duplicate" name="allowDuplicate" type="checkbox" value="true" />
            <span>Allow uploading the same PDF again (testing)</span>
          </label>
          <button type="submit" class="btn btn--primary btn--sm">Upload &amp; Process Chapter</button>
        </form>` : ''}

        <div class="portal-block stack-sm">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem;">
            <h3>Processed Educational PDFs</h3>
            <button type="button" id="${containerId}-refresh-btn" class="btn btn--ghost btn--sm">Refresh Status</button>
          </div>
          <div id="${containerId}-list" class="portal-list">
            <p class="form-hint">No processed PDFs yet.</p>
          </div>
        </div>
      </div>

      <!-- LEVEL 2: CHAPTER WORKSPACE -->
      <div id="${containerId}-level-chapter" class="portal-block stack-md hidden">
        <div class="breadcrumb-bar">
          <div>
            <strong id="${containerId}-ch-breadcrumb">PDF → Chapter</strong>
            <div id="${containerId}-ch-meta" class="form-hint"></div>
          </div>
          <button type="button" id="${containerId}-back-to-pdfs" class="btn btn--ghost btn--sm">← All PDFs</button>
        </div>

        <div class="inspector-tabs" role="tablist" aria-label="Chapter Workspace Tabs">
          <button type="button" class="inspector-tab" data-ch-tab="overview" aria-selected="true">1. Chapter Overview</button>
          <button type="button" class="inspector-tab" data-ch-tab="subtopics" aria-selected="false">2. Subtopics</button>
          <button type="button" class="inspector-tab" data-ch-tab="graph" aria-selected="false">3. Chapter Knowledge Graph</button>
          <button type="button" class="inspector-tab" data-ch-tab="concepts" aria-selected="false">4. Canonical Concepts</button>
          <button type="button" class="inspector-tab" data-ch-tab="assessments" aria-selected="false">5. Chapter Assessments</button>
          <button type="button" class="inspector-tab" data-ch-tab="visuals" aria-selected="false">6. Visual Assets</button>
          <button type="button" class="inspector-tab" data-ch-tab="evidence" aria-selected="false">7. Source Evidence</button>
        </div>

        <div id="${containerId}-ch-overview" class="stack-sm">
          ${roleMode !== 'student' ? `
          <form id="${containerId}-review-form" class="inline-form">
            <div class="form-field">
              <label class="form-label" for="${containerId}-rev-subj">Subject</label>
              <input id="${containerId}-rev-subj" class="form-input" name="subject" type="text" />
            </div>
            <div class="form-field">
              <label class="form-label" for="${containerId}-rev-grade">Grade / Level</label>
              <input id="${containerId}-rev-grade" class="form-input" name="gradeOrLevel" type="text" />
            </div>
            <div class="form-field">
              <label class="form-label" for="${containerId}-rev-curr">Curriculum</label>
              <input id="${containerId}-rev-curr" class="form-input" name="curriculumOrSyllabus" type="text" />
            </div>
            <button type="submit" class="btn btn--secondary btn--sm">Save Metadata</button>
          </form>` : ''}
          <div id="${containerId}-ch-overview-body" class="stack-sm"></div>
        </div>
        <div id="${containerId}-ch-subtopics" class="stack-sm hidden"></div>
        <div id="${containerId}-ch-graph" class="stack-sm hidden"></div>
        <div id="${containerId}-ch-concepts" class="stack-sm hidden"></div>
        <div id="${containerId}-ch-assessments" class="stack-sm hidden"></div>
        <div id="${containerId}-ch-visuals" class="stack-sm hidden"></div>
        <div id="${containerId}-ch-evidence" class="stack-sm hidden"></div>
      </div>

      <!-- LEVEL 3: SUBTOPIC WORKSPACE -->
      <div id="${containerId}-level-subtopic" class="portal-block stack-md hidden">
        <div class="breadcrumb-bar">
          <div>
            <strong id="${containerId}-st-breadcrumb">PDF → Chapter → Subtopic</strong>
            <div id="${containerId}-st-meta" class="form-hint"></div>
          </div>
          <div style="display:flex; gap:0.45rem; align-items:center; flex-wrap:wrap;">
            <select id="${containerId}-st-switcher" class="form-select" aria-label="Switch subtopic"></select>
            <button type="button" id="${containerId}-back-to-chapter" class="btn btn--ghost btn--sm">← Chapter Workspace</button>
          </div>
        </div>

        <div class="inspector-tabs" role="tablist" aria-label="Subtopic Workspace Tabs">
          <button type="button" class="inspector-tab" data-st-tab="overview" aria-selected="true">1. Overview &amp; Explanation</button>
          <button type="button" class="inspector-tab" data-st-tab="blocks" aria-selected="false">2. Learning Blocks</button>
          <button type="button" class="inspector-tab" data-st-tab="graph" aria-selected="false">3. Knowledge Graph</button>
          <button type="button" class="inspector-tab" data-st-tab="concepts" aria-selected="false">4. Concept Mapping</button>
          <button type="button" class="inspector-tab" data-st-tab="assessments" aria-selected="false">5. Questions &amp; Assessments</button>
          <button type="button" class="inspector-tab" data-st-tab="visuals" aria-selected="false">6. Visual Assets</button>
          <button type="button" class="inspector-tab" data-st-tab="cognitive" aria-selected="false">7. Cognitive Demand</button>
          <button type="button" class="inspector-tab" data-st-tab="evidence" aria-selected="false">8. Source Evidence</button>
        </div>

        <div id="${containerId}-st-overview" class="stack-sm"></div>
        <div id="${containerId}-st-blocks" class="stack-sm hidden"></div>
        <div id="${containerId}-st-graph" class="stack-sm hidden"></div>
        <div id="${containerId}-st-concepts" class="stack-sm hidden"></div>
        <div id="${containerId}-st-assessments" class="stack-sm hidden"></div>
        <div id="${containerId}-st-visuals" class="stack-sm hidden"></div>
        <div id="${containerId}-st-cognitive" class="stack-sm hidden"></div>
        <div id="${containerId}-st-evidence" class="stack-sm hidden"></div>
      </div>
    </div>
  `;

  const alertEl = document.getElementById(`${containerId}-alert`);
  const listLevel = document.getElementById(`${containerId}-level-list`);
  const chapterLevel = document.getElementById(`${containerId}-level-chapter`);
  const subtopicLevel = document.getElementById(`${containerId}-level-subtopic`);
  const listEl = document.getElementById(`${containerId}-list`);

  let selectedDocId = null;
  let chapterPagesCache = [];
  let chapterViewsCache = [];
  let activeChapterViewKey = 'concept_hierarchy';
  let activeSubtopicViewKey = 'concept_hierarchy';

  function showAlert(type, msg) {
    alertEl.className = `alert alert--${type}`;
    alertEl.textContent = msg;
    alertEl.classList.remove('hidden');
  }

  function setLevel(level) {
    listLevel.classList.toggle('hidden', level !== 'list');
    chapterLevel.classList.toggle('hidden', level !== 'chapter');
    subtopicLevel.classList.toggle('hidden', level !== 'subtopic');
  }

  function switchChapterTab(tabName) {
    root.querySelectorAll('[data-ch-tab]').forEach((b) => {
      b.setAttribute('aria-selected', String(b.dataset.chTab === tabName));
    });
    ['overview', 'subtopics', 'graph', 'concepts', 'assessments', 'visuals', 'evidence'].forEach((t) => {
      document.getElementById(`${containerId}-ch-${t}`).classList.toggle('hidden', t !== tabName);
    });
  }

  function switchSubtopicTab(tabName) {
    root.querySelectorAll('[data-st-tab]').forEach((b) => {
      b.setAttribute('aria-selected', String(b.dataset.stTab === tabName));
    });
    ['overview', 'blocks', 'graph', 'concepts', 'assessments', 'visuals', 'cognitive', 'evidence'].forEach((t) => {
      document.getElementById(`${containerId}-st-${t}`).classList.toggle('hidden', t !== tabName);
    });
  }

  root.querySelectorAll('[data-ch-tab]').forEach((b) => b.addEventListener('click', () => switchChapterTab(b.dataset.chTab)));
  root.querySelectorAll('[data-st-tab]').forEach((b) => b.addEventListener('click', () => switchSubtopicTab(b.dataset.stTab)));
  document.getElementById(`${containerId}-back-to-pdfs`).addEventListener('click', () => setLevel('list'));
  document.getElementById(`${containerId}-back-to-chapter`).addEventListener('click', () => openChapterWorkspace(selectedDocId));

  function showEvidencePanel(targetContainerId, switchFn, pages, { title, pageNumber, method, confidence, supportingText }) {
    const pageObj = pages.find((p) => p.pageNumber === Number(pageNumber)) || pages[0];
    const evEl = document.getElementById(targetContainerId);
    evEl.innerHTML = `
      <div class="card stack-sm">
        <h4>Source Evidence: ${escapeHtml(title)}</h4>
        <div class="form-hint">Page ${escapeHtml(pageNumber)} · Method: ${escapeHtml(method || pageObj?.extractionMethod || 'native_pdf')} · Confidence: ${escapeHtml(confidence ?? 'N/A')}</div>
        ${supportingText ? `<p><strong>Supporting Excerpt:</strong> ${escapeHtml(supportingText)}</p>` : ''}
        <div>
          <strong>Original PDF Page ${escapeHtml(pageObj?.pageNumber || pageNumber)} Text:</strong>
          <pre style="white-space:pre-wrap; font-family:inherit; font-size:0.82rem; background:var(--bg-surface-warm); padding:0.75rem; border:1px solid var(--border-subtle); max-height:300px; overflow:auto;">${escapeHtml(pageObj?.rawText || 'Page text unavailable.')}</pre>
        </div>
      </div>
    `;
    switchFn('evidence');
  }

  function bindEvidence(container, targetEvId, switchFn, pages) {
    container.querySelectorAll('[data-ev-page]').forEach((btn) => {
      btn.addEventListener('click', () => showEvidencePanel(targetEvId, switchFn, pages, {
        title: btn.dataset.evTitle,
        pageNumber: btn.dataset.evPage,
        method: btn.dataset.evMethod,
        confidence: btn.dataset.evConf,
        supportingText: btn.dataset.evText
      }));
    });
  }

  function renderVisualAssetsList(visuals, docId) {
    if (!visuals.length) return '<p class="form-hint">No diagrams or structured tables extracted.</p>';
    return visuals.map((v) => {
      if (v.assetType === 'diagram') {
        return `
          <div class="portal-block stack-sm">
            <strong>${escapeHtml(v.caption)}</strong> <span class="form-hint">(p.${v.pageNumber})</span>
            ${v.description ? `<p class="form-hint">${escapeHtml(v.description)}</p>` : ''}
            ${v.labels?.length ? `<div class="form-hint">Labels: ${escapeHtml(v.labels.join(', '))}</div>` : ''}
            ${v.imageFilename ? `<img class="diagram-preview" src="/api/documents/${docId}/diagrams/${encodeURIComponent(v.imageFilename)}" alt="${escapeHtml(v.caption)}" loading="lazy" />` : ''}
          </div>
        `;
      }
      const headers = v.tableData?.headers || [];
      const rows = v.tableData?.rows || [];
      return `
        <div class="portal-block stack-sm">
          <strong>${escapeHtml(v.caption)}</strong> <span class="form-hint">(p.${v.pageNumber})</span>
          <table class="inspector-table">
            <thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
            <tbody>${rows.map((r) => `<tr>${r.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody>
          </table>
        </div>
      `;
    }).join('');
  }

  async function openChapterWorkspace(docId) {
    selectedDocId = docId;
    const [wsRes, viewsRes, pagesRes] = await Promise.all([
      apiRequest(`/documents/${docId}/chapter-workspace`),
      apiRequest(`/documents/${docId}/views`).catch(() => ({ data: { views: [] } })),
      apiRequest(`/documents/${docId}/pages`)
    ]);

    const { document: doc, chapter, subtopics, canonicalConcepts, assessments, experimentsAndActivities, visualAssets } = wsRes.data;
    chapterViewsCache = viewsRes.data.views || [];
    chapterPagesCache = pagesRes.data.pages || [];

    const chTitle = chapter?.title || doc.title;
    document.getElementById(`${containerId}-ch-breadcrumb`).textContent = `${doc.originalFilename || doc.title} → Chapter ${chapter?.chapterNumber || ''}: ${chTitle}`;
    const tel = doc.aiCallTelemetry;
    document.getElementById(`${containerId}-ch-meta`).textContent =
      `Status: ${doc.processingStatus} · Subject: ${chapter?.metadata?.subject || doc.educationalMetadata?.subject || 'Unconfirmed'} · Grade: ${chapter?.metadata?.gradeOrLevel || doc.educationalMetadata?.gradeOrLevel || 'Unconfirmed'} · Pages: ${doc.inspection?.pageCount || 0} (${doc.inspection?.pdfClassification || 'unknown'})${tel ? ` · AI Calls: ${tel.callsMade}/${tel.maxCallsAllowed} (${tel.totalTokens || 0} tokens)` : ''}`;

    // Tab 1: Chapter Overview
    const revSubj = document.getElementById(`${containerId}-rev-subj`);
    const revGrade = document.getElementById(`${containerId}-rev-grade`);
    const revCurr = document.getElementById(`${containerId}-rev-curr`);
    if (revSubj) revSubj.value = chapter?.metadata?.subject || doc.educationalMetadata?.subject || '';
    if (revGrade) revGrade.value = chapter?.metadata?.gradeOrLevel || doc.educationalMetadata?.gradeOrLevel || '';
    if (revCurr) revCurr.value = chapter?.metadata?.curriculumOrSyllabus || doc.educationalMetadata?.curriculumOrSyllabus || '';

    const vr = chapter?.validationReport;
    document.getElementById(`${containerId}-ch-overview-body`).innerHTML = `
      ${doc.lastError ? `<div class="alert alert--error">Pipeline Error: ${escapeHtml(doc.lastError)}</div>` : ''}
      ${vr ? `
        <div class="metric-strip">
          <div class="metric-item"><strong>${subtopics.length}</strong><span>Subtopics</span></div>
          <div class="metric-item"><strong>${canonicalConcepts.length}</strong><span>Canonical Concepts</span></div>
          <div class="metric-item"><strong>${vr.qualityScore}/100</strong><span>Quality (${escapeHtml(vr.status)})</span></div>
          <div class="metric-item"><strong>${assessments.length}</strong><span>Assessments</span></div>
        </div>` : ''}
      <div class="portal-block stack-sm">
        <h4>Chapter Learning Objectives</h4>
        ${(chapter?.learningObjectives || []).length
          ? chapter.learningObjectives.map((o) => `<div class="portal-row"><span>${escapeHtml(o.text)}</span><span class="form-hint">p.${o.pageNumber}</span></div>`).join('')
          : '<p class="form-hint">No explicit chapter learning objectives extracted.</p>'}
      </div>
      ${(vr?.issues || []).length ? `
        <div class="portal-block stack-sm">
          <h4>Extraction &amp; Validation Notes</h4>
          ${vr.issues.map((iss) => `<div class="portal-row"><span><strong>[${escapeHtml(iss.code)}]</strong> ${escapeHtml(iss.message)}</span><span class="form-hint">${iss.pageNumber ? `p.${iss.pageNumber}` : ''}</span></div>`).join('')}
        </div>` : ''}
    `;

    // Tab 2: Subtopics Grid (Navigation into Level 3 Subtopic Workspace)
    const stListEl = document.getElementById(`${containerId}-ch-subtopics`);
    if (!subtopics.length) {
      stListEl.innerHTML = '<p class="form-hint">No subtopics extracted yet. Try reprocessing the PDF.</p>';
    } else {
      stListEl.innerHTML = `
        <p class="form-hint">Select any subtopic to open its dedicated workspace (detailed explanation, subtopic knowledge graph, learning blocks, 12-CNV cognitive demand, assessments, and source evidence).</p>
        <div class="subtopic-grid">
          ${subtopics.map((st, idx) => `
            <div class="subtopic-card">
              <div class="stack-sm">
                <div style="display:flex; justify-content:space-between; gap:0.4rem;">
                  <strong>${escapeHtml(st.sectionCode ? `${st.sectionCode} ` : `${idx + 1}. `)}${escapeHtml(st.title)}</strong>
                  <span class="form-hint">pp. ${st.pageStart}–${st.pageEnd}</span>
                </div>
                <p class="form-hint">${escapeHtml(st.overview)}</p>
                <div class="cnv-grid">
                  <span class="cnv-chip">Concepts: ${st.conceptCount}</span>
                  <span class="cnv-chip">Blocks: ${st.blockCount}</span>
                  <span class="cnv-chip">Questions: ${st.questionCount}</span>
                  <span class="cnv-chip">Visuals: ${st.visualCount}</span>
                </div>
              </div>
              <button type="button" class="btn btn--primary btn--sm" data-open-subtopic="${escapeHtml(st.subtopicId)}">Open Subtopic Workspace →</button>
            </div>
          `).join('')}
        </div>
      `;
      stListEl.querySelectorAll('[data-open-subtopic]').forEach((btn) => {
        btn.addEventListener('click', () => openSubtopicWorkspace(docId, btn.dataset.openSubtopic));
      });
    }

    // Tab 3: Chapter Knowledge Graph (13 Views over Whole Chapter)
    const renderChGraph = () => {
      render13ViewsWidget({
        container: document.getElementById(`${containerId}-ch-graph`),
        views: chapterViewsCache,
        activeKey: activeChapterViewKey,
        onSelectView: (k) => { activeChapterViewKey = k; renderChGraph(); },
        bindEvidence: (el) => bindEvidence(el, `${containerId}-ch-evidence`, switchChapterTab, chapterPagesCache)
      });
    };
    renderChGraph();

    // Tab 4: Chapter Canonical Concepts
    const chConEl = document.getElementById(`${containerId}-ch-concepts`);
    chConEl.innerHTML = canonicalConcepts.length
      ? canonicalConcepts.map((c) => `
          <div class="portal-block stack-sm">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
              <div>
                <strong>${escapeHtml(c.title)}</strong>
                <span class="cnv-chip">${escapeHtml(c.conceptId)}</span>
                ${c.subtopicIds?.length > 1 ? `<span class="status-badge status-badge--warning">Shared across ${c.subtopicIds.length} subtopics</span>` : ''}
                <span class="status-badge">${escapeHtml(c.reviewStatus || 'unreviewed')}</span>
              </div>
              <div style="display:flex; gap:0.35rem;">
                ${roleMode !== 'student' ? `<button type="button" class="btn btn--secondary btn--sm" data-verify-concept="${escapeHtml(c.conceptId)}">Mark Verified</button>` : ''}
                ${c.primarySubtopicId ? `<button type="button" class="btn btn--ghost btn--sm" data-jump-sub="${escapeHtml(c.primarySubtopicId)}">Open Subtopic</button>` : ''}
              </div>
            </div>
            ${c.description ? `<p class="form-hint">${escapeHtml(c.description)}</p>` : ''}
            <div class="form-hint">Pages: ${c.pageStart}–${c.pageEnd}</div>
          </div>
        `).join('')
      : '<p class="form-hint">No canonical concepts extracted yet.</p>';

    chConEl.querySelectorAll('[data-jump-sub]').forEach((btn) => {
      btn.addEventListener('click', () => openSubtopicWorkspace(docId, btn.dataset.jumpSub));
    });
    chConEl.querySelectorAll('[data-verify-concept]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await apiRequest(`/documents/${docId}/review`, {
            method: 'PATCH',
            body: JSON.stringify({
              templateUpdates: [{ section: 'concepts', entityId: btn.dataset.verifyConcept, reviewStatus: 'verified', note: 'Verified in Chapter Concepts' }]
            })
          });
          showAlert('success', 'Concept verified across canonical graph and all 13 views.');
          await openChapterWorkspace(docId);
        } catch (err) {
          showAlert('error', err.message);
        }
      });
    });

    // Tab 5: Chapter Assessments
    const chAsEl = document.getElementById(`${containerId}-ch-assessments`);
    chAsEl.innerHTML = `
      <div class="portal-block stack-sm">
        <h4>Questions &amp; Assessments (${assessments.length})</h4>
        ${assessments.length ? assessments.map((q) => `
          <div class="portal-row">
            <div><span class="status-badge status-badge--warning">${escapeHtml(q.questionType)}</span> ${escapeHtml(q.questionText)}</div>
            <button type="button" class="btn btn--ghost btn--sm" data-ev-title="Question" data-ev-page="${q.pageNumber}" data-ev-method="${escapeHtml(q.extractionMethod)}" data-ev-conf="${q.confidence}" data-ev-text="${escapeHtml(q.questionText)}">p.${q.pageNumber}</button>
          </div>
        `).join('') : '<p class="form-hint">No assessments extracted.</p>'}
      </div>
      <div class="portal-block stack-sm">
        <h4>Experiments &amp; Activities (${experimentsAndActivities.length})</h4>
        ${experimentsAndActivities.length ? experimentsAndActivities.map((a) => `
          <div class="portal-row"><div><strong>[${escapeHtml(a.kind)}] ${escapeHtml(a.title)}</strong><div class="form-hint">${escapeHtml(a.description)}</div></div><span class="form-hint">p.${a.pageNumber}</span></div>
        `).join('') : '<p class="form-hint">No activities extracted.</p>'}
      </div>
    `;
    bindEvidence(chAsEl, `${containerId}-ch-evidence`, switchChapterTab, chapterPagesCache);

    // Tab 6: Visual Assets
    document.getElementById(`${containerId}-ch-visuals`).innerHTML = renderVisualAssetsList(visualAssets, docId);

    // Tab 7: Source Evidence default page
    if (chapterPagesCache.length > 0) {
      showEvidencePanel(`${containerId}-ch-evidence`, () => {}, chapterPagesCache, {
        title: doc.title,
        pageNumber: chapterPagesCache[0].pageNumber,
        method: chapterPagesCache[0].extractionMethod,
        confidence: chapterPagesCache[0].ocrConfidence,
        supportingText: ''
      });
    }

    switchChapterTab('subtopics');
    setLevel('chapter');
  }

  async function openSubtopicWorkspace(docId, subtopicId) {
    selectedDocId = docId;
    const res = await apiRequest(`/documents/${docId}/subtopics/${encodeURIComponent(subtopicId)}`);
    const {
      breadcrumb,
      subtopicList,
      subtopic,
      concepts,
      learningBlocks,
      formulas,
      workedExamples,
      experimentsAndActivities,
      comparisons,
      visualAssets,
      assessments,
      prerequisites,
      subtopicViews,
      sourcePages
    } = res.data;

    document.getElementById(`${containerId}-st-breadcrumb`).textContent =
      `${breadcrumb.documentTitle} → ${breadcrumb.chapterTitle} → ${breadcrumb.sectionCode ? breadcrumb.sectionCode + ' ' : ''}${breadcrumb.subtopicTitle}`;
    document.getElementById(`${containerId}-st-meta`).textContent =
      `Source Pages: pp. ${subtopic.pageStart}–${subtopic.pageEnd} · Canonical Concepts: ${concepts.length} · Learning Blocks: ${learningBlocks.length} · Questions: ${assessments.length}`;

    const switcher = document.getElementById(`${containerId}-st-switcher`);
    switcher.innerHTML = subtopicList.map((s) => `<option value="${escapeHtml(s.subtopicId)}" ${s.subtopicId === subtopicId ? 'selected' : ''}>${escapeHtml(s.sectionCode ? s.sectionCode + ' ' : '')}${escapeHtml(s.title)}</option>`).join('');
    switcher.onchange = () => openSubtopicWorkspace(docId, switcher.value);

    // Tab 1: Overview & Full Textbook Explanation
    const stOvEl = document.getElementById(`${containerId}-st-overview`);
    stOvEl.innerHTML = `
      <div class="portal-block stack-sm">
        <h4>${escapeHtml(subtopic.title)}</h4>
        <p>${escapeHtml(subtopic.overview)}</p>
        ${subtopic.learningObjectives?.length ? `<div><strong>Learning Objectives:</strong><ul style="margin:0.25rem 0 0 1.2rem;">${subtopic.learningObjectives.map((lo) => `<li>${escapeHtml(lo)}</li>`).join('')}</ul></div>` : ''}
        ${subtopic.prerequisiteSubtopics?.length ? `<div class="form-hint"><strong>Prerequisite Subtopics:</strong> ${escapeHtml(subtopic.prerequisiteSubtopics.map((p) => p.title).join(', '))}</div>` : ''}
        ${subtopic.relatedSubtopics?.length ? `<div class="form-hint"><strong>Related Subtopics:</strong> ${escapeHtml(subtopic.relatedSubtopics.map((r) => r.title).join(', '))}</div>` : ''}
      </div>
      <div class="portal-block stack-sm">
        <h4>Detailed Textbook Explanation (Source-Grounded)</h4>
        <div style="white-space:pre-wrap; line-height:1.6;">${escapeHtml(subtopic.detailedExplanation || subtopic.overview)}</div>
      </div>
      ${subtopic.terminology?.length ? `
        <div class="portal-block stack-sm">
          <h4>Technical Terminology</h4>
          ${subtopic.terminology.map((t) => `<div class="portal-row"><div><strong>${escapeHtml(t.term)}:</strong> ${escapeHtml(t.definition)}</div><span class="cnv-chip">${t.sourceDerived ? 'Source-Derived' : 'Supplementary'}</span></div>`).join('')}
        </div>` : ''}
      ${formulas.length ? `
        <div class="portal-block stack-sm">
          <h4>Formulas &amp; Derivations</h4>
          ${formulas.map((f) => `<div class="portal-row"><div><strong>${escapeHtml(f.title)}:</strong> <code>${escapeHtml(f.expression)}</code>${f.derivation ? `<div class="form-hint">${escapeHtml(f.derivation)}</div>` : ''}</div><span class="form-hint">p.${f.pageNumber}</span></div>`).join('')}
        </div>` : ''}
      ${workedExamples.length ? `
        <div class="portal-block stack-sm">
          <h4>Worked Examples</h4>
          ${workedExamples.map((ex) => `<div class="portal-row"><div><strong>${escapeHtml(ex.title)}</strong><div class="form-hint">${escapeHtml(ex.problemStatement)}</div></div><span class="form-hint">p.${ex.pageNumber}</span></div>`).join('')}
        </div>` : ''}
      ${comparisons.length ? `
        <div class="portal-block stack-sm">
          <h4>Comparisons</h4>
          ${comparisons.map((cmp) => `<div class="portal-row"><div><strong>${escapeHtml(cmp.title)}</strong><div class="form-hint">${escapeHtml((cmp.differences || []).join(' | '))}</div></div><span class="form-hint">p.${cmp.pageNumber}</span></div>`).join('')}
        </div>` : ''}
    `;

    // Tab 2: Subtopic Learning Blocks (Decluttered Compact Grid + Dedicated Preview Workspace)
    const stBlkEl = document.getElementById(`${containerId}-st-blocks`);
    const draftCount = learningBlocks.filter((b) => b.publicationState !== 'published' && b.reviewStatus !== 'rejected').length;
    let selectedBlockIdx = 0;
    let showEditInWorkspace = false;

    const renderBlockWorkspace = () => {
      const wsEl = document.getElementById(`${containerId}-blk-workspace`);
      if (!wsEl) return;
      const b = learningBlocks[selectedBlockIdx];
      if (!b) {
        wsEl.innerHTML = '';
        return;
      }

      const pers = b.personalization || {};
      const ctx = pers.context || {};
      const renderedOutputHtml = renderLearningBlockContent(b, { docId, mode: 'teacher_preview' });

      wsEl.innerHTML = `
        <div class="blk-preview-panel stack-md">
          <div class="portal-row" style="border-bottom:1px solid var(--border-subtle); padding-bottom:0.65rem;">
            <div>
              <div class="form-hint">Block Preview (${selectedBlockIdx + 1} of ${learningBlocks.length}) · ${(b.format || b.blockType || '').replace(/_/g, ' ')}</div>
              <h4 style="margin:0.15rem 0 0;">${escapeHtml(b.title)}</h4>
              <div class="form-hint" style="margin-top:0.2rem;"><strong>Goal:</strong> ${escapeHtml(b.learningObjective || '')}</div>
            </div>
            <div style="display:flex; gap:0.4rem; align-items:center; flex-wrap:wrap;">
              <span class="status-badge ${b.publicationState === 'published' ? 'status-badge--active' : 'status-badge--warning'}">${escapeHtml(b.publicationState || 'draft')}</span>
              ${b.format === 'audio_lesson' || b.audioReadyScript ? `<button type="button" class="btn btn--secondary btn--sm" data-ws-gen-audio="${escapeHtml(b.blockId)}">${b.audioAsset?.status === 'ready' ? 'Regenerate Audio WAV' : 'Generate Audio WAV'}</button>` : ''}
              ${roleMode !== 'student' ? `
                <button type="button" class="btn btn--primary btn--sm" data-ws-approve="${escapeHtml(b.blockId)}">${b.publicationState === 'published' ? 'Re-Verify' : 'Approve &amp; Publish'}</button>
                <button type="button" class="btn btn--ghost btn--sm" data-ws-edit-toggle>${showEditInWorkspace ? 'Close Edit' : 'Edit Block'}</button>
              ` : ''}
            </div>
          </div>

          <div class="blk-preview-body">
            ${renderedOutputHtml}
          </div>

          ${roleMode !== 'student' && showEditInWorkspace ? `
            <form class="portal-callout stack-sm" id="${containerId}-ws-edit-form" data-blk-id="${escapeHtml(b.blockId)}">
              <strong>Edit Canonical Block Content</strong>
              <div class="form-field"><label class="form-label">Block Title</label><input class="form-input" name="title" value="${escapeHtml(b.title)}" required /></div>
              <div class="form-field"><label class="form-label">Learning Objective</label><input class="form-input" name="learningObjective" value="${escapeHtml(b.learningObjective)}" /></div>
              <div class="form-field"><label class="form-label">Canonical Explanation / Script</label><textarea class="form-input" name="explanation" rows="3">${escapeHtml(b.explanation)}</textarea></div>
              <div class="form-field"><label class="form-label">Teacher Notes (Optional)</label><input class="form-input" name="teacherNotes" value="${escapeHtml(b.teacherNotes || '')}" /></div>
              <div style="display:flex; gap:0.4rem;"><button type="submit" class="btn btn--primary btn--sm">Save &amp; Validate Publish</button></div>
            </form>
          ` : ''}

          <details class="blk-meta-drawer">
            <summary style="cursor:pointer; font-weight:600; font-size:0.88rem;">Metadata, Source References &amp; Personalization Scope / Context</summary>
            <div class="stack-sm" style="margin-top:0.65rem; font-size:0.86rem;">
              <div><strong>Block ID:</strong> <code>${escapeHtml(b.blockId)}</code> · <strong>Pages:</strong> ${escapeHtml((b.sourcePages || []).join(', ') || subtopic.pageStart)} · <strong>Version:</strong> ${escapeHtml(b.generationVersion || 'v2')}</div>
              <div><strong>Linked Concepts (${(b.linkedConceptNames || []).length}):</strong> ${escapeHtml((b.linkedConceptNames || []).join(', '))}</div>
              <div><strong>Personalization Scope (Allowed Adaptations):</strong> ${(pers.scope || []).length ? (pers.scope || []).map((s) => `<span class="cnv-chip">${escapeHtml(s)}</span>`).join(' ') : 'None declared'}</div>
              <div><strong>Personalization Context:</strong> Grade ${escapeHtml((ctx.gradeRange || []).join('–') || b.gradeRange || 'all')} · Language: ${escapeHtml((ctx.language || [b.language || 'en']).join(', '))} · Min Confidence: ${escapeHtml(ctx.evidenceRequirements?.minConfidence ?? 0.28)}</div>
              ${(ctx.cnvCriteriaChecklist || []).length ? `<div><strong>CNV Criteria Fulfilled:</strong> ${(ctx.cnvCriteriaChecklist || []).map((c) => `<span class="cnv-chip">${escapeHtml(c.replace(/_/g, ' '))}</span>`).join(' ')}</div>` : ''}
              ${(ctx.strategies || []).length ? `<div><strong>Adaptation Strategies:</strong> ${escapeHtml(ctx.strategies.join(' · '))}</div>` : ''}
              ${b.supportedCnvs?.length ? `<div class="cnv-grid">${b.supportedCnvs.map((sc) => `<span class="cnv-chip">${escapeHtml(sc.dimensionKey)} (${Math.round((sc.relevance || 0) * 100)}%)</span>`).join('')}</div>` : ''}
            </div>
          </details>
        </div>
      `;

      bindBlockInteractions(wsEl, {
        onSpeakText: (text, rate) => {
          if (!window.speechSynthesis) return;
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(text);
          u.rate = rate || 1;
          window.speechSynthesis.speak(u);
        }
      });

      wsEl.querySelector('[data-ws-approve]')?.addEventListener('click', async (ev) => {
        try {
          await apiRequest(`/documents/${docId}/learning-blocks/${encodeURIComponent(ev.currentTarget.dataset.wsApprove)}`, {
            method: 'PATCH',
            body: JSON.stringify({ action: 'approve_publish' })
          });
          showAlert('success', 'Learning block validated and published.');
          await openSubtopicWorkspace(docId, subtopicId);
        } catch (err) {
          showAlert('error', err.message);
        }
      });

      wsEl.querySelector('[data-ws-gen-audio]')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        const blkId = btn.dataset.wsGenAudio;
        btn.disabled = true;
        btn.textContent = 'Generating Audio...';
        try {
          const audioRes = await apiRequest(`/documents/${docId}/learning-blocks/${encodeURIComponent(blkId)}/audio`, {
            method: 'POST',
            body: JSON.stringify({ language: b.language || 'en' })
          });
          learningBlocks[selectedBlockIdx] = audioRes.data.block;
          if (audioRes.data.audioAsset?.status === 'ready') {
            showAlert('success', 'Audio WAV generated and cached cleanly.');
          } else {
            showAlert('warning', audioRes.message || 'Audio synthesis unavailable; transcript fallback retained.');
          }
          renderBlocksWorkspaceShell();
        } catch (err) {
          showAlert('error', err.message);
          renderBlockWorkspace();
        }
      });

      wsEl.querySelector('[data-ws-edit-toggle]')?.addEventListener('click', () => {
        showEditInWorkspace = !showEditInWorkspace;
        renderBlockWorkspace();
      });

      wsEl.querySelector(`#${containerId}-ws-edit-form`)?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const form = ev.currentTarget;
        const body = Object.fromEntries(new FormData(form).entries());
        try {
          await apiRequest(`/documents/${docId}/learning-blocks/${encodeURIComponent(form.dataset.blkId)}`, {
            method: 'PATCH',
            body: JSON.stringify({ ...body, action: 'approve_publish', reviewStatus: 'corrected' })
          });
          showAlert('success', 'Block edited, validated, and published.');
          await openSubtopicWorkspace(docId, subtopicId);
        } catch (err) {
          showAlert('error', err.message);
        }
      });
    };

    const renderBlocksWorkspaceShell = () => {
      if (!learningBlocks.length) {
        stBlkEl.innerHTML = '<p class="form-hint">No learning blocks generated for this subtopic yet.</p>';
        return;
      }

      const headerBarHtml = roleMode !== 'student'
        ? `<div class="portal-row" style="margin-bottom:0.75rem;">
            <div>
              <strong>${learningBlocks.length} Learning Blocks</strong>
              <span class="form-hint"> · ${learningBlocks.length - draftCount} Published · ${draftCount} Pending</span>
            </div>
            <div style="display:flex; gap:0.45rem; flex-wrap:wrap; align-items:center;">
              <button type="button" id="${containerId}-regenerate-blocks" class="btn btn--secondary btn--sm">Regenerate Rich Diagrams &amp; Tables</button>
              ${draftCount > 0 ? `<button type="button" id="${containerId}-approve-all-blocks" class="btn btn--primary btn--sm">Approve &amp; Publish All Valid</button>` : '<span class="status-badge status-badge--active">All Published</span>'}
            </div>
          </div>`
        : '';

      const compactCardsHtml = `
        <div class="blk-compact-grid">
          ${learningBlocks.map((b, idx) => `
            <div class="blk-compact-card ${idx === selectedBlockIdx ? 'blk-compact-card--active' : ''}" data-select-blk="${idx}">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem;">
                <span class="status-badge status-badge--warning">${escapeHtml((b.format || b.blockType || '').replace(/_/g, ' '))}</span>
                <span class="status-badge ${b.publicationState === 'published' ? 'status-badge--active' : 'status-badge--warning'}">${escapeHtml(b.publicationState || 'draft')}</span>
              </div>
              <strong style="font-size:0.93rem;">${escapeHtml(b.title)}</strong>
              <div class="form-hint blk-line-clamp">${escapeHtml(b.learningObjective || '')}</div>
              <div class="form-hint" style="font-size:0.78rem; margin-top:auto;">
                Concepts: ${(b.linkedConceptIds || []).length} · CNVs: ${escapeHtml((b.supportedCnvs || []).slice(0, 2).map((c) => c.dimensionKey.replace(/([A-Z])/g, ' $1')).join(', ') || 'General')}
              </div>
              <div style="display:flex; gap:0.35rem; margin-top:0.35rem;">
                <button type="button" class="btn btn--secondary btn--sm" data-open-preview="${idx}">Preview</button>
                ${roleMode !== 'student' && b.publicationState !== 'published' ? `<button type="button" class="btn btn--primary btn--sm" data-quick-approve="${escapeHtml(b.blockId)}">Approve</button>` : ''}
              </div>
            </div>
          `).join('')}
        </div>
        <div id="${containerId}-blk-workspace" style="margin-top:1rem;"></div>
      `;

      stBlkEl.innerHTML = headerBarHtml + compactCardsHtml;
      renderBlockWorkspace();

      document.getElementById(`${containerId}-regenerate-blocks`)?.addEventListener('click', async () => {
        const regenBtn = document.getElementById(`${containerId}-regenerate-blocks`);
        if (regenBtn) { regenBtn.disabled = true; regenBtn.textContent = 'Regenerating...'; }
        try {
          const rRes = await apiRequest(`/documents/${docId}/learning-blocks/regenerate`, {
            method: 'POST',
            body: JSON.stringify({ useLlm: false })
          });
          showAlert('success', rRes.message || 'Learning blocks regenerated with detailed diagrams, tables, and topic graphs.');
          await openSubtopicWorkspace(docId, subtopicId);
        } catch (err) {
          showAlert('error', err.message);
          if (regenBtn) { regenBtn.disabled = false; regenBtn.textContent = 'Regenerate Rich Diagrams & Tables'; }
        }
      });

      document.getElementById(`${containerId}-approve-all-blocks`)?.addEventListener('click', async () => {
        try {
          const apRes = await apiRequest(`/documents/${docId}/learning-blocks/approve-all`, {
            method: 'POST',
            body: JSON.stringify({ subtopicId })
          });
          showAlert('success', apRes.message || 'Validated subtopic learning blocks approved and published.');
          await openSubtopicWorkspace(docId, subtopicId);
        } catch (err) {
          showAlert('error', err.message);
        }
      });

      stBlkEl.querySelectorAll('[data-open-preview]').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          selectedBlockIdx = Number(btn.dataset.openPreview);
          showEditInWorkspace = false;
          renderBlocksWorkspaceShell();
        });
      });

      stBlkEl.querySelectorAll('[data-select-blk]').forEach((card) => {
        card.addEventListener('click', () => {
          selectedBlockIdx = Number(card.dataset.selectBlk);
          showEditInWorkspace = false;
          renderBlocksWorkspaceShell();
        });
      });

      stBlkEl.querySelectorAll('[data-quick-approve]').forEach((btn) => {
        btn.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          try {
            await apiRequest(`/documents/${docId}/learning-blocks/${encodeURIComponent(btn.dataset.quickApprove)}`, {
              method: 'PATCH',
              body: JSON.stringify({ action: 'approve_publish' })
            });
            showAlert('success', 'Learning block validated and published.');
            await openSubtopicWorkspace(docId, subtopicId);
          } catch (err) {
            showAlert('error', err.message);
          }
        });
      });
    };

    renderBlocksWorkspaceShell();

    // Tab 3: Subtopic Knowledge Graph (13 Views filtered to Subtopic + cross-subtopic bridges)
    const renderSubGraph = () => {
      render13ViewsWidget({
        container: document.getElementById(`${containerId}-st-graph`),
        views: subtopicViews,
        activeKey: activeSubtopicViewKey,
        onSelectView: (k) => { activeSubtopicViewKey = k; renderSubGraph(); },
        bindEvidence: (el) => bindEvidence(el, `${containerId}-st-evidence`, switchSubtopicTab, sourcePages)
      });
    };
    renderSubGraph();

    // Tab 4: Concept Mapping
    const stConEl = document.getElementById(`${containerId}-st-concepts`);
    stConEl.innerHTML = concepts.length
      ? concepts.map((c) => `
          <div class="portal-block stack-sm">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem;">
              <div>
                <strong>${escapeHtml(c.title)}</strong>
                <span class="cnv-chip">${escapeHtml(c.stableConceptId || c.id)}</span>
                <span class="cnv-chip">${c.sourceDerived !== false ? 'Source-Derived' : 'Supplementary'}</span>
              </div>
              <button type="button" class="btn btn--ghost btn--sm" data-ev-title="${escapeHtml(c.title)}" data-ev-page="${c.pageStart}" data-ev-method="${escapeHtml(c.extractionMethod)}" data-ev-conf="${c.confidence ?? ''}" data-ev-text="${escapeHtml(c.detailedExplanation || c.explanation || c.summary)}">Source p.${c.pageStart}</button>
            </div>
            <p>${escapeHtml(c.explanation || c.summary)}</p>
            ${c.definitions?.length ? `<div class="form-hint"><strong>Definitions:</strong> ${escapeHtml(c.definitions.join(' | '))}</div>` : ''}
            ${c.subconcepts?.length ? `<div class="form-hint"><strong>Subconcepts:</strong> ${escapeHtml(c.subconcepts.join(', '))}</div>` : ''}
          </div>
        `).join('') + (prerequisites.length ? `
          <div class="portal-block stack-sm">
            <h4>Prerequisites</h4>
            ${prerequisites.map((pr) => `<div class="portal-row"><span><strong>${escapeHtml(pr.fromConcept)}</strong> → ${escapeHtml(pr.toConcept)}</span><span class="form-hint">${escapeHtml(pr.evidence)}</span></div>`).join('')}
          </div>` : '')
      : '<p class="form-hint">No canonical concepts mapped to this subtopic.</p>';
    bindEvidence(stConEl, `${containerId}-st-evidence`, switchSubtopicTab, sourcePages);

    // Tab 5: Questions & Assessments
    const stAsEl = document.getElementById(`${containerId}-st-assessments`);
    stAsEl.innerHTML = `
      <div class="portal-block stack-sm">
        <h4>Subtopic Questions (${assessments.length})</h4>
        ${assessments.length ? assessments.map((q) => `
          <div class="portal-row">
            <div><span class="status-badge status-badge--warning">${escapeHtml(q.questionType)}</span> ${escapeHtml(q.questionText)}${q.answerOrSolution ? `<div class="form-hint">Answer (${escapeHtml(q.solutionSource)}): ${escapeHtml(q.answerOrSolution)}</div>` : ''}</div>
            <button type="button" class="btn btn--ghost btn--sm" data-ev-title="Question" data-ev-page="${q.pageNumber}" data-ev-method="${escapeHtml(q.extractionMethod)}" data-ev-conf="${q.confidence}" data-ev-text="${escapeHtml(q.questionText)}">p.${q.pageNumber}</button>
          </div>
        `).join('') : '<p class="form-hint">No questions in this subtopic.</p>'}
      </div>
      ${experimentsAndActivities.length ? `
        <div class="portal-block stack-sm">
          <h4>Activities &amp; Experiments (${experimentsAndActivities.length})</h4>
          ${experimentsAndActivities.map((a) => `<div class="portal-row"><div><strong>[${escapeHtml(a.kind)}] ${escapeHtml(a.title)}</strong><div class="form-hint">${escapeHtml(a.description)}</div></div><span class="form-hint">p.${a.pageNumber}</span></div>`).join('')}
        </div>` : ''}
    `;
    bindEvidence(stAsEl, `${containerId}-st-evidence`, switchSubtopicTab, sourcePages);

    // Tab 6: Visual Assets
    document.getElementById(`${containerId}-st-visuals`).innerHTML = renderVisualAssetsList(visualAssets, docId);

    // Tab 7: 12-CNV Cognitive Demand Metadata (No student diagnosis — describes task demands)
    const stCogEl = document.getElementById(`${containerId}-st-cognitive`);
    stCogEl.innerHTML = learningBlocks.length
      ? `<p class="form-hint">Evidence-backed task demand descriptors across the 12 CNV dimensions to prepare blocks for future adaptive presentation (describes material demands only, not student profiling).</p>` +
        learningBlocks.map((b, idx) => {
          const cd = b.cognitiveDemand || {};
          return `
            <div class="portal-block stack-sm">
              <strong>Block ${idx + 1}: ${escapeHtml(b.title)} (${escapeHtml(b.blockId)})</strong>
              <div class="demand-grid">
                ${CNV_DIMENSION_LABELS.map(([key, label]) => {
                  const dim = cd[key] || {};
                  return `
                    <div class="demand-card stack-sm">
                      <div style="display:flex; justify-content:space-between; gap:0.35rem;">
                        <strong>${escapeHtml(label)}</strong>
                        <span class="cnv-chip">${escapeHtml(dim.demandLevel || 'low')}</span>
                      </div>
                      <div>${escapeHtml(dim.reason || 'Standard subtopic comprehension demand.')}</div>
                      ${dim.evidence ? `<div class="form-hint"><em>Evidence:</em> ${escapeHtml(dim.evidence)}</div>` : ''}
                      ${dim.transformationHooks?.length ? `<div class="form-hint"><em>Hooks:</em> ${escapeHtml(dim.transformationHooks.join(', '))}</div>` : ''}
                    </div>
                  `;
                }).join('')}
              </div>
              ${cd.componentDemands?.length ? `
                <div class="stack-sm">
                  <strong>Component-Level Demand Breakdown</strong>
                  ${cd.componentDemands.map((cm) => `<div class="portal-row"><span><strong>${escapeHtml(cm.componentTitle)}</strong> (${escapeHtml(cm.primaryCnvs.join(', '))}) — ${escapeHtml(cm.reason)}</span><span class="cnv-chip">${escapeHtml(cm.demandLevel)}</span></div>`).join('')}
                </div>` : ''}
            </div>
          `;
        }).join('')
      : '<p class="form-hint">No cognitive-demand descriptors available yet.</p>';

    // Tab 8: Subtopic Source Evidence
    if (sourcePages.length > 0) {
      showEvidencePanel(`${containerId}-st-evidence`, () => {}, sourcePages, {
        title: subtopic.title,
        pageNumber: sourcePages[0].pageNumber,
        method: sourcePages[0].extractionMethod,
        confidence: sourcePages[0].ocrConfidence,
        supportingText: subtopic.overview
      });
    } else {
      document.getElementById(`${containerId}-st-evidence`).innerHTML = '<p class="form-hint">No source pages stored for this subtopic range.</p>';
    }

    switchSubtopicTab('overview');
    setLevel('subtopic');
  }

  function syncClassSelect() {
    const sel = document.getElementById(`${containerId}-classes`);
    if (!sel) return;
    const opts = getClassOptions() || [];
    const prefix = roleMode === 'school_admin' ? '<option value="">Institution-wide (All Classes)</option>' : '';
    sel.innerHTML = prefix + (opts.length
      ? opts.map((c) => `<option value="${c.id}">${escapeHtml(c.label)}</option>`).join('')
      : (roleMode === 'teacher' ? '<option value="">No assigned classes</option>' : ''));
  }

  async function refresh() {
    syncClassSelect();
    const res = await apiRequest('/documents');
    const docs = res.data.documents || [];
    listEl.innerHTML = '';

    if (!docs.length) {
      listEl.innerHTML = '<p class="form-hint">No educational PDFs available yet.</p>';
      return;
    }

    docs.forEach((d) => {
      const row = document.createElement('div');
      row.className = 'portal-row';
      const badgeClass = d.processingStatus === 'completed'
        ? 'status-badge--active'
        : (d.processingStatus === 'failed' ? 'status-badge--error' : 'status-badge--warning');
      const callsLabel = d.aiCallTelemetry?.callsMade !== undefined
        ? ` · AI Calls: ${d.aiCallTelemetry.callsMade}/${d.aiCallTelemetry.maxCallsAllowed}`
        : '';
      row.innerHTML = `
        <div>
          <strong>${escapeHtml(d.title)}</strong> <span class="status-badge ${badgeClass}">${escapeHtml(d.processingStatus)}</span>
          <div class="form-hint">${escapeHtml(d.scope)} · Subject: ${escapeHtml(d.educationalMetadata?.subject || 'Unreviewed')} · Grade: ${escapeHtml(d.educationalMetadata?.gradeOrLevel || 'Unreviewed')} · Pages: ${d.inspection?.pageCount || 0}${escapeHtml(callsLabel)}</div>
          ${d.lastError ? `<div class="form-hint" style="color:var(--status-error, #b91c1c);">${escapeHtml(d.lastError)}</div>` : ''}
        </div>
      `;

      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex; gap:0.4rem; flex-wrap:wrap;';

      const viewBtn = document.createElement('button');
      viewBtn.type = 'button';
      viewBtn.className = 'btn btn--secondary btn--sm';
      viewBtn.textContent = 'Open Chapter Workspace';
      viewBtn.addEventListener('click', () => openChapterWorkspace(d._id));
      actions.appendChild(viewBtn);

      if (roleMode !== 'student') {
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'btn btn--ghost btn--sm';
        retryBtn.textContent = 'Reprocess';
        retryBtn.addEventListener('click', async () => {
          try {
            const retryRes = await apiRequest(`/documents/${d._id}/retry`, { method: 'POST', body: JSON.stringify({}) });
            showAlert('success', retryRes.message || 'Reprocessing queued.');
            await refresh();
          } catch (err) {
            showAlert('error', err.message);
          }
        });
        actions.appendChild(retryBtn);
      }

      row.appendChild(actions);
      listEl.appendChild(row);
    });
  }

  const uploadForm = document.getElementById(`${containerId}-upload-form`);
  if (uploadForm) {
    uploadForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await apiRequest('/documents/upload', { method: 'POST', body: fd });
        e.target.reset();
        showAlert('success', `${res.message} (Status: ${res.data.processingStatus})`);
        await refresh();
      } catch (err) {
        showAlert('error', err.message);
      }
    });
  }

  const reviewForm = document.getElementById(`${containerId}-review-form`);
  if (reviewForm) {
    reviewForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!selectedDocId) return;
      const body = Object.fromEntries(new FormData(e.target).entries());
      try {
        await apiRequest(`/documents/${selectedDocId}/review`, {
          method: 'PATCH',
          body: JSON.stringify({ educationalMetadata: body })
        });
        showAlert('success', 'Chapter metadata updated.');
        await openChapterWorkspace(selectedDocId);
        await refresh();
      } catch (err) {
        showAlert('error', err.message);
      }
    });
  }

  document.getElementById(`${containerId}-refresh-btn`).addEventListener('click', refresh);

  return { refresh };
}
