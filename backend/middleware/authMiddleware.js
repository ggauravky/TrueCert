const jwt = require('jsonwebtoken');

const { query } = require('../config/db');
const asyncHandler = require('../utils/asyncHandler');
const HttpError = require('../utils/httpError');
const { UUID_PATTERN } = require('../utils/validate');

const protect = asyncHandler(async (req, res, next) => {
  const authorizationHeader = req.headers.authorization || '';
  const token = authorizationHeader.startsWith('Bearer ') ? authorizationHeader.split(' ')[1] : null;

  if (!token) {
    throw new HttpError(401, 'Not authorized. Token missing.');
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
    throw new HttpError(401, 'Not authorized. Invalid token.', { cause: error });
  }

  // Rejects PDF access tokens (same secret, no user id) and tokens from before the Postgres move.
  if (!UUID_PATTERN.test(decoded.id)) {
    throw new HttpError(401, 'Not authorized. Invalid token.');
  }

  const { rows } = await query(
    'select id, name, email, role, organization, created_at from users where id = $1',
    [decoded.id],
  );

  if (rows.length === 0) {
    throw new HttpError(401, 'Not authorized. User not found.');
  }

  req.user = rows[0];
  next();
});

module.exports = { protect };
