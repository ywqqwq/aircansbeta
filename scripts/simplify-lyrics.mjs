// 将用户提供正文与搜索资料统一成简体；外部来源正文只在临时目录处理。
import {readFile,writeFile,readdir,mkdtemp} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {toSimplified,conversion} from './lyrics-normalization.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const sourceRoot=resolve(process.argv[2]||join(root,'../lyrics'));
const inputPaths=['/tmp/air-album-analysis-input.json','/tmp/aisi-analysis-input.json','/tmp/survivor-analysis-input.json','/tmp/air-singles-analysis-input.json','/tmp/air-singles-batch2-input.json'];
// 在修改前检查重建来源，禁止保留旧的繁体哈希并假装已经转换。
const inputs=await Promise.all(inputPaths.map(async path=>JSON.parse(await readFile(path,'utf8'))));
const temporary=await mkdtemp(join(tmpdir(),'aircans-simplified-'));
const convertedInputs=[];
for(let i=0;i<inputs.length;i++){
  const file=join(temporary,`${i}.json`);
  const data=inputs[i].map(source=>({...source,sourceLines:source.sourceLines.map(toSimplified)}));
  await writeFile(file,JSON.stringify(data));convertedInputs.push(file);
}

const files=['AIR-PLAN/air-plan.lyrics.json',...(await readdir(join(sourceRoot,'用户补充'))).filter(name=>name.endsWith('.lyrics.json')).sort().map(name=>join('用户补充',name))];
let changedLines=0,userSongs=0;
for(const file of files){
  const path=join(sourceRoot,file),data=JSON.parse(await readFile(path,'utf8'));
  for(const track of data.tracks){
    userSongs++;
    for(const line of track.lines){
      const simplified=toSimplified(line.text);
      if(simplified!==line.text)changedLines++;
      line.text=simplified;
    }
    if(typeof track.lyricsText==='string')track.lyricsText=track.lines.filter(x=>x.kind==='lyric').map(x=>x.text).join('\n');
  }
  data.textNormalization=conversion;
  // originalBlock、providedText、原始粘贴文件保留原字形作为校对依据。
  await writeFile(path,JSON.stringify(data,null,2)+'\n');
}
let readableFiles=0;
async function simplifyExports(directory){
  for(const item of await readdir(directory,{withFileTypes:true})){
    const path=join(directory,item.name);
    if(item.isDirectory())await simplifyExports(path);
    else if(item.name.endsWith('整理版.txt')){
      await writeFile(path,toSimplified(await readFile(path,'utf8')));readableFiles++;
    }
  }
}
await simplifyExports(sourceRoot);

function run(script,args){
  const output=execFileSync(process.execPath,[join(sourceRoot,script),...args],{cwd:dirname(sourceRoot),encoding:'utf8'});
  console.log(output.trim());
}
run('补建专辑索引.mjs',[convertedInputs[0],convertedInputs[1],sourceRoot]);
run('幸存者的负罪感/生成检索索引.mjs',[convertedInputs[2],join(sourceRoot,'幸存者的负罪感')]);
run('单曲/生成检索索引.mjs',[convertedInputs[3],join(sourceRoot,'单曲'),'首批']);
run('单曲/生成检索索引.mjs',[convertedInputs[4],join(sourceRoot,'单曲'),'第二批']);
const indexes=['AIR-艾热/AIR-艾热-检索索引.json','艾·思集/艾思集-检索索引.json','幸存者的负罪感/幸存者的负罪感-检索索引.json','单曲/专辑外单曲-首批检索索引.json','单曲/专辑外单曲-第二批检索索引.json'];
for(const file of indexes){
  const path=join(sourceRoot,file),data=JSON.parse(await readFile(path,'utf8'));
  data.normalization={...data.normalization,...conversion,traditionalSimplifiedConversion:true};
  await writeFile(path,JSON.stringify(data)+'\n');
}
run('单曲/合并批次.mjs',[]);
console.log(JSON.stringify({userSongs,changedLines,readableFiles,sourceIndexes:indexes.length,conversion},null,2));
