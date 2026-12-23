const express = require('express');
const { verifyCertificate, getVerificationQr, streamProtectedPdf } = require('../controllers/verifyController');
const { verifyLimiter } = require('../middleware/rateLimiters');

const router = express.Router();

router.get('/:certificateId', verifyLimiter, verifyCertificate);
router.get('/:certificateId/qr', verifyLimiter, getVerificationQr);
router.get('/:certificateId/pdf', verifyLimiter, streamProtectedPdf);

module.exports = router;
