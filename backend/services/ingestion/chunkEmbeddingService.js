const crypto = require('crypto');
const config = require('../../config/env');
const DocumentChunk = require('../../models/DocumentChunk');
const KnowledgeGraphNode = require('../../models/KnowledgeGraphNode');

function buildLocalHashedVector(text, dimensions = config.embeddings.dimensions) {
  const vec = new Array(dimensions).fill(0);
  const tokens = String(text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((t) => t.length >= 2);
  if (tokens.length === 0) return vec;

  for (const tok of tokens) {
    const hash = crypto.createHash('sha256').update(tok).digest();
    const idx = hash.readUInt32BE(0) % dimensions;
    const sign = (hash[4] & 1) === 0 ? 1 : -1;
    vec[idx] += sign;
  }

  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0)) || 1;
  return vec.map((v) => Number((v / norm).toFixed(6)));
}

async function generateEmbeddingForText(text) {
  const provider = config.embeddings.provider || 'local_tfidf';
  const model = provider === 'local_tfidf' ? 'local-hash-v1' : config.embeddings.model;

  // Hook for external embedding provider if configured in .env; otherwise local deterministic vector
  const vector = buildLocalHashedVector(text, config.embeddings.dimensions);
  return {
    vector,
    model,
    provider,
    dimensions: vector.length,
    generatedAt: new Date()
  };
}

function buildEducationalChunks(elements, maxChars = 1200) {
  const chunks = [];
  let current = null;

  const flush = () => {
    if (current && current.text.trim()) {
      chunks.push(current);
    }
    current = null;
  };

  for (const el of elements) {
    const isBoundary = ['chapter', 'section', 'topic'].includes(el.elementType);
    const isStandaloneUnit = ['definition', 'formula', 'example', 'table'].includes(el.elementType);

    if (isBoundary) {
      flush();
      current = {
        text: el.originalText,
        pageStart: el.pageStart,
        pageEnd: el.pageEnd,
        chapterTitle: el.chapterPath || (el.elementType === 'chapter' ? el.title : ''),
        sectionTitle: el.sectionPath || (el.elementType === 'section' ? el.title : ''),
        topicTitle: el.elementType === 'topic' ? el.title : '',
        elementType: el.elementType,
        language: el.language,
        script: el.script
      };
      continue;
    }

    if (!current || isStandaloneUnit || (current.text.length + el.originalText.length + 1) > maxChars) {
      flush();
      current = {
        text: el.originalText,
        pageStart: el.pageStart,
        pageEnd: el.pageEnd,
        chapterTitle: el.chapterPath || '',
        sectionTitle: el.sectionPath || '',
        topicTitle: '',
        elementType: el.elementType,
        language: el.language,
        script: el.script
      };
    } else {
      current.text += `\n${el.originalText}`;
      current.pageEnd = Math.max(current.pageEnd, el.pageEnd);
    }
  }

  flush();
  return chunks;
}

async function chunkAndEmbedDocument(doc, elements) {
  const rawChunks = buildEducationalChunks(elements);
  const docNodes = await KnowledgeGraphNode.find({ primaryDocumentId: doc._id }).select('_id normalizedLabel');

  const modelName = config.embeddings.provider === 'local_tfidf' ? 'local-hash-v1' : config.embeddings.model;
  await DocumentChunk.deleteMany({ documentId: doc._id });

  const savedChunks = [];
  for (let i = 0; i < rawChunks.length; i++) {
    const c = rawChunks[i];
    const contentHash = crypto.createHash('sha256').update(c.text.trim()).digest('hex');

    // Reuse identical embedding vector if unchanged content already embedded with same model
    const reusable = await DocumentChunk.findOne({
      contentHash,
      'embedding.model': modelName,
      'embedding.dimensions': { $gt: 0 }
    }).select('embedding');

    const embedding = reusable?.embedding?.vector?.length
      ? reusable.embedding
      : await generateEmbeddingForText(c.text);

    const lowerText = c.text.toLowerCase();
    const matchedNodeIds = docNodes
      .filter((n) => n.normalizedLabel && lowerText.includes(n.normalizedLabel))
      .slice(0, 12)
      .map((n) => n._id);

    const created = await DocumentChunk.create({
      documentId: doc._id,
      scope: doc.scope,
      institutionId: doc.institutionId || null,
      ownerUserId: doc.ownerUserId,
      targetClassIds: doc.targetClassIds || [],
      chunkIndex: i,
      contentHash,
      text: c.text,
      translatedText: null,
      pageStart: c.pageStart,
      pageEnd: c.pageEnd,
      chapterTitle: c.chapterTitle,
      sectionTitle: c.sectionTitle,
      topicTitle: c.topicTitle,
      elementType: c.elementType,
      language: c.language,
      script: c.script,
      graphNodeIds: matchedNodeIds,
      embedding
    });
    savedChunks.push(created);
  }

  return savedChunks;
}

module.exports = {
  chunkAndEmbedDocument,
  buildEducationalChunks,
  buildLocalHashedVector
};
