const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const config = require('../config/env');
const { AppError } = require('../utils/errors');

function hasValidImageMagicBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return false;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return true;
  }

  // WEBP: RIFF....WEBP
  if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return true;
  }

  return false;
}

async function processAndSaveAvatar(file) {
  if (!file || !file.buffer) {
    throw new AppError('No image file provided.', 400, 'MISSING_FILE');
  }

  if (!hasValidImageMagicBytes(file.buffer)) {
    throw new AppError(
      'Invalid image file content. Only JPEG, PNG, and WebP images are permitted.',
      400,
      'INVALID_IMAGE_CONTENT'
    );
  }

  let outputBuffer;
  try {
    const image = sharp(file.buffer, { failOn: 'error' });
    const meta = await image.metadata();
    if (!['jpeg', 'png', 'webp'].includes(meta.format)) {
      throw new AppError('Unsupported image format.', 400, 'UNSUPPORTED_IMAGE');
    }

    outputBuffer = await image
      .rotate()
      .resize(400, 400, { fit: 'cover', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('Unable to process image safely.', 400, 'IMAGE_PROCESSING_FAILED');
  }

  await fs.mkdir(config.uploadDir, { recursive: true });
  const filename = `avatar-${crypto.randomUUID()}.webp`;
  const destPath = path.join(config.uploadDir, filename);
  await fs.writeFile(destPath, outputBuffer);

  return {
    filename,
    mimeType: 'image/webp',
    sizeBytes: outputBuffer.length,
    updatedAt: new Date()
  };
}

async function deleteAvatarFile(filename) {
  if (!filename || !/^avatar-[0-9a-f-]{36}\.webp$/i.test(filename)) return;
  const fullPath = path.join(config.uploadDir, filename);
  try {
    await fs.unlink(fullPath);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('[AVATAR_DELETE_ERROR]', err.message);
    }
  }
}

module.exports = {
  processAndSaveAvatar,
  deleteAvatarFile
};
