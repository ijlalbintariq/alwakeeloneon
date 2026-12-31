-- Independent citation precomputation tables.
-- New tables only. No existing table, column or grant is changed.

BEGIN;

CREATE TABLE IF NOT EXISTS citation_precompute_runs (
  id bigserial PRIMARY KEY,
  mode text NOT NULL CHECK (mode IN ('dry-run', 'apply')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  targets integer NOT NULL DEFAULT 0,
  confirmed integer NOT NULL DEFAULT 0,
  unconfirmed integer NOT NULL DEFAULT 0,
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS citation_precomputed_incoming (
  link_id integer PRIMARY KEY,
  run_id bigint REFERENCES citation_precompute_runs(id) ON DELETE SET NULL,
  target_judgment_id uuid NOT NULL,
  source_judgment_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('confirmed', 'unconfirmed')),
  reason text NOT NULL,
  citation_type text NOT NULL,
  treatment text NOT NULL DEFAULT '',
  citation_text text NOT NULL,
  context_excerpt text,
  citing_citation text,
  citing_title text,
  citing_court text,
  computed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS citation_precomputed_incoming_target_idx
  ON citation_precomputed_incoming (target_judgment_id, status);

CREATE INDEX IF NOT EXISTS citation_precomputed_incoming_source_idx
  ON citation_precomputed_incoming (source_judgment_id);

COMMIT;
