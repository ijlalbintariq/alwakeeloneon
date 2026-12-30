"""Reassess retained originals offline, then prepare source-proven missing cases.

Default is a plan only. This does not insert judgments or approve held sources.
The existing saved-report importer applies the completed, hashed source package.
"""
import collections
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import threading

os.umask(0o077)
BASE=Path('/opt/alwakeelo')
ROOT=BASE/'url-recovery-job'
DATABASE=ROOT/'originals.sqlite3'
PS=[str(BASE/'ps'),'-qAt','-v','ON_ERROR_STOP=1']
def norm(value):return re.sub('[^a-z0-9]','',str(value or '').casefold())

def assess():
    command=['docker','run','--rm','-i','--network','none','-e','DATABASE_URL=','-e','PGHOST=',
             '-v',str(BASE/'assess-recovered-originals.ts')+':/srv/alwakeelo/script/vps/assess-recovered-originals.ts:ro',
             'alwakeelo-url-recovery-test:20261230','node','--import','tsx','script/vps/assess-recovered-originals.ts']
    process=subprocess.Popen(command,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    errors=[]
    def feed():
        try:
            with sqlite3.connect(DATABASE) as c:
                for row, in c.execute('SELECT record FROM originals WHERE record IS NOT NULL ORDER BY id'):
                    process.stdin.write(row+'\n')
            process.stdin.close()
        except Exception as exc:errors.append(exc)
    feeder=threading.Thread(target=feed);feeder.start()
    with sqlite3.connect(DATABASE) as c:
        c.execute('CREATE TABLE IF NOT EXISTS assessments_v3(id TEXT PRIMARY KEY,payload TEXT NOT NULL)')
        count=0
        for line in process.stdout:
            try:value=json.loads(line)
            except ValueError:continue
            if not value.get('id'):continue
            c.execute('INSERT OR REPLACE INTO assessments_v3 VALUES(?,?)',(value['id'],json.dumps(value)))
            count+=1
            if count%500==0:c.commit();print('Assessed',count,flush=True)
        feeder.join()
        if process.wait()!=0 or errors:raise RuntimeError('Offline source assessment failed')
        c.commit()

def plan():
    active={norm(line) for line in subprocess.check_output(PS,input="SELECT citation_string FROM judgments WHERE is_active AND citation_string IS NOT NULL",text=True).splitlines()}
    # A case may already exist under a different printed parallel citation.
    registry=BASE/'legal-module-indexes/verified-reports.jsonl'
    if registry.exists():
        for line in registry.read_text().splitlines():
            _,_,citations=json.loads(line)
            active.update(norm(cite) for cite in citations)
    keys=set();counts=collections.Counter();rows=[]
    archive=BASE/'source-files/legacy-judgments';archive.mkdir(mode=0o700,parents=True,exist_ok=True)
    with sqlite3.connect(DATABASE) as c:
        for oldid,raw,state,payload in c.execute('SELECT o.id,o.record,o.state,a.payload FROM originals o JOIN assessments_v3 a USING(id) ORDER BY o.id'):
            original=json.loads(raw);assessment=json.loads(payload)
            if state!='snapshot_matches':counts['changed_snapshot_held']+=1;continue
            identity=assessment.get('archiveIdentity') or {};parsed=assessment.get('parsed')
            verified=assessment.get('verifiedReports') or []
            if (assessment.get('identity',{}).get('textIntegrity')!='own' or not parsed
                or not identity.get('reportedCitationVerified') or not verified):
                counts['source_identity_held']+=1;continue
            citation=original['citation'];key=norm(citation)
            if key in active or key in keys or any(norm(cite) in active for cite in verified):
                counts['existing_citation_or_parallel']+=1;continue
            body=original['full_text'];digest=hashlib.sha256(body.encode()).hexdigest()
            path=archive/(oldid+'-'+digest+'.txt')
            if path.exists() and path.read_bytes()!=body.encode():raise ValueError('Immutable original differs')
            if not path.exists():path.write_bytes(body.encode())
            rows.append(dict(key=key,citation=citation,title=original['title'],court=original['court'],
                year=parsed['year'],journal=parsed['journal'],page=parsed['page'],section=parsed.get('section',''),
                text=body,content_hash=digest,source_text_hash=digest,source_file='legacy-judgments/'+path.name,
                docket=(assessment.get('header') or {}).get('docket') or '',decision_date=original.get('decision_date'),
                evidence=dict(identity=identity,legacyId=oldid,originalBodySha256=digest,
                              provenance='retained_original_matches_pre_cutover_snapshot',verifiedReports=verified)))
            keys.add(key);counts['prepared_source_proven_report']+=1
    target=BASE/'archive-import/saved-report-import/legacy-originals.jsonl.gz'
    with gzip.open(target,'wt',encoding='utf8') as output:
        for row in rows:output.write(json.dumps(row,ensure_ascii=False)+'\n')
    result=dict(counts=counts,prepared=len(rows),package=str(target))
    (ROOT/'original-plan.json').write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps(result),flush=True)

if __name__=='__main__':
    assess()
    plan()
