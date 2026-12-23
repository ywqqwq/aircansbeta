import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source=readFileSync(new URL('../footprints.js',import.meta.url),'utf8');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const me={nickname:'晴天',events:[]};

// Exercise the real handlers with an isolated storage and a minimal dialog.
async function profile(history,storage=new Map()) {
  const nodes=new Map();
  function node(selector) {
    if (!nodes.has(selector)) nodes.set(selector,{
      querySelector:node,querySelectorAll:()=>[],isConnected:true,
      focus(){},replaceChildren(){},showModal(){this.open=true;},close(){this.open=false;}
    });
    return nodes.get(selector);
  }
  const calls=[];
  const root=node('#fp-content');
  runInNewContext(source,{
    document:{querySelector:node},window:{addEventListener(){}},location:{hash:'#me'},
    localStorage:{getItem:key=>storage.get(key),setItem:(key,v)=>storage.set(key,v),removeItem:key=>storage.delete(key)},
    AirFan:{api:async(action,body)=>{
      calls.push(action);
      if (action==='me') return me;
      if (action==='history') return history(body.nickname);
      throw Error('Unexpected action '+action);
    }}
  });
  await flush();
  function switchTo(name) {
    node('#fp-switch').onclick();
    node('#fan-nickname').value=name;
    return node('#fp-switch-form').onsubmit({preventDefault(){}});
  }
  return {root,node,calls,switchTo};
}

test('empty nickname history is remembered read-only and can return to local progress',async()=>{
  const storage=new Map();
  const history=()=>{throw Object.assign(Error('没有找到这个昵称的足迹。'),{status:404});};
  const first=await profile(history,storage);
  assert.doesNotMatch(first.root.innerHTML,/按昵称查找足迹|fan-logout/);
  await first.switchTo(' ＠海风 ');
  assert.deepEqual(first.calls,['me','history']);
  const reopened=await profile(history,storage);
  assert.match(reopened.root.innerHTML,/@海风/);
  assert.match(reopened.root.innerHTML,/<p class="fp-stats">走过 0 座城市<\/p>/);
  assert.doesNotMatch(reopened.root.innerHTML,/class="fp-card/);
  reopened.node('#fp-switch').onclick();
  reopened.node('#fp-local').onclick();
  assert.match(reopened.root.innerHTML,/@晴天/);
  assert.deepEqual(reopened.calls,['me','history']);
});

test('failed or cancelled nickname lookups do not replace the current view',async()=>{
  let resolve;
  const page=await profile(name=>{
    if (name==='故障') throw Object.assign(Error('请稍后再试'),{status:503});
    return new Promise(r=>{resolve=r;});
  });
  await page.switchTo('故障');
  assert.equal(page.node('.fp-error').textContent,'请稍后再试');
  assert.match(page.root.innerHTML,/@晴天/);
  const pending=page.switchTo('星河');
  page.node('#fp-cancel').onclick();
  page.node('#fp-switch').onclick();
  resolve({nickname:'星河',events:[]});
  await pending;
  assert.match(page.root.innerHTML,/@晴天/);
  assert.equal(page.node('#fp-switcher').open,true);
});

test('the summary counts distinct visited cities while cards keep individual progress',async()=>{
  const events=['杭州','杭州','成都','重庆'].map((city,i)=>({
    city,id:'event-'+i,title:city+'站',path:'/events/',open:true,total:3,
    stars:i===3?{}:i===0?{1:true,2:true,3:true}:{1:true},rank:i===0?1:null
  }));
  const page=await profile(nickname=>({nickname,events}));
  await page.switchTo('海风');
  assert.match(page.root.innerHTML,/<p class="fp-stats">走过 2 座城市<\/p>/);
  assert.equal(page.root.innerHTML.match(/data-event=/g).length,3);
  assert.match(page.root.innerHTML,/<strong>3 \/ 3<\/strong>/);
  assert.match(page.root.innerHTML,/<strong>1 \/ 3<\/strong>/);
});
