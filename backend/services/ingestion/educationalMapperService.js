const crypto = require('crypto');
const config = require('../../config/env');

const CHAPTER_HEADING_RE = /^(?:Chapter|Unit|Module|अध्याय|ಅಧ್ಯಾಯ)\s+(\d+|[IVX]+)\s*[:.\-]?\s*(.{3,120})$/i;
const SECTION_HEADING_RE = /^(\d+\.\d+)\s+([A-Z\u0900-\u0D7F].{2,120})$/;
const SUBSECTION_HEADING_RE = /^(\d+\.\d+\.\d+)\s+([A-Z\u0900-\u0D7F].{2,120})$/;

function makeId(prefix) {
  return `${prefix}_${crypto.randomBytes(4).toString('hex')}`;
}

function scopeSeedForDoc(doc) {
  return doc?.scope === 'private'
    ? `private:${doc.ownerUserId}`
    : `${doc?.scope || 'institution'}:${doc?.institutionId || doc?.ownerUserId || 'global'}`;
}

function computeStableConceptId(doc, title) {
  const norm = String(title || '').toLowerCase().replace(/[^a-z0-9\u0900-\u0D7F]+/g, ' ').trim();
  const hash = crypto.createHash('sha1').update(`${scopeSeedForDoc(doc)}:concept:${norm}`).digest('hex').slice(0, 10);
  return `concept_${hash}`;
}

function computeStableSubtopicId(doc, chapterTitle, subtopicTitle) {
  const chNorm = String(chapterTitle || doc?.title || '').toLowerCase().replace(/[^a-z0-9\u0900-\u0D7F]+/g, ' ').trim();
  const stNorm = String(subtopicTitle || '').toLowerCase().replace(/[^a-z0-9\u0900-\u0D7F]+/g, ' ').trim();
  const hash = crypto.createHash('sha1').update(`${scopeSeedForDoc(doc)}:subtopic:${chNorm}:${stNorm}`).digest('hex').slice(0, 10);
  return `sub_${hash}`;
}

class AiCallBudgetManager {
  constructor(maxCallsAllowed = config.ai.maxCalls) {
    this.maxCallsAllowed = Math.min(6, Math.max(1, maxCallsAllowed || 5));
    this.callsMade = 0;
    this.provider = config.ai.provider || 'groq';
    this.model = config.ai.groqModel || null;
    this.totalPromptTokens = 0;
    this.totalCompletionTokens = 0;
    this.totalTokens = 0;
    this.limitReached = false;
    this.limitNote = null;
    this.calls = [];
    this._groq = null;
  }

  getClient() {
    if (!this._groq && config.ai.isConfigured) {
      const Groq = require('groq-sdk');
      this._groq = new Groq({ apiKey: config.ai.groqApiKey, timeout: 35000, maxRetries: 0 });
    }
    return this._groq;
  }

  remaining() {
    return Math.max(0, this.maxCallsAllowed - this.callsMade);
  }

  async callJson(stageName, promptText, { maxTokens = 2600, timeoutMs = 35000 } = {}) {
    if (!config.ai.isConfigured) {
      return { ok: false, skipped: true, reason: 'AI_NOT_CONFIGURED', data: null };
    }
    if (this.callsMade >= this.maxCallsAllowed) {
      this.limitReached = true;
      this.limitNote = `AI call limit (${this.maxCallsAllowed}) reached; remaining stage synthesized deterministically.`;
      return { ok: false, skipped: true, reason: 'CALL_BUDGET_REACHED', data: null };
    }

    const groq = this.getClient();
    const callNumber = this.callsMade + 1;
    const t0 = Date.now();

    const executeOnce = () => Promise.race([
      groq.chat.completions.create({
        model: this.model,
        temperature: 0.1,
        max_tokens: maxTokens,
        ...(String(this.model).includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: promptText }]
      }),
      new Promise((_, rej) => setTimeout(() => rej(new Error(`${stageName} timed out after ${timeoutMs}ms`)), timeoutMs))
    ]);

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const resp = await executeOnce();
        const usage = resp.usage || {};
        const promptTokens = usage.prompt_tokens || 0;
        const completionTokens = usage.completion_tokens || 0;
        const totalTokens = usage.total_tokens || (promptTokens + completionTokens);

        this.callsMade += 1;
        this.totalPromptTokens += promptTokens;
        this.totalCompletionTokens += completionTokens;
        this.totalTokens += totalTokens;
        this.calls.push({
          callIndex: callNumber,
          stageName,
          status: 'completed',
          promptTokens,
          completionTokens,
          totalTokens,
          durationMs: Date.now() - t0,
          error: null
        });

        const parsed = JSON.parse(resp.choices?.[0]?.message?.content || '{}');
        return { ok: true, skipped: false, data: parsed };
      } catch (err) {
        if (err.status === 429 && attempt === 0) {
          const m = String(err.message || '').match(/try again in\s+([\d.]+)s/i);
          const isSingleReqTooBig = /limit\s+\d+,\s*used\s+0|requested\s+\d+/i.test(String(err.message || '')) && !m;
          if (!isSingleReqTooBig) {
            const waitMs = m ? Math.min(20000, Math.ceil(parseFloat(m[1]) * 1000) + 1200) : 6000;
            await new Promise((r) => setTimeout(r, waitMs));
            continue;
          }
        }
        this.callsMade += 1;
        this.calls.push({
          callIndex: callNumber,
          stageName,
          status: 'failed',
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          durationMs: Date.now() - t0,
          error: err.message
        });
        return { ok: false, skipped: false, reason: err.message, data: null };
      }
    }
    return { ok: false, skipped: false, reason: 'EXHAUSTED_RETRIES', data: null };
  }

  toTelemetry() {
    return {
      maxCallsAllowed: this.maxCallsAllowed,
      callsMade: this.callsMade,
      provider: this.provider,
      model: this.model,
      totalPromptTokens: this.totalPromptTokens,
      totalCompletionTokens: this.totalCompletionTokens,
      totalTokens: this.totalTokens,
      limitReached: this.limitReached,
      limitNote: this.limitNote,
      calls: this.calls
    };
  }
}

