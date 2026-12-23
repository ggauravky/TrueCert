const HttpError = require('./httpError');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const readText = (value, field, { required = false, min = 1, max = 200 } = {}) => {
  if (value !== undefined && value !== null && typeof value !== 'string') {
    throw new HttpError(400, `${field} must be text.`);
  }

  const text = (value || '').trim();
  if (!text) {
    if (required) {
      throw new HttpError(400, `${field} is required.`);
    }
    return '';
  }

  if (text.length < min || text.length > max) {
    throw new HttpError(400, `${field} must be between ${min} and ${max} characters.`);
  }

  return text;
};

const readDate = (value, field, { required = false } = {}) => {
  const text = readText(value, field, { required, max: 10 });
  if (!text) {
    return null;
  }

  const parsed = new Date(`${text}T00:00:00Z`);
  const isRealDate =
    /^\d{4}-\d{2}-\d{2}$/.test(text) &&
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === text;

  if (!isRealDate) {
    throw new HttpError(400, `${field} must be a valid date (YYYY-MM-DD).`);
  }

  return text;
};

const readUuid = (value, field) => {
  if (!UUID_PATTERN.test(String(value))) {
    throw new HttpError(400, `${field} is not valid.`);
  }

  return String(value);
};

module.exports = { UUID_PATTERN, readText, readDate, readUuid };
