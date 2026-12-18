const EducationalDocument = require('../../models/EducationalDocument');
const DocumentPage = require('../../models/DocumentPage');
const EducationalElement = require('../../models/EducationalElement');
const MasterLearningTemplate = require('../../models/MasterLearningTemplate');
const { getSafeDocumentPath } = require('./pdfUploadService');
const { inspectAndExtractPdf } = require('./pdfExtractorService');
const { generateMasterTemplateData, AiCallBudgetManager } = require('./educationalMapperService');
const { validateAndCleanMasterTemplate } = require('./templateValidatorService');
const { generateKnowledgeGraphFromTemplate } = require('./knowledgeGraphService');
const { generateLearningBlocksFromTemplate } = require('./learningBlockService');
const { chunkAndEmbedDocument } = require('./chunkEmbeddingService');
const config = require('../../config/env');

const STAGE_ORDER = [
  'pdf_inspection',
  'text_extraction_ocr',
  'structure_reconstruction',
  'learning_blocks',
  'knowledge_graph',
  'chunking_embedding'
];

function initStages() {
  return STAGE_ORDER.map((stage) => ({
    stage,
    status: 'pending',
    startedAt: null,
    completedAt: null,
    retryCount: 0,
    errorMessage: null,
    metadata: {}
  }));
}

async function markStage(doc, stageName, patch) {
  let entry = doc.stages.find((s) => s.stage === stageName);
  if (!entry) {
    doc.stages.push({ stage: stageName });
    entry = doc.stages[doc.stages.length - 1];
  }
  Object.assign(entry, patch);
  await doc.save();
}

async function runOptionalValidationCall(template, budget) {
  if (!config.ai.isConfigured || !budget || budget.remaining() <= 0) return template;
  const issues = template.validationReport?.issues || [];
  if (issues.length === 0 || (template.concepts || []).length === 0) return template;

  const prompt5 = `Audit and reconcile this Master Learning Template draft to resolve warnings without adding fake concepts.
Issues: ${JSON.stringify(issues.slice(0, 8))}
Metadata: ${JSON.stringify(template.metadata)}
Concepts: ${JSON.stringify(template.concepts.map((c) => ({ id: c.stableConceptId || c.id, title: c.title, summary: c.summary })))}

Return strictly valid JSON:
{
  "metadataFixes": { "subject": null, "gradeOrLevel": null, "curriculumOrSyllabus": null },
  "conceptSummaryPatches": [{ "conceptId": "concept_...", "summary": "Improved concise summary if missing" }]
}`;

  const c5 = await budget.callJson('validation_reconciliation', prompt5, { maxTokens: 1200 });
  if (!c5.ok || !c5.data) return template;

  const fixes = c5.data.metadataFixes || {};
  if (fixes.subject && !template.metadata.subject) template.metadata.subject = String(fixes.subject);
  if (fixes.gradeOrLevel && !template.metadata.gradeOrLevel) template.metadata.gradeOrLevel = String(fixes.gradeOrLevel);
  if (fixes.curriculumOrSyllabus && !template.metadata.curriculumOrSyllabus) template.metadata.curriculumOrSyllabus = String(fixes.curriculumOrSyllabus);

  for (const patch of c5.data.conceptSummaryPatches || []) {
    const c = (template.concepts || []).find((x) => (x.stableConceptId || x.id) === patch.conceptId);
    if (c && patch.summary && !c.summary) {
      c.summary = String(patch.summary);
      if (!c.explanation) c.explanation = c.summary;
    }
  }
  return template;
}

