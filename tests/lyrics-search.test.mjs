import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {createRequire} from 'node:module';
import {normalizeLyric,toSimplified} from '../scripts/lyrics-normalization.mjs';
import {isPublicPath,publicFiles} from '../scripts/public-files.mjs';

const root=new URL('../',import.meta.url);
const module={exports:{}};
const require=createRequire(new URL('lyrics-search.js',root));
runInNewContext(await readFile(new URL('lyrics-search.js',root),'utf8'),{module,require,URL});
const api=module.exports;
const load=async path=>JSON.parse(await readFile(new URL(path.split('?')[0],root),'utf8'));
const catalog=await load('lyrics-data/catalog.json');
const collaborationSelection=await load('tests/fixtures/collaboration-selection.json');

test('239 collected songs and versions are present, including five title-only tracks',()=>{
  assert.equal(catalog.tracks.length,239);assert.equal(catalog.lyricCount,234);
  assert.equal(new Set(catalog.tracks.map(t=>t.id)).size,239);
  assert.deepEqual(catalog.tracks.filter(t=>!t.hasLyrics).map(t=>t.title),['引','石头','日出','尾声吗？','LIFE LIKE THIS 2016']);
});
test('merged artist credits use one name per performer and retain collaborators',async()=>{
  const client=api.createClient({loadJson:load});
  assert.deepEqual((await client.search('父与子')).rows.find(track=>track.title==='父与子').artists,['Max马俊','艾热AIR']);
  for(const track of catalog.tracks){
    const keys=track.artists.map(name=>name.normalize('NFKC').replace(/\s+/gu,'').toLowerCase());
    assert.equal(new Set(keys).size,keys.length,track.title);
    if (track.artists.includes('黑色站台') && track.id.startsWith('workbook-20261129-')) assert.deepEqual(track.artists,['黑色站台']);
    else assert.equal(track.artists.filter(name=>name==='艾热AIR').length,1,track.title);
    assert.ok(!track.artists.some(name=>['艾热','艾热 AIR','Kigga','派克特'].includes(name)),track.title);
  }
  assert.deepEqual(catalog.tracks.find(track=>track.title==='无风带').artists,['陈卓璇','艾热AIR']);
  assert.deepEqual(catalog.tracks.find(track=>track.title==='Blur out(#STONA GANG)').artists,['艾热AIR','白路COIN','AceToy']);
  assert.ok(catalog.tracks.find(track=>track.title==='山河').artists.includes('派克特（PACT）'));
  assert.ok(catalog.tracks.find(track=>track.title==='放下放不下').artists.includes('KIGGA'));
});
test('phrases find songs across all five collections and title/lyric hits are merged',async()=>{
  const client=api.createClient({loadJson:load});
  for(const [query,title]of [['如何卸下伪装','蓝色星球'],['渴望获得肯定','小人物'],['赐予我的能量','天际线'],['太阳再次升起','始 (Outro)'],['故乡呀 千里万里','千里万里'],['愿意为你面对所有危险','因为你']]){
    const result=await client.search(query);
    assert.ok(result.rows.some(t=>t.title===title&&t.lyricMatch),query);
    assert.equal(new Set(result.rows.map(t=>t.id)).size,result.rows.length);
  }
  const song=await client.search('用音乐安慰你');assert.equal(song.rows.filter(t=>t.title==='用音乐安慰你').length,1);
});
test('single characters search lyric lines with snippets, script conversion and album filters',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  for(const query of ['爱','家','风','愛','a','1']){
    const key=api.normalize(query),result=await client.search(query);
    const expected=catalog.tracks.filter(track=>(texts[track.id]||[]).some(line=>api.normalize(line).includes(key)));
    assert.ok(expected.length,query);
    assert.deepEqual(Array.from(result.rows.filter(row=>row.lyricMatch),row=>row.id).sort(),expected.map(track=>track.id).sort(),query);
    for(const row of result.rows.filter(row=>row.lyricMatch)){
      assert.ok(row.matchingLines.length>0&&row.matchingLines.length<=2);
      assert.ok(row.matchingLines.every(line=>api.normalize(line).includes(key)));
      assert.ok(!api.highlight(row.matchingLines[0],query).includes('<mark></mark>'));
    }
  }
  const filtered=await client.search('爱','AIR PLAN');
  assert.ok(filtered.rows.length);assert.ok(filtered.rows.every(row=>row.group==='AIR PLAN'));
  assert.equal(api.highlight('爱是我的动机','愛'),'<mark>爱</mark>是我的动机');
  assert.ok((await client.search(' ！ ')).rows.every(row=>!row.lyricMatch));
});
test('missing links and missing lyric indexes still allow title search',async()=>{
  const client=api.createClient({loadJson:load});
  const titleOnly=(await client.search('石头')).rows.find(t=>t.title==='石头');
  assert.ok(titleOnly);assert.equal(titleOnly.hasLyrics,false);assert.equal(titleOnly.lyricMatch,false);
  const earlyAir=(await client.search('AIR')).rows.find(t=>t.title==='AIR');
  assert.ok(earlyAir);assert.equal(api.safeLink(earlyAir.listenUrl),'https://music.163.com/program?id=2056403064');
  assert.equal(api.safeLink('javascript:alert(1)'),null);
});
test('all queries and snippets reuse one prepared dataset without per-query downloads',async()=>{
  const requested=[];const client=api.createClient({loadJson:async path=>{requested.push(path);return load(path);}});
  await client.prepare();
  assert.equal((await client.search('')).rows.length,catalog.tracks.length);
  assert.ok((await client.search('耶')).rows.some(t=>t.title==='耶'));
  assert.equal(requested.length,1);
  for (const query of ['世界','孤独','故乡','时间','如何卸下伪装','爱']) {
    const result=await client.search(query);
    for (const track of result.rows.filter(track=>track.lyricMatch)) {
      assert.ok(track.matchingLines.length>0&&track.matchingLines.length<=2);
      assert.ok(track.matchingLines.every(line=>api.normalize(line).includes(api.normalize(query))));
    }
  }
  await client.publicLines();
  assert.equal(requested.length,1);
  assert.equal(requested[0],'lyrics-data/search.json');
});
test('album filtering applies to both phrase matches and title matches',async()=>{
  const client=api.createClient({loadJson:load});
  const result=await client.search('世界','AIR PLAN');
  assert.ok(result.rows.length);assert.ok(result.rows.every(t=>t.group==='AIR PLAN'));
  assert.equal((await client.search('','专辑外单曲')).rows.length,147);
});
test('release-year filtering applies to confirmed and unknown years',async()=>{
  const client=api.createClient({loadJson:load});
  assert.deepEqual(catalog.years,[...new Set(catalog.tracks.map(track=>track.year).filter(Number.isInteger))].sort((a,b)=>b-a));
  assert.ok(catalog.tracks.every(track=>track.year===null||Number.isInteger(track.year)));
  for(const year of catalog.years){
    const result=await client.search('',String(year));
    assert.deepEqual(Array.from(result.rows,row=>row.id).sort(),catalog.tracks.filter(track=>track.year===year).map(track=>track.id).sort());
  }
  const unknown=await client.search('','unknown-year');
  assert.deepEqual(Array.from(unknown.rows,track=>track.title),['LEAVE']);
  assert.ok((await client.search('LEAVE','unknown-year')).rows.some(track=>track.id==='workbook-20261129-57'));
  for(const [row,title,year] of [[51,'白鸽',2012],[52,'活血化淤',2010],[53,'伤心的歌',2010],
    [54,'微笑',2013],[55,'One Mic',2015],[56,'Real',2013],[58,'回家',2012]]){
    const id=`workbook-20261129-${row}`;
    assert.ok((await client.search(title,String(year))).rows.some(track=>track.id===id&&track.year===year),title);
  }
  const zhouxuan=(await client.search('可能','2026')).rows.find(track=>track.id==='hot-love-zhouxuan');
  assert.ok(zhouxuan?.lyricMatch);assert.ok(zhouxuan.matchingLines.some(line=>line.includes('可能')));
  assert.ok(!(await client.search('可能','2025')).rows.some(track=>track.id==='hot-love-zhouxuan'));
  assert.ok(api.metadataResults(catalog,'周旋','2026').some(track=>track.id==='hot-love-zhouxuan'));
  assert.ok(!api.metadataResults(catalog,'周旋','2025').some(track=>track.id==='hot-love-zhouxuan'));
  for(const year of ['2025','2026'])assert.ok((await client.search('爱',year)).rows.every(track=>track.year===Number(year)));
  assert.equal(catalog.tracks.find(track=>track.id==='air-single-qishui-7152046449629497346').year,2022);
  assert.equal(catalog.tracks.find(track=>track.id==='air-single-rapzh-78511').year,2018);
  assert.ok(!JSON.stringify(catalog).includes('用户提供文本'));
  const years=Array.from((await client.search('可能')).rows,track=>track.year);
  assert.deepEqual(years,[...years].sort((a,b)=>b-a));
});
test('local matching respects line boundaries and snapshot text exactly matches supplied text',async()=>{
  const snapshot=await load('lyrics-data/search.json'),text=await load('lyrics-data/user-text.json');
  assert.equal(snapshot.version,catalog.version);
  assert.deepEqual(snapshot.catalog,catalog);assert.deepEqual(snapshot.texts,text.tracks);
  const client=api.createClient({loadJson:load});
  const track=catalog.tracks.find(track=>track.title==='千里万里');
  const query='亲人呐待我欢聚物是人非没错对';
  assert.ok(!text.tracks[track.id].some(line=>api.normalize(line).includes(query)));
  assert.ok(!(await client.search(query)).rows.some(row=>row.id===track.id&&row.lyricMatch));
});
test('failed or mismatched lyric data preserves title results and can be retried',async()=>{
  let tries=0;const requested=[];
  const client=api.createClient({loadJson:async path=>{
    requested.push(path);
    if(path.includes('catalog'))return catalog;
    if(path.includes('search.json'))throw Error('text offline');
    if(++tries===1)throw Error('offline');
    return load(path);
  }});
  const failed=await client.search('千里万里');assert.ok(failed.lyricError);assert.ok(failed.rows.some(t=>t.title==='千里万里'&&!t.lyricMatch));
  const recovered=await client.search('千里万里');
  assert.equal(recovered.lyricError,null);assert.equal(tries,2);
  assert.ok(recovered.rows.some(t=>t.title==='千里万里'&&t.lyricMatch&&t.matchingLines.length));
  assert.ok(!requested.some(path=>path.includes('/shards/')));
  const stale=api.createClient({loadJson:async path=>path.includes('catalog')?catalog:{version:'old',tracks:{}}});
  assert.ok((await stale.search('石头')).lyricError);
  const incomplete=api.createClient({loadJson:async path=>path.includes('catalog')?catalog:{version:catalog.version,tracks:{}}});
  assert.ok((await incomplete.search('石头')).lyricError);
});
test('punctuation and case normalize, and highlighting escapes supplied text',()=>{
  assert.equal(api.normalize('We， LOVE！音乐'),'welove音乐');
  assert.equal(api.highlight('<我和你> 像空气','我和你'),'&lt;<mark>我和你</mark>&gt; 像空气');
  assert.equal(api.highlight('我 和 你','我和你'),'<mark>我 和 你</mark>');
});
test('packaging exposes lyric text and metadata without hash-index files',async()=>{
  assert.deepEqual(publicFiles.filter(path=>path.startsWith('lyrics-data/')).sort(),['lyrics-data/catalog.json','lyrics-data/search.json','lyrics-data/user-text.json']);
  assert.ok(!(await readdir(new URL('lyrics-data/',root))).includes('shards'));
  assert.equal(isPublicPath('lyrics-data/shards/abc.json'),false);
  assert.equal(isPublicPath('lyrics-data/shards/ab.json'),false);
  assert.equal(isPublicPath('lyrics-data/files.mjs'),false);
  assert.equal(isPublicPath('scripts/build-lyrics-search.mjs'),false);
  assert.equal(isPublicPath('../lyrics/原始歌词.txt'),false);
  assert.equal(isPublicPath('lyrics-data/air-plan-text.json'),false);
  assert.equal(isPublicPath('lyrics-data/user-text.json'),true);
  const text=await load('lyrics-data/user-text.json');
  assert.equal(text.version,catalog.version);
  assert.equal(Object.keys(text.tracks).length,234);
});
test('supplied songs join AIR PLAN in snippet coverage without changing the song catalog',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  assert.equal(catalog.snippetCount,234);
  assert.deepEqual(catalog.tracks.filter(t=>t.hasPublicText).map(t=>t.id).sort(),Object.keys(texts).sort());
  for(const [query,title]of [['谁能耐心地听','小人物'],['我最万能的妈妈','巨人'],['我把真情实感录进了伴奏','现实的生活'],['无法刻意准备','无言以对'],['如何卸下伪装','蓝色星球']]){
    const track=(await client.search(query)).rows.find(t=>t.title===title);
    assert.ok(track?.lyricMatch&&track.hasPublicText,query);
    assert.ok(texts[track.id].some(line=>api.normalize(line).includes(api.normalize(query))),title);
  }
});
test('five new supplied songs support snippets, aliases and incomplete original-language sections',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  for(const [query,title]of [['微风在摇曳','我听闻过你看得见的一切'],['拥抱自己 信任自己','超级电脑'],['中了胜利的毒','耶'],['谁不想放轻松','时空对讲机'],['这份赐予我的能量','天际线']]){
    const track=(await client.search(query)).rows.find(t=>t.title===title);
    assert.ok(track?.lyricMatch&&track.hasPublicText,query);
    assert.ok(texts[track.id].some(line=>api.normalize(line).includes(api.normalize(query))),title);
  }
  const alias=(await client.search('我听闻你看得见的一切')).rows;
  assert.ok(alias.some(t=>t.title==='我听闻过你看得见的一切'));
  const superAi=catalog.tracks.find(t=>t.title==='超级电脑');
  assert.ok(!texts[superAi.id].some(line=>line.includes('不要反覆')));
  assert.ok(!(await client.search('不要反覆纠结')).rows.some(t=>t.id===superAi.id));
  for(const title of ['不是今天']){
    const track=catalog.tracks.find(t=>t.title===title);
    assert.equal(track.hasLyrics,true);assert.equal(track.hasPublicText,true);
  }
  assert.equal(catalog.tracks.find(t=>t.title==='引').hasLyrics,false);
});
test('duplicate song labels, ads, credits and translations do not pollute supplied lyrics',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  const enough=catalog.tracks.find(t=>t.title==='受够了'),falling=catalog.tracks.find(t=>t.title==='星球坠落');
  assert.ok(texts[falling.id].some(line=>line.includes('想摘下星星给你')));
  assert.ok(!texts[enough.id].some(line=>line.includes('想摘下星星给你')));
  assert.equal(texts[falling.id].length,69);
  for(const query of ['追娱乐八卦','试听流行音乐','说唱音乐课程','svg咨询心理专家','欣赏东亚音乐'])assert.equal((await client.search(query)).rows.length,0,query);
  for(const lines of Object.values(texts))assert.ok(lines.every(line=>!line.startsWith('编曲：')&&!line.startsWith('制作人：')));
  assert.ok(!(await client.search('表达你的尊重')).rows.some(t=>t.title==='WESTSIDE'));
  const english=(await client.search('Show your respect')).rows.find(t=>t.title==='WESTSIDE');
  assert.ok(english?.lyricMatch);
});
test('all eleven duet songs have supplied snippets and multiline translations stay separate',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  const duet=catalog.tracks.filter(t=>t.group==='幸存者的负罪感');
  assert.equal(duet.length,11);assert.ok(duet.every(t=>t.hasPublicText&&texts[t.id]?.length));
  for(const [query,title]of [['音乐不会背叛我','生而为人总错过'],['天马行空握着铅笔','没时间流眼泪'],['感情就像天气','头头是道'],['光阴的马车','别怕变老'],['乡野的声音','乡野传说'],['太阳再次升起','始 (Outro)']]){
    const track=(await client.search(query)).rows.find(t=>t.title===title);
    assert.ok(track?.lyricMatch&&track.hasPublicText,query);
    assert.ok(texts[track.id].some(line=>api.normalize(line).includes(api.normalize(query))),title);
  }
  const human=catalog.tracks.find(t=>t.title==='生而为人总错过');
  assert.ok(!texts[human.id].some(line=>line.includes('我仅仅是一介凡人')));
  const final=catalog.tracks.find(t=>t.title==='始 (Outro)');
  assert.ok(!texts[final.id].some(line=>line.includes('哦,怜悯我')));
  for(const query of ['音乐流媒体服务','歌手周边商品','试听嘻哈说唱'])assert.equal((await client.search(query)).rows.length,0,query);
});
test('previously supplied singles retain their matching lines after the selected live replacement',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  const supplied=[['千里万里',71],['喀什之声',48],['RIA',95],['你知道我的名字 (全明星街球派对郭艾伦球星曲)',62],['关了吗 (2023年秋季全国中小学消防安全公开课推广曲)',75],['飞驰新疆（QQ飞车飞驰新疆文创版本主题曲）',96],['午夜伤心电台',72]];
  for(const [title,lineCount]of supplied){
    const track=catalog.tracks.find(t=>t.title===title);
    assert.ok(track?.hasPublicText,title);
    if(track.lyricScope!=='air_selected_excerpt')assert.equal(texts[track.id].length,lineCount,title);
    for(const line of new Set(texts[track.id])){
      const match=(await client.search(line,'专辑外单曲')).rows.find(t=>t.id===track.id);
      assert.ok(match?.lyricMatch&&match.hasPublicText,`${title}: ${line}`);
    }
  }
  const qianli=catalog.tracks.find(t=>t.title==='千里万里');
  assert.ok(!texts[qianli.id].includes('维吾尔语：'));
  assert.ok(!(await client.search('维吾尔语')).rows.some(t=>t.id===qianli.id));
  const midnight=catalog.tracks.find(t=>t.title==='午夜伤心电台');
  assert.ok(!texts[midnight.id].includes('派克特：'));
  assert.equal(catalog.tracks.filter(t=>t.group==='专辑外单曲'&&t.hasLyrics&&!t.hasPublicText).length,0);
});
test('six more supplied singles match every provided line and exclude production credits',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  const supplied=[['我到新疆去',95],['喀什Freestyle',36],['起舞',71],['划破天际的心 (电影《好像也没那么热血沸腾》插曲)',64],['因为你',60],['风语画江湖',57]];
  for(const [title,lineCount]of supplied){
    const track=catalog.tracks.find(t=>t.title===title);
    assert.ok(track?.hasPublicText,title);
    assert.equal(texts[track.id].length,lineCount,title);
    for(const line of new Set(texts[track.id])){
      const match=(await client.search(line,'专辑外单曲')).rows.find(t=>t.id===track.id);
      assert.ok(match?.lyricMatch&&match.hasPublicText,`${title}: ${line}`);
    }
  }
  const because=catalog.tracks.find(t=>t.title==='因为你');
  assert.ok(!texts[because.id].some(line=>line.startsWith('吉他：')||line.includes('心心向上')));
  assert.ok(!(await client.search('心心向上')).rows.some(t=>t.id===because.id));
  assert.deepEqual(catalog.tracks.filter(t=>t.group==='专辑外单曲'&&t.hasLyrics&&!t.hasPublicText).map(t=>t.title),[]);
});
test('eight supplied album tracks have matching text without replacing the other Invincible version',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  for(const [id,lineCount]of [['aisi-07',72],['aisi-09',103],['aisi-10',74],['aisi-11',9],['aisi-12',32],['aisi-13',42],['aisi-14',56],['aisi-16',120]]){
    const track=catalog.tracks.find(t=>t.id===id);
    assert.ok(track?.hasPublicText,id);if(track.lyricScope!=='air_selected_excerpt')assert.equal(texts[id].length,lineCount,id);
    for(const line of new Set(texts[id])){
      const match=(await client.search(line,'艾·思集')).rows.find(t=>t.id===id);
      assert.ok(match?.lyricMatch&&match.hasPublicText,`${id}: ${line}`);
    }
  }
  assert.ok(texts['aisi-15'].includes('天下无敌哈 瓷你自认为'));
  assert.ok(!texts['aisi-15'].includes('快对号入座 没真本领降不住我'));
  const version2=catalog.tracks.find(t=>t.id==='aisi-16');
  assert.ok(version2.aliases.includes('天下无敌！'));
  assert.ok(version2.artists.includes('王以太')&&version2.artists.includes('李佳隆'));
  assert.ok(!texts['aisi-07'].some(line=>line.includes('脑部体操')||line.includes('（说唱歌手）')));
  assert.ok(!(await client.search('脑部体操')).rows.some(t=>t.id==='aisi-07'));
  assert.ok(texts['aisi-07'].includes('oyun neridin chiqqanti'));
});
test('the remaining seven album lyrics are searchable and confirmed scope is preserved',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  for(const [id,lineCount]of [['aisi-15',50],['aisi-06',89],['aisi-17',46],['aisi-20',92],['aisi-21',96],['aisi-22',39]]){
    const track=catalog.tracks.find(t=>t.id===id);
    assert.ok(track?.hasPublicText,id);if(track.lyricScope!=='air_selected_excerpt')assert.equal(texts[id].length,lineCount,id);
    for(const line of new Set(texts[id])){
      const match=(await client.search(line,'艾·思集')).rows.find(t=>t.id===id);
      assert.ok(match?.lyricMatch&&match.hasPublicText,`${id}: ${line}`);
    }
  }
  const album=catalog.tracks.filter(t=>t.group==='艾·思集');
  assert.equal(album.filter(t=>t.hasPublicText).length,19);
  assert.deepEqual(album.filter(t=>t.lyricsStatus==='no_lyrics').map(t=>t.title),['引','石头','日出','尾声吗？']);
  for(const track of album.filter(t=>t.lyricsStatus==='no_lyrics')){
    assert.equal(track.hasLyrics,false);assert.equal(texts[track.id],undefined);
    assert.ok((await client.search(track.title)).rows.some(t=>t.id===track.id&&!t.lyricMatch));
    assert.ok(api.safeLink(track.listenUrl));
  }
  assert.ok(texts['aisi-20'].includes('（We made it）'));
  assert.ok(!texts['aisi-06'].some(line=>line.includes('阿多的艺名')));
  assert.ok(!(await client.search('阿多的艺名')).rows.some(t=>t.id==='aisi-06'));
  assert.ok(texts['aisi-16'].some(line=>api.normalize(line).includes('快对号入座')));
});
test('EP and live songs plus Manmanlai support every supplied line',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  for(const [id,lineCount]of [['hot-love-oversize-pt2',56],['hot-love-zhouxuan',78],['hot-love-yiju-xingqiu',67],['hot-love-crazy-love',102],['air-live-qianchuang-baikong-2025',205],['air-single-rapzh-47361',106]]){
    const track=catalog.tracks.find(t=>t.id===id);
    assert.ok(track?.hasPublicText,id);if(track.lyricScope!=='air_selected_excerpt')assert.equal(texts[id].length,lineCount,id);
    for(const line of new Set(texts[id])){
      const match=(await client.search(line,track.group)).rows.find(t=>t.id===id);
      assert.ok(match?.lyricMatch&&match.hasPublicText,`${id}: ${line}`);
    }
    assert.ok(texts[id].every(line=>!line.startsWith('编曲：')&&!line.startsWith('音乐统筹：')&&!line.startsWith('Program：')));
  }
  assert.equal((await client.search('','太热爱')).rows.length,4);
  assert.equal((await client.search('','现场版本')).rows.length,32);
  assert.ok((await client.search('oversize pt2')).rows.some(t=>t.id==='hot-love-oversize-pt2'));
  assert.ok(catalog.tracks.filter(t=>t.hasLyrics).every(t=>t.hasPublicText));
  assert.ok(!texts['air-single-rapzh-47361'].includes('Ershat：'));
  assert.ok(!(await client.search('Argo Chain')).rows.some(t=>t.id==='air-live-qianchuang-baikong-2025'));
  assert.equal(isPublicPath('用户补充/收录控制.json'),false);
});
test('listening links preserve song versions and use authorized workbook sources',()=>{
  const linked=catalog.tracks.filter(t=>t.listenUrl);
  assert.equal(linked.length,catalog.tracks.length);
  for(const track of linked){
    const url=new URL(track.listenUrl);
    assert.equal(url.protocol,'https:',track.title);
    const music=['163cn.tv','music.163.com','y.qq.com','c6.y.qq.com'].includes(url.hostname);
    const workbook=track.id.startsWith('workbook-20261129-')||track.id==='air-single-rapzh-47362';
    assert.ok(music||(workbook&&(url.hostname==='weibo.com'||(url.hostname==='res.wx.qq.com'&&url.pathname==='/voice/getvoice'))),track.title);
    assert.ok(!track.listenUrl.includes('douyin')&&!track.listenUrl.includes('joox'),track.title);
  }
  const expected={
    'air-single-qishui-7449284964020291600':2657056210,
    'air-single-qishui-7324622657650395137':2118064744,
    'air-single-qishui-7276077975908730882':2081247803,
    'air-single-qishui-7152046449629497346':1980392121,
    'air-single-qishui-7283490988404295681':2097195954,
    'air-live-qianchuang-baikong-2025':2738934598,
    'hot-love-oversize-pt2':3404238776,
    'hot-love-zhouxuan':3404238777,
    'hot-love-yiju-xingqiu':3404238778,
    'hot-love-crazy-love':3392180083,
    'air-single-rapzh-47361':464486381,
    'air-single-rapzh-161768':1297532271,
    'aisi-15':3342254846,
    'aisi-16':3342254021,
  };
  for(const [id,songId]of Object.entries(expected))assert.equal(catalog.tracks.find(t=>t.id===id).listenUrl,`https://music.163.com/song?id=${songId}`);
  assert.notEqual(catalog.tracks.find(t=>t.id==='aisi-15').listenUrl,catalog.tracks.find(t=>t.id==='aisi-16').listenUrl);
});
test('November workbook retains and replaces the selected versions independently',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  const byId=new Map(catalog.tracks.map(track=>[track.id,track]));
  const air=byId.get('air-single-rapzh-ai-re-air');
  assert.equal(air.year,2017);
  assert.equal(air.versionLabel,'早期版');
  assert.equal(air.listenUrl,'https://music.163.com/program?id=2056403064');
  assert.equal(texts[air.id].length,55);
  assert.equal(byId.get('netease-543798290').listenUrl,'https://music.163.com/program?id=2056320346');
  assert.equal(texts['netease-543798290'].length,42);
  assert.equal(byId.get('air-single-rapzh-78511').listenUrl,'https://y.qq.com/n/ryqq_v2/songDetail/0007Tjcv33RKu0');
  const west=byId.get('workbook-20261129-26');
  assert.deepEqual(west.artists,['艾热AIR','凯撒','SAZAYI','ZANJIR']);
  const westResults=(await client.search('WESTSIDE')).rows;
  assert.ok(['air-2018-05','netease-1311319387',west.id].every(id=>westResults.some(track=>track.id===id)));
  assert.ok((await client.search('PRAY FOR MYSELF')).rows.some(track=>track.id==='air-single-rapzh-47362'&&track.hasLyrics));
  const mountain=byId.get('workbook-20261129-08');
  assert.equal(mountain.listenUrl,'https://c6.y.qq.com/base/fcgi-bin/u?__=95ST4JgHqjFh');
  assert.ok((await client.search(texts[mountain.id][0],'2026')).rows.some(track=>track.id===mountain.id&&track.lyricMatch));
  assert.equal(byId.get('workbook-20261129-19').year,2012);
  assert.equal(byId.get('workbook-20261129-65').year,2025);
});
test('Wusu is restored from the supplied workbook and translated summaries stay out of lyric matches',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  const track=catalog.tracks.find(track=>track.title==='乌苏就要你富');
  assert.ok(track?.hasPublicText);
  assert.equal(texts[track.id].length,44);
  for(const line of new Set(texts[track.id]))assert.ok((await client.search(line)).rows.some(row=>row.id===track.id&&row.lyricMatch),line);
  assert.ok(!(await client.search('让我们跟随着节奏起舞庆祝')).rows.some(row=>row.id===track.id));
  assert.ok(!texts[track.id].some(line=>line.includes('歌词大意')));
});
test('all public lyric lines are simplified and either script finds the same songs and highlights',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  assert.equal(catalog.normalization.script,'Hans');
  for(const lines of Object.values(texts))for(const line of lines){
    assert.equal(line,toSimplified(line));
    assert.equal(api.normalize(line),normalizeLyric(line));
  }
  for(const [simple,traditional,title]of [['硬着头皮','硬著頭皮','蓝色星球'],['朝着宇宙的纵深','朝著宇宙的縱深','我听闻过你看得见的一切'],['这份赐予我的能量','這份賜予我的能量','天际线'],['故乡呀千里万里','故鄉呀千里萬里','千里万里']]){
    const simplified=await client.search(simple),original=await client.search(traditional);
    assert.ok(simplified.rows.some(t=>t.title===title&&t.lyricMatch),simple);
    assert.deepEqual(simplified.rows.map(t=>t.id),original.rows.map(t=>t.id));
  }
  assert.equal(api.toSimplified('著作權與著名作品'),'著作权与著名作品');
  assert.equal(api.highlight('著作权与著名作品','著作權'),'<mark>著作权</mark>与著名作品');
  assert.equal(api.highlight('硬着头皮盲目去面对','硬著頭皮'),'<mark>硬着头皮</mark>盲目去面对');
  assert.equal(isPublicPath('vendor/package.json'),false);
});
test('workbook batch imports the approved songs exactly and preserves the three version choices',async()=>{
  const selected=JSON.parse(await readFile(new URL('tests/fixtures/netease-batch-selection.json',root),'utf8'));
  const added=catalog.tracks.filter(track=>track.id.startsWith('netease-'));
  const removed=new Set(collaborationSelection.removedTrackIds);
  assert.deepEqual(added.map(track=>track.id.slice(8)).sort(),selected.addedSongIds.filter(id=>!removed.has('netease-'+id)));
  for(const id of selected.excludedSongIds)assert.ok(!catalog.tracks.some(track=>track.listenUrl===`https://music.163.com/song?id=${id}`),id);
  const live=catalog.tracks.find(track=>track.id==='air-single-qishui-7152046449629497346');
  assert.equal(live.title,'人来疯 (2022 Live)');assert.equal(live.versionLabel,'2022现场版');assert.equal(live.group,'现场版本');
  assert.equal(live.listenUrl,'https://music.163.com/song?id=1980392121');
  assert.equal(catalog.tracks.filter(track=>track.title.startsWith('人来疯')).length,1);
  assert.equal(catalog.tracks.find(track=>track.id==='netease-2053100628').versionLabel,'录音室版');
  assert.equal(catalog.tracks.find(track=>track.id==='netease-1922588316').versionLabel,'原版');
  const instrumental=catalog.tracks.find(track=>track.id==='netease-410710937');
  assert.equal(instrumental.hasLyrics,false);assert.equal(instrumental.hasPublicText,false);
  assert.equal(catalog.groups.length,new Set(catalog.groups).size);
});
test('workbook removals and selected AIR excerpts replace the previous full duet lyrics',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  const selected=catalog.tracks.filter(track=>track.lyricScope==='air_selected_excerpt'&&!track.id.startsWith('workbook-20261129-'));
  assert.deepEqual(selected.map(track=>track.id).sort(),collaborationSelection.selectedTrackIds);
  for(const id of collaborationSelection.removedTrackIds){
    assert.ok(!catalog.tracks.some(track=>track.id===id),id);
    assert.equal(texts[id],undefined,id);
  }
  for(const example of collaborationSelection.examples){
    assert.ok((await client.search(example.include)).rows.some(row=>row.id===example.id&&row.lyricMatch),example.include);
    assert.ok(!(await client.search(example.exclude)).rows.some(row=>row.id===example.id&&row.lyricMatch),example.exclude);
  }
  for(const id of collaborationSelection.uncollectedSongIds)assert.ok(!catalog.tracks.some(track=>track.listenUrl?.includes('id='+id)),id);
  for(const track of selected)for(const line of new Set(texts[track.id])){
    if(!api.normalize(line))continue;
    assert.ok((await client.search(line,track.group)).rows.some(row=>row.id===track.id&&row.lyricMatch),`${track.title}: ${line}`);
  }
  for(const query of ['马合木提买买提','器乐录制','我仅仅是一介凡人','维吾尔族姓名中间的点'])assert.ok(!(await client.search(query)).rows.some(row=>row.lyricMatch),query);
});
test('every searchable batch line has a matching snippet and credits or translations do not become lyrics',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  const imported=catalog.tracks.filter(track=>track.id.startsWith('netease-')||track.id==='air-single-qishui-7152046449629497346');
  for(const track of imported.filter(track=>track.hasLyrics))for(const line of new Set(texts[track.id])){
    if([...api.normalize(line)].length<2)continue;
    const result=(await client.search(line,track.group)).rows.find(row=>row.id===track.id);
    assert.ok(result?.lyricMatch,`${track.title}: ${line}`);
    assert.ok(result.matchingLines.includes(line)||result.matchingLines.some(text=>api.normalize(text).includes(api.normalize(line))));
  }
  for(const query of ['PGM','Auto Tune技术','品牌视觉','制片人','歌词大意','环球音乐出版有限公司']){
    for(const row of (await client.search(query)).rows)assert.ok(!row.lyricMatch,query);
  }
  assert.ok(texts['netease-1325897054'].includes('和音乐一同睡去也要在音乐中醒来'));
  assert.ok(texts['netease-3352380473'].some(line=>line.includes('胡呀呀')));
  assert.ok(!(await client.search('不要反复纠结')).rows.some(row=>row.id==='netease-3417946083'));
  assert.ok(!(await client.search('我们准备好了')).rows.some(row=>row.id==='air-single-qishui-7152046449629497346'));
  assert.ok(!(await client.search('纯音乐请欣赏')).rows.some(row=>row.lyricMatch));
});
test('separate text files preserve lyric search when the combined download fails',async()=>{
  const requested=[];const client=api.createClient({loadJson:async path=>{
    requested.push(path);
    if(path.includes('search.json'))throw Error('combined download offline');
    return load(path);
  }});
  for(const id of ['netease-1922588316','netease-2053100628','netease-3417946083']){
    const texts=await load('lyrics-data/user-text.json'),line=texts.tracks[id].find(line=>api.normalize(line).length>8);
    assert.ok((await client.search(line)).rows.some(row=>row.id===id&&row.lyricMatch),id);
  }
  const local=api.createClient({loadJson:load});
  for(const query of ['爱','風','a','1']){
    const separate=await client.search(query),direct=await local.search(query);
    assert.equal(separate.lyricError,null,query);
    assert.deepEqual(Array.from(separate.rows.filter(row=>row.lyricMatch),row=>row.id).sort(),Array.from(direct.rows.filter(row=>row.lyricMatch),row=>row.id).sort(),query);
    assert.ok(separate.rows.filter(row=>row.lyricMatch).every(row=>row.matchingLines.length));
  }
  assert.equal(requested.length,3);
  assert.ok(!requested.some(path=>path.includes('/shards/')));
});
