import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../letters.js', import.meta.url), 'utf8');
const optional = {local:false,available:true,siteKey:null,turnstileRequired:false};
const enabled = {...optional,siteKey:'test-site-key',turnstileRequired:true};
const flush = async () => { for(let i=0;i<4;i++) await new Promise(resolve=>setImmediate(resolve)); };
// A small DOM double runs the actual client event handlers without a browser or network.
function client(t, settings=optional) {
  const nodes=new Map(), scripts=[], rendered=[], submissions=[], requests=[], timers=new Set();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, {
      value:'', checked:false, hidden:false, disabled:false, textContent:'', dataset:{},
      classList:{toggle(){}}, focus(){}, scrollIntoView(){}, replaceChildren(){},
      pause(){},addEventListener(){},before(other){this.beforeNode=other;},setAttribute(){},removeAttribute(){},append(){},remove(){},showModal(){},close(){},
      querySelector:node, reset(){}, getContext(){return null;}
    });
    return nodes.get(selector);
  };
  const category=node('music');category.dataset.category='music';
  const artwork=node('artwork');artwork.dataset.category='artwork';
  const voice=node('voice');voice.dataset.category='voice';
  const root=node('root'); root.querySelector=node;
  root.querySelectorAll=selector => {
    if(selector==='.letter-category') return [category,artwork,voice];
    if(selector==='#letterPublic,#letterUseAnonymous') return [node('#letterPublic'),node('#letterUseAnonymous')];
    return [];
  };
  let currentSettings=settings, failSubmission=false;
  let notifyVoice;const attachment={data:null,busy:false,clear(){this.data=null;this.busy=false;notifyVoice?.();},suspend(){this.busy=false;}};
  const window={addEventListener(){},scrollTo(){},AirLetterVoice:{mount(root,notify){notifyVoice=notify;return attachment;}}};
  const turnstile={render(container,options){
    assert.equal(typeof options.sitekey,'string'); assert.ok(options.sitekey.length);
    rendered.push(options);return `widget-${rendered.length}`;
  },remove(){},reset(){}};
  const context={window,location:{hash:'#messages'},crypto,FormData,Blob,URL,AbortSignal,atob,Image:class{naturalWidth=10;naturalHeight=10;async decode(){}},
    setTimeout(fn,ms){const id=setTimeout(fn,ms);timers.add(id);return id;}, clearTimeout,
    document:{getElementById(){return root;},createElement:tag=>({...node(`new-${tag}`)}),head:{append(script){scripts.push(script);}}},
    fetch:async(path,options={})=>{
      requests.push({path,options});
      if(path==='/api/config') return currentSettings===null?Response.json({error:'文字服务未配置'},{status:503}):Response.json(currentSettings);
      if(path==='/api/voice/config')return Response.json({available:true,schemaReady:true,missing:[]});
      if(path.startsWith('/api/voice/messages')&&options.method!=='POST')return Response.json({rows:[],nextOffset:null});
      if(options.method==='POST') {
        submissions.push(Object.fromEntries(options.body));
        return failSubmission ? Response.json({error:'模拟可重试错误'},{status:503}) : Response.json({id:crypto.randomUUID(),received:true},{status:201});
      }
      return Response.json({letters:[],total:0,nextOffset:null});
    }
  };
  runInNewContext(source,context);
  t.after(()=>{for(const id of timers) clearTimeout(id);});
  return {node,window,scripts,rendered,submissions,requests,
    setAudio(){attachment.data={blob:new Blob(['audio'],{type:'audio/wav'}),durationMs:1000};notifyVoice();},
    async enter(kind='music'){(kind==='voice'?voice:kind==='artwork'?artwork:category).onclick();node('#letterContinue').onclick();await flush();},
    async retry(){node('#letterRetryChallenge').onclick();await flush();},
    setConfig(value){currentSettings=value;},
    loadScript(){window.turnstile=turnstile;window.airLettersTurnstileReady();},
    failSubmissions(value){failSubmission=value;}
  };
}