async function runDocumentPipeline(documentId, { fromStage = 'pdf_inspection', userMeta = {} } = {}) {
  const doc = await EducationalDocument.findById(documentId);
  if (!doc) throw new Error('EducationalDocument not found.');

  const startIndex = Math.max(0, STAGE_ORDER.indexOf(fromStage));
  const shouldRun = (stage) => STAGE_ORDER.indexOf(stage) >= startIndex;

  const budget = new AiCallBudgetManager(config.ai.maxCalls);
  let extractedPages = [];
  let savedElements = [];
  let masterTemplate = null;
  let cleanRelationships = [];

  try {
    // Stage 1 & 2: Layout-Aware PDF Inspection, Extraction, Diagrams, Tables, and Selective OCR
    if (shouldRun('pdf_inspection') || shouldRun('text_extraction_ocr')) {
      doc.processingStatus = 'inspecting';
      doc.lastError = null;
      await markStage(doc, 'pdf_inspection', { status: 'running', startedAt: new Date(), errorMessage: null });

      const filePath = getSafeDocumentPath(doc.storageFilename);
      if (!filePath) throw new Error('Stored PDF path is invalid.');

      await markStage(doc, 'text_extraction_ocr', { status: 'running', startedAt: new Date(), errorMessage: null });

      const result = await inspectAndExtractPdf(filePath, {
        onProgress: async (status) => {
          doc.processingStatus = status;
          await doc.save();
        }
      });

      doc.inspection = result.inspection;
      await markStage(doc, 'pdf_inspection', {
        status: 'completed',
        completedAt: new Date(),
        metadata: {
          pageCount: result.inspection.pageCount,
          pdfClassification: result.inspection.pdfClassification
        }
      });

      await DocumentPage.deleteMany({ documentId: doc._id });
      const pageDocs = result.pages.map((p) => ({ ...p, documentId: doc._id }));
      extractedPages = await DocumentPage.insertMany(pageDocs);

      const failedPages = extractedPages.filter((p) => p.extractionStatus === 'failed').length;
      await markStage(doc, 'text_extraction_ocr', {
        status: failedPages === extractedPages.length && extractedPages.length > 0 ? 'failed' : 'completed',
        completedAt: new Date(),
        metadata: { totalPages: extractedPages.length, failedPages }
      });
    } else {
      extractedPages = await DocumentPage.find({ documentId: doc._id }).sort({ pageNumber: 1 });
    }

    // Stage 3: Calls 1-3 (Chapter Understanding, Knowledge Graph Semantics, Content Enrichment) + Validation
    if (shouldRun('structure_reconstruction')) {
      doc.processingStatus = 'structuring';
      await markStage(doc, 'structure_reconstruction', { status: 'running', startedAt: new Date(), errorMessage: null });

      const mapped = await generateMasterTemplateData(doc, extractedPages, {
        subject: userMeta.subject || doc.educationalMetadata?.subject,
        gradeOrLevel: userMeta.gradeOrLevel || doc.educationalMetadata?.gradeOrLevel,
        curriculumOrSyllabus: userMeta.curriculumOrSyllabus || doc.educationalMetadata?.curriculumOrSyllabus,
        language: userMeta.language
      }, budget);

      const validated = validateAndCleanMasterTemplate(mapped.templateDraft, mapped.educationalRelationships);
      cleanRelationships = validated.cleanRelationships;

      const tMeta = validated.cleanedTemplate.metadata;
      doc.educationalMetadata = {
        subject: tMeta.subject,
        gradeOrLevel: tMeta.gradeOrLevel,
        curriculumOrSyllabus: tMeta.curriculumOrSyllabus,
        language: tMeta.language,
        script: tMeta.script,
        metadataSource: mapped.templateDraft.metadata.subject ? 'document' : 'inferred',
        needsReview: validated.cleanedTemplate.validationReport.status !== 'validated'
      };

      const existingTemplate = await MasterLearningTemplate.findOne({ documentId: doc._id });
      const existingHistory = existingTemplate?.correctionHistory || [];

      masterTemplate = await MasterLearningTemplate.findOneAndUpdate(
        { documentId: doc._id },
        {
          $set: {
            documentId: doc._id,
            scope: doc.scope,
            institutionId: doc.institutionId || null,
            ownerUserId: doc.ownerUserId,
            targetClassIds: doc.targetClassIds || [],
            ...validated.cleanedTemplate,
            correctionHistory: existingHistory
          }
        },
        { upsert: true, new: true }
      );

      await EducationalElement.deleteMany({ documentId: doc._id });
      savedElements = mapped.elements.length > 0
        ? await EducationalElement.insertMany(mapped.elements)
        : [];

      await markStage(doc, 'structure_reconstruction', {
        status: 'completed',
        completedAt: new Date(),
        metadata: {
          elementCount: savedElements.length,
          usedLlm: mapped.llmStats.usedLlm,
          llmModel: mapped.llmStats.llmModel,
          validationStatus: validated.cleanedTemplate.validationReport.status,
          qualityScore: validated.cleanedTemplate.validationReport.qualityScore
        }
      });
    } else {
      savedElements = await EducationalElement.find({ documentId: doc._id }).sort({ orderIndex: 1 });
      masterTemplate = await MasterLearningTemplate.findOne({ documentId: doc._id });
    }

    // Stage 4a: Canonical Knowledge Graph Generation FIRST (supports all 13 views + SVG concept maps on learning blocks)
    let kgNodes = [];
    let kgEdges = [];
    if (shouldRun('knowledge_graph')) {
      doc.processingStatus = 'graph_creation';
      await markStage(doc, 'knowledge_graph', { status: 'running', startedAt: new Date(), errorMessage: null });

      if (!masterTemplate) {
        masterTemplate = await MasterLearningTemplate.findOne({ documentId: doc._id });
      }
      const graphStats = masterTemplate
        ? await generateKnowledgeGraphFromTemplate(doc, masterTemplate, cleanRelationships)
        : { nodeCount: 0, edgeCount: 0 };

      await markStage(doc, 'knowledge_graph', {
        status: 'completed',
        completedAt: new Date(),
        metadata: graphStats
      });
    }

    // Stage 4b: Student-Facing Learning Block Generation (Call 4 — BEFORE optional Call 5 so blocks always get AI budget!)
    if (shouldRun('learning_blocks')) {
      doc.processingStatus = 'learning_blocks';
      await markStage(doc, 'learning_blocks', { status: 'running', startedAt: new Date(), errorMessage: null });

      if (!masterTemplate) {
        masterTemplate = await MasterLearningTemplate.findOne({ documentId: doc._id });
      }
      const KnowledgeGraphNode = require('../../models/KnowledgeGraphNode');
      const KnowledgeGraphEdge = require('../../models/KnowledgeGraphEdge');
      [kgNodes, kgEdges] = await Promise.all([
        KnowledgeGraphNode.find({ documentId: doc._id }).lean(),
        KnowledgeGraphEdge.find({ documentId: doc._id }).lean()
      ]);
      const lbStats = masterTemplate
        ? await generateLearningBlocksFromTemplate(doc, masterTemplate, budget, { kgNodes, kgEdges })
        : { blockCount: 0, generationMethod: 'none' };

      await markStage(doc, 'learning_blocks', {
        status: 'completed',
        completedAt: new Date(),
        metadata: lbStats
      });
    }

    // Optional Call 5: Validation & Reconciliation ONLY if issues remain and budget has a spare slot
    if (shouldRun('structure_reconstruction') && masterTemplate && budget.remaining() > 0 && (masterTemplate.validationReport?.issues?.length || 0) > 0) {
      await runOptionalValidationCall(masterTemplate, budget);
      await masterTemplate.save();
    }

    // Stage 6: Educationally Aware Chunking & Embeddings
    if (shouldRun('chunking_embedding')) {
      doc.processingStatus = 'chunking';
      await markStage(doc, 'chunking_embedding', { status: 'running', startedAt: new Date(), errorMessage: null });

      doc.processingStatus = 'embedding';
      await doc.save();

      const chunks = await chunkAndEmbedDocument(doc, savedElements);
      await markStage(doc, 'chunking_embedding', {
        status: 'completed',
        completedAt: new Date(),
        metadata: { chunkCount: chunks.length }
      });
    }

    doc.aiCallTelemetry = budget.toTelemetry();
    const hasFailedPage = extractedPages.some((p) => p.extractionStatus === 'failed');
    doc.processingStatus = hasFailedPage ? 'partially_completed' : 'completed';
    await doc.save();
    return doc;
  } catch (err) {
    doc.aiCallTelemetry = budget.toTelemetry();
    doc.processingStatus = 'failed';
    doc.lastError = err.message;
    const runningStage = doc.stages.find((s) => s.status === 'running');
    if (runningStage) {
      runningStage.status = 'failed';
      runningStage.errorMessage = err.message;
      runningStage.completedAt = new Date();
    }
    await doc.save();
    throw err;
  }
}

function enqueueDocumentProcessing(documentId, options = {}) {
  setImmediate(() => {
    runDocumentPipeline(documentId, options).catch((err) => {
      console.error('[SAARTH_PIPELINE_ERROR]', String(documentId), err.message);
    });
  });
}

module.exports = {
  STAGE_ORDER,
  initStages,
  runDocumentPipeline,
  enqueueDocumentProcessing
};
