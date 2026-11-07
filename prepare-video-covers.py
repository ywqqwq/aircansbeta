"""Create optional lightweight card covers; new records can still use originals."""
from pathlib import Path
import json
from PIL import Image
root=Path(__file__).resolve().parent

def load(name):
    p=root/name
    prefix,payload=p.read_text().split('=',1)
    return p,prefix,json.loads(payload.strip().rstrip(';'))

def card_cover(src):
    original=root/src
    dest=original.with_name(original.stem+'-card.webp')
    with Image.open(original) as image:
        image=image.convert('RGB')
        image.thumbnail((640,480),Image.Resampling.LANCZOS)
        image.save(dest,'WEBP',quality=70,method=6)
    return dest.relative_to(root).as_posix(),original.stat().st_size,dest.stat().st_size

p,prefix,covers=load('stage-covers.js')
before=after=0
for record in covers.values():
    record['cardCover'],old,new=card_cover(record['cover'])
    before+=old;after+=new
p.write_text(prefix+'= '+json.dumps(covers,ensure_ascii=False)+';\n')
for filename,key in [('supplement-data.js','vlogs'),('data.js',None)]:
    p,prefix,data=load(filename)
    records=data[key] if key else data
    for record in records:
        if record.get('cover'):
            record['cardCover'],old,new=card_cover(record['cover'])
            before+=old;after+=new
    p.write_text(prefix+'= '+json.dumps(data,ensure_ascii=False)+';\n')
print(f'Video list cover bytes: {before:,} -> {after:,}; saved {(1-after/before)*100:.1f}%')
