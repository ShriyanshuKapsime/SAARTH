const path = require('path');
const multer = require('multer');
const config = require('../config/env');
const { AppError } = require('../utils/errors');

const ALLOWED_AVATAR_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_RESOURCE_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/plain'
]);

const uploadAvatarMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.maxAvatarBytes,
    files: 1
  },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_AVATAR_MIMES.has(file.mimetype)) {
      return cb(new AppError('Only JPEG, PNG, and WebP images are allowed.', 400, 'INVALID_MIME_TYPE'));
    }
    cb(null, true);
  }
});

const uploadResourceMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1
  },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_RESOURCE_MIMES.has(file.mimetype)) {
      return cb(new AppError('Only PDF, JPEG, PNG, WebP, and plain text files are allowed.', 400, 'INVALID_MIME_TYPE'));
    }
    cb(null, true);
  }
});

const uploadDocumentPdfMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.pdf.maxBytes,
    files: 1
  },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(String(file.originalname || '')).toLowerCase();
    if (file.mimetype !== 'application/pdf' || ext !== '.pdf') {
      return cb(new AppError('Only valid PDF documents (.pdf) are allowed.', 400, 'INVALID_PDF_TYPE'));
    }
    cb(null, true);
  }
});

const uploadAudioClipMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 4 * 1024 * 1024,
    files: 1
  }
});

module.exports = {
  uploadAvatarMiddleware,
  uploadResourceMiddleware,
  uploadDocumentPdfMiddleware,
  uploadAudioClipMiddleware
};
