"""Apply user-selected removals and AIR lyric excerpts; never modify the workbook."""
import argparse
import hashlib
import importlib.util
import json
import re
import unicodedata
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile

NS = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
BATCH = '2026-11-13-合作曲艾热筛选.lyrics.json'
SKIP_IDS = {'2081300661', '2052405892', '1987823308'}
CHINESE = re.compile(r'[\u3400-\u9fff]')
LATIN = re.compile(r'[A-Za-z]')
spec = importlib.util.spec_from_file_location('workbook_import', Path(__file__).with_name('import-netease-workbook.py'))
base_import = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base_import)


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')


def title_key(value):
    return re.sub(r'\s+', '', unicodedata.normalize('NFKC', value)).casefold()


def song_id(url):
    match = re.search(r'[?&]id=(\d+)', url)
    return match.group(1) if match else None


def extract(workbook):
    result = {}
    with ZipFile(workbook) as archive:
        strings = ET.fromstring(archive.read('xl/sharedStrings.xml')).findall('s:si', NS)
        for name, file in [('考虑删除', 'sheet1.xml'), ('合作曲艾热部分筛选', 'sheet2.xml')]:
            records = []
            for row in ET.fromstring(archive.read('xl/worksheets/' + file)).findall('s:sheetData/s:row', NS):
                if row.get('r') == '1':
                    continue
                record = {'row': int(row.get('r'))}
                for cell in row.findall('s:c', NS):
                    column = re.sub(r'\d', '', cell.get('r'))
                    value = cell.find('s:v', NS)
                    text = value.text if value is not None else ''
                    if cell.get('t') == 's':
                        rich = strings[int(text)]
                        text = ''.join(t.text or '' for t in rich.findall('.//s:t', NS))
                    elif cell.get('t') == 'inlineStr':
                        text = ''.join(t.text or '' for t in cell.findall('.//s:t', NS))
                    record[column] = text
                if record.get('A'):
                    records.append(record)
            result[name] = records
    return result


