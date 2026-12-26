-- Candidate retrieval only. The application verifies each match against the judgment header.
CREATE INDEX IF NOT EXISTS idx_judgments_reported_header_trgm
ON judgments USING gin (
  (regexp_replace(upper(left(substring(left(full_text, 16000) from '(?i)reported[[:space:]]+as[[:space:]]*:.*'), 1024)), '[^A-Z0-9]', '', 'g')) gin_trgm_ops
)
WHERE is_active AND text_status = 'own' AND canonical_judgment_id IS NULL;
