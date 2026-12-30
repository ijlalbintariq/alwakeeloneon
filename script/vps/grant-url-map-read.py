"""Let the existing app read only the new public judgment URL map. No login or credentials are created."""
import json,subprocess
from urllib.parse import urlsplit,unquote
config=json.loads(subprocess.check_output(['docker','inspect','web-scfdaa58imlxgnhubnkxfier']))[0]
env=dict(value.split('=',1) for value in config['Config']['Env'])
role=unquote(urlsplit(env['DATABASE_URL']).username)
assert role.replace('_','').isalnum()
query='GRANT SELECT ON public.judgment_legacy_url_map TO "'+role+'";'
subprocess.run(['/opt/alwakeelo/ps','-qAt','-v','ON_ERROR_STOP=1'],input=query,text=True,capture_output=True,check=True)
print('Existing app: SELECT access to public judgment URL map only. No login created.')
