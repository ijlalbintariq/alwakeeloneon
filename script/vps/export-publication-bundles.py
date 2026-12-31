"""Publish bounded immutable public source/vector bundles for Oracle signing.

The source identity gate runs in Web's shared code. No account data, credentials,
signing keys, private chunks, model calls or arbitrary database exports.
"""
import fcntl
import gzip
import hashlib
import json
import os
from pathlib import Path
import subprocess

os.umask(0o022)
BASE=Path('/opt/alwakeelo')
ROOT=BASE/'desktop-mirror/public/vps-publications';ROOT.mkdir(parents=True,exist_ok=True)
with (BASE/'url-recovery-job/publication-export.lock').open('a') as lock:
    try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    except BlockingIOError:raise SystemExit(0)
    manifest=ROOT/'index.json'
    old=json.loads(manifest.read_text()) if manifest.exists() else {'schema':1,'records':[]}
    records={row['judgment_id']:row for row in old['records']}
    previous={id:row.get('source_revision_sha256') for id,row in records.items()}
    service=(BASE/'service.id').read_text().strip()
    command=['docker','exec','-i',
             'web-'+service,'node','--import','tsx','--input-type=module']
    process=subprocess.Popen(command,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    # Small fixed script; results stream so long original bodies do not build up.
    script=(BASE/'export-publication-bundles.mjs').read_text().replace(
        "const previous=JSON.parse(process.env.AW_PUBLICATION_PREVIOUS||'{}');",
        'const previous='+json.dumps(previous,separators=(',',':'))+';')
    process.stdin.write(script);process.stdin.close()
    added=0
    for line in process.stdout:
        try:bundle=json.loads(line)
        except ValueError:continue
        if 'currentCandidateIds' in bundle:
            current=set(bundle['currentCandidateIds']);records={id:row for id,row in records.items() if id in current};continue
        if 'withdraw' in bundle:
            records.pop(bundle['withdraw'],None);continue
        if bundle.get('schema')!=1 or bundle.get('identity')!='verified_public_source':continue
        raw=gzip.compress(json.dumps(bundle,ensure_ascii=False,separators=(',',':')).encode(),mtime=0)
        if len(raw)>32*1024**2:raise ValueError('Public source bundle exceeds bounded transport')
        digest=hashlib.sha256(raw).hexdigest();target=ROOT/(digest+'.json.gz')
        if target.exists() and target.read_bytes()!=raw:raise ValueError('Immutable bundle differs')
        if not target.exists():
            temporary=target.with_suffix('.tmp');temporary.write_bytes(raw);temporary.replace(target)
        id=bundle['judgment']['id']
        records[id]=dict(judgment_id=id,source_text_sha256=bundle['source_text_sha256'],source_revision_sha256=bundle['source_revision_sha256'],sha256=digest,size=len(raw),
                        url='https://downloads.alwakeelo.com/vps-publications/'+target.name)
        added+=1
    if process.wait()!=0:raise RuntimeError('Public source export failed; previous index retained')
    result={'schema':1,'records':list(records.values())}
    pending=manifest.with_suffix('.tmp');pending.write_text(json.dumps(result,separators=(',',':'))+'\n');pending.replace(manifest)
    print(json.dumps(dict(exported=added,total=len(records))))
