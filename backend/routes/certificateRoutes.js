const express = require('express');
const {
  prepareCertificate,
  createCertificate,
  getCertificates,
  getCertificateById,
  revokeCertificate,
  getDashboardSummary,
} = require('../controllers/certificateController');
const {
  saveCertificateTemplate,
  getCertificateTemplates,
  getCertificateTemplateById,
} = require('../controllers/templateController');
const { protect } = require('../middleware/authMiddleware');
const { upload, validateUploadedImages } = require('../middleware/uploadMiddleware');
const { issueLimiter } = require('../middleware/rateLimiters');

const router = express.Router();

router.use(protect);

router.get('/templates', getCertificateTemplates);
router.get('/templates/:templateId', getCertificateTemplateById);
router.post('/templates', issueLimiter, saveCertificateTemplate);

router.get('/', getCertificates);
router.get('/summary/dashboard', getDashboardSummary);
router.post('/prepare', issueLimiter, prepareCertificate);
router.post(
  '/',
  issueLimiter,
  upload.fields([
    { name: 'generatedImage', maxCount: 1 },
    { name: 'logo', maxCount: 1 },
    { name: 'signature', maxCount: 1 },
  ]),
  validateUploadedImages,
  createCertificate,
);
router.get('/:certificateId', getCertificateById);
router.patch('/:certificateId/revoke', revokeCertificate);

module.exports = router;
