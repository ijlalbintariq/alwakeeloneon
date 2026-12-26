import json,os,sys
from pathlib import Path
from engine import recognize
root=Path(os.environ.get('ALWAKEELO_OCR_MODELS','/opt/ocr-models'))
print(json.dumps([recognize(Path(name).read_bytes(),root) for name in sys.argv[1:]]))
