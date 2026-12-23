const path = require('node:path');

const { getStorage } = require('../config/storage');
const { ASSET_TOKEN_SECONDS, isAssetTokenValid } = require('../utils/assetUrl');
const asyncHandler = require('../utils/asyncHandler');
const HttpError = require('../utils/httpError');

const OWNER_PATTERN = /^[0-9a-f-]{36}$/;
const FILE_PATTERN = /^[A-Za-z0-9_-]+\.(?:png|jpg|webp)$/;

// Only template images are served here, through links handed out with a template the user can open.
const getTemplateAsset = asyncHandler(async (req, res) => {
  const { owner, file } = req.params;
  const key = `assets/templates/${owner}/${file}`;

  if (!isAssetTokenValid(req.query.token, `/api/${key}`)) {
    throw new HttpError(401, 'This image link is invalid or has expired.');
  }

  const buffer = OWNER_PATTERN.test(owner) && FILE_PATTERN.test(file) ? await getStorage().get(key) : null;

  if (!buffer) {
    throw new HttpError(404, 'Image not found.');
  }

  res.set('Cache-Control', `private, max-age=${ASSET_TOKEN_SECONDS}`);
  res.type(path.extname(file)).send(buffer);
});

module.exports = { getTemplateAsset };
