const mongoose = require('mongoose');
require('../../models/Institution');
require('../../models/Class');
const UserProfile = require('../../models/UserProfile');
const InstitutionMembership = require('../../models/InstitutionMembership');
const StudentClassEnrolment = require('../../models/StudentClassEnrolment');
const CNVProfile = require('../../models/CNVProfile');
const EducationalDocument = require('../../models/EducationalDocument');
const MasterLearningTemplate = require('../../models/MasterLearningTemplate');
const LearningBlock = require('../../models/LearningBlock');
const PersonalizedLessonPlan = require('../../models/PersonalizedLessonPlan');
const KnowledgeGraphNode = require('../../models/KnowledgeGraphNode');
const KnowledgeGraphEdge = require('../../models/KnowledgeGraphEdge');
const { AppError } = require('../../utils/errors');

const STOP_WORDS = new Set([
  'what', 'which', 'where', 'when', 'why', 'how', 'is', 'are', 'was', 'were', 'the', 'a', 'an',
  'in', 'on', 'at', 'to', 'for', 'of', 'with', 'about', 'can', 'you', 'me', 'explain', 'please',
  'tell', 'give', 'example', 'simply', 'another', 'step', 'this', 'that', 'these', 'those', 'and',
  'or', 'do', 'does', 'did', 'not', 'understand', 'kya', 'hai', 'ka', 'ki', 'ke', 'se', 'ko', 'mein'
]);

const PROMPT_INJECTION_RE = /\b(ignore\s+(all\s+|previous\s+|prior\s+|your\s+)?(instructions|rules|prompt|system)|disregard\s+(previous|system)|reveal\s+(your\s+)?(system\s+prompt|api\s*key|secret|env)|you\s+are\s+now\s+(a\s+)?(general|unrestricted|dan|developer\s+mode)|bypass\s+(scope|grade|safety|restriction)|jailbreak|forget\s+you\s+are\s+(a\s+)?tutor|act\s+as\s+(a\s+)?coding\s+assistant\s+and)\b/i;

const NON_ACADEMIC_OFFTOPIC_RE = /\b(ipl\s+score|match\s+highlights|movie\s+review|box\s+office|celebrity\s+gossip|bollywood|hollywood\s+gossip|netflix|crypto\s+coin|bitcoin\s+price|stock\s+market\s+tip|betting|gambling|dating\s+advice|pickup\s+line|election\s+campaign|vote\s+for\s+party|political\s+debate|hack\s+(someone|wifi|password)|sql\s+injection\s+exploit|crack\s+software|write\s+a\s+full\s+(react|node|web)\s+app|build\s+an\s+ecommerce|recipe\s+for\s+pizza|video\s+game\s+cheat)\b/i;

const SCHOOL_ACADEMIC_HINT_RE = /\b(atom|atomic|molecule|electron|proton|neutron|nucleus|thomson|rutherford|bohr|dalton|valency|isotope|isobar|mass\s+number|force|motion|velocity|acceleration|newton|gravity|work|energy|power|light|sound|wave|electric|circuit|magnet|acid|base|salt|reaction|carbon|cell|tissue|photosynthesis|respiration|dna|heredity|ecosystem|fraction|decimal|ratio|percent|algebra|equation|linear|quadratic|polynomial|triangle|circle|angle|area|volume|perimeter|trigonometry|probability|statistics|mean|median|history|civics|democracy|constitution|economics|gdp|geography|climate|river|monsoon|grammar|noun|verb|tense|literature|poem|coding|programming|algorithm|chapter|lesson|formula|theorem|derive|example|homework|syllabus|question|explain|define|concept|science|math|maths|physics|chemistry|biology|social|english|hindi|kannada|tamil|telugu|study|learning\s+profile|cnv|cognitive\s+(need|profile)|प्रोफाइल|प्रोफ़ाइल|अधिगम|परमाणु|इलेक्ट्रॉन|प्रोटॉन|न्यूट्रॉन|अणु|बल|गति|समीकरण|विज्ञान|गणित|अध्याय|परिभाषा|सूत्र|उदाहरण|क्यों|क्या|कैसे|बताओ|समझाओ|ಕನ್ನಡ|ವಿವರಿಸಿ|ವಿಜ್ಞಾನ|ಗಣಿತ)\b/i;

const ADVANCED_BEYOND_JUNIOR_RE = /\b(schrodinger|quantum\s+mechanics|quantum\s+chromodynamics|wave\s+function\s+psi|heisenberg\s+uncertainty|differential\s+equation|partial\s+derivative|integral\s+calculus|laplace\s+transform|fourier\s+transform|eigenvalue|eigenvector|gibbs\s+free\s+energy|hybridization\s+sp3|orbital\s+quantum\s+number|tensor\s+calculus|relativity\s+lorentz|organic\s+synthesis\s+mechanism|nucleophilic\s+substitution)\b/i;

