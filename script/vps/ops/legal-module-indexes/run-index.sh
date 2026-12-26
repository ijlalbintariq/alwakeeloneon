#!/bin/bash
set -euo pipefail
umask 077
cd /opt/alwakeelo/legal-module-indexes
if [[ ${1:-} != --load-existing ]]; then
  web="web-$(cat /opt/alwakeelo/service.id)"
  docker exec -i "$web" node --env-file=/run/aw.env --import tsx --input-type=module \
    < export-verified-reports.mjs > verified-reports.jsonl.tmp
  mv verified-reports.jsonl.tmp verified-reports.jsonl
  /opt/alwakeelo/venv/bin/python index.py
fi
{
cat <<'SQL'
BEGIN;
CREATE TEMP TABLE imported_judges (judgment_id uuid, judge_name text, court_name text, year integer) ON COMMIT DROP;
COPY imported_judges FROM STDIN;
SQL
/opt/alwakeelo/venv/bin/python pg-copy-text.py judges.csv
printf '\\.\n'
cat <<'SQL'
INSERT INTO judge_case_links (judgment_id,judge_name,court_name,year)
SELECT DISTINCT i.judgment_id,i.judge_name,i.court_name,i.year FROM imported_judges i
JOIN judgments j ON j.id=i.judgment_id AND j.is_active AND j.text_status='own' AND j.canonical_judgment_id IS NULL
WHERE NOT EXISTS(SELECT 1 FROM judge_case_links p WHERE p.judgment_id=i.judgment_id AND p.judge_name=i.judge_name);
CREATE TEMP TABLE imported_edges (source_id uuid,target_id uuid,citation_type text,treatment text,context_excerpt text,citation_text text,start_offset integer) ON COMMIT DROP;
COPY imported_edges FROM STDIN;
SQL
/opt/alwakeelo/venv/bin/python pg-copy-text.py edges.csv
printf '\\.\n'
cat <<'SQL'
INSERT INTO citation_links (source_judgment_id,target_judgment_id,citation_type,treatment,context_excerpt,citation_text,start_offset)
SELECT i.source_id,i.target_id,i.citation_type,i.treatment,i.context_excerpt,i.citation_text,i.start_offset
FROM imported_edges i
JOIN judgments s ON s.id=i.source_id AND s.is_active AND s.text_status='own' AND s.canonical_judgment_id IS NULL
JOIN judgments t ON t.id=i.target_id AND t.is_active AND t.text_status='own' AND t.canonical_judgment_id IS NULL
WHERE i.source_id<>i.target_id
  AND NOT EXISTS (
    SELECT 1 FROM citation_links existing
    WHERE existing.source_judgment_id=i.source_id AND existing.target_judgment_id=i.target_id
  )
ON CONFLICT DO NOTHING;
COMMIT;
ANALYZE judge_case_links;
ANALYZE citation_links;
SELECT 'judge links',count(*) FROM judge_case_links UNION ALL SELECT 'citation links',count(*) FROM citation_links;
SQL
} | /opt/alwakeelo/ps
