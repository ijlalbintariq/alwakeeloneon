CREATE TABLE IF NOT EXISTS judgment_saved_notes (
 judgment_id uuid PRIMARY KEY,source_sha256 text,state text NOT NULL,
 note jsonb,flags jsonb NOT NULL,quote_matches jsonb NOT NULL,updated_at text,error text
);
CREATE TABLE IF NOT EXISTS citation_audit_proposals (
 id text PRIMARY KEY,kind text NOT NULL,state text NOT NULL,input jsonb NOT NULL,
 proposal jsonb,evidence_checked jsonb,error text
);
CREATE TABLE IF NOT EXISTS research_job_status (
 job text PRIMARY KEY,states jsonb NOT NULL,attempts integer NOT NULL,accounted_usd numeric NOT NULL,
 snapshot text NOT NULL,synced_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON judgment_saved_notes,citation_audit_proposals,research_job_status TO awweb;
ALTER TABLE judgment_saved_notes ALTER COLUMN source_sha256 DROP NOT NULL;
