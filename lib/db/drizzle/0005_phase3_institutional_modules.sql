-- 0005_phase3_institutional_modules.sql
-- Phase 3 institutional breadth: Use of Collections, Collections Review, Conservation Treatments,
-- Insurance & Indemnity Policies, Emergency Plans, and Archival Reproduction Masters.

CREATE SEQUENCE IF NOT EXISTS seq_collection_use START 1;
CREATE SEQUENCE IF NOT EXISTS seq_collection_review START 1;
CREATE SEQUENCE IF NOT EXISTS seq_conservation_treatment START 1;
CREATE SEQUENCE IF NOT EXISTS seq_reproduction START 1;

CREATE TABLE IF NOT EXISTS collection_uses (
  id SERIAL PRIMARY KEY,
  use_number TEXT NOT NULL UNIQUE,
  artwork_id INTEGER NOT NULL REFERENCES artworks(id) ON DELETE CASCADE,
  use_type TEXT NOT NULL,
  requester_name TEXT NOT NULL,
  requester_org TEXT,
  purpose TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested',
  requested_by_user_id INTEGER,
  approved_by TEXT,
  approved_by_user_id INTEGER,
  restrictions TEXT,
  output_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_collection_uses_artwork ON collection_uses(artwork_id);

CREATE TABLE IF NOT EXISTS collection_reviews (
  id SERIAL PRIMARY KEY,
  review_number TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  scope TEXT NOT NULL,
  criteria_methodology TEXT NOT NULL,
  assessor_name TEXT NOT NULL,
  review_date TEXT NOT NULL,
  artwork_id INTEGER REFERENCES artworks(id) ON DELETE SET NULL,
  significance_summary TEXT,
  recommendation TEXT NOT NULL DEFAULT 'retain',
  action_owner TEXT,
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'planned',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS conservation_treatments (
  id SERIAL PRIMARY KEY,
  treatment_number TEXT NOT NULL UNIQUE,
  artwork_id INTEGER NOT NULL REFERENCES artworks(id) ON DELETE CASCADE,
  condition_report_id INTEGER REFERENCES condition_reports(id) ON DELETE SET NULL,
  proposed_by TEXT NOT NULL,
  proposed_by_user_id INTEGER,
  authorized_by TEXT,
  authorized_by_user_id INTEGER,
  practitioner_name TEXT NOT NULL,
  method_and_materials TEXT NOT NULL,
  risk_notes TEXT,
  start_date TEXT,
  completion_date TEXT,
  cost_amount NUMERIC(14, 2),
  currency TEXT NOT NULL DEFAULT 'AED',
  outcome_notes TEXT,
  next_review_date TEXT,
  status TEXT NOT NULL DEFAULT 'proposed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_conservation_treatments_artwork ON conservation_treatments(artwork_id);

CREATE TABLE IF NOT EXISTS insurance_policies (
  id SERIAL PRIMARY KEY,
  policy_number TEXT NOT NULL UNIQUE,
  insurer_name TEXT NOT NULL,
  insured_party TEXT NOT NULL,
  coverage_type TEXT NOT NULL DEFAULT 'all_risks',
  coverage_amount NUMERIC(14, 2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'AED',
  deductible_amount NUMERIC(14, 2),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  territory TEXT,
  exclusions TEXT,
  document_url TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS emergency_plans (
  id SERIAL PRIMARY KEY,
  plan_code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '1.0',
  location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  risk_assessment_summary TEXT NOT NULL,
  salvage_instructions TEXT NOT NULL,
  emergency_contacts_json TEXT,
  last_drill_date TEXT,
  next_review_date TEXT,
  offsite_copy_location TEXT,
  owner_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reproduction_records (
  id SERIAL PRIMARY KEY,
  reproduction_number TEXT NOT NULL UNIQUE,
  artwork_id INTEGER NOT NULL REFERENCES artworks(id) ON DELETE CASCADE,
  media_asset_id INTEGER REFERENCES media_assets(id) ON DELETE SET NULL,
  master_filename TEXT NOT NULL,
  master_sha256 TEXT,
  creator_photographer TEXT NOT NULL,
  creation_date TEXT NOT NULL,
  rights_owner TEXT NOT NULL,
  license_terms TEXT,
  permitted_uses TEXT,
  expiry_date TEXT,
  credit_line TEXT,
  status TEXT NOT NULL DEFAULT 'master_archived',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_reproduction_records_artwork ON reproduction_records(artwork_id);
