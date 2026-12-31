-- Record future public-library changes regardless of their intake path.
-- This does not approve records or enqueue the unchanged historical corpus.
BEGIN;
CREATE TABLE IF NOT EXISTS source_publication_outbox(
  judgment_id uuid PRIMARY KEY REFERENCES judgments(id) ON DELETE CASCADE,
  requested_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL
);
GRANT SELECT ON source_publication_outbox TO awweb;
CREATE OR REPLACE FUNCTION enqueue_public_judgment_source() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF TG_OP='UPDATE' AND
    ROW(NEW.title,NEW.citation_string,NEW.court_id,NEW.court_name_snapshot,NEW.decision_date,
        NEW.pdf_url,NEW.full_text,NEW.text_status,NEW.is_active,NEW.canonical_judgment_id)
    IS NOT DISTINCT FROM
    ROW(OLD.title,OLD.citation_string,OLD.court_id,OLD.court_name_snapshot,OLD.decision_date,
        OLD.pdf_url,OLD.full_text,OLD.text_status,OLD.is_active,OLD.canonical_judgment_id)
  THEN RETURN NEW; END IF;
  INSERT INTO public.source_publication_outbox(judgment_id,reason)
    VALUES(NEW.id,CASE WHEN TG_OP='INSERT' THEN 'new_source' ELSE 'source_revision' END)
    ON CONFLICT(judgment_id) DO UPDATE SET requested_at=now(),reason=excluded.reason;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION enqueue_public_judgment_source() FROM PUBLIC;
DROP TRIGGER IF EXISTS public_judgment_source_changed ON judgments;
CREATE TRIGGER public_judgment_source_changed AFTER INSERT OR UPDATE OF
  title,citation_string,court_id,court_name_snapshot,decision_date,pdf_url,full_text,
  text_status,is_active,canonical_judgment_id ON judgments
  FOR EACH ROW EXECUTE FUNCTION enqueue_public_judgment_source();
COMMIT;
