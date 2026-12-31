"""Link only unique, identical original texts; formatting changes are explicit.

The only removable material is a complete recognized administrative envelope.
Native judicial headings, parties, docket, dates and reasoning remain intact.
Every target also passes the live shared Web identity guard before a map write.
"""
import collections
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import unicodedata

BASE=Path('/opt/alwakeelo');ROOT=BASE/'url-recovery-job'
def sha(text):return hashlib.sha256(text.encode()).hexdigest()
def fingerprints(text):
    values={}
    def add(body,method):
        normalized=re.sub(r'\s+',' ',unicodedata.normalize('NFKC',body)).strip()
        if len(normalized)>=1000:values[sha(normalized)]=method
    add(text,'whole_original_whitespace_nfkc')
    body=text
    for _ in range(2):
        area=body[:2500];separator=None
        if re.match(r'^COURT:[^\n]+\r?\nCASE NO:',area,re.I):
            found=re.search(r'^-{20,}\s*$',area,re.M)
            if found and all(re.search('^'+label+':',area[:found.start()],re.M|re.I) for label in ['COURT','CASE NO','CITATION','PARTIES','ORDER DATE','BENCH']):separator=found
        else:
            found=re.search(r'^={20,}[ \t]*\r?$',area,re.M)
            if found:
                header=area[:found.start()];labels=re.findall(r'^([A-Z ]+):',header,re.M)
                allowed={'CASE','CASE ID','TITLE','COURT','CITATION','DOCKET','BENCH','JUDGE','DECISION DATE','SOURCE URL','ORIGINAL SOURCE URL','YEAR','JOURNAL'}
                if {'TITLE','COURT'}.issubset(labels) and ('CASE' in labels or 'CASE ID' in labels) and set(labels)<=allowed:separator=found
        if not separator:break
        body=body[separator.end():].lstrip('\r\n')
        heading=re.split(r'^[ \t]*(?:JUDGMENT|ORDER)[ \t]*\r?$',body[:2500],maxsplit=1,flags=re.M|re.I)[0]
        court=re.search(r'^(?:[^\n]{0,100}\n){0,6}[ \t]*(?:IN[ \t]+THE[ \t]+)?(?:HIGH[ \t]+COURT[ \t]+OF[ \t]+(?:SINDH|BALOCHISTAN)|(?:SINDH|LAHORE|ISLAMABAD|PESHAWAR|BALOCHISTAN)[ \t]+HIGH[ \t]+COURT|SUPREME[ \t]+COURT[ \t]+OF[ \t]+PAKISTAN)\b',heading[:800],re.I)
        docket=re.search(r'\b(?:No\.?|Nos\.?)[ \t]*[A-Z]?[ .-]*\d[^\n]{0,70}(?:of[ \t]+|/)(?:19|20)\d{2}\b',heading,re.I)
        if court and docket:add(body,'complete_native_original_known_envelope_removed_whitespace_nfkc')
    return values

def main():
    import psycopg
    from psycopg.types.json import Jsonb
    os.umask(0o077)
    host=subprocess.check_output(['docker','inspect','-f','{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}','alwakeelo-pg'],text=True).strip()
    options=dict(host=host,dbname='alwakeelo',user='postgres',password=(BASE/'db.env').read_text().splitlines()[0].split('=',1)[1])
    with psycopg.connect(**options) as db:
        unavailable={str(row[0]) for row in db.execute("SELECT legacy_id FROM judgment_legacy_url_map WHERE status='unavailable'")}
    sources=collections.defaultdict(list);originals={}
    with sqlite3.connect(ROOT/'originals.sqlite3') as c:
        for oldid,raw,digest,state in c.execute('SELECT id,record,body_sha,state FROM originals WHERE record IS NOT NULL'):
            if oldid not in unavailable or state!='snapshot_matches':continue
            record=json.loads(raw);text=record['full_text'] or ''
            if not text or not digest:continue
            if sha(text)!=digest:raise ValueError('Retained source changed')
            originals[oldid]=digest
            for key,method in fingerprints(text).items():sources[key].append((oldid,method))
    matches=collections.defaultdict(dict);checked=0
    with psycopg.connect(**options) as db,db.cursor(name='public_source_identity_scan') as cursor:
        cursor.itersize=100
        cursor.execute("SELECT id,full_text FROM judgments WHERE is_active AND text_status='own' AND canonical_judgment_id IS NULL AND full_text IS NOT NULL ORDER BY id")
        for target,body in cursor:
            for key,method in fingerprints(body).items():
                if key not in sources:continue
                for oldid,source_method in sources[key]:
                    matches[oldid][str(target)]=dict(fingerprint=key,source_method=source_method,target_method=method,target_raw_sha256=sha(body))
            checked+=1
            if checked%10000==0:print('Checked public originals',checked,flush=True)
    unique={oldid:next(iter(targets.items())) for oldid,targets in matches.items() if len(targets)==1}
    ids=sorted({target for target,_ in unique.values()})
    code='''import {getIndexableJudgmentIds} from './server/judgment-indexability.ts';
import {pool} from './server/db.ts';
console.log(JSON.stringify({confirmed:[...await getIndexableJudgmentIds(IDS)]}));await pool.end();'''.replace('IDS',json.dumps(ids))
    result=subprocess.run(['docker','exec','-i','web-'+(BASE/'service.id').read_text().strip(),'node','--import','tsx','--input-type=module'],input=code,text=True,capture_output=True)
    if result.returncode:raise RuntimeError(result.stderr[:1000])
    confirmed=set(next(json.loads(line)['confirmed'] for line in result.stdout.splitlines() if line.startswith('{"confirmed":')))
    applied=0;held=0
    with psycopg.connect(**options) as db:
        for oldid,(target,proof) in unique.items():
            if target not in confirmed:held+=1;continue
            row=db.execute("SELECT full_text FROM judgments WHERE id=%s AND is_active AND text_status='own' AND canonical_judgment_id IS NULL FOR SHARE",(target,)).fetchone()
            if not row or sha(row[0])!=proof['target_raw_sha256']:held+=1;continue
            key=proof['fingerprint']
            if key not in fingerprints(row[0]):raise ValueError('Target fingerprint changed')
            changed=db.execute("""UPDATE judgment_legacy_url_map m SET target_id=%s,status='verified',reason='unique_exact_original_text_recovered',
              source_body_sha256=%s,target_body_sha256=%s,proof=%s,updated_at=now()
              WHERE legacy_id=%s AND status='unavailable' AND EXISTS(SELECT 1 FROM judgment_legacy_url_sources s WHERE s.id=m.legacy_id AND s.body_sha256=%s)""",
              (target,originals[oldid],proof['target_raw_sha256'],Jsonb(dict(method='unique_exact_original_source',**proof)),oldid,originals[oldid])).rowcount
            applied+=changed
    outcome=dict(scanned=checked,unique_source_matches=len(unique),ambiguous_sources=sum(len(value)>1 for value in matches.values()),
                 source_identity_held=held,links_recovered=applied)
    (ROOT/'exact-original-links.json').write_text(json.dumps(outcome,indent=2)+'\n');print(json.dumps(outcome))

if __name__=='__main__':main()
