"""Plan original unreported court documents, with no invented report citation.

Block any docket already present, any multi-document docket, and any source
without an independently reconciled court heading. Missing decision dates stay
null. An explicit docket year is labelled as that in the evidence.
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

os.umask(0o077)
BASE=Path('/opt/alwakeelo');ROOT=BASE/'url-recovery-job'
def norm(value):return re.sub('[^a-z0-9]','',str(value or '').casefold())
def compact(value):return re.sub('[^a-z0-9]','',re.sub(r'\b(?:and\s+\d*\s*others?|petitioners?|respondents?|appellants?|applicants?)\b','',value.casefold()))
script=(BASE/'index-public-dockets.mjs').read_text()
process=subprocess.run(['docker','exec','-i','web-'+(BASE/'service.id').read_text().strip(),'node','--import','tsx','--input-type=module'],input=script,text=True,capture_output=True)
if process.returncode:raise RuntimeError(process.stderr[:1000])
index=next(json.loads(line) for line in process.stdout.splitlines() if line.startswith('{"schema":1,'))
(ROOT/'active-dockets.json').write_text(json.dumps(index))
existing=set(index['dockets']);counts=collections.Counter();candidates=collections.defaultdict(list)
with sqlite3.connect(ROOT/'originals.sqlite3') as c:
    for oldid,raw,state,payload in c.execute('SELECT o.id,o.record,o.state,a.payload FROM originals o JOIN assessments_v3 a USING(id) ORDER BY o.id'):
        n=json.loads(payload).get('native') or {};proof=n.get('archiveIdentity') or {}
        if state!='snapshot_matches' or proof.get('textIntegrity')!='own' or proof.get('verificationBasis')!='docket_court' or not proof.get('courtVerified'):continue
        original=json.loads(raw)
        # This recovery archive is the old Sindh court intake. Other courts
        # require their own exact court identity mapping, not a guessed alias.
        if original['court']!='Sindh High Court':counts['other_court_held']+=1;continue
        docket=proof.get('docket') or '';key='high:sindh:'+compact(docket)
        if key in existing:
            counts['existing_docket_held']+=1;continue
        year=n.get('decisionDate','')[:4] if n.get('decisionDate') else (re.findall(r'(?:of\s+|/)((?:19|20)\d{2})\b',docket,re.I) or [None])[-1]
        if not year:counts['year_not_evidenced']+=1;continue
        digest=hashlib.sha256(original['full_text'].encode()).hexdigest()
        candidates[norm(docket)].append((oldid,original,n,proof,year,digest))
rows=[];archive=BASE/'source-files/legacy-judgments';archive.mkdir(parents=True,exist_ok=True)
for group in candidates.values():
    if len({item[-1] for item in group})!=1:counts['multiple_originals_for_docket_held']+=len(group);continue
    oldid,original,n,proof,year,digest=group[0];body=original['full_text'];docket=proof['docket']
    path=archive/(oldid+'-'+digest+'.txt')
    if path.exists() and path.read_text()!=body:raise ValueError('Immutable original differs')
    if not path.exists():path.write_text(body)
    rows.append(dict(kind='unreported',key='docket:'+norm(original['court'])+':'+norm(docket),citation='',title=n['header']['title'],
        court=original['court'],year=int(year),journal='Docket',page=0,section='',text=body,content_hash=digest,source_text_hash=digest,
        source_file='legacy-judgments/'+path.name,docket=docket,decision_date=n.get('decisionDate'),
        evidence=dict(identity=proof,legacyId=oldid,originalBodySha256=digest,provenance='retained_original_matches_pre_cutover_snapshot',
                      year_basis='explicit_decision_date' if n.get('decisionDate') else 'printed_docket_year',
                      provisional_archive_citation_discarded=original['citation'])))
    counts['prepared_unreported_original']+=1
target=BASE/'archive-import/saved-report-import/legacy-native-originals.jsonl.gz'
with gzip.open(target,'wt',encoding='utf8') as output:
    for row in rows:output.write(json.dumps(row,ensure_ascii=False)+'\n')
result=dict(counts=counts,prepared=len(rows),package=str(target));(ROOT/'native-plan.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result))