function inferMetadataDeterministically(pages, userMeta = {}) {
  const topSample = pages.slice(0, 3).map((p) => p.rawText || '').join('\n');
  let subject = userMeta.subject ? String(userMeta.subject).trim() : null;
  let gradeOrLevel = userMeta.gradeOrLevel ? String(userMeta.gradeOrLevel).trim() : null;
  let curriculumOrSyllabus = userMeta.curriculumOrSyllabus ? String(userMeta.curriculumOrSyllabus).trim() : null;

  if (!subject) {
    const m = topSample.match(/(?:subject|course)\s*[:\-]\s*([A-Za-z\s]{3,40})/i);
    if (m) subject = m[1].trim();
  }
  if (!gradeOrLevel) {
    const gm = topSample.match(/\b(Class|Grade|Standard)\s+(\d{1,2})\b/i) ||
      pages.map((p) => (p.runningHeadersFooters || []).join(' ')).join(' ').match(/\b(Class|Grade|Standard)\s+(\d{1,2})\b/i);
    if (gm) gradeOrLevel = `${gm[1]} ${gm[2]}`;
  }
  if (!curriculumOrSyllabus) {
    const cm = topSample.match(/\b(NCERT|CBSE|ICSE|IGCSE|IB|UGC)\b/i);
    if (cm) curriculumOrSyllabus = cm[1].toUpperCase();
  }

  const dominantLang = pages.find((p) => p.detectedLanguage && p.detectedLanguage !== 'unknown')?.detectedLanguage || 'unknown';
  const dominantScript = pages.find((p) => p.detectedScript && p.detectedScript !== 'unknown')?.detectedScript || 'unknown';

  return {
    subject,
    gradeOrLevel,
    curriculumOrSyllabus,
    language: userMeta.language || dominantLang,
    script: dominantScript,
    metadataSource: (userMeta.subject || userMeta.gradeOrLevel) ? 'user_provided' : 'inferred'
  };
}

function buildDeterministicChaptersAndFallback(pages) {
  const chapters = [];
  let currentChapter = null;
  let currentSection = null;
  const fallbackQuestions = [];
  const fallbackActivities = [];
  const fallbackConcepts = [];
  const fallbackFormulas = [];
  const fallbackExamples = [];
  const fallbackObjectives = [];
  const fallbackPrereqs = [];

  for (const page of pages) {
    for (const block of page.blocks || []) {
      const text = (block.text || '').trim();
      if (!text) continue;

      if (block.blockType === 'heading') {
        const chMatch = text.match(CHAPTER_HEADING_RE);
        if (chMatch && !/\.\s+[A-Z]/.test(chMatch[2]) && chMatch[2].length <= 85) {
          currentChapter = {
            id: makeId('chap'),
            chapterNumber: chMatch[1],
            title: chMatch[2].trim(),
            pageStart: page.pageNumber,
            pageEnd: page.pageNumber,
            confidence: 0.92,
            reviewStatus: 'unreviewed',
            sections: []
          };
          chapters.push(currentChapter);
          currentSection = null;
          continue;
        }

        const subMatch = text.match(SUBSECTION_HEADING_RE);
        if (subMatch && currentSection) {
          currentSection.subsections.push({
            id: makeId('subsec'),
            sectionCode: subMatch[1],
            title: subMatch[2].trim(),
            pageStart: page.pageNumber,
            pageEnd: page.pageNumber
          });
          currentSection.pageEnd = page.pageNumber;
          if (currentChapter) currentChapter.pageEnd = page.pageNumber;
          continue;
        }

        const secMatch = text.match(SECTION_HEADING_RE);
        if (secMatch) {
          if (!currentChapter) {
            currentChapter = {
              id: makeId('chap'),
              chapterNumber: secMatch[1].split('.')[0],
              title: 'Main Chapter',
              pageStart: page.pageNumber,
              pageEnd: page.pageNumber,
              confidence: 0.7,
              reviewStatus: 'unreviewed',
              sections: []
            };
            chapters.push(currentChapter);
          }
          currentSection = {
            id: makeId('sec'),
            sectionCode: secMatch[1],
            title: secMatch[2].trim(),
            pageStart: page.pageNumber,
            pageEnd: page.pageNumber,
            summary: '',
            subsections: []
          };
          currentChapter.sections.push(currentSection);
          currentChapter.pageEnd = page.pageNumber;
          continue;
        }
      }

      if (currentSection) currentSection.pageEnd = page.pageNumber;
      if (currentChapter) currentChapter.pageEnd = page.pageNumber;

      if (/^Learning Objective\s*:/i.test(text)) {
        fallbackObjectives.push({
          id: makeId('obj'),
          text: text.replace(/^Learning Objective\s*:\s*/i, '').trim(),
          chapterTitle: currentChapter?.title || '',
          sectionTitle: currentSection?.title || '',
          pageNumber: page.pageNumber,
          confidence: 0.9,
          extractionMethod: 'deterministic_heuristic',
          reviewStatus: 'unreviewed'
        });
      } else if (/^Definition\s*:/i.test(text)) {
        const defBody = text.replace(/^Definition\s*:\s*/i, '').trim();
        const conceptName = defBody.split(/\s+is\s+|\s+are\s+|[:\-]/i)[0].trim();
        fallbackConcepts.push({
          id: makeId('con'),
          title: conceptName.slice(0, 90),
          summary: defBody.slice(0, 200),
          explanation: defBody,
          detailedExplanation: defBody,
          sourceDerived: true,
          definitions: [defBody],
          subconcepts: [],
          parentSection: currentSection?.title || '',
          chapterTitle: currentChapter?.title || '',
          pageStart: page.pageNumber,
          pageEnd: page.pageNumber,
          skills: [],
          misconceptions: [],
          misconceptionCorrections: [],
          processSteps: [],
          causeEffects: [],
          applications: [],
          revisionPrompts: [],
          extractionMethod: 'deterministic_heuristic',
          confidence: 0.85,
          reviewStatus: 'unreviewed'
        });
      } else if (/^Formula\s*:/i.test(text) || block.blockType === 'equation') {
        const expr = text.replace(/^Formula\s*:\s*/i, '').trim();
        fallbackFormulas.push({
          id: makeId('frm'),
          title: expr.slice(0, 80),
          expression: expr,
          derivation: '',
          variables: [],
          associatedConcept: fallbackConcepts[fallbackConcepts.length - 1]?.title || currentSection?.title || '',
          pageNumber: page.pageNumber,
          extractionMethod: 'deterministic_heuristic',
          confidence: 0.82,
          reviewStatus: 'unreviewed'
        });
      } else if (/^Example\s*\d*\s*:/i.test(text)) {
        fallbackExamples.push({
          id: makeId('ex'),
          title: text.slice(0, 70),
          problemStatement: text,
          solutionSteps: [],
          associatedConcept: fallbackConcepts[fallbackConcepts.length - 1]?.title || currentSection?.title || '',
          pageNumber: page.pageNumber,
          extractionMethod: 'deterministic_heuristic',
          confidence: 0.82,
          reviewStatus: 'unreviewed'
        });
      } else if (/^(?:Activity|Experiment)\s*[\d.]*/i.test(text)) {
        fallbackActivities.push({
          id: makeId('act'),
          kind: /experiment/i.test(text) ? 'experiment' : 'activity',
          title: text.split(/[:.]/)[0].slice(0, 90),
          description: text,
          associatedConcepts: currentSection?.title ? [currentSection.title] : [],
          pageNumber: page.pageNumber,
          extractionMethod: 'deterministic_heuristic',
          confidence: 0.82,
          reviewStatus: 'unreviewed'
        });
      } else if (/^\d+\.\s+.+\?$/.test(text) || (text.endsWith('?') && text.length >= 20 && text.length <= 280)) {
        fallbackQuestions.push({
          id: makeId('q'),
          questionText: text,
          questionType: /\bcalculate|find|numerical\b/i.test(text) ? 'numerical' : 'conceptual',
          associatedConcepts: currentSection?.title ? [currentSection.title] : [],
          pageNumber: page.pageNumber,
          difficultyEstimate: 'unknown',
          answerOrSolution: null,
          solutionSource: 'none',
          extractionMethod: 'deterministic_heuristic',
          confidence: 0.78,
          reviewStatus: 'unreviewed'
        });
      }

      const prereqMatch = text.match(/requires?\s+understanding\s+of\s+([A-Za-z0-9\s,&\-]{3,70})/i);
      if (prereqMatch) {
        fallbackPrereqs.push({
          id: makeId('pre'),
          fromConcept: prereqMatch[1].trim().replace(/[.,;:]$/, ''),
          toConcept: currentSection?.title || fallbackConcepts[fallbackConcepts.length - 1]?.title || 'Target Concept',
          evidence: text.slice(0, 240),
          pageNumber: page.pageNumber,
          isInferred: false,
          confidence: 0.85,
          reviewStatus: 'unreviewed'
        });
      }
    }
  }

  return {
    chapters,
    fallbackObjectives,
    fallbackConcepts,
    fallbackFormulas,
    fallbackExamples,
    fallbackActivities,
    fallbackQuestions,
    fallbackPrereqs
  };
}

