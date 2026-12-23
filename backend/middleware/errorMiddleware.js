const multer = require('multer');
const HttpError = require('../utils/httpError');

const notFound = (req, res, next) => {
  next(new HttpError(404, `Resource not found: ${req.path}`));
};

const resolveStatusCode = (error, res) => {
  if (error instanceof multer.MulterError) {
    return error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
  }

  // body-parser errors carry `status`; HttpError carries `statusCode`.
  return error.statusCode || error.status || (res.statusCode >= 400 ? res.statusCode : 500);
};

// Express identifies error handlers by their four arguments.
// eslint-disable-next-line no-unused-vars
const errorHandler = (error, req, res, next) => {
  const statusCode = resolveStatusCode(error, res);
  const isProduction = process.env.NODE_ENV === 'production';

  if (statusCode >= 500) {
    console.error(error);
  }

  res.status(statusCode).json({
    success: false,
    message: statusCode === 500 && isProduction ? 'Internal server error.' : error.message || 'Internal server error.',
  });
};

module.exports = {
  notFound,
  errorHandler,
};
