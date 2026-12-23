const fs = require('node:fs/promises');
const path = require('node:path');
const { v2: cloudinary } = require('cloudinary');

const HttpError = require('../utils/httpError');

const KEY_PATTERN = /^(?:assets|pdfs)\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:png|jpg|webp|pdf)$/;

const assertKey = (key) => {
  if (!KEY_PATTERN.test(key)) {
    throw new Error('Invalid storage key.');
  }
};

// Files are stored as "authenticated" raw assets, so no Cloudinary URL works without our signature.
// Only the backend reads them; browsers always go through the API.
const createCloudinaryStorage = ({ cloudName, apiKey, apiSecret, folder = 'truecert', uploadPrefix }) => {
  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
    ...(uploadPrefix && { upload_prefix: uploadPrefix }),
  });

  const assetOptions = { resource_type: 'raw', type: 'authenticated' };
  const toPublicId = (key) => {
    assertKey(key);
    return `${folder}/${key}`;
  };

  return {
    name: 'cloudinary',
    async put(key, body) {
      const options = { ...assetOptions, public_id: toPublicId(key), overwrite: false, timeout: 30000 };
      await new Promise((resolve, reject) => {
        cloudinary.uploader
          .upload_stream(options, (error, result) => {
            if (!error) {
              resolve(result);
            } else if (/file size too large/i.test(error.message)) {
              reject(new HttpError(413, 'This file is too large to store. Use smaller images and try again.'));
            } else {
              reject(new Error(`Cloudinary upload failed: ${error.message}`));
            }
          })
          .end(body);
      });
    },
    async get(key) {
      const url = cloudinary.utils.private_download_url(toPublicId(key), '', {
        ...assetOptions,
        expires_at: Math.floor(Date.now() / 1000) + 60,
      });
      const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error(`Cloudinary download failed with status ${response.status}.`);
      }
      return Buffer.from(await response.arrayBuffer());
    },
    async remove(key) {
      const { result } = await cloudinary.uploader.destroy(toPublicId(key), { ...assetOptions, invalidate: true });
      if (result !== 'ok' && result !== 'not found') {
        throw new Error(`Cloudinary delete failed: ${result}`);
      }
    },
  };
};

const createLocalStorage = (rootDir) => {
  const resolve = (key) => {
    assertKey(key);
    return path.join(rootDir, key);
  };

  return {
    name: 'local',
    async put(key, body) {
      const filePath = resolve(key);
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, body);
    },
    async get(key) {
      try {
        return await fs.readFile(resolve(key));
      } catch (error) {
        if (error.code === 'ENOENT') {
          return null;
        }
        throw error;
      }
    },
    async remove(key) {
      await fs.rm(resolve(key), { force: true });
    },
  };
};

let storage = null;

const getStorage = () => {
  if (storage) {
    return storage;
  }

  const config = {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
  };

  if (Object.values(config).every(Boolean)) {
    storage = createCloudinaryStorage(config);
  } else if (process.env.NODE_ENV === 'production') {
    throw new Error('CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET are required.');
  } else {
    const rootDir = process.env.LOCAL_STORAGE_DIR || path.join(__dirname, '..', '.storage');
    console.warn(`Cloudinary is not configured. Storing files locally in ${rootDir} (development only).`);
    storage = createLocalStorage(rootDir);
  }

  return storage;
};

module.exports = { getStorage, createCloudinaryStorage, createLocalStorage };
