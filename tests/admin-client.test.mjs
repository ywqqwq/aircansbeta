import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
const source=await readFile(new URL('../admin/admin.js',import.meta.url),'utf8');
const flush=async()=>{for(let i=0;i<5;i++)await new Promise(resolve=>setImmediate(resolve));};
function client(role='owner'){
 const nodes=new Map(),requests=[],voiceCalls=[];
 const node=key=>{
  if(!nodes.has(key))nodes.set(key,{hidden:false,open:false,textContent:'',dataset:{},classList:{toggle(){}},
   events:{},addEventListener(name,fn){this.events[name]=fn;},querySelectorAll(){return [];},replaceChildren(){},append(){}});
  return nodes.get(key);
 };
 runInNewContext(source,{
  document:{querySelector:node,querySelectorAll:()=>[]},
  location:{assign(){}},window:{AirVoiceAdmin:{open(){voiceCalls.push('open');},close(){voiceCalls.push('close');}}},
  fetch:async path=>{
   requests.push(path);
   if(path==='/api/admin/session?include=letters')return Response.json({email:'admin@test.example',role,method:'password',initialLetters:{letters:[],counts:{pending:0},total:0,nextOffset:null}});
   if(path==='/api/admin/reviewers')return Response.json({results:[]});
   if(path==='/api/admin/accounts')return Response.json({error:'账号列表暂时不可用'},{status:503});
   throw Error('Unexpected request '+path);
  }
 });
 return {node,requests,voiceCalls};
}
test('dashboard renders its bundled first page, defers member reads, and isolates account-list failures',async()=>{
 const {node,requests}=client();await flush();
 assert.deepEqual(requests,['/api/admin/session?include=letters']);
 assert.equal(node('#adminContent').hidden,false);assert.equal(node('#adminEmpty').textContent,'暂无待收录的寄语。');
 node('#adminTeam').open=true;node('#adminTeam').events.toggle();await flush();
 assert.deepEqual(requests.slice(1),['/api/admin/reviewers','/api/admin/accounts']);
 assert.equal(node('#adminContent').hidden,false);
 assert.equal(node('#adminError').textContent,'');assert.equal(node('#adminAccountError').textContent,'账号列表暂时不可用');
 node('#adminTeam').open=false;node('#adminTeam').events.toggle();await flush();assert.equal(requests.length,3);
});
test('reviewer dashboard never requests owner-only account or membership lists',async()=>{
 const {node,requests}=client('reviewer');await flush();
 assert.equal(node('#adminTeam').hidden,true);assert.equal(node('#adminExportPanel').hidden,false);assert.equal(node('#adminPdfTab').hidden,false);
 node('#adminTeam').open=true;node('#adminTeam').events.toggle();await flush();
 assert.deepEqual(requests,['/api/admin/session?include=letters']);
});

test('voice shares the existing workspace and switches cleanly to PDF without logging in again',async()=>{
 const {node,requests,voiceCalls}=client('reviewer');await flush();
 const voiceButton={dataset:{view:'voice'}};
 node('#adminFilters').onclick({target:{closest:()=>voiceButton}});
 assert.equal(node('#adminReviewView').hidden,true);assert.equal(node('#adminPdfPanel').hidden,true);assert.equal(node('#adminVoicePanel').hidden,false);assert.deepEqual(voiceCalls,['open']);
 node('#adminFilters').onclick({target:{closest:()=>({dataset:{view:'pdf'}})}});
 assert.equal(node('#adminVoicePanel').hidden,true);assert.equal(node('#adminPdfPanel').hidden,false);assert.deepEqual(voiceCalls,['open','close']);
 assert.deepEqual(requests,['/api/admin/session?include=letters']);
});
