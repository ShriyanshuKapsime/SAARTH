class AppError extends Error {
  constructor(message, statusCode = 400, code = 'BAD_REQUEST', details = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function sendSuccess(res, statusCode, data = {}, message = 'OK') {
  return res.status(statusCode).json({
    success: true,
    message,
    data
  });
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      code: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {})
    });
  }

  if (err && err.name === 'MulterError') {
    const msg = err.code === 'LIMIT_FILE_SIZE'
      ? 'Uploaded file exceeds maximum allowed size (2 MB).'
      : 'Invalid file upload request.';
    return res.status(400).json({
      success: false,
      code: 'UPLOAD_ERROR',
      message: msg
    });
  }

  if (err && err.code === 11000) {
    return res.status(409).json({
      success: false,
      code: 'DUPLICATE_RESOURCE',
      message: 'An account or record with these details already exists.'
    });
  }

  if (err && err.name === 'ValidationError') {
    return res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Submitted data failed validation.'
    });
  }

  console.error('[SAARTH ERROR]', err);
  return res.status(500).json({
    success: false,
    code: 'INTERNAL_ERROR',
    message: 'An unexpected server error occurred.'
  });
}

module.exports = { AppError, sendSuccess, errorHandler };
