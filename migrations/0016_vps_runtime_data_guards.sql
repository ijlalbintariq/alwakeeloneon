DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'judgments'::regclass AND conname = 'judgments_active_report_year_check'
  ) THEN
    ALTER TABLE judgments ADD CONSTRAINT judgments_active_report_year_check CHECK (
      is_active IS NOT TRUE OR (
        coalesce(year, 0) <= extract(year FROM CURRENT_DATE)
        AND coalesce(substring(upper(citation_string) from '^\s*(?:[A-Z][A-Z .()]*\s+)?((?:18|19|20)[0-9]{2})(?:\s|$)')::integer, 0)
          <= extract(year FROM CURRENT_DATE)
      )
    ) NOT VALID;
  END IF;
END $$;
ALTER TABLE judgments VALIDATE CONSTRAINT judgments_active_report_year_check;

ALTER TABLE ai_output_log
  ALTER COLUMN user_query SET NOT NULL,
  ALTER COLUMN response_time_ms SET NOT NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = 'style_memory_chunks'::regclass AND attname = 'embedding'
      AND NOT attisdropped AND format_type(atttypid, atttypmod) <> 'vector(1024)'
  ) THEN
    LOCK TABLE style_memory_chunks IN ACCESS EXCLUSIVE MODE;
    IF EXISTS (
      SELECT 1 FROM style_memory_chunks WHERE embedding IS NOT NULL AND vector_dims(embedding) <> 1024
    ) THEN
      RAISE EXCEPTION 'Style Memory chunks must be re-embedded before migration to 1024 dimensions';
    END IF;
    ALTER TABLE style_memory_chunks ALTER COLUMN embedding TYPE vector(1024) USING embedding::vector;
  END IF;
END $$;