/**
 * Extracts coherent full textbook prose for a subtopic's page range and source sections,
 * preserving full academic substance instead of short lossy summaries.
 */
function extractSourceExplanationForRange(pages, pageStart, pageEnd, maxChars = 4200) {
  const chunks = [];
  for (const p of pages) {
    if (p.pageNumber < (pageStart || 1) || p.pageNumber > (pageEnd || p.pageNumber)) continue;
    const paras = (p.blocks || [])
      .filter((b) => b.blockType === 'paragraph' || b.blockType === 'equation')
      .map((b) => b.text.trim())
      .filter((t) => t.length >= 20 && !/^\d+\.\s+.+\?$/.test(t));
    if (paras.length > 0) {
      chunks.push(`[Page ${p.pageNumber}]\n${paras.join('\n')}`);
    }
  }
  return chunks.join('\n\n').slice(0, maxChars);
}

function buildCondensedPageDigests(pages, maxTotalChars = 14000) {
  const perPageBudget = Math.max(380, Math.floor(maxTotalChars / Math.max(1, pages.length)));
  const pageStrings = pages.map((page) => {
    const priorityLines = [];
    const bodyLines = [];
    for (const b of page.blocks || []) {
      const txt = (b.text || '').trim();
      if (!txt) continue;
      if (b.blockType === 'heading' || b.blockType === 'equation' || /^(Definition|Formula|Example|Activity|Experiment|Learning Objective|\d+\.)\b/i.test(txt)) {
        priorityLines.push(`[${b.blockType}] ${txt}`);
      } else {
        bodyLines.push(txt);
      }
    }
    for (const t of page.tables || []) {
      priorityLines.push(`[TABLE: ${t.caption}] ${(t.headers || []).join(' | ')}`);
    }
    for (const d of page.diagrams || []) {
      priorityLines.push(`[FIG: ${d.caption}] ${(d.labels || []).slice(0, 8).join(', ')}`);
    }

    let assembled = `--- P${page.pageNumber} ---\n${priorityLines.join('\n')}`;
    for (const body of bodyLines) {
      if (assembled.length + body.length + 1 > perPageBudget) {
        const remain = perPageBudget - assembled.length - 4;
        if (remain > 60) assembled += `\n${body.slice(0, remain)}...`;
        break;
      }
      assembled += `\n${body}`;
    }
    return assembled;
  });

  const combined = pageStrings.join('\n');
  if (combined.length <= maxTotalChars) {
    return [combined];
  }
  const mid = Math.ceil(pageStrings.length / 2);
  return [
    pageStrings.slice(0, mid).join('\n').slice(0, maxTotalChars),
    pageStrings.slice(mid).join('\n').slice(0, maxTotalChars)
  ];
}

function buildDeterministicRelationships(concepts, det) {
  const rels = [];
  for (const pr of det.fallbackPrereqs || []) {
    rels.push({
      fromConcept: pr.fromConcept,
      relationType: 'REQUIRES',
      toConcept: pr.toConcept,
      evidence: pr.evidence,
      pageNumber: pr.pageNumber,
      isInferred: false,
      confidence: pr.confidence
    });
  }
  return rels;
}

