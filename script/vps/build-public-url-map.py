"""Read-only Neon snapshot and exact-source URL recovery; no AI requests."""
import collections,csv,io,json,os,subprocess,time
from datetime import datetime,timezone
from pathlib import Path
import psycopg

os.umask(0o077)
ROOT=Path('/opt/alwakeelo/url-compatibility');ROOT.mkdir(exist_ok=True,mode=0o700)
STATUS=ROOT/'status.json';CHECKPOINT=ROOT/'checkpoint.json'
PS=['/opt/alwakeelo/ps','-qAt','-v','ON_ERROR_STOP=1']
def sql(query,data=None):
 return subprocess.check_output(PS+(['-c',query] if data is not None else []),input=data if data is not None else query,text=True)
def save(path,value):
 tmp=path.with_suffix('.tmp');tmp.write_text(json.dumps(value,default=str,indent=2)+'\n');tmp.replace(path)
def status(stage,**counts):
 value=dict(stage=stage,at=datetime.now(timezone.utc).isoformat(),**counts);save(STATUS,value);print(json.dumps(value),flush=True)

def main():
 sql('''CREATE TABLE IF NOT EXISTS judgment_legacy_url_sources(
 id uuid PRIMARY KEY,citation text,title text,court text,text_status text,body_sha256 text,body_chars integer,source_updated_at timestamptz);
 CREATE INDEX IF NOT EXISTS legacy_url_sources_hash ON judgment_legacy_url_sources(body_sha256);
 CREATE TABLE IF NOT EXISTS judgment_public_body_fingerprints(
 id uuid PRIMARY KEY,body_sha256 text NOT NULL,body_chars integer NOT NULL,computed_at timestamptz NOT NULL DEFAULT now());
 CREATE INDEX IF NOT EXISTS judgment_public_body_hash ON judgment_public_body_fingerprints(body_sha256);
 CREATE TABLE IF NOT EXISTS judgment_legacy_url_map(
 legacy_id uuid PRIMARY KEY,target_id uuid REFERENCES judgments(id) ON DELETE SET NULL,
 status text NOT NULL CHECK(status IN ('verified','unavailable')),reason text NOT NULL,
 source_body_sha256 text,target_body_sha256 text,original_citation text,original_title text,original_court text,
 updated_at timestamptz NOT NULL DEFAULT now());
 CREATE INDEX IF NOT EXISTS legacy_url_target ON judgment_legacy_url_map(target_id);
 ''')
 checkpoint=json.loads(CHECKPOINT.read_text()) if CHECKPOINT.exists() else {}
 if not checkpoint.get('source_complete'):
  status('Snapshotting original public URL identities',last_id=checkpoint.get('last_id'))
  source=json.loads(Path('/opt/alwakeelo/cutover/source-env.json').read_text())['DATABASE_URL']
  with psycopg.connect(source,connect_timeout=12) as db:
   db.execute('SET TRANSACTION READ ONLY');db.execute("SET LOCAL statement_timeout='90s'")
   with db.cursor(name='legacy_url_snapshot') as cursor:
    cursor.execute('''SELECT id,citation_string,title,court_name_snapshot,text_status,
       CASE WHEN length(full_text)>200 THEN encode(sha256(convert_to(full_text,'UTF8')),'hex') END,
       coalesce(length(full_text),0),updated_at FROM judgments
       WHERE is_active AND id > %s::uuid ORDER BY id''',(checkpoint.get('last_id','00000000-0000-0000-0000-000000000000'),))
    while rows:=cursor.fetchmany(1000):
     payload=io.StringIO();writer=csv.writer(payload);writer.writerows(rows)
     sql('''CREATE TEMP TABLE legacy_url_batch AS SELECT id,citation,title,court,text_status,body_sha256,body_chars,source_updated_at FROM judgment_legacy_url_sources WITH NO DATA;
       COPY legacy_url_batch FROM STDIN WITH(FORMAT csv);
       INSERT INTO judgment_legacy_url_sources(id,citation,title,court,text_status,body_sha256,body_chars,source_updated_at) SELECT * FROM legacy_url_batch ON CONFLICT(id) DO UPDATE SET
       citation=excluded.citation,title=excluded.title,court=excluded.court,text_status=excluded.text_status,
       body_sha256=excluded.body_sha256,body_chars=excluded.body_chars,source_updated_at=excluded.source_updated_at;''',payload.getvalue())
     checkpoint['last_id']=str(rows[-1][0]);checkpoint['source_rows']=checkpoint.get('source_rows',0)+len(rows);save(CHECKPOINT,checkpoint)
     if checkpoint['source_rows']%10000==0:status('Snapshotting original public URL identities',source_rows=checkpoint['source_rows'])
  checkpoint['source_complete']=True;save(CHECKPOINT,checkpoint)
 status('Fingerprinting current public sources',source_rows=checkpoint.get('source_rows'))
 sql('''DELETE FROM judgment_public_body_fingerprints p WHERE NOT EXISTS(
 SELECT 1 FROM judgments j WHERE j.id=p.id AND j.is_active AND j.canonical_judgment_id IS NULL
 AND j.text_status='own' AND length(j.full_text)>200);''')
 sql('''INSERT INTO judgment_public_body_fingerprints(id,body_sha256,body_chars)
 SELECT id,encode(sha256(convert_to(full_text,'UTF8')),'hex'),length(full_text) FROM judgments
 WHERE is_active AND canonical_judgment_id IS NULL AND text_status='own' AND length(full_text)>200
 AND NOT EXISTS(SELECT 1 FROM judgment_public_body_fingerprints p WHERE p.id=judgments.id AND p.computed_at>=judgments.updated_at)
 ON CONFLICT(id) DO UPDATE SET body_sha256=excluded.body_sha256,body_chars=excluded.body_chars,computed_at=now();''')
 sql('''UPDATE judgment_legacy_url_map m SET status='unavailable',reason='source_changed_after_match',updated_at=now()
 WHERE m.reason='verified_case_heading' AND NOT EXISTS(SELECT 1 FROM judgment_public_body_fingerprints p
 WHERE p.id=m.target_id AND p.body_sha256=m.target_body_sha256);''')
 status('Building exact-source URL matches')
 sql('''WITH targets AS (
 SELECT s.id AS source_id,coalesce(same.id,canonical.id,by_body.id) AS target_id,
 CASE WHEN same.id IS NOT NULL THEN 'original_id_same_source'
      WHEN canonical.id IS NOT NULL THEN 'verified_canonical_same_source'
      WHEN by_body.id IS NOT NULL THEN 'recovered_id_exact_source' ELSE 'no_exact_source_yet' END AS reason
 FROM judgment_legacy_url_sources s
 LEFT JOIN judgment_public_body_fingerprints same ON same.id=s.id AND same.body_sha256=s.body_sha256
 LEFT JOIN judgments old ON old.id=s.id
 LEFT JOIN judgment_public_body_fingerprints canonical ON canonical.id=old.canonical_judgment_id AND canonical.body_sha256=s.body_sha256
 LEFT JOIN LATERAL(SELECT p.id FROM judgment_public_body_fingerprints p JOIN judgments j ON j.id=p.id
 WHERE p.body_sha256=s.body_sha256 AND j.is_active AND j.canonical_judgment_id IS NULL AND j.text_status='own'
 ORDER BY (j.id=s.id) DESC,j.id LIMIT 1) by_body ON same.id IS NULL AND canonical.id IS NULL
 ) INSERT INTO judgment_legacy_url_map(legacy_id,target_id,status,reason,source_body_sha256,target_body_sha256,original_citation,original_title,original_court)
 SELECT s.id,t.target_id,CASE WHEN t.target_id IS NULL THEN 'unavailable' ELSE 'verified' END,t.reason,
 s.body_sha256,p.body_sha256,s.citation,s.title,s.court FROM judgment_legacy_url_sources s
 JOIN targets t ON t.source_id=s.id LEFT JOIN judgment_public_body_fingerprints p ON p.id=t.target_id
 ON CONFLICT(legacy_id) DO UPDATE SET target_id=excluded.target_id,status=excluded.status,reason=excluded.reason,
 source_body_sha256=excluded.source_body_sha256,target_body_sha256=excluded.target_body_sha256,
 original_citation=excluded.original_citation,original_title=excluded.original_title,original_court=excluded.original_court,updated_at=now()
 WHERE judgment_legacy_url_map.reason<>'verified_case_heading' OR excluded.target_id IS NOT NULL;''')
 counts={state:int(count) for state,count in (line.split('|') for line in sql('SELECT status,count(*) FROM judgment_legacy_url_map GROUP BY status').splitlines())}
 reasons={state:int(count) for state,count in (line.split('|') for line in sql('SELECT reason,count(*) FROM judgment_legacy_url_map GROUP BY reason').splitlines())}
 status('Exact-source pass completed',counts=counts,reasons=reasons)

if __name__=='__main__':
 try:main()
 except Exception as exc:status('Failed; checkpoint preserved',error=type(exc).__name__);raise SystemExit(1)