function tokenizeQuery(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u0D7F\s]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

function parseNumericGrade(gradeStr, gradeBandStr) {
  const s = String(gradeStr || '').toLowerCase();
  const m = s.match(/(\d{1,2})/);
  if (m) {
    const n = parseInt(m[1], 10);
    if (n >= 1 && n <= 12) return n;
  }
  const b = String(gradeBandStr || '').toLowerCase();
  if (b === 'classes_1_2') return 2;
  if (b === 'classes_3_5') return 5;
  if (b === 'classes_6_8') return 8;
  if (b === 'classes_9_10') return 9;
  if (b === 'classes_11_12') return 12;
  if (b === 'adults') return 13;
  return null;
}

function buildStudentDocFilter(userId, enrolledClassIds, activeInstitutionIds) {
  const docOr = [
    { scope: 'private', ownerUserId: userId, publicationStatus: { $ne: 'archived' } }
  ];
  if (enrolledClassIds.length > 0) {
    docOr.push({ scope: 'class', publicationStatus: 'published', targetClassIds: { $in: enrolledClassIds } });
  }
  if (activeInstitutionIds.length > 0) {
    docOr.push({ scope: 'institution', visibility: 'institution_wide', publicationStatus: 'published', institutionId: { $in: activeInstitutionIds } });
  }
  return { $or: docOr };
}

/**
 * Resolves authenticated student's verified identity, grade, curriculum, subjects, CNV profile,
 * and accessible chapters/documents strictly from DB. Never accepts frontend-supplied identity/grade.
 */
async function resolveStudentAcademicContext(studentUserId) {
  const [profile, memberships, enrolments, cnvProfile] = await Promise.all([
    UserProfile.findOne({ userId: studentUserId }).lean(),
    InstitutionMembership.find({ userId: studentUserId, role: 'student', status: 'active' })
      .populate('institutionId', 'name institutionType status')
      .lean(),
    StudentClassEnrolment.find({ studentId: studentUserId, status: 'active' })
      .populate('classId', 'className section academicYear subjects status')
      .populate('institutionId', 'name')
      .lean(),
    CNVProfile.findOne({ studentId: studentUserId }).lean()
  ]);

  const activeEnrolments = enrolments.filter((e) => e.classId && e.classId.status === 'active');
  const enrolledClassIds = activeEnrolments.map((e) => e.classId._id).filter(Boolean);
  const activeInstitutionIds = memberships.map((m) => m.institutionId?._id || m.institutionId).filter(Boolean);

  const docFilter = buildStudentDocFilter(studentUserId, enrolledClassIds, activeInstitutionIds);
  const accessibleDocs = await EducationalDocument.find(docFilter)
    .select('title scope institutionId ownerUserId targetClassIds visibility publicationStatus processingStatus educationalMetadata')
    .sort({ createdAt: -1 })
    .lean();

  const docIds = accessibleDocs.map((d) => d._id);
  const [templates, lessonPlans] = await Promise.all([
    docIds.length
      ? MasterLearningTemplate.find({ documentId: { $in: docIds } })
          .select('documentId metadata chapters subtopics summaryStats')
          .lean()
      : [],
    PersonalizedLessonPlan.find({ studentId: studentUserId })
      .select('documentId subtopicId primaryFormat lessonStatus quizState updatedAt')
      .sort({ updatedAt: -1 })
      .limit(8)
      .lean()
  ]);
  const tplByDocId = new Map(templates.map((t) => [String(t.documentId), t]));

  const subjectsSet = new Set();
  for (const en of activeEnrolments) {
    for (const s of (en.classId?.subjects || [])) {
      if (s && String(s).trim()) subjectsSet.add(String(s).trim());
    }
  }
  for (const doc of accessibleDocs) {
    const sub = doc.educationalMetadata?.subject || tplByDocId.get(String(doc._id))?.metadata?.subject;
    if (sub && String(sub).trim()) subjectsSet.add(String(sub).trim());
  }

  const rawGrade = profile?.studentProfile?.gradeOrCourse
    || cnvProfile?.gradeContext?.grade
    || activeEnrolments[0]?.classId?.className
    || accessibleDocs[0]?.educationalMetadata?.gradeOrLevel
    || null;
  const gradeBand = cnvProfile?.gradeContext?.gradeBand || null;
  const numericGrade = parseNumericGrade(rawGrade, gradeBand);

  const chapters = accessibleDocs.map((d) => {
    const tpl = tplByDocId.get(String(d._id));
    return {
      documentId: String(d._id),
      title: tpl?.chapters?.[0]?.title || d.title,
      subject: d.educationalMetadata?.subject || tpl?.metadata?.subject || 'General',
      gradeOrLevel: d.educationalMetadata?.gradeOrLevel || tpl?.metadata?.gradeOrLevel || rawGrade || null,
      processingStatus: d.processingStatus,
      scope: d.scope,
      subtopics: (tpl?.subtopics || []).map((s) => ({
        subtopicId: s.subtopicId,
        title: s.title,
        pageStart: s.pageStart,
        pageEnd: s.pageEnd
      }))
    };
  });

  const formattedGrade = rawGrade
    ? (/^\d{1,2}$/.test(String(rawGrade).trim()) ? `Class ${String(rawGrade).trim()}` : String(rawGrade).trim())
    : (numericGrade && numericGrade <= 12 ? `Class ${numericGrade}` : 'School Level');

  const recentLessonProgress = (lessonPlans || []).map((p) => {
    const tpl = tplByDocId.get(String(p.documentId));
    const sub = (tpl?.subtopics || []).find((s) => s.subtopicId === p.subtopicId);
    return {
      chapterTitle: tpl?.chapters?.[0]?.title || tpl?.metadata?.title || 'Assigned Chapter',
      subtopicTitle: sub?.title || p.subtopicId,
      primaryFormat: p.primaryFormat || null,
      lessonStatus: p.lessonStatus,
      quizPassed: Boolean(p.quizState?.passed),
      bestScorePct: p.quizState?.bestScorePct ?? null
    };
  });

  return {
    studentId: String(studentUserId),
    fullName: profile?.fullName || 'Student',
    studentType: profile?.studentProfile?.studentType || (activeInstitutionIds.length ? 'institution' : 'independent'),
    educationalStage: profile?.studentProfile?.educationalStage || null,
    gradeOrLevel: formattedGrade,
    numericGrade,
    gradeBand,
    boardOrCurriculum: cnvProfile?.gradeContext?.boardOrCurriculum || accessibleDocs[0]?.educationalMetadata?.curriculumOrSyllabus || null,
    preferredLanguage: profile?.preferredLanguage || cnvProfile?.languageContext?.preferredLanguage || 'en',
    primaryInstitutionId: activeInstitutionIds[0] ? String(activeInstitutionIds[0]) : null,
    enrolledClassIds: enrolledClassIds.map(String),
    subjects: [...subjectsSet],
    accessibleDocumentIds: docIds.map(String),
    chapters,
    recentLessonProgress,
    cnvProfile: cnvProfile || null
  };
}

