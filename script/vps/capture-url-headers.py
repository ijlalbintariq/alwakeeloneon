"""Freeze historical headings for local, repeatable URL checks; no runtime Neon dependency."""
import csv,io,json,importlib.util,base64
from pathlib import Path
import psycopg
spec=importlib.util.spec_from_file_location('map_builder','/opt/alwakeelo/build-public-url-map.py')
base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base)
ROOT=base.ROOT;checkpoint=json.loads(base.CHECKPOINT.read_text())
base.sql('''ALTER TABLE judgment_legacy_url_sources ADD COLUMN IF NOT EXISTS source_opening text;
ALTER TABLE judgment_legacy_url_map ADD COLUMN IF NOT EXISTS proof jsonb NOT NULL DEFAULT '{}'::jsonb;''')
if checkpoint.get('historical_headers_complete'):
 print('Historical source snapshot already complete. No Neon connection needed.')
 raise SystemExit(0)
source=json.loads(Path('/opt/alwakeelo/cutover/source-env.json').read_text())['DATABASE_URL']
with psycopg.connect(source,connect_timeout=12) as db:
 db.execute('SET TRANSACTION READ ONLY');db.execute("SET LOCAL statement_timeout='90s'")
 if not checkpoint.get('inactive_complete'):
  base.status('Including previously retired historical URLs')
  with db.cursor(name='inactive_url_snapshot') as cursor:
   cursor.execute('''SELECT id,citation_string,title,court_name_snapshot,text_status,
     CASE WHEN length(full_text)>200 THEN encode(sha256(convert_to(full_text,'UTF8')),'hex') END,
     coalesce(length(full_text),0),updated_at FROM judgments
     WHERE NOT is_active AND id>%s::uuid ORDER BY id''',(checkpoint.get('inactive_last_id','00000000-0000-0000-0000-000000000000'),))
   while rows:=cursor.fetchmany(1000):
    output=io.StringIO();csv.writer(output).writerows(rows)
    base.sql('''CREATE TEMP TABLE inactive_url_batch AS SELECT id,citation,title,court,text_status,body_sha256,body_chars,source_updated_at FROM judgment_legacy_url_sources WITH NO DATA;
    COPY inactive_url_batch FROM STDIN WITH(FORMAT csv);
    INSERT INTO judgment_legacy_url_sources(id,citation,title,court,text_status,body_sha256,body_chars,source_updated_at)
    SELECT * FROM inactive_url_batch ON CONFLICT(id) DO NOTHING;''',output.getvalue())
    checkpoint['inactive_last_id']=str(rows[-1][0]);checkpoint['inactive_rows']=checkpoint.get('inactive_rows',0)+len(rows);base.save(base.CHECKPOINT,checkpoint)
  checkpoint['inactive_complete']=True;base.save(base.CHECKPOINT,checkpoint)
 base.status('Freezing headings from byte-identical local copies')
 base.sql('''WITH copies AS (SELECT DISTINCT ON(p.body_sha256) p.body_sha256,j.full_text
 FROM judgment_public_body_fingerprints p JOIN judgments j ON j.id=p.id
 WHERE j.is_active AND j.canonical_judgment_id IS NULL AND j.text_status='own'
 AND (j.updated_at<=p.computed_at OR encode(sha256(convert_to(j.full_text,'UTF8')),'hex')=p.body_sha256)
 ORDER BY p.body_sha256,p.id)
 UPDATE judgment_legacy_url_sources s SET source_opening=left(c.full_text,16000)
 FROM copies c WHERE s.body_sha256=c.body_sha256 AND s.source_opening IS NULL;''')
 ids=base.sql('SELECT id FROM judgment_legacy_url_sources WHERE source_opening IS NULL AND body_chars>200 ORDER BY id').splitlines()
 base.status('Capturing only unmatched original headings',unmatched_headers=len(ids))
 for start in range(0,len(ids),250):
  rows=db.execute('SELECT id,left(full_text,16000) FROM judgments WHERE id=ANY(%s::uuid[])',(ids[start:start+250],)).fetchall()
  output=io.StringIO();csv.writer(output).writerows((row[0],base64.b64encode((row[1] or '').encode()).decode()) for row in rows)
  base.sql('''CREATE TEMP TABLE old_header_batch(id uuid,opening text);
  COPY old_header_batch FROM STDIN WITH(FORMAT csv);
  UPDATE judgment_legacy_url_sources s SET source_opening=convert_from(decode(b.opening,'base64'),'UTF8') FROM old_header_batch b WHERE s.id=b.id;''',output.getvalue())
  if start%2500==0:base.status('Capturing only unmatched original headings',completed=min(start+250,len(ids)),total=len(ids))
checkpoint['historical_headers_complete']=True;base.save(base.CHECKPOINT,checkpoint)
base.status('Historical source snapshot frozen; future checks use VPS data only',active=checkpoint.get('source_rows'),retired=checkpoint.get('inactive_rows'))
