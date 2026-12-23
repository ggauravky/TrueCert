require('dotenv').config({ quiet: true });

if (!process.env.TEST_DATABASE_URL) {
  throw new Error('Set TEST_DATABASE_URL to a disposable database before running the API tests.');
}

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');

const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'truecert-test-'));
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: process.env.TEST_DATABASE_URL,
  JWT_SECRET: crypto.randomBytes(32).toString('hex'),
  CERT_SIGNING_SECRET: crypto.randomBytes(32).toString('hex'),
  FRONTEND_URL: 'http://localhost:5173',
  LOCAL_STORAGE_DIR: storageDir,
  CLOUDINARY_CLOUD_NAME: '',
});

const app = require('../app');
const { closeDB, query } = require('../config/db');
const generateQrBuffer = require('../utils/generateQrBuffer');
const migrate = require('../scripts/migrate');

const runId = crypto.randomUUID().slice(0, 8);
const emails = [`a-${runId}@example.com`, `b-${runId}@example.com`];
let server;
let baseUrl;
let issuer;
let stranger;
let png;

const call = async (method, url, { token, json, form } = {}) => {
  const response = await fetch(url.startsWith('http') ? url : `${baseUrl}${url}`, {
    method,
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(json && { 'Content-Type': 'application/json' }),
    },
    body: json ? JSON.stringify(json) : form,
  });
  const isJson = response.headers.get('content-type')?.includes('json');
  return {
    status: response.status,
    headers: response.headers,
    body: isJson ? await response.json() : Buffer.from(await response.arrayBuffer()),
  };
};

const issue = (fields = {}, { withImage = true, token = issuer } = {}) => {
  const form = new FormData();
  const values = {
    candidateName: 'Asha Rao',
    certificateTitle: 'Certificate of Completion',
    courseName: 'Databases 101',
    issueDate: '2026-01-15',
    issuerName: 'Test Issuer',
    ...fields,
  };
  Object.entries(values).forEach(([key, value]) => form.append(key, value));
  if (withImage) form.append('generatedImage', new Blob([png], { type: 'image/png' }), 'c.png');
  return call('POST', '/api/certificates', { token, form });
};

before(async () => {
  await migrate(process.env.TEST_DATABASE_URL);
  png = await generateQrBuffer('test');
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const register = (email) =>
    call('POST', '/api/auth/register', {
      json: { name: 'Test Issuer', email, password: 'correct-horse', organization: 'Test Org' },
    });
  const [first, second] = await Promise.all(emails.map(register));
  assert.equal(first.status, 201);
  issuer = first.body.token;
  stranger = second.body.token;
});

after(async () => {
  server?.closeAllConnections();
  server?.close();
  await query('delete from certificates where created_by in (select id from users where email = any($1))', [emails]);
  await query('delete from users where email = any($1)', [emails]);
  await closeDB();
  fs.rmSync(storageDir, { recursive: true, force: true });
});

test('auth: login, duplicate email, bad password, missing and malformed tokens', async () => {
  const [login, duplicate, wrong, anonymous, malformed] = await Promise.all([
    call('POST', '/api/auth/login', { json: { email: emails[0].toUpperCase(), password: 'correct-horse' } }),
    call('POST', '/api/auth/register', {
      json: { name: 'Again', email: emails[0], password: 'correct-horse', organization: 'X' },
    }),
    call('POST', '/api/auth/login', { json: { email: emails[0], password: 'nope-nope' } }),
    call('GET', '/api/certificates'),
    call('GET', '/api/certificates', { token: 'junk' }),
  ]);
  assert.equal(login.status, 200);
  assert.equal(login.body.user.password_hash, undefined);
  assert.deepEqual([duplicate, wrong, anonymous, malformed].map((r) => r.status), [409, 401, 401, 401]);
});

