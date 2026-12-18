const NOISE_TITLES = new Set([
  'chapter', 'section', 'subsection', 'unit', 'topic', 'the', 'and', 'or',
  'exploration', 'grade', 'class', 'table', 'figure', 'fig', 'note', 'notes',
  'activity', 'example', 'question', 'questions', 'exercise', 'summary', 'atoms'
]);

function isNoiseTitle(title) {
  const clean = String(title || '').trim();
  if (clean.length < 3) return true;
  if (/^\d+$/.test(clean)) return true;
  if (/\|grade\s*\d+/i.test(clean)) return true;
  if (/^(chapter|unit|section)\s*\d*$/i.test(clean)) return true;
  if (NOISE_TITLES.has(clean.toLowerCase())) return true;
  // Reject partial mid-sentence fragments starting lowercase
  if (/^[a-z]/.test(clean) && clean.split(/\s+/).length <= 4) return true;
  return false;
}

function validateAndCleanMasterTemplate(draft, relationships = []) {
  const issues = [];
  let rejectedNoiseCount = 0;

  // 1. Validate Chapters & Sections
  const cleanChapters = (draft.chapters || []).filter((ch) => {
    if (!ch.title || isNoiseTitle(ch.title)) {
      rejectedNoiseCount++;
      issues.push({
        severity: 'warning',
        code: 'NOISE_CHAPTER_REJECTED',
        message: `Filtered invalid chapter heading "${ch.title || ''}".`,
        entityType: 'chapter',
        pageNumber: ch.pageStart
      });
      return false;
    }
    ch.sections = (ch.sections || []).filter((sec) => {
      if (!sec.title || isNoiseTitle(sec.title)) {
        rejectedNoiseCount++;
        return false;
      }
      return true;
    });
    return true;
  });

  if (cleanChapters.length === 0) {
    issues.push({
      severity: 'warning',
      code: 'MISSING_CHAPTER_HIERARCHY',
      message: 'No explicit chapter headings were detected; document structure needs educator review.',
      entityType: 'template'
    });
  }

  // 2. Deduplicate & Validate Concepts
  const conceptMap = new Map();
  for (const c of draft.concepts || []) {
    if (!c.title || isNoiseTitle(c.title)) {
      rejectedNoiseCount++;
      continue;
    }
    if (!c.summary && !c.explanation && (!c.definitions || c.definitions.length === 0)) {
      issues.push({
        severity: 'warning',
        code: 'EMPTY_CONCEPT_DESCRIPTION',
        message: `Concept "${c.title}" has no explanation or definition.`,
        entityType: 'concept',
        entityId: c.id,
        pageNumber: c.pageStart
      });
      c.confidence = Math.min(c.confidence || 0.7, 0.55);
    }

    const key = c.title.toLowerCase().replace(/[^a-z0-9\u0900-\u0D7F]+/g, ' ').trim();
    if (conceptMap.has(key)) {
      const existing = conceptMap.get(key);
      existing.pageStart = Math.min(existing.pageStart, c.pageStart);
      existing.pageEnd = Math.max(existing.pageEnd, c.pageEnd);
      if (c.explanation && !existing.explanation.includes(c.explanation)) {
        existing.explanation = `${existing.explanation}\n${c.explanation}`.trim();
      }
      existing.definitions = [...new Set([...(existing.definitions || []), ...(c.definitions || [])])];
      existing.subconcepts = [...new Set([...(existing.subconcepts || []), ...(c.subconcepts || [])])];
      existing.subtopicIds = [...new Set([...(existing.subtopicIds || []), ...(c.subtopicIds || [])])];
      if (c.detailedExplanation && (!existing.detailedExplanation || c.detailedExplanation.length > existing.detailedExplanation.length)) {
        existing.detailedExplanation = c.detailedExplanation;
      }
      existing.skills = [...new Set([...(existing.skills || []), ...(c.skills || [])])];
      existing.misconceptions = [...new Set([...(existing.misconceptions || []), ...(c.misconceptions || [])])];
      existing.processSteps = [...new Set([...(existing.processSteps || []), ...(c.processSteps || [])])];
      existing.applications = [...new Set([...(existing.applications || []), ...(c.applications || [])])];
      existing.misconceptionCorrections = [...(existing.misconceptionCorrections || []), ...(c.misconceptionCorrections || [])];
      existing.causeEffects = [...(existing.causeEffects || []), ...(c.causeEffects || [])];
      existing.revisionPrompts = [...(existing.revisionPrompts || []), ...(c.revisionPrompts || [])];
    } else {
      conceptMap.set(key, { ...c });
    }
  }
  const cleanConcepts = [...conceptMap.values()];

  // 3. Validate Formulas (must contain math/symbol notation or explicit expression, not long prose)
  const cleanFormulas = (draft.formulas || []).filter((f) => {
    const expr = (f.expression || '').trim();
    if (!expr || expr.length > 180) {
      rejectedNoiseCount++;
      return false;
    }
    const wordCount = expr.split(/\s+/).length;
    const hasMath = /[=+\-*/×÷^∑√→⇌]|\d/.test(expr);
    if (!hasMath || (wordCount > 18 && !expr.includes('='))) {
      rejectedNoiseCount++;
      return false;
    }
    return true;
  });

  // 4. Validate Assessments / Questions (reject tiny incomplete line fragments)
  const seenQuestions = new Set();
  const cleanAssessments = (draft.assessments || []).filter((q) => {
    const qt = (q.questionText || '').trim();
    if (qt.length < 15 || isNoiseTitle(qt)) {
      rejectedNoiseCount++;
      return false;
    }
    const k = qt.toLowerCase();
    if (seenQuestions.has(k)) return false;
    seenQuestions.add(k);
    return true;
  });

  // 5. Validate Prerequisites & Educational Relationships (prevent self-loops & missing evidence)
  const seenPrereqs = new Set();
  const cleanPrerequisites = (draft.prerequisites || []).filter((p) => {
    if (!p.fromConcept || !p.toConcept) return false;
    if (isNoiseTitle(p.fromConcept) || isNoiseTitle(p.toConcept)) {
      rejectedNoiseCount++;
      return false;
    }
    if (p.fromConcept.toLowerCase() === p.toConcept.toLowerCase()) return false;
    if (!p.evidence || p.evidence.length < 8) {
      issues.push({
        severity: 'warning',
        code: 'PREREQUISITE_MISSING_EVIDENCE',
        message: `Prerequisite ${p.fromConcept} -> ${p.toConcept} lacks textual evidence.`,
        entityType: 'prerequisite',
        pageNumber: p.pageNumber
      });
      return false;
    }
    const k = `${p.fromConcept.toLowerCase()}->${p.toConcept.toLowerCase()}`;
    if (seenPrereqs.has(k)) return false;
    seenPrereqs.add(k);
    return true;
  });

  const cleanRelationships = (relationships || []).filter((r) => {
    if (!r.fromConcept || !r.toConcept || !r.relationType) return false;
    if (isNoiseTitle(r.fromConcept) || isNoiseTitle(r.toConcept)) return false;
    if (r.fromConcept.toLowerCase() === r.toConcept.toLowerCase()) return false;
    if (!r.evidence || r.evidence.length < 6) return false;
    return true;
  });

  // 6. Validate Visual Assets (diagrams + tables)
  const cleanVisuals = (draft.visualAssets || []).filter((v) => {
    if (v.assetType === 'table' && (!v.tableData || (v.tableData.rows || []).length === 0)) {
      issues.push({
        severity: 'warning',
        code: 'EMPTY_TABLE_ASSET',
        message: `Table "${v.caption}" has no extracted rows.`,
        entityType: 'table',
        pageNumber: v.pageNumber
      });
      return false;
    }
    return true;
  });

  const lowConfidenceCount =
    cleanConcepts.filter((c) => (c.confidence || 1) < 0.7).length +
    cleanPrerequisites.filter((p) => (p.confidence || 1) < 0.7).length;

  if (!draft.metadata?.subject || !draft.metadata?.gradeOrLevel) {
    issues.push({
      severity: 'warning',
      code: 'METADATA_INCOMPLETE',
      message: 'Subject or grade level is not confirmed and requires educator review.',
      entityType: 'metadata'
    });
  }

  let qualityScore = 100;
  if (cleanChapters.length === 0) qualityScore -= 20;
  if (cleanConcepts.length === 0) qualityScore -= 30;
  qualityScore -= Math.min(25, issues.length * 4);
  qualityScore = Math.max(0, qualityScore);

  const status = (cleanConcepts.length === 0 && cleanChapters.length === 0)
    ? 'failed'
    : (issues.some((i) => i.severity === 'error') || qualityScore < 70 ? 'needs_review' : 'validated');

  const cleanSubtopics = (draft.subtopics || []).filter((st) => st?.title && !isNoiseTitle(st.title));

  return {
    cleanedTemplate: {
      ...draft,
      chapters: cleanChapters,
      subtopics: cleanSubtopics,
      concepts: cleanConcepts,
      formulas: cleanFormulas,
      assessments: cleanAssessments,
      visualAssets: cleanVisuals,
      prerequisites: cleanPrerequisites,
      validationReport: {
        status,
        qualityScore,
        issues,
        stats: {
          chapterCount: cleanChapters.length,
          sectionCount: cleanChapters.reduce((s, c) => s + (c.sections || []).length, 0),
          conceptCount: cleanConcepts.length,
          diagramCount: cleanVisuals.filter((v) => v.assetType === 'diagram').length,
          tableCount: cleanVisuals.filter((v) => v.assetType === 'table').length,
          formulaCount: cleanFormulas.length,
          questionCount: cleanAssessments.length,
          activityCount: (draft.experimentsAndActivities || []).length,
          prerequisiteCount: cleanPrerequisites.length,
          lowConfidenceCount,
          rejectedNoiseCount
        }
      }
    },
    cleanRelationships
  };
}

module.exports = {
  validateAndCleanMasterTemplate,
  isNoiseTitle
};
