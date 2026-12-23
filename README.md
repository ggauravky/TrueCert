# TrueCert

TrueCert is a production-ready full-stack SaaS application for secure digital certificate issuance and public verification.

## Core Capabilities

- JWT-based issuer authentication
- Certificate creation with unique certificate IDs
- Keyed (HMAC-SHA256) tamper detection signature
- QR generation mapped to public verification URLs
- Drag-and-drop certificate studio with reusable templates
- PDF generation, stored privately in Cloudinary
- Public verify route with revocation and expiry handling
- Scan analytics with device/browser/location metadata
- Screenshot-resistance helpers (dynamic watermark, right-click and shortcut hardening, protected viewer)
- Responsive, modern React dashboard and landing pages

## Tech Stack

- Frontend: React, Vite, Tailwind CSS, React Router DOM, Axios, Framer Motion, Recharts, React Icons, React Share
- Backend: Node.js, Express.js, node-postgres (`pg`)
- Database: Neon Postgres
- Storage: Cloudinary
- Deploy: Vercel (frontend), Render (backend)

## Folder Structure

```text
./
  frontend/
  backend/
  README.md
  .gitignore
  render.yaml
```

## Environment Variables

### Backend (.env)

Use [backend/.env.example](backend/.env.example).

```env
PORT=5000
# Neon pooled connection (host contains "-pooler"), used by the API
DATABASE_URL=
# Neon direct connection, used by migrations
DATABASE_URL_UNPOOLED=
# Disposable Neon branch, used only by `npm test`
TEST_DATABASE_URL=
# At least 32 random characters each. Changing CERT_SIGNING_SECRET makes every issued certificate look tampered.
JWT_SECRET=
CERT_SIGNING_SECRET=
# Cloudinary. Leave empty in development to store files in backend/.storage instead.
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
FRONTEND_URL=http://localhost:5173
PDF_ACCESS_TOKEN_TTL_MINUTES=10
```

### Frontend (.env)

Use [frontend/.env.example](frontend/.env.example).

```env
VITE_API_BASE_URL=http://localhost:5000/api
```

## Local Development

### 1. Install Dependencies

```bash
cd backend
npm install

cd ../frontend
npm install
```

### 2. Configure Environment

- Create backend `.env` from `backend/.env.example`
- Create frontend `.env` from `frontend/.env.example`
- Without Cloudinary keys, development stores files in `backend/.storage`

Create or update the database tables (safe to run again; only new files in `backend/db/migrations` are applied):

```bash
cd backend
npm run migrate
```

### 3. Run Backend

```bash
cd backend
npm run dev
```

### 4. Run Frontend

```bash
cd frontend
npm run dev
```

Frontend default: `http://localhost:5173`
Backend default: `http://localhost:5000`

## API Route Documentation

Base URL: `/api`

### Auth

- `POST /auth/register`
  - body: `name`, `email`, `password`, `organization`
  - response: `token`, `user`

- `POST /auth/login`
  - body: `email`, `password`
  - response: `token`, `user`

- `GET /auth/me`
  - auth: Bearer token
  - response: authenticated `user`

### Certificates

- `POST /certificates/prepare`
  - auth: Bearer token
  - body: `certificateId` (optional)
  - response: `certificateId`, `verificationUrl`, `qrDataUrl`, so the studio can draw the real ID and QR

- `POST /certificates`
  - auth: Bearer token
  - content-type: `multipart/form-data`
  - fields:
    - `candidateName`, `courseName`, `issueDate` (`YYYY-MM-DD`)
    - `certificateId`, `certificateTitle`, `issuerName`, `expiryDate`, `grade`, `description` (optional)
    - `templateId`, `templateName` (optional)
    - `generatedImage` file: the certificate drawn in the studio (optional)
    - `logo`, `signature` files: used by the built-in layout when there is no `generatedImage` (optional)
  - creates the certificate and stores its PDF

- `GET /certificates/templates`, `GET /certificates/templates/:templateId`, `POST /certificates/templates`
  - auth: Bearer token
  - lists, loads and saves studio templates; embedded images are moved to storage

- `GET /certificates`
  - auth: Bearer token
  - query: `search` (optional)
  - response: all issuer certificates

- `GET /certificates/summary/dashboard`
  - auth: Bearer token
  - response:
    - `totalCertificates`
    - `activeCertificates`
    - `revokedCertificates`
    - `expiredCertificates`
    - `totalScans`
    - `lastIssuedCertificate`
    - `recentActivity`

- `GET /certificates/:certificateId`
  - auth: Bearer token
  - response: specific certificate

- `PATCH /certificates/:certificateId/revoke`
  - auth: Bearer token
  - response: revoked certificate record

### Verification

- `GET /verify/:certificateId`
  - public route
  - logs scan metadata (once per `sessionId`) and returns verification payload
  - returns:
    - certificate fields
    - `verification.isAuthentic`
    - `verification.message`

- `GET /verify/:certificateId/pdf?token=<signed>&sessionId=<optional>`
  - public route with signed short-lived token
  - validates token type, certificate match, token freshness, and optional session binding
  - streams the certificate PDF if valid

- `GET /verify/:certificateId/qr`
  - public route, returns the verification QR as PNG

### Analytics

- `GET /analytics`
  - auth: Bearer token
  - returns:
    - `totalScans`
    - `scansPerDay`
    - `topCertificates`
    - `recentScans`

## Security Implemented

- `helmet` hardening for HTTP headers
- rate limiting (`express-rate-limit`)
- endpoint-level limiters for auth, issue, and verify flows
- JWT auth middleware
- bcrypt password hashing
- HMAC-SHA256 certificate signature check, keyed with `CERT_SIGNING_SECRET`
- parameterized SQL and input validation on every write
- private file storage; PDFs are only served through the API
- signed short-lived PDF access tokens with optional session binding
- uploaded image binary signature verification (PNG/JPEG/WEBP)
- CORS allowlist from `FRONTEND_URL`
- Screenshot-resistance enhancements in verification UI

## Deployment Notes

### Frontend to Vercel

- Root: `frontend`
- Build command: `npm run build`
- Output directory: `dist`
- Add env var: `VITE_API_BASE_URL=https://<render-backend-domain>/api`
- `frontend/vercel.json` already rewrites client routes to `index.html`

### Backend to Render

- Use `render.yaml` at repo root
- Service root directory: `backend`
- Add production env vars in Render dashboard
- Ensure `FRONTEND_URL` equals deployed Vercel domain

### Neon Postgres

- Set `DATABASE_URL` to the pooled connection string
- Run `npm run migrate` from `backend` with `DATABASE_URL_UNPOOLED` set before deploying code that needs new tables

### Cloudinary

- Copy the cloud name, API key and API secret from the Cloudinary console
- Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET`
- Files go in the `truecert/` folder as `authenticated` raw assets, so their Cloudinary URLs do not open without a signature

## Build Validation

Run after configuration:

```bash
cd frontend
npm run build

cd ../backend
npm run check
npm test   # needs TEST_DATABASE_URL
```