test('production without Turnstile does not load/render a widget and accepts required nickname',async t=>{
  const c=client(t);await c.enter();
  assert.equal(c.scripts.length,0);assert.equal(c.node('#letterSubmit').disabled,false);
  c.node('#letterPublic').checked=true;c.node('#letterUseAnonymous').checked=true;c.node('#letterUseAnonymous').onchange();
  assert.equal(c.node('#letterNicknameField').hidden,false);assert.equal(c.node('#letterNickname').disabled,false);
  c.node('#letterMessage').value='匿名投稿测试';
  await c.node('#letterForm').onsubmit({preventDefault(){}});
  assert.equal(c.submissions.length,0);assert.match(c.node('#letterSubmitError').textContent,/昵称/);
  c.node('#letterNickname').value='后台可见昵称';
  await c.node('#letterForm').onsubmit({preventDefault(){}});
  assert.equal(c.submissions.length,1);assert.equal(c.submissions[0].nickname,'后台可见昵称');
  assert.equal('bookletConsent' in c.submissions[0],false);assert.equal(c.submissions[0].nameMode,'anonymous');assert.equal(c.submissions[0].turnstile,'');
});

test('invalid sitekey fails with a useful message before calling Turnstile and can recover',async t=>{
  for(const siteKey of [null,{},'',42]) {
    const c=client(t,{...enabled,siteKey});await c.enter();
    assert.equal(c.scripts.length,0);assert.equal(c.node('#letterSubmit').disabled,true);
    assert.match(c.node('#letterSubmitError').textContent,/配置无效/);
    c.setConfig(optional);await c.retry();
    assert.equal(c.node('#letterSubmit').disabled,false);assert.equal(c.node('#letterSubmitError').textContent,'');
  }
});

test('enabled verification waits for a token and restores validation after expiry or submission failure',async t=>{
  const c=client(t,enabled);await c.enter();
  assert.equal(c.node('#letterSubmit').disabled,true);assert.equal(c.scripts.length,1);
  c.loadScript();await flush();assert.equal(c.rendered.length,1);assert.equal(c.node('#letterSubmit').disabled,true);
  c.rendered[0].callback('token');assert.equal(c.node('#letterSubmit').disabled,false);
  c.rendered[0]['expired-callback']();assert.equal(c.node('#letterSubmit').disabled,true);
  c.rendered[0].callback('new-token');c.node('#letterNickname').value='测试昵称';c.node('#letterMessage').value='测试';
  c.failSubmissions(true);await c.node('#letterForm').onsubmit({preventDefault(){}});
  assert.equal(c.submissions[0].turnstile,'new-token');assert.equal(c.node('#letterSubmit').disabled,true);
});

test('an old script load cannot render a null key after verification is disabled',async t=>{
  const c=client(t,enabled);await c.enter();
  c.setConfig(optional);await c.enter();assert.equal(c.node('#letterSubmit').disabled,false);
  c.loadScript();await flush();
  assert.equal(c.rendered.length,0);assert.equal(c.node('#letterSubmit').disabled,false);
});

test('a failed Turnstile script can be retried and repeated entries render only the latest widget',async t=>{
  const c=client(t,enabled);await c.enter();
  c.scripts[0].onerror();await flush();
  assert.equal(c.node('#letterSubmit').disabled,true);assert.equal(c.node('#letterRetryChallenge').hidden,false);
  await c.retry();assert.equal(c.scripts.length,2);
  await c.enter();c.loadScript();await flush();assert.equal(c.rendered.length,1);
  c.rendered[0].callback('token');assert.equal(c.node('#letterSubmit').disabled,false);
});


test('client accepts 1000 characters and chosen region, rejects 1001 characters',async t=>{
  const c=client(t,{...optional,regions:[{value:'CN-SH',label:'上海',group:'国内省级地区'}]});await c.enter();
  c.node('#letterNickname').value='边界测试';c.node('#letterRegion').value='CN-SH';
  c.node('#letterMessage').value='字'.repeat(1001);await c.node('#letterForm').onsubmit({preventDefault(){}});
  assert.equal(c.submissions.length,0);assert.match(c.node('#letterSubmitError').textContent,/1000/);
  c.node('#letterMessage').value='🎈'.repeat(1000);c.node('#letterMessage').oninput();
  assert.equal(c.node('#letterCount').textContent,'1000/1000 字');
  await c.node('#letterForm').onsubmit({preventDefault(){}});
  assert.equal(c.submissions.length,1);assert.equal(c.submissions[0].region,'CN-SH');
});


