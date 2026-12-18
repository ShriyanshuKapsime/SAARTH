/**
 * Deterministic projection of the 13 Pedagogical Knowledge Views
 * from ONE single source of truth (canonical KnowledgeGraphNode & KnowledgeGraphEdge + MasterLearningTemplate).
 * Supports both Chapter Graph scope and Subtopic Graph scope (with cross-subtopic bridge edges).
 * Makes ZERO AI calls.
 */

const VIEW_DEFINITIONS = [
  {
    viewNumber: 1,
    key: 'concept_hierarchy',
    title: '1. Concept Hierarchy',
    description: 'Chapters, subtopics, sections, main concepts, and sub-concepts.',
    nodeTypes: ['CHAPTER', 'SUBTOPIC', 'SECTION', 'SUBSECTION', 'CONCEPT', 'SUBCONCEPT'],
    relationTypes: ['CONTAINS', 'HAS_SUBTOPIC', 'HAS_SECTION', 'HAS_SUBSECTION', 'BELONGS_TO_SUBTOPIC', 'PART_OF_CONCEPT']
  },
  {
    viewNumber: 2,
    key: 'prerequisite_graph',
    title: '2. Prerequisite Graph',
    description: 'Conceptual foundations required before learning dependent concepts.',
    nodeTypes: ['CONCEPT', 'SUBCONCEPT'],
    relationTypes: ['REQUIRES', 'PREREQUISITE_OF']
  },
  {
    viewNumber: 3,
    key: 'definition_graph',
    title: '3. Definition Graph',
    description: 'Canonical terminology, definitions, and core concept explanations.',
    nodeTypes: ['CONCEPT', 'DEFINITION', 'EXPLANATION'],
    relationTypes: ['HAS_DEFINITION', 'EXPLAINS', 'EXPLAINED_BY']
  },
  {
    viewNumber: 4,
    key: 'process_graph',
    title: '4. Process Graph',
    description: 'Sequential steps, experimental workflows, and mechanisms.',
    nodeTypes: ['CONCEPT', 'PROCESS_STEP', 'EXPERIMENT', 'ACTIVITY'],
    relationTypes: ['HAS_PROCESS_STEP', 'NEXT_STEP', 'PROVIDES_EVIDENCE_FOR']
  },
  {
    viewNumber: 5,
    key: 'cause_and_effect_graph',
    title: '5. Cause-and-Effect Graph',
    description: 'Causes, outcomes, and mechanism dependencies.',
    nodeTypes: ['CONCEPT', 'EXPLANATION', 'PROCESS_STEP', 'APPLICATION'],
    relationTypes: ['CAUSES']
  },
  {
    viewNumber: 6,
    key: 'formula_derivation_graph',
    title: '6. Formula & Derivation Graph',
    description: 'Mathematical equations, variables, derivations, and target concepts.',
    nodeTypes: ['CONCEPT', 'FORMULA', 'DERIVATION'],
    relationTypes: ['FORMULA_FOR', 'DERIVED_FROM']
  },
  {
    viewNumber: 7,
    key: 'comparison_graph',
    title: '7. Comparison Graph',
    description: 'Similarities, differences, contradictions, and classifications.',
    nodeTypes: ['CONCEPT', 'COMPARISON', 'TABLE'],
    relationTypes: ['COMPARED_WITH', 'CLASSIFIED_AS', 'CONTRADICTS']
  },
  {
    viewNumber: 8,
    key: 'example_graph',
    title: '8. Example Graph',
    description: 'Worked numerical/conceptual examples, experiments, and demonstrations.',
    nodeTypes: ['CONCEPT', 'EXAMPLE', 'EXPERIMENT', 'ACTIVITY'],
    relationTypes: ['ILLUSTRATED_BY', 'PROVIDES_EVIDENCE_FOR']
  },
  {
    viewNumber: 9,
    key: 'misconception_graph',
    title: '9. Misconception Graph',
    description: 'Common learner misconceptions paired with scientific corrections.',
    nodeTypes: ['CONCEPT', 'MISCONCEPTION'],
    relationTypes: ['HAS_MISCONCEPTION', 'CORRECTED_BY']
  },
  {
    viewNumber: 10,
    key: 'visual_representation_graph',
    title: '10. Visual Representation Graph',
    description: 'Diagrams, figures, structural tables, and spatial illustrations.',
    nodeTypes: ['CONCEPT', 'DIAGRAM', 'TABLE'],
    relationTypes: ['REPRESENTED_BY', 'ILLUSTRATED_BY']
  },
  {
    viewNumber: 11,
    key: 'real_world_application_graph',
    title: '11. Real-World Application Graph',
    description: 'Practical uses, everyday phenomena, and applied contexts.',
    nodeTypes: ['CONCEPT', 'APPLICATION'],
    relationTypes: ['APPLIED_IN']
  },
  {
    viewNumber: 12,
    key: 'question_assessment_graph',
    title: '12. Question & Assessment Graph',
    description: 'Practice/assessment questions aligned with concepts and learning objectives.',
    nodeTypes: ['CONCEPT', 'QUESTION', 'ASSESSMENT', 'LEARNING_OBJECTIVE'],
    relationTypes: ['ASSESSED_BY', 'ASSESSES', 'ALIGNS_WITH_OBJECTIVE']
  },
  {
    viewNumber: 13,
    key: 'revision_recall_graph',
    title: '13. Revision & Recall Graph',
    description: 'Key recall facts, retrieval cues, skills, and core summary links.',
    nodeTypes: ['CONCEPT', 'REVISION_FACT', 'SKILL', 'FORMULA'],
    relationTypes: ['REINFORCED_BY', 'FORMULA_FOR']
  }
];

