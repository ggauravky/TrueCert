const assert = require('node:assert/strict');
const http = require('node:http');
const { test } = require('node:test');

// The SDK picks http or https once, while loading, so the mock server's scheme must be set first.
process.env.CLOUDINARY_URL = 'cloudinary://test-key:test-secret@demo?upload_prefix=http://127.0.0.1';
const { createCloudinaryStorage } = require('../config/storage');

const readField = (body, name) => body.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`))?.[1];

test('Cloudinary storage uploads, reads and deletes private signed files', async (t) => {
  const files = new Map();
  let tooLarge = false;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString('latin1');
    const url = new URL(req.url, 'http://localhost');
    const json = (status, value) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(value));
    };

    if (url.pathname.endsWith('/raw/upload')) {
      assert.equal(readField(body, 'type'), 'authenticated');
      assert.ok(readField(body, 'signature'));
      if (tooLarge) {
        json(400, { error: { message: 'File size too large. Got 2. Maximum is 1.' } });
        return;
      }
      files.set(readField(body, 'public_id'), '%PDF-test');
      assert.ok(body.includes('%PDF-test'));
      json(200, { public_id: readField(body, 'public_id') });
    } else if (url.pathname.endsWith('/raw/destroy')) {
      assert.equal(readField(body, 'type'), 'authenticated');
      json(200, { result: files.delete(readField(body, 'public_id')) ? 'ok' : 'not found' });
    } else if (url.pathname.endsWith('/raw/download')) {
      assert.equal(url.searchParams.get('type'), 'authenticated');
      assert.ok(url.searchParams.get('signature'));
      const file = files.get(url.searchParams.get('public_id'));
      if (file) res.end(file);
      else json(404, { error: { message: 'Resource not found' } });
    } else {
      json(500, {});
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.closeAllConnections() ?? server.close());

  const storage = createCloudinaryStorage({
    cloudName: 'demo',
    apiKey: 'test-key',
    apiSecret: 'test-secret',
    uploadPrefix: `http://127.0.0.1:${server.address().port}`,
  });

  await storage.put('pdfs/one.pdf', Buffer.from('%PDF-test'));
  assert.deepEqual([...files.keys()], ['truecert/pdfs/one.pdf']);
  assert.equal((await storage.get('pdfs/one.pdf')).toString(), '%PDF-test');

  await storage.remove('pdfs/one.pdf');
  await storage.remove('pdfs/one.pdf');
  assert.equal(await storage.get('pdfs/one.pdf'), null);

  tooLarge = true;
  await assert.rejects(storage.put('pdfs/big.pdf', Buffer.from('%PDF-test')), { statusCode: 413 });
  await assert.rejects(storage.get('../secrets.pdf'), /Invalid storage key/);
});