def clean_selected(text):
    lines, previous, translation = [], '', False
    for number, raw in enumerate(text.splitlines(), 1):
        value, kind = raw.strip(), 'lyric'
        if not value:
            continue
        if translation:
            kind = 'annotation'
            translation = not value.endswith((')', '）'))
        elif base_import.is_credit(value) or re.match(r'^(?:Program|器乐录制)\s*[:：]', value, re.I) or '未经权利人' in value:
            kind = 'credit'
        elif value.endswith((':', '：')):
            kind = 'speaker'
        elif value.startswith(('(', '（')) and CHINESE.search(value) and LATIN.search(previous) and value.strip('()（） ') not in ['不要', '西部爷们儿']:
            kind = 'annotation'
            translation = not value.endswith((')', '）'))
        elif re.fullmatch(r'[.。…\s]+', value):
            kind = 'annotation'
        else:
            # Only remove non-sung glosses/wrappers. Do not reconstruct omitted
            # verses, infer speaker assignments, or expand unspecified repeats.
            value = re.sub(r'(?<=[A-Za-z0-9])\s*[（(]([^()（）]*[\u3400-\u9fff][^()（）]*)[)）]', '', value)
            value = re.sub(r'\s*[×xX]\s*N\s*$', '', value)
            value = value.strip('()（） ').strip()
            if not value:
                kind = 'annotation'
        lines.append({'kind': kind, 'text': value, 'sourceLine': number, **({'originalText': raw.strip()} if value != raw.strip() else {})})
        if kind == 'lyric':
            previous = value
    if translation:
        raise ValueError('Unclosed multiline translation')
    return lines


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('workbook', type=Path)
    parser.add_argument('baseline', type=Path)
    parser.add_argument('--sources-root', type=Path, default=Path(__file__).resolve().parents[2] / 'lyrics')
    args = parser.parse_args()
    root = args.sources_root
    baseline = json.loads(args.baseline.read_text())
    tracks = baseline['tracks']
    links = json.loads((root / '用户补充/收听链接.json').read_text())['tracks']
    review = json.loads((root / '曲库核对/2026-11-12-网易云曲库核对.json').read_text())['unique']
    historical = {}
    for item in review:
        if item['status'] == '已在歌词搜索':
            for match in item.get('match', []):
                historical[match['id']] = song_id(item['url'])
    by_song = {}
    for track in tracks:
        identity = song_id(track.get('listenUrl', '')) or str(links.get(track['id'], {}).get('songId') or historical.get(track['id']) or '')
        if identity:
            by_song.setdefault(identity, []).append(track)

    def resolve(record):
        identity = song_id(record.get('I', ''))
        candidates = by_song.get(identity, []) if identity else [t for t in tracks if title_key(t['title']) == title_key(record['A'])]
        if not candidates and identity in SKIP_IDS:
            return None
        if len(candidates) != 1:
            raise ValueError(f"Ambiguous/missing track at row {record['row']}: {record['A']}")
        return candidates[0]

    source = extract(args.workbook)
    removed = []
    for record in source['考虑删除']:
        track = resolve(record)
        if track is None:
            raise ValueError('Removal does not match an existing track')
        removed.append({'id': track['id'], 'title': track['title'], 'songId': song_id(record['I']), 'sourceRow': record['row']})
    previous_ids = set()
    for path in (root / '用户补充').glob('*.lyrics.json'):
        if path.name != BATCH:
            previous_ids.update(track['id'] for track in json.loads(path.read_text())['tracks'])
    replacements, skipped = [], []
    for record in source['合作曲艾热部分筛选']:
        track = resolve(record)
        if track is None:
            skipped.append({'title': record['A'], 'songId': song_id(record['I']), 'sourceRow': record['row'], 'reason': 'version_not_collected'})
            continue
        if not record.get('G', '').strip():
            raise ValueError(f"Empty selected excerpt: {record['A']}")
        lines = clean_selected(record['G'])
        if not any(line['kind'] == 'lyric' for line in lines):
            raise ValueError(f"Selected excerpt has no lyric lines: {record['A']}")
        replacements.append({'id': track['id'], 'title': track['title'], 'aliases': track.get('aliases', []), 'artists': track['artists'], 'suppliedBy': 'user', 'lyricScope': 'air_selected_excerpt', 'sourceSheet': '合作曲艾热部分筛选', 'sourceRow': record['row'], 'sourceUrl': record.get('I', ''), 'originalBlock': record['G'], 'lines': lines, **({'replacesProvided': True} if track['id'] in previous_ids else {})})
    if len(removed) != 8 or len(replacements) != 93 or len(skipped) != 3:
        raise ValueError('Expected 8 removals, 93 existing-song excerpt updates and 3 uncollected alternatives')
    removed_ids = {item['id'] for item in removed}
    if len({item['id'] for item in replacements}) != 93 or removed_ids & {item['id'] for item in replacements}:
        raise ValueError('Duplicate or conflicting selections')
    common = {'schemaVersion': 1, 'suppliedBy': 'user', 'suppliedAt': '2026-11-13', 'sourceWorkbookSha256': hashlib.sha256(args.workbook.read_bytes()).hexdigest()}
    write(root / '用户补充' / BATCH, {**common, 'notes': ['Only the user-selected lyrics in the second worksheet enter public search; credits and translation glosses stay private.'], 'tracks': replacements})
    control_path = root / '用户补充/收录控制.json'
    control = json.loads(control_path.read_text())
    control['withdrawnTrackIds'] = list(dict.fromkeys(control['withdrawnTrackIds'] + [item['id'] for item in removed]))
    control['updatedAt'] = '2026-11-13'
    remaining = [track for track in tracks if track['id'] not in removed_ids]
    control['expectedCatalogCounts'] = {'tracks': len(remaining), 'lyrics': sum(t['hasLyrics'] for t in remaining)}
    note = '2026-11-13 按合作曲筛选表移除8首，并仅保留93条已收录合作曲的用户筛选歌词。'
    if note not in control['notes']:
        control['notes'].append(note)
    write(control_path, control)
    report = {**common, 'removed': removed, 'updated': [{'id': t['id'], 'title': t['title'], 'sourceRow': t['sourceRow'], 'lineCount': sum(line['kind'] == 'lyric' for line in t['lines'])} for t in replacements], 'skipped': skipped, 'expectedCounts': control['expectedCatalogCounts']}
    write(root / '曲库核对/2026-11-13-合作曲筛选结果.json', report)
    print(json.dumps({'removed': len(removed), 'updated': len(replacements), 'skipped': len(skipped), **control['expectedCatalogCounts']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