function nodeMatchesSubtopic(node, subtopicId) {
  if (!subtopicId) return true;
  if (node.primarySubtopicId === subtopicId) return true;
  if (Array.isArray(node.subtopicIds) && node.subtopicIds.includes(subtopicId)) return true;
  return false;
}

function buildPedagogicalViews(nodes = [], edges = [], template = null, { subtopicId = null } = {}) {
  const nodeById = new Map(nodes.map((n) => [String(n._id), n]));
  const conceptNodes = nodes.filter((n) => n.nodeType === 'CONCEPT');

  // Map canonical concept titles -> stableIds (for structured item alignment)
  const conceptIdByTitle = new Map(
    (template?.concepts || []).map((c) => [String(c.title || '').toLowerCase(), c.stableConceptId || c.id])
  );
  for (const cn of conceptNodes) {
    conceptIdByTitle.set(String(cn.label || '').toLowerCase(), cn.stableId);
  }

  // In Subtopic Graph mode, identify core subtopic nodes + cross-subtopic neighbor edges
  const subtopicCoreNodeIds = new Set(
    subtopicId
      ? nodes.filter((n) => nodeMatchesSubtopic(n, subtopicId)).map((n) => String(n._id))
      : nodes.map((n) => String(n._id))
  );

  return VIEW_DEFINITIONS.map((def) => {
    const allowedRelSet = new Set(def.relationTypes);
    const allowedNodeSet = new Set(def.nodeTypes);

    const viewEdges = edges
      .filter((ed) => {
        if (!allowedRelSet.has(ed.relationType)) return false;
        const fromId = String(ed.fromNodeId?._id || ed.fromNodeId);
        const toId = String(ed.toNodeId?._id || ed.toNodeId);
        const fromN = nodeById.get(fromId);
        const toN = nodeById.get(toId);
        if (!fromN || !toN) return false;

        if (subtopicId) {
          const edgeExplicitSub = Array.isArray(ed.subtopicIds) && ed.subtopicIds.includes(subtopicId);
          const touchesCore = subtopicCoreNodeIds.has(fromId) || subtopicCoreNodeIds.has(toId);
          if (!edgeExplicitSub && !touchesCore) return false;
        }

        if (def.key === 'example_graph' && ed.relationType === 'ILLUSTRATED_BY' &&
            !['EXAMPLE', 'EXPERIMENT', 'ACTIVITY'].includes(toN.nodeType) && !['EXAMPLE', 'EXPERIMENT', 'ACTIVITY'].includes(fromN.nodeType)) {
          return false;
        }
        if (def.key === 'visual_representation_graph' && ed.relationType === 'ILLUSTRATED_BY' &&
            !['DIAGRAM', 'TABLE'].includes(toN.nodeType) && !['DIAGRAM', 'TABLE'].includes(fromN.nodeType)) {
          return false;
        }
        return true;
      })
      .map((ed) => {
        const fromN = nodeById.get(String(ed.fromNodeId?._id || ed.fromNodeId));
        const toN = nodeById.get(String(ed.toNodeId?._id || ed.toNodeId));
        return {
          id: String(ed._id),
          fromStableId: fromN?.stableId || null,
          fromLabel: fromN?.label || '',
          fromType: fromN?.nodeType || '',
          toStableId: toN?.stableId || null,
          toLabel: toN?.label || '',
          toType: toN?.nodeType || '',
          relationType: ed.relationType,
          scopeLevel: ed.scopeLevel || 'subtopic',
          isCrossSubtopic: ed.scopeLevel === 'cross_subtopic',
          subtopicIds: ed.subtopicIds || [],
          pageStart: ed.pageStart,
          pageEnd: ed.pageEnd,
          supportingText: ed.supportingText,
          confidence: ed.confidence,
          isInferred: Boolean(ed.isInferred)
        };
      });

    const participatingStableIds = new Set();
    for (const ve of viewEdges) {
      if (ve.fromStableId) participatingStableIds.add(ve.fromStableId);
      if (ve.toStableId) participatingStableIds.add(ve.toStableId);
    }

    const viewNodes = nodes
      .filter((n) => {
        if (subtopicId) {
          const inCore = subtopicCoreNodeIds.has(String(n._id)) && allowedNodeSet.has(n.nodeType);
          const isCrossNeighbor = participatingStableIds.has(n.stableId);
          return inCore || isCrossNeighbor;
        }
        return allowedNodeSet.has(n.nodeType) || participatingStableIds.has(n.stableId);
      })
      .map((n) => ({
        id: String(n._id),
        stableId: n.stableId,
        nodeType: n.nodeType,
        label: n.label,
        description: n.description || '',
        parentStableId: n.parentStableId || null,
        primarySubtopicId: n.primarySubtopicId || null,
        subtopicIds: n.subtopicIds || [],
        curriculumMeta: n.curriculumMeta || {},
        pageStart: n.sources?.[0]?.pageStart || 1,
        pageEnd: n.sources?.[0]?.pageEnd || 1,
        reviewStatus: n.reviewStatus
      }));

    const canonicalConceptIds = new Set();
    for (const n of viewNodes) {
      if (n.nodeType === 'CONCEPT') canonicalConceptIds.add(n.stableId);
    }
    for (const ve of viewEdges) {
      if (ve.fromType === 'CONCEPT' && ve.fromStableId) canonicalConceptIds.add(ve.fromStableId);
      if (ve.toType === 'CONCEPT' && ve.toStableId) canonicalConceptIds.add(ve.toStableId);
    }

    let structuredItems = [];
    if (template) {
      if (def.key === 'visual_representation_graph') {
        structuredItems = (template.visualAssets || [])
          .filter((v) => !subtopicId || (v.subtopicIds || []).includes(subtopicId))
          .map((v) => ({
            id: v.id,
            assetType: v.assetType,
            caption: v.caption,
            description: v.description,
            imageFilename: v.imageFilename || null,
            tableData: v.tableData || null,
            pageNumber: v.pageNumber,
            canonicalConceptIds: (v.associatedConcepts || []).map((c) => conceptIdByTitle.get(c.toLowerCase())).filter(Boolean)
          }));
      } else if (def.key === 'formula_derivation_graph') {
        structuredItems = (template.formulas || [])
          .filter((f) => !subtopicId || f.subtopicId === subtopicId)
          .map((f) => ({
            id: f.id,
            title: f.title,
            expression: f.expression,
            derivation: f.derivation || '',
            variables: f.variables || [],
            associatedConcept: f.associatedConcept,
            canonicalConceptId: f.associatedConceptId || conceptIdByTitle.get(String(f.associatedConcept || '').toLowerCase()) || null,
            pageNumber: f.pageNumber
          }));
      } else if (def.key === 'comparison_graph') {
        structuredItems = (template.comparisons || [])
          .filter((cmp) => !subtopicId || (cmp.subtopicIds || []).includes(subtopicId));
      } else if (def.key === 'question_assessment_graph') {
        structuredItems = (template.assessments || [])
          .filter((q) => !subtopicId || q.subtopicId === subtopicId)
          .map((q) => ({
            id: q.id,
            questionText: q.questionText,
            questionType: q.questionType,
            answerOrSolution: q.answerOrSolution,
            solutionSource: q.solutionSource,
            difficultyEstimate: q.difficultyEstimate,
            canonicalConceptIds: (q.associatedConcepts || []).map((c) => conceptIdByTitle.get(c.toLowerCase())).filter(Boolean),
            pageNumber: q.pageNumber
          }));
      } else if (def.key === 'revision_recall_graph') {
        structuredItems = (template.concepts || [])
          .filter((c) => !subtopicId || c.primarySubtopicId === subtopicId || (c.subtopicIds || []).includes(subtopicId))
          .flatMap((c) =>
            (c.revisionPrompts || []).map((rp) => ({
              canonicalConceptId: c.stableConceptId || c.id,
              conceptTitle: c.title,
              fact: rp.fact,
              prompt: rp.prompt,
              answer: rp.answer,
              pageNumber: c.pageStart
            }))
          );
      }
    }

    return {
      viewNumber: def.viewNumber,
      key: def.key,
      title: def.title,
      description: def.description,
      scope: subtopicId ? 'subtopic' : 'chapter',
      subtopicId: subtopicId || null,
      canonicalConceptIds: [...canonicalConceptIds],
      nodes: viewNodes,
      edges: viewEdges,
      structuredItems,
      stats: {
        nodeCount: viewNodes.length,
        edgeCount: viewEdges.length,
        conceptCount: canonicalConceptIds.size,
        itemCount: structuredItems.length,
        crossSubtopicCount: viewEdges.filter((e) => e.isCrossSubtopic).length
      }
    };
  });
}

module.exports = {
  VIEW_DEFINITIONS,
  buildPedagogicalViews
};