test('issue, scan, download, revoke', async () => {
  const prepared = await call('POST', '/api/certificates/prepare', { token: issuer, json: {} });
  assert.equal(prepared.status, 200);
  const { certificateId } = prepared.body;
  assert.match(prepared.body.verificationUrl, new RegExp(`/verify/${certificateId}$`));

  const issued = await issue({ certificateId, expiryDate: '2099-12-31' });
  assert.equal(issued.status, 201, JSON.stringify(issued.body));
  assert.equal(issued.body.certificate.certificateId, certificateId);
  assert.equal(issued.body.certificate.issueDate, '2026-01-15');

  const verifyPath = `/api/verify/${certificateId}`;
  const [first, second] = await Promise.all([
    call('GET', `${verifyPath}?sessionId=SESSION1`),
    call('GET', `${verifyPath}?sessionId=SESSION1`),
  ]);
  assert.equal(first.body.verification.isAuthentic, true);
  assert.equal(first.body.certificate.effectiveStatus, 'active');
  assert.equal(first.body.certificate.hashSignature, undefined);
  assert.equal(second.status, 200);
  await call('GET', `${verifyPath}?sessionId=SESSION2`);

  const { pdfAccessUrl, qrUrl } = first.body.certificate;
  const [pdf, qr, otherSession, noToken] = await Promise.all([
    call('GET', pdfAccessUrl),
    call('GET', qrUrl),
    call('GET', pdfAccessUrl.replace('sessionId=SESSION1', 'sessionId=SESSION9')),
    call('GET', `${verifyPath}/pdf`),
  ]);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
  assert.equal(qr.headers.get('content-type'), 'image/png');
  assert.deepEqual([otherSession.status, noToken.status], [401, 401]);

  const analytics = await call('GET', '/api/analytics', { token: issuer });
  const top = analytics.body.analytics.topCertificates.find((item) => item.certificateId === certificateId);
  assert.equal(top.scans, 2, 'repeat views in one session count once');

  assert.equal((await call('PATCH', `/api/certificates/${certificateId}/revoke`, { token: stranger })).status, 403);
  assert.equal((await call('PATCH', `/api/certificates/${certificateId}/revoke`, { token: issuer })).status, 200);
  assert.equal((await call('PATCH', `/api/certificates/${certificateId}/revoke`, { token: issuer })).status, 400);

  const afterRevoke = await call('GET', verifyPath);
  assert.equal(afterRevoke.body.certificate.effectiveStatus, 'revoked');
  assert.match(afterRevoke.body.verification.message, /revoked/);
  assert.equal((await call('GET', pdfAccessUrl)).status, 401, 'revoking invalidates earlier PDF links');
});

test('every custom ID that can be issued can be verified', async () => {
  const wanted = `my_custom ${runId} with-a-long-identifier`;
  const issued = await issue({ certificateId: wanted });
  assert.equal(issued.status, 201);
  const { certificateId } = issued.body.certificate;
  assert.equal((await call('GET', `/api/verify/${certificateId.toLowerCase()}`)).status, 200);

  assert.equal((await issue({ certificateId: wanted })).status, 409);
  assert.equal((await call('POST', '/api/certificates/prepare', { token: issuer, json: { certificateId: 'a!' } })).status, 400);
});

test('concurrent issues with one ID create exactly one certificate and leave no orphan PDF', async () => {
  const countPdfs = () => fs.readdirSync(path.join(storageDir, 'pdfs')).length;
  const beforeCount = fs.existsSync(path.join(storageDir, 'pdfs')) ? countPdfs() : 0;
  const results = await Promise.all([1, 2, 3].map(() => issue({ certificateId: `RACE-${runId}` })));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409]);
  assert.equal(countPdfs(), beforeCount + 1);
});

test('editing a stored certificate is detected as tampering', async () => {
  const { certificateId } = (await issue()).body.certificate;
  await query('update certificates set course_name = $1 where certificate_id = $2', ['Forged', certificateId]);
  const result = await call('GET', `/api/verify/${certificateId}`);
  assert.equal(result.body.verification.isAuthentic, false);
  assert.match(result.body.verification.message, /Tampered/);
});

