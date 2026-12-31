-- Run inside a transaction and verify counts before COMMIT. These rows were
-- deliberately quarantined; restore only after reviewing their source quality.
BEGIN;
ALTER TABLE statutes DROP CONSTRAINT IF EXISTS statutes_ppc_no_civil_orders;
ALTER TABLE statutes DROP CONSTRAINT IF EXISTS statutes_crpc_no_unsupported_497a;
INSERT INTO statutes SELECT (jsonb_populate_record(NULL::statutes,q.snapshot)).*
 FROM statute_quality_quarantine q ON CONFLICT(id) DO NOTHING;
INSERT INTO rag_documents SELECT (jsonb_populate_record(NULL::rag_documents,d)).*
 FROM statute_quality_quarantine q CROSS JOIN LATERAL jsonb_array_elements(q.rag_documents_snapshot) d
 ON CONFLICT(id) DO NOTHING;
INSERT INTO rag_chunks SELECT (jsonb_populate_record(NULL::rag_chunks,c)).*
 FROM statute_quality_quarantine q CROSS JOIN LATERAL jsonb_array_elements(q.rag_chunks_snapshot) c
 ON CONFLICT(id) DO NOTHING;
SELECT count(*) AS restored_records FROM statutes WHERE id IN (SELECT id FROM statute_quality_quarantine);
ROLLBACK;