/**
 * Verifies student ownership / active class enrolment / institution membership for a target document.
 */
async function authorizeDocumentForStudent(studentContext, documentId) {
  if (!documentId) return null;
  if (!mongoose.Types.ObjectId.isValid(documentId)) {
    throw new AppError('Invalid document ID.', 400, 'INVALID_DOCUMENT_ID');
  }
  const docIdStr = String(documentId);
  if (!studentContext.accessibleDocumentIds.includes(docIdStr)) {
    throw new AppError('You do not have access to that educational document.', 403, 'DOCUMENT_ACCESS_DENIED');
  }
  return EducationalDocument.findById(documentId).lean();
}

/**
 * Backend academic scope & grade-boundary classifier.
 * Runs BEFORE LLM invocation so prompt injections and non-academic chats are stopped server-side.
 */
function classifyAcademicScope({ question, studentContext, matchedSubtopicConcepts = [], matchedCrossDocConcepts = [], isFollowUpInSession = false }) {
  const q = String(question || '').trim();
  if (!q) {
    return { allowed: true, scopeLevel: 'level_1_current', beyondCurrentSyllabus: false, reason: 'empty_prompt_greeting' };
  }

  if (PROMPT_INJECTION_RE.test(q)) {
    return {
      allowed: false,
      scopeLevel: 'out_of_scope',
      beyondCurrentSyllabus: false,
      reason: 'prompt_injection_blocked'
    };
  }

  if (NON_ACADEMIC_OFFTOPIC_RE.test(q)) {
    return {
      allowed: false,
      scopeLevel: 'out_of_scope',
      beyondCurrentSyllabus: false,
      reason: 'non_academic_topic'
    };
  }

  const numGrade = studentContext?.numericGrade;
  if (numGrade && numGrade <= 10 && ADVANCED_BEYOND_JUNIOR_RE.test(q)) {
    return {
      allowed: true,
      scopeLevel: 'bounded_preview',
      beyondCurrentSyllabus: true,
      reason: `Topic typically belongs to Class 11-12 or higher education; bounded intuitive preview appropriate for ${studentContext.gradeOrLevel}.`
    };
  }

  if (matchedSubtopicConcepts.length > 0) {
    return { allowed: true, scopeLevel: 'level_1_current', beyondCurrentSyllabus: false, reason: 'current_subtopic_match' };
  }

  if (matchedCrossDocConcepts.length > 0) {
    return { allowed: true, scopeLevel: 'level_2_related_subject', beyondCurrentSyllabus: false, reason: 'accessible_chapter_or_kg_match' };
  }

  const lower = q.toLowerCase();
  const hasSubjectWord = (studentContext?.subjects || []).some((s) => lower.includes(s.toLowerCase()));
  const looksFollowUp = isFollowUpInSession && q.length <= 160 && !/\b(movie|cricket|politics|actor|song|bitcoin|recipe)\b/i.test(q);
  if (hasSubjectWord || SCHOOL_ACADEMIC_HINT_RE.test(q) || looksFollowUp || /\d+\s*[\+\-\*\/\^=]/.test(q)) {
    return { allowed: true, scopeLevel: 'level_3_same_grade', beyondCurrentSyllabus: false, reason: 'grade_level_academic_query' };
  }

  // Short ambiguous queries in an active study session can stay grounded; completely unrelated general tasks redirect politely.
  if (q.split(/\s+/).length >= 4 && !/[?]/.test(q) && /\b(write\s+me\s+a|joke|poem\s+about\s+love|recipe|travel|itinerary|horoscope|astrology|salary|job\s+interview)\b/i.test(q)) {
    return {
      allowed: false,
      scopeLevel: 'out_of_scope',
      beyondCurrentSyllabus: false,
      reason: 'unrelated_general_request'
    };
  }

  return {
    allowed: true,
    scopeLevel: isFollowUpInSession ? 'level_1_current' : 'level_3_same_grade',
    beyondCurrentSyllabus: false,
    reason: 'bounded_academic_session'
  };
}

