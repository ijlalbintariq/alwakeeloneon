"""Run the matching code offline using the already-authorized host migration connection."""
import json,os,subprocess,re
from pathlib import Path
os.umask(0o077)
root=Path('/opt/alwakeelo/url-compatibility')
assert json.loads((root/'checkpoint.json').read_text()).get('historical_headers_complete')
def literal(value):
 if value is None:return 'NULL'
 if isinstance(value,list):return 'ARRAY['+','.join(literal(v) for v in value)+']'
 if isinstance(value,(int,float)):return str(value)
 return "E'"+str(value).replace("\\","\\\\").replace("'","''")+"'"
assert literal("a'b\\c") == "E'a''b\\\\c'"

image=json.loads(subprocess.check_output(['docker','inspect','web-scfdaa58imlxgnhubnkxfier']))[0]['Config']['Image']
process=subprocess.Popen(['docker','run','--rm','-i','--name','aw-url-refine','--network','none','-e','DATABASE_URL=','-e','PGHOST=','-v',str(root)+':/work','-w','/srv/alwakeelo',image,'node','--import','tsx','script/vps/refine-legacy-urls.ts'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
writes=[]
def flush():
 if writes:
  outcome=subprocess.run(['/opt/alwakeelo/ps','-qAt','-v','ON_ERROR_STOP=1'],input='BEGIN;\n'+';\n'.join(writes)+';\nCOMMIT;',text=True,capture_output=True)
  if outcome.returncode:
   print(outcome.stderr[:1200],flush=True)
   raise RuntimeError('URL-map transaction rolled back')
  writes.clear()
try:
 for line in process.stdout:
  try:message=json.loads(line)
  except ValueError:continue
  if not message.get('migrationSql'):
   print(line.strip(),flush=True);continue
  statement=message['sql']
  statement=re.sub(r'\$(\d+)\b',lambda match:literal(message['args'][int(match[1])-1]),statement)
  if statement.lstrip().upper().startswith('SELECT'):
   flush()
   statement='SELECT coalesce(json_agg(row_to_json(result)),\'[]\'::json) FROM ('+statement+') result'
   raw=subprocess.check_output(['/opt/alwakeelo/ps','-qAt','-v','ON_ERROR_STOP=1'],input=statement,text=True)
   response={'rows':json.loads(raw)}
  else:
   assert statement.lstrip().startswith('INSERT INTO judgment_legacy_url_map('),'Only URL-map writes are allowed'
   writes.append(statement)
   response={'rows':[]}
  process.stdin.write(json.dumps(response)+'\n');process.stdin.flush()
 flush()
 assert process.wait()==0,'Offline matching failed'
finally:
 if process.poll() is None:process.terminate()
