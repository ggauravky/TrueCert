const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const { query } = require('../config/db');
const asyncHandler = require('../utils/asyncHandler');
const HttpError = require('../utils/httpError');
const { readText } = require('../utils/validate');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BCRYPT_MAX_BYTES = 72;

const generateToken = (userId) => jwt.sign({ id: userId }, process.env.JWT_SECRET, { expiresIn: '7d' });

const toPublicUser = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  organization: user.organization,
  createdAt: user.created_at,
});

const register = asyncHandler(async (req, res) => {
  const name = readText(req.body?.name, 'Name', { required: true, min: 2, max: 100 });
  const email = readText(req.body?.email, 'Email', { required: true, max: 254 }).toLowerCase();
  const organization = readText(req.body?.organization, 'Organization', { required: true, max: 140 });
  const password = req.body?.password;

  if (!EMAIL_PATTERN.test(email)) {
    throw new HttpError(400, 'Email must be a valid email address.');
  }

  if (typeof password !== 'string' || password.length < 8) {
    throw new HttpError(400, 'Password must be at least 8 characters long.');
  }

  if (Buffer.byteLength(password) > BCRYPT_MAX_BYTES) {
    throw new HttpError(400, 'Password is too long.');
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const { rows } = await query(
    `insert into users (name, email, password_hash, organization)
     values ($1, $2, $3, $4)
     on conflict (email) do nothing
     returning *`,
    [name, email, passwordHash, organization],
  );

  if (rows.length === 0) {
    throw new HttpError(409, 'User already exists with this email.');
  }

  res.status(201).json({ success: true, token: generateToken(rows[0].id), user: toPublicUser(rows[0]) });
});

const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};

  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    throw new HttpError(400, 'Email and password are required.');
  }

  const { rows } = await query('select * from users where email = $1', [email.trim().toLowerCase()]);
  const user = rows[0];

  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw new HttpError(401, 'Invalid credentials.');
  }

  res.json({ success: true, token: generateToken(user.id), user: toPublicUser(user) });
});

const me = asyncHandler(async (req, res) => {
  res.json({ success: true, user: toPublicUser(req.user) });
});

module.exports = {
  register,
  login,
  me,
};
