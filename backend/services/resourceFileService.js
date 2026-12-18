const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const config = require('../config/env');
const { AppError } = require('../utils/errors');

const RESOURCE_DIR = path.resolve(config.uploadDir, '../resources');

function detectResourceFileType(buf, declaredMime) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return null;

  // PDF: %PDF-
  if (buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { ext: 'pdf', mimeType: 'application/pdf' };
  }
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'webp', mimeType: 'image/webp', isImage: true };
  }
  // PNG
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return { ext: 'webp', mimeType: 'image/webp', isImage: true };
  }
  // WEBP
  if (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { ext: 'webp', mimeType: 'image/webp', isImage: true };
  }
  // Plain text (strictly when declared text/plain and no null bytes or HTML script tags)
  if (declaredMime === 'text/plain' && !buf.includes(0)) {
    const sample = buf.toString('utf8', 0, Math.min(buf.length, 4096)).toLowerCase();
    if (!sample.includes('<script') && !sample.includes('<html')) {
      return { ext: 'txt', mimeType: 'text/plain; charset=utf-8' };
    }
  }

  return null;
}

async function processAndSaveResourceFile(file) {
  if (!file || !file.buffer) {
    throw new AppError('No resource file provided.', 400, 'MISSING_FILE');
  }

  const detected = detectResourceFileType(file.buffer, file.mimetype);
  if (!detected) {
    throw new AppError(
      'Unsupported or invalid file content. Allowed types: PDF, JPEG, PNG, WebP, and plain text.',
      400,
      'INVALID_RESOURCE_FILE'
    );
  }

  let outputBuffer = file.buffer;
  if (detected.isImage) {
    try {
      outputBuffer = await sharp(file.buffer, { failOn: 'error' })
        .rotate()
        .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 84 })
        .toBuffer();
    } catch {
      throw new AppError('Invalid image attachment.', 400, 'INVALID_RESOURCE_FILE');
    }
  }

  await fs.mkdir(RESOURCE_DIR, { recursive: true });
  const filename = `res-${crypto.randomUUID()}.${detected.ext}`;
  await fs.writeFile(path.join(RESOURCE_DIR, filename), outputBuffer);

  return {
    filename,
    originalName: path.basename(String(file.originalname || filename)).slice(0, 120),
    mimeType: detected.mimeType,
    sizeBytes: outputBuffer.length
  };
}

function getResourceFilePath(filename) {
  if (!filename || !/^res-[0-9a-f-]{36}\.(pdf|webp|txt)$/i.test(filename)) {
    return null;
  }
  return path.join(RESOURCE_DIR, filename);
}

module.exports = {
  processAndSaveResourceFile,
  getResourceFilePath
};
