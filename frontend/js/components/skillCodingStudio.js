import { apiRequest } from '../services/apiClient.js';
import { getCapabilitySnapshot, isFeatureAvailable } from '../offline/capabilityManager.js';
import { enqueueOfflineEvent } from '../offline/syncManager.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatInlineMarkup(str) {
  let html = esc(String(str ?? ''));
  html = html.replace(/`([^`]+)`/g, '<code class="skill-inline-code">$1</code>');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  return html;
}

/**
 * Generates plain-English line-by-line annotations for lesson code examples
 * so learners immediately see why each statement is written.
 */
function annotateExampleLines(code, language = 'python') {
  const lines = String(code || '').split(/\r?\n/);
  const notes = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line === '{' || line === '}') continue;
    let desc = '';
    if (/^#include\s*</.test(line)) desc = 'Imports standard C library functions such as input/output.';
    else if (/^import\s+/.test(line)) desc = 'Imports required library modules or utility classes.';
    else if (/^using\s+namespace\s+std/.test(line)) desc = 'Allows using standard C++ names like cout/cin directly.';
    else if (/^(?:public\s+)?class\s+/.test(line)) desc = 'Defines the main Java program class container.';
    else if (/\bint\s+main\s*\(/.test(line) || /static\s+void\s+main\s*\(/.test(line)) desc = 'Program entry point where execution always begins.';
    else if (/^def\s+[A-Za-z_]\w*\s*\(/.test(line)) desc = 'Defines a reusable function with named parameters.';
    else if (/^\s*for\s*\(/.test(line) || /^for\s+\w+\s+in\s+/.test(line)) desc = 'Loop header: repeats the indented block across each step.';
    else if (/^while\s*[\s(]/.test(line)) desc = 'Repeats the block as long as the condition stays true.';
    else if (/^(?:if|elif|else\s+if)\b/.test(line)) desc = 'Decision branch: runs only when its condition evaluates to true.';
    else if (/^else\b/.test(line)) desc = 'Fallback branch when earlier conditions were false.';
    else if (/^(?:printf|System\.out\.print|console\.log|print\s*\(|cout\s*<<)/.test(line)) desc = 'Displays output text or computed values to the console.';
    else if (/^(?:scanf|cin\s*>>|input\s*\(|Scanner)/.test(line)) desc = 'Reads user input from STDIN into program variables.';
    else if (/^return\s+0\s*;/.test(line)) desc = 'Returns 0 to tell the OS the program finished successfully.';
    else if (/^return\b/.test(line)) desc = 'Sends the computed result back to the function caller.';
    else if (/^<\w+/.test(line) && language === 'web') desc = 'HTML tag defining page structure or interactive elements.';
    else if (/=/.test(line) && !/==|!=|<=|>=/.test(line)) desc = 'Stores or updates a value inside a named variable.';

    if (desc) {
      notes.push({ code: line.slice(0, 64), desc });
    }
    if (notes.length >= 6) break;
  }
  return notes;
}

const ACE_MODE_BY_EXT = {
  py: 'ace/mode/python',
  c: 'ace/mode/c_cpp',
  cpp: 'ace/mode/c_cpp',
  h: 'ace/mode/c_cpp',
  java: 'ace/mode/java',
  js: 'ace/mode/javascript',
  html: 'ace/mode/html',
  css: 'ace/mode/css'
};

function modeForFilename(filePath, language) {
  const ext = String(filePath || '').split('.').pop().toLowerCase();
  if (ACE_MODE_BY_EXT[ext]) return ACE_MODE_BY_EXT[ext];
  if (language === 'c' || language === 'cpp') return 'ace/mode/c_cpp';
  if (language === 'java') return 'ace/mode/java';
  if (language === 'javascript') return 'ace/mode/javascript';
  return 'ace/mode/python';
}

function buildWebSandboxSrcdoc(files) {
  const htmlFile = files.find((f) => f.path.endsWith('.html'))?.content || '<body><p>Add an index.html file.</p></body>';
  const cssText = files.filter((f) => f.path.endsWith('.css')).map((f) => f.content).join('\n');
  const jsText = files.filter((f) => f.path.endsWith('.js')).map((f) => f.content).join('\n');

  const hookScript = `
    <script>
      (function () {
        const send = (lvl, args) => {
          try {
            window.parent.postMessage({
              __saarthaWebSandbox: true,
              level: lvl,
              text: Array.from(args).map((a) => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ')
            }, '*');
          } catch (_) {}
        };
        const origLog = console.log;
        const origErr = console.error;
        console.log = function () { send('log', arguments); origLog.apply(console, arguments); };
        console.error = function () { send('error', arguments); origErr.apply(console, arguments); };
        window.onerror = function (msg, url, line) { send('error', ['Runtime Error (Line ' + line + '): ' + msg]); };
      })();
    <\/script>
  `;

  return `${htmlFile}
<style>${cssText}</style>
${hookScript}
<script>${jsText}<\/script>`;
}

export function createCodingStudioView(hostContainerId, { userId = null, onOpenMentor, onProgressUpdated }) {
  let subTab = 'paths'; // 'paths' | 'ide' | 'projects' | 'dev_setup'
  let guideTab = 'concepts'; // 'concepts' | 'check' | 'challenge'
  let conceptIdx = 0;
  let consoleTab = 'output'; // 'output' | 'stdin' | 'tests' | 'preview' | 'env'
  let homeData = null;
  let activePathDetail = null;
  let activeLesson = null;
  let activeProject = null;
  let activeFilePath = null;
  let darkTheme = (() => {
    try {
      const saved = localStorage.getItem('saarth_ide_dark_mode');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  })();
  let aceInstance = null;
  let stdinText = '';
  let lastRunResult = null;
  let lastEvalResult = null;
  let running = false;
  let setupOs = 'windows';
  let hintStepShown = 0;
  let webLogs = [];
  let webPreviewKey = 0;
  let statusBanner = null; // { type, msg }

  function destroyAce() {
    if (aceInstance) {
      try { aceInstance.destroy(); } catch (_) {}
      aceInstance = null;
    }
  }

  function currentFiles() {
    if (activeProject?.files?.length) return activeProject.files;
    if (activeLesson?.starterFiles?.length) return activeLesson.starterFiles;
    return [{ path: 'main.py', content: 'print("Hello SAARTH Coding Studio!")\n', isEntry: true }];
  }

  function currentLanguage() {
    return activeProject?.language || activePathDetail?.path?.language || activeLesson?.exercise?.language || 'python';
  }

  function syncEditorToState() {
    if (!aceInstance || !activeFilePath) return;
    const files = currentFiles();
    const target = files.find((f) => f.path === activeFilePath);
    if (target) target.content = aceInstance.getValue();
  }

  function mountAceEditor() {
    destroyAce();
    const editorHost = document.getElementById(`${hostContainerId}-ace`);
    if (!editorHost) return;
    const files = currentFiles();
    if (!activeFilePath || !files.some((f) => f.path === activeFilePath)) {
      activeFilePath = files[0]?.path || 'main.py';
    }
    const activeFile = files.find((f) => f.path === activeFilePath) || files[0];

    if (window.ace) {
      window.ace.config.set('basePath', '/vendor/ace');
      aceInstance = window.ace.edit(editorHost);
      aceInstance.setTheme(darkTheme ? 'ace/theme/tomorrow_night_eighties' : 'ace/theme/tomorrow');
      aceInstance.session.setMode(modeForFilename(activeFile.path, currentLanguage()));
      aceInstance.setValue(activeFile.content || '', -1);
      aceInstance.setOptions({
        enableBasicAutocompletion: true,
        enableLiveAutocompletion: true,
        fontSize: '14px',
        tabSize: 2,
        useSoftTabs: true,
        showPrintMargin: false,
        wrap: true
      });
      aceInstance.session.on('change', () => {
        activeFile.content = aceInstance.getValue();
      });
    } else {
      editorHost.innerHTML = `<textarea id="${hostContainerId}-fallback-ta" class="form-input" style="height:100%;font-family:monospace;">${esc(activeFile.content || '')}</textarea>`;
      document.getElementById(`${hostContainerId}-fallback-ta`)?.addEventListener('input', (e) => {
        activeFile.content = e.target.value;
      });
    }
  }

  function getMentorContext() {
    syncEditorToState();
    const failing = (lastEvalResult?.results || []).find((r) => !r.passed) || null;
    return {
      domain: 'coding',
      language: currentLanguage(),
      pathId: activePathDetail?.path?.pathId || activeProject?.pathId || null,
      exerciseId: activeLesson?.exercise?.exerciseId || activeProject?.exerciseId || null,
      files: currentFiles(),
      lastError: lastRunResult?.compileStderr || lastRunResult?.stderr || '',
      lastStdout: lastRunResult?.stdout || '',
      failingCase: failing
    };
  }

  function renderPathModulesHtml() {
    const coding = homeData.domains.coding;
    if (activePathDetail) {
      const p = activePathDetail.path;
      return `
        <div class="stack-md">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
            <div>
              <button type="button" class="btn btn--ghost btn--sm" id="${hostContainerId}-back-paths">← All Coding Paths</button>
              <h3 style="margin:0.35rem 0 0.15rem;">${esc(p.title)} (${esc(p.level)})</h3>
              <p class="form-hint" style="margin:0;">${esc(p.summary)}</p>
            </div>
            <span class="status-badge ${activePathDetail.unlocked ? 'status-badge--active' : 'status-badge--warning'}">
              ${activePathDetail.unlocked ? 'Unlocked' : `Unlock by reaching ${p.level}`}
            </span>
          </div>

          ${(p.modules || []).map((mod) => `
            <div class="portal-block stack-sm">
              <strong>${esc(mod.title)}</strong>
              <div class="portal-list">
                ${(mod.lessons || []).map((l, idx) => {
                  const stepCnt = (l.conceptSteps || []).length;
                  return `
                    <div class="portal-row">
                      <div>
                        <strong>${esc(l.title)}</strong>
                        <div class="form-hint">
                          ${stepCnt ? `${stepCnt} Step-by-Step Concepts · ` : ''}Quick Check · Coding Challenge (${esc(l.exercise?.title || '')})
                        </div>
                      </div>
                      <div style="display:flex; gap:0.45rem; align-items:center;">
                        <span class="status-badge ${l.exerciseSolved ? 'status-badge--active' : ''}">
                          ${l.exerciseSolved ? ' Completed' : (l.completed ? 'Check Done' : `Lesson ${idx + 1}`)}
                        </span>
                        <button type="button" class="btn btn--primary btn--sm" data-open-lesson="${esc(l.lessonId)}">Start Lesson →</button>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          `).join('')}
        </div>
      `;
    }

    return `
      <div class="stack-md">
        <p class="form-hint" style="margin:0;">Choose a structured pathway below. Every lesson walks you step-by-step from core concepts to interactive checks and sandboxed coding tasks.</p>
        <div class="lab-catalog-grid">
          ${coding.paths.map((p) => {
            const pct = p.lessonCount ? Math.round(((p.completedCount || 0) / p.lessonCount) * 100) : 0;
            const lvlCls = p.level === 'advanced' ? 'cnv-pill--higher' : (p.level === 'intermediate' ? 'cnv-pill--mild' : 'cnv-pill--minimal');
            return `
              <article class="cnv-card lab-exp-card">
                <div class="cnv-card-head">
                  <div class="cnv-card-title-row">
                    <span class="cnv-support-pill ${lvlCls}">${esc(p.level.toUpperCase())}</span>
                    <span class="cnv-support-pill cnv-pill--neutral">${esc(p.language.toUpperCase())}</span>
                  </div>
                  <h3 class="cnv-card-title" style="margin:0.15rem 0 0;">${esc(p.title)}</h3>
                </div>
                <div class="cnv-meter" aria-hidden="true">
                  <div class="cnv-meter-fill" style="width:${pct}%;"></div>
                </div>
                <p class="cnv-takeaway card-summary-clamp">${esc(p.summary)}</p>
                <div class="clean-card-foot">
                  <span class="form-hint" style="margin:0; font-size:0.78rem;">${p.completedCount}/${p.lessonCount} solved</span>
                  <button type="button" class="btn btn--primary btn--sm" data-open-coding-path="${esc(p.pathId)}">Open Path</button>
                </div>
              </article>
            `;
          }).join('')}
        </div>

        <details class="lab-panel-card">
          <summary><strong>Planned Future Language Tracks</strong></summary>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:0.5rem; margin-top:0.5rem;">
            ${(coding.futurePaths || []).map((fp) => `
              <div class="portal-callout" style="padding:0.55rem;">
                <strong>${esc(fp.title)}</strong>
                <div class="form-hint">${esc(fp.summary)}</div>
              </div>
            `).join('')}
          </div>
        </details>
      </div>
    `;
  }

  function renderGuidedLessonPaneHtml() {
    if (!activeLesson) {
      return `
        <div class="portal-block stack-sm">
          <strong>Free Coding Scratchpad</strong>
          <p class="form-hint" style="margin:0;">Write and execute code freely across Python, C, C++, Java, JavaScript, or Web (HTML/CSS/JS), or return to <strong>6 Coding Paths</strong> for step-by-step guided lessons.</p>
          <button type="button" class="btn btn--secondary btn--sm" data-c-tab="paths">Browse Guided Lessons →</button>
        </div>
      `;
    }

    const steps = activeLesson.conceptSteps || [];
    const safeIdx = Math.min(Math.max(0, conceptIdx), Math.max(0, steps.length - 1));
    const curStep = steps[safeIdx] || null;
    const ex = activeLesson.exercise || null;
    const stepWalkthrough = curStep?.codeSnippet ? annotateExampleLines(curStep.codeSnippet, currentLanguage()) : [];
    const purposeText = guideTab === 'concepts'
      ? 'Step 1 Purpose: Understand the core syntax and line-by-line behavior before coding.'
      : (guideTab === 'check'
          ? 'Step 2 Purpose: Answer quick conceptual checks to confirm your understanding.'
          : 'Step 3 Purpose: Implement your solution in the IDE and verify with Check Solution.');

    return `
      <div class="skill-guide-card stack-sm">
        <div class="skill-guide-head">
          <div>
            <span class="status-badge status-badge--active">Guided Lesson</span>
            <h3 style="margin:0.25rem 0 0; font-size:1.06rem;">${formatInlineMarkup(activeLesson.title)}</h3>
          </div>
          <button type="button" class="btn btn--secondary btn--sm" id="${hostContainerId}-back-to-path" title="Return to curriculum lessons">← All Lessons</button>
        </div>

        <!-- 3-Step Learning Flow -->
        <div class="skill-guide-steps" role="tablist" aria-label="Lesson workflow stages">
          <button type="button" class="skill-step-pill ${guideTab === 'concepts' ? 'is-active' : ''}" data-guide-tab="concepts" title="Read concept steps & examples">1. Learn (${steps.length || 1})</button>
          <button type="button" class="skill-step-pill ${guideTab === 'check' ? 'is-active' : ''}" data-guide-tab="check" title="Test your concept understanding">2. Quick Check</button>
          <button type="button" class="skill-step-pill ${guideTab === 'challenge' ? 'is-active' : ''}" data-guide-tab="challenge" title="Solve and grade the coding task">3. Coding Task</button>
        </div>
        <div class="skill-step-purpose">${esc(purposeText)}</div>

        ${guideTab === 'concepts' ? `
          <div class="stack-sm">
            ${steps.length ? `
              <div class="skill-concept-pills" role="group" aria-label="Concept selector">
                ${steps.map((st, i) => `
                  <button type="button" class="tutor-chip ${i === safeIdx ? 'lab-chip--active' : ''}" data-concept-idx="${i}">Concept ${i + 1}</button>
                `).join('')}
              </div>

              <div class="skill-concept-box stack-sm">
                <h4 style="margin:0; font-size:1rem;">${formatInlineMarkup(curStep.title)}</h4>
                <p style="margin:0; font-size:0.92rem; line-height:1.58;">${formatInlineMarkup(curStep.explanation)}</p>

                ${curStep.analogy ? `
                  <div class="skill-mental-model">
                    <strong>Mental Model (Real-World Analogy):</strong> ${formatInlineMarkup(curStep.analogy)}
                  </div>
                ` : ''}

                ${curStep.codeSnippet ? `
                  <div class="stack-sm">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                      <strong style="font-size:0.82rem; text-transform:uppercase; letter-spacing:0.04em;">Example Code</strong>
                      <button type="button" id="${hostContainerId}-load-snippet" class="btn btn--secondary btn--sm" title="Loads this example into your editor so you can run & modify it">Load Example in IDE →</button>
                    </div>
                    <pre class="skill-snippet-pre">${esc(curStep.codeSnippet)}</pre>
                  </div>
                ` : ''}

                ${stepWalkthrough.length ? `
                  <div class="skill-walkthrough-card stack-sm">
                    <strong style="font-size:0.82rem; text-transform:uppercase; letter-spacing:0.04em;">Line-by-Line Walkthrough</strong>
                    <ul class="skill-walkthrough-list">
                      ${stepWalkthrough.map((w) => `
                        <li><code class="skill-inline-code">${esc(w.code)}</code>: <span>${esc(w.desc)}</span></li>
                      `).join('')}
                    </ul>
                  </div>
                ` : ''}

                ${curStep.commonMistake ? `
                  <div class="skill-watchout-box">
                    <strong>Common Mistake to Avoid:</strong> ${formatInlineMarkup(curStep.commonMistake)}
                  </div>
                ` : ''}
              </div>

              <div style="display:flex; justify-content:space-between; gap:0.5rem; margin-top:0.2rem;">
                <button type="button" id="${hostContainerId}-prev-concept" class="btn btn--secondary btn--sm" ${safeIdx === 0 ? 'disabled' : ''}>← Previous</button>
                ${safeIdx < steps.length - 1
                  ? `<button type="button" id="${hostContainerId}-next-concept" class="btn btn--primary btn--sm">Next Concept (${safeIdx + 2}/${steps.length}) →</button>`
                  : `<button type="button" class="btn btn--primary btn--sm" data-guide-tab="check">Continue to Quick Check →</button>`}
              </div>
            ` : `
              <p style="margin:0; line-height:1.5;">${formatInlineMarkup(activeLesson.conceptExplanation)}</p>
              <button type="button" class="btn btn--primary btn--sm" data-guide-tab="check">Continue to Quick Check →</button>
            `}
          </div>
        ` : ''}

        ${guideTab === 'check' ? `
          <div class="stack-sm">
            ${(activeLesson.interactiveActivities || []).map((act) => `
              <form class="portal-block stack-sm" data-coding-act="${esc(act.activityId)}">
                <span class="status-badge status-badge--warning">${esc(act.type.replace('_', ' '))}</span>
                <div style="font-size:0.92rem;"><strong>${formatInlineMarkup(act.question)}</strong></div>
                <div class="stack-sm">
                  ${(act.options || []).map((opt) => `
                    <label class="blk-quiz-opt" style="padding:0.45rem 0.6rem;">
                      <input type="radio" name="act_${esc(act.activityId)}" value="${esc(opt)}" required />
                      <span style="font-size:0.88rem;">${formatInlineMarkup(opt)}</span>
                    </label>
                  `).join('')}
                </div>
                <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
                  <button type="submit" class="btn btn--secondary btn--sm">Verify Answer</button>
                  <button type="button" class="btn btn--primary btn--sm" data-guide-tab="challenge">Next: Coding Task →</button>
                </div>
              </form>
            `).join('')}
          </div>
        ` : ''}

        ${guideTab === 'challenge' ? `
          <div class="stack-sm">
            ${ex ? `
              <div class="portal-block stack-sm">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <strong>${formatInlineMarkup(ex.title)}</strong>
                  <span class="status-badge">${esc(ex.language.toUpperCase())}</span>
                </div>
                <p style="margin:0; font-size:0.9rem; line-height:1.55;">${formatInlineMarkup(ex.prompt)}</p>
                <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
                  <button type="button" id="${hostContainerId}-load-exercise-starter" class="btn btn--secondary btn--sm" title="Resets editor to the starter skeleton">Load Exercise Starter</button>
                  <button type="button" id="${hostContainerId}-show-hint" class="btn btn--secondary btn--sm">Show Hint (${hintStepShown}/${(ex.hints || []).length})</button>
                </div>
                ${hintStepShown > 0 ? `
                  <div class="portal-callout" style="padding:0.55rem; font-size:0.86rem;">
                    ${(ex.hints || []).slice(0, hintStepShown).map((h, i) => `<div><strong>Hint ${i + 1}:</strong> ${formatInlineMarkup(h)}</div>`).join('')}
                  </div>
                ` : ''}
                ${(ex.testCases || []).filter((t) => !t.isHidden).length ? `
                  <div class="skill-walkthrough-card">
                    <strong style="font-size:0.8rem;">Sample Input &amp; Expected Output</strong>
                    ${(ex.testCases || []).filter((t) => !t.isHidden).slice(0, 1).map((t) =>
                      `<div class="form-hint" style="margin-top:0.25rem;">Input: <code class="skill-inline-code">${esc(t.stdin.trim().replace(/\n/g, ' | '))}</code> → Expected Output: <code class="skill-inline-code">${esc(t.expectedStdout)}</code></div>`
                    ).join('')}
                  </div>
                ` : ''}
              </div>
            ` : '<p class="form-hint">Practice freely inside the IDE on the right!</p>'}
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderIdeWorkspaceHtml() {
    const files = currentFiles();
    const lang = currentLanguage();
    const ex = activeLesson?.exercise || null;
    const isWeb = lang === 'web';
    const langsInfo = homeData.executionCapabilities?.languages || [];
    const curLangSpec = langsInfo.find((l) => l.id === lang);
    const savedProjs = homeData.domains.coding.savedProjects || [];

    const hasRunError = Boolean(lastRunResult?.compileStderr || lastRunResult?.stderr || (lastEvalResult && !lastEvalResult.allPassed));

    return `
      <div class="${activeLesson ? 'skill-studio-split' : 'stack-md'}">
        ${activeLesson ? `<div class="skill-studio-guide">${renderGuidedLessonPaneHtml()}</div>` : renderGuidedLessonPaneHtml()}

        <!-- Unified IDE Shell (Supports Dark & Light IDE Modes) -->
        <div class="skill-ide-main skill-ide-shell ${darkTheme ? 'is-dark' : 'is-light'} stack-sm">
          <!-- Row 1: File Explorer Tabs & Actions -->
          <div class="skill-ide-topbar">
            <div class="skill-file-tabs" role="group" aria-label="Project source files">
              <span class="skill-bar-label">Files</span>
              ${files.map((f) => `
                <button type="button" class="skill-file-tab ${f.path === activeFilePath ? 'is-active' : ''}" data-open-file="${esc(f.path)}">
                  ${esc(f.path)}
                </button>
              `).join('')}
              <button type="button" id="${hostContainerId}-add-file" class="skill-file-tab" title="Add a new source file">+ New File</button>
              <button type="button" id="${hostContainerId}-rename-cur-file" class="skill-file-tab" title="Rename active file">Rename</button>
              ${files.length > 1 ? `<button type="button" id="${hostContainerId}-del-cur-file" class="skill-file-tab" title="Delete active file">Delete</button>` : ''}
            </div>

            <!-- Row 2 / Right Controls: Runtime, Theme Toggle, Save, Grade, Run -->
            <div class="skill-ide-actions">
              <label class="skill-bar-label" for="${hostContainerId}-lang-sel">Runtime</label>
              <select id="${hostContainerId}-lang-sel" class="form-select skill-ide-select" aria-label="Compiler or interpreter language" title="Choose programming runtime">
                ${langsInfo.map((l) => `
                  <option value="${esc(l.id)}" ${l.id === lang ? 'selected' : ''} ${!l.supported ? 'disabled' : ''}>${esc(l.label)}${!l.supported ? ' (Future)' : ''}</option>
                `).join('')}
              </select>
              <button type="button" id="${hostContainerId}-toggle-theme" class="btn btn--secondary btn--sm" title="Switch code editor between Dark and Light mode">${darkTheme ? 'Light IDE' : 'Dark IDE'}</button>
              <button type="button" id="${hostContainerId}-find-btn" class="btn btn--secondary btn--sm" title="Find or replace inside the editor">Find</button>
              <button type="button" id="${hostContainerId}-save-proj" class="btn btn--secondary btn--sm" title="Save code workspace">Save</button>
              ${ex && !isWeb ? `<button type="button" id="${hostContainerId}-eval-btn" class="btn btn--secondary btn--sm" ${running ? 'disabled' : ''} title="Run automated test cases against your code">${running ? 'Checking...' : 'Check Solution'}</button>` : ''}
              <button type="button" id="${hostContainerId}-run-btn" class="btn btn--primary btn--sm" ${running ? 'disabled' : ''} title="Compile and run your code in the sandbox">${running ? 'Running...' : (isWeb ? 'Run Preview' : 'Run Code')}</button>
            </div>
          </div>

          ${statusBanner ? `<div class="alert alert--${statusBanner.type}" style="margin:0;">${esc(statusBanner.msg)}</div>` : ''}

          <!-- Ace Code Editor -->
          <div id="${hostContainerId}-ace" class="skill-ace-box" aria-label="Code Editor"></div>

          <!-- Execution & Test Console -->
          <div class="skill-console-card stack-sm">
            <div class="skill-console-head">
              <div style="display:flex; gap:0.35rem; flex-wrap:wrap; align-items:center;">
                <span class="skill-bar-label">Console</span>
                <button type="button" class="tutor-chip ${consoleTab === 'output' ? 'lab-chip--active' : ''}" data-con-tab="output" title="Program output & compiler messages">Output</button>
                ${!isWeb ? `<button type="button" class="tutor-chip ${consoleTab === 'stdin' ? 'lab-chip--active' : ''}" data-con-tab="stdin" title="Provide standard input before running">Input (STDIN)</button>` : ''}
                ${ex && !isWeb ? `<button type="button" class="tutor-chip ${consoleTab === 'tests' ? 'lab-chip--active' : ''}" data-con-tab="tests" title="Automated test case pass/fail report">Tests${lastEvalResult ? ` (${lastEvalResult.passedCount}/${lastEvalResult.totalCount})` : ''}</button>` : ''}
                ${isWeb ? `<button type="button" class="tutor-chip ${consoleTab === 'preview' ? 'lab-chip--active' : ''}" data-con-tab="preview" title="Live rendered HTML/CSS/JS output">Web Preview</button>` : ''}
                <button type="button" class="tutor-chip ${consoleTab === 'env' ? 'lab-chip--active' : ''}" data-con-tab="env" title="Compiler & sandbox runtime details">Runtime Info</button>
              </div>
              ${hasRunError ? `<button type="button" id="${hostContainerId}-ask-mentor" class="btn btn--primary btn--sm">Explain Error with AI Mentor</button>` : ''}
            </div>

            ${consoleTab === 'output' ? `
              ${isWeb ? `
                <pre class="skill-console-pre">${esc(webLogs.length ? webLogs.join('\n') : 'Click Run Preview to render HTML, CSS, and JavaScript safely.')}</pre>
              ` : (lastRunResult ? `
                <div class="skill-run-meta">
                  Status: <strong>${esc(lastRunResult.status)}</strong> · Exit Code: <code class="skill-inline-code">${esc(lastRunResult.exitCode)}</code> · ${esc(lastRunResult.elapsedMs)} ms (${esc(lastRunResult.provider)})
                </div>
                ${lastRunResult.compileStderr ? `<pre class="skill-console-pre skill-console-pre--err">Compile Error:\n${esc(lastRunResult.compileStderr)}</pre>` : ''}
                ${lastRunResult.stdout ? `<pre class="skill-console-pre">${esc(lastRunResult.stdout)}</pre>` : (!lastRunResult.compileStderr && !lastRunResult.stderr ? '<pre class="skill-console-pre">(Program exited cleanly with no stdout output)</pre>' : '')}
                ${lastRunResult.stderr ? `<pre class="skill-console-pre skill-console-pre--err">${esc(lastRunResult.stderr)}</pre>` : ''}
              ` : '<p class="skill-console-empty">Click <strong>Run Code</strong> above to compile &amp; run in the isolated sandbox.</p>')}
            ` : ''}

            ${consoleTab === 'stdin' ? `
              <textarea id="${hostContainerId}-stdin" class="form-input skill-stdin-ta" rows="3" placeholder="Enter STDIN inputs read by scanf() / input() / Scanner (e.g. one value per line)...">${esc(stdinText)}</textarea>
            ` : ''}

            ${consoleTab === 'tests' ? `
              ${lastEvalResult ? `
                <div class="alert alert--${lastEvalResult.allPassed ? 'success' : 'error'}" style="margin:0;">
                  Score: ${lastEvalResult.passedCount}/${lastEvalResult.totalCount} Test Cases Passed (${lastEvalResult.scorePct}%)
                </div>
                <div class="stack-sm">
                  ${(lastEvalResult.results || []).map((r) => `
                    <div class="skill-test-row">
                      <strong>Case ${r.caseIndex} (${r.isHidden ? 'Hidden' : 'Visible'}): ${r.passed ? 'PASSED' : 'FAILED'}</strong>
                      ${!r.isHidden ? `<div>Input: <code class="skill-inline-code">${esc(r.inputPreview)}</code> · Expected: <code class="skill-inline-code">${esc(r.expectedOutput)}</code> · Actual: <code class="skill-inline-code">${esc(r.actualOutput)}</code></div>` : ''}
                      ${r.errorMessage ? `<div style="color:#f87171;">${esc(r.errorMessage)}</div>` : ''}
                    </div>
                  `).join('')}
                </div>
              ` : '<p class="skill-console-empty">Click <strong>Check Solution</strong> in the toolbar above to grade your code against test cases.</p>'}
            ` : ''}

            ${consoleTab === 'preview' && isWeb ? `
              <iframe
                id="${hostContainerId}-web-frame"
                key="${webPreviewKey}"
                class="skill-web-iframe"
                sandbox="allow-scripts"
                title="SAARTH Web Development Sandboxed Preview"
                srcdoc="${esc(buildWebSandboxSrcdoc(files))}"
              ></iframe>
            ` : ''}

            ${consoleTab === 'env' ? `
              <div class="skill-run-meta">
                ${esc(curLangSpec?.supportedTerminalHelp || '')} · Sandbox Provider: <code class="skill-inline-code">${esc(homeData.executionCapabilities?.sandboxAvailable ? homeData.executionCapabilities.provider : (isWeb ? 'browser_iframe_sandbox' : 'not_configured'))}</code>
              </div>
            ` : ''}
          </div>

          <!-- Workspace Management Bar -->
          <details class="skill-workspace-drawer">
            <summary><strong>Workspace Management</strong>: Project Name &amp; Saved Projects (${esc(activeProject?.title || activeLesson?.title || 'Scratchpad')})</summary>
            <div class="skill-workspace-grid">
              <div class="form-field" style="margin:0; flex:1; min-width:170px;">
                <label class="form-label" for="${hostContainerId}-proj-title">Project Title</label>
                <input id="${hostContainerId}-proj-title" class="form-input" type="text" value="${esc(activeProject?.title || activeLesson?.title || 'Scratchpad Workspace')}" />
              </div>
              <div class="form-field" style="margin:0; flex:1; min-width:190px;">
                <label class="form-label" for="${hostContainerId}-proj-switch">Saved Workspaces</label>
                <select id="${hostContainerId}-proj-switch" class="form-select">
                  <option value="">-- Open Saved Project --</option>
                  ${savedProjs.map((sp) => `<option value="${esc(sp.projectId)}" ${activeProject?.projectId === sp.projectId ? 'selected' : ''}>${esc(sp.title)} (${esc(sp.language)})</option>`).join('')}
                </select>
              </div>
              <div style="display:flex; gap:0.4rem; flex-wrap:wrap; align-items:flex-end;">
                <button type="button" id="${hostContainerId}-new-proj" class="btn btn--secondary btn--sm">+ New Workspace</button>
                ${activeProject ? `<button type="button" id="${hostContainerId}-fork-proj" class="btn btn--secondary btn--sm">Duplicate</button>` : ''}
                <button type="button" id="${hostContainerId}-export-proj" class="btn btn--secondary btn--sm">Export JSON</button>
              </div>
            </div>
          </details>
        </div>
      </div>
    `;
  }

  function renderProjectsCatalogHtml() {
    const projs = homeData.domains.coding.projectsCatalog || [];
    const savedProjs = homeData.domains.coding.savedProjects || [];
    return `
      <div class="stack-md">
        <div class="lab-catalog-grid">
          ${projs.map((pr) => {
            const matchingSaved = savedProjs.find((s) => s.title === pr.title || s.projectId === pr.workspaceProjectId);
            return `
              <article class="lab-exp-card stack-sm">
                <div style="display:flex; justify-content:space-between; gap:0.4rem;">
                  <span class="status-badge status-badge--warning">${esc(pr.level.toUpperCase())}</span>
                  <span class="status-badge ${pr.completed ? 'status-badge--active' : ''}">${pr.completed ? ' Built' : esc(pr.language.toUpperCase())}</span>
                </div>
                <h3 style="margin:0;">${esc(pr.title)}</h3>
                <p class="form-hint" style="margin:0;">${esc(pr.objective)}</p>
                <div class="form-hint"><strong>Architecture:</strong> ${esc(pr.architecture)}</div>
                <ul class="tutor-bullet-list" style="margin:0; font-size:0.84rem;">
                  ${(pr.requirements || []).map((req) => `<li>${esc(req)}</li>`).join('')}
                </ul>
                <div style="display:flex; gap:0.4rem; flex-wrap:wrap; margin-top:auto; padding-top:0.5rem; border-top:1px solid var(--border-subtle);">
                  <button type="button" class="btn btn--primary btn--sm" data-start-project="${esc(pr.projectSpecId)}">Open in IDE →</button>
                  ${matchingSaved ? `<button type="button" class="btn btn--secondary btn--sm" data-submit-project="${esc(pr.projectSpecId)}" data-ws-id="${esc(matchingSaved.projectId)}">Submit Completed Project </button>` : ''}
                </div>
              </article>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  function renderDevSetupHtml() {
    const setup = homeData.devSetupModule;
    const checked = new Set(homeData.domains.coding.devSetupChecklist || []);
    const steps = setup.osGuides[setupOs] || [];
    return `
      <div class="stack-md">
        <div class="portal-callout">
          <strong>Privacy &amp; Safety Notice:</strong> ${esc(setup.privacyNotice)}
        </div>

        <div class="lab-catalog-grid">
          ${(setup.concepts || []).map((c) => `
            <div class="lab-panel-card stack-sm">
              <strong>${esc(c.title)}</strong>
              <p class="form-hint" style="margin:0; line-height:1.45;">${esc(c.summary)}</p>
            </div>
          `).join('')}
        </div>

        <div class="portal-block stack-sm">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
            <strong>OS Setup Checklist (${checked.size} steps checked)</strong>
            <div style="display:flex; gap:0.4rem;">
              ${['windows', 'macos', 'linux'].map((osKey) => `
                <button type="button" class="btn btn--sm ${setupOs === osKey ? 'btn--primary' : 'btn--secondary'}" data-setup-os="${osKey}">${osKey.toUpperCase()}</button>
              `).join('')}
            </div>
          </div>
          <div class="stack-sm">
            ${steps.map((st) => `
              <label class="blk-quiz-opt">
                <input type="checkbox" data-toggle-setup="${esc(st.stepId)}" ${checked.has(st.stepId) ? 'checked' : ''} />
                <span>${esc(st.label)}</span>
              </label>
            `).join('')}
          </div>
        </div>
      </div>
    `;
  }

  function render(data) {
    homeData = data;
    const host = document.getElementById(hostContainerId);
    if (!host) return;
    destroyAce();

    host.innerHTML = `
      <div class="stack-md">
        <div class="skill-subnav">
          <button type="button" class="tutor-chip ${subTab === 'paths' ? 'lab-chip--active' : ''}" data-c-tab="paths">6 Coding Paths</button>
          <button type="button" class="tutor-chip ${subTab === 'ide' ? 'lab-chip--active' : ''}" data-c-tab="ide">Lesson &amp; Code IDE</button>
          <button type="button" class="tutor-chip ${subTab === 'projects' ? 'lab-chip--active' : ''}" data-c-tab="projects">Build Projects</button>
          <button type="button" class="tutor-chip ${subTab === 'dev_setup' ? 'lab-chip--active' : ''}" data-c-tab="dev_setup">Local Setup Guide</button>
        </div>
        ${subTab === 'paths' ? renderPathModulesHtml() : ''}
        ${subTab === 'ide' ? renderIdeWorkspaceHtml() : ''}
        ${subTab === 'projects' ? renderProjectsCatalogHtml() : ''}
        ${subTab === 'dev_setup' ? renderDevSetupHtml() : ''}
      </div>
    `;

    bindEvents(host);
    if (subTab === 'ide') mountAceEditor();
  }

  function bindEvents(host) {
    host.querySelectorAll('[data-c-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncEditorToState();
        subTab = btn.dataset.cTab;
        statusBanner = null;
        render(homeData);
      });
    });

    host.querySelectorAll('[data-open-coding-path]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await apiRequest(`/skills/paths/coding/${btn.dataset.openCodingPath}`);
        activePathDetail = res.data;
        render(homeData);
      });
    });

    document.getElementById(`${hostContainerId}-back-paths`)?.addEventListener('click', () => {
      activePathDetail = null;
      render(homeData);
    });

    document.getElementById(`${hostContainerId}-back-to-path`)?.addEventListener('click', () => {
      subTab = 'paths';
      render(homeData);
    });

    host.querySelectorAll('[data-open-lesson]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lid = btn.dataset.openLesson;
        for (const m of activePathDetail?.path?.modules || []) {
          const hit = (m.lessons || []).find((l) => l.lessonId === lid);
          if (hit) {
            activeLesson = { ...hit, moduleId: m.moduleId };
            activeProject = null;
            activeFilePath = (hit.starterFiles?.[0] || hit.exercise?.starterFiles?.[0])?.path;
            guideTab = 'concepts';
            conceptIdx = 0;
            consoleTab = hit.exercise?.language === 'web' || activePathDetail?.path?.language === 'web' ? 'preview' : 'output';
            lastRunResult = null;
            lastEvalResult = null;
            hintStepShown = 0;
            statusBanner = null;
            subTab = 'ide';
            render(homeData);
            break;
          }
        }
      });
    });

    // Guided concept stepper tabs
    host.querySelectorAll('[data-guide-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncEditorToState();
        guideTab = btn.dataset.guideTab;
        if (guideTab === 'challenge' && activeLesson?.exercise?.starterFiles?.length && !activeProject) {
          // Offer starter cleanly without wiping if student prefers
        }
        render(homeData);
      });
    });

    host.querySelectorAll('[data-concept-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncEditorToState();
        conceptIdx = Number(btn.dataset.conceptIdx);
        render(homeData);
      });
    });

    document.getElementById(`${hostContainerId}-prev-concept`)?.addEventListener('click', () => {
      syncEditorToState();
      if (conceptIdx > 0) conceptIdx -= 1;
      render(homeData);
    });

    document.getElementById(`${hostContainerId}-next-concept`)?.addEventListener('click', () => {
      syncEditorToState();
      const total = (activeLesson?.conceptSteps || []).length;
      if (conceptIdx < total - 1) conceptIdx += 1;
      render(homeData);
    });

    document.getElementById(`${hostContainerId}-load-snippet`)?.addEventListener('click', () => {
      const snippet = activeLesson?.conceptSteps?.[conceptIdx]?.codeSnippet;
      if (!snippet) return;
      const files = currentFiles();
      const target = files.find((f) => f.path === activeFilePath) || files[0];
      if (target) target.content = `${snippet}\n`;
      if (aceInstance) aceInstance.setValue(target.content, -1);
      statusBanner = { type: 'info', msg: `Loaded Concept ${conceptIdx + 1} example into editor. Click "Run Code" to observe output!` };
      render(homeData);
    });

    document.getElementById(`${hostContainerId}-load-exercise-starter`)?.addEventListener('click', () => {
      if (activeLesson?.exercise?.starterFiles?.length) {
        activeProject = {
          title: activeLesson.exercise.title,
          language: activeLesson.exercise.language,
          files: JSON.parse(JSON.stringify(activeLesson.exercise.starterFiles)),
          pathId: activePathDetail?.path?.pathId,
          lessonId: activeLesson.lessonId,
          exerciseId: activeLesson.exercise.exerciseId
        };
        activeFilePath = activeProject.files[0].path;
        statusBanner = { type: 'info', msg: 'Exercise template loaded! Complete the TODO lines and click "Check Solution ".' };
        render(homeData);
      }
    });

    // Console switcher tabs
    host.querySelectorAll('[data-con-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncEditorToState();
        consoleTab = btn.dataset.conTab;
        render(homeData);
      });
    });

    // Coding IDE file tabs
    host.querySelectorAll('[data-open-file]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncEditorToState();
        activeFilePath = btn.dataset.openFile;
        render(homeData);
      });
    });

    document.getElementById(`${hostContainerId}-add-file`)?.addEventListener('click', () => {
      syncEditorToState();
      const name = window.prompt('Enter relative file path (e.g. helper.py, styles.css):');
      if (!name || !name.trim()) return;
      const files = currentFiles();
      if (!files.some((f) => f.path === name.trim())) {
        files.push({ path: name.trim(), content: '', isEntry: false });
      }
      activeFilePath = name.trim();
      render(homeData);
    });

    document.getElementById(`${hostContainerId}-rename-cur-file`)?.addEventListener('click', () => {
      syncEditorToState();
      if (!activeFilePath) return;
      const nextPath = window.prompt('Rename active file to:', activeFilePath);
      if (!nextPath || !nextPath.trim()) return;
      const f = currentFiles().find((x) => x.path === activeFilePath);
      if (f) f.path = nextPath.trim();
      activeFilePath = nextPath.trim();
      render(homeData);
    });

    document.getElementById(`${hostContainerId}-del-cur-file`)?.addEventListener('click', () => {
      syncEditorToState();
      const files = currentFiles();
      const idx = files.findIndex((f) => f.path === activeFilePath);
      if (idx >= 0 && files.length > 1) {
        files.splice(idx, 1);
        activeFilePath = files[0].path;
      }
      render(homeData);
    });

    document.getElementById(`${hostContainerId}-toggle-theme`)?.addEventListener('click', () => {
      syncEditorToState();
      darkTheme = !darkTheme;
      try { localStorage.setItem('saarth_ide_dark_mode', String(darkTheme)); } catch {}
      render(homeData);
    });

    document.getElementById(`${hostContainerId}-find-btn`)?.addEventListener('click', () => {
      if (aceInstance) aceInstance.execCommand('find');
    });

    document.getElementById(`${hostContainerId}-lang-sel`)?.addEventListener('change', (e) => {
      syncEditorToState();
      const nextLang = e.target.value;
      if (activeProject) activeProject.language = nextLang;
      else if (activeLesson?.exercise) activeLesson.exercise.language = nextLang;
      render(homeData);
    });

    document.getElementById(`${hostContainerId}-stdin`)?.addEventListener('input', (e) => {
      stdinText = e.target.value;
    });

    document.getElementById(`${hostContainerId}-save-proj`)?.addEventListener('click', async () => {
      syncEditorToState();
      const title = document.getElementById(`${hostContainerId}-proj-title`)?.value?.trim() || 'SAARTH Project';
      const files = currentFiles();
      const cap = getCapabilitySnapshot();
      const saveLocally = async () => {
        if (!userId) throw new Error('Offline save requires signed-in student session.');
        await enqueueOfflineEvent({
          userId,
          eventType: 'CODING_PROJECT_SAVED',
          targetId: activeProject?.projectId || title,
          payload: { projectId: activeProject?.projectId || null, title, language: currentLanguage(), files }
        });
        statusBanner = { type: 'success', msg: `Saved "${title}" locally on this device and queued for sync.` };
        render(homeData);
      };
      if (cap.level === 'offline') {
        await saveLocally();
        return;
      }
      try {
        if (activeProject?.projectId) {
          const res = await apiRequest(`/skills/projects/${activeProject.projectId}`, {
            method: 'PATCH',
            body: JSON.stringify({ title, files, lastStdin: stdinText })
          });
          activeProject = res.data.project;
        } else {
          const res = await apiRequest('/skills/projects', {
            method: 'POST',
            body: JSON.stringify({
              title,
              language: currentLanguage(),
              files,
              pathId: activePathDetail?.path?.pathId || null,
              lessonId: activeLesson?.lessonId || null,
              exerciseId: activeLesson?.exercise?.exerciseId || null
            })
          });
          activeProject = res.data.project;
        }
        statusBanner = { type: 'success', msg: `Saved workspace "${activeProject.title}" cleanly.` };
        await onProgressUpdated();
      } catch (err) {
        if (!err.status) await saveLocally();
        else { statusBanner = { type: 'error', msg: err.message }; render(homeData); }
      }
    });

    document.getElementById(`${hostContainerId}-fork-proj`)?.addEventListener('click', async () => {
      if (!activeProject) return;
      syncEditorToState();
      const res = await apiRequest('/skills/projects', {
        method: 'POST',
        body: JSON.stringify({
          title: `${activeProject.title} (Copy)`,
          language: currentLanguage(),
          files: currentFiles(),
          forkedFromProjectId: activeProject.projectId
        })
      });
      activeProject = res.data.project;
      statusBanner = { type: 'success', msg: `Duplicated workspace as "${activeProject.title}".` };
      await onProgressUpdated();
    });

    document.getElementById(`${hostContainerId}-new-proj`)?.addEventListener('click', async () => {
      const res = await apiRequest('/skills/projects', {
        method: 'POST',
        body: JSON.stringify({ title: 'New Coding Scratchpad', language: 'python' })
      });
      activeProject = res.data.project;
      activeLesson = null;
      activeFilePath = activeProject.files[0]?.path;
      statusBanner = { type: 'info', msg: 'Created new workspace.' };
      await onProgressUpdated();
    });

    document.getElementById(`${hostContainerId}-proj-switch`)?.addEventListener('change', async (e) => {
      const pid = e.target.value;
      if (!pid) { activeProject = null; render(homeData); return; }
      const res = await apiRequest(`/skills/projects/${pid}`);
      activeProject = res.data.project;
      activeFilePath = activeProject.files?.[0]?.path;
      stdinText = activeProject.lastStdin || '';
      render(homeData);
    });

    document.getElementById(`${hostContainerId}-export-proj`)?.addEventListener('click', () => {
      syncEditorToState();
      const bundle = JSON.stringify({ title: activeProject?.title || 'saartha-project', language: currentLanguage(), files: currentFiles() }, null, 2);
      const blob = new Blob([bundle], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(activeProject?.projectId || 'saartha_code')}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    document.getElementById(`${hostContainerId}-run-btn`)?.addEventListener('click', async () => {
      syncEditorToState();
      if (currentLanguage() === 'web') {
        webLogs = [];
        webPreviewKey += 1;
        consoleTab = 'preview';
        statusBanner = { type: 'info', msg: 'Live Web Preview refreshed inside opaque browser sandbox (works 100% offline!).' };
        render(homeData);
        return;
      }
      const compCap = isFeatureAvailable('compiled_coding_languages');
      if (!compCap.available) {
        consoleTab = 'output';
        statusBanner = { type: 'warning', msg: `${compCap.reason} You can still edit and click Save to keep your code locally.` };
        render(homeData);
        return;
      }
      running = true;
      consoleTab = 'output';
      statusBanner = null;
      render(homeData);
      try {
        const res = await apiRequest('/skills/coding/execute', {
          method: 'POST',
          body: JSON.stringify({
            language: currentLanguage(),
            files: currentFiles(),
            stdin: stdinText,
            projectId: activeProject?.projectId || null
          })
        });
        lastRunResult = res.data.execution;
      } catch (err) {
        statusBanner = { type: 'error', msg: err.message };
      }
      running = false;
      render(homeData);
    });

    document.getElementById(`${hostContainerId}-eval-btn`)?.addEventListener('click', async () => {
      if (!activeLesson?.exercise) return;
      syncEditorToState();
      running = true;
      consoleTab = 'tests';
      statusBanner = null;
      render(homeData);
      try {
        const res = await apiRequest('/skills/coding/evaluate', {
          method: 'POST',
          body: JSON.stringify({
            exerciseId: activeLesson.exercise.exerciseId,
            files: currentFiles(),
            projectId: activeProject?.projectId || null
          })
        });
        lastEvalResult = res.data.evaluation;
        if (lastEvalResult.allPassed) {
          statusBanner = { type: 'success', msg: `All test cases passed! Coding level: ${res.data.currentLevel}.` };
          await onProgressUpdated();
        }
      } catch (err) {
        statusBanner = { type: 'error', msg: err.message };
      }
      running = false;
      render(homeData);
    });

    document.getElementById(`${hostContainerId}-show-hint`)?.addEventListener('click', () => {
      const total = (activeLesson?.exercise?.hints || []).length;
      if (hintStepShown < total) hintStepShown += 1;
      render(homeData);
    });

    host.querySelectorAll('[data-coding-act]').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const actId = form.dataset.codingAct;
        const checked = form.querySelector(`input[name="act_${actId}"]:checked`);
        if (!checked) return;
        const res = await apiRequest('/skills/lessons/complete-activity', {
          method: 'POST',
          body: JSON.stringify({
            domain: 'coding',
            pathId: activePathDetail?.path?.pathId,
            moduleId: activeLesson?.moduleId,
            lessonId: activeLesson?.lessonId,
            activityId: actId,
            answer: checked.value
          })
        });
        statusBanner = { type: res.data.passed ? 'success' : 'error', msg: res.data.feedback };
        await onProgressUpdated();
      });
    });

    document.getElementById(`${hostContainerId}-ask-mentor`)?.addEventListener('click', () => {
      onOpenMentor(getMentorContext());
    });

    // Projects tab
    host.querySelectorAll('[data-start-project]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const specId = btn.dataset.startProject;
        const res = await apiRequest('/skills/projects', {
          method: 'POST',
          body: JSON.stringify({ projectSpecId: specId })
        });
        activeProject = res.data.project;
        activeLesson = null;
        activeFilePath = activeProject.files[0]?.path;
        consoleTab = activeProject.language === 'web' ? 'preview' : 'output';
        subTab = 'ide';
        await onProgressUpdated();
      });
    });

    host.querySelectorAll('[data-submit-project]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await apiRequest('/skills/coding/submit-project', {
            method: 'POST',
            body: JSON.stringify({
              projectSpecId: btn.dataset.submitProject,
              projectId: btn.dataset.wsId
            })
          });
          statusBanner = { type: 'success', msg: `Project verified! Coding level: ${res.data.currentLevel}.` };
          await onProgressUpdated();
        } catch (err) {
          statusBanner = { type: 'error', msg: err.message };
          render(homeData);
        }
      });
    });

    // Dev setup checklist tab
    host.querySelectorAll('[data-setup-os]').forEach((btn) => {
      btn.addEventListener('click', () => { setupOs = btn.dataset.setupOs; render(homeData); });
    });
    host.querySelectorAll('[data-toggle-setup]').forEach((chk) => {
      chk.addEventListener('change', async () => {
        const res = await apiRequest('/skills/dev-setup/toggle', {
          method: 'POST',
          body: JSON.stringify({ stepId: chk.dataset.toggleSetup })
        });
        homeData.domains.coding.devSetupChecklist = res.data.devSetupChecklist;
      });
    });
  }

  window.addEventListener('message', (ev) => {
    if (ev.data && ev.data.__saarthaWebSandbox) {
      webLogs.push(`[${ev.data.level}] ${ev.data.text}`);
      const logBox = document.getElementById(hostContainerId)?.querySelector('.skill-console-pre');
      if (logBox) logBox.textContent = webLogs.join('\n');
    }
  });

  async function openPath(pathId, { openFirstLesson = false } = {}) {
    if (!homeData) return false;
    const res = await apiRequest(`/skills/paths/coding/${encodeURIComponent(pathId)}`);
    activePathDetail = res.data;
    subTab = 'paths';
    if (openFirstLesson) {
      const firstMod = activePathDetail?.path?.modules?.[0];
      const firstLes = firstMod?.lessons?.[0];
      if (firstLes) {
        activeLesson = { ...firstLes, moduleId: firstMod.moduleId };
        activeProject = null;
        activeFilePath = (firstLes.starterFiles?.[0] || firstLes.exercise?.starterFiles?.[0])?.path;
        guideTab = 'concepts';
        conceptIdx = 0;
        consoleTab = firstLes.exercise?.language === 'web' || activePathDetail?.path?.language === 'web' ? 'preview' : 'output';
        lastRunResult = null;
        lastEvalResult = null;
        hintStepShown = 0;
        statusBanner = null;
        subTab = 'ide';
      }
    }
    render(homeData);
    return true;
  }

  return {
    render,
    openPath,
    destroyAce,
    getMentorContext
  };
}
