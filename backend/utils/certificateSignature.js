const crypto = require('node:crypto');

// Keyed, so someone who can edit the database still cannot forge a matching signature.
const signCertificate = (certificate) => {
  const payload = JSON.stringify([
    certificate.certificateId,
    certificate.candidateName,
    certificate.certificateTitle,
    certificate.courseName,
    certificate.issueDate,
    certificate.expiryDate || null,
    certificate.issuerName,
    certificate.organization,
    certificate.grade,
    certificate.description,
  ]);

  return crypto.createHmac('sha256', process.env.CERT_SIGNING_SECRET).update(payload).digest('hex');
};

const isSignatureValid = (certificate) => {
  const expected = Buffer.from(signCertificate(certificate));
  const actual = Buffer.from(String(certificate.hashSignature || ''));
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
};

module.exports = { signCertificate, isSignatureValid };
