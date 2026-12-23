const crypto = require('node:crypto');
const HttpError = require('./httpError');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CERTIFICATE_ID_PATTERN = /^[A-Z0-9_-]{6,64}$/;

const generateCertificateId = () => {
  const bytes = crypto.randomBytes(11);
  return `TC${Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join('')}`;
};

// Issuing and verifying share this rule, so every ID that can be issued can also be verified.
const parseCertificateId = (value) => {
  const certificateId = String(value || '').trim().replaceAll(/\s+/g, '-').toUpperCase();

  if (!CERTIFICATE_ID_PATTERN.test(certificateId)) {
    throw new HttpError(
      400,
      'Certificate ID must be 6-64 characters and use only letters, numbers, underscores, or hyphens.',
    );
  }

  return certificateId;
};

module.exports = { generateCertificateId, parseCertificateId };