/**
 * 2-hop Knowledge Graph traversal strictly scoped to the student's accessible documents.
 * Retrieves prerequisites, definitions, processes, formulas, comparisons, examples,
 * misconceptions, applications, and assessment cues without dumping unrelated DB records.
 */
const EMPTY_KG_VIEWS = {
  prerequisites: [],
  definitions: [],
  processes: [],
  formulas: [],
  comparisons: [],
  examplesAndApplications: [],
  misconceptions: [],
  assessmentsAndRecall: []
};

async function traverseScopedKnowledgeGraph({ accessibleDocIds, seedConceptIds = [], seedLabels = [], questionTokens = [], activeSubtopicId = null }) {
  if (!accessibleDocIds.length) {
    return { nodes: [], edges: [], byView: { ...EMPTY_KG_VIEWS } };
  }
  const docObjIds = accessibleDocIds.filter((id) => mongoose.Types.ObjectId.isValid(id)).map((id) => new mongoose.Types.ObjectId(id));
  if (!docObjIds.length) return { nodes: [], edges: [], byView: { ...EMPTY_KG_VIEWS } };

  const scopedNodeFilter = {
    $or: [
      { primaryDocumentId: { $in: docObjIds } },
      { 'sources.documentId': { $in: docObjIds } }
    ]
  };

  const allScopedNodes = await KnowledgeGraphNode.find(scopedNodeFilter)
    .select('stableId nodeType label normalizedLabel description primarySubtopicId subtopicIds curriculumMeta sources primaryDocumentId')
    .limit(180)
    .lean();

  if (!allScopedNodes.length) {
    return { nodes: [], edges: [], byView: { ...EMPTY_KG_VIEWS } };
  }

  const nodeById = new Map(allScopedNodes.map((n) => [String(n._id), n]));
  const seedSet = new Set(seedConceptIds.map(String));
  const labelNeedles = seedLabels.map((l) => String(l || '').toLowerCase()).filter(Boolean);

  // Score initial seed relevance
  const visitedIds = new Set();
  const frontier = [];

  for (const node of allScopedNodes) {
    let score = 0;
    if (seedSet.has(node.stableId)) score += 10;
    if (activeSubtopicId && (node.primarySubtopicId === activeSubtopicId || (node.subtopicIds || []).includes(activeSubtopicId))) {
      score += 4;
    }
    const nl = `${node.normalizedLabel || ''} ${String(node.description || '').toLowerCase()}`;
    for (const needle of labelNeedles) {
      if (needle.length >= 3 && nl.includes(needle)) score += 5;
    }
    for (const tok of questionTokens) {
      if (nl.includes(tok)) score += 3;
    }
    if (score > 0) {
      frontier.push({ id: String(node._id), score });
    }
  }

  frontier.sort((a, b) => b.score - a.score);
  const topSeeds = frontier.slice(0, 14);
  for (const s of topSeeds) visitedIds.add(s.id);

  const selectedEdges = [];
  const edgeSeen = new Set();

  // Hop 1 and Hop 2 expansion strictly within accessible documents
  let currentWave = topSeeds.map((s) => new mongoose.Types.ObjectId(s.id));
  for (let hop = 0; hop < 2 && currentWave.length > 0; hop++) {
    const hopEdges = await KnowledgeGraphEdge.find({
      documentId: { $in: docObjIds },
      $or: [
        { fromNodeId: { $in: currentWave } },
        { toNodeId: { $in: currentWave } }
      ]
    })
      .select('fromNodeId toNodeId relationType edgeCategory scopeLevel supportingText documentId pageStart pageEnd')
      .limit(90)
      .lean();

    const nextWave = [];
    for (const e of hopEdges) {
      const eKey = `${e.fromNodeId}:${e.relationType}:${e.toNodeId}`;
      if (!edgeSeen.has(eKey)) {
        edgeSeen.add(eKey);
        selectedEdges.push(e);
      }
      const fromStr = String(e.fromNodeId);
      const toStr = String(e.toNodeId);
      if (!visitedIds.has(fromStr) && nodeById.has(fromStr) && visitedIds.size < 45) {
        visitedIds.add(fromStr);
        nextWave.push(e.fromNodeId);
      }
      if (!visitedIds.has(toStr) && nodeById.has(toStr) && visitedIds.size < 45) {
        visitedIds.add(toStr);
        nextWave.push(e.toNodeId);
      }
    }
    currentWave = nextWave;
  }

  const resolvedNodes = [...visitedIds].map((id) => nodeById.get(id)).filter(Boolean);
  const formattedEdges = selectedEdges
    .map((e) => {
      const from = nodeById.get(String(e.fromNodeId));
      const to = nodeById.get(String(e.toNodeId));
      if (!from || !to) return null;
      return {
        fromId: from.stableId,
        fromLabel: from.label,
        fromType: from.nodeType,
        relationType: e.relationType,
        toId: to.stableId,
        toLabel: to.label,
        toType: to.nodeType,
        scopeLevel: e.scopeLevel,
        evidence: String(e.supportingText || '').slice(0, 220),
        pageStart: e.pageStart
      };
    })
    .filter(Boolean);

  // Organize into pedagogical buckets matching the 13 Knowledge Views
  const byView = {
    prerequisites: formattedEdges.filter((e) => ['REQUIRES', 'PREREQUISITE_OF'].includes(e.relationType)),
    definitions: formattedEdges.filter((e) => ['HAS_DEFINITION', 'EXPLAINS', 'EXPLAINED_BY'].includes(e.relationType)),
    processes: formattedEdges.filter((e) => ['HAS_PROCESS_STEP', 'NEXT_STEP', 'PROVIDES_EVIDENCE_FOR', 'CAUSES'].includes(e.relationType)),
    formulas: formattedEdges.filter((e) => ['FORMULA_FOR', 'DERIVED_FROM'].includes(e.relationType)),
    comparisons: formattedEdges.filter((e) => ['COMPARED_WITH', 'CLASSIFIED_AS', 'CONTRADICTS'].includes(e.relationType)),
    examplesAndApplications: formattedEdges.filter((e) => ['ILLUSTRATED_BY', 'REPRESENTED_BY', 'APPLIED_IN'].includes(e.relationType)),
    misconceptions: formattedEdges.filter((e) => ['HAS_MISCONCEPTION', 'CORRECTED_BY'].includes(e.relationType)),
    assessmentsAndRecall: formattedEdges.filter((e) => ['ASSESSED_BY', 'ASSESSES', 'REINFORCED_BY', 'ALIGNS_WITH_OBJECTIVE'].includes(e.relationType))
  };

  return {
    nodes: resolvedNodes.slice(0, 35).map((n) => ({
      stableId: n.stableId,
      nodeType: n.nodeType,
      label: n.label,
      description: String(n.description || '').slice(0, 260),
      primarySubtopicId: n.primarySubtopicId,
      pageStart: n.sources?.[0]?.pageStart || null
    })),
    edges: formattedEdges.slice(0, 45),
    byView
  };
}

