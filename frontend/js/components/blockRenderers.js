function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeSvgMarkup(rawSvg) {
  const s = String(rawSvg || '');
  if (!s.includes('<svg')) return '';
  return s
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, '')
    .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, '')
    .replace(/javascript:/gi, '');
}

function renderAudioWidget(block, docId, ap = {}) {
  const asset = block.audioAsset || { status: 'not_generated' };
  const isReady = asset.status === 'ready' && asset.storageFilename;
  const isFailed = asset.status === 'failed';
  const segments = Array.isArray(block.audioTranscriptSegments) ? block.audioTranscriptSegments : [];
  const rate = ap.suggestedAudioRate || 1.0;

  let statusHtml = '';
  if (isReady) {
    statusHtml = `<span class="status-badge status-badge--active">Audio Ready (${escapeHtml(asset.language || block.language || 'en')})</span>`;
  } else if (isFailed) {
    statusHtml = `<span class="status-badge status-badge--error">Audio Generation Failed · Transcript Active</span>`;
  } else {
    statusHtml = `<span class="status-badge status-badge--warning">Audio WAV Not Generated Yet · Transcript Ready</span>`;
  }

  return `
    <div class="blk-audio-box stack-sm" data-audio-root="${escapeHtml(block.blockId)}">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
        ${statusHtml}
        <span class="form-hint">${asset.durationEstimateSec ? `Est. ${asset.durationEstimateSec}s` : ''}${asset.wordCount ? ` · ${asset.wordCount} words` : ''}</span>
      </div>

      ${isFailed && asset.errorMessage ? `<div class="form-hint" style="color:#991b1b;">Error detail: ${escapeHtml(asset.errorMessage)}</div>` : ''}

      ${isReady ? `
        <div class="blk-audio-controls stack-sm">
          <audio class="blk-audio-el" controls preload="metadata" data-playback-rate="${rate}" src="/api/documents/${encodeURIComponent(docId)}/learning-blocks/${encodeURIComponent(block.blockId)}/audio" style="width:100%;"></audio>
          <div style="display:flex; gap:0.4rem; align-items:center; flex-wrap:wrap;">
            <button type="button" class="btn btn--secondary btn--sm" data-audio-action="play">Play</button>
            <button type="button" class="btn btn--ghost btn--sm" data-audio-action="pause">Pause</button>
            <button type="button" class="btn btn--ghost btn--sm" data-audio-action="replay">Replay</button>
            <span class="form-hint" style="margin-left:auto;">Speed:</span>
            <button type="button" class="btn btn--ghost btn--sm" data-audio-rate="0.85">0.85x</button>
            <button type="button" class="btn btn--ghost btn--sm" data-audio-rate="1">1.0x</button>
            <button type="button" class="btn btn--ghost btn--sm" data-audio-rate="1.15">1.15x</button>
          </div>
        </div>
      ` : `
        <div style="display:flex; gap:0.5rem; align-items:center; flex-wrap:wrap;">
          ${block.audioReadyScript ? `<button type="button" class="btn btn--secondary btn--sm" data-browser-tts="${escapeHtml(block.blockId)}" data-tts-rate="${rate}">Play Browser Voice Fallback</button>` : ''}
          <span class="form-hint">No pre-synthesized audio file stored yet; full synced transcript shown below.</span>
        </div>
      `}

      ${(ap.pronunciationCues || []).length ? `
        <div class="blk-pronounce-bar">
          <strong>Pronunciation Support:</strong>
          ${ap.pronunciationCues.map((pc) => `<span class="cnv-chip"><strong>${escapeHtml(pc.term)}</strong> (${escapeHtml(pc.pronunciationHint)})</span>`).join('')}
        </div>
      ` : ''}

      ${segments.length ? `
        <div class="blk-transcript-list stack-sm">
          <strong>Synchronized Transcript ${isReady ? '(click any segment to jump)' : ''}</strong>
          ${segments.map((seg, i) => `
            <div class="blk-transcript-seg" data-seg-idx="${i}" data-seg-start="${Number(seg.startSec || 0)}" data-seg-end="${Number(seg.endSec || 0)}">
              <span class="blk-seg-cue">${escapeHtml(seg.startLabel || `Part ${i + 1}`)}${seg.startSec !== undefined ? ` · ${seg.startSec}s` : ''}</span>
              <span>${escapeHtml(seg.text)}</span>
            </div>
          `).join('')}
        </div>
      ` : (block.audioReadyScript ? `<div class="portal-callout">${escapeHtml(block.audioReadyScript)}</div>` : '')}
    </div>
  `;
}

