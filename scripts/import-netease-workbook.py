"""Import the user-approved additions from the reviewed workbook, without editing it."""
import argparse
import hashlib
import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile

NS = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
REPLACEMENT_ID = 'air-single-qishui-7152046449629497346'
SKIP_IDS = {'2081300661', '2052405892'}  # Remix / live alternatives the user declined.
CREDIT = re.compile(r'^(?:PGM|Auto[ -]?Tune|词(?:[（(]|[:：\s])|曲(?:[（(]|[:：\s])|作词|作曲|作詞|作曲|编曲|編曲|制作|製作|监制|製作人|母带|母帶|混音|混縮|混母|缩混|录音|錄音|人声|配唱|和声|和音|合声|吉他|贝斯|贝司|钢琴|键盘|合成器|鼓组|架子鼓|音频|音乐总监|音乐统筹|音乐制作|音乐发行|音乐版权|音乐营销|制作总监|执行|总策划|策划|总撰稿|撰稿|总营销|营销|宣传|推广|文案|支持|设计|封面|视频制作|特别鸣谢|艺人团队|艺人厂牌|项目|商务|财务|承制|供图|文字呈现|后期制作|舞团|秀导|电子键盘|原唱|改编歌曲词曲版权|Release Date|Recorded\s+at|沙塔尔|萨塔尔|弹布尔|都塔尔|低音热瓦普|笛子|打击乐|管乐组|小号|富鲁格号|次中音萨克斯|上低音萨克斯|DJ\s*[:：])', re.I)
SECTION = re.compile(r'^(?:intro|outro(?:\s+talk)?|verse\s*\d*|hook|bridge\s*\d*|chorus|acapella)(?:\s*\([^)]*\))?$', re.I)
CHINESE = re.compile(r'[\u3400-\u9fff]')


def is_credit(text):
    # Require a credit delimiter except for the few explicit undelimited credit
    # formats. For example, the lyric “和音乐一同睡去” is not a 和音 credit.
    return bool((CREDIT.match(text) or text.startswith(('品牌视觉', '制片人')) or re.match(r'^Auto[ -]*Tune', text, re.I)) and (':' in text or '：' in text or text.startswith(('编曲 ', 'Recorded At', 'Recorded   at', 'Release Date'))))


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')


def extract(path):
    with ZipFile(path) as archive:
        strings = ET.fromstring(archive.read('xl/sharedStrings.xml')).findall('s:si', NS)
        cells = []
        for row in ET.fromstring(archive.read('xl/worksheets/sheet1.xml')).findall('s:sheetData/s:row', NS):
            index = int(row.get('r'))
            if index == 1:
                continue
            record = {'row': index}
            for cell in row.findall('s:c', NS):
                col = re.sub(r'\d', '', cell.get('r'))
                value = cell.find('s:v', NS)
                text = value.text if value is not None else ''
                if cell.get('t') == 's':
                    rich = strings[int(text)]
                    text = ''.join(node.text or '' for node in rich.findall('.//s:t', NS))
                    if col == 'G':
                        record['sourceRuns'] = [{'text': ''.join(n.text or '' for n in run.findall('s:t', NS)), 'color': (run.find('s:rPr/s:color', NS).attrib if run.find('s:rPr/s:color', NS) is not None else {})} for run in rich.findall('s:r', NS)]
                elif cell.get('t') == 'inlineStr':
                    text = ''.join(n.text or '' for n in cell.findall('.//s:t', NS))
                record[col] = text
            cells.append(record)
        return cells