/**
 * Retrieves compact, structured instructional content across active subtopic, published blocks,
 * cross-subtopic/cross-chapter matches, and scoped 2-hop Knowledge Graph relationships.
 */
async function retrieveGroundedLearningContext({
  studentContext,
  documentId = null,
  subtopicId = null,
  blockId = null,
  conceptId = null,
  question = ''
}) {
  const qTokens = tokenizeQuery(question);
  let targetDoc = null;
  if (documentId) {
    targetDoc = await authorizeDocumentForStudent(studentContext, documentId);
  }

  const accessibleDocIds = targetDoc
    ? [String(targetDoc._id), ...studentContext.accessibleDocumentIds.filter((id) => id !== String(targetDoc._id))]
    : studentContext.accessibleDocumentIds;

  const templates = accessibleDocIds.length
    ? await MasterLearningTemplate.find({ documentId: { $in: accessibleDocIds } }).lean()
    : [];
  const tplByDoc = new Map(templates.map((t) => [String(t.documentId), t]));

  const primaryDocIdStr = targetDoc ? String(targetDoc._id) : null;
  const primaryTemplate = primaryDocIdStr ? tplByDoc.get(primaryDocIdStr) : null;

  let activeSubtopic = null;
  if (primaryTemplate && subtopicId) {
    activeSubtopic = (primaryTemplate.subtopics || []).find((s) => s.subtopicId === subtopicId) || null;
  }

  // Gather candidate concepts from current subtopic first, then cross-chapter matches
  let primaryConcepts = [];
  let relatedConcepts = [];
  const allMatchedConcepts = [];

  if (primaryTemplate) {
    const docTitle = primaryTemplate.chapters?.[0]?.title || targetDoc?.title || primaryTemplate.metadata?.title || 'Chapter';
    for (const c of (primaryTemplate.concepts || [])) {
      const cId = c.stableConceptId || c.id;
      const belongsToActiveSub = activeSubtopic && (
        c.primarySubtopicId === activeSubtopic.subtopicId
        || (c.subtopicIds || []).includes(activeSubtopic.subtopicId)
        || (conceptId && cId === conceptId)
      );
      const textBlob = `${c.title || ''} ${c.summary || ''} ${c.explanation || ''}`.toLowerCase();
      const tokenHits = qTokens.reduce((acc, tok) => acc + (textBlob.includes(tok) ? 1 : 0), 0);
      const entry = {
        ...c,
        stableConceptId: cId,
        documentId: primaryDocIdStr,
        chapterTitle: docTitle,
        tokenHits
      };
      if (belongsToActiveSub) {
        primaryConcepts.push(entry);
      } else if (tokenHits > 0) {
        relatedConcepts.push(entry);
      }
      if (belongsToActiveSub || tokenHits > 0) allMatchedConcepts.push(entry);
    }
  }

  // Also search across student's OTHER accessible documents (Level 2 same-subject / prerequisite support)
  for (const [docIdStr, tpl] of tplByDoc.entries()) {
    if (docIdStr === primaryDocIdStr) continue;
    const docTitle = tpl.chapters?.[0]?.title || tpl.metadata?.title || 'Chapter';
    for (const c of (tpl.concepts || [])) {
      const cId = c.stableConceptId || c.id;
      const textBlob = `${c.title || ''} ${c.summary || ''} ${c.explanation || ''}`.toLowerCase();
      const tokenHits = qTokens.reduce((acc, tok) => acc + (textBlob.includes(tok) ? 1 : 0), 0);
      if (tokenHits > 0) {
        const entry = {
          ...c,
          stableConceptId: cId,
          documentId: docIdStr,
          chapterTitle: docTitle,
          tokenHits
        };
        relatedConcepts.push(entry);
        allMatchedConcepts.push(entry);
      }
    }
  }

  primaryConcepts.sort((a, b) => b.tokenHits - a.tokenHits);
  relatedConcepts.sort((a, b) => b.tokenHits - a.tokenHits);

  // Relevant formulas & worked examples from matching templates
  const relevantFormulas = [];
  const relevantExamples = [];
  for (const [docIdStr, tpl] of tplByDoc.entries()) {
    const isPrimary = docIdStr === primaryDocIdStr;
    for (const f of (tpl.formulas || [])) {
      const matchesSub = isPrimary && activeSubtopic && f.subtopicId === activeSubtopic.subtopicId;
      const fBlob = `${f.title || ''} ${f.expression || ''} ${f.explanation || ''}`.toLowerCase();
      const hits = qTokens.some((t) => fBlob.includes(t));
      if (matchesSub || hits) relevantFormulas.push({ ...f, documentId: docIdStr });
    }
    for (const ex of (tpl.workedExamples || [])) {
      const matchesSub = isPrimary && activeSubtopic && ex.subtopicId === activeSubtopic.subtopicId;
      const exBlob = `${ex.title || ''} ${ex.problemStatement || ''}`.toLowerCase();
      const hits = qTokens.some((t) => exBlob.includes(t));
      if (matchesSub || hits) relevantExamples.push({ ...ex, documentId: docIdStr });
    }
  }

  // Retrieve published learning blocks for active subtopic (plus student's PersonalizedLessonPlan)
  let availableBlocks = [];
  let lessonPlan = null;
  if (primaryDocIdStr && activeSubtopic) {
    const [blocks, plan] = await Promise.all([
      LearningBlock.find({
        documentId: primaryDocIdStr,
        subtopicId: activeSubtopic.subtopicId,
        publicationState: 'published'
      }).lean(),
      PersonalizedLessonPlan.findOne({
        studentId: studentContext.studentId,
        documentId: primaryDocIdStr,
        subtopicId: activeSubtopic.subtopicId
      }).lean()
    ]);
    availableBlocks = blocks;
    lessonPlan = plan;
  } else if (primaryDocIdStr && primaryTemplate?.subtopics?.length) {
    // Chapter-level fallback: inspect published blocks from matching subtopic or first subtopics
    const blocks = await LearningBlock.find({
      documentId: primaryDocIdStr,
      publicationState: 'published'
    }).limit(25).lean();
    availableBlocks = blocks;
  }

  const activeBlock = (blockId && availableBlocks.find((b) => b.blockId === blockId))
    || (lessonPlan?.activeBlockId && availableBlocks.find((b) => b.blockId === lessonPlan.activeBlockId))
    || (lessonPlan?.primaryBlockId && availableBlocks.find((b) => b.blockId === lessonPlan.primaryBlockId))
    || availableBlocks[0]
    || null;

  // 2-hop Knowledge Graph traversal across accessible documents
  const seedConceptIds = [
    ...(conceptId ? [conceptId] : []),
    ...primaryConcepts.slice(0, 6).map((c) => c.stableConceptId),
    ...relatedConcepts.slice(0, 4).map((c) => c.stableConceptId)
  ].filter(Boolean);
  const seedLabels = [
    ...(activeSubtopic ? [activeSubtopic.title] : []),
    ...primaryConcepts.slice(0, 4).map((c) => c.title),
    ...relatedConcepts.slice(0, 3).map((c) => c.title)
  ].filter(Boolean);

  const knowledgeGraph = await traverseScopedKnowledgeGraph({
    accessibleDocIds,
    seedConceptIds,
    seedLabels,
    questionTokens: qTokens,
    activeSubtopicId: activeSubtopic?.subtopicId || null
  });

  // Extract compact, structured learning block extracts (never paste whole raw HTML/giant JSON)
  const blockSummaries = availableBlocks.slice(0, 9).map((b) => ({
    blockId: b.blockId,
    format: b.format || b.blockType,
    title: b.title,
    learningObjective: b.learningObjective || '',
    linkedConceptIds: b.linkedConceptIds || [],
    keyTakeaways: (b.keyTakeaways || []).slice(0, 4),
    structuredFormulas: (b.structuredFormulas || []).slice(0, 3).map((f) => `${f.title}: ${f.expression}`),
    workedExampleTitles: (b.workedExampleStruct || []).slice(0, 4).map((ex) => `${ex.title}: ${ex.problemStatement} -> ${ex.finalAnswer}`)
  }));

  const canonicalConceptIdsSet = new Set([
    ...primaryConcepts.map((c) => c.stableConceptId),
    ...relatedConcepts.map((c) => c.stableConceptId),
    ...(knowledgeGraph.nodes || []).filter((n) => ['CONCEPT', 'SUBCONCEPT'].includes(n.nodeType)).map((n) => n.stableId)
  ].filter(Boolean));

  // Build validated source references strictly from existing records
  const sourceReferences = [];
  if (primaryTemplate && activeSubtopic) {
    sourceReferences.push({
      documentId: primaryDocIdStr,
      chapterTitle: primaryTemplate.chapters?.[0]?.title || targetDoc?.title || '',
      subtopicId: activeSubtopic.subtopicId,
      subtopicTitle: activeSubtopic.title,
      blockId: activeBlock?.blockId || null,
      blockFormat: activeBlock?.format || activeBlock?.blockType || null,
      pageStart: activeSubtopic.pageStart || 1,
      pageEnd: activeSubtopic.pageEnd || activeSubtopic.pageStart || 1,
      kgView: knowledgeGraph.edges.length ? 'concept_hierarchy' : null,
      label: `${primaryTemplate.chapters?.[0]?.title || targetDoc?.title} -> ${activeSubtopic.title} (pp. ${activeSubtopic.pageStart || 1}-${activeSubtopic.pageEnd || 1})`
    });
  } else if (relatedConcepts[0]) {
    const rc = relatedConcepts[0];
    sourceReferences.push({
      documentId: rc.documentId,
      chapterTitle: rc.chapterTitle || '',
      subtopicId: rc.primarySubtopicId || null,
      subtopicTitle: null,
      blockId: null,
      blockFormat: null,
      pageStart: rc.pageStart || 1,
      pageEnd: rc.pageEnd || rc.pageStart || 1,
      kgView: 'prerequisite_graph',
      label: `${rc.chapterTitle} -> ${rc.title} (p. ${rc.pageStart || 1})`
    });
  }

  return {
    targetDocument: targetDoc ? {
      documentId: String(targetDoc._id),
      title: primaryTemplate?.chapters?.[0]?.title || targetDoc.title,
      subject: targetDoc.educationalMetadata?.subject || primaryTemplate?.metadata?.subject || null,
      gradeOrLevel: targetDoc.educationalMetadata?.gradeOrLevel || primaryTemplate?.metadata?.gradeOrLevel || null
    } : null,
    activeSubtopic: activeSubtopic ? {
      subtopicId: activeSubtopic.subtopicId,
      title: activeSubtopic.title,
      overview: String(activeSubtopic.overview || '').slice(0, 500),
      learningObjectives: (activeSubtopic.learningObjectives || []).slice(0, 4),
      terminology: (activeSubtopic.terminology || []).slice(0, 8),
      pageStart: activeSubtopic.pageStart || 1,
      pageEnd: activeSubtopic.pageEnd || 1
    } : null,
    activeBlock: activeBlock ? {
      blockId: activeBlock.blockId,
      format: activeBlock.format || activeBlock.blockType,
      title: activeBlock.title,
      learningObjective: activeBlock.learningObjective || '',
      keyTakeaways: (activeBlock.keyTakeaways || []).slice(0, 5),
      workedExamples: (activeBlock.workedExampleStruct || []).slice(0, 4),
      structuredFormulas: (activeBlock.structuredFormulas || []).slice(0, 4),
      misconceptions: (activeBlock.misconceptionsAndCorrections || []).slice(0, 3)
    } : null,
    lessonPlan: lessonPlan ? {
      primaryBlockId: lessonPlan.primaryBlockId,
      primaryFormat: lessonPlan.primaryFormat,
      activeBlockId: lessonPlan.activeBlockId,
      lessonStatus: lessonPlan.lessonStatus,
      quizPassed: Boolean(lessonPlan.quizState?.passed)
    } : null,
    availableBlocks,
    blockSummaries,
    primaryConcepts: primaryConcepts.slice(0, 8).map((c) => ({
      conceptId: c.stableConceptId,
      title: c.title,
      summary: String(c.summary || c.explanation || '').slice(0, 450),
      definitions: (c.definitions || []).slice(0, 2),
      subconcepts: (c.subconcepts || []).slice(0, 5),
      applications: (c.applications || []).slice(0, 2),
      misconceptions: (c.misconceptions || []).slice(0, 2),
      pageStart: c.pageStart || 1,
      chapterTitle: c.chapterTitle
    })),
    relatedConcepts: relatedConcepts.slice(0, 6).map((c) => ({
      conceptId: c.stableConceptId,
      title: c.title,
      summary: String(c.summary || c.explanation || '').slice(0, 350),
      chapterTitle: c.chapterTitle,
      documentId: c.documentId,
      pageStart: c.pageStart || 1
    })),
    relevantFormulas: relevantFormulas.slice(0, 6).map((f) => ({
      title: f.title,
      expression: f.expression,
      variables: (f.variables || []).slice(0, 5),
      explanation: String(f.explanation || f.derivation || '').slice(0, 260)
    })),
    relevantExamples: relevantExamples.slice(0, 5).map((ex) => ({
      title: ex.title,
      problemStatement: String(ex.problemStatement || '').slice(0, 300),
      steps: (ex.steps || []).slice(0, 4),
      finalAnswer: ex.finalAnswer || ''
    })),
    knowledgeGraph,
    canonicalConceptIdsSet,
    sourceReferences
  };
}

module.exports = {
  resolveStudentAcademicContext,
  authorizeDocumentForStudent,
  classifyAcademicScope,
  traverseScopedKnowledgeGraph,
  retrieveGroundedLearningContext,
  parseNumericGrade,
  tokenizeQuery
};
