create table users (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 100),
  email text not null unique check (email = lower(email)),
  password_hash text not null,
  role text not null default 'issuer' check (role in ('admin', 'issuer')),
  organization text not null check (char_length(organization) between 1 and 140),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table certificate_templates (
  id uuid primary key default gen_random_uuid(),
  template_name text not null check (char_length(template_name) between 1 and 120),
  template_json jsonb not null,
  created_by uuid not null references users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index certificate_templates_created_by_idx
  on certificate_templates (created_by, updated_at desc);

create table certificates (
  id uuid primary key default gen_random_uuid(),
  certificate_id text not null unique check (certificate_id ~ '^[A-Z0-9_-]{6,64}$'),
  candidate_name text not null,
  certificate_title text not null,
  course_name text not null,
  issue_date date not null,
  expiry_date date,
  issuer_name text not null,
  organization text not null default '',
  grade text not null default '',
  description text not null default '',
  status text not null default 'active' check (status in ('active', 'revoked')),
  revoked_at timestamptz,
  hash_signature text not null,
  pdf_key text not null,
  render_source text not null check (render_source in ('premium', 'canvas')),
  template_id uuid references certificate_templates (id) on delete set null,
  template_name text not null default '',
  created_by uuid not null references users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expiry_date is null or expiry_date >= issue_date),
  check ((status = 'revoked') = (revoked_at is not null))
);

create index certificates_created_by_idx on certificates (created_by, created_at desc);
create index certificates_template_id_idx on certificates (template_id);

create table scan_logs (
  id bigint generated always as identity primary key,
  certificate_id uuid not null references certificates (id) on delete cascade,
  session_id text,
  ip_address text not null default 'Unknown',
  device text not null default 'Unknown',
  browser text not null default 'Unknown',
  country text not null default 'Unknown',
  city text not null default 'Unknown',
  scanned_at timestamptz not null default now(),
  -- One browser session counts as one scan; null sessions never conflict.
  unique (certificate_id, session_id)
);

create index scan_logs_certificate_scanned_idx on scan_logs (certificate_id, scanned_at desc);
