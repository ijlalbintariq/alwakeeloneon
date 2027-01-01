-- Public legal source discovery only. No legal records or private grants change.
BEGIN;
CREATE OR REPLACE FUNCTION desktop_shared.vector_hits(q public.halfvec)
RETURNS TABLE(judgment_id uuid,chunk_text text,score double precision)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public
SET ivfflat.probes=16 SET hnsw.ef_search=150 AS $$
 SELECT candidate.id,candidate.chunk_text,candidate.similarity FROM (
   SELECT DISTINCT ON(j.id) j.id,c.chunk_text,(1-(c.embedding <=> q))::double precision AS similarity
   FROM (SELECT metadata,chunk_text,embedding FROM public.rag_chunks
     WHERE user_id='global-admin-judgments' AND metadata->>'sourceType'='judgment' AND embedding IS NOT NULL
     ORDER BY embedding <=> q LIMIT 80) c
   JOIN public.judgments j ON j.id::text=c.metadata->>'judgmentId'
   WHERE j.is_active AND j.canonical_judgment_id IS NULL AND j.text_status='own'
   ORDER BY j.id,c.embedding <=> q
 ) candidate ORDER BY candidate.similarity DESC,candidate.id LIMIT 30;
$$;
REVOKE ALL ON FUNCTION desktop_shared.vector_hits(public.halfvec) FROM PUBLIC;
GRANT USAGE ON SCHEMA desktop_shared TO awweb;
GRANT EXECUTE ON FUNCTION desktop_shared.vector_hits(public.halfvec) TO desktop_shared_reader,awweb;
REVOKE SELECT ON desktop_shared.rag_chunks,desktop_shared.rag_documents FROM desktop_shared_reader;
COMMIT;
