import hashlib,json,subprocess,platform
from pathlib import Path
root=Path('/opt/ocr-models/ocria-nano')
root.mkdir(parents=True,exist_ok=True)
for asset in json.loads(Path(__file__).with_name('models.json').read_text()):
    if '.u8.' in asset['name'] and platform.machine() not in ('x86_64','AMD64'):continue
    dest=root/asset['name']
    subprocess.run(['curl','-fsSL','--retry','4','--retry-all-errors','--max-time','180',asset['url'],'-o',dest],check=True)
    if hashlib.sha256(dest.read_bytes()).hexdigest()!=asset['sha256']:raise ValueError(dest.name)
