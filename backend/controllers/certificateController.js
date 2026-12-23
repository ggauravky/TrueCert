const crypto = require('node:crypto');

const { query } = require('../config/db');
const { getStorage } = require('../config/storage');
const { findAccessibleTemplate } = require('./templateController');
const asyncHandler = require('../utils/asyncHandler');
const HttpError = require('../utils/httpError');
const generateCertificatePdfBuffer = require('../utils/generatePdfBuffer');
const generateQrBuffer = require('../utils/generateQrBuffer');
const getVerificationUrl = require('../utils/verificationUrl');
const { EFFECTIVE_STATUS_SQL, toCertificate } = require('../utils/certificateRecord');
const { generateCertificateId, parseCertificateId } = require('../utils/certificateId');
const { signCertificate } = require('../utils/certificateSignature');
const { readDate, readText } = require('../utils/validate');

const UNIQUE_VIOLATION = '23505';
const DUPLICATE_ID_MESSAGE = 'A certificate with this ID already exists.';

// Resolves the ID to issue under: the requested one if it is free, otherwise a new random one.
const resolveCertificateId = async (requestedId) => {
  const certificateId = requestedId ? parseCertificateId(requestedId) : generateCertificateId();
  const { rowCount } = await query('select 1 from certificates where certificate_id = $1', [certificateId]);

  if (rowCount === 0) {
    return certificateId;
  }

  if (requestedId) {
    throw new HttpError(409, DUPLICATE_ID_MESSAGE);
  }

  return resolveCertificateId();
};

// The studio draws the ID and QR into the certificate image, so it needs both before issuing.
const prepareCertificate = asyncHandler(async (req, res) => {
  const certificateId = await resolveCertificateId(readText(req.body?.certificateId, 'Certificate ID', { max: 64 }));
  const verificationUrl = getVerificationUrl(certificateId);
  const qrBuffer = await generateQrBuffer(verificationUrl);

  res.json({
    success: true,
    certificateId,
    verificationUrl,
    qrDataUrl: `data:image/png;base64,${qrBuffer.toString('base64')}`,
  });
});

const createCertificate = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const certificate = {
    candidateName: readText(body.candidateName, 'Candidate name', { required: true }),
    certificateTitle: readText(body.certificateTitle, 'Certificate title') || 'Certificate of Completion',
    courseName: readText(body.courseName, 'Course name', { required: true }),
    issueDate: readDate(body.issueDate, 'Issue date', { required: true }),
    expiryDate: readDate(body.expiryDate, 'Expiry date'),
    issuerName: readText(body.issuerName, 'Issuer name') || req.user.name,
    grade: readText(body.grade, 'Grade', { max: 60 }),
    description: readText(body.description, 'Description', { max: 2000 }),
    organization: req.user.organization,
  };

  if (certificate.expiryDate && certificate.expiryDate < certificate.issueDate) {
    throw new HttpError(400, 'Expiry date cannot be before the issue date.');
  }

  const template = body.templateId ? await findAccessibleTemplate(req.user, body.templateId) : null;
  const templateName =
    readText(body.templateName, 'Template name', { max: 120 }) || template?.template_name || '';

  certificate.certificateId = await resolveCertificateId(
    readText(body.certificateId, 'Certificate ID', { max: 64 }),
  );

  const verificationUrl = getVerificationUrl(certificate.certificateId);
  const generatedImage = req.files?.generatedImage?.[0] || null;

  const pdfBuffer = await generateCertificatePdfBuffer({
    certificate,
    logoBuffer: req.files?.logo?.[0]?.buffer || null,
    signatureBuffer: req.files?.signature?.[0]?.buffer || null,
    qrBuffer: await generateQrBuffer(verificationUrl),
    canvasImageBuffer: generatedImage?.buffer || null,
    canvasImageMimeType: generatedImage?.mimetype || '',
    verificationUrl,
  });

  const storage = getStorage();
  const pdfKey = `pdfs/${crypto.randomUUID()}.pdf`;

  try {
    await storage.put(pdfKey, pdfBuffer, 'application/pdf');
  } catch (error) {
    throw new HttpError(502, 'Could not store the certificate PDF. Please try again.', { cause: error });
  }

  try {
    const { rows } = await query(
      `insert into certificates as c (
         certificate_id, candidate_name, certificate_title, course_name, issue_date, expiry_date,
         issuer_name, organization, grade, description, hash_signature, pdf_key, render_source,
         template_id, template_name, created_by
       ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
       returning c.*, ${EFFECTIVE_STATUS_SQL} as effective_status`,
      [
        certificate.certificateId,
        certificate.candidateName,
        certificate.certificateTitle,
        certificate.courseName,
        certificate.issueDate,
        certificate.expiryDate,
        certificate.issuerName,
        certificate.organization,
        certificate.grade,
        certificate.description,
        signCertificate(certificate),
        pdfKey,
        generatedImage ? 'canvas' : 'premium',
        template?.id || null,
        templateName,
        req.user.id,
      ],
    );

    res.status(201).json({
      success: true,
      message: 'Certificate issued successfully.',
      certificate: toCertificate(rows[0]),
    });
  } catch (error) {
    await storage.remove(pdfKey).catch((cleanupError) => {
      console.error(`Could not remove orphaned file ${pdfKey}:`, cleanupError.message);
    });

    if (error.code === UNIQUE_VIOLATION) {
      throw new HttpError(409, DUPLICATE_ID_MESSAGE, { cause: error });
    }
    throw error;
  }
});

