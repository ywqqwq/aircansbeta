import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,stat} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
import {createRequire} from 'node:module';
import {normalizeLyric,toSimplified} from '../scripts/lyrics-normalization.mjs';
import {isPublicPath,publicFiles} from '../scripts/public-files.mjs';

const root=new URL('../',import.meta.url);
const module={exports:{}};
const require=createRequire(new URL('lyrics-search.js',root));
runInNewContext(await readFile(new URL('lyrics-search.js',root),'utf8'),{module,require,URL,TextEncoder,crypto:webcrypto});
const api=module.exports;
const load=async path=>JSON.parse(await readFile(new URL(path.split('?')[0],root),'utf8'));
const catalog=await load('lyrics-data/catalog.json');

test('78 collected songs are present, including four title-only tracks',()=>{
  assert.equal(catalog.tracks.length,78);assert.equal(catalog.lyricCount,74);
  assert.equal(new Set(catalog.tracks.map(t=>t.id)).size,78);
  assert.deepEqual(catalog.tracks.filter(t=>!t.hasLyrics).map(t=>t.title),['引','石头','日出','尾声吗？']);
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
test('missing links and missing lyric indexes still allow title search',async()=>{
  const client=api.createClient({loadJson:load});
  const titleOnly=(await client.search('石头')).rows.find(t=>t.title==='石头');
  assert.ok(titleOnly);assert.equal(titleOnly.hasLyrics,false);assert.equal(titleOnly.lyricMatch,false);
  const liveLinked=(await client.search('AIR')).rows.find(t=>t.title==='AIR');
  assert.ok(liveLinked);assert.equal(api.safeLink(liveLinked.listenUrl),'https://c6.y.qq.com/base/fcgi-bin/u?__=mt727msjqNa1');
  assert.equal(api.safeLink('javascript:alert(1)'),null);
});
test('all queries and snippets reuse one prepared dataset without per-query downloads',async()=>{
  const requested=[];const client=api.createClient({loadJson:async path=>{requested.push(path);return load(path);}});
  await client.prepare();
  assert.equal((await client.search('')).rows.length,78);
  assert.ok((await client.search('耶')).rows.some(t=>t.title==='耶'));
  assert.equal(requested.length,1);
  for (const query of ['世界','孤独','故乡','时间','如何卸下伪装']) {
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
  assert.equal((await client.search('','专辑外单曲')).rows.length,16);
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
  let tries=0;
  const client=api.createClient({hashText:async()=> 'a'.repeat(64),loadJson:async path=>{
    if(path.includes('catalog'))return catalog;
    if (!path.includes('/shards/')) throw Error('text offline');
    if(++tries===1)throw Error('offline');
    return{version:catalog.version,postings:{}};
  }});
  const failed=await client.search('石头');assert.ok(failed.lyricError);assert.ok(failed.rows.some(t=>t.title==='石头'));
  assert.equal((await client.search('石头')).lyricError,null);assert.equal(tries,2);
  const stale=api.createClient({hashText:async()=> 'b'.repeat(64),loadJson:async path=>path.includes('catalog')?catalog:{version:'old',postings:{}}});
  assert.ok((await stale.search('石头')).lyricError);
});
test('punctuation and case normalize, and highlighting escapes supplied text',()=>{
  assert.equal(api.normalize('We， LOVE！音乐'),'welove音乐');
  assert.equal(api.highlight('<我和你> 像空气','我和你'),'&lt;<mark>我和你</mark>&gt; 像空气');
  assert.equal(api.highlight('我 和 你','我和你'),'<mark>我 和 你</mark>');
});
test('each lookup shard stays small and packaging exposes only approved lyric files',async()=>{
  for(let i=0;i<256;i++){
    const path=`lyrics-data/shards/${i.toString(16).padStart(2,'0')}.json`;
    assert.ok(publicFiles.includes(path));assert.ok(isPublicPath(path));
    assert.ok((await stat(new URL(path,root))).size<90000);
  }
  assert.equal(isPublicPath('lyrics-data/files.mjs'),false);
  assert.equal(isPublicPath('scripts/build-lyrics-search.mjs'),false);
  assert.equal(isPublicPath('../lyrics/原始歌词.txt'),false);
  assert.equal(isPublicPath('lyrics-data/air-plan-text.json'),false);
  assert.equal(isPublicPath('lyrics-data/user-text.json'),true);
  const text=await load('lyrics-data/user-text.json');
  assert.equal(text.version,catalog.version);
  assert.equal(Object.keys(text.tracks).length,74);
});
test('supplied songs join AIR PLAN in snippet coverage without changing the song catalog',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  assert.equal(catalog.snippetCount,74);
  assert.deepEqual(catalog.tracks.filter(t=>t.hasPublicText).map(t=>t.id).sort(),Object.keys(texts).sort());
  for(const [query,title]of [['谁能耐心地听','小人物'],['我最万能的妈妈','巨人'],['希望这首歌能降低','现实的生活'],['无法刻意准备','无言以对'],['如何卸下伪装','蓝色星球']]){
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
  for(const title of ['在指尖跳伞','不是今天']){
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
  for(const [query,title]of [['音乐不会背叛我','生而为人总错过'],['我是孵珍珠的贝壳','没时间流眼泪'],['感情就像天气','头头是道'],['光阴的马车','别怕变老'],['乡野的声音','乡野传说'],['太阳再次升起','始 (Outro)']]){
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
test('nine supplied singles show matching lines throughout the provided text',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  const supplied=[['千里万里',71],['喀什之声',48],['RIA',95],['你知道我的名字 (全明星街球派对郭艾伦球星曲)',62],['关了吗 (2023年秋季全国中小学消防安全公开课推广曲)',75],['飞驰新疆（QQ飞车飞驰新疆文创版本主题曲）',96],['午夜伤心电台',72],['人来疯',97],['AIR',37]];
  for(const [title,lineCount]of supplied){
    const track=catalog.tracks.find(t=>t.title===title);
    assert.ok(track?.hasPublicText,title);
    assert.equal(texts[track.id].length,lineCount,title);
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
  assert.equal(catalog.tracks.filter(t=>t.group==='专辑外单曲'&&!t.hasPublicText).length,0);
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
  assert.deepEqual(catalog.tracks.filter(t=>t.group==='专辑外单曲'&&!t.hasPublicText).map(t=>t.title),[]);
});
test('eight supplied album tracks have matching text without replacing the other Invincible version',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  for(const [id,lineCount]of [['aisi-07',72],['aisi-09',103],['aisi-10',74],['aisi-11',9],['aisi-12',32],['aisi-13',42],['aisi-14',56],['aisi-16',120]]){
    const track=catalog.tracks.find(t=>t.id===id);
    assert.ok(track?.hasPublicText,id);assert.equal(texts[id].length,lineCount,id);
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
  for(const [id,lineCount]of [['aisi-15',50],['aisi-03',54],['aisi-06',89],['aisi-17',46],['aisi-20',92],['aisi-21',96],['aisi-22',39]]){
    const track=catalog.tracks.find(t=>t.id===id);
    assert.ok(track?.hasPublicText,id);assert.equal(texts[id].length,lineCount,id);
    for(const line of new Set(texts[id])){
      const match=(await client.search(line,'艾·思集')).rows.find(t=>t.id===id);
      assert.ok(match?.lyricMatch&&match.hasPublicText,`${id}: ${line}`);
    }
  }
  const album=catalog.tracks.filter(t=>t.group==='艾·思集');
  assert.equal(album.filter(t=>t.hasPublicText).length,20);
  assert.deepEqual(album.filter(t=>t.lyricsStatus==='no_lyrics').map(t=>t.title),['引','石头','日出','尾声吗？']);
  for(const track of album.filter(t=>t.lyricsStatus==='no_lyrics')){
    assert.equal(track.hasLyrics,false);assert.equal(texts[track.id],undefined);
    assert.ok((await client.search(track.title)).rows.some(t=>t.id===track.id&&!t.lyricMatch));
    assert.ok(api.safeLink(track.listenUrl));
  }
  const air=catalog.tracks.find(t=>t.title==='AIR');
  assert.equal(air.lyricsStatus,'accepted_excerpt');assert.equal(texts[air.id].length,37);
  assert.ok(texts['aisi-20'].includes('（We made it）'));
  assert.ok(!texts['aisi-06'].some(line=>line.includes('阿多的艺名')));
  assert.ok(!(await client.search('阿多的艺名')).rows.some(t=>t.id==='aisi-06'));
  assert.ok(texts['aisi-16'].includes('快对号入座 没真本领降不住我'));
});
test('new EP and live songs plus Manmanlai support every supplied line while withdrawn songs are absent',async()=>{
  const client=api.createClient({loadJson:load}),texts=await client.publicLines();
  for(const [id,lineCount]of [['hot-love-oversize-pt2',56],['hot-love-zhouxuan',78],['hot-love-yiju-xingqiu',67],['hot-love-crazy-love',102],['air-live-qianchuang-baikong-2025',205],['air-single-rapzh-47361',106]]){
    const track=catalog.tracks.find(t=>t.id===id);
    assert.ok(track?.hasPublicText,id);assert.equal(texts[id].length,lineCount,id);
    for(const line of new Set(texts[id])){
      const match=(await client.search(line,track.group)).rows.find(t=>t.id===id);
      assert.ok(match?.lyricMatch&&match.hasPublicText,`${id}: ${line}`);
    }
    assert.ok(texts[id].every(line=>!line.startsWith('编曲：')&&!line.startsWith('音乐统筹：')&&!line.startsWith('Program：')));
  }
  for(const title of ['乌苏就要你富','PRAY FOR MYSELF']){
    assert.ok(!catalog.tracks.some(t=>t.title===title));
    assert.equal((await client.search(title)).rows.length,0,title);
  }
  assert.equal((await client.search('','太热爱')).rows.length,4);
  assert.equal((await client.search('','现场版本')).rows.length,1);
  assert.ok((await client.search('oversize pt2')).rows.some(t=>t.id==='hot-love-oversize-pt2'));
  assert.ok(catalog.tracks.filter(t=>t.hasLyrics).every(t=>t.hasPublicText));
  assert.ok(!texts['air-single-rapzh-47361'].includes('Ershat：'));
  assert.ok(!(await client.search('Argo Chain')).rows.some(t=>t.id==='air-live-qianchuang-baikong-2025'));
  assert.equal(isPublicPath('用户补充/收录控制.json'),false);
});
test('listening links prefer NetEase with a QQ fallback and preserve song versions',()=>{
  const linked=catalog.tracks.filter(t=>t.listenUrl);
  assert.equal(linked.length,78);
  assert.equal(linked.filter(t=>['163cn.tv','music.163.com'].includes(new URL(t.listenUrl).hostname)).length,76);
  assert.deepEqual(linked.filter(t=>new URL(t.listenUrl).hostname.endsWith('y.qq.com')).map(t=>t.title),['AIR','我到新疆去']);
  assert.deepEqual(catalog.tracks.filter(t=>!t.listenUrl).map(t=>t.title),[]);
  for(const track of linked){
    assert.ok(['163cn.tv','music.163.com','y.qq.com','c6.y.qq.com'].includes(new URL(track.listenUrl).hostname),track.title);
    assert.ok(!track.listenUrl.includes('douyin')&&!track.listenUrl.includes('joox'),track.title);
  }
  const expected={
    'air-single-qishui-7324622657650395137':2118064744,
    'air-single-qishui-7276077975908730882':2081247803,
    'air-single-qishui-7152046449629497346':1987823308,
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