test('expiry is inclusive and bad input is rejected', async () => {
  const today = new Date().toISOString().slice(0, 10);
  const [expiresToday, expired] = await Promise.all([
    issue({ expiryDate: today }),
    issue({ issueDate: '2020-01-01', expiryDate: '2020-02-01' }),
  ]);
  assert.equal(expiresToday.body.certificate.effectiveStatus, 'active');
  assert.equal(expired.body.certificate.effectiveStatus, 'expired');

  const bad = await Promise.all([
    issue({ issueDate: '2026-02-31' }),
    issue({ expiryDate: '2020-01-01' }),
    issue({ candidateName: ' ' }),
    issue({ templateId: 'nope' }),
    call('GET', '/api/verify/UNKNOWN-ID-1'),
    call('GET', '/api/verify/!!'),
  ]);
  assert.deepEqual(bad.map((r) => r.status), [400, 400, 400, 400, 404, 400]);
});

test('built-in PDF layout works without a studio image', async () => {
  const issued = await issue({ grade: 'A', expiryDate: '2099-01-01' }, { withImage: false });
  assert.equal(issued.status, 201, JSON.stringify(issued.body));
});

test('search treats wildcards literally and is limited to the issuer', async () => {
  await issue({ candidateName: `100%_${runId}` });
  const search = (value, token) =>
    call('GET', `/api/certificates?search=${encodeURIComponent(value)}`, { token }).then((r) => r.body.total);
  assert.equal(await search(`100%_${runId}`, issuer), 1);
  assert.equal(await search(`100__${runId}`, issuer), 0);
  assert.equal(await search('', stranger), 0);

  const summary = await call('GET', '/api/certificates/summary/dashboard', { token: stranger });
  assert.equal(summary.body.summary.totalCertificates, 0);
});

test('template images move to storage and survive a load and re-save', async () => {
  const src = `data:image/png;base64,${png.toString('base64')}`;
  const save = (templateJson, token = issuer) =>
    call('POST', '/api/certificates/templates', { token, json: { templateName: 'T', templateJson } });

  const saved = await save({ objects: [{ type: 'Image', src }, { type: 'Group', objects: [{ type: 'Image', src }] }] });
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  assert.equal(saved.body.uploadedAssets, 1);

  const url = `/api/certificates/templates/${saved.body.template.id}`;
  const loaded = await call('GET', url, { token: issuer });
  const imageUrl = loaded.body.template.templateJson.objects[0].src;
  const image = await call('GET', imageUrl);
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.deepEqual(image.body, png);

  const resaved = await save(loaded.body.template.templateJson);
  assert.equal(resaved.body.uploadedAssets, 0);
  const imagePath = imageUrl.split('?')[0];
  assert.equal(resaved.body.template.templateJson.objects[0].src.split('?')[0], imagePath);

  const otherToken = new URL((await save({ objects: [{ type: 'Image', src }] })).body.template.templateJson.objects[0].src).search;
  const denied = await Promise.all([
    call('GET', imagePath),
    call('GET', `${imagePath}?token=junk`),
    call('GET', `${imagePath}?token=${issuer}`),
    call('GET', `${imagePath}${otherToken}`),
    call('GET', '/api/certificates', { token: new URL(imageUrl).searchParams.get('token') }),
    save({ objects: [{ type: 'Image', src: imageUrl }] }, stranger),
  ]);
  assert.deepEqual(denied.map((r) => r.status), [401, 401, 401, 401, 401, 403]);

  assert.equal((await call('GET', url, { token: stranger })).status, 403);
  assert.equal((await save({ objects: [] })).status, 400);
  assert.equal((await save({ objects: [{ type: 'Image', src: 'https://evil.example/x.png' }] })).status, 400);
  assert.equal((await save({ objects: [{ type: 'Image', src: 'data:image/png;base64,aGVsbG8gd29ybGQgaGVsbG8=' }] })).status, 400);
});
