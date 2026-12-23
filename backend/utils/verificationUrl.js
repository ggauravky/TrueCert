const getVerificationUrl = (certificateId) => {
  const baseUrl = String(process.env.FRONTEND_URL || 'http://localhost:5173').split(',')[0].trim().replace(/\/$/, '');
  return `${baseUrl}/verify/${encodeURIComponent(certificateId)}`;
};

module.exports = getVerificationUrl;