function renderMermaidAsSvg(mermaidCode, caption = 'Topic & Concept Connection Map') {
  const raw = String(mermaidCode || '').trim();
  if (!raw || !raw.includes('-->')) return '';

  const nodesMap = new Map();
  const edges = [];

  const ensureNode = (rawToken) => {
    const t = String(rawToken || '').trim();
    const m = t.match(/^([A-Za-z0-9_]+)\s*(?:\["([^"]+)"\]|\["?([^\]"]+)"?\]|\(([^)]+)\)|\{([^}]+)\})?$/);
    const id = m ? m[1] : t.replace(/[^A-Za-z0-9_]/g, '_');
    const label = m ? (m[2] || m[3] || m[4] || m[5] || id) : t;
    if (!nodesMap.has(id)) {
      nodesMap.set(id, { id, label: String(label).slice(0, 34) });
    } else if (m && (m[2] || m[3] || m[4] || m[5])) {
      nodesMap.get(id).label = String(m[2] || m[3] || m[4] || m[5]).slice(0, 34);
    }
    return id;
  };

  for (const line of raw.split('\n').slice(1)) {
    const clean = line.trim();
    if (!clean || clean.startsWith('%%') || clean.startsWith('style ') || clean.startsWith('class')) continue;
    const edgeMatch = clean.match(/^(.+?)\s*--+>(?:\|([^|]+)\|)?\s*(.+)$/);
    if (edgeMatch) {
      const fromId = ensureNode(edgeMatch[1]);
      const edgeLabel = (edgeMatch[2] || '').trim().replace(/_/g, ' ').slice(0, 18);
      const toId = ensureNode(edgeMatch[3]);
      edges.push({ from: fromId, to: toId, label: edgeLabel });
    } else {
      const solo = clean.match(/^([A-Za-z0-9_]+)\s*(?:\["([^"]+)"\]|\(([^)]+)\))$/);
      if (solo) ensureNode(clean);
    }
  }

  const nodeList = Array.from(nodesMap.values());
  if (!nodeList.length) return '';

  // Compute topological row depths
  const inDegree = new Map(nodeList.map((n) => [n.id, 0]));
  const children = new Map(nodeList.map((n) => [n.id, []]));
  edges.forEach((e) => {
    inDegree.set(e.to, (inDegree.get(e.to) || 0) + 1);
    children.get(e.from)?.push(e.to);
  });

  const depth = new Map();
  const queue = nodeList.filter((n) => (inDegree.get(n.id) || 0) === 0).map((n) => n.id);
  if (!queue.length) queue.push(nodeList[0].id);
  queue.forEach((id) => depth.set(id, 0));

  for (let i = 0; i < queue.length; i++) {
    const curr = queue[i];
    const d = depth.get(curr) || 0;
    for (const nxt of (children.get(curr) || [])) {
      const nextD = Math.min(4, Math.max(depth.get(nxt) ?? 0, d + 1));
      if (!depth.has(nxt) || depth.get(nxt) < nextD) {
        depth.set(nxt, nextD);
        if (!queue.includes(nxt)) queue.push(nxt);
      }
    }
  }
  nodeList.forEach((n) => {
    if (!depth.has(n.id)) depth.set(n.id, 1);
  });

  const rowsByDepth = new Map();
  nodeList.forEach((n) => {
    const d = depth.get(n.id) || 0;
    if (!rowsByDepth.has(d)) rowsByDepth.set(d, []);
    rowsByDepth.get(d).push(n);
  });

  const sortedDepths = Array.from(rowsByDepth.keys()).sort((a, b) => a - b);
  const svgW = 700;
  const rowGap = 92;
  const topPad = 48;
  const nodeW = 160;
  const nodeH = 44;
  const pos = new Map();

  sortedDepths.forEach((d, rIdx) => {
    const rowNodes = rowsByDepth.get(d);
    const totalRowW = rowNodes.length * nodeW + Math.max(0, rowNodes.length - 1) * 20;
    const startX = Math.max(16, Math.round((svgW - totalRowW) / 2));
    const y = topPad + rIdx * rowGap;
    rowNodes.forEach((n, cIdx) => {
      pos.set(n.id, { x: startX + cIdx * (nodeW + 20), y, w: nodeW, h: nodeH, label: n.label });
    });
  });

  const svgH = Math.max(210, topPad + sortedDepths.length * rowGap + 24);
  const markerId = `mmd_arr_${Math.abs(raw.length * 31)}`;

  const edgeSvg = edges.map((e) => {
    const a = pos.get(e.from);
    const b = pos.get(e.to);
    if (!a || !b) return '';
    const x1 = a.x + a.w / 2;
    const y1 = a.y + a.h;
    const x2 = b.x + b.w / 2;
    const y2 = b.y;
    const mx = Math.round((x1 + x2) / 2);
    const my = Math.round((y1 + y2) / 2);
    return `
      <path d="M${x1} ${y1} Q${mx} ${my} ${x2} ${y2 - 3}" fill="none" stroke="#995528" stroke-width="1.8" marker-end="url(#${markerId})" />
      ${e.label ? `<rect x="${mx - 44}" y="${my - 9}" width="88" height="16" rx="4" fill="#fffdf8" stroke="#e5dccb" /><text x="${mx}" y="${my + 2}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#6e6053">${escapeHtml(e.label)}</text>` : ''}
    `;
  }).join('');

  const nodeColor = (id) => {
    if (id.startsWith('PR')) return { fill: '#eef3e1', stroke: '#4f5e31' };
    if (id.startsWith('ST')) return { fill: '#fedb72', stroke: '#b86c39' };
    if (id.startsWith('F')) return { fill: '#eff6ff', stroke: '#1d4ed8' };
    if (id.startsWith('NX')) return { fill: '#f3e8ff', stroke: '#7e22ce' };
    return { fill: '#fff7ed', stroke: '#da9461' };
  };

  const nodeSvg = nodeList.map((n) => {
    const p = pos.get(n.id);
    const c = nodeColor(n.id);
    const line1 = n.label.length > 21 ? n.label.slice(0, 21) : n.label;
    const line2 = n.label.length > 21 ? n.label.slice(21, 42) : '';
    return `
      <rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="8" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.8" />
      <text x="${p.x + p.w / 2}" y="${line2 ? p.y + 19 : p.y + 26}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#1f1914">${escapeHtml(line1)}</text>
      ${line2 ? `<text x="${p.x + p.w / 2}" y="${p.y + 33}" text-anchor="middle" font-size="10" fill="#4e4237">${escapeHtml(line2)}</text>` : ''}
    `;
  }).join('');

  const svg = `
    <svg viewBox="0 0 ${svgW} ${svgH}" width="100%" role="img" aria-label="${escapeHtml(caption)}" style="max-width:700px;height:auto;background:#fff3da;border:1px solid #472d30;">
      <defs>
        <marker id="${markerId}" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
          <polygon points="0 0, 8 3, 0 6" fill="#995528" />
        </marker>
      </defs>
      <text x="${svgW / 2}" y="24" text-anchor="middle" font-size="12.5" font-weight="700" fill="#1f1914">${escapeHtml(caption)}</text>
      ${edgeSvg}
      ${nodeSvg}
    </svg>
  `.trim();

  return `
    <figure class="blk-svg-stage stack-sm">
      <div class="blk-svg-wrap">${svg}</div>
      <figcaption style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
        <strong>${escapeHtml(caption)}</strong>
        <span class="form-hint">Interactive Mermaid Topic Connection Graph (${nodeList.length} nodes · ${edges.length} links)</span>
      </figcaption>
      <details>
        <summary class="form-hint" style="cursor:pointer;">View Mermaid Graph Syntax</summary>
        <pre style="margin:0.35rem 0 0; font-size:0.78rem; background:#fff3da; padding:0.5rem; border:1px solid rgba(71,45,48,0.25); overflow:auto;">${escapeHtml(raw)}</pre>
      </details>
    </figure>
  `;
}