async function generateMasterTemplateData(doc, pages, userMeta = {}, externalBudget = null) {
  const baseMeta = inferMetadataDeterministically(pages, userMeta);
  const det = buildDeterministicChaptersAndFallback(pages);
  const budget = externalBudget || new AiCallBudgetManager(config.ai.maxCalls);

  const hasText = pages.some((p) => (p.normalizedText || '').length > 20);
  const digests = buildCondensedPageDigests(pages, 13800);

  let llmMeta = {};
  const llmSections = [];
  const llmSubtopics = [];
  const llmObjectives = [];
  const llmConceptsRaw = [];

  // =========================================================================
  // CALL 1: CHAPTER → SUBTOPICS → CANONICAL CONCEPTS (1 call, max 2 chunks)
  // =========================================================================
  if (config.ai.isConfigured && hasText) {
    const chunkCount = digests.length > 1 && budget.remaining() >= 5 ? 2 : 1;
    for (let idx = 0; idx < chunkCount; idx++) {
      const prompt1 = `You are a curriculum architect building SAARTH's structured hierarchy: Chapter -> Subtopics -> Canonical Concepts (${chunkCount > 1 ? `part ${idx + 1}/${chunkCount}` : 'complete chapter'}).
Known hints: Subject=${baseMeta.subject || 'Detect if explicit'}, Grade=${baseMeta.gradeOrLevel || 'Detect if explicit'}.

STRICT RULES:
1. Divide the chapter into meaningful Subtopics grounded in the PDF's actual sections and educational progression.
2. Map every canonical concept to its primarySubtopicTitle (and secondarySubtopicTitles only if genuinely shared across subtopics).
3. Do NOT treat chapter headings, learning objectives, running headers ("|Grade 9"), or exercise questions as concepts.
4. Preserve original academic terminology and cite exact PDF page spans from "--- P<n> ---".

Return strictly valid JSON:
{
  "metadata": { "subject": null, "gradeOrLevel": null, "curriculumOrSyllabus": null, "chapterNumber": null, "chapterTitle": null },
  "subtopics": [{
    "sectionCode": "8.1",
    "title": "Clear Subtopic Title",
    "overview": "2-3 sentence overview of what this subtopic teaches",
    "sourceSections": ["8.1 Section Name"],
    "pageStart": 1,
    "pageEnd": 3,
    "learningObjectives": ["Specific learning objective(s) for this subtopic"]
  }],
  "sections": [{ "sectionCode": "8.1", "title": "...", "subsections": ["..."], "pageStart": 1, "pageEnd": 3, "summary": "..." }],
  "learningObjectives": [{ "text": "...", "sectionTitle": "Subtopic or Section Title", "pageNumber": 1 }],
  "concepts": [{
    "title": "Canonical Concept Name",
    "primarySubtopicTitle": "Exact Subtopic Title from subtopics[]",
    "secondarySubtopicTitles": [],
    "summary": "Clear explanation preserving scientific accuracy",
    "definitions": ["Exact academic definition(s)"],
    "subconcepts": ["Related sub-concepts"],
    "sourceDerived": true,
    "pageStart": 1,
    "pageEnd": 2,
    "confidence": 0.9
  }]
}

Chapter Digest:
${digests[idx]}`;

      const c1 = await budget.callJson('chapter_understanding', prompt1, { maxTokens: 2800 });
      if (c1.ok && c1.data) {
        const d = c1.data;
        if (d.metadata) {
          llmMeta.subject = llmMeta.subject || d.metadata.subject;
          llmMeta.gradeOrLevel = llmMeta.gradeOrLevel || d.metadata.gradeOrLevel;
          llmMeta.curriculumOrSyllabus = llmMeta.curriculumOrSyllabus || d.metadata.curriculumOrSyllabus;
          llmMeta.chapterNumber = llmMeta.chapterNumber || d.metadata.chapterNumber;
          llmMeta.chapterTitle = llmMeta.chapterTitle || d.metadata.chapterTitle;
        }
        if (Array.isArray(d.subtopics)) llmSubtopics.push(...d.subtopics);
        if (Array.isArray(d.sections)) llmSections.push(...d.sections);
        if (Array.isArray(d.learningObjectives)) llmObjectives.push(...d.learningObjectives);
        if (Array.isArray(d.concepts)) llmConceptsRaw.push(...d.concepts);
      }
    }
  }

  const finalMeta = {
    title: doc.title,
    subject: userMeta.subject || baseMeta.subject || llmMeta.subject || null,
    gradeOrLevel: userMeta.gradeOrLevel || baseMeta.gradeOrLevel || llmMeta.gradeOrLevel || null,
    curriculumOrSyllabus: userMeta.curriculumOrSyllabus || baseMeta.curriculumOrSyllabus || llmMeta.curriculumOrSyllabus || null,
    language: baseMeta.language,
    script: baseMeta.script,
    pageCount: doc.inspection?.pageCount || pages.length,
    pdfClassification: doc.inspection?.pdfClassification || 'unknown'
  };

  const chapters = det.chapters.length > 0 ? det.chapters : [];
  if (chapters.length === 0 && (llmMeta.chapterTitle || llmSubtopics.length > 0 || llmSections.length > 0)) {
    chapters.push({
      id: makeId('chap'),
      chapterNumber: String(llmMeta.chapterNumber || '1'),
      title: llmMeta.chapterTitle || doc.title,
      pageStart: 1,
      pageEnd: pages.length,
      confidence: 0.85,
      reviewStatus: 'unreviewed',
      sections: []
    });
  }
  if (chapters.length > 0 && llmMeta.chapterTitle && chapters[0].title === 'Main Chapter') {
    chapters[0].title = llmMeta.chapterTitle;
  }
  const chapterTitle = chapters[0]?.title || doc.title;

  if (chapters.length > 0) {
    const ch = chapters[0];
    for (const gs of llmSections) {
      if (!gs?.title) continue;
      const existing = ch.sections.find(
        (s) => (gs.sectionCode && s.sectionCode === gs.sectionCode) || s.title.toLowerCase() === gs.title.toLowerCase()
      );
      if (existing) {
        if (gs.summary && !existing.summary) existing.summary = gs.summary;
      } else {
        ch.sections.push({
          id: makeId('sec'),
          sectionCode: gs.sectionCode || '',
          title: gs.title,
          pageStart: Number(gs.pageStart) || 1,
          pageEnd: Number(gs.pageEnd) || 1,
          summary: gs.summary || '',
          subsections: (gs.subsections || []).map((sub) => ({
            id: makeId('subsec'),
            sectionCode: '',
            title: String(sub),
            pageStart: Number(gs.pageStart) || 1,
            pageEnd: Number(gs.pageEnd) || 1
          }))
        });
      }
    }
  }

  // Build canonical Subtopics (from LLM subtopics or deterministically from chapters/sections)
  const subtopicSource = llmSubtopics.length > 0
    ? llmSubtopics
    : (chapters[0]?.sections?.length > 0
        ? chapters[0].sections.map((s) => ({
            sectionCode: s.sectionCode,
            title: s.title,
            overview: s.summary || `Covers ${s.title}`,
            sourceSections: [s.sectionCode ? `${s.sectionCode} ${s.title}` : s.title],
            pageStart: s.pageStart,
            pageEnd: s.pageEnd,
            learningObjectives: []
          }))
        : [{
            sectionCode: '1.1',
            title: chapterTitle,
            overview: `Core concepts of ${chapterTitle}`,
            sourceSections: [chapterTitle],
            pageStart: 1,
            pageEnd: pages.length || 1,
            learningObjectives: []
          }]);

  const subtopicMap = new Map();
  for (const rawSt of subtopicSource) {
    const title = String(rawSt?.title || '').trim();
    if (!title) continue;
    const subtopicId = computeStableSubtopicId(doc, chapterTitle, title);
    const pStart = Number(rawSt.pageStart) || 1;
    const pEnd = Math.max(pStart, Number(rawSt.pageEnd) || pStart);
    if (subtopicMap.has(subtopicId)) {
      const ex = subtopicMap.get(subtopicId);
      ex.pageStart = Math.min(ex.pageStart, pStart);
      ex.pageEnd = Math.max(ex.pageEnd, pEnd);
      ex.learningObjectives = [...new Set([...ex.learningObjectives, ...(rawSt.learningObjectives || [])])];
      continue;
    }
    const sourceDetailed = extractSourceExplanationForRange(pages, pStart, pEnd, 4800);
    subtopicMap.set(subtopicId, {
      subtopicId,
      sectionCode: String(rawSt.sectionCode || '').trim(),
      title,
      overview: String(rawSt.overview || '').trim() || `Subtopic covering ${title}.`,
      detailedExplanation: sourceDetailed || String(rawSt.overview || '').trim(),
      sourceSections: Array.isArray(rawSt.sourceSections) && rawSt.sourceSections.length > 0
        ? rawSt.sourceSections.map(String)
        : [title],
      pageStart: pStart,
      pageEnd: pEnd,
      learningObjectives: Array.isArray(rawSt.learningObjectives) ? rawSt.learningObjectives.map(String).filter(Boolean) : [],
      canonicalConceptIds: [],
      prerequisiteSubtopicIds: [],
      relatedSubtopicIds: [],
      terminology: [],
      extractionMethod: llmSubtopics.length > 0 ? 'llm_groq' : 'deterministic_heuristic',
      confidence: 0.88,
      reviewStatus: 'unreviewed'
    });
  }
  const subtopics = [...subtopicMap.values()];

  const resolveSubtopic = (nameOrPage) => {
    if (!subtopics.length) return null;
    if (typeof nameOrPage === 'string' && nameOrPage.trim()) {
      const q = nameOrPage.trim().toLowerCase();
      const byId = subtopics.find((s) => s.subtopicId === nameOrPage);
      if (byId) return byId;
      const exact = subtopics.find((s) => s.title.toLowerCase() === q);
      if (exact) return exact;
      const partial = subtopics.find((s) => s.title.toLowerCase().includes(q) || q.includes(s.title.toLowerCase()));
      if (partial) return partial;
    }
    if (typeof nameOrPage === 'number') {
      const byPage = subtopics.find((s) => nameOrPage >= s.pageStart && nameOrPage <= s.pageEnd);
      if (byPage) return byPage;
    }
    return subtopics[0];
  };

  // Canonical Concepts linked to subtopicIds (single source of truth, supporting cross-subtopic sharing!)
  const sourceConcepts = llmConceptsRaw.length > 0 ? llmConceptsRaw : det.fallbackConcepts;
  const conceptMap = new Map();
  for (const raw of sourceConcepts) {
    const title = String(raw.title || '').trim();
    if (!title) continue;
    const stableConceptId = computeStableConceptId(doc, title);
    const pStart = Number(raw.pageStart) || 1;
    const pEnd = Math.max(pStart, Number(raw.pageEnd) || pStart);
    const primarySt = resolveSubtopic(raw.primarySubtopicTitle || raw.parentSection) || resolveSubtopic(pStart);
    const stIds = new Set();
    if (primarySt) stIds.add(primarySt.subtopicId);
    for (const secTitle of raw.secondarySubtopicTitles || []) {
      const st = resolveSubtopic(secTitle);
      if (st) stIds.add(st.subtopicId);
    }

    if (conceptMap.has(stableConceptId)) {
      const ex = conceptMap.get(stableConceptId);
      ex.pageStart = Math.min(ex.pageStart, pStart);
      ex.pageEnd = Math.max(ex.pageEnd, pEnd);
      ex.definitions = [...new Set([...(ex.definitions || []), ...(raw.definitions || [])])];
      ex.subconcepts = [...new Set([...(ex.subconcepts || []), ...(raw.subconcepts || [])])];
      for (const sid of stIds) {
        if (!ex.subtopicIds.includes(sid)) ex.subtopicIds.push(sid);
      }
      continue;
    }

    const fullRangeProse = extractSourceExplanationForRange(pages, pStart, pEnd, 2200);
    conceptMap.set(stableConceptId, {
      id: stableConceptId,
      stableConceptId,
      title,
      summary: String(raw.summary || '').trim(),
      explanation: String(raw.explanation || raw.summary || '').trim(),
      detailedExplanation: fullRangeProse || String(raw.explanation || raw.summary || '').trim(),
      sourceDerived: raw.sourceDerived !== false,
      definitions: Array.isArray(raw.definitions) ? raw.definitions.filter(Boolean) : [],
      subconcepts: Array.isArray(raw.subconcepts) ? raw.subconcepts.filter(Boolean) : [],
      parentSection: primarySt?.title || String(raw.parentSection || '').trim(),
      primarySubtopicId: primarySt?.subtopicId || null,
      subtopicIds: [...stIds],
      chapterTitle,
      learningObjectives: primarySt?.learningObjectives || [],
      pageStart: pStart,
      pageEnd: pEnd,
      skills: [],
      misconceptions: [],
      misconceptionCorrections: [],
      processSteps: [],
      causeEffects: [],
      applications: [],
      revisionPrompts: [],
      extractionMethod: llmConceptsRaw.length > 0 ? 'llm_groq' : 'deterministic_heuristic',
      confidence: typeof raw.confidence === 'number' ? raw.confidence : 0.85,
      reviewStatus: 'unreviewed'
    });
  }
  const concepts = [...conceptMap.values()];

  // Back-populate canonicalConceptIds & terminology on subtopics
  for (const c of concepts) {
    for (const sid of c.subtopicIds) {
      const st = subtopicMap.get(sid);
      if (!st) continue;
      if (!st.canonicalConceptIds.includes(c.stableConceptId)) {
        st.canonicalConceptIds.push(c.stableConceptId);
      }
      for (const def of c.definitions || []) {
        if (!st.terminology.some((t) => t.term === c.title && t.definition === def)) {
          st.terminology.push({ term: c.title, definition: def, sourceDerived: c.sourceDerived });
        }
      }
    }
  }

  const conceptById = new Map(concepts.map((c) => [c.stableConceptId, c]));
  const conceptByTitle = new Map(concepts.map((c) => [c.title.toLowerCase(), c]));
  const resolveConcept = (refIdOrName) => {
    if (!refIdOrName) return null;
    if (conceptById.has(refIdOrName)) return conceptById.get(refIdOrName);
    const key = String(refIdOrName).trim().toLowerCase();
    if (conceptByTitle.has(key)) return conceptByTitle.get(key);
    for (const [k, c] of conceptByTitle.entries()) {
      if (k.includes(key) || key.includes(k)) return c;
    }
    return null;
  };

  const compactConceptCatalog = concepts.map((c) => ({
    conceptId: c.stableConceptId,
    title: c.title,
    subtopicId: c.primarySubtopicId,
    subtopic: c.parentSection,
    pages: `${c.pageStart}-${c.pageEnd}`,
    summary: c.summary.slice(0, 140)
  }));

  // =========================================================================
  // CALL 2: CANONICAL KNOWLEDGE GRAPH & CROSS-SUBTOPIC LINKS (1 call)
  // =========================================================================
  const educationalRelationships = [];
  const comparisons = [];
  const prerequisites = [...det.fallbackPrereqs];

  if (config.ai.isConfigured && hasText && concepts.length > 0 && budget.remaining() > 0) {
    const prompt2 = `Build SAARTH's canonical concept graph using ONLY the provided conceptIds and source excerpts.
Canonical Concepts:
${JSON.stringify(compactConceptCatalog)}

Evidence Excerpts:
${digests[0].slice(0, 6200)}

RULES:
- Use exact conceptId strings above. Never self-link a concept to itself.
- Identify meaningful typed semantic connections including cross-subtopic prerequisites and contradictions.
- Supported relationTypes: REQUIRES, PROVIDES_EVIDENCE_FOR, CONTRADICTS, EXPLAINED_BY, CAUSES, COMPARED_WITH, CLASSIFIED_AS, APPLIED_IN, DERIVED_FROM, PART_OF_CONCEPT, RELATED_TO.

Return strictly valid JSON:
{
  "prerequisites": [{ "fromConceptId": "concept_...", "toConceptId": "concept_...", "evidence": "Why dependency exists", "pageNumber": 1, "isInferred": false, "confidence": 0.88 }],
  "relationships": [{ "fromConceptId": "concept_...", "relationType": "REQUIRES|PROVIDES_EVIDENCE_FOR|CONTRADICTS|CAUSES|COMPARED_WITH|CLASSIFIED_AS|APPLIED_IN|DERIVED_FROM|PART_OF_CONCEPT|RELATED_TO", "toConceptId": "concept_...", "evidence": "...", "pageNumber": 1, "isInferred": false, "confidence": 0.85 }],
  "processes": [{ "conceptId": "concept_...", "steps": ["Step 1...", "Step 2..."], "pageNumber": 1 }],
  "causeEffects": [{ "conceptId": "concept_...", "cause": "...", "effect": "...", "pageNumber": 1 }],
  "comparisons": [{ "title": "...", "itemsCompared": ["A", "B"], "similarities": ["..."], "differences": ["..."], "associatedConceptIds": ["concept_..."], "pageNumber": 1 }],
  "misconceptions": [{ "conceptId": "concept_...", "misconception": "Common error", "correction": "Accurate explanation", "pageNumber": 1 }]
}`;

    const c2 = await budget.callJson('knowledge_graph_construction', prompt2, { maxTokens: 2600 });
    if (c2.ok && c2.data) {
      const g = c2.data;
      for (const pr of g.prerequisites || []) {
        const fc = resolveConcept(pr.fromConceptId);
        const tc = resolveConcept(pr.toConceptId);
        if (fc && tc && fc.stableConceptId !== tc.stableConceptId) {
          prerequisites.push({
            id: makeId('pre'),
            fromConcept: fc.title,
            toConcept: tc.title,
            evidence: String(pr.evidence || `${fc.title} is required for ${tc.title}`),
            pageNumber: Number(pr.pageNumber) || fc.pageStart || 1,
            isInferred: Boolean(pr.isInferred),
            confidence: typeof pr.confidence === 'number' ? pr.confidence : 0.84,
            reviewStatus: 'unreviewed'
          });
          // Track subtopic prerequisite relationship when cross-subtopic
          if (fc.primarySubtopicId && tc.primarySubtopicId && fc.primarySubtopicId !== tc.primarySubtopicId) {
            const targetSt = subtopicMap.get(tc.primarySubtopicId);
            if (targetSt && !targetSt.prerequisiteSubtopicIds.includes(fc.primarySubtopicId)) {
              targetSt.prerequisiteSubtopicIds.push(fc.primarySubtopicId);
            }
          }
        }
      }
      for (const rel of g.relationships || []) {
        const fc = resolveConcept(rel.fromConceptId);
        const tc = resolveConcept(rel.toConceptId);
        if (fc && tc && fc.stableConceptId !== tc.stableConceptId) {
          educationalRelationships.push({
            fromConcept: fc.title,
            relationType: rel.relationType,
            toConcept: tc.title,
            evidence: String(rel.evidence || `${fc.title} -> ${tc.title}`),
            pageNumber: Number(rel.pageNumber) || fc.pageStart || 1,
            isInferred: Boolean(rel.isInferred),
            confidence: typeof rel.confidence === 'number' ? rel.confidence : 0.82
          });
          if (fc.primarySubtopicId && tc.primarySubtopicId && fc.primarySubtopicId !== tc.primarySubtopicId) {
            const stA = subtopicMap.get(fc.primarySubtopicId);
            const stB = subtopicMap.get(tc.primarySubtopicId);
            if (stA && !stA.relatedSubtopicIds.includes(tc.primarySubtopicId)) stA.relatedSubtopicIds.push(tc.primarySubtopicId);
            if (stB && !stB.relatedSubtopicIds.includes(fc.primarySubtopicId)) stB.relatedSubtopicIds.push(fc.primarySubtopicId);
          }
        }
      }
      for (const p of g.processes || []) {
        const c = resolveConcept(p.conceptId);
        if (c && Array.isArray(p.steps)) {
          c.processSteps.push(...p.steps.map(String).filter(Boolean));
        }
      }
      for (const ce of g.causeEffects || []) {
        const c = resolveConcept(ce.conceptId);
        if (c && ce.cause && ce.effect) {
          c.causeEffects.push({ cause: String(ce.cause), effect: String(ce.effect) });
        }
      }
      for (const cmp of g.comparisons || []) {
        if (cmp?.title) {
          const assocIds = (cmp.associatedConceptIds || []).map((id) => resolveConcept(id)?.stableConceptId).filter(Boolean);
          const subIds = [...new Set(assocIds.flatMap((cid) => conceptById.get(cid)?.subtopicIds || []))];
          comparisons.push({
            id: makeId('cmp'),
            title: String(cmp.title),
            itemsCompared: Array.isArray(cmp.itemsCompared) ? cmp.itemsCompared.map(String) : [],
            similarities: Array.isArray(cmp.similarities) ? cmp.similarities.map(String) : [],
            differences: Array.isArray(cmp.differences) ? cmp.differences.map(String) : [],
            associatedConceptIds: assocIds,
            subtopicIds: subIds,
            pageNumber: Number(cmp.pageNumber) || 1
          });
        }
      }
      for (const mc of g.misconceptions || []) {
        const c = resolveConcept(mc.conceptId);
        if (c && mc.misconception) {
          c.misconceptions.push(String(mc.misconception));
          c.misconceptionCorrections.push({
            misconception: String(mc.misconception),
            correction: String(mc.correction || '')
          });
        }
      }
    }
  } else if (educationalRelationships.length === 0) {
    educationalRelationships.push(...buildDeterministicRelationships(concepts, det));
  }

  // =========================================================================
  // CALL 3: SUBTOPIC & CONCEPT CONTENT ENRICHMENT (1 call)
  // =========================================================================
  let enrichedFormulas = [...det.fallbackFormulas];
  let enrichedExamples = [...det.fallbackExamples];
  let enrichedAssessments = [...det.fallbackQuestions];
  let visualAssociations = [];

  if (config.ai.isConfigured && hasText && concepts.length > 0 && budget.remaining() > 0) {
    const rawVisualCaptions = pages.flatMap((p) => [
      ...(p.diagrams || []).map((d) => ({ page: p.pageNumber, type: 'diagram', caption: d.caption })),
      ...(p.tables || []).map((t) => ({ page: p.pageNumber, type: 'table', caption: t.caption }))
    ]);
    const prompt3 = `Enrich the canonical concepts below while preserving textbook rigor and distinguishing source-derived explanations from supplementary additions.
Canonical Concepts:
${JSON.stringify(compactConceptCatalog)}

Visuals: ${JSON.stringify(rawVisualCaptions.slice(0, 14))}
Equations/Questions hints:
${JSON.stringify({
  formulas: det.fallbackFormulas.slice(0, 8).map((f) => f.expression),
  questions: det.fallbackQuestions.slice(0, 12).map((q) => ({ q: q.questionText, page: q.pageNumber }))
})}
Text Excerpt:
${digests[digests.length - 1].slice(0, 5200)}

Return strictly valid JSON:
{
  "conceptEnrichments": [{
    "conceptId": "concept_...",
    "explanation": "Detailed scientifically accurate explanation grounded in the chapter",
    "skills": ["..."],
    "applications": ["Real-world application"],
    "revisionPrompts": [{ "fact": "Core fact", "prompt": "Recall question?", "answer": "Concise answer" }]
  }],
  "formulas": [{ "title": "...", "expression": "...", "derivation": "...", "variables": [{ "symbol": "Z", "meaning": "..." }], "associatedConceptId": "concept_...", "pageNumber": 1 }],
  "workedExamples": [{ "title": "...", "problemStatement": "...", "solutionSteps": ["..."], "associatedConceptId": "concept_...", "pageNumber": 1 }],
  "assessments": [{ "questionText": "...", "questionType": "conceptual|numerical|practice|short_answer|mcq", "associatedConceptIds": ["concept_..."], "difficultyEstimate": "easy|medium|hard", "answerOrSolution": "...", "solutionSource": "textbook_explicit|ai_generated", "pageNumber": 1 }],
  "visualAssociations": [{ "captionStartsWith": "Fig. 8.1", "associatedConceptIds": ["concept_..."], "description": "What this diagram/table demonstrates" }]
}`;

    const c3 = await budget.callJson('content_enrichment', prompt3, { maxTokens: 2600 });
    if (c3.ok && c3.data) {
      const e = c3.data;
      for (const ce of e.conceptEnrichments || []) {
        const c = resolveConcept(ce.conceptId);
        if (!c) continue;
        if (ce.explanation) c.explanation = String(ce.explanation).trim();
        if (Array.isArray(ce.skills)) c.skills = [...new Set([...c.skills, ...ce.skills.map(String)])];
        if (Array.isArray(ce.applications)) c.applications = [...new Set([...c.applications, ...ce.applications.map(String)])];
        if (Array.isArray(ce.revisionPrompts)) c.revisionPrompts = ce.revisionPrompts.filter((r) => r?.fact || r?.prompt);
      }
      if (Array.isArray(e.formulas) && e.formulas.length > 0) {
        enrichedFormulas = e.formulas.map((f) => {
          const target = resolveConcept(f.associatedConceptId);
          const pNum = Number(f.pageNumber) || target?.pageStart || 1;
          return {
            id: makeId('frm'),
            title: String(f.title || f.expression || '').trim(),
            expression: String(f.expression || f.title || '').trim(),
            derivation: String(f.derivation || ''),
            variables: Array.isArray(f.variables) ? f.variables : [],
            associatedConcept: target?.title || '',
            associatedConceptId: target?.stableConceptId || null,
            subtopicId: target?.primarySubtopicId || resolveSubtopic(pNum)?.subtopicId || null,
            pageNumber: pNum,
            extractionMethod: 'llm_groq',
            confidence: 0.85,
            reviewStatus: 'unreviewed'
          };
        });
      }
      if (Array.isArray(e.workedExamples) && e.workedExamples.length > 0) {
        enrichedExamples = e.workedExamples.map((ex) => {
          const target = resolveConcept(ex.associatedConceptId);
          const pNum = Number(ex.pageNumber) || target?.pageStart || 1;
          return {
            id: makeId('ex'),
            title: String(ex.title || '').trim(),
            problemStatement: String(ex.problemStatement || '').trim(),
            solutionSteps: Array.isArray(ex.solutionSteps) ? ex.solutionSteps.map(String) : [],
            associatedConcept: target?.title || '',
            subtopicId: target?.primarySubtopicId || resolveSubtopic(pNum)?.subtopicId || null,
            pageNumber: pNum,
            extractionMethod: 'llm_groq',
            confidence: 0.85,
            reviewStatus: 'unreviewed'
          };
        });
      }
      if (Array.isArray(e.assessments) && e.assessments.length > 0) {
        const llmQs = e.assessments.map((q) => {
          const linked = (q.associatedConceptIds || []).map((cid) => resolveConcept(cid)).filter(Boolean);
          const pNum = Number(q.pageNumber) || linked[0]?.pageStart || 1;
          return {
            id: makeId('q'),
            questionText: String(q.questionText || '').trim(),
            questionType: ['conceptual', 'numerical', 'practice', 'assertion_reason', 'short_answer', 'mcq'].includes(q.questionType)
              ? q.questionType
              : 'conceptual',
            associatedConcepts: linked.map((c) => c.title),
            subtopicId: linked[0]?.primarySubtopicId || resolveSubtopic(pNum)?.subtopicId || null,
            pageNumber: pNum,
            difficultyEstimate: ['easy', 'medium', 'hard'].includes(q.difficultyEstimate) ? q.difficultyEstimate : 'unknown',
            answerOrSolution: q.answerOrSolution ? String(q.answerOrSolution) : null,
            solutionSource: q.answerOrSolution ? (q.solutionSource === 'textbook_explicit' ? 'textbook_explicit' : 'ai_generated') : 'none',
            extractionMethod: 'llm_groq',
            confidence: 0.84,
            reviewStatus: 'unreviewed'
          };
        });
        const seenQ = new Set(llmQs.map((x) => x.questionText.toLowerCase().slice(0, 60)));
        for (const dq of det.fallbackQuestions) {
          if (!seenQ.has(dq.questionText.toLowerCase().slice(0, 60))) {
            dq.subtopicId = resolveSubtopic(dq.associatedConcepts?.[0])?.subtopicId || resolveSubtopic(dq.pageNumber)?.subtopicId || null;
            llmQs.push(dq);
          }
        }
        enrichedAssessments = llmQs;
      }
      visualAssociations = Array.isArray(e.visualAssociations) ? e.visualAssociations : [];
    }
  }

  // Ensure deterministic items also have subtopicId assigned cleanly
  for (const f of enrichedFormulas) {
    if (!f.subtopicId) {
      f.subtopicId = resolveConcept(f.associatedConcept)?.primarySubtopicId || resolveSubtopic(f.pageNumber)?.subtopicId || null;
    }
  }
  for (const ex of enrichedExamples) {
    if (!ex.subtopicId) {
      ex.subtopicId = resolveConcept(ex.associatedConcept)?.primarySubtopicId || resolveSubtopic(ex.pageNumber)?.subtopicId || null;
    }
  }
  for (const q of enrichedAssessments) {
    if (!q.subtopicId) {
      q.subtopicId = resolveConcept(q.associatedConcepts?.[0])?.primarySubtopicId || resolveSubtopic(q.pageNumber)?.subtopicId || null;
    }
  }
  const activities = (det.fallbackActivities || []).map((a) => ({
    ...a,
    subtopicId: resolveConcept(a.associatedConcepts?.[0])?.primarySubtopicId || resolveSubtopic(a.pageNumber)?.subtopicId || null
  }));

  // Visual Assets linked to canonical concepts + subtopicIds
  const visualAssets = [];
  for (const page of pages) {
    const pageSubtopic = resolveSubtopic(page.pageNumber);
    for (const d of page.diagrams || []) {
      const assoc = visualAssociations.find(
        (a) => a.captionStartsWith && d.caption.toLowerCase().includes(a.captionStartsWith.toLowerCase())
      );
      const assocConcepts = (assoc?.associatedConceptIds || []).map((cid) => resolveConcept(cid)).filter(Boolean);
      const subIds = [...new Set([
        ...assocConcepts.flatMap((c) => c.subtopicIds),
        ...(pageSubtopic ? [pageSubtopic.subtopicId] : [])
      ])];
      visualAssets.push({
        id: makeId('diag'),
        assetType: 'diagram',
        labelCode: d.labelCode,
        caption: d.caption,
        description: assoc?.description || (d.labels?.length ? `Diagram with labels: ${d.labels.join(', ')}` : d.caption),
        labels: d.labels || [],
        associatedConcepts: assocConcepts.map((c) => c.title),
        subtopicIds: subIds,
        pageNumber: page.pageNumber,
        boundingBox: d.boundingBox || {},
        imageFilename: d.imageFilename || null,
        extractionMethod: 'native_pdf',
        confidence: 0.85,
        reviewStatus: 'unreviewed'
      });
    }
    for (const t of page.tables || []) {
      const assoc = visualAssociations.find(
        (a) => a.captionStartsWith && t.caption.toLowerCase().includes(a.captionStartsWith.toLowerCase())
      );
      const assocConcepts = (assoc?.associatedConceptIds || []).map((cid) => resolveConcept(cid)).filter(Boolean);
      const subIds = [...new Set([
        ...assocConcepts.flatMap((c) => c.subtopicIds),
        ...(pageSubtopic ? [pageSubtopic.subtopicId] : [])
      ])];
      visualAssets.push({
        id: makeId('tbl'),
        assetType: 'table',
        labelCode: (t.caption.match(/^Table\s*[\d.]+/i) || ['Table'])[0],
        caption: t.caption,
        description: assoc?.description || t.caption,
        labels: t.headers || [],
        associatedConcepts: assocConcepts.map((c) => c.title),
        subtopicIds: subIds,
        pageNumber: page.pageNumber,
        tableData: { headers: t.headers || [], rows: t.rows || [] },
        extractionMethod: 'native_pdf',
        confidence: 0.85,
        reviewStatus: 'unreviewed'
      });
    }
  }

  const learningObjectives = llmObjectives.length > 0
    ? llmObjectives.map((o) => {
        const st = resolveSubtopic(o.sectionTitle) || resolveSubtopic(Number(o.pageNumber) || 1);
        return {
          id: makeId('obj'),
          text: String(o.text || '').trim(),
          chapterTitle,
          sectionTitle: String(o.sectionTitle || '').trim(),
          subtopicId: st?.subtopicId || null,
          pageNumber: Number(o.pageNumber) || 1,
          confidence: 0.85,
          extractionMethod: 'llm_groq',
          reviewStatus: 'unreviewed'
        };
      })
    : det.fallbackObjectives.map((o) => ({
        ...o,
        subtopicId: resolveSubtopic(o.sectionTitle)?.subtopicId || resolveSubtopic(o.pageNumber)?.subtopicId || null
      }));

  // Ensure every subtopic lists its learning objectives
  for (const lo of learningObjectives) {
    if (lo.subtopicId) {
      const st = subtopicMap.get(lo.subtopicId);
      if (st && !st.learningObjectives.includes(lo.text)) {
        st.learningObjectives.push(lo.text);
      }
    }
  }

  const methodTag = budget.callsMade > 0 ? 'llm_groq' : 'deterministic_heuristic';

  const elements = [];
  let orderIndex = 0;
  for (const ch of chapters) {
    elements.push({
      documentId: doc._id,
      scope: doc.scope,
      institutionId: doc.institutionId || null,
      ownerUserId: doc.ownerUserId,
      targetClassIds: doc.targetClassIds || [],
      hierarchyLevel: 'chapter',
      elementType: 'chapter',
      title: `Chapter ${ch.chapterNumber}: ${ch.title}`.trim(),
      originalText: `Chapter ${ch.chapterNumber}: ${ch.title}`.trim(),
      normalizedText: `Chapter ${ch.chapterNumber}: ${ch.title}`.trim(),
      language: finalMeta.language,
      script: finalMeta.script,
      pageStart: ch.pageStart,
      pageEnd: ch.pageEnd,
      chapterPath: ch.title,
      orderIndex: orderIndex++,
      extractionMethod: methodTag,
      isInferred: false
    });
    for (const sec of ch.sections || []) {
      elements.push({
        documentId: doc._id,
        scope: doc.scope,
        institutionId: doc.institutionId || null,
        ownerUserId: doc.ownerUserId,
        targetClassIds: doc.targetClassIds || [],
        hierarchyLevel: 'section',
        elementType: 'section',
        title: sec.sectionCode ? `${sec.sectionCode} ${sec.title}` : sec.title,
        originalText: sec.summary ? `${sec.title}: ${sec.summary}` : sec.title,
        normalizedText: sec.summary ? `${sec.title}: ${sec.summary}` : sec.title,
        language: finalMeta.language,
        script: finalMeta.script,
        pageStart: sec.pageStart,
        pageEnd: sec.pageEnd,
        chapterPath: ch.title,
        sectionPath: sec.title,
        orderIndex: orderIndex++,
        extractionMethod: methodTag,
        isInferred: false
      });
    }
  }
  for (const c of concepts) {
    elements.push({
      documentId: doc._id,
      scope: doc.scope,
      institutionId: doc.institutionId || null,
      ownerUserId: doc.ownerUserId,
      targetClassIds: doc.targetClassIds || [],
      hierarchyLevel: 'topic',
      elementType: 'concept',
      title: c.title,
      originalText: c.detailedExplanation || c.explanation || c.summary || c.title,
      normalizedText: c.explanation || c.summary || c.title,
      language: finalMeta.language,
      script: finalMeta.script,
      pageStart: c.pageStart,
      pageEnd: c.pageEnd,
      chapterPath: c.chapterTitle,
      sectionPath: c.parentSection,
      orderIndex: orderIndex++,
      extractionMethod: c.extractionMethod,
      aiConfidence: c.confidence,
      isInferred: false
    });
  }

  return {
    templateDraft: {
      metadata: finalMeta,
      chapters,
      subtopics,
      learningObjectives,
      concepts,
      formulas: enrichedFormulas,
      workedExamples: enrichedExamples,
      experimentsAndActivities: activities,
      comparisons,
      visualAssets,
      assessments: enrichedAssessments,
      prerequisites
    },
    educationalRelationships,
    elements,
    budget,
    llmStats: {
      usedLlm: budget.calls.some((c) => c.status === 'completed'),
      llmModel: budget.model,
      callsMadeSoFar: budget.callsMade
    }
  };
}

module.exports = {
  AiCallBudgetManager,
  computeStableConceptId,
  computeStableSubtopicId,
  generateMasterTemplateData,
  inferMetadataDeterministically
};
