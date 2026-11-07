"""Refresh public Bilibili cover metadata for the local demo."""
import concurrent.futures
import json
import pathlib
import re
import urllib.request
from io import BytesIO
from PIL import Image

root = pathlib.Path(__file__).resolve().parent
records = json.loads((root / "data.js").read_text().split("=", 1)[1].rstrip(";\n"))
records += json.loads((root / "supplement-data.js").read_text().split("=", 1)[1].rstrip(";\n"))["vlogs"]
cached = json.loads((root / "stage-covers.js").read_text().split("=", 1)[1].rstrip(";\n"))
video_ids = sorted({m.group() for row in records if (m := re.search(r"BV[a-zA-Z0-9]{10}", row["url"]))})
asset_dir = root / "assets" / "stage"
asset_dir.mkdir(exist_ok=True)

def request(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Referer": "https://www.bilibili.com/"})
    with urllib.request.urlopen(req, timeout=15) as response:
        return response.read()

def fetch(video_id):
    if video_id in cached and (root / cached[video_id]["cover"]).exists():
        return video_id, cached[video_id]
    try:
        payload = json.loads(request("https://api.bilibili.com/x/web-interface/view?bvid=" + video_id))
        if payload.get("code") != 0:
            return video_id, None
        info = payload["data"]
        image_url = info["pic"].replace("http://", "https://", 1)
        image_bytes = request(image_url)
        if not image_bytes.startswith((b"\xff\xd8", b"\x89PNG", b"RIFF")):
            return video_id, None
        image = Image.open(BytesIO(image_bytes)).convert("RGB")
        image.thumbnail((960, 540))
        image.save(asset_dir / (video_id + ".webp"), "WEBP", quality=76, method=6)
        return video_id, {"cover": "assets/stage/" + video_id + ".webp", "title": info["title"], "source": "https://www.bilibili.com/video/" + video_id}
    except Exception:
        return video_id, None

with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    results = list(pool.map(fetch, video_ids))
covers = {video_id: info for video_id, info in results if info}
(root / "stage-covers.js").write_text("window.AIR_STAGE_COVERS = " + json.dumps(covers, ensure_ascii=False) + ";\n")
print(json.dumps({"requested": len(video_ids), "covers_saved": len(covers), "unavailable": [video_id for video_id, info in results if not info]}, ensure_ascii=False))
