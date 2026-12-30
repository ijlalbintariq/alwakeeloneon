"""Recover retained public legislation only; never business tables or vectors."""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import subprocess

import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb

os.umask(0o077)
ROOT=Path('/opt/alwakeelo')
WORK=ROOT/'url-recovery-job/statutes'


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply',action='store_true')
    args=parser.parse_args()
    WORK.mkdir(mode=0o700,parents=True,exist_ok=True)
    source=json.loads((ROOT/'cutover/source-env.json').read_text())['DATABASE_URL']
    snapshot={}
    with psycopg.connect(source,connect_timeout=15) as old:
        old.execute('SET TRANSACTION READ ONLY')
        old.execute("SET LOCAL statement_timeout='90s'")
        for table in ('statute_documents','statute_document_files'):
            cursor=old.execute(sql.SQL('SELECT * FROM public.{} ORDER BY id').format(sql.Identifier(table)))
            snapshot[table]=(tuple(column.name for column in cursor.description),cursor.fetchall())
    report={'source_counts':{table:len(rows) for table,(_,rows) in snapshot.items()},'inserted':{}}
    for table,(columns,rows) in snapshot.items():
        path=WORK/(table+'.jsonl.gz')
        # A separate immutable source recovery archive, not a live DB backup.
        if not path.exists():
            with gzip.open(path,'wt',encoding='utf-8') as output:
                for row in rows:output.write(json.dumps(dict(zip(columns,row)),default=str,ensure_ascii=False)+'\n')
    if not args.apply:
        print(json.dumps(report));return
    address=subprocess.check_output(['docker','inspect','-f','{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}','alwakeelo-pg'],text=True).strip()
    password=(ROOT/'db.env').read_text().splitlines()[0].split('=',1)[1]
    with psycopg.connect(host=address,dbname='alwakeelo',user='postgres',password=password) as live:
        live.execute("SET LOCAL lock_timeout='10s'")
        live.execute('CREATE SCHEMA IF NOT EXISTS url_recovery_backup_20261230')
        for table,(columns,rows) in snapshot.items():
            live.execute(sql.SQL('LOCK TABLE public.{} IN SHARE ROW EXCLUSIVE MODE').format(sql.Identifier(table)))
            live.execute(sql.SQL('CREATE TABLE IF NOT EXISTS url_recovery_backup_20261230.{} AS SELECT * FROM public.{}')
                         .format(sql.Identifier(table+'_before'),sql.Identifier(table)))
            info=live.execute("SELECT column_name,data_type FROM information_schema.columns WHERE table_schema='public' AND table_name=%s",(table,)).fetchall()
            types=dict(info)
            selected=[(i,name) for i,name in enumerate(columns) if name in types]
            statement=sql.SQL('INSERT INTO public.{} ({}) VALUES ({}) ON CONFLICT(id) DO NOTHING RETURNING id').format(
                sql.Identifier(table),sql.SQL(',').join(sql.Identifier(name) for _,name in selected),
                sql.SQL(',').join(sql.Placeholder() for _ in selected))
            inserted=0
            for row in rows:
                values=[Jsonb(row[i]) if types[name] in ('json','jsonb') and row[i] is not None else row[i] for i,name in selected]
                created=live.execute(statement,values).fetchone()
                if created:inserted+=1
                else:
                    # A concurrent/current VPS record is never overwritten.
                    fields=sql.SQL(',').join(sql.Identifier(name) for _,name in selected)
                    current=live.execute(sql.SQL('SELECT {} FROM public.{} WHERE id=%s').format(fields,sql.Identifier(table)),(row[columns.index('id')],)).fetchone()
                    if tuple(current)!=tuple(row[i] for i,_ in selected):
                        raise RuntimeError('Existing VPS statute ID differs; recovery transaction aborted')
            sequence=live.execute('SELECT pg_get_serial_sequence(%s,%s)',('public.'+table,'id')).fetchone()[0]
            if sequence:
                seq_identifier=sql.Identifier(*sequence.split('.'))
                maximum=live.execute(sql.SQL('SELECT coalesce(max(id),1) FROM public.{}').format(sql.Identifier(table))).fetchone()[0]
                last=live.execute(sql.SQL('SELECT last_value FROM {}').format(seq_identifier)).fetchone()[0]
                live.execute('SELECT setval(%s::regclass,%s,true)',(sequence,max(maximum,last)))
            report['inserted'][table]=inserted
        # Keep a physical UTF-8 copy of every recovered original enactment text.
        columns,rows=snapshot['statute_documents']
        destination=ROOT/'source-files/legacy-statutes';destination.mkdir(mode=0o700,exist_ok=True)
        for row in rows:
            record=dict(zip(columns,row));text=str(record.get('content') or '')
            digest=hashlib.sha256(text.encode()).hexdigest()
            path=destination/f'{record["id"]}-{digest}.md'
            if path.exists() and path.read_text()!=text:raise RuntimeError('Immutable source file conflict')
            if not path.exists():path.write_text(text)
    (WORK/'result.json').write_text(json.dumps(report,indent=2))
    print(json.dumps(report))


if __name__=='__main__':main()