def clean(record, artists, source_labels):
    result, translations, previous = [], 0, ''
    labels = {re.sub(r'\s+', '', a).lower() for a in artists}
    labels.update(['air', '艾热', '艾热air', '合', '合唱', 'hook', 'verse', 'chorus', '念白', '维吾尔语', '部落密语'])
    labels.update(source_labels)
    for number, raw in enumerate(record['G'].splitlines(), 1):
        text, kind = raw.strip(), 'lyric'
        if not text:
            continue
        if translations:
            kind, translations = 'annotation', translations - 1
        elif '歌词大意' in text:
            kind, translations = 'annotation', 8 if record['row'] == 3 else 4
        elif text == '纯音乐，请欣赏':
            kind = 'annotation'
        elif is_credit(text) or any(s in text for s in ['版权声明', '未经著作权人', '音乐项目工作团队', '有限公司', 'Universal Music Publishing', '排名不分先后']):
            kind = 'credit'
        elif 'PROD.BY' in text.upper() or text.startswith('【《暗黑破坏神') or '~hai' in text or '这次完了' in text:
            kind = 'annotation'
        elif number == 1 and (' - ' in text or text.startswith('《') and text.endswith('》')):
            kind = 'annotation'
        elif re.fullmatch(r'[.。…\s]+', text) or SECTION.fullmatch(text.strip('()（） ')):
            kind = 'annotation'
        elif re.match(r'^feat\.?\s*', text, re.I) and re.sub(r'^feat\.?\s*', '', text, flags=re.I).replace(' ', '').lower() in labels:
            kind = 'speaker'
        elif text.endswith(('：', ':')):
            kind = 'speaker'
        else:
            # Credits have already been removed. Strip speaker/section prefixes,
            # while retaining their actual sung text and the original source.
            match = re.match(r'^(.{1,35}?)\s*[:：]\s*(.*)$', text)
            if match:
                label, rest = match.groups()
                normalized = re.sub(r'\s+', '', label).lower()
                if normalized in labels or SECTION.fullmatch(label) or any(s in normalized for s in ['cypher', 'verse', 'hook']):
                    if rest and re.sub(r'\s+', '', rest).lower() not in labels:
                        text = rest
                    else:
                        kind = 'speaker'
            if kind == 'lyric' and re.fullmatch(r'[（(].*[)）]', text):
                inside = text[1:-1].strip()
                if CHINESE.search(inside) and previous and not CHINESE.search(previous) and not re.fullmatch(r'[胡呀哇恰呼哈呐啦喔哦啊嗨嘿诶嗯唔咿噢哟嗷\s]+', inside):
                    kind = 'annotation'
                elif inside.startswith('部落密语：'):
                    text = inside.split('：', 1)[1]
                else:
                    text = inside
            if kind == 'lyric':
                # Parenthetical Chinese glosses attached to a foreign word are
                # translations, not additional sung words.
                text = re.sub(r'(?<=[A-Za-z0-9])[（(]([^()（）]*[\u3400-\u9fff][^()（）]*)[)）]', '', text)
                text = re.sub(r'\s*[×xX]\s*N\s*$', '', text)
                text = text.strip()
                if not text:
                    kind = 'annotation'
        result.append({'kind': kind, 'text': text, 'sourceLine': number, **({'originalText': raw} if text != raw.strip() else {})})
        if kind == 'lyric':
            previous = text
    if translations:
        raise ValueError(f"Unfinished translation block: row {record['row']}")
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('workbook', type=Path)
    parser.add_argument('review', type=Path)
    parser.add_argument('--sources-root', type=Path, default=Path(__file__).resolve().parents[2] / 'lyrics')
    args = parser.parse_args()
    review = json.loads(args.review.read_text())
    selected = {r['row']: r for r in review['unique'] if r['status'] not in ['已在歌词搜索', '恢复收录']}
    rows = extract(args.workbook)
    source_labels = {re.sub(r'\s+', '', line.strip().rstrip(':：')).lower() for r in rows for line in r.get('G', '').splitlines() if line.strip().endswith((':', '：')) and not is_credit(line.strip())}
    byrow = {r['row']: r for r in rows}
    selected[81] = next(r for r in review['unique'] if r['row'] == 81)
    catalog, provided, manifest, seen = [], [], [], set()
    replacement = None
    for row, reviewed in sorted(selected.items()):
        raw = byrow[row]
        song_id = re.search(r'[?&]id=(\d+)', raw['I']).group(1)
        if song_id in SKIP_IDS or song_id in seen:
            continue
        seen.add(song_id)
        if raw['A'] != reviewed['title']:
            raise ValueError(f'Source title changed at row {row}')
        is_replacement = song_id == '1980392121'
        track_id = REPLACEMENT_ID if is_replacement else 'netease-' + song_id
        title = '人来疯 (2022 Live)' if is_replacement else raw['A'].replace('\xa0', ' ')
        artists = raw['B'].split('/')
        live = bool(re.search(r'\blive\b|LIVE版', raw['A'], re.I))
        year = raw['D'][:4]
        version_label = (year + '现场版') if live else (year + '早期发行版') if row in [178, 179] else '录音室版' if row in [40, 69] else '原版' if row == 91 else ''
        url = 'https://music.163.com/song?id=' + song_id
        lines = clean(raw, artists, source_labels)
        no_lyrics = raw['G'].strip() == '纯音乐，请欣赏'
        entry = {'id': track_id, 'title': title, 'artists': artists, 'album': raw['C'] or '未标注专辑', 'releaseDate': raw['D'], 'group': '现场版本' if live else '专辑外单曲', 'version': version_label or '录音室版', 'aliases': [raw['A'], '人来疯'] if is_replacement else [raw['A']], 'sourceUrl': url, 'listenUrl': url, 'neteaseSongId': song_id, 'sourceWorkbookRow': row, 'includeInAuthorStatistics': False}
        if version_label:
            entry['versionLabel'] = version_label
        if no_lyrics:
            entry['lyricsStatus'], entry['hasLyrics'] = 'no_lyrics', False
        elif not any(line['kind'] == 'lyric' for line in lines):
            raise ValueError(f'No lyric content after cleanup: {title}')
        else:
            provided.append({'id': track_id, 'title': title, 'artists': artists, 'album': raw['C'], 'suppliedBy': 'user', 'sourceSheet': '歌词全文', 'sourceRow': row, 'sourceUrl': url, 'ownership': raw['H'], 'sourceRuns': raw.get('sourceRuns', []), 'originalBlock': raw['G'], 'credits': [raw['F']], 'lines': lines, **({'replacesProvided': True} if is_replacement else {})})
        if is_replacement:
            replacement = entry
        else:
            catalog.append(entry)
        manifest.append({'row': row, 'id': track_id, 'title': title, 'songId': song_id, 'replacement': is_replacement, 'hasLyrics': not no_lyrics, 'lineCount': sum(line['kind'] == 'lyric' for line in lines)})
    if len(catalog) != 103 or len(provided) != 103 or not replacement:
        raise ValueError('Expected 103 additions (one instrumental) and one lyric replacement')
    common = {'schemaVersion': 1, 'suppliedBy': 'user', 'suppliedAt': '2026-11-12', 'sourceWorkbookSha256': hashlib.sha256(args.workbook.read_bytes()).hexdigest()}
    write(args.sources_root / '网易云批量补充/收录目录.json', {**common, 'tracks': catalog, 'overrides': [replacement]})
    write(args.sources_root / '用户补充/2026-11-12-网易云批量导入.lyrics.json', {**common, 'notes': ['用户指定人来疯使用2022 Live版、沙使用录音室版、酒精中毒使用原版；其他待补充条目分别保留版本。', '原文与演唱高亮仅保留在本地来源资料；公开搜索不包含制作署名、演唱者标签及翻译注释。'], 'tracks': provided})
    links_path = args.sources_root / '用户补充/收听链接.json'
    links = json.loads(links_path.read_text())
    links['tracks'][REPLACEMENT_ID] = {'title': replacement['title'], 'url': replacement['listenUrl'], 'platform': 'netease', 'songId': 1980392121, 'verification': 'user_selected_workbook_version', 'sourceSheet': '歌词全文', 'sourceRow': 81, 'updatedAt': '2026-11-12'}
    write(links_path, links)
    write(args.sources_root / '曲库核对/2026-11-12-批量导入记录.json', {**common, 'addedCount': len(catalog), 'replacementCount': 1, 'excludedSongIds': sorted(SKIP_IDS), 'tracks': manifest})
    print(json.dumps({'added': len(catalog), 'replacement': replacement['title'], 'suppliedTexts': len(provided), 'instrumentals': [x['title'] for x in catalog if not x.get('hasLyrics', True)], 'liveAdditions': sum(x['group'] == '现场版本' for x in catalog)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
