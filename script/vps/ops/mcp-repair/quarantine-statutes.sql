BEGIN;
CREATE TABLE IF NOT EXISTS statute_quality_quarantine (
 id integer PRIMARY KEY, reason text NOT NULL, snapshot jsonb NOT NULL,
 rag_documents_snapshot jsonb NOT NULL, rag_chunks_snapshot jsonb NOT NULL,
 checked_source text NOT NULL, quarantined_at timestamptz NOT NULL DEFAULT now()
);
CREATE TEMP TABLE bad_statute_ids ON COMMIT DROP AS
 SELECT id,CASE WHEN id BETWEEN 7083 AND 7089
 THEN 'Unsupported abbreviated CrPC bail summary; originals 4030-4036 remain available. 497A is unsupported; 496/500/501 contain wrong headings or rules.'
 ELSE 'PPC table-of-contents fragment misparsed as a civil Order D Rule provision; original PPC sections remain available.' END AS reason
 FROM statutes WHERE id BETWEEN 7083 AND 7089
 OR (short_title='Pakistan Penal Code, 1860' AND section ILIKE 'Order%Rule%');
DO $$ BEGIN
 IF (SELECT count(*) FROM bad_statute_ids) <> 212 THEN RAISE EXCEPTION 'Unexpected quarantine scope'; END IF;
 IF NOT EXISTS(SELECT 1 FROM statutes WHERE id=4031 AND section='497' AND length(description)>1000) THEN RAISE EXCEPTION 'Original CrPC missing'; END IF;
END $$;
INSERT INTO statute_quality_quarantine(id,reason,snapshot,rag_documents_snapshot,rag_chunks_snapshot,checked_source)
 SELECT s.id,b.reason,to_jsonb(s),
 coalesce((SELECT jsonb_agg(to_jsonb(d)) FROM rag_documents d WHERE d.user_id='global-admin-statute-sections' AND d.source_document_id=s.id),'[]'),
 coalesce((SELECT jsonb_agg(to_jsonb(c)) FROM rag_chunks c WHERE c.user_id='global-admin-statute-sections' AND c.metadata->>'sourceType'='statute' AND c.metadata->>'statuteId'=s.id::text),'[]'),
 'Pakistan Code CrPC official PDF (last amended 2017-02-16), pp.174-176; local original-text CrPC 4030-4036; original PPC catalogue'
 FROM statutes s JOIN bad_statute_ids b USING(id);
DELETE FROM rag_chunks WHERE user_id='global-admin-statute-sections' AND metadata->>'sourceType'='statute'
 AND metadata->>'statuteId' IN (SELECT id::text FROM bad_statute_ids);
DELETE FROM rag_documents WHERE user_id='global-admin-statute-sections' AND source_document_id IN (SELECT id FROM bad_statute_ids);
DELETE FROM statutes WHERE id IN (SELECT id FROM bad_statute_ids);
SELECT count(*) AS quarantined_provisions FROM statute_quality_quarantine;
COMMIT;
