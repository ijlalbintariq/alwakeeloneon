"""Pull Oracle review records directly. Only approved revisions enter retrieval."""
import subprocess,json,hashlib,uuid,re,time,os,fcntl,datetime,concurrent.futures
from pathlib import Path
import psycopg,requests,numpy as np
from psycopg.types.json import Jsonb
from citation_client import evaluate as citation_evidence
from oracle_dedup import date_value, install_engine, matches
from identity_guard import identity_publishable
os.umask(0o077)
lock=open('direct-sync.lock','w')
try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
except BlockingIOError:raise SystemExit(0)
def remote(cmd):
 for attempt in range(2):
  try:
   return subprocess.check_output(['ssh','-i','oracle-read','-o','BatchMode=yes','-o','ConnectTimeout=20','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=2','-o','UserKnownHostsFile=oracle_hosts','-o','StrictHostKeyChecking=yes','ubuntu@129.225.123.23',cmd],timeout=360 if cmd=="index" else 150)
  except (subprocess.SubprocessError, OSError):
   if attempt:raise
   time.sleep(4)
def digest(b):return hashlib.sha256(b).hexdigest()
def conn():
 host=subprocess.check_output(['docker','inspect','-f','{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}','alwakeelo-pg'],text=True).strip()
 return psycopg.connect(host=host,dbname='alwakeelo',user='postgres',password=Path('db.env').read_text().splitlines()[0].split('=',1)[1])
root=Path('oracle');(root/'pdf').mkdir(parents=True,exist_ok=True);(root/'text').mkdir(exist_ok=True);(root/'metadata').mkdir(exist_ok=True)
raw=remote('index');rows=json.loads(raw)
assert isinstance(rows,list)
(root/'index.pending').write_bytes(raw);(root/'index.pending').replace(root/'index.json')
def mirror(r):
 sha=r['sha'];assert re.fullmatch('[a-f0-9]{64}',sha)
 p=root/'pdf'/(sha+'.pdf')
 if not p.exists() or digest(p.read_bytes())!=sha:
  b=remote('pdf '+sha);assert b.startswith(b'%PDF-') and digest(b)==sha
  p.with_suffix('.partial').write_bytes(b);p.with_suffix('.partial').replace(p)
 (root/'text'/(sha+'.txt')).write_text(r['body'])
 (root/'metadata'/(sha+'.json')).write_text(json.dumps(r,ensure_ascii=False))
 return r
db=conn()
db.execute('create table if not exists oracle_delivery(sha text primary key,version int not null, judgment_id uuid not null, imported_at timestamptz default now())')
db.execute('create table if not exists oracle_source_holds(sha text primary key,version int not null,reason text not null,checked_at timestamptz default now())')
db.commit()
def safe_mirror(r):
 try:return mirror(r)
 except Exception as e:return [r['id'],type(e).__name__,str(e)[:160]]
