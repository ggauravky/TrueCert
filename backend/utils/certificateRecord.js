// Dates are compared in UTC; a certificate stays valid through its expiry date.
const EFFECTIVE_STATUS_SQL = `case
  when c.status = 'revoked' then 'revoked'
  when c.expiry_date < (now() at time zone 'utc')::date then 'expired'
  else 'active'
end`;

const toCertificate = (row) => ({
  id: row.id,
  certificateId: row.certificate_id,
  candidateName: row.candidate_name,
  certificateTitle: row.certificate_title,
  courseName: row.course_name,
  issueDate: row.issue_date,
  expiryDate: row.expiry_date,
  issuerName: row.issuer_name,
  organization: row.organization,
  grade: row.grade,
  description: row.description,
  status: row.status,
  effectiveStatus: row.effective_status,
  revokedAt: row.revoked_at,
  templateId: row.template_id,
  templateName: row.template_name,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

module.exports = { EFFECTIVE_STATUS_SQL, toCertificate };
