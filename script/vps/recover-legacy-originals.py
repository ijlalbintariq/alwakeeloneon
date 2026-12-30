"""Checkpointed read-only recovery of unmatched original public judgment bodies.

No production judgment writes, migration reruns, embeddings or paid AI calls.
Credentials are read on the VPS and never printed or copied into the export.
"""
import datetime
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import subprocess

import psycopg

os.umask(0o077)
ROOT = Path('/opt/alwakeelo/url-recovery-job')
ROOT.mkdir(mode=0o700, exist_ok=True)
PS = ['/opt/alwakeelo/ps', '-qAt', '-v', 'ON_ERROR_STOP=1']


def main():
    raw = subprocess.check_output(PS, input="""SELECT json_build_object('id',s.id,'snapshot_sha',s.body_sha256,
      'snapshot_status',s.text_status,'snapshot_chars',s.body_chars)
      FROM judgment_legacy_url_sources s JOIN judgment_legacy_url_map m ON m.legacy_id=s.id
      WHERE m.status='unavailable' ORDER BY s.id;""", text=True)
    records = [json.loads(line) for line in raw.splitlines() if line.strip()]
    with sqlite3.connect(ROOT / 'originals.sqlite3') as local:
        local.executescript('''PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
          CREATE TABLE IF NOT EXISTS originals(id TEXT PRIMARY KEY,snapshot TEXT NOT NULL,
            record TEXT,body_sha TEXT,state TEXT NOT NULL,recovered_at TEXT NOT NULL);''')
        done = {row[0] for row in local.execute('SELECT id FROM originals')}
        pending = [row for row in records if row['id'] not in done]
        # This is the existing protected read-only migration source. It is not
        # copied to the state DB, process arguments, report, or stdout.
        source = json.loads(Path('/opt/alwakeelo/cutover/source-env.json').read_text())['DATABASE_URL']
        with psycopg.connect(source, connect_timeout=15) as db:
            db.execute('SET default_transaction_read_only=on')
            db.execute("SET statement_timeout='60s'")
            for start in range(0, len(pending), 100):
                batch = pending[start:start + 100]
                ids = [row['id'] for row in batch]
                rows = db.execute('''SELECT j.id::text AS id,j.citation_string AS citation,j.title,
                  j.court_name_snapshot AS court,j.full_text,j.year,j.page,l.code AS journal,
                  j.pdf_url,j.decision_date,j.headnotes,j.bench,j.is_active,j.text_status,
                  j.canonical_judgment_id FROM judgments j LEFT JOIN law_journals l ON l.id=j.journal_id
                  WHERE j.id=ANY(%s::uuid[])''', (ids,))
                fields = [column.name for column in rows.description]
                found = {str(row[0]): dict(zip(fields, row)) for row in rows}
                with local:
                    for snapshot in batch:
                        record = found.get(snapshot['id'])
                        body = (record or {}).get('full_text') or ''
                        digest = hashlib.sha256(body.encode()).hexdigest() if body else None
                        state = 'missing' if record is None else 'snapshot_matches' if digest == snapshot['snapshot_sha'] else 'source_changed'
                        local.execute('INSERT INTO originals VALUES (?,?,?,?,?,?)',
                                      (snapshot['id'], json.dumps(snapshot),
                                       json.dumps(record, default=str, ensure_ascii=False) if record else None,
                                       digest, state, datetime.datetime.now(datetime.timezone.utc).isoformat()))
                print(json.dumps({'recovered': min(start + 100, len(pending)), 'pending_at_start': len(pending)}), flush=True)
        print(json.dumps({'states': local.execute('SELECT state,count(*) FROM originals GROUP BY state').fetchall(),
                          'total': local.execute('SELECT count(*) FROM originals').fetchone()[0]}), flush=True)


if __name__ == '__main__':
    main()