const getCertificates = asyncHandler(async (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 200) : '';
  const pattern = search ? `%${search.replaceAll(/[\\%_]/g, String.raw`\$&`)}%` : null;

  const { rows } = await query(
    `select c.*, ${EFFECTIVE_STATUS_SQL} as effective_status
     from certificates c
     where ($1 or c.created_by = $2)
       and ($3::text is null
         or c.certificate_id ilike $3
         or c.candidate_name ilike $3
         or c.certificate_title ilike $3)
     order by c.created_at desc`,
    [req.user.role === 'admin', req.user.id, pattern],
  );

  res.json({ success: true, total: rows.length, certificates: rows.map(toCertificate) });
});

const findOwnedCertificate = async (user, rawCertificateId) => {
  const { rows } = await query(
    `select c.*, ${EFFECTIVE_STATUS_SQL} as effective_status
     from certificates c
     where c.certificate_id = $1`,
    [parseCertificateId(rawCertificateId)],
  );

  if (rows.length === 0) {
    throw new HttpError(404, 'Certificate not found.');
  }

  if (user.role !== 'admin' && rows[0].created_by !== user.id) {
    throw new HttpError(403, 'You do not have access to this certificate.');
  }

  return rows[0];
};

const getCertificateById = asyncHandler(async (req, res) => {
  const row = await findOwnedCertificate(req.user, req.params.certificateId);
  res.json({ success: true, certificate: toCertificate(row) });
});

const revokeCertificate = asyncHandler(async (req, res) => {
  const { id } = await findOwnedCertificate(req.user, req.params.certificateId);

  const { rows } = await query(
    `update certificates as c
     set status = 'revoked', revoked_at = now(), updated_at = now()
     where c.id = $1 and c.status = 'active'
     returning c.*, ${EFFECTIVE_STATUS_SQL} as effective_status`,
    [id],
  );

  if (rows.length === 0) {
    throw new HttpError(400, 'Certificate is already revoked.');
  }

  res.json({
    success: true,
    message: 'Certificate revoked successfully.',
    certificate: toCertificate(rows[0]),
  });
});

const getDashboardSummary = asyncHandler(async (req, res) => {
  const scope = [req.user.role === 'admin', req.user.id];

  const [counts, scanCount, recentIssues, recentScans] = await Promise.all([
    query(
      `select effective_status, count(*)::int as total
       from (select ${EFFECTIVE_STATUS_SQL} as effective_status
             from certificates c where $1 or c.created_by = $2) scoped
       group by effective_status`,
      scope,
    ),
    query(
      `select count(*)::int as total
       from scan_logs s join certificates c on c.id = s.certificate_id
       where $1 or c.created_by = $2`,
      scope,
    ),
    query(
      `select c.*, ${EFFECTIVE_STATUS_SQL} as effective_status
       from certificates c where $1 or c.created_by = $2
       order by c.created_at desc limit 5`,
      scope,
    ),
    query(
      `select c.certificate_id, s.country, s.scanned_at
       from scan_logs s join certificates c on c.id = s.certificate_id
       where $1 or c.created_by = $2
       order by s.scanned_at desc limit 5`,
      scope,
    ),
  ]);

  const byStatus = Object.fromEntries(counts.rows.map((row) => [row.effective_status, row.total]));
  const { active = 0, revoked = 0, expired = 0 } = byStatus;

  const recentActivity = [
    ...recentIssues.rows.map((row) => ({
      type: 'issued',
      message: `${row.certificate_title} issued for ${row.candidate_name}`,
      timestamp: row.created_at,
      certificateId: row.certificate_id,
    })),
    ...recentScans.rows.map((row) => ({
      type: 'scan',
      message: `Certificate ${row.certificate_id} verified from ${
        row.country === 'Unknown' ? 'an unknown location' : row.country
      }`,
      timestamp: row.scanned_at,
      certificateId: row.certificate_id,
    })),
  ].sort((a, b) => b.timestamp - a.timestamp);

  res.json({
    success: true,
    summary: {
      totalCertificates: active + revoked + expired,
      activeCertificates: active,
      revokedCertificates: revoked,
      expiredCertificates: expired,
      totalScans: scanCount.rows[0].total,
      lastIssuedCertificate: recentIssues.rows[0] ? toCertificate(recentIssues.rows[0]) : null,
      recentActivity,
    },
  });
});

module.exports = {
  prepareCertificate,
  createCertificate,
  getCertificates,
  getCertificateById,
  revokeCertificate,
  getDashboardSummary,
};
