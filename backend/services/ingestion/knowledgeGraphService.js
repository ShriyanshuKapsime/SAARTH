const crypto = require('crypto');
const KnowledgeGraphNode = require('../../models/KnowledgeGraphNode');
const KnowledgeGraphEdge = require('../../models/KnowledgeGraphEdge');
const { HIERARCHY_RELATIONS } = require('../../models/KnowledgeGraphEdge');

function normalizeKey(nodeType, label) {
  return `${nodeType}:${String(label || '').toLowerCase().replace(/[^a-z0-9\u0900-\u0D7F]+/g, '_').replace(/^_|_$/g, '').slice(0, 80)}`;
}

function deterministicStableId(nodeType, doc, nodeKey, explicitStableId = null) {
  if (explicitStableId && ['CONCEPT', 'SUBTOPIC'].includes(nodeType)) return explicitStableId;
  const scopeSeed = doc.scope === 'private'
    ? `private:${doc.ownerUserId}`
    : `${doc.scope}:${doc.institutionId || doc.ownerUserId}`;
  const hash = crypto.createHash('sha1').update(`${scopeSeed}:${nodeKey}`).digest('hex').slice(0, 10);
  return `${nodeType.toLowerCase()}_${hash}`;
}

async function upsertScopedNode({
  doc,
  nodeType,
  label,
  description = '',
  parentStableId = null,
  primarySubtopicId = null,
  subtopicIds = [],
  templateEntityId = null,
  explicitStableId = null,
  curriculumMeta = null,
  pageStart = 1,
  pageEnd = 1,
  boundingBox = {},
  supportingText,
  extractionMethod = 'native_pdf',
  confidence = 0.8,
  isInferred = false
}) {
  const cleanLabel = String(label || '').trim().slice(0, 220);
  if (!cleanLabel) return null;

  const normalizedLabel = cleanLabel.toLowerCase();
  const nodeKey = normalizeKey(nodeType, cleanLabel);

  const scopeFilter = doc.scope === 'private'
    ? { nodeKey, scope: 'private', ownerUserId: doc.ownerUserId }
    : { nodeKey, scope: doc.scope, institutionId: doc.institutionId };

  const sourceEntry = {
    documentId: doc._id,
    templateEntityId,
    pageStart,
    pageEnd,
    boundingBox,
    supportingText: String(supportingText || cleanLabel).slice(0, 450),
    extractionMethod,
    confidence,
    isInferred
  };

  const mergedSubIds = [...new Set([
    ...(primarySubtopicId ? [primarySubtopicId] : []),
    ...(subtopicIds || []).filter(Boolean)
  ])];

  let existing = await KnowledgeGraphNode.findOne(scopeFilter);
  if (existing) {
    const alreadyLinked = existing.sources.some(
      (s) => String(s.documentId) === String(doc._id) && s.pageStart === pageStart
    );
    if (!alreadyLinked) existing.sources.push(sourceEntry);
    if (description && !existing.description) existing.description = String(description).slice(0, 800);
    if (curriculumMeta) existing.curriculumMeta = { ...existing.curriculumMeta, ...curriculumMeta };
    if (primarySubtopicId && !existing.primarySubtopicId) existing.primarySubtopicId = primarySubtopicId;
    if (mergedSubIds.length > 0) {
      existing.subtopicIds = [...new Set([...(existing.subtopicIds || []), ...mergedSubIds])];
    }
    await existing.save();
    return existing;
  }

  return KnowledgeGraphNode.create({
    stableId: deterministicStableId(nodeType, doc, nodeKey, explicitStableId),
    nodeKey,
    nodeType,
    label: cleanLabel,
    normalizedLabel,
    description: String(description || '').slice(0, 800),
    parentStableId,
    primarySubtopicId,
    subtopicIds: mergedSubIds,
    curriculumMeta: curriculumMeta || undefined,
    language: doc.educationalMetadata?.language || 'unknown',
    script: doc.educationalMetadata?.script || 'unknown',
    scope: doc.scope,
    institutionId: doc.institutionId || null,
    ownerUserId: doc.ownerUserId,
    targetClassIds: doc.targetClassIds || [],
    primaryDocumentId: doc._id,
    sources: [sourceEntry],
    reviewStatus: 'unreviewed'
  });
}

