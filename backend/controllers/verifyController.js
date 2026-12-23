const jwt = require('jsonwebtoken');

const { query } = require('../config/db');
const { getStorage } = require('../config/storage');
const asyncHandler = require('../utils/asyncHandler');
const HttpError = require('../utils/httpError');
const generateQrBuffer = require('../utils/generateQrBuffer');
const getClientMeta = require('../utils/getClientMeta');
const getVerificationUrl = require('../utils/verificationUrl');
const { EFFECTIVE_STATUS_SQL, toCertificate } = require('../utils/certificateRecord');
const { parseCertificateId } = require('../utils/certificateId');
const { isSignatureValid } = require('../utils/certificateSignature');

const VERIFICATION_MESSAGES = {
  active: 'Verified Authentic Certificate ✅',
  expired: 'Genuine certificate, but it has expired.',
  revoked: 'Genuine record, but the issuer has revoked this certificate.',
};

const normalizeSessionId = (sessionId) =>
  typeof sessionId === 'string' && /^[A-Za-z0-9_-]{6,48}$/.test(sessionId) ? sessionId : null;

const getPdfTokenTtlInMinutes = () => {
  const minutes = Number(process.env.PDF_ACCESS_TOKEN_TTL_MINUTES || 10);
  return Number.isFinite(minutes) && minutes >= 1 && minutes <= 60 ? Math.floor(minutes) : 10;
};

const findCertificate = async (rawCertificateId) => {
  const { rows } = await query(
    `select c.*, ${EFFECTIVE_STATUS_SQL} as effective_status
     from certificates c
     where c.certificate_id = $1`,
    [parseCertificateId(rawCertificateId)],
  );

  if (rows.length === 0) {
    throw new HttpError(404, 'Certificate not found.');
  }

  return rows[0];
};

const verifyCertificate = asyncHandler(async (req, res) => {
  const row = await findCertificate(req.params.certificateId);
  const certificate = toCertificate(row);
  const isAuthentic = isSignatureValid({ ...certificate, hashSignature: row.hash_signature });
  const sessionId = normalizeSessionId(req.query.sessionId);
  const clientMeta = getClientMeta(req);

  await query(
    `insert into scan_logs (certificate_id, session_id, ip_address, device, browser, country, city)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (certificate_id, session_id) do nothing`,
    [
      row.id,
      sessionId,
      clientMeta.ipAddress,
      clientMeta.device,
      clientMeta.browser,
      clientMeta.country,
      clientMeta.city,
    ],
  );

  const expiresInMinutes = getPdfTokenTtlInMinutes();
  const token = jwt.sign(
    { type: 'pdf-access', certificateId: certificate.certificateId, v: row.updated_at.getTime(), sessionId },
    process.env.JWT_SECRET,
    { expiresIn: `${expiresInMinutes}m` },
  );

  const verifyBaseUrl = `${req.protocol}://${req.get('host')}/api/verify/${certificate.certificateId}`;
  const params = new URLSearchParams({ token, ...(sessionId && { sessionId }) });

  res.json({
    success: true,
    certificate: {
      certificateId: certificate.certificateId,
      candidateName: certificate.candidateName,
      certificateTitle: certificate.certificateTitle,
      courseName: certificate.courseName,
      issueDate: certificate.issueDate,
      expiryDate: certificate.expiryDate,
      issuerName: certificate.issuerName,
      organization: certificate.organization,
      grade: certificate.grade,
      description: certificate.description,
      status: certificate.status,
      effectiveStatus: certificate.effectiveStatus,
      revokedAt: certificate.revokedAt,
      createdAt: certificate.createdAt,
      pdfAccessUrl: `${verifyBaseUrl}/pdf?${params}`,
      qrUrl: `${verifyBaseUrl}/qr`,
    },
    verification: {
      isAuthentic,
      message: isAuthentic ? VERIFICATION_MESSAGES[certificate.effectiveStatus] : 'Tampered Certificate ❌',
      pdfTokenExpiresInMinutes: expiresInMinutes,
    },
  });
});

const getVerificationQr = asyncHandler(async (req, res) => {
  const row = await findCertificate(req.params.certificateId);
  const qrBuffer = await generateQrBuffer(getVerificationUrl(row.certificate_id));

  res.set('Cache-Control', 'public, max-age=86400');
  res.type('png').send(qrBuffer);
});

const streamProtectedPdf = asyncHandler(async (req, res) => {
  const { token, download } = req.query;

  if (!token || typeof token !== 'string') {
    throw new HttpError(401, 'Missing PDF access token.');
  }

  let decodedToken;
  try {
    decodedToken = jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
    throw new HttpError(
      401,
      error.name === 'TokenExpiredError'
        ? 'PDF access token has expired. Please re-verify this certificate.'
        : 'Invalid PDF access token.',
      { cause: error },
    );
  }

  const certificateId = parseCertificateId(req.params.certificateId);

  if (decodedToken.type !== 'pdf-access' || decodedToken.certificateId !== certificateId) {
    throw new HttpError(401, 'PDF access token does not match this certificate.');
  }

  if (decodedToken.sessionId && decodedToken.sessionId !== normalizeSessionId(req.query.sessionId)) {
    throw new HttpError(401, 'PDF access token session validation failed.');
  }

  const row = await findCertificate(certificateId);

  if (decodedToken.v !== row.updated_at.getTime()) {
    throw new HttpError(401, 'PDF access token is outdated. Please re-verify this certificate.');
  }

  let pdfBuffer;
  try {
    pdfBuffer = await getStorage().get(row.pdf_key);
  } catch (error) {
    throw new HttpError(502, 'The certificate PDF is temporarily unavailable. Please try again.', { cause: error });
  }

  if (!pdfBuffer) {
    throw new HttpError(404, 'Certificate PDF not found.');
  }

  // Allow protected PDF rendering inside frontend iframe origin.
  res.removeHeader('X-Frame-Options');
  res.removeHeader('Content-Security-Policy');
  res.set({
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'Content-Type': 'application/pdf',
    'Content-Disposition': `${download === '1' ? 'attachment' : 'inline'}; filename="certificate_${certificateId}.pdf"`,
  });
  res.send(pdfBuffer);
});

module.exports = {
  verifyCertificate,
  getVerificationQr,
  streamProtectedPdf,
};
