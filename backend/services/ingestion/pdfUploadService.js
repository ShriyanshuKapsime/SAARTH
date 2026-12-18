const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const config = require('../../config/env');
const { AppError } = require('../../utils/errors');

function isValidPdfSignature(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return false;
  // Allow optional UTF-8 BOM/leading whitespace before %PDF-
  const headerSlice = buf.subarray(0, 1024).toString('latin1');
  return headerSlice.includes('%PDF-');
}

async function validateAndStorePdf(file) {
  if (!file || !file.buffer) {
    throw new AppError('No PDF file provided.', 400, 'MISSING_FILE');
  }

  const ext = path.extname(String(file.originalname || '')).toLowerCase();
  if (ext !== '.pdf' || file.mimetype !== 'application/pdf') {
    throw new AppError('Only PDF files (.pdf) are permitted.', 400, 'INVALID_PDF_TYPE');
  }

  if (!isValidPdfSignature(file.buffer)) {
    throw new AppError('Invalid PDF file signature.', 400, 'INVALID_PDF_SIGNATURE');
  }

  const sha256Hash = crypto.createHash('sha256').update(file.buffer).digest('hex');
  await fs.mkdir(config.pdf.storageDir, { recursive: true });

  const storageFilename = `doc-${crypto.randomUUID()}.pdf`;
  const destPath = path.join(config.pdf.storageDir, storageFilename);
  await fs.writeFile(destPath, file.buffer);

  const safeOriginal = path.basename(String(file.originalname || 'document.pdf'))
    .replace(/[^\w.\-() ]+/g, '_')
    .slice(0, 180);

  return {
    originalFilename: safeOriginal || 'document.pdf',
    storageFilename,
    mimeType: 'application/pdf',
    sizeBytes: file.buffer.length,
    sha256Hash,
    filePath: destPath
  };
}

function getSafeDocumentPath(storageFilename) {
  if (!storageFilename || !/^doc-[0-9a-f-]{36}\.pdf$/i.test(storageFilename)) {
    return null;
  }
  return path.join(config.pdf.storageDir, storageFilename);
}

async function deleteStoredPdf(storageFilename) {
  const fullPath = getSafeDocumentPath(storageFilename);
  if (!fullPath) return;
  try {
    await fs.unlink(fullPath);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('[PDF_DELETE_ERROR]', err.message);
    }
  }
}

module.exports = {
  isValidPdfSignature,
  validateAndStorePdf,
  getSafeDocumentPath,
  deleteStoredPdf
};
