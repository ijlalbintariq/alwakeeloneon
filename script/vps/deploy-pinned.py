"""Deploy an already built image to a pinned Coolify service. Run under vps-release.lock."""
import datetime,json,os,pathlib,shutil,subprocess,sys,time,urllib.request
os.umask(0o077)
release=sys.argv[1]
assert len(release)==40 and all(c in '0123456789abcdef' for c in release)
root=pathlib.Path('/opt/alwakeelo')

sid=(root/'service.id').read_text().strip()
service=pathlib.Path('/data/coolify/services')/sid
compose_path=service/'docker-compose.yml'
original=compose_path.read_text()
try:
    compose=json.loads(original)
except json.JSONDecodeError:
    import yaml
    compose=yaml.safe_load(original)
assert isinstance(compose,dict) and 'web' in compose.get('services',{})
backup=root/'cutover'/('pinned-release-'+datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ'))
backup.mkdir(mode=0o700)
(backup/'docker-compose.json').write_text(original)
new_image='alwakeelo-web:github-'+release
image=json.loads(subprocess.check_output(['docker','image','inspect',new_image],text=True))[0]
assert 'RENDER_GIT_COMMIT='+release in image['Config']['Env']
compose['services']['web']['image']=new_image
for k in ['RENDER_GIT_COMMIT','RELEASE_COMMIT']:
    if k in compose['services']['web'].get('environment',{}):
        compose['services']['web']['environment'][k]=release
new_compose=json.dumps(compose)

def install_config(text):
    tmp=compose_path.with_suffix('.tmp')
    tmp.write_text(text)
    tmp.replace(compose_path)
    subprocess.run(['docker','compose','-f',str(compose_path),'config','--quiet'],check=True)

def start():
    subprocess.run(['docker','compose','-f',str(compose_path),'up','-d','--no-deps','--pull','never','web'],check=True,capture_output=True)

def wait_healthy():
    for _ in range(35):
        try:
            with urllib.request.urlopen('http://127.0.0.1:15000/health/db',timeout=3) as r:
                if json.load(r).get('ok') is True:return
        except Exception:pass
        time.sleep(2)
    raise RuntimeError('App health check failed')

try:
    install_config(new_compose)
    start()
    wait_healthy()
    body=urllib.request.urlopen('http://127.0.0.1:15000/',timeout=10).read().decode()
    assert json.load(urllib.request.urlopen('http://127.0.0.1:15000/health',timeout=10))['commit']==release, 'Wrong app revision'
except Exception:
    install_config(original)
    start()
    wait_healthy()
    raise

php='''<?php
$s=App\\Models\\Service::where('uuid',trim(file_get_contents('/tmp/aw-pinned-service')))->firstOrFail();
$s->docker_compose=file_get_contents('/tmp/aw-pinned-compose');$s->docker_compose_raw=$s->docker_compose;$s->save();
$r=Symfony\\Component\\Yaml\\Yaml::parse($s->docker_compose_raw);
foreach($s->applications as $a){$a->image=$r['services'][$a->name]['image'];$a->save();}
$s->refresh();$s->isConfigurationChanged(true);
echo json_encode(['configurationPending'=>$s->fresh()->isConfigurationChanged()]);
'''
(backup/'persist.php').write_text(php)
(backup/'service-uuid').write_text(sid)
for source,target in [(compose_path,'/tmp/aw-pinned-compose'),(backup/'service-uuid','/tmp/aw-pinned-service'),(backup/'persist.php','/tmp/aw-pinned-persist.php')]:
    subprocess.run(['docker','cp',str(source),'coolify:'+target],check=True,capture_output=True)
uid=subprocess.check_output(['docker','exec','coolify','id','-u'],text=True).strip()
gid=subprocess.check_output(['docker','exec','coolify','id','-g'],text=True).strip()
subprocess.run(['docker','exec','--user','0','coolify','chown',uid+':'+gid,'/tmp/aw-pinned-compose','/tmp/aw-pinned-service','/tmp/aw-pinned-persist.php'],check=True)
result=subprocess.check_output(['docker','exec','coolify','php','artisan','tinker','--execute',"require '/tmp/aw-pinned-persist.php';"],text=True)
(root/'deployed-github-revision').write_text(release+'\n')
print(json.dumps({'deployedCommit':release,'image':new_image,'coolify':json.loads(result),'health':'passed'}))