test('artwork form makes caption optional, hides region and requires an image; text form restores requirements',async t=>{
  const c=client(t);await c.enter('artwork');
  assert.equal(c.node('#letterMessage').required,false);assert.equal(c.node('#letterRegionField').hidden,true);assert.equal(c.node('#letterPromptBox').hidden,true);
  assert.match(c.node('#letterNicknameLabel').innerHTML,/ID/);
  assert.equal(c.node('#letterMessageField').beforeNode,c.node('#letterPhotoField'));
  c.node('#letterNickname').value='artist_id';c.node('#letterMessage').value='';
  await c.node('#letterForm').onsubmit({preventDefault(){}});
  assert.equal(c.submissions.length,0);assert.match(c.node('#letterSubmitError').textContent,/上传.*图片/);
  await c.enter('music');assert.equal(c.node('#letterPhotoField').beforeNode,c.node('#letterMessageField'));assert.equal(c.node('#letterMessage').required,true);assert.equal(c.node('#letterRegionField').hidden,false);assert.equal(c.node('#letterPromptBox').hidden,false);
  await c.node('#letterForm').onsubmit({preventDefault(){}});
  assert.match(c.node('#letterSubmitError').textContent,/寄语请填写/);
});

test('compact region input resolves names/codes, clears stale values and rejects an incomplete region',async t=>{
  const c=client(t,{...optional,regions:[{value:'CN-SH',label:'上海',group:'国内省级地区'},{value:'GB',label:'英国',group:'海外国家 / 地区'},{value:'IS',label:'冰岛',group:'海外国家 / 地区'}]});await c.enter();
  assert.equal(c.node('#letterRegionDetails').hidden,true);
  c.node('#letterRegionGroup').value='domestic';c.node('#letterRegionGroup').onchange();
  assert.match(c.node('#letterRegionOptions').innerHTML,/上海/);assert.doesNotMatch(c.node('#letterRegionOptions').innerHTML,/英国/);
  c.node('#letterRegionSearch').value='上海';c.node('#letterRegionSearch').oninput();assert.equal(c.node('#letterRegion').value,'CN-SH');
  c.node('#letterRegionGroup').value='overseas';c.node('#letterRegionGroup').onchange();assert.equal(c.node('#letterRegion').value,'');
  assert.match(c.node('#letterRegionOptions').innerHTML,/英国/);assert.doesNotMatch(c.node('#letterRegionOptions').innerHTML,/冰岛/);
  c.node('#letterRegionSearch').value='冰';c.node('#letterRegionSearch').oninput();assert.match(c.node('#letterRegionOptions').innerHTML,/冰岛/);
  c.node('#letterNickname').value='地区测试';c.node('#letterMessage').value='测试内容';await c.node('#letterForm').onsubmit({preventDefault(){}});assert.equal(c.submissions.length,0);assert.match(c.node('#letterSubmitError').textContent,/完整的所在地/);
  c.node('#letterRegionSearch').value='冰岛';c.node('#letterRegionSearch').onchange();assert.equal(c.node('#letterRegion').value,'IS');
  c.node('#letterRegionSearch').value='不存在';c.node('#letterRegionSearch').oninput();assert.equal(c.node('#letterRegion').value,'');
  c.node('#letterRegionSearch').value='gb';c.node('#letterRegionSearch').oninput();assert.equal(c.node('#letterRegion').value,'GB');
  await c.node('#letterForm').onsubmit({preventDefault(){}});assert.equal(c.submissions[0].region,'GB');
  c.node('#letterRegionGroup').value='';c.node('#letterRegionGroup').onchange();assert.equal(c.node('#letterRegion').value,'');assert.equal(c.node('#letterRegionDetails').hidden,true);
});


test('signature selection rejects oversized source before decoding and switches helper text for artwork',async t=>{
  const c=client(t);await c.enter();
  assert.match(c.node('#letterPhotoLabel').innerHTML,/手写签名/);
  assert.doesNotMatch(c.node('#letterPhotoLabel').innerHTML,/照片/);
  assert.match(c.node('#letterPhotoHelp').textContent,/0.5 MB/);
  c.node('#letterPhoto').files=[new Blob([new Uint8Array(512*1024+1)],{type:'image/png'})];
  await c.node('#letterPhoto').onchange();
  assert.match(c.node('#letterPhotoStatus').textContent,/0.5 MB/);
  assert.equal(c.node('#letterPhoto').value,'');
  await c.enter('artwork');assert.match(c.node('#letterPhotoHelp').textContent,/12 MB/);
  await c.enter('music');assert.match(c.node('#letterPhotoHelp').textContent,/0.5 MB/);
});

