"""Local OCRia-nano 1.5.2. Return an empty string to request page-level fallback."""
from functools import lru_cache
from importlib.util import find_spec
from pathlib import Path
import os,re,sys

@lru_cache(maxsize=1)
def parser(root):
    if not (root/'ocria-nano'/'tablenet.onnx').is_file():
        return None
    capi=Path(find_spec('onnxruntime').origin).parent/'capi'
    pattern={'darwin':'libonnxruntime.*dylib','win32':'onnxruntime.dll'}.get(sys.platform,'libonnxruntime.so*')
    os.environ['ORT_DYLIB_PATH']=str(next(capi.glob(pattern)))
    os.environ['LITEPARSE_MODEL_DIR']=str(root.resolve())
    from liteparse import LiteParse
    return LiteParse(ocr_backend='ocria-nano',output_format='markdown',keep_headers_footers=True,
                     num_workers=1,quiet=True,ocr_failure_fatal=True)

def recognize(png,root):
    try:
        engine=parser(root)
        if engine is None:return ''
        page=engine.parse(png).pages[0]
        text=page.markdown.strip()
        letters=sum(c.isalpha() for c in text)
        latin=len(re.findall('[A-Za-z]',text))
        if latin<15 or latin<letters*.90 or '\ufffd' in text or re.search('[\u0600-\u06ff]',text):return ''
        return text
    except Exception:
        return ''