function renderDiagramVisualBlock(block, docId) {
  const curatedImages = (block.visualAssets || []).filter((v) => v.imageUrl);
  const svgs = (block.visualAssets || []).filter((v) => !v.imageUrl && v.svgMarkup && v.svgMarkup.includes('<svg'));
  const mmdRefs = (block.visualReferences || []).filter((v) => v.assetType === 'mermaid' && v.mermaidDiagram);
  const topMermaid = (!mmdRefs.length && block.mermaidTopicGraph) ? block.mermaidTopicGraph : '';
  const imgRefs = (block.visualReferences || []).filter((v) => v.imageFilename);
  const stages = Array.isArray(block.processStages) ? block.processStages : [];

  return `
    <div class="blk-diagram-root stack-md">
      ${curatedImages.length ? curatedImages.map((v) => `
        <figure class="blk-svg-stage stack-sm">
          <img src="${escapeHtml(v.imageUrl)}" alt="${escapeHtml(v.caption || 'Visual Diagram')}" style="width:100%; height:auto; display:block;" />
          <figcaption style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
            <strong>${escapeHtml(v.caption || 'Detailed Diagram')}</strong>
            ${(v.labels || []).length ? `<span class="form-hint">Key Elements: ${escapeHtml(v.labels.slice(0, 5).join(' · '))}</span>` : ''}
          </figcaption>
        </figure>
      `).join('') : ''}

      ${!curatedImages.length && svgs.length ? svgs.map((v) => `
        <figure class="blk-svg-stage stack-sm">
          <div class="blk-svg-wrap">${sanitizeSvgMarkup(v.svgMarkup)}</div>
          <figcaption style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
            <strong>${escapeHtml(v.caption || 'Visual Diagram')}</strong>
            ${(v.labels || []).length ? `<span class="form-hint">Labels: ${escapeHtml(v.labels.slice(0, 5).join(' · '))}</span>` : ''}
          </figcaption>
        </figure>
      `).join('') : ''}

      ${mmdRefs.map((m) => renderMermaidAsSvg(m.mermaidDiagram, m.caption || 'Cross-Topic Concept Graph')).join('')}
      ${topMermaid ? renderMermaidAsSvg(topMermaid, `${block.subtopic || block.title} — Topic Connection Graph`) : ''}

      ${stages.length ? `
        <div class="blk-stage-flow stack-sm">
          <strong>Sequential Mechanism / Stages</strong>
          <div class="blk-stage-grid">
            ${stages.map((st) => `
              <div class="blk-stage-card">
                <span class="blk-stage-num">Stage ${escapeHtml(st.stageNumber)}</span>
                <strong>${escapeHtml(st.title || st.stageTitle || `Concept ${st.stageNumber}`)}</strong>
                <p class="form-hint" style="margin:0.2rem 0 0;">${escapeHtml(st.description)}</p>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      ${imgRefs.length ? `
        <details class="blk-meta-drawer">
          <summary style="cursor:pointer; font-weight:600; font-size:0.86rem;">Reference: Original Textbook Page Figure(s) (${imgRefs.length})</summary>
          <div class="stack-sm" style="margin-top:0.5rem;">
            ${imgRefs.map((v) => `
              <figure class="blk-svg-stage stack-sm">
                <img src="/api/documents/${encodeURIComponent(docId)}/diagrams/${encodeURIComponent(v.imageFilename)}" alt="${escapeHtml(v.caption || 'Textbook figure')}" style="max-width:100%; max-height:240px; display:block; margin:0 auto;" />
                <figcaption class="form-hint"><strong>Page ${escapeHtml(v.pageNumber || '?')}:</strong> ${escapeHtml(v.caption || 'Source figure')}</figcaption>
              </figure>
            `).join('')}
          </div>
        </details>
      ` : ''}

      ${!curatedImages.length && !svgs.length && !mmdRefs.length && !topMermaid && !imgRefs.length ? `<div class="portal-callout">No diagram asset attached yet for this visual block.</div>` : ''}
    </div>
  `;
}

function renderComparisonTableBlock(block) {
  let tbl = block.comparisonTable;
  if (!tbl || !Array.isArray(tbl.headers) || tbl.headers.length < 2) {
    const refTbl = (block.visualReferences || []).find((v) => v.tableData?.headers?.length >= 2);
    if (refTbl) tbl = { title: refTbl.caption, headers: refTbl.tableData.headers, rows: refTbl.tableData.rows, caption: refTbl.description };
  }

  if (!tbl || !Array.isArray(tbl.headers) || tbl.headers.length < 2 || !Array.isArray(tbl.rows) || !tbl.rows.length) {
    return `<div class="portal-callout">Structured comparison table is missing valid columns or rows. Edit or regenerate this block before publishing.</div>`;
  }

  return `
    <div class="blk-table-wrap stack-sm">
      ${tbl.title ? `<strong>${escapeHtml(tbl.title)}</strong>` : ''}
      <div style="overflow-x:auto;">
        <table class="blk-compare-table">
          <thead>
            <tr>${tbl.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr>
          </thead>
          <tbody>
            ${tbl.rows.map((row) => `
              <tr>${(Array.isArray(row) ? row : [row]).map((cell, ci) => `<td class="${ci === 0 ? 'blk-td-lead' : ''}">${escapeHtml(cell)}</td>`).join('')}</tr>
            `).join('')}
          </tbody>
        </table>
      </div>
      ${tbl.caption ? `<div class="form-hint">${escapeHtml(tbl.caption)}</div>` : ''}
    </div>
  `;
}

function renderFormulaAndWorkedExampleBlock(block, ap = {}) {
  const formulas = block.structuredFormulas?.length
    ? block.structuredFormulas
    : (block.formulasAndDerivations || []).map((f) => ({
        title: f.title,
        expression: f.expression,
        variables: f.variables || [],
        derivationSteps: f.derivationNotes ? [f.derivationNotes] : [],
        finalResult: f.expression
      }));
  const examples = block.workedExampleStruct?.length
    ? block.workedExampleStruct
    : (block.workedExamples || []).map((ex) => ({
        title: ex.title,
        problemStatement: ex.problemStatement,
        steps: (ex.solutionSteps || []).map((st, idx) => ({ stepNumber: idx + 1, operation: st, reasoning: '' })),
        finalAnswer: (ex.solutionSteps && ex.solutionSteps[ex.solutionSteps.length - 1]) || ''
      }));

  const seenFormulaExpr = new Set();
  const cleanFormulas = formulas.filter((f) => {
    const expr = String(f.expression || '').trim();
    const k = expr.toLowerCase();
    if (!expr || seenFormulaExpr.has(k)) return false;
    seenFormulaExpr.add(k);
    return true;
  });

  const scaffoldHints = (ap.expandedFormulaNotes || []).filter((n) => {
    const hintText = String(n.variableGuide || '').trim();
    return hintText && n.title && hintText.toLowerCase() !== String(n.title).toLowerCase();
  });

  return `
    <div class="stack-md">
      ${cleanFormulas.map((f) => `
        <div class="blk-formula-card stack-sm">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
            <strong>${escapeHtml(f.title && f.title !== f.expression ? f.title : 'Key Formula')}</strong>
            ${f.units ? `<span class="cnv-chip">Units: ${escapeHtml(f.units)}</span>` : ''}
          </div>
          <div class="blk-formula-expr">${escapeHtml(f.expression)}</div>
          ${(f.variables || []).length ? `
            <div class="blk-var-grid">
              ${f.variables.map((v) => `<span class="blk-var-chip"><code>${escapeHtml(v.symbol)}</code> = ${escapeHtml(v.meaning)}${v.unit ? ` (${escapeHtml(v.unit)})` : ''}</span>`).join('')}
            </div>
          ` : ''}
          ${(f.derivationSteps || []).length ? `
            <div>
              <strong style="font-size:0.86rem;">Conceptual Steps</strong>
              <ol class="portal-bullet-list">${f.derivationSteps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ol>
            </div>
          ` : ''}
          ${f.substitutionExample ? `<div class="portal-callout"><strong>Worked Substitution:</strong> ${escapeHtml(f.substitutionExample)}</div>` : ''}
        </div>
      `).join('')}

      ${scaffoldHints.length ? `
        <div class="portal-callout stack-sm">
          <strong>Variable Quick-Reference</strong>
          ${scaffoldHints.map((n) => `<div class="form-hint"><strong>${escapeHtml(n.title)}:</strong> ${escapeHtml(n.variableGuide)}</div>`).join('')}
        </div>
      ` : ''}

      ${examples.map((ex) => `
        <div class="blk-example-card stack-sm">
          <strong>${escapeHtml(ex.title || 'Worked Example')}</strong>
          <div class="blk-problem-box">${escapeHtml(ex.problemStatement)}</div>
          ${(ex.givenValues || []).length ? `<div class="form-hint"><strong>Given:</strong> ${escapeHtml(ex.givenValues.join(' · '))}</div>` : ''}
          ${(ex.steps || []).length ? `
            <ol class="blk-step-list">
              ${ex.steps.map((s) => `
                <li>
                  <div><strong>Step ${escapeHtml(s.stepNumber)}:</strong> ${escapeHtml(s.operation)}</div>
                  ${s.reasoning ? `<div class="form-hint">${escapeHtml(s.reasoning)}</div>` : ''}
                </li>
              `).join('')}
            </ol>
          ` : ''}
          ${ex.finalAnswer ? `<div class="blk-final-ans"><strong>Result:</strong> ${escapeHtml(ex.finalAnswer)}${(ex.units && !String(ex.finalAnswer).toLowerCase().includes(String(ex.units).toLowerCase())) ? ` ${escapeHtml(ex.units)}` : ''}</div>` : ''}
        </div>
      `).join('')}
    </div>
  `;
}

function renderDetailedExplanationBlock(block, ap = {}, options = {}) {
  const sections = Array.isArray(block.structuredSections) ? block.structuredSections : [];
  const useChunks = Boolean(options.chunked && ap.readingChunks?.length);

  if (useChunks) {
    return `
      <div class="stack-sm">
        ${ap.plainLanguageBridge ? `<div class="portal-callout"><strong>Quick Bridge:</strong> ${escapeHtml(ap.plainLanguageBridge)}</div>` : ''}
        ${ap.readingChunks.map((ch) => `<p class="reader-chunk">${escapeHtml(ch)}</p>`).join('')}
      </div>
    `;
  }

  if (sections.length > 0) {
    return `
      <div class="stack-md">
        ${ap.plainLanguageBridge ? `<div class="portal-callout"><strong>Quick Bridge:</strong> ${escapeHtml(ap.plainLanguageBridge)}</div>` : ''}
        ${sections.map((sec) => `
          <section class="blk-teach-sec stack-sm">
            <h4>${escapeHtml(sec.heading)}</h4>
            ${sec.summaryLine ? `<p class="blk-lead-line">${escapeHtml(sec.summaryLine)}</p>` : ''}
            ${(sec.paragraphs || []).map((p) => `<p class="blk-body-p">${escapeHtml(p)}</p>`).join('')}
            ${(sec.keyTerms || []).length ? `
              <div class="blk-term-grid">
                ${sec.keyTerms.map((kt) => `<div class="blk-term-pill"><strong>${escapeHtml(kt.term)}:</strong> ${escapeHtml(kt.definition)}</div>`).join('')}
              </div>
            ` : ''}
            ${sec.exampleHighlight ? `<div class="portal-callout"><strong>Example:</strong> ${escapeHtml(sec.exampleHighlight)}</div>` : ''}
          </section>
        `).join('')}
        ${block.mermaidTopicGraph ? renderMermaidAsSvg(block.mermaidTopicGraph, `${block.subtopic || 'Subtopic'} — Concept & Topic Connection Map`) : ''}
      </div>
    `;
  }

  const cleanParas = String(block.explanation || '')
    .replace(/^#{1,6}\s*/gm, '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  return `
    <div class="stack-sm">
      ${cleanParas.map((p) => `<p class="blk-body-p">${escapeHtml(p)}</p>`).join('')}
    </div>
  `;
}

function renderConciseSummaryBlock(block) {
  const cs = block.conciseSummary || {};
  const takeaways = cs.keyTakeaways?.length ? cs.keyTakeaways : (block.stepByStepExplanation || []);
  const glossary = cs.quickGlossary?.length ? cs.quickGlossary : (block.keyTerminology || []);
  const formulas = cs.mustRememberFormulas?.length
    ? cs.mustRememberFormulas
    : (block.structuredFormulas || block.formulasAndDerivations || []).map((f) => `${f.title}: ${f.expression}`);

  return `
    <div class="stack-md">
      ${takeaways.length ? `
        <div class="blk-teach-sec stack-sm">
          <strong>Key Takeaways</strong>
          <ul class="portal-bullet-list">${takeaways.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>
        </div>
      ` : `<p class="blk-body-p">${escapeHtml(block.explanation || '')}</p>`}

      ${glossary.length ? `
        <div class="stack-sm">
          <strong>Essential Terminology</strong>
          <div class="blk-term-grid">
            ${glossary.map((g) => `<div class="blk-term-pill"><strong>${escapeHtml(g.term)}:</strong> ${escapeHtml(g.definition)}</div>`).join('')}
          </div>
        </div>
      ` : ''}

      ${formulas.length ? `
        <div class="stack-sm">
          <strong>Must-Remember Formulas</strong>
          ${formulas.map((f) => `<div class="blk-formula-expr" style="font-size:0.98rem;">${escapeHtml(f)}</div>`).join('')}
        </div>
      ` : ''}
    </div>
  `;
}

function renderStoryBlock(block) {
  const ns = block.narrativeStory || {};
  const paras = String(ns.narrativeText || block.explanation || '')
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .reduce((acc, s, i) => {
      const idx = Math.floor(i / 2);
      acc[idx] = acc[idx] ? `${acc[idx]} ${s}` : s;
      return acc;
    }, []);

  return `
    <div class="blk-story-card stack-sm">
      ${ns.setting ? `<div class="blk-story-eyebrow">${escapeHtml(ns.setting)}</div>` : ''}
      ${paras.map((p) => `<p class="blk-body-p">${escapeHtml(p)}</p>`).join('')}
      ${ns.conceptTakeaway ? `<div class="portal-callout"><strong>Concept Connection:</strong> ${escapeHtml(ns.conceptTakeaway)}</div>` : ''}
    </div>
  `;
}

function renderQuizOrPracticeBlock(block, ap = {}) {
  const items = block.quizItems?.length
    ? block.quizItems
    : (block.independentQuizItems?.length
        ? block.independentQuizItems
        : (block.practiceQuestions || []).map((pq, idx) => ({
            questionText: pq.questionText,
            questionType: pq.questionType || 'short_answer',
            options: [],
            correctOption: pq.answerOrSolution || '',
            hint: block.guidedPracticeHints?.[idx]?.stepHint || '',
            feedbackCorrect: pq.answerOrSolution ? `Correct: ${pq.answerOrSolution}` : 'Well done!',
            feedbackIncorrect: pq.answerOrSolution ? `Review: ${pq.answerOrSolution}` : 'Re-check concept notes.',
            explanation: pq.answerOrSolution || ''
          })));

  const misconceptions = block.misconceptionsAndCorrections || [];
  const scaffolds = ap.writingPromptScaffolds || [];

  return `
    <div class="stack-md" data-quiz-root="${escapeHtml(block.blockId)}">
      ${misconceptions.length ? `
        <div class="stack-sm">
          <strong>Misconceptions &amp; Corrections</strong>
          <div class="blk-misc-grid">
            ${misconceptions.map((mc) => `
              <div class="blk-misc-card">
                <div class="form-hint" style="color:#991b1b;"><strong>Common Misconception:</strong> ${escapeHtml(mc.misconception)}</div>
                <div style="margin-top:0.25rem;"><strong>Scientific Clarification:</strong> ${escapeHtml(mc.correction)}</div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      ${items.length ? items.map((q, qi) => `
        <div class="blk-quiz-card stack-sm" data-quiz-item="${qi}" data-correct="${escapeHtml(q.correctOption || '')}">
          <div><strong>Q${qi + 1}.</strong> ${escapeHtml(q.questionText)}</div>
          ${q.options?.length >= 2 ? `
            <div class="stack-sm">
              ${q.options.map((opt, oi) => `
                <label class="blk-quiz-opt">
                  <input type="radio" name="quiz_${escapeHtml(block.blockId)}_${qi}" value="${escapeHtml(opt)}" />
                  <span>${escapeHtml(opt)}</span>
                </label>
              `).join('')}
            </div>
          ` : `
            <input type="text" class="form-input" data-quiz-text="${qi}" placeholder="Type your reasoning or answer here..." />
          `}
          ${scaffolds[qi]?.starterFrame ? `<div class="form-hint">${escapeHtml(scaffolds[qi].starterFrame)}</div>` : ''}
          <div style="display:flex; gap:0.45rem; flex-wrap:wrap; align-items:center;">
            ${q.hint ? `<button type="button" class="btn btn--ghost btn--sm" data-quiz-hint="${qi}">Show Hint</button>` : ''}
            <button type="button" class="btn btn--secondary btn--sm" data-quiz-check="${qi}">Check Answer</button>
          </div>
          ${q.hint ? `<div class="portal-callout hidden" data-quiz-hint-box="${qi}">${escapeHtml(q.hint)}</div>` : ''}
          <div class="form-hint hidden" data-quiz-feedback="${qi}"></div>
        </div>
      `).join('') : '<p class="form-hint">No practice items configured yet.</p>'}
    </div>
  `;
}

function renderRecallApplicationBlock(block) {
  const recall = block.recallItems || [];
  const scenarios = block.realWorldScenarios || (block.practicalApplications || []).map((a, i) => ({
    title: `Application ${i + 1}`,
    context: a,
    conceptLink: ''
  }));

  return `
    <div class="stack-md">
      ${recall.length ? `
        <div class="stack-sm">
          <strong>Active Recall Flashcards</strong>
          <div class="blk-flash-grid">
            ${recall.map((r, idx) => `
              <div class="blk-flash-card stack-sm">
                <div><strong>${escapeHtml(r.conceptTitle || `Card ${idx + 1}`)}</strong></div>
                <div class="form-hint">${escapeHtml(r.prompt)}</div>
                <button type="button" class="btn btn--ghost btn--sm" data-flash-toggle="${idx}" style="align-self:flex-start;">Reveal Answer</button>
                <div class="portal-callout hidden" data-flash-ans="${idx}">${escapeHtml(r.answer)}</div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      ${scenarios.length ? `
        <div class="stack-sm">
          <strong>Real-World Contexts &amp; Applications</strong>
          <div class="stack-sm">
            ${scenarios.map((s) => `
              <div class="portal-callout stack-sm">
                <strong>${escapeHtml(s.title)}</strong>
                <p style="margin:0;">${escapeHtml(s.context)}</p>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}
    </div>
  `;
}

export function renderLearningBlockContent(block, { docId = '', mode = 'student', adaptedPresentation = null, chunked = false } = {}) {
  const fmt = block.format || block.blockType || 'detailed_explanation';
  const ap = adaptedPresentation || block.adaptedPresentation || {};

  if (fmt === 'diagram_visual' || fmt === 'process_walkthrough') {
    return renderDiagramVisualBlock(block, docId);
  }
  if (fmt === 'comparison_table') {
    return renderComparisonTableBlock(block);
  }
  if (fmt === 'formula_derivation' || fmt === 'worked_example') {
    return renderFormulaAndWorkedExampleBlock(block, ap);
  }
  if (fmt === 'audio_lesson') {
    return renderAudioWidget(block, docId, ap);
  }
  if (fmt === 'concise_summary') {
    return renderConciseSummaryBlock(block);
  }
  if (fmt === 'story_narrative') {
    return renderStoryBlock(block);
  }
  if (fmt === 'guided_practice' || fmt === 'independent_quiz') {
    return renderQuizOrPracticeBlock(block, ap);
  }
  if (fmt === 'recall_application') {
    return renderRecallApplicationBlock(block);
  }
  return renderDetailedExplanationBlock(block, ap, { chunked, mode });
}

export function bindBlockInteractions(containerEl, { onSpeakText = null, onHintUsed = null } = {}) {
  if (!containerEl) return;

  // 1. Audio player + synced transcript highlight + speed controls
  containerEl.querySelectorAll('[data-audio-root]').forEach((audioRoot) => {
    const audioEl = audioRoot.querySelector('.blk-audio-el');
    const segEls = Array.from(audioRoot.querySelectorAll('.blk-transcript-seg'));

    if (audioEl) {
      const initRate = Number(audioEl.dataset.playbackRate || 1);
      if (initRate && initRate !== 1) audioEl.playbackRate = initRate;

      audioEl.addEventListener('timeupdate', () => {
        const t = audioEl.currentTime;
        segEls.forEach((el) => {
          const s = Number(el.dataset.segStart || 0);
          const e = Number(el.dataset.segEnd || 9999);
          el.classList.toggle('blk-transcript-seg--active', t >= s && t <= e);
        });
      });

      audioRoot.querySelectorAll('[data-audio-action]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const act = btn.dataset.audioAction;
          if (act === 'play') audioEl.play().catch(() => {});
          if (act === 'pause') audioEl.pause();
          if (act === 'replay') {
            audioEl.currentTime = 0;
            audioEl.play().catch(() => {});
          }
        });
      });

      audioRoot.querySelectorAll('[data-audio-rate]').forEach((btn) => {
        btn.addEventListener('click', () => {
          audioEl.playbackRate = Number(btn.dataset.audioRate || 1);
        });
      });

      segEls.forEach((seg) => {
        seg.style.cursor = 'pointer';
        seg.addEventListener('click', () => {
          audioEl.currentTime = Number(seg.dataset.segStart || 0);
          audioEl.play().catch(() => {});
        });
      });
    }

    audioRoot.querySelectorAll('[data-browser-tts]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const text = segEls.map((el) => el.textContent).join(' ').trim();
        if (onSpeakText && text) onSpeakText(text, Number(btn.dataset.ttsRate || 1));
      });
    });
  });

  // 2. Interactive Quiz & Guided Practice Hints
  containerEl.querySelectorAll('[data-quiz-item]').forEach((card) => {
    const idx = card.dataset.quizItem;
    const correct = String(card.dataset.correct || '').trim();
    const hintBtn = card.querySelector(`[data-quiz-hint="${idx}"]`);
    const hintBox = card.querySelector(`[data-quiz-hint-box="${idx}"]`);
    const checkBtn = card.querySelector(`[data-quiz-check="${idx}"]`);
    const feedbackBox = card.querySelector(`[data-quiz-feedback="${idx}"]`);

    hintBtn?.addEventListener('click', () => {
      hintBox?.classList.toggle('hidden');
      if (onHintUsed) onHintUsed();
    });

    checkBtn?.addEventListener('click', () => {
      const checked = card.querySelector('input[type="radio"]:checked');
      const typed = card.querySelector(`[data-quiz-text="${idx}"]`);
      const ans = checked ? checked.value.trim() : (typed ? typed.value.trim() : '');
      if (!feedbackBox) return;
      feedbackBox.classList.remove('hidden');
      if (!ans) {
        feedbackBox.textContent = 'Select or write an answer first.';
        return;
      }
      if (!correct) {
        feedbackBox.textContent = 'Response noted. Compare your reasoning with the subtopic summary.';
        return;
      }
      const isRight = ans.toLowerCase() === correct.toLowerCase() || (ans.length >= 6 && correct.toLowerCase().includes(ans.toLowerCase()));
      feedbackBox.style.color = isRight ? '#166534' : '#991b1b';
      feedbackBox.textContent = isRight ? `Correct: ${correct}` : `Suggested answer: ${correct}`;
    });
  });

  // 3. Recall Flashcards
  containerEl.querySelectorAll('[data-flash-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ans = containerEl.querySelector(`[data-flash-ans="${btn.dataset.flashToggle}"]`);
      if (ans) {
        const willShow = ans.classList.contains('hidden');
        ans.classList.toggle('hidden');
        btn.textContent = willShow ? 'Hide Answer' : 'Reveal Answer';
      }
    });
  });
}
