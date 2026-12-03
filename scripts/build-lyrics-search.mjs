import {readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {toSimplified,normalizeLyric as normalize,conversion} from './lyrics-normalization.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const sourceRoot=resolve(process.argv[2]||join(root,'../lyrics'));
const output=join(root,'lyrics-data');
const read=async p=>JSON.parse(await readFile(join(sourceRoot,p),'utf8'));
const hash=x=>createHash('sha256').update(x).digest('hex');
const safeUrl=x=>{try{const u=new URL(x);return u.protocol==='https:'?u.href:null;}catch{return null;}};
const sameTitle=x=>normalize(String(x||'').replace(/\s*[(（].*$/u,''));
const artistKey=value=>String(value).normalize('NFKC').replace(/[\s\u200b\ufeff]+/gu,'').toLowerCase();
const artistNames=new Map([
  ['艾热','艾热AIR'],['艾热AIR','艾热AIR'],
  ['KIGGA','KIGGA'],['派克特','派克特（PACT）'],['派克特（PACT）','派克特（PACT）']
].map(([alias,name])=>[artistKey(alias),name]));
function uniqueArtists(values){
  const seen=new Set();
  return values.map(value=>toSimplified(String(value)).trim().replace(/\s+/gu,' '))
    .filter(Boolean).map(name=>artistNames.get(artistKey(name))||name)
    .filter(name=>{const key=artistKey(name);if(seen.has(key))return false;seen.add(key);return true;});
}
const collectionControl=await read('用户补充/收录控制.json');
const withdrawnIds=new Set(collectionControl.withdrawnTrackIds);
const listenLinks=(await read('用户补充/收听链接.json')).tracks;
const releaseYears=(await read('用户补充/发行年份.json')).tracks;
const cleanVersion=value=>String(value).replace(/[（(]\s*用户提供文本\s*[)）]/gu,'').trim();
const workbookCatalog=await read('网易云批量补充/收录目录.json');
const catalogOverrides=new Map((workbookCatalog.overrides||[]).map(track=>[track.id,track]));
const preferredUrl=value=>{
  const url=safeUrl(value);
  return url&&/^(?:163cn\.tv|music\.163\.com|y\.qq\.com|[a-z0-9-]+\.y\.qq\.com)$/u.test(new URL(url).hostname)?url:null;
};
function approvedListenUrl(override){
  const preferred=preferredUrl(override.url);
  if(preferred||override.source!=='user_workbook')return preferred;
  const secure=safeUrl(override.url);
  if(!secure)return null;
  const {hostname,pathname}=new URL(secure);
  return (hostname==='weibo.com'||(hostname==='res.wx.qq.com'&&pathname==='/voice/getvoice'))?secure:null;
}
// 补充正文只从明确标记为用户提供的整理文件中读取。
const supplied=new Map(),usedSupplied=new Set();
for(const filename of (await readdir(join(sourceRoot,'用户补充'))).filter(x=>x.endsWith('.lyrics.json')).sort()){
  const batch=await read(join('用户补充',filename));
  if(batch.suppliedBy!=='user'||!Array.isArray(batch.tracks))throw Error(`用户补充资料格式异常：${filename}`);
  for(const track of batch.tracks){
    if(track.suppliedBy!=='user'||(supplied.has(track.id)&&!track.replacesProvided)||!Array.isArray(track.lines)||!track.lines.some(x=>x.kind==='lyric'&&typeof x.text==='string'))throw Error(`用户补充歌词重复或格式异常：${track.id}`);
    if(track.replacesProvided&&!supplied.has(track.id))throw Error(`替换歌词缺少原记录：${track.id}`);
    supplied.set(track.id,track);
  }
}
const windows={window:{}};
for(const file of ['data.js','supplement-data.js'])runInNewContext(await readFile(join(root,file),'utf8'),windows);
const music=[...(windows.window.AIR_ADDITIONS?.singles||[]),...(windows.window.AIR_DATA||[]).filter(x=>x.type==='音乐')];
function musicInfo(track){
  const candidates=music.filter(x=>sameTitle(x.title)===sameTitle(track.title));
  const record=candidates.find(x=>normalize(x.title)===normalize(track.title))||candidates[0];
  const override=listenLinks[track.id];
  const listenUrl=override?approvedListenUrl(override):preferredUrl(track.listenUrl)||preferredUrl(record?.url);
  return {listenUrl,aliases:candidates.map(x=>x.title),record};
}
const catalog=[],texts={};
const groups=[['AIR-艾热/AIR-艾热-检索索引.json','AIR·艾热'],['AIR-PLAN/air-plan.lyrics.json','AIR PLAN'],['幸存者的负罪感/幸存者的负罪感-检索索引.json','幸存者的负罪感'],['艾·思集/艾思集-检索索引.json','艾·思集'],['单曲/单曲检索索引.json','专辑外单曲'],['太热爱/收录目录.json','太热爱'],['现场版本/收录目录.json','现场版本'],['网易云批量补充/收录目录.json','专辑外单曲']];
for(const [filename,defaultGroup]of groups){
  const data=await read(filename);
  for(const [i,original]of data.tracks.entries()){
    const id=original.id||`${defaultGroup}-${i+1}`;
    const source={...original,...catalogOverrides.get(id)},group=source.group||defaultGroup,title=toSimplified(source.title);
    if(withdrawnIds.has(id))continue;
    const sourceUrl=safeUrl(source.sourceUrl);
    const info=musicInfo({...source,sourceUrl});
    const artists=[...(source.artists||[source.artist||'艾热AIR',...(source.featuredArtists||[])])];
    // 网站既有记录的合作署名用于补充平台未列全的演唱者。
    const description=source.sourceWorkbook?'':info.record?.description||'';
    if(description.includes('艾热')&&description.length<65&&/[\/／、&]/u.test(description)){
      for(const artist of description.split(/[\/／、&]/u).map(x=>x.trim()).filter(Boolean))if(!artists.includes(artist))artists.push(artist);
    }
    const provided=supplied.get(id);
    if(provided){
      if(toSimplified(provided.title)!==title)throw Error(`补充歌词歌名不一致：${id}`);
      usedSupplied.add(id);
      for(const artist of provided.artists||[])if(!artists.includes(artist))artists.push(artist);
    }
    const hasPublicText=group==='AIR PLAN'||Boolean(provided);
    const noLyrics=source.lyricsStatus==='no_lyrics';
    if(noLyrics&&hasPublicText)throw Error(`无歌词状态与提供的正文冲突：${id}`);
    if(!noLyrics&&!hasPublicText)throw Error(`缺少可搜索的歌词正文：${id}`);
    const hasLyrics=!noLyrics&&hasPublicText;
    const year=releaseYears[id]?.year;
    if(year!==null&&(!Number.isInteger(year)||year<1900||year>2100))throw Error(`缺少已核对的发行年份：${id}`);
    const entry={id,title,aliases:[...new Set([...(source.aliases||[]),...(provided?.aliases||[]),...info.aliases,source.sourceTitle||''].filter(Boolean))],album:['专辑外单曲','现场版本'].includes(group)?source.album:group,group,year,artists:uniqueArtists(artists),version:cleanVersion(source.version||'专辑版'),...(source.versionLabel?{versionLabel:cleanVersion(source.versionLabel)}:{}),hasLyrics,hasPublicText,...(noLyrics?{lyricsStatus:'no_lyrics'}:{}),...(provided?.scopeStatus==='accepted_excerpt'?{lyricsStatus:'accepted_excerpt'}:{}),...(info.listenUrl?{listenUrl:info.listenUrl}:{}),...(sourceUrl?{sourceUrl}:{})};
    if(provided?.lyricScope==='air_selected_excerpt')entry.lyricScope='air_selected_excerpt';
    catalog.push(entry);
    if(hasPublicText){
      const lines=(provided||source).lines.filter(x=>x.kind==='lyric').map(x=>toSimplified(x.text));
      texts[id]=lines;
    }
  }
}
if([...supplied.keys()].some(id=>!usedSupplied.has(id)&&!withdrawnIds.has(id)))throw Error('补充歌词含目录中不存在的歌曲');
const expected=collectionControl.expectedCatalogCounts||{tracks:182,lyrics:177};
if(catalog.length!==expected.tracks||new Set(catalog.map(x=>x.id)).size!==expected.tracks)throw Error(`应收录 ${expected.tracks} 条唯一曲目/版本`);
const lyricCount=catalog.filter(x=>x.hasLyrics).length;
if(lyricCount!==expected.lyrics)throw Error(`歌词索引数量异常：${lyricCount}`);
const snippetCount=Object.keys(texts).length;
const version=hash(JSON.stringify(catalog)+JSON.stringify(texts)).slice(0,16);
await mkdir(output,{recursive:true});
const files=['lyrics-data/catalog.json','lyrics-data/user-text.json'];
await writeFile(join(output,'catalog.json'),JSON.stringify({schemaVersion:1,version,lyricCount,snippetCount,normalization:conversion,tracks:catalog,years:[...new Set(catalog.map(track=>track.year).filter(Number.isInteger))].sort((a,b)=>b-a),groups:[...new Set([...groups.map(group=>group[1]),...catalog.map(track=>track.group)])]})+'\n');
// 公开正文仅使用用户提供的文本；署名、译文等不进入片段。
await writeFile(join(output,'user-text.json'),JSON.stringify({version,tracks:texts})+'\n');
await writeFile(join(output,'files.mjs'),`// 由 scripts/build-lyrics-search.mjs 生成。\nexport const lyricFiles = ${JSON.stringify(files,null,2)};\n`);
console.log(JSON.stringify({songs:catalog.length,lyricCount,snippetCount,titleOnly:catalog.length-lyricCount,version},null,2));
