const path = require('path');
const fs = require('fs/promises');
const crypto = require('crypto');
const config = require('../../config/env');
const { synthesizeSpeech } = require('../voice/sarvamVoiceService');

const BLOCK_AUDIO_DIR = path.resolve(__dirname, '../../../storage/uploads/block-assets/audio');

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Strips raw PDF running headers, isolated page digits, hyphenated wraps,
 * repeated OCR fragments, and stray Markdown hashes from educational text.
 */
function cleanOcrText(raw) {
  if (!raw) return '';
  let text = String(raw)
    .replace(/(\w)-\s*\n\s*(\w)/g, '$1$2')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^\s*(?:\|\s*Grade\s*\d+.*|Chapter\s*\d+\s*\|.*|\d{1,3})\s*$/gim, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Remove exact duplicate consecutive lines produced by OCR headers
  const lines = text.split('\n');
  const deduped = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (deduped.length && deduped[deduped.length - 1] !== '') deduped.push('');
      continue;
    }
    if (deduped.length && deduped[deduped.length - 1].toLowerCase() === trimmed.toLowerCase()) {
      continue;
    }
    deduped.push(trimmed);
  }
  return deduped.join('\n').trim();
}

function buildTimedAudioSegments(title, text) {
  const clean = cleanOcrText(text);
  const sentences = clean.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  if (!sentences.length) return { segments: [], durationEstimateSec: 0 };

  let cursorSec = 0;
  const segments = [];
  for (let i = 0; i < sentences.length; i += 2) {
    const chunk = sentences.slice(i, i + 2).join(' ');
    const words = chunk.split(/\s+/).filter(Boolean).length;
    const estSec = Math.max(3, Math.round(words / 2.3));
    const startSec = cursorSec;
    cursorSec += estSec;
    segments.push({
      startLabel: `0:${String(startSec).padStart(2, '0')} — Part ${segments.length + 1}`,
      startSec,
      endSec: cursorSec,
      text: chunk
    });
  }
  return { segments, durationEstimateSec: cursorSec };
}

/**
 * Builds an explicit cross-topic Mermaid flowchart connecting prerequisite subtopics,
 * canonical concepts inside the subtopic, key formulas/experiments, and downstream topics.
 */
