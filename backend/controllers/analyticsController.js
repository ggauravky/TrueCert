const { query } = require('../config/db');
const asyncHandler = require('../utils/asyncHandler');

const SCOPED_SCANS = `from scan_logs s
  join certificates c on c.id = s.certificate_id
  where ($1 or c.created_by = $2)`;

const getAnalytics = asyncHandler(async (req, res) => {
  const scope = [req.user.role === 'admin', req.user.id];

  const [total, perDay, top, recent] = await Promise.all([
    query(`select count(*)::int as total ${SCOPED_SCANS}`, scope),
    query(
      `select to_char(s.scanned_at at time zone 'utc', 'YYYY-MM-DD') as date, count(*)::int as scans
       ${SCOPED_SCANS} group by 1 order by 1`,
      scope,
    ),
    query(
      `select c.certificate_id as "certificateId", c.certificate_title as "certificateTitle",
              c.candidate_name as "candidateName", count(*)::int as scans
       ${SCOPED_SCANS} group by c.id order by scans desc, c.certificate_id limit 8`,
      scope,
    ),
    query(
      `select s.id, c.certificate_id as "certificateId", s.ip_address as "ipAddress", s.device, s.browser,
              s.country, s.city, s.scanned_at as "scannedAt"
       ${SCOPED_SCANS} order by s.scanned_at desc limit 20`,
      scope,
    ),
  ]);

  res.json({
    success: true,
    analytics: {
      totalScans: total.rows[0].total,
      scansPerDay: perDay.rows,
      topCertificates: top.rows,
      recentScans: recent.rows,
    },
  });
});

module.exports = {
  getAnalytics,
};