function inferEdgeScopeLevel(fromNode, toNode, explicitSubIds = []) {
  const fromSubs = new Set(fromNode?.subtopicIds || (fromNode?.primarySubtopicId ? [fromNode.primarySubtopicId] : []));
  const toSubs = new Set(toNode?.subtopicIds || (toNode?.primarySubtopicId ? [toNode.primarySubtopicId] : []));
  const union = [...new Set([...fromSubs, ...toSubs, ...(explicitSubIds || []).filter(Boolean)])];
  if (fromSubs.size > 0 && toSubs.size > 0) {
    const overlaps = [...fromSubs].some((id) => toSubs.has(id));
    if (!overlaps) return { scopeLevel: 'cross_subtopic', subtopicIds: union };
  }
  if (union.length > 0) return { scopeLevel: 'subtopic', subtopicIds: union };
  return { scopeLevel: 'chapter', subtopicIds: [] };
}

async function upsertEdge({
  doc,
  fromNode,
  toNode,
  relationType,
  explicitSubIds = [],
  pageStart = 1,
  pageEnd = 1,
  supportingText,
  extractionMethod = 'deterministic_heuristic',
  confidence = 0.8,
  isInferred = false
}) {
  if (!fromNode || !toNode || String(fromNode._id) === String(toNode._id)) return null;
  if (fromNode.normalizedLabel && fromNode.normalizedLabel === toNode.normalizedLabel && fromNode.nodeType === toNode.nodeType) {
    return null;
  }
  const edgeCategory = HIERARCHY_RELATIONS.includes(relationType) ? 'hierarchy' : 'educational';
  const { scopeLevel, subtopicIds } = inferEdgeScopeLevel(fromNode, toNode, explicitSubIds);

  try {
    return await KnowledgeGraphEdge.findOneAndUpdate(
      { fromNodeId: fromNode._id, toNodeId: toNode._id, relationType },
      {
        $setOnInsert: {
          edgeCategory,
          scopeLevel,
          subtopicIds,
          scope: doc.scope,
          institutionId: doc.institutionId || null,
          ownerUserId: doc.ownerUserId,
          targetClassIds: doc.targetClassIds || [],
          documentId: doc._id,
          pageStart,
          pageEnd,
          supportingText: String(supportingText || relationType).slice(0, 450),
          extractionMethod,
          confidence,
          isInferred,
          reviewStatus: 'unreviewed'
        }
      },
      { upsert: true, new: true }
    );
  } catch {
    return null;
  }
}

