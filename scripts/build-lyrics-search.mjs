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
const withdrawnIds=new Set((await read('用户补充/收录控制.json')).withdrawnTrackIds);
const listenLinks=(await read('用户补充/收听链接.json')).tracks;
const preferredUrl=value=>{
  const url=safeUrl(value);
  return url&&/^(?:163cn\.tv|music\.163\.com|y\.qq\.com|[a-z0-9-]+\.y\.qq\.com)$/u.test(new URL(url).hostname)?url:null;
};
// 补充正文只从明确标记为用户提供的整理文件中读取。
const supplied=new Map(),usedSupplied=new Set();
for(const filename of (await readdir(join(sourceRoot,'用户补充'))).filter(x=>x.endsWith('.lyrics.json')).sort()){
  const batch=await read(join('用户补充',filename));
  if(batch.suppliedBy!=='user'||!Array.isArray(batch.tracks))throw Error(`用户补充资料格式异常：${filename}`);
  for(const track of batch.tracks){
    if(track.suppliedBy!=='user'||supplied.has(track.id)||!Array.isArray(track.lines)||!track.lines.some(x=>x.kind==='lyric'&&typeof x.text==='string'))throw Error(`用户补充歌词重复或格式异常：${track.id}`);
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
  const listenUrl=override?preferredUrl(override.url):preferredUrl(record?.url);
  return {listenUrl,aliases:candidates.map(x=>x.title),record};
}
const catalog=[],allHashes=new Map(),texts={};
const groups=[['AIR-艾热/AIR-艾热-检索索引.json','AIR·艾热'],['AIR-PLAN/air-plan.lyrics.json','AIR PLAN'],['幸存者的负罪感/幸存者的负罪感-检索索引.json','幸存者的负罪感'],['艾·思集/艾思集-检索索引.json','艾·思集'],['单曲/单曲检索索引.json','专辑外单曲'],['太热爱/收录目录.json','太热爱'],['现场版本/收录目录.json','现场版本']];
function addHash(h,position){if(!allHashes.has(h))allHashes.set(h,new Set());allHashes.get(h).add(position);}
for(const [filename,group]of groups){
  const data=await read(filename),positions=[];
  if(data.postings&&data.normalization?.script!=='Hans')throw Error(`请先执行 scripts/simplify-lyrics.mjs 更新简体检索索引：${filename}`);
  for(const [i,source]of data.tracks.entries()){
    const id=source.id||`${group}-${i+1}`,title=toSimplified(source.title);
    if(withdrawnIds.has(id))continue;
    const position=catalog.length;positions[i]=position;
    const sourceUrl=safeUrl(source.sourceUrl);
    const info=musicInfo({...source,sourceUrl});
    const artists=source.artists||[source.artist||'艾热AIR',...(source.featuredArtists||[])];
    // 网站既有记录的合作署名用于补充平台未列全的演唱者。
    const description=info.record?.description||'';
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
    const hasLyrics=!noLyrics&&(hasPublicText||source.hasLyrics===true||Object.values(data.postings||{}).some(mask=>mask&(1<<i)));
    const entry={id,title,aliases:[...new Set([...(source.aliases||[]),...(provided?.aliases||[]),...info.aliases,source.sourceTitle||''].filter(Boolean))],album:['专辑外单曲','现场版本'].includes(group)?source.album:group,group,artists,version:source.version||'专辑版',hasLyrics,hasPublicText,...(noLyrics?{lyricsStatus:'no_lyrics'}:{}),...(provided?.scopeStatus==='accepted_excerpt'?{lyricsStatus:'accepted_excerpt'}:{}),...(info.listenUrl?{listenUrl:info.listenUrl}:{}),...(sourceUrl?{sourceUrl}:{})};
    catalog.push(entry);
    if(hasPublicText){
      const lines=(provided||source).lines.filter(x=>x.kind==='lyric').map(x=>toSimplified(x.text));
      texts[id]=lines;
      const unique=new Set();
      for(const line of lines){const chars=[...normalize(line)];for(let a=0;a<chars.length-1;a++){let fragment=chars[a];for(let b=a+1;b<chars.length;b++){fragment+=chars[b];unique.add(fragment);}}}
      for(const q of unique)addHash(hash(q),position);
    }
  }
  // 有用户正文的歌曲以清理后的文本重建索引，避免旧索引继续命中广告或译文。
  for(const [h,mask]of Object.entries(data.postings||{}))for(let i=0;i<data.tracks.length;i++){
    const position=positions[i];
    if(position!==undefined&&(mask&(1<<i))&&!catalog[position].hasPublicText&&catalog[position].hasLyrics)addHash(h,position);
  }
}
if([...supplied.keys()].some(id=>!usedSupplied.has(id)&&!withdrawnIds.has(id)))throw Error('补充歌词含目录中不存在的歌曲');
if(catalog.length!==78||new Set(catalog.map(x=>x.id)).size!==78)throw Error('应收录 78 首唯一歌曲');
const lyricCount=catalog.filter(x=>x.hasLyrics).length;
if(lyricCount!==74)throw Error(`歌词索引数量异常：${lyricCount}`);
const snippetCount=Object.keys(texts).length;
const version=hash(JSON.stringify(catalog)+JSON.stringify(texts)+JSON.stringify([...allHashes].map(([k,v])=>[k,[...v]]))).slice(0,16);
await mkdir(join(output,'shards'),{recursive:true});
const shards=Array.from({length:256},()=>({version,postings:{}}));
for(const [h,positions]of allHashes)shards[parseInt(h.slice(0,2),16)].postings[h.slice(2)]=[...positions].sort((a,b)=>a-b);
const files=['lyrics-data/catalog.json','lyrics-data/user-text.json'];
await writeFile(join(output,'catalog.json'),JSON.stringify({schemaVersion:1,version,lyricCount,snippetCount,normalization:conversion,tracks:catalog,groups:groups.map(x=>x[1])})+'\n');
// 公开正文仅使用用户在聊天中提供的文本；署名、译文等不进入片段。
await writeFile(join(output,'user-text.json'),JSON.stringify({version,tracks:texts})+'\n');
let largest=0,total=0;
for(let i=0;i<256;i++){
  const filename=`lyrics-data/shards/${i.toString(16).padStart(2,'0')}.json`,body=JSON.stringify(shards[i])+'\n';
  await writeFile(join(root,filename),body);files.push(filename);total+=Buffer.byteLength(body);largest=Math.max(largest,Buffer.byteLength(body));
}
await writeFile(join(output,'files.mjs'),`// 由 scripts/build-lyrics-search.mjs 生成。\nexport const lyricFiles = ${JSON.stringify(files,null,2)};\n`);
console.log(JSON.stringify({songs:catalog.length,lyricCount,snippetCount,titleOnly:catalog.length-lyricCount,hashes:allHashes.size,version,largestShardBytes:largest,totalShardBytes:total},null,2));