function buildTopicMermaidGraph({ subtopic, concepts = [], allSubtopics = [], prerequisites = [], formulas = [], kgEdges = [] }) {
  const safeLbl = (txt, max = 34) => cleanOcrText(txt || '')
    .replace(/["[\]()<>`]/g, '')
    .replace(/\|/g, '/')
    .slice(0, max)
    .trim() || 'Topic';

  const lines = ['flowchart TD'];
  const subTitle = safeLbl(subtopic?.title || 'Subtopic', 36);
  const subNode = `ST["${subTitle}"]`;
  lines.push(`  ${subNode}`);

  const preList = (prerequisites || []).slice(0, 2);
  preList.forEach((p, idx) => {
    const lbl = safeLbl(p.title || p.fromConcept || p, 30);
    lines.push(`  PR${idx}["Prereq: ${lbl}"] -->|REQUIRES_FOUNDATION| ST`);
  });

  const conceptSlice = (concepts || []).slice(0, 4);
  const edgeByTarget = new Map();
  for (const e of kgEdges || []) {
    const toL = String(e.toNodeId?.label || '').toLowerCase();
    if (toL && e.relationType) edgeByTarget.set(toL, String(e.relationType).replace(/[^A-Z0-9_]/gi, '_').slice(0, 18));
  }

  conceptSlice.forEach((c, idx) => {
    const cTitle = safeLbl(c.title, 32);
    const rel = edgeByTarget.get(String(c.title || '').toLowerCase()) || (idx === 0 ? 'CORE_MODEL' : 'BUILDS_INTO');
    lines.push(`  ST -->|${rel}| C${idx}["${cTitle}"]`);
    if (idx > 0 && /model|evolution|development|history|process/i.test(`${subTitle} ${cTitle}`)) {
      lines.push(`  C${idx - 1} -->|IMPROVED_BY| C${idx}`);
    }
  });

  (formulas || []).slice(0, 2).forEach((f, idx) => {
    const fTitle = safeLbl(`${f.title}: ${f.expression}`, 34);
    const host = conceptSlice.length > 0 ? `C${idx % conceptSlice.length}` : 'ST';
    lines.push(`  ${host} -->|QUANTIFIED_BY| F${idx}["${fTitle}"]`);
  });

  const stIdx = (allSubtopics || []).findIndex((s) => s.subtopicId === subtopic?.subtopicId);
  if (stIdx >= 0 && stIdx + 1 < allSubtopics.length) {
    const nextSt = safeLbl(allSubtopics[stIdx + 1].title, 32);
    lines.push(`  ST -->|PREPARES_FOR| NX["Next: ${nextSt}"]`);
  }

  return lines.join('\n');
}

/**
 * Generates domain-accurate, detailed educational SVG diagrams from subtopic concepts,
 * process stages, formulas, and canonical KnowledgeGraph nodes/edges.
 */
function generateBlockSvgAssets({ subtopic, concepts = [], processSteps = [], kgNodes = [], kgEdges = [], formulas = [] }) {
  const assets = [];
  const titleText = cleanOcrText(subtopic?.title || 'Subtopic Diagram');
  const combinedContext = `${titleText} ${subtopic?.overview || ''} ${concepts.map((c) => `${c.title} ${c.summary || ''}`).join(' ')}`.toLowerCase();
  const conceptIds = concepts.map((c) => c.stableConceptId || c.id).filter(Boolean);

  // 0. Curated high-detail presentation diagrams for core Atomic Theory & Structure subtopics
  if (/roots of atomic|atomism|kanada|dalton|democritus/i.test(combinedContext)) {
    assets.push({
      assetId: `img_roots_${subtopic.subtopicId}`,
      assetType: 'image',
      diagramKind: 'scientific_model',
      caption: `${titleText} — Evolution from Ancient Atomism to Sub-Atomic Science`,
      imageUrl: '/assets/diagrams/atomism-roots-dalton.svg',
      labels: ['Maharshi Kanada Parmanu', 'Democritus Atomos', 'Lavoisier & Proust Laws', 'Dalton Atomic Theory', 'Sub-Atomic Particles'],
      sourceConceptIds: conceptIds,
      contentHash: 'curated_roots_v1',
      generationVersion: 'v2.2-curated-presentation'
    });
  }
  if (/thomson|plum.?pudding|development of atomic|evolution.*atomic|rutherford|bohr|atomic model/i.test(combinedContext)) {
    assets.push({
      assetId: `img_evo_${subtopic.subtopicId}`,
      assetType: 'image',
      diagramKind: 'scientific_model',
      caption: `${titleText} — Thomson vs Rutherford vs Bohr Detailed Visual Guide`,
      imageUrl: '/assets/diagrams/atomic-models-evolution.svg',
      labels: ['Thomson Plum Pudding (1898)', 'Rutherford Nuclear Model (1911)', 'Bohr Quantized Shells (1913)', 'Max Capacity 2n^2'],
      sourceConceptIds: conceptIds,
      contentHash: 'curated_evo_v1',
      generationVersion: 'v2.2-curated-presentation'
    });
  }
  if (/gold.?foil|alpha.?scatter|rutherford|nucleus/i.test(combinedContext)) {
    assets.push({
      assetId: `img_foil_${subtopic.subtopicId}`,
      assetType: 'image',
      diagramKind: 'scientific_model',
      caption: 'Rutherford Gold-Foil Scattering Experiment — Observations & Atomic Core Deductions',
      imageUrl: '/assets/diagrams/rutherford-gold-foil-detailed.svg',
      labels: ['Alpha Source (He2+)', 'Thin Gold Foil', 'ZnS Detector Screen', '99.9% Straight Pass', '1 in 12,000 Rebounds'],
      sourceConceptIds: conceptIds,
      contentHash: 'curated_foil_v1',
      generationVersion: 'v2.2-curated-presentation'
    });
  }
  if (/sub.?atomic|mass number|atomic number|valency|electronic configuration|electron distribution/i.test(combinedContext)) {
    assets.push({
      assetId: `img_subatomic_${subtopic.subtopicId}`,
      assetType: 'image',
      diagramKind: 'scientific_model',
      caption: `${titleText} — Sub-Atomic Particles, Mass Number (A = Z + N) & Shell Configuration`,
      imageUrl: '/assets/diagrams/subatomic-particles-bohr-mass.svg',
      labels: ['Proton (+1, 1 u)', 'Neutron (0, 1 u)', 'Electron (-1, 1/1840 u)', 'A = Z + N', 'Max Shell Electrons 2n^2'],
      sourceConceptIds: conceptIds,
      contentHash: 'curated_subatomic_v1',
      generationVersion: 'v2.2-curated-presentation'
    });
  }

  // 1a. Multi-Panel Evolutionary Atomic Models SVG when comparing Thomson / Rutherford / Bohr / Atomic Development
  if (/thomson|plum.?pudding|development of atomic|evolution.*atomic|atomic model/i.test(combinedContext)) {
    const evoSvg = `
<svg viewBox="0 0 680 280" width="100%" role="img" aria-label="Evolution of Atomic Models Detailed Comparison Diagram" style="max-width:680px;height:auto;background:#fffdf8;border:1px solid #e5dccb;border-radius:10px;">
  <rect x="0" y="0" width="680" height="280" fill="#fffdf8" />
  <text x="340" y="24" text-anchor="middle" font-size="14" font-weight="700" fill="#1f1914">Evolution of Atomic Models — Key Features, Evidence &amp; Limitations</text>

  <!-- Panel 1: Thomson -->
  <rect x="16" y="42" width="204" height="222" rx="8" fill="#fff7ed" stroke="#da9461" stroke-width="1.8" />
  <text x="118" y="62" text-anchor="middle" font-size="12" font-weight="700" fill="#9a3412">1. Thomson Model (1898)</text>
  <circle cx="118" cy="118" r="38" fill="#fed7aa" stroke="#ea580c" stroke-width="2" />
  <text x="118" y="102" text-anchor="middle" font-size="11" font-weight="700" fill="#9a3412">+ Positive Sphere</text>
  <circle cx="96" cy="116" r="6" fill="#1d4ed8" /><text x="96" y="120" text-anchor="middle" font-size="9" fill="#fff">e-</text>
  <circle cx="136" cy="118" r="6" fill="#1d4ed8" /><text x="136" y="122" text-anchor="middle" font-size="9" fill="#fff">e-</text>
  <circle cx="116" cy="138" r="6" fill="#1d4ed8" /><text x="116" y="142" text-anchor="middle" font-size="9" fill="#fff">e-</text>
  <text x="118" y="176" text-anchor="middle" font-size="10" font-weight="600" fill="#1f1914">Electrons embedded in + pulp</text>
  <text x="118" y="194" text-anchor="middle" font-size="9.5" fill="#4e4237">+ Explain: Net charge = 0</text>
  <text x="118" y="211" text-anchor="middle" font-size="9.5" fill="#991b1b">- Flaw: Could not explain</text>
  <text x="118" y="224" text-anchor="middle" font-size="9.5" fill="#991b1b">large-angle alpha rebounds</text>

  <!-- Arrow 1 -> 2 -->
  <line x1="222" y1="145" x2="236" y2="145" stroke="#6e6053" stroke-width="2" />
  <polygon points="238,145 231,140 231,150" fill="#6e6053" />

  <!-- Panel 2: Rutherford -->
  <rect x="238" y="42" width="204" height="222" rx="8" fill="#fefce8" stroke="#ca8a04" stroke-width="1.8" />
  <text x="340" y="62" text-anchor="middle" font-size="12" font-weight="700" fill="#854d0e">2. Rutherford Nuclear (1911)</text>
  <line x1="252" y1="90" x2="424" y2="90" stroke="#4f5e31" stroke-width="1.8" />
  <polygon points="426,90 418,86 418,94" fill="#4f5e31" />
  <text x="394" y="84" font-size="8.5" font-weight="600" fill="#3d4d21">99.9% straight</text>
  <circle cx="340" cy="122" r="13" fill="#fedb72" stroke="#b86c39" stroke-width="2.2" />
  <text x="340" y="126" text-anchor="middle" font-size="10" font-weight="700" fill="#1f1914">+N</text>
  <path d="M254 122 L322 122 L272 146" fill="none" stroke="#991b1b" stroke-width="2" />
  <polygon points="268,148 278,149 274,141" fill="#991b1b" />
  <text x="340" y="160" text-anchor="middle" font-size="9.5" font-weight="600" fill="#991b1b">1 in 12,000 rebounds off nucleus</text>
  <text x="340" y="178" text-anchor="middle" font-size="10" font-weight="600" fill="#1f1914">Dense positive core (r ~ 10^-15m)</text>
  <text x="340" y="196" text-anchor="middle" font-size="9.5" fill="#4e4237">+ Explain: Empty space &amp; core</text>
  <text x="340" y="213" text-anchor="middle" font-size="9.5" fill="#991b1b">- Flaw: Accelerating e- would</text>
  <text x="340" y="226" text-anchor="middle" font-size="9.5" fill="#991b1b">lose energy and collapse</text>

  <!-- Arrow 2 -> 3 -->
  <line x1="444" y1="145" x2="458" y2="145" stroke="#6e6053" stroke-width="2" />
  <polygon points="460,145 453,140 453,150" fill="#6e6053" />

  <!-- Panel 3: Bohr -->
  <rect x="460" y="42" width="204" height="222" rx="8" fill="#f0fdf4" stroke="#4f5e31" stroke-width="1.8" />
  <text x="562" y="62" text-anchor="middle" font-size="12" font-weight="700" fill="#3d4d21">3. Bohr Stationary Orbits (1913)</text>
  <circle cx="562" cy="120" r="40" fill="none" stroke="#4f5e31" stroke-width="1.6" stroke-dasharray="4,2" />
  <circle cx="562" cy="120" r="24" fill="none" stroke="#b86c39" stroke-width="1.8" />
  <circle cx="562" cy="120" r="9" fill="#fedb72" stroke="#1f1914" stroke-width="1.5" />
  <circle cx="586" cy="120" r="4" fill="#1f1914" />
  <circle cx="522" cy="120" r="4" fill="#1f1914" />
  <text x="615" y="96" font-size="9" font-weight="700" fill="#3d4d21">K (2e-)</text>
  <text x="615" y="116" font-size="9" font-weight="700" fill="#3d4d21">L (8e-)</text>
  <text x="562" y="176" text-anchor="middle" font-size="10" font-weight="600" fill="#1f1914">Quantized shells (Max = 2n^2)</text>
  <text x="562" y="194" text-anchor="middle" font-size="9.5" fill="#166534">+ Explain: Stable atoms &amp; no</text>
  <text x="562" y="207" text-anchor="middle" font-size="9.5" fill="#166534">energy loss inside stationary shell</text>
  <text x="562" y="224" text-anchor="middle" font-size="9.5" fill="#4e4237">Delta E emitted/absorbed on jump</text>
</svg>`.trim();
    assets.push({
      assetId: `svg_evo_${subtopic.subtopicId}`,
      assetType: 'svg',
      diagramKind: 'scientific_model',
      caption: `${titleText} — 3-Stage Explanatory Model Comparison`,
      svgMarkup: evoSvg,
      labels: ['Thomson Plum Pudding (Net Charge 0)', 'Rutherford Dense Nucleus (10^-15 m)', 'Bohr Quantized Shells (2n^2)'],
      sourceConceptIds: conceptIds,
      contentHash: crypto.createHash('sha1').update(evoSvg).digest('hex').slice(0, 12),
      generationVersion: 'v2.0-detailed-svg'
    });
  }

  // 1b. Domain-specific Rutherford / Bohr close-ups if specifically targeted
  if (/rutherford|gold.?foil|nucleus|bohr|shell|energy level|atomic/i.test(combinedContext)) {
    const hasBohr = /bohr|shell|orbit|energy level|electronic/i.test(combinedContext);
    const hasFoil = /rutherford|gold.?foil|alpha|scatter/i.test(combinedContext);

    if (hasFoil) {
      const svg = `
<svg viewBox="0 0 560 240" width="100%" role="img" aria-label="Rutherford Gold Foil Scattering Diagram" style="max-width:560px;height:auto;background:#fffdf8;border:1px solid #e5dccb;border-radius:8px;">
  <rect x="0" y="0" width="560" height="240" fill="#fffdf8" />
  <text x="280" y="24" text-anchor="middle" font-size="14" font-weight="700" fill="#1f1914">Rutherford Gold-Foil Alpha Scattering Model</text>
  <rect x="20" y="92" width="84" height="56" rx="6" fill="#f7e1d3" stroke="#b86c39" stroke-width="2" />
  <text x="62" y="117" text-anchor="middle" font-size="11" font-weight="700" fill="#1f1914">Alpha Source</text>
  <text x="62" y="133" text-anchor="middle" font-size="10" fill="#4e4237">(He2+ Beam)</text>
  <line x1="255" y1="52" x2="255" y2="196" stroke="#d97706" stroke-width="5" />
  <text x="255" y="44" text-anchor="middle" font-size="11" font-weight="700" fill="#9a3412">Thin Gold Foil</text>
  <circle cx="255" cy="122" r="14" fill="#fedb72" stroke="#b86c39" stroke-width="2.5" />
  <text x="255" y="126" text-anchor="middle" font-size="10" font-weight="700" fill="#1f1914">+</text>
  <text x="342" y="196" text-anchor="middle" font-size="11" font-weight="600" fill="#4e4237">Dense Positive Nucleus</text>
  <line x1="268" y1="130" x2="315" y2="182" stroke="#6e6053" stroke-width="1" stroke-dasharray="3,2" />
  <!-- Straight through particles -->
  <path d="M108 75 L465 75" stroke="#4f5e31" stroke-width="2" />
  <polygon points="468,75 458,70 458,80" fill="#4f5e31" />
  <path d="M108 168 L465 168" stroke="#4f5e31" stroke-width="2" />
  <polygon points="468,168 458,163 458,173" fill="#4f5e31" />
  <text x="480" y="79" font-size="10" font-weight="600" fill="#3d4d21">Most pass straight</text>
  <text x="480" y="172" font-size="10" font-weight="600" fill="#3d4d21">(Empty space)</text>
  <!-- Deflected / rebounding -->
  <path d="M108 106 L236 106 L418 55" fill="none" stroke="#b86c39" stroke-width="2" />
  <polygon points="424,53 413,51 416,60" fill="#b86c39" />
  <text x="430" y="54" font-size="10" font-weight="600" fill="#995528">Small deflection</text>
  <path d="M108 122 L236 122 L152 146" fill="none" stroke="#8c2626" stroke-width="2.2" />
  <polygon points="146,148 157,150 154,140" fill="#8c2626" />
  <text x="155" y="160" font-size="10" font-weight="700" fill="#8c2626">1 in 12,000 rebounds</text>
</svg>`.trim();
      assets.push({
        assetId: `svg_foil_${subtopic.subtopicId}`,
        assetType: 'svg',
        diagramKind: 'scientific_model',
        caption: `${titleText} — Labeled Alpha-Scattering Diagram`,
        svgMarkup: svg,
        labels: ['Alpha Source (He2+)', 'Thin Gold Foil', 'Dense Positive Nucleus', 'Empty Space (Straight Path)', 'Small Deflection', 'Rebound (~1 in 12,000)'],
        sourceConceptIds: conceptIds,
        contentHash: crypto.createHash('sha1').update(svg).digest('hex').slice(0, 12),
        generationVersion: 'v1.0-svg-kg'
      });
    } else if (hasBohr) {
      const svg = `
<svg viewBox="0 0 540 240" width="100%" role="img" aria-label="Bohr Atomic Energy Shells Diagram" style="max-width:540px;height:auto;background:#fffdf8;border:1px solid #e5dccb;border-radius:8px;">
  <rect x="0" y="0" width="540" height="240" fill="#fffdf8" />
  <text x="270" y="22" text-anchor="middle" font-size="14" font-weight="700" fill="#1f1914">Atomic Nucleus &amp; Discrete Energy Shells (Bohr Model)</text>
  <circle cx="190" cy="130" r="88" fill="none" stroke="#da9461" stroke-width="2" stroke-dasharray="5,3" />
  <circle cx="190" cy="130" r="62" fill="none" stroke="#4f5e31" stroke-width="2" />
  <circle cx="190" cy="130" r="38" fill="none" stroke="#b86c39" stroke-width="2" />
  <circle cx="190" cy="130" r="14" fill="#fedb72" stroke="#1f1914" stroke-width="2" />
  <text x="190" y="134" text-anchor="middle" font-size="10" font-weight="700" fill="#1f1914">+ Nucleus</text>
  <circle cx="228" cy="130" r="5" fill="#1f1914" />
  <circle cx="190" cy="68" r="5" fill="#1f1914" />
  <circle cx="102" cy="130" r="5" fill="#1f1914" />
  <text x="315" y="74" font-size="11" font-weight="700" fill="#1f1914">Shell K (n = 1, max 2e-)</text>
  <line x1="226" y1="115" x2="310" y2="74" stroke="#b86c39" stroke-width="1.2" />
  <text x="315" y="114" font-size="11" font-weight="700" fill="#3d4d21">Shell L (n = 2, max 8e-)</text>
  <line x1="250" y1="115" x2="310" y2="112" stroke="#4f5e31" stroke-width="1.2" />
  <text x="315" y="154" font-size="11" font-weight="700" fill="#995528">Shell M (n = 3, max 18e-)</text>
  <line x1="274" y1="146" x2="310" y2="152" stroke="#da9461" stroke-width="1.2" />
  <text x="315" y="194" font-size="10" fill="#4e4237">Formula: Max electrons per shell = 2n^2</text>
</svg>`.trim();
      assets.push({
        assetId: `svg_bohr_${subtopic.subtopicId}`,
        assetType: 'svg',
        diagramKind: 'scientific_model',
        caption: `${titleText} — Energy Shells & Capacity`,
        svgMarkup: svg,
        labels: ['Nucleus (+)', 'Shell K (n=1, 2e-)', 'Shell L (n=2, 8e-)', 'Shell M (n=3, 18e-)', 'Formula 2n^2'],
        sourceConceptIds: conceptIds,
        contentHash: crypto.createHash('sha1').update(svg).digest('hex').slice(0, 12),
        generationVersion: 'v1.0-svg-kg'
      });
    }
  }

  // 2. Process Flowchart SVG when sequential stages exist
  if (processSteps.length >= 2) {
    const stages = processSteps.slice(0, 4);
    const boxW = 118;
    const gap = 24;
    const totalW = Math.max(460, stages.length * boxW + (stages.length - 1) * gap + 40);
    const boxes = stages.map((st, idx) => {
      const x = 20 + idx * (boxW + gap);
      const short = cleanOcrText(st).slice(0, 42);
      const line1 = short.slice(0, 21);
      const line2 = short.slice(21, 42);
      return `
        <rect x="${x}" y="58" width="${boxW}" height="74" rx="8" fill="#f7e1d3" stroke="#b86c39" stroke-width="1.8" />
        <text x="${x + boxW / 2}" y="76" text-anchor="middle" font-size="10" font-weight="700" fill="#995528">Stage ${idx + 1}</text>
        <text x="${x + boxW / 2}" y="96" text-anchor="middle" font-size="10" fill="#1f1914">${escapeXml(line1)}</text>
        <text x="${x + boxW / 2}" y="112" text-anchor="middle" font-size="10" fill="#1f1914">${escapeXml(line2)}</text>
        ${idx < stages.length - 1 ? `<line x1="${x + boxW}" y1="95" x2="${x + boxW + gap - 4}" y2="95" stroke="#1f1914" stroke-width="2" /><polygon points="${x + boxW + gap},${95} ${x + boxW + gap - 7},90 ${x + boxW + gap - 7},100" fill="#1f1914" />` : ''}
      `;
    }).join('');
    const flowSvg = `
<svg viewBox="0 0 ${totalW} 160" width="100%" role="img" aria-label="Process Flowchart for ${escapeXml(titleText)}" style="max-width:580px;height:auto;background:#fffdf8;border:1px solid #e5dccb;border-radius:8px;">
  <rect x="0" y="0" width="${totalW}" height="160" fill="#fffdf8" />
  <text x="${totalW / 2}" y="28" text-anchor="middle" font-size="13" font-weight="700" fill="#1f1914">${escapeXml(titleText)} — Process Sequence</text>
  ${boxes}
</svg>`.trim();
    assets.push({
      assetId: `svg_flow_${subtopic.subtopicId}`,
      assetType: 'svg',
      diagramKind: 'process_flowchart',
      caption: `${titleText} — Stage Flowchart`,
      svgMarkup: flowSvg,
      labels: stages.map((s, idx) => `Stage ${idx + 1}: ${cleanOcrText(s).slice(0, 50)}`),
      sourceConceptIds: conceptIds,
      contentHash: crypto.createHash('sha1').update(flowSvg).digest('hex').slice(0, 12),
      generationVersion: 'v1.0-svg-kg'
    });
  }

  // 3. Detailed Explanatory Architecture Diagram (connects Concept -> Mechanism/Definition -> Formula/Evidence)
  if (concepts.length >= 1) {
    const cols = concepts.slice(0, 3);
    const colW = 192;
    const gap = 16;
    const width = Math.max(640, cols.length * colW + (cols.length - 1) * gap + 40);
    const cards = cols.map((c, idx) => {
      const x = 20 + idx * (colW + gap);
      const cTitle = cleanOcrText(c.title).slice(0, 26);
      const defRaw = cleanOcrText(c.definitions?.[0] || c.summary || c.explanation || 'Core concept');
      const l1 = defRaw.slice(0, 30);
      const l2 = defRaw.slice(30, 60);
      const l3 = defRaw.slice(60, 88);
      const appTag = cleanOcrText(c.applications?.[0] || c.processSteps?.[0] || formulas[idx % Math.max(1, formulas.length)]?.expression || 'Curriculum concept').slice(0, 28);
      return `
        <line x1="${Math.round(width / 2)}" y1="62" x2="${x + colW / 2}" y2="92" stroke="#b86c39" stroke-width="1.8" />
        <rect x="${x}" y="94" width="${colW}" height="148" rx="8" fill="#ffffff" stroke="#4f5e31" stroke-width="1.8" />
        <rect x="${x}" y="94" width="${colW}" height="32" rx="8" fill="#eef3e1" />
        <text x="${x + colW / 2}" y="114" text-anchor="middle" font-size="11" font-weight="700" fill="#1f1914">${escapeXml(cTitle)}</text>
        <text x="${x + 12}" y="144" font-size="9.5" fill="#3d342d">${escapeXml(l1)}</text>
        <text x="${x + 12}" y="159" font-size="9.5" fill="#3d342d">${escapeXml(l2)}</text>
        <text x="${x + 12}" y="174" font-size="9.5" fill="#3d342d">${escapeXml(l3)}</text>
        <rect x="${x + 10}" y="192" width="${colW - 20}" height="36" rx="6" fill="#fff7ed" stroke="#fed7aa" stroke-width="1" />
        <text x="${x + colW / 2}" y="207" text-anchor="middle" font-size="8.5" font-weight="700" fill="#9a3412">Evidence / Application</text>
        <text x="${x + colW / 2}" y="220" text-anchor="middle" font-size="8.5" fill="#1f1914">${escapeXml(appTag)}</text>
      `;
    }).join('');

    const formulaBanner = formulas[0]
      ? `<text x="${Math.round(width / 2)}" y="266" text-anchor="middle" font-size="11" font-weight="700" fill="#3d4d21">Core Mathematical Link: ${escapeXml(cleanOcrText(formulas[0].title))}: ${escapeXml(cleanOcrText(formulas[0].expression).slice(0, 44))}</text>`
      : '';

    const detailSvg = `
<svg viewBox="0 0 ${width} 280" width="100%" role="img" aria-label="Detailed Concept Architecture for ${escapeXml(titleText)}" style="max-width:680px;height:auto;background:#fffdf8;border:1px solid #e5dccb;border-radius:10px;">
  <rect x="0" y="0" width="${width}" height="280" fill="#fffdf8" />
  <rect x="${Math.round(width / 2) - 140}" y="16" width="280" height="46" rx="8" fill="#fedb72" stroke="#b86c39" stroke-width="2" />
  <text x="${Math.round(width / 2)}" y="43" text-anchor="middle" font-size="12" font-weight="700" fill="#1f1914">${escapeXml(titleText.slice(0, 38))}</text>
  ${cards}
  ${formulaBanner}
</svg>`.trim();

    assets.push({
      assetId: `svg_detail_${subtopic.subtopicId}`,
      assetType: 'svg',
      diagramKind: 'concept_map',
      caption: `${titleText} — Detailed Concept & Evidence Architecture`,
      svgMarkup: detailSvg,
      labels: [titleText, ...cols.map((c) => cleanOcrText(c.title))],
      sourceConceptIds: conceptIds,
      contentHash: crypto.createHash('sha1').update(detailSvg).digest('hex').slice(0, 12),
      generationVersion: 'v2.0-detailed-svg'
    });
  }

  return assets;
}

function getSafeBlockAudioPath(storageFilename) {
  if (!storageFilename || typeof storageFilename !== 'string') return null;
  const base = path.basename(storageFilename);
  if (base !== storageFilename || !/^[a-z0-9_.-]+\.wav$/i.test(base)) return null;
  return path.resolve(BLOCK_AUDIO_DIR, base);
}

/**
 * Generates or retrieves cached audio file for an audio_lesson block.
 * Reports exact status; never marks 'ready' if audio asset does not exist on disk.
 */
async function generateBlockAudioAsset(block, { allowExternalApi = true } = {}) {
  const script = cleanOcrText(block.audioReadyScript || block.explanation || '');
  const language = block.language || 'en';
  const { segments, durationEstimateSec } = buildTimedAudioSegments(block.title || 'Audio Lesson', script);

  if (!script) {
    return {
      audioAsset: {
        status: 'failed',
        storageFilename: null,
        mimeType: 'audio/wav',
        contentHash: null,
        language,
        durationEstimateSec: 0,
        errorMessage: 'Audio transcript script is empty.',
        generatedAt: null
      },
      transcriptSegments: []
    };
  }

  const contentHash = crypto
    .createHash('sha256')
    .update(`${script}:${language}:${config.sarvam.ttsModel}:${config.sarvam.ttsSpeaker}`)
    .digest('hex')
    .slice(0, 24);
  const filename = `blk_audio_${contentHash}.wav`;
  const fullPath = getSafeBlockAudioPath(filename);

  await fs.mkdir(BLOCK_AUDIO_DIR, { recursive: true });

  // 1. Check disk cache first (never regenerate identical audio!)
  try {
    await fs.access(fullPath);
    return {
      audioAsset: {
        status: 'ready',
        storageFilename: filename,
        mimeType: 'audio/wav',
        contentHash,
        language,
        durationEstimateSec,
        errorMessage: null,
        generatedAt: new Date()
      },
      transcriptSegments: segments
    };
  } catch {
    // Not cached yet
  }

  if (!allowExternalApi || !config.sarvam.isConfigured) {
    return {
      audioAsset: {
        status: 'not_generated',
        storageFilename: null,
        mimeType: 'audio/wav',
        contentHash,
        language,
        durationEstimateSec,
        errorMessage: !config.sarvam.isConfigured
          ? 'Sarvam speech API not configured; transcript retained.'
          : 'Audio synthesis skipped in offline mode; transcript retained.',
        generatedAt: null
      },
      transcriptSegments: segments
    };
  }

  try {
    const ttsRes = await synthesizeSpeech({ text: script, language });
    const wavBuf = Buffer.from(ttsRes.audioBase64, 'base64');
    await fs.writeFile(fullPath, wavBuf);
    return {
      audioAsset: {
        status: 'ready',
        storageFilename: filename,
        mimeType: ttsRes.mimeType || 'audio/wav',
        contentHash,
        language: ttsRes.languageCode || language,
        durationEstimateSec,
        errorMessage: null,
        generatedAt: new Date()
      },
      transcriptSegments: segments
    };
  } catch (err) {
    return {
      audioAsset: {
        status: 'failed',
        storageFilename: null,
        mimeType: 'audio/wav',
        contentHash,
        language,
        durationEstimateSec,
        errorMessage: err.message || 'Speech generation failed.',
        generatedAt: null
      },
      transcriptSegments: segments
    };
  }
}

module.exports = {
  cleanOcrText,
  buildTimedAudioSegments,
  buildTopicMermaidGraph,
  generateBlockSvgAssets,
  generateBlockAudioAsset,
  getSafeBlockAudioPath
};