with concurrent.futures.ThreadPoolExecutor(2) as pool:mirrors=list(pool.map(safe_mirror,rows))
valid={r['sha'] for r in mirrors if isinstance(r,dict)}
failures=[r for r in mirrors if isinstance(r,list)]
print('mirrored',len(valid),flush=True)
added=0;matched=0;held=[]
engine_command=None
for r in rows:
 if r['state']!='Approved' or r['sha'] not in valid:continue
 sha=r['sha'];m=json.loads(r['meta']);stem='review-'+sha[:24]
 uid=str(uuid.uuid5(uuid.UUID('a2c7661b-c272-4c35-9bca-52631b1e1328'),'judgments_text/review/'+stem+'.txt'))
 old=db.execute('select version,judgment_id from oracle_delivery where sha=%s',(sha,)).fetchone()
 if old and old[0]>=r['version']:
  ready=db.execute("select 1 from judgments where id=%s and is_active and text_status='own' and canonical_judgment_id is null and not exists(select 1 from oracle_source_holds where sha=%s and version>=%s)",(old[1],sha,r['version'])).fetchone()
  if ready:continue
 try:
  from urllib.parse import urlsplit
  sites={'Islamabad High Court':{'mis.ihc.gov.pk'},'Lahore High Court':{'sys.lhc.gov.pk','data.lhc.gov.pk'},'Sindh High Court':{'caselaw.shc.gov.pk'}}
  u=urlsplit(r['url'])
  assert m['court'] in sites and u.scheme=='https' and u.netloc in sites[m['court']] and r['body'].strip()
  if engine_command is None:engine_command=install_engine('web-'+Path('service.id').read_text().strip())
  evidence=citation_evidence(m,r['body'],r['url'],command=engine_command)
  (root/'metadata'/(sha+'.citations.json')).write_text(json.dumps(evidence,ensure_ascii=False))
  if not identity_publishable(evidence):
   held.append([r['id'],'source_identity_unconfirmed'])
   db.execute("insert into oracle_source_holds(sha,version,reason) values(%s,%s,'source_identity_unconfirmed') on conflict(sha) do update set version=excluded.version,reason=excluded.reason,checked_at=now()",(sha,r['version']))
   db.commit();continue
  db.execute('delete from oracle_source_holds where sha=%s',(sha,))
  existing=db.execute('select full_text,title,citation_string,court_name_snapshot from judgments where id=%s',(uid,)).fetchone()
  if existing and r['body'].strip() and r['body'].strip() in existing[0] and existing[1:]==(m['title'],m['citation'] or '',m['court']):
   db.execute("update judgments set text_status='own',updated_at=now() where id=%s and is_active and canonical_judgment_id is null and text_status is distinct from 'own'",(uid,))
   db.execute('insert into oracle_delivery values(%s,%s,%s,now()) on conflict(sha) do update set version=excluded.version,imported_at=now()',(sha,r['version'],uid));db.commit();matched+=1;continue
  assert m['court'] in ('Islamabad High Court','Lahore High Court','Sindh High Court')
  from urllib.parse import urlsplit
  sites={'Islamabad High Court':{'mis.ihc.gov.pk'},'Lahore High Court':{'sys.lhc.gov.pk','data.lhc.gov.pk'},'Sindh High Court':{'caselaw.shc.gov.pk'}}
  u=urlsplit(r['url'])
  assert u.scheme=='https' and u.netloc in sites[m['court']] and r['body'].strip()
  source_format=json.loads(r.get('info') or '{}').get('source_format','pdf')
  source_pdf=r['url'] if source_format!='official_html' else None
  date=date_value(m['date'])
  duplicate=set()
  if old and str(old[1])!=uid:
   link=db.execute("select coalesce(canonical_judgment_id,id) from judgments where id=%s",(old[1],)).fetchone()
   if link:
    duplicate={str(link[0])}
  if not duplicate:
   duplicate=matches(db,body=r['body'],date=date,court=m['court'],own_id=uid)
  if len(duplicate)>1:
   raise ValueError('Multiple source-verified exact matches; manual review required')
  if duplicate:
   owner=next(iter(duplicate))
   if source_pdf:
    db.execute("update judgments set pdf_url=%s where id=%s and (pdf_url is null or pdf_url='')",(source_pdf,owner))
   db.execute('insert into oracle_delivery values(%s,%s,%s,now()) on conflict(sha) do update set version=excluded.version,judgment_id=excluded.judgment_id,imported_at=now()',(sha,r['version'],owner))
   db.commit();matched+=1;continue
  parsed=[part for part in evidence['declared'] if part['kind']!='unparsed']
  primary=parsed[0] if parsed else None
  headers={'CASE':stem,'TITLE':m['title'],'COURT':m['court'],'CITATION':m['citation'],'DOCKET':m['docket'],'BENCH':m['bench'],'JUDGE':m['judge'],'DECISION DATE':m['date'],'SOURCE URL':r['url']}
  text='\n'.join(k+': '+str(v or '') for k,v in headers.items())+'\n'+'='*60+'\n'+r['body']
  chunks=[];offset=0
  while offset<len(text):
   end=min(offset+1800,len(text))
   if end<len(text):
    cut=text.rfind('\n',offset+900,end)
    if cut>offset:end=cut
   chunks.append(text[offset:end]);offset=end if end==len(text) else max(offset+1,end-180)
  address=subprocess.check_output(['docker','inspect','-f','{{range $n,$v := .NetworkSettings.Networks}}{{if eq $n "awdb"}}{{$v.IPAddress}}{{end}}{{end}}','encoder-'+Path('service.id').read_text().strip()],text=True).strip()
  vectors=[]
  for chunk in chunks:
   resp=requests.post('http://'+address+':8080/embed',json={'texts':[chunk]},timeout=120);resp.raise_for_status()
   v=np.array(resp.json()[0]);assert len(v)==1024 and np.isfinite(v).all() and abs(np.linalg.norm(v)-1)<0.01
   vectors.append('['+','.join(map(str,v.tolist()))+']')
  court=db.execute('select id from courts_ref where name=%s',(m['court'],)).fetchone()
  assert court
  cite=m['citation'] or ''
  journal_name=primary['journal'] if primary else ('Unclassified' if cite else 'Docket')
  journal=db.execute("select id from law_journals where code=%s",(journal_name,)).fetchone()
  if not journal:journal=db.execute("insert into law_journals(code,name) values(%s,%s) returning id",(journal_name,journal_name)).fetchone()
  cite=m['citation'] or ''
  db.execute("""insert into judgments(id,year,journal_id,page,citation_section,citation_string,title,court_id,court_name_snapshot,decision_date,full_text,pdf_url,bench,text_status)
 values(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'own')
 on conflict(id) do update set year=excluded.year,journal_id=excluded.journal_id,page=excluded.page,court_id=excluded.court_id,court_name_snapshot=excluded.court_name_snapshot,citation_string=excluded.citation_string,citation_section=excluded.citation_section,title=excluded.title,full_text=excluded.full_text,pdf_url=coalesce(excluded.pdf_url,judgments.pdf_url),bench=excluded.bench,decision_date=excluded.decision_date,text_status='own',updated_at=now()""",(uid,primary['year'] if primary else (date.year if date else 0),journal[0],primary['page'] if primary else 0,primary.get('section','') if primary else '',cite,m['title'],court[0],m['court'],date,text,source_pdf,m.get('bench')))
  h=digest(text.encode())
  link=db.execute('select source_id,doc_id from desktop_library where id=%s',(uid,)).fetchone()
  if link:sid,did=link;db.execute('delete from rag_chunks where rag_document_id=%s and user_id=%s',(did,'global-admin-judgments'))
  else:
   sid=int(uid[:8],16)
   while db.execute("select 1 from rag_documents where user_id='global-admin-judgments' and source_document_id=%s",(sid,)).fetchone():sid+=4294967296
   did=db.execute("insert into rag_documents(user_id,source_document_id,title,content_hash,status) values('global-admin-judgments',%s,%s,%s,'indexed') returning id",(sid,m['title'],h)).fetchone()[0]
  db.execute("insert into desktop_library values(%s,%s,%s,%s,'oracle-direct',%s,%s) on conflict(id) do update set content_hash=excluded.content_hash,source_link=excluded.source_link,original_date=excluded.original_date,asset='oracle-direct'",(uid,h,r['url'],m['date'],sid,did))
  db.execute("update rag_documents set title=%s,content_hash=%s,status='indexed',chunk_count=%s where id=%s",(m['title'],h,len(chunks),did))
  for i,(chunk,v) in enumerate(zip(chunks,vectors)):
   meta=dict(sourceType='judgment',category='judgment',judgmentId=uid,citationString=cite,citation=cite,title=m['title'],court=m['court'],embeddingModel='BAAI/bge-m3',sourceUrl='https://www.alwakeelo.com/judgment/current/'+uid,originalSourceUrl=r['url'],sourceFormat=source_format,oracleRevision=r['version'],citationEngineHash=evidence['engineHash'],claimedCitationKeys=[part['key'] for part in parsed],claimedCitationKinds=[part['kind'] for part in parsed],sourceIdentifiers=evidence['sourceIdentifiers'])
   meta['renderedPdf' if source_format=='official_html' else 'originalPdf']='oracle/pdf/'+sha+'.pdf'
   db.execute("insert into rag_chunks(rag_document_id,user_id,source_document_id,chunk_index,token_count,chunk_text,metadata,embedding) values(%s,'global-admin-judgments',%s,%s,%s,%s,%s,%s::halfvec)",(did,sid,i+1,max(1,len(chunk)//4),chunk,Jsonb(meta),v))
  db.execute('insert into oracle_delivery values(%s,%s,%s,now()) on conflict(sha) do update set version=excluded.version,imported_at=now()',(sha,r['version'],uid))
  db.commit();added+=1
 except Exception as e:
  db.rollback();failures.append([r['id'],type(e).__name__,str(e)[:160]])
status=dict(at=datetime.datetime.now(datetime.timezone.utc).isoformat(),mirrored=len(valid),approved=sum(r['state']=='Approved' for r in rows),matched_existing=matched,imported=added,held=held,failures=failures)
Path('oracle/status.json').write_text(json.dumps(status));print(status,flush=True)
if failures:raise RuntimeError('Some approved records could not be imported')
