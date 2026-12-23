const crypto = require('node:crypto');

const { query } = require('../config/db');
const { getStorage } = require('../config/storage');
const { hasImageSignature } = require('../middleware/uploadMiddleware');
const { signAssetPath } = require('../utils/assetUrl');
const asyncHandler = require('../utils/asyncHandler');
const HttpError = require('../utils/httpError');
const { readText, readUuid } = require('../utils/validate');

const DATA_URL_PATTERN = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i;
const ASSET_PATH_PATTERN = /\/api\/(assets\/templates\/([0-9a-f-]{36})\/[A-Za-z0-9_-]+\.(?:png|jpg|webp))$/;
const EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const visitImages = (objects, visitor) => {
  for (const object of Array.isArray(objects) ? objects : []) {
    // Fabric 6+ serializes images as "Image", older versions as "image".
    if (String(object?.type).toLowerCase() === 'image') {
      visitor(object);
    }
    visitImages(object?.objects, visitor);
  }
};

const parseTemplateJson = (raw) => {
  let templateJson = raw;
  if (typeof raw === 'string') {
    try {
      templateJson = JSON.parse(raw);
    } catch {
      throw new HttpError(400, 'templateJson must be valid JSON.');
    }
  }

  if (!templateJson || !Array.isArray(templateJson.objects)) {
    throw new HttpError(400, 'templateJson must be a valid canvas JSON object.');
  }

  if (templateJson.objects.length === 0) {
    throw new HttpError(400, 'Cannot save an empty template. Add at least one object to the canvas.');
  }

  return templateJson;
};

const decodeImage = (src) => {
  const match = src.match(DATA_URL_PATTERN);
  if (!match) {
    return null;
  }

  const mimetype = match[1].toLowerCase().replace('image/jpg', 'image/jpeg');
  const buffer = Buffer.from(match[2], 'base64');

  if (!hasImageSignature({ mimetype, buffer })) {
    throw new HttpError(400, 'An image in this template is not a valid PNG, JPG, or WEBP file.');
  }

  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new HttpError(413, 'Images in a template must be 5 MB or smaller.');
  }

  return { mimetype, buffer };
};

// Embedded images move to storage; the template keeps only a host-independent path to each one.
const storeTemplateImages = async (templateJson, user) => {
  const uploads = new Map();

  visitImages(templateJson.objects, (object) => {
    const src = String(object.src || '');
    const existingAsset = src.split('?')[0].match(ASSET_PATH_PATTERN);

    if (existingAsset) {
      // Loading a template signs links to its images, so it may only reference images its author can open.
      if (existingAsset[2] !== user.id && user.role !== 'admin') {
        throw new HttpError(403, 'You do not have access to an image in this template.');
      }
      object.src = `/api/${existingAsset[1]}`;
      return;
    }

    if (!uploads.has(src)) {
      const image = decodeImage(src);
      if (!image) {
        throw new HttpError(400, 'Template images must be uploaded files.');
      }
      uploads.set(src, { ...image, key: `assets/templates/${user.id}/${crypto.randomUUID()}.${EXTENSIONS[image.mimetype]}` });
    }

    object.src = `/api/${uploads.get(src).key}`;
  });

  const storage = getStorage();
  await Promise.all([...uploads.values()].map(({ key, buffer, mimetype }) => storage.put(key, buffer, mimetype)));

  return [...uploads.values()].map(({ key }) => key);
};

const toTemplateListItem = (row) => ({
  id: row.id,
  templateName: row.template_name,
  createdBy: row.created_by,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toTemplateDetails = (req, row) => {
  const baseUrl = `${req.protocol}://${req.get('host')}`;

  visitImages(row.template_json.objects, (object) => {
    if (String(object.src).startsWith('/api/assets/')) {
      object.src = `${baseUrl}${signAssetPath(object.src)}`;
    }
  });

  return { ...toTemplateListItem(row), templateJson: row.template_json };
};

const saveCertificateTemplate = asyncHandler(async (req, res) => {
  const templateName = readText(req.body?.templateName, 'Template name', { max: 120 }) || 'Untitled Template';
  const templateJson = parseTemplateJson(req.body?.templateJson);
  const uploadedKeys = await storeTemplateImages(templateJson, req.user);

  const { rows } = await query(
    `insert into certificate_templates (template_name, template_json, created_by)
     values ($1, $2, $3)
     returning *`,
    [templateName, JSON.stringify(templateJson), req.user.id],
  );

  res.status(201).json({
    success: true,
    message: 'Template saved successfully.',
    uploadedAssets: uploadedKeys.length,
    template: toTemplateDetails(req, rows[0]),
  });
});

const getCertificateTemplates = asyncHandler(async (req, res) => {
  const { rows } = await query(
    `select id, template_name, created_by, created_at, updated_at
     from certificate_templates
     where $1 or created_by = $2
     order by updated_at desc`,
    [req.user.role === 'admin', req.user.id],
  );

  res.json({ success: true, total: rows.length, templates: rows.map(toTemplateListItem) });
});

const findAccessibleTemplate = async (user, templateId) => {
  const { rows } = await query('select * from certificate_templates where id = $1', [
    readUuid(templateId, 'templateId'),
  ]);

  if (rows.length === 0) {
    throw new HttpError(404, 'Template not found.');
  }

  if (user.role !== 'admin' && rows[0].created_by !== user.id) {
    throw new HttpError(403, 'You do not have access to this template.');
  }

  return rows[0];
};

const getCertificateTemplateById = asyncHandler(async (req, res) => {
  const template = await findAccessibleTemplate(req.user, req.params.templateId);
  res.json({ success: true, template: toTemplateDetails(req, template) });
});

module.exports = {
  saveCertificateTemplate,
  getCertificateTemplates,
  getCertificateTemplateById,
  findAccessibleTemplate,
};
