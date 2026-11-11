import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const source=await readFile(new URL('../lyrics.js',import.meta.url),'utf8');
function page() {
  const elements=new Map();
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
  element('lyricsAlbum').value='all';element('lyricsAlbum').options=[{}];
  const document={getElementById:element,querySelector:()=>element('engine'),
    createElement:()=>({}),addEventListener(){},
    body:{dataset:{},classList:{add(){},remove(){}}}};
  const window={scrollX:0,scrollY:150,scrollTo(){}};
  runInNewContext(source,{document,window,location:{hash:'#journey'},setTimeout,clearTimeout});
  return {element,window};
}
test('entry opens and explains a missing dependency instead of leaving the button inert',()=>{
  const {element}=page();
  element('lyricsToggle').fire('click');
  assert.equal(element('lyricsDialog').open,true);
  assert.equal(element('lyricsToggle').getAttribute('aria-expanded'),'true');
  assert.equal(element('lyricsError').hidden,false);
  assert.match(element('lyricsError').textContent,/重试/);
  assert.equal(element('lyricsRetry').hidden,false);
  element('lyricsClose').fire('click');
  assert.equal(element('lyricsDialog').open,false);
  assert.equal(element('lyricsToggle').getAttribute('aria-expanded'),'false');
});
test('an engine arriving after the entry was opened resumes the current search',async()=>{
  const {element,window}=page();
  element('lyricsToggle').fire('click');
  element('lyricsSearch').value='千里万里';
  let received;
  window.AirLyricsSearch={normalize:s=>s,metadataResults:()=>[],createClient:()=>({
    async search(query){received=query;return {catalog:{groups:[]},rows:[],lyricError:null};}})};
  await element('engine').fire('load');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(received,'千里万里');
  assert.equal(element('lyricsError').hidden,true);
  assert.equal(element('lyricsDialog').getAttribute('aria-busy'),'false');
});
test('entry installs before deferred content scripts so unrelated downloads cannot delay the click handler',async()=>{
  const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
  assert.match(html,/<\/dialog>\s*<script src="lyrics\.js\?[^" ]+"><\/script>/);
  assert.equal((html.match(/src="lyrics\.js\?/g)||[]).length,1);
});
