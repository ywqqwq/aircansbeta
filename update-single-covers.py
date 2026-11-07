"""Cache cover images exposed by the source music share pages."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from html import unescape
from io import BytesIO
import json,re,urllib.request
from PIL import Image
root=Path(__file__).resolve().parent
rows=json.loads((root/'supplement-data.js').read_text().split('=',1)[1].rstrip(';\n'))['singles']
folder=root/'assets'/'singles';folder.mkdir(exist_ok=True)
def get(url):
 req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0'})
 with urllib.request.urlopen(req,timeout=18) as response:return response.read()
def fetch(r):
 try:
  page=get(r['url']).decode('utf-8','replace')
  tag=re.search(r'<meta\s+[^>]*(?:property|name)=[\"\']og:image[\"\'][^>]*>',page,re.I)
  if not tag:return r['id'],None
  match=re.search(r'content=[\"\']([^\"\']+)',tag.group(),re.I)
  if not match:return r['id'],None
  url=unescape(match[1]).replace('http://','https://',1)
  image=Image.open(BytesIO(get(url))).convert('RGB');image.thumbnail((480,480))
  path=folder/(r['id']+'.webp');image.save(path,'WEBP',quality=80,method=6)
  return r['id'],{'cover':str(path.relative_to(root)),'source':r['url']}
 except Exception as e:return r['id'],None
with ThreadPoolExecutor(max_workers=4) as pool:results=list(pool.map(fetch,rows))
covers={key:value for key,value in results if value}
(root/'single-covers.js').write_text('window.AIR_SINGLE_COVERS = '+json.dumps(covers,ensure_ascii=False)+';\n')
print(json.dumps({'covers':len(covers),'unavailable':[key for key,value in results if not value]}))
