const mongoose = require('mongoose');

const pageBlockSchema = new mongoose.Schema({
  blockType: {
    type: String,
    enum: ['heading', 'paragraph', 'table', 'caption', 'equation', 'image_ref', 'sidebar', 'header_footer'],
    default: 'paragraph'
  },
  text: { type: String, default: '' },
  order: { type: Number, default: 0 },
  fontSize: { type: Number, default: null },
  xPos: { type: Number, default: null },
  yPos: { type: Number, default: null },
  region: { type: String, default: 'main' }
}, { _id: false });

const extractedTableSchema = new mongoose.Schema({
  caption: { type: String, default: '' },
  headers: [String],
  rows: [[String]],
  yStart: { type: Number, default: null },
  yEnd: { type: Number, default: null }
}, { _id: false });

const extractedDiagramSchema = new mongoose.Schema({
  labelCode: { type: String, default: '' },
  caption: { type: String, default: '' },
  labels: [String],
  imageFilename: { type: String, default: null },
  boundingBox: {
    x: Number,
    y: Number,
    width: Number,
    height: Number
  }
}, { _id: false });

const documentPageSchema = new mongoose.Schema({
  documentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'EducationalDocument',
    required: true
  },
  pageNumber: {
    type: Number,
    required: true
  },
  width: { type: Number, default: 0 },
  height: { type: Number, default: 0 },
  pageType: {
    type: String,
    enum: ['text', 'scanned', 'mixed', 'empty'],
    default: 'empty'
  },
  extractionMethod: {
    type: String,
    enum: ['native_pdf', 'ocr', 'hybrid', 'failed', 'none'],
    default: 'none'
  },
  extractionStatus: {
    type: String,
    enum: ['pending', 'completed', 'failed'],
    default: 'pending'
  },
  errorMessage: { type: String, default: null },
  ocrConfidence: { type: Number, default: null },
  detectedLanguage: { type: String, default: 'unknown' },
  detectedScript: { type: String, default: 'unknown' },
  rawText: { type: String, default: '' },
  normalizedText: { type: String, default: '' },
  blocks: { type: [pageBlockSchema], default: [] },
  tables: { type: [extractedTableSchema], default: [] },
  diagrams: { type: [extractedDiagramSchema], default: [] },
  runningHeadersFooters: { type: [String], default: [] },
  layoutType: { type: String, enum: ['single_column', 'multi_column', 'mixed_regions'], default: 'single_column' },
  embeddedImageCount: { type: Number, default: 0 }
}, { timestamps: true });

documentPageSchema.index({ documentId: 1, pageNumber: 1 }, { unique: true });

module.exports = mongoose.model('DocumentPage', documentPageSchema);
