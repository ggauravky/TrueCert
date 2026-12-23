const crypto = require('node:crypto');

const MIN_LENGTH = 32;

const ensureSecrets = () => {
  // Certificates signed with a throwaway secret would look tampered after a restart, so never generate this one.
  if (String(process.env.CERT_SIGNING_SECRET || '').length < MIN_LENGTH) {
    throw new Error(`CERT_SIGNING_SECRET must be set to at least ${MIN_LENGTH} characters.`);
  }

  if (String(process.env.JWT_SECRET || '').length >= MIN_LENGTH) {
    return;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(`JWT_SECRET must be set to at least ${MIN_LENGTH} characters.`);
  }

  process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex');
  console.warn('JWT_SECRET was missing or weak. Generated a temporary dev secret; set it in backend/.env.');
};

module.exports = ensureSecrets;
