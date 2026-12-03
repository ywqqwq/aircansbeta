import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext,createContext,runInContext} from 'node:vm';
const source=await readFile(new URL('../lyrics.js',import.meta.url),'utf8');
const bundle=await readFile(new URL('../lyrics-engine.js',import.meta.url),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function page() {
  const elements=new Map(),scripts=[];
  const element=id=>{
    if(elements.has(id))return elements.get(id);
    const listeners=new Map(),attributes=new Map();
    const el={value:'',textContent:'',innerHTML:'',hidden:true,options:[],open:false,
      addEventListener(type,fn){listeners.set(type,fn);},
      fire(type,event={}){return listeners.get(type)?.(event);},
      setAttribute(key,value){attributes.set(key,value);},getAttribute(key){return attributes.get(key);},
      focus(){},append(option){this.options.push(option);},
      showModal(){this.open=true;},close(){this.open=false;this.fire('close');},
      querySelector(selector){return element(selector.slice(1));}};
    elements.set(id,el);return el;
  };
  element('lyricsYear').value='all';element('lyricsYear').options=[{}];
  element('lyricsDatabaseLink').href='https://air-lyrics-database.lovable.app/';
  const document={getElementById:element,head:{append(script){scripts.push(script);}},
    createElement:()=>({remove(){}}),addEventListener(){},
    body:{dataset:{},classList:{add(){},remove(){}}}};
  const window={scrollX:0,scrollY:150,scrollTo(){},addEventListener(){}};
  runInNewContext(source,{document,window,location:{hash:'#journey'},URL,setTimeout,clearTimeout});
  return {element,window,scripts};
}
function fakeEngine(window,receive=()=>{}) {
  window.AirLyricsSearch={normalize:s=>s,metadataResults:()=>[],createClient:()=>({
    async search(query){receive(query);return {catalog:{years:[]},rows:[],lyricError:null};}})};
}
test('missing engine shows a recoverable error and the search dialog can still close',async()=>{
  const {element,scripts}=page();
  element('lyricsToggle').fire('click');
  assert.equal(element('lyricsDialog').open,true);
  assert.equal(scripts.length,1);
  scripts[0].onerror();await tick();
  assert.equal(element('lyricsError').hidden,false);
  assert.match(element('lyricsError').textContent,/加载失败/);
  assert.equal(element('lyricsRetry').hidden,false);
  element('lyricsClose').fire('click');
  assert.equal(element('lyricsToggle').getAttribute('aria-expanded'),'false');
});
test('delayed engine loads once and searches the latest query',async()=>{
  const {element,window,scripts}=page();
  element('lyricsToggle').fire('click');
  element('lyricsSearch').value='千里万里';
  element('lyricsForm').fire('submit',{preventDefault(){}});
  assert.equal(scripts.length,1);
  let received;fakeEngine(window,query=>{received=query;});
  scripts[0].onload();await tick();
  assert.equal(received,'千里万里');
  assert.equal(element('lyricsError').hidden,true);
  assert.equal(element('lyricsDialog').getAttribute('aria-busy'),'false');
});
test('database link carries the current query even if the local search engine fails',async()=>{
  const {element,scripts}=page();
  const card=element('lyricsDatabase');
  const link=element('lyricsDatabaseLink');
  const input=element('lyricsSearch');
  const form=element('lyricsForm');
  element('lyricsToggle').fire('click');
  assert.equal(card.hidden,true);
  scripts[0].onerror();await tick();
  input.value='  孔雀 & 蓝色+  ';
  input.fire('input');
  assert.equal(card.hidden,true);
  form.fire('submit',{preventDefault(){}});
  assert.equal(card.hidden,false);
  scripts[1].onerror();await tick();
  assert.equal(card.hidden,false);
  let url=new URL(link.href);
  assert.equal(url.pathname,'/search');
  assert.deepEqual([...url.searchParams],[['q','孔雀 & 蓝色+'],['mode','exact']]);
  input.value='2025';
  input.fire('input',{isComposing:true});
  assert.equal(new URL(link.href).searchParams.get('q'),'孔雀 & 蓝色+');
  input.fire('compositionend');
  url=new URL(link.href);
  assert.equal(JSON.parse(url.searchParams.get('q')),'2025');
  input.value=' ！ ';
  input.fire('input');
  assert.equal(card.hidden,true);
  assert.equal(link.href,'https://air-lyrics-database.lovable.app/');
  element('lyricsClose').fire('click');
});
test('database card appears for an empty result set and hides when clearing',async()=>{
  const {element,window}=page();
  const card=element('lyricsDatabase');
  fakeEngine(window);
  element('lyricsToggle').fire('click');
  await tick();
  element('lyricsSearch').value='不存在的词';
  element('lyricsForm').fire('submit',{preventDefault(){}});
  await tick();
  assert.equal(element('lyricsEmpty').hidden,false);
  assert.equal(card.hidden,false);
  element('lyricsClear').fire('click');
  assert.equal(card.hidden,true);
});
test('retry downloads a fresh engine after a failed request, without reloading the page',async()=>{
  const {element,window,scripts}=page();
  element('lyricsToggle').fire('click');scripts[0].onerror();await tick();
  element('lyricsSearch').value='故乡';
  const retry=element('lyricsRetry').fire('click');
  assert.equal(scripts.length,2);assert.match(scripts[1].src,/retry=2/);
  let received;fakeEngine(window,query=>{received=query;});
  scripts[1].onload();await retry;
  assert.equal(received,'故乡');assert.equal(element('lyricsError').hidden,true);
});
test('touch preparation and opening share the same client and engine request',async()=>{
  const {element,window,scripts}=page();
  let clients=0,prepares=0;
  window.AirLyricsSearch={normalize:s=>s,metadataResults:()=>[],createClient:()=>{
    clients++;return {async prepare(){prepares++;},async search(){return {catalog:{years:[]},rows:[]};}};
  }};
  element('lyricsToggle').fire('touchstart');
  element('lyricsToggle').fire('pointerenter');
  element('lyricsToggle').fire('click');
  await tick();
  assert.equal(clients,1);assert.equal(prepares,1);assert.equal(scripts.length,0);
  assert.equal(element('lyricsDialog').getAttribute('aria-busy'),'false');
});
test('single-character lyric results render the matching highlighted snippet',async()=>{
  const {element,window}=page();
  window.AirLyricsSearch={normalize:s=>s.trim(),metadataResults:()=>[],safeLink:()=>null,
    highlight:()=>'<mark>爱</mark>是我的动机',createClient:()=>({async search(){
      return {catalog:{years:[]},rows:[{title:'用音乐安慰你',album:'AIR PLAN',year:2019,artists:['艾热AIR'],lyricScope:'air_selected_excerpt',lyricMatch:true,matchingLines:['爱是我的动机']}],lyricError:null};
    }})};
  element('lyricsSearch').value='爱';element('lyricsToggle').fire('click');await tick();
  assert.match(element('lyricsResults').innerHTML,/<p class="lyric-match"><mark>爱<\/mark>是我的动机<\/p>/);
  assert.match(element('lyricsResults').innerHTML,/艾热唱段/);
  assert.match(element('lyricsResults').innerHTML,/2019年/);
  assert.equal(element('lyricsError').hidden,true);
});
test('year selector lists release years and passes the chosen year into search',async()=>{
  const {element,window}=page();const received=[];
  window.AirLyricsSearch={normalize:s=>s,metadataResults:()=>[],createClient:()=>({async search(query,year){
    received.push({query,year});return{catalog:{years:[2026,2025]},rows:[],lyricError:null};
  }})};
  element('lyricsToggle').fire('click');await tick();
  assert.deepEqual(element('lyricsYear').options.slice(1).map(option=>[option.value,option.textContent]),[['2026','2026年'],['2025','2025年']]);
  element('lyricsYear').value='2025';element('lyricsSearch').value='可能';
  await element('lyricsYear').fire('change');
  assert.deepEqual(received.at(-1),{query:'可能',year:'2025'});
  const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
  assert.match(html,/按发行年份筛选歌曲/);assert.doesNotMatch(html,/选择专辑或单曲范围/);
});
test('self-contained browser bundle starts without page globals and finds actual lyrics',async()=>{
  const requested=[];
  const context=createContext({URL,fetch:async path=>{
    requested.push(path);return {ok:true,json:async()=>JSON.parse(await readFile(new URL('../'+path.split('?')[0],import.meta.url),'utf8'))};}});
  runInContext(bundle,context);
  const result=await context.AirLyricsSearch.createClient().search('如何卸下偽裝');
  assert.ok(result.rows.some(t=>t.title==='蓝色星球'&&t.lyricMatch));
  assert.ok(requested.every(path=>path.startsWith('lyrics-data/')));
  const catalog=JSON.parse(await readFile(new URL('../lyrics-data/catalog.json',import.meta.url),'utf8'));
  assert.equal(requested[0],'lyrics-data/search.json?v='+catalog.version);
});
test('page opens the entry independently and no longer queues separate engine dependencies',async()=>{
  const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
  assert.match(html,/<\/dialog>\s*<script src="lyrics\.js\?[^" ]+"><\/script>/);
  assert.doesNotMatch(html,/<script[^>]*src="(?:lyrics-search\.js|vendor\/opencc)/);
  const inputs=await Promise.all(['vendor/opencc-t2cn-1.4.2.js','lyrics-search.js'].map(path=>readFile(new URL('../'+path,import.meta.url),'utf8')));
  const data=JSON.parse(await readFile(new URL('../lyrics-data/catalog.json',import.meta.url),'utf8'));
  inputs[1]=inputs[1].replace("const DATA_VERSION = '';",`const DATA_VERSION = '${data.version}';`);
  assert.ok(bundle.endsWith(inputs.join('\n;\n')),'generated engine matches source files');
});
