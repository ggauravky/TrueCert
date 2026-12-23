const jwt = require('jsonwebtoken');

// Canvas image loads cannot send an Authorization header, so access travels in the URL.
// Long enough for a working session, because the studio re-fetches an image when it is duplicated.
const ASSET_TOKEN_SECONDS = 12 * 60 * 60;
const TOKEN_TYPE = 'template-asset';

const signAssetPath = (assetPath) => {
  const token = jwt.sign({ type: TOKEN_TYPE, assetPath }, process.env.JWT_SECRET, {
    expiresIn: ASSET_TOKEN_SECONDS,
  });
  return `${assetPath}?token=${encodeURIComponent(token)}`;
};

const isAssetTokenValid = (token, assetPath) => {
  try {
    const decoded = jwt.verify(String(token || ''), process.env.JWT_SECRET);
    return decoded.type === TOKEN_TYPE && decoded.assetPath === assetPath;
  } catch {
    return false;
  }
};

module.exports = { ASSET_TOKEN_SECONDS, signAssetPath, isAssetTokenValid };
