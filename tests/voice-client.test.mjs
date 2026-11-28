import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
const source=await readFile(new URL('../admin/voice.js',import.meta.url),'utf8');
const flush=async()=>{for(let i=0;i<4;i++)await new Promise(resolve=>setImmediate(resolve));};
function fixture(fetch){
 const nodes=new Map(),window={};
 function node(id){if(!nodes.has(id))nodes.set(id,{hidden:false,textContent:'',disabled:false,events:{},querySelectorAll(){return [];},replaceChildren(){},addEventListener(name,fn){this.events[name]=fn;}});return nodes.get(id);}
 runInNewContext(source,{window,document:{querySelector:node},fetch});return {window,node};
}
test('voice is lazy-loaded and its failure stays inside the voice panel',async()=>{
 const requests=[];const {window,node}=fixture(async path=>{requests.push(path);return Response.json({error:'语音尚未绑定'},{status:503});});
 assert.equal(requests.length,0);window.AirVoiceAdmin.open();await flush();
 assert.deepEqual(requests,['/api/voice/admin/messages?status=pending&publication=all&offset=0']);
 assert.equal(node('#adminVoiceError').textContent,'语音尚未绑定');assert.equal(node('#adminVoiceMore').hidden,true);
 assert.equal(node('#adminError').textContent,'');
});
test('late voice responses cannot replace the newly selected filter',async()=>{
 const pending=[];const {window,node}=fixture(()=>new Promise(resolve=>pending.push(resolve)));
 window.AirVoiceAdmin.open();
 node('#adminVoiceFilters').onclick({target:{closest:()=>({dataset:{voiceStatus:'approved'}})}});
 pending[1](Response.json({rows:[],counts:{approved:0},total:0,nextOffset:null}));await flush();
 assert.equal(node('#adminVoiceCount').textContent,'已收录 · 0 条');
 pending[0](Response.json({rows:[],counts:{pending:99},total:99,nextOffset:null}));await flush();
 assert.equal(node('#adminVoiceCount').textContent,'已收录 · 0 条');
 window.AirVoiceAdmin.close();
});