async function generateKnowledgeGraphFromTemplate(doc, template, cleanRelationships = []) {
  await KnowledgeGraphEdge.deleteMany({ documentId: doc._id });
  await KnowledgeGraphNode.deleteMany({ primaryDocumentId: doc._id, 'sources.1': { $exists: false } });

  const nodeIds = new Set();
  const edges = [];
  const trackNode = (n) => {
    if (n) nodeIds.add(String(n._id));
    return n;
  };
  const trackEdge = (e) => {
    if (e) edges.push(e);
    return e;
  };

  const rootDocNode = trackNode(await upsertScopedNode({
    doc,
    nodeType: 'DOCUMENT',
    label: template.metadata.title || doc.title,
    supportingText: doc.originalFilename,
    extractionMethod: 'native_pdf',
    confidence: 1.0
  }));

  if (template.metadata?.subject) {
    const subjNode = trackNode(await upsertScopedNode({
      doc,
      nodeType: 'SUBJECT',
      label: template.metadata.subject,
      supportingText: `Subject: ${template.metadata.subject}`,
      extractionMethod: 'native_pdf',
      confidence: 0.95
    }));
    trackEdge(await upsertEdge({
      doc,
      fromNode: subjNode,
      toNode: rootDocNode,
      relationType: 'CONTAINS',
      pageStart: 1,
      pageEnd: template.metadata.pageCount || 1,
      supportingText: doc.originalFilename
    }));
  }

  // 1. Document → Chapter → Subtopic → Section Hierarchy
  let primaryChapterNode = null;
  const sectionNodesByTitle = new Map();
  for (const ch of template.chapters || []) {
    const chLabel = ch.chapterNumber ? `Chapter ${ch.chapterNumber}: ${ch.title}` : ch.title;
    const chNode = trackNode(await upsertScopedNode({
      doc,
      nodeType: 'CHAPTER',
      label: chLabel,
      templateEntityId: ch.id,
      parentStableId: rootDocNode?.stableId || null,
      pageStart: ch.pageStart || 1,
      pageEnd: ch.pageEnd || 1,
      supportingText: chLabel,
      extractionMethod: 'native_pdf',
      confidence: ch.confidence || 0.9
    }));
    if (!primaryChapterNode) primaryChapterNode = chNode;
    trackEdge(await upsertEdge({
      doc,
      fromNode: rootDocNode,
      toNode: chNode,
      relationType: 'CONTAINS',
      pageStart: ch.pageStart || 1,
      pageEnd: ch.pageEnd || 1,
      supportingText: chLabel
    }));

    for (const sec of ch.sections || []) {
      const secLabel = sec.sectionCode ? `${sec.sectionCode} ${sec.title}` : sec.title;
      const secNode = trackNode(await upsertScopedNode({
        doc,
        nodeType: 'SECTION',
        label: secLabel,
        description: sec.summary || '',
        templateEntityId: sec.id,
        parentStableId: chNode?.stableId || null,
        pageStart: sec.pageStart || 1,
        pageEnd: sec.pageEnd || 1,
        supportingText: secLabel,
        extractionMethod: 'native_pdf',
        confidence: 0.9
      }));
      if (secNode) {
        sectionNodesByTitle.set(sec.title.toLowerCase(), secNode);
        sectionNodesByTitle.set(secLabel.toLowerCase(), secNode);
        trackEdge(await upsertEdge({
          doc,
          fromNode: chNode,
          toNode: secNode,
          relationType: 'HAS_SECTION',
          pageStart: sec.pageStart || 1,
          pageEnd: sec.pageEnd || 1,
          supportingText: secLabel
        }));
      }
    }
  }

  // Subtopic nodes connected to Chapter
  const subtopicNodesById = new Map();
  for (const st of template.subtopics || []) {
    const stNode = trackNode(await upsertScopedNode({
      doc,
      nodeType: 'SUBTOPIC',
      label: st.sectionCode ? `${st.sectionCode} ${st.title}` : st.title,
      description: st.overview || '',
      templateEntityId: st.subtopicId,
      explicitStableId: st.subtopicId,
      parentStableId: primaryChapterNode?.stableId || rootDocNode?.stableId || null,
      primarySubtopicId: st.subtopicId,
      subtopicIds: [st.subtopicId],
      pageStart: st.pageStart || 1,
      pageEnd: st.pageEnd || 1,
      supportingText: st.overview || st.title,
      extractionMethod: st.extractionMethod || 'llm_groq',
      confidence: st.confidence || 0.88
    }));
    if (stNode) {
      subtopicNodesById.set(st.subtopicId, stNode);
      if (primaryChapterNode) {
        trackEdge(await upsertEdge({
          doc,
          fromNode: primaryChapterNode,
          toNode: stNode,
          relationType: 'HAS_SUBTOPIC',
          explicitSubIds: [st.subtopicId],
          pageStart: st.pageStart || 1,
          pageEnd: st.pageEnd || 1,
          supportingText: st.title
        }));
      }
    }
  }

  // Learning objectives aligned to subtopics
  const objNodeBySubtopic = new Map();
  const objNodeByText = new Map();
  for (const obj of template.learningObjectives || []) {
    const oNode = trackNode(await upsertScopedNode({
      doc,
      nodeType: 'LEARNING_OBJECTIVE',
      label: obj.text,
      templateEntityId: obj.id,
      primarySubtopicId: obj.subtopicId || null,
      subtopicIds: obj.subtopicId ? [obj.subtopicId] : [],
      pageStart: obj.pageNumber || 1,
      pageEnd: obj.pageNumber || 1,
      supportingText: obj.text,
      extractionMethod: obj.extractionMethod || 'llm_groq'
    }));
    if (oNode) {
      objNodeByText.set(obj.text.toLowerCase(), oNode);
      if (obj.subtopicId) {
        if (!objNodeBySubtopic.has(obj.subtopicId)) objNodeBySubtopic.set(obj.subtopicId, []);
        objNodeBySubtopic.get(obj.subtopicId).push(oNode);
      }
    }
  }

  // 2. Canonical Concepts & All Pedagogical Sub-Nodes scoped by subtopicIds
  const conceptNodes = new Map();
  const conceptNodesByStableId = new Map();
  const findConceptNode = (ref) => {
    if (!ref) return null;
    if (conceptNodesByStableId.has(ref)) return conceptNodesByStableId.get(ref);
    const key = String(ref).trim().toLowerCase();
    if (conceptNodes.has(key)) return conceptNodes.get(key);
    for (const [k, node] of conceptNodes.entries()) {
      if (k.includes(key) || key.includes(k)) return node;
    }
    return null;
  };

  for (const c of template.concepts || []) {
    const cSubs = [...new Set([
      ...(c.primarySubtopicId ? [c.primarySubtopicId] : []),
      ...(c.subtopicIds || [])
    ])];
    const primaryStNode = c.primarySubtopicId ? subtopicNodesById.get(c.primarySubtopicId) : null;
    const objNodes = cSubs.flatMap((sid) => objNodeBySubtopic.get(sid) || []);

    const cNode = trackNode(await upsertScopedNode({
      doc,
      nodeType: 'CONCEPT',
      label: c.title,
      description: c.summary || c.explanation || '',
      templateEntityId: c.stableConceptId || c.id,
      explicitStableId: c.stableConceptId || c.id,
      parentStableId: primaryStNode?.stableId || null,
      primarySubtopicId: c.primarySubtopicId || null,
      subtopicIds: cSubs,
      curriculumMeta: {
        subject: template.metadata?.subject || null,
        gradeOrLevel: template.metadata?.gradeOrLevel || null,
        chapterTitle: c.chapterTitle || template.chapters?.[0]?.title || null,
        learningObjectives: c.learningObjectives?.length ? c.learningObjectives : objNodes.map((o) => o.label)
      },
      pageStart: c.pageStart || 1,
      pageEnd: c.pageEnd || 1,
      supportingText: c.summary || c.explanation || c.title,
      extractionMethod: c.extractionMethod || 'llm_groq',
      confidence: c.confidence || 0.85
    }));
    if (!cNode) continue;

    conceptNodes.set(c.title.toLowerCase(), cNode);
    conceptNodesByStableId.set(cNode.stableId, cNode);
    if (c.stableConceptId) conceptNodesByStableId.set(c.stableConceptId, cNode);

    // Link Concept to every Subtopic it belongs to (preserving shared concept IDs without duplication)
    for (const sid of cSubs) {
      const stNode = subtopicNodesById.get(sid);
      if (stNode) {
        trackEdge(await upsertEdge({
          doc,
          fromNode: cNode,
          toNode: stNode,
          relationType: 'BELONGS_TO_SUBTOPIC',
          explicitSubIds: [sid],
          pageStart: c.pageStart || 1,
          pageEnd: c.pageEnd || 1,
          supportingText: `${c.title} belongs to ${stNode.label}`
        }));
      }
    }

    for (const oNode of objNodes) {
      trackEdge(await upsertEdge({
        doc,
        fromNode: cNode,
        toNode: oNode,
        relationType: 'ALIGNS_WITH_OBJECTIVE',
        explicitSubIds: cSubs,
        pageStart: c.pageStart || 1,
        pageEnd: c.pageEnd || 1,
        supportingText: oNode.label
      }));
    }

    if (c.detailedExplanation || c.explanation) {
      const expText = c.explanation || c.detailedExplanation;
      const expNode = trackNode(await upsertScopedNode({
        doc,
        nodeType: 'EXPLANATION',
        label: `Explanation: ${c.title}`,
        description: expText,
        templateEntityId: cNode.stableId,
        parentStableId: cNode.stableId,
        primarySubtopicId: c.primarySubtopicId,
        subtopicIds: cSubs,
        pageStart: c.pageStart || 1,
        pageEnd: c.pageEnd || 1,
        supportingText: expText,
        extractionMethod: c.extractionMethod || 'llm_groq'
      }));
      trackEdge(await upsertEdge({
        doc,
        fromNode: cNode,
        toNode: expNode,
        relationType: 'EXPLAINED_BY',
        explicitSubIds: cSubs,
        pageStart: c.pageStart || 1,
        pageEnd: c.pageEnd || 1,
        supportingText: expText
      }));
    }

    for (const defText of c.definitions || []) {
      const defNode = trackNode(await upsertScopedNode({
        doc,
        nodeType: 'DEFINITION',
        label: `Definition: ${c.title}`,
        description: defText,
        parentStableId: cNode.stableId,
        primarySubtopicId: c.primarySubtopicId,
        subtopicIds: cSubs,
        pageStart: c.pageStart || 1,
        pageEnd: c.pageEnd || 1,
        supportingText: defText,
        extractionMethod: c.extractionMethod || 'llm_groq'
      }));
      trackEdge(await upsertEdge({
        doc,
        fromNode: cNode,
        toNode: defNode,
        relationType: 'HAS_DEFINITION',
        explicitSubIds: cSubs,
        pageStart: c.pageStart || 1,
        pageEnd: c.pageEnd || 1,
        supportingText: defText
      }));
    }

    for (const subTitle of c.subconcepts || []) {
      const subNode = trackNode(await upsertScopedNode({
        doc,
        nodeType: 'SUBCONCEPT',
        label: subTitle,
        parentStableId: cNode.stableId,
        primarySubtopicId: c.primarySubtopicId,
        subtopicIds: cSubs,
        pageStart: c.pageStart || 1,
        pageEnd: c.pageEnd || 1,
        supportingText: `${subTitle} (subconcept of ${c.title})`,
        extractionMethod: c.extractionMethod || 'llm_groq'
      }));
      trackEdge(await upsertEdge({
        doc,
        fromNode: subNode,
        toNode: cNode,
        relationType: 'PART_OF_CONCEPT',
        explicitSubIds: cSubs,
        pageStart: c.pageStart || 1,
        pageEnd: c.pageEnd || 1,
        supportingText: `${subTitle} -> ${c.title}`
      }));
    }

    let prevStepNode = null;
    for (let si = 0; si < (c.processSteps || []).length; si++) {
      const stepText = c.processSteps[si];
      const stepNode = trackNode(await upsertScopedNode({
        doc,
        nodeType: 'PROCESS_STEP',
        label: `${c.title} Step ${si + 1}: ${stepText.slice(0, 120)}`,
        description: stepText,
        parentStableId: cNode.stableId,
        primarySubtopicId: c.primarySubtopicId,
        subtopicIds: cSubs,
        pageStart: c.pageStart || 1,
        pageEnd: c.pageEnd || 1,
        supportingText: stepText,
        extractionMethod: 'llm_groq'
      }));
      trackEdge(await upsertEdge({
        doc,
        fromNode: cNode,
        toNode: stepNode,
        relationType: 'HAS_PROCESS_STEP',
        explicitSubIds: cSubs,
        pageStart: c.pageStart || 1,
        pageEnd: c.pageEnd || 1,
        supportingText: stepText
      }));
      if (prevStepNode) {
        trackEdge(await upsertEdge({
          doc,
          fromNode: prevStepNode,
          toNode: stepNode,
          relationType: 'NEXT_STEP',
          explicitSubIds: cSubs,
          pageStart: c.pageStart || 1,
          pageEnd: c.pageEnd || 1,
          supportingText: `${prevStepNode.label} -> ${stepNode.label}`
        }));
      }
      prevStepNode = stepNode;
    }

    for (const ce of c.causeEffects || []) {
      const ceNode = trackNode(await upsertScopedNode({
        doc,
        nodeType: 'EXPLANATION',
        label: `Effect: ${String(ce.effect).slice(0, 140)}`,
        description: `${ce.cause} -> ${ce.effect}`,
        parentStableId: cNode.stableId,
        primarySubtopicId: c.primarySubtopicId,
        subtopicIds: cSubs,
        pageStart: c.pageStart || 1,
        pageEnd: c.pageEnd || 1,
        supportingText: `Cause: ${ce.cause} | Effect: ${ce.effect}`,
        extractionMethod: 'llm_groq'
      }));
      trackEdge(await upsertEdge({
        doc,
        fromNode: cNode,
        toNode: ceNode,
        relationType: 'CAUSES',
        explicitSubIds: cSubs,
        pageStart: c.pageStart || 1,
        pageEnd: c.pageEnd || 1,
        supportingText: `Cause: ${ce.cause} -> Effect: ${ce.effect}`
      }));
    }

    const mcPairs = (c.misconceptionCorrections?.length > 0)
      ? c.misconceptionCorrections
      : (c.misconceptions || []).map((m) => ({ misconception: m, correction: c.explanation || '' }));
    for (const mc of mcPairs) {
      const mNode = trackNode(await upsertScopedNode({
        doc,
        nodeType: 'MISCONCEPTION',
        label: String(mc.misconception).slice(0, 160),
        description: mc.correction || '',
        parentStableId: cNode.stableId,
        primarySubtopicId: c.primarySubtopicId,
        subtopicIds: cSubs,
        pageStart: c.pageStart || 1,
        pageEnd: c.pageEnd || 1,
        supportingText: mc.correction ? `${mc.misconception} | Correction: ${mc.correction}` : mc.misconception,
        extractionMethod: 'llm_groq'
      }));
      trackEdge(await upsertEdge({
        doc,
        fromNode: cNode,
        toNode: mNode,
        relationType: 'HAS_MISCONCEPTION',
        explicitSubIds: cSubs,
        pageStart: c.pageStart || 1,
        pageEnd: c.pageEnd || 1,
        supportingText: mc.misconception
      }));
    }

    for (const appText of c.applications || []) {
      const aNode = trackNode(await upsertScopedNode({
        doc,
        nodeType: 'APPLICATION',
        label: String(appText).slice(0, 160),
        description: appText,
        parentStableId: cNode.stableId,
        primarySubtopicId: c.primarySubtopicId,
        subtopicIds: cSubs,
        pageStart: c.pageStart || 1,
        pageEnd: c.pageEnd || 1,
        supportingText: appText,
        extractionMethod: 'llm_groq'
      }));
      trackEdge(await upsertEdge({
        doc,
        fromNode: cNode,
        toNode: aNode,
        relationType: 'APPLIED_IN',
        explicitSubIds: cSubs,
        pageStart: c.pageStart || 1,
        pageEnd: c.pageEnd || 1,
        supportingText: appText
      }));
    }

    for (const rp of c.revisionPrompts || []) {
      const rNode = trackNode(await upsertScopedNode({
        doc,
        nodeType: 'REVISION_FACT',
        label: String(rp.fact || rp.prompt).slice(0, 160),
        description: `${rp.prompt || ''} — ${rp.answer || ''}`.trim(),
        parentStableId: cNode.stableId,
        primarySubtopicId: c.primarySubtopicId,
        subtopicIds: cSubs,
        pageStart: c.pageStart || 1,
        pageEnd: c.pageEnd || 1,
        supportingText: rp.fact || rp.prompt,
        extractionMethod: 'llm_groq'
      }));
      trackEdge(await upsertEdge({
        doc,
        fromNode: cNode,
        toNode: rNode,
        relationType: 'REINFORCED_BY',
        explicitSubIds: cSubs,
        pageStart: c.pageStart || 1,
        pageEnd: c.pageEnd || 1,
        supportingText: rp.fact || rp.prompt
      }));
    }
  }

  // 3. Formulas & Derivations
  for (const f of template.formulas || []) {
    const fNode = trackNode(await upsertScopedNode({
      doc,
      nodeType: 'FORMULA',
      label: f.title || f.expression,
      description: f.expression,
      templateEntityId: f.id,
      primarySubtopicId: f.subtopicId || null,
      subtopicIds: f.subtopicId ? [f.subtopicId] : [],
      pageStart: f.pageNumber || 1,
      pageEnd: f.pageNumber || 1,
      supportingText: f.expression,
      extractionMethod: f.extractionMethod || 'llm_groq'
    }));
    const targetConcept = findConceptNode(f.associatedConceptId || f.associatedConcept);
    if (fNode && targetConcept) {
      trackEdge(await upsertEdge({
        doc,
        fromNode: fNode,
        toNode: targetConcept,
        relationType: 'FORMULA_FOR',
        explicitSubIds: f.subtopicId ? [f.subtopicId] : [],
        pageStart: f.pageNumber || 1,
        pageEnd: f.pageNumber || 1,
        supportingText: f.expression
      }));
    }
    if (f.derivation) {
      const dNode = trackNode(await upsertScopedNode({
        doc,
        nodeType: 'DERIVATION',
        label: `Derivation: ${(f.title || f.expression).slice(0, 100)}`,
        description: f.derivation,
        primarySubtopicId: f.subtopicId || null,
        subtopicIds: f.subtopicId ? [f.subtopicId] : [],
        pageStart: f.pageNumber || 1,
        pageEnd: f.pageNumber || 1,
        supportingText: f.derivation,
        extractionMethod: 'llm_groq'
      }));
      trackEdge(await upsertEdge({
        doc,
        fromNode: fNode,
        toNode: dNode,
        relationType: 'DERIVED_FROM',
        explicitSubIds: f.subtopicId ? [f.subtopicId] : [],
        pageStart: f.pageNumber || 1,
        pageEnd: f.pageNumber || 1,
        supportingText: f.derivation
      }));
    }
  }

  // 4. Comparisons
  for (const cmp of template.comparisons || []) {
    const cmpNode = trackNode(await upsertScopedNode({
      doc,
      nodeType: 'COMPARISON',
      label: cmp.title,
      description: [...(cmp.similarities || []), ...(cmp.differences || [])].join(' | '),
      templateEntityId: cmp.id,
      primarySubtopicId: cmp.subtopicIds?.[0] || null,
      subtopicIds: cmp.subtopicIds || [],
      pageStart: cmp.pageNumber || 1,
      pageEnd: cmp.pageNumber || 1,
      supportingText: cmp.title,
      extractionMethod: 'llm_groq'
    }));
    for (const cid of cmp.associatedConceptIds || []) {
      const cNode = findConceptNode(cid);
      if (cmpNode && cNode) {
        trackEdge(await upsertEdge({
          doc,
          fromNode: cNode,
          toNode: cmpNode,
          relationType: 'COMPARED_WITH',
          explicitSubIds: cmp.subtopicIds || [],
          pageStart: cmp.pageNumber || 1,
          pageEnd: cmp.pageNumber || 1,
          supportingText: cmp.title
        }));
      }
    }
  }

  // 5. Examples, Experiments (PROVIDES_EVIDENCE_FOR), & Visual Assets (REPRESENTED_BY)
  for (const ex of template.workedExamples || []) {
    const exNode = trackNode(await upsertScopedNode({
      doc,
      nodeType: 'EXAMPLE',
      label: ex.title,
      description: ex.problemStatement,
      templateEntityId: ex.id,
      primarySubtopicId: ex.subtopicId || null,
      subtopicIds: ex.subtopicId ? [ex.subtopicId] : [],
      pageStart: ex.pageNumber || 1,
      pageEnd: ex.pageNumber || 1,
      supportingText: ex.problemStatement,
      extractionMethod: ex.extractionMethod || 'llm_groq'
    }));
    const targetConcept = findConceptNode(ex.associatedConcept);
    if (exNode && targetConcept) {
      trackEdge(await upsertEdge({
        doc,
        fromNode: targetConcept,
        toNode: exNode,
        relationType: 'ILLUSTRATED_BY',
        explicitSubIds: ex.subtopicId ? [ex.subtopicId] : [],
        pageStart: ex.pageNumber || 1,
        pageEnd: ex.pageNumber || 1,
        supportingText: ex.problemStatement
      }));
    }
  }

  for (const act of template.experimentsAndActivities || []) {
    const nodeType = act.kind === 'experiment' ? 'EXPERIMENT' : 'ACTIVITY';
    const actNode = trackNode(await upsertScopedNode({
      doc,
      nodeType,
      label: act.title,
      description: act.description,
      templateEntityId: act.id,
      primarySubtopicId: act.subtopicId || null,
      subtopicIds: act.subtopicId ? [act.subtopicId] : [],
      pageStart: act.pageNumber || 1,
      pageEnd: act.pageNumber || 1,
      supportingText: act.description,
      extractionMethod: act.extractionMethod || 'llm_groq'
    }));
    for (const cName of act.associatedConcepts || []) {
      const targetConcept = findConceptNode(cName);
      if (actNode && targetConcept) {
        trackEdge(await upsertEdge({
          doc,
          fromNode: actNode,
          toNode: targetConcept,
          relationType: act.kind === 'experiment' ? 'PROVIDES_EVIDENCE_FOR' : 'ILLUSTRATED_BY',
          explicitSubIds: act.subtopicId ? [act.subtopicId] : [],
          pageStart: act.pageNumber || 1,
          pageEnd: act.pageNumber || 1,
          supportingText: act.description
        }));
      }
    }
  }

  for (const vis of template.visualAssets || []) {
    const vType = vis.assetType === 'table' ? 'TABLE' : 'DIAGRAM';
    const vNode = trackNode(await upsertScopedNode({
      doc,
      nodeType: vType,
      label: vis.caption,
      description: vis.description || vis.caption,
      templateEntityId: vis.id,
      primarySubtopicId: vis.subtopicIds?.[0] || null,
      subtopicIds: vis.subtopicIds || [],
      pageStart: vis.pageNumber || 1,
      pageEnd: vis.pageNumber || 1,
      boundingBox: vis.boundingBox || {},
      supportingText: vis.caption,
      extractionMethod: 'native_pdf'
    }));
    for (const cName of vis.associatedConcepts || []) {
      const targetConcept = findConceptNode(cName);
      if (vNode && targetConcept) {
        trackEdge(await upsertEdge({
          doc,
          fromNode: targetConcept,
          toNode: vNode,
          relationType: 'REPRESENTED_BY',
          explicitSubIds: vis.subtopicIds || [],
          pageStart: vis.pageNumber || 1,
          pageEnd: vis.pageNumber || 1,
          supportingText: vis.caption
        }));
      }
    }
  }

  // 6. Questions & Assessments linked to Concepts and Objectives
  for (const q of template.assessments || []) {
    const qNode = trackNode(await upsertScopedNode({
      doc,
      nodeType: 'QUESTION',
      label: q.questionText.slice(0, 140),
      description: q.questionText,
      templateEntityId: q.id,
      primarySubtopicId: q.subtopicId || null,
      subtopicIds: q.subtopicId ? [q.subtopicId] : [],
      pageStart: q.pageNumber || 1,
      pageEnd: q.pageNumber || 1,
      supportingText: q.questionText,
      extractionMethod: q.extractionMethod || 'llm_groq'
    }));
    for (const cName of q.associatedConcepts || []) {
      const targetConcept = findConceptNode(cName);
      if (qNode && targetConcept) {
        trackEdge(await upsertEdge({
          doc,
          fromNode: targetConcept,
          toNode: qNode,
          relationType: 'ASSESSED_BY',
          explicitSubIds: q.subtopicId ? [q.subtopicId] : [],
          pageStart: q.pageNumber || 1,
          pageEnd: q.pageNumber || 1,
          supportingText: q.questionText
        }));
      }
    }
    if (q.subtopicId) {
      for (const oNode of objNodeBySubtopic.get(q.subtopicId) || []) {
        trackEdge(await upsertEdge({
          doc,
          fromNode: qNode,
          toNode: oNode,
          relationType: 'ASSESSES',
          explicitSubIds: [q.subtopicId],
          pageStart: q.pageNumber || 1,
          pageEnd: q.pageNumber || 1,
          supportingText: q.questionText
        }));
      }
    }
  }

  // 7. Prerequisites (Concept -> REQUIRES -> Prerequisite, plus PREREQUISITE_OF clarity)
  for (const pr of template.prerequisites || []) {
    const prereqNode = findConceptNode(pr.fromConcept) || trackNode(await upsertScopedNode({
      doc,
      nodeType: 'CONCEPT',
      label: pr.fromConcept,
      pageStart: pr.pageNumber || 1,
      pageEnd: pr.pageNumber || 1,
      supportingText: pr.evidence,
      extractionMethod: 'llm_groq',
      confidence: pr.confidence || 0.8,
      isInferred: pr.isInferred
    }));
    const targetNode = findConceptNode(pr.toConcept) || trackNode(await upsertScopedNode({
      doc,
      nodeType: 'CONCEPT',
      label: pr.toConcept,
      pageStart: pr.pageNumber || 1,
      pageEnd: pr.pageNumber || 1,
      supportingText: pr.evidence,
      extractionMethod: 'llm_groq',
      confidence: pr.confidence || 0.8,
      isInferred: pr.isInferred
    }));
    trackEdge(await upsertEdge({
      doc,
      fromNode: targetNode,
      toNode: prereqNode,
      relationType: 'REQUIRES',
      pageStart: pr.pageNumber || 1,
      pageEnd: pr.pageNumber || 1,
      supportingText: pr.evidence,
      extractionMethod: 'llm_groq',
      confidence: pr.confidence || 0.8,
      isInferred: pr.isInferred
    }));
  }

  // 8. Additional Typed Semantic & Cross-Subtopic Relationships
  for (const rel of cleanRelationships) {
    if (rel.relationType === 'PREREQUISITE_OF') continue;
    const fromNode = findConceptNode(rel.fromConcept);
    const toNode = findConceptNode(rel.toConcept);
    if (fromNode && toNode) {
      trackEdge(await upsertEdge({
        doc,
        fromNode,
        toNode,
        relationType: rel.relationType,
        pageStart: Number(rel.pageNumber) || 1,
        pageEnd: Number(rel.pageNumber) || 1,
        supportingText: rel.evidence,
        extractionMethod: 'llm_groq',
        confidence: typeof rel.confidence === 'number' ? rel.confidence : 0.8,
        isInferred: Boolean(rel.isInferred)
      }));
    }
  }

  return {
    nodeCount: nodeIds.size,
    edgeCount: edges.length,
    hierarchyEdgeCount: edges.filter((e) => e.edgeCategory === 'hierarchy').length,
    educationalEdgeCount: edges.filter((e) => e.edgeCategory === 'educational').length,
    crossSubtopicEdgeCount: edges.filter((e) => e.scopeLevel === 'cross_subtopic').length
  };
}

module.exports = { generateKnowledgeGraphFromTemplate };