test('voice uses the artwork-like form and submits without text/photo DB config',async t=>{
  const c=client(t,null);await c.enter('artwork');await c.enter('voice');
  assert.equal(c.node('#letterMessage').required,false);
  assert.equal(c.node('#letterPhotoField').hidden,false);assert.equal(c.node('#letterVoiceField').hidden,false);
  assert.equal(c.node('#letterMessageField').beforeNode,c.node('#letterVoiceField'));
  assert.equal(c.node('#letterRegionField').hidden,true);assert.match(c.node('#letterNicknameLabel').innerHTML,/ID/);
  c.node('#letterNickname').value='voice_id';c.node('#letterMessage').value='';
  await c.node('#letterForm').onsubmit({preventDefault(){}});
  assert.equal(c.submissions.length,0);assert.match(c.node('#letterSubmitError').textContent,/语音/);
  c.setAudio();assert.equal(c.node('#letterSubmit').disabled,false);
  await c.node('#letterForm').onsubmit({preventDefault(){}});
  assert.equal(c.submissions.length,1);assert.equal(c.submissions[0].visibility,'private');
  assert.ok(c.submissions[0].audio);assert.equal(c.submissions[0].durationMs,'1000');assert.equal('image' in c.submissions[0],false);
  const request=c.requests.find(r=>r.options.method==='POST');assert.equal(request.path,'/api/voice/messages');assert.equal(request.options.headers['X-Air-Voice'],'1');
  assert.equal(c.node('#letterSuccessHeading').textContent,'语音提交成功');assert.equal(c.node('#letterOpenReceipt').hidden,true);
  assert.equal(c.node('#letterVoiceAgain').hidden,false);
});
test('voice keeps consent and retry identity, then text form restores image and text requirements',async t=>{
  const c=client(t);await c.enter('voice');c.setAudio();
  c.node('#letterNickname').value='公开昵称';c.node('#letterPublic').checked=true;c.node('#letterUseAnonymous').checked=true;c.node('#letterUseAnonymous').onchange();
  c.failSubmissions(true);await c.node('#letterForm').onsubmit({preventDefault(){}});
  c.failSubmissions(false);await c.node('#letterForm').onsubmit({preventDefault(){}});
  assert.equal(c.submissions[0].requestKey,c.submissions[1].requestKey);
  assert.equal(c.submissions[1].nameMode,'anonymous');assert.equal(c.submissions[1].visibility,'public');
  await c.enter('music');assert.equal(c.node('#letterVoiceField').hidden,true);assert.equal(c.node('#letterPhotoField').hidden,false);assert.equal(c.node('#letterMessage').required,true);
  assert.equal(c.node('#letterRegionField').hidden,false);
});
test('public voice wall loads independently when text/image service is unavailable',async t=>{
  const c=client(t,null);await flush();c.node('#letterVoiceTab').onclick();await flush();
  assert.ok(c.requests.some(r=>r.path==='/api/voice/messages?offset=0'));
  assert.equal(c.node('#letterWallError').textContent,'');assert.match(c.node('#letterEmpty').textContent,/还没有公开语音/);
});

test('voice includes an optional signature using the same image picker and consent',async t=>{
 const c=client(t);await c.enter('voice');c.setAudio();c.node('#letterNickname').value='签名测试';
 const canvas=c.node('new-canvas');canvas.getContext=()=>({fillRect(){},drawImage(){}});canvas.toBlob=callback=>callback(new Blob(['image-bytes'],{type:'image/jpeg'}));
 c.node('#letterPhoto').files=[new Blob(['source-image'],{type:'image/png'})];await c.node('#letterPhoto').onchange();
 assert.equal(c.node('#letterPhotoPreview').hidden,false);
 await c.node('#letterForm').onsubmit({preventDefault(){}});
 assert.equal(c.submissions.length,1);assert.ok(c.submissions[0].signature);assert.ok(c.submissions[0].audio);assert.equal(c.submissions[0].visibility,'private');
 assert.equal('image' in c.submissions[0],false);assert.equal('preview' in c.submissions[0],false);
});
