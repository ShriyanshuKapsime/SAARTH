const mongoose = require('mongoose');

const documentChunkSchema = new mongoose.Schema({
  documentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'EducationalDocument',
    required: true
  },
  scope: {
    type: String,
    enum: ['institution', 'class', 'private'],
    required: true
  },
  institutionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institution',
    default: null
  },
  ownerUserId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  targetClassIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class'
  }],
  chunkIndex: { type: Number, required: true },
  contentHash: { type: String, required: true },
  text: { type: String, required: true },
  translatedText: { type: String, default: null },
  pageStart: { type: Number, required: true },
  pageEnd: { type: Number, required: true },
  chapterTitle: { type: String, default: '' },
  sectionTitle: { type: String, default: '' },
  topicTitle: { type: String, default: '' },
  elementType: { type: String, default: 'paragraph' },
  language: { type: String, default: 'unknown' },
  script: { type: String, default: 'unknown' },
  graphNodeIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'KnowledgeGraphNode'
  }],
  embedding: {
    vector: { type: [Number], default: [] },
    model: { type: String, default: '' },
    provider: { type: String, default: '' },
    dimensions: { type: Number, default: 0 },
    generatedAt: { type: Date, default: null }
  }
}, { timestamps: true });

documentChunkSchema.index({ documentId: 1, chunkIndex: 1 }, { unique: true });
documentChunkSchema.index({ contentHash: 1, 'embedding.model': 1 });

module.exports = mongoose.model('DocumentChunk', documentChunkSchema);
