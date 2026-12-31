"""Apply the reviewed source-hash plan using the existing guarded importer.

Back up affected records first. A redirect is written only when the exact retained
original is now the active canonical target. No approximate case matching here.
"""
import gzip
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import uuid
import psycopg
from psycopg.types.json import Jsonb

os.umask(0o077)
BASE=Path('/opt/alwakeelo');WORK=BASE/'archive-import/saved-report-import'
NAMESPACE=uuid.UUID('ce6997a5-9c93-4bec-9124-414f4e65d86f')
name=sys.argv[1] if len(sys.argv)>1 else 'legacy-originals.jsonl.gz'
assert name in ('legacy-originals.jsonl.gz','legacy-native-originals.jsonl.gz')
with gzip.open(WORK/name,'rt',encoding='utf8') as source:rows=[json.loads(line) for line in source]
for row in rows:
    assert hashlib.sha256(row['text'].encode()).hexdigest()==row['content_hash']==row['evidence']['originalBodySha256']
host=subprocess.check_output(['docker','inspect','-f','{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}','alwakeelo-pg'],text=True).strip()
options=dict(host=host,dbname='alwakeelo',user='postgres',password=(BASE/'db.env').read_text().splitlines()[0].split('=',1)[1])
ids=[uuid.uuid5(NAMESPACE,row['key']) for row in rows]
with psycopg.connect(**options) as db:
    db.execute('CREATE SCHEMA IF NOT EXISTS url_recovery_backup_20261230')
    db.execute('CREATE TABLE IF NOT EXISTS url_recovery_backup_20261230.judgments_before AS SELECT * FROM judgments WHERE false')
    db.execute('INSERT INTO url_recovery_backup_20261230.judgments_before SELECT j.* FROM judgments j WHERE j.id=ANY(%s) AND NOT EXISTS(SELECT 1 FROM url_recovery_backup_20261230.judgments_before b WHERE b.id=j.id)',(ids,))
env=os.environ.copy();env['PYTHONPATH']=str(BASE/'archive-import/neon-recovery')+':'+str(BASE/'archive-import/neon-recovery/deps')
subprocess.run([str(BASE/'venv/bin/python'),str(WORK/'import.py'),name],env=env,check=True)
linked=0;held=[]
with psycopg.connect(**options) as db:
    for row,target in zip(rows,ids):
        current=db.execute("SELECT full_text FROM judgments WHERE id=%s AND is_active AND text_status='own' AND canonical_judgment_id IS NULL",(target,)).fetchone()
        if not current or current[0]!=row['text']:
            held.append(row['evidence']['legacyId']);continue
        old=db.execute('SELECT body_sha256 FROM judgment_legacy_url_sources WHERE id=%s',(row['evidence']['legacyId'],)).fetchone()
        if not old or old[0]!=row['content_hash']:raise ValueError('Historical source hash no longer agrees')
        db.execute("""UPDATE judgment_legacy_url_map SET target_id=%s,status='verified',reason='retained_original_exact_body_recovered',
          source_body_sha256=%s,target_body_sha256=%s,proof=%s,updated_at=now() WHERE legacy_id=%s AND status='unavailable'""",
          (target,row['content_hash'],row['content_hash'],Jsonb(row['evidence']),row['evidence']['legacyId']))
        linked+=1
result=dict(exact_original_targets=linked,source_quality_or_existing_body_held=held)
(BASE/'url-recovery-job'/('native-original-apply.json' if name=='legacy-native-originals.jsonl.gz' else 'original-apply.json')).write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps(result))
