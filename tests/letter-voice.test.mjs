import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
const source=await readFile(new URL('../letter-voice.js',import.meta.url),'utf8');
function fixture({getUserMedia,decode}={}){
 const nodes=new Map(),recordings=[],previews=[],events={},urls=new Set();let stopped=0,requests=0,changes=0,now=1000,tick;
 class Clock extends Date{static now(){return now;}}
 const node=id=>{if(!nodes.has(id))nodes.set(id,{dataset:{},textContent:'',value:'',hidden:false,disabled:false,pause(){},click(){},removeAttribute(key){delete this[key];}});return nodes.get(id);};
 const acquired={getTracks:()=>[{stop(){stopped++;}}]};
 class Recorder{
  static isTypeSupported(){return true;}
  constructor(){this.state='inactive';this.mimeType='audio/webm';recordings.push(this);}
  start(){this.state='recording';}
  stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['audio'])});this.onstop?.();}
 }
 const window={AirVoicePlayer:{mount(audio,durationMs){previews.push({src:audio.src,hidden:audio.hidden,durationMs});}},MediaRecorder:Recorder,AudioContext:class{async decodeAudioData(bytes){return decode?decode(bytes):{duration:1};}async close(){}},addEventListener(name,fn){events[name]=fn;}};
 const document={hidden:false,addEventListener(name,fn){events[name]=fn;}};
 const navigator={mediaDevices:{getUserMedia:()=>{requests++;return getUserMedia?getUserMedia(acquired):Promise.resolve(acquired);}}};
 runInNewContext(source,{window,document,navigator,MediaRecorder:Recorder,Blob,Date:Clock,setInterval:fn=>{tick=fn;return 1;},clearInterval(){},URL:{createObjectURL(){const url='blob:'+Math.random();urls.add(url);return url;},revokeObjectURL(url){urls.delete(url);}}});
 const controller=window.AirLetterVoice.mount({querySelector:node},()=>changes++);
 return {advance(ms){now+=ms;tick?.();},node,controller,recordings,previews,events,document,urls,get stopped(){return stopped;},get requests(){return requests;},get changes(){return changes;}};
}
test('mount never prompts for microphone; recording yields a preview and clear frees resources',async()=>{
 const c=fixture();assert.equal(c.requests,0);
 await c.node('#letterVoiceRecord').onclick();assert.equal(c.controller.busy,true);assert.equal(c.node('#letterVoiceStop').hidden,false);
 c.node('#letterVoiceStop').onclick();assert.equal(c.controller.busy,false);assert.ok(c.controller.data.blob.size>0);assert.equal(c.urls.size,1);assert.equal(c.stopped,1);
 c.controller.clear();assert.equal(c.controller.data,null);assert.equal(c.urls.size,0);assert.equal(c.node('#letterVoicePreview').hidden,true);
});
test('leaving form while permission is pending releases the late microphone without recording',async()=>{
 let resolve;const c=fixture({getUserMedia:stream=>new Promise(r=>{resolve=()=>r(stream);})});
 const pending=c.node('#letterVoiceRecord').onclick();c.controller.suspend();resolve();await pending;
 assert.equal(c.recordings.length,0);assert.equal(c.stopped,1);assert.equal(c.controller.busy,false);assert.equal(c.controller.data,null);
});
test('backgrounding cancels active recording so hidden audio cannot keep recording',async()=>{
 const c=fixture();await c.node('#letterVoiceRecord').onclick();c.document.hidden=true;c.events.visibilitychange();
 assert.equal(c.recordings[0].state,'inactive');assert.equal(c.stopped,1);assert.equal(c.controller.data,null);assert.equal(c.controller.busy,false);
});
test('file duration is checked and superseded decode cannot restore an old attachment',async()=>{
 const tooLong=fixture({decode:async()=>({duration:20.001})});tooLong.node('#letterVoiceFile').files=[new Blob(['audio'])];await tooLong.node('#letterVoiceFile').onchange();assert.equal(tooLong.controller.data,null);assert.match(tooLong.node('#letterVoiceStatus').textContent,/20 秒/);
 let resolve;const c=fixture({decode:()=>new Promise(r=>{resolve=r;})});c.node('#letterVoiceFile').files=[new Blob(['audio'])];const pending=c.node('#letterVoiceFile').onchange();await new Promise(r=>setImmediate(r));c.controller.clear();resolve({duration:2});await pending;assert.equal(c.controller.data,null);assert.equal(c.controller.busy,false);assert.equal(c.urls.size,0);
});
test('oversized file is rejected before decoding',async()=>{
 let decodes=0;const c=fixture({decode:async()=>{decodes++;return {duration:1};}});c.node('#letterVoiceFile').files=[new Blob([new Uint8Array(5*1024*1024+1)])];await c.node('#letterVoiceFile').onchange();assert.equal(decodes,0);assert.match(c.node('#letterVoiceStatus').textContent,/5 MB/);
});

test('recording stops automatically at 20 seconds and releases microphone',async()=>{
 const c=fixture();await c.node('#letterVoiceRecord').onclick();c.advance(19999);assert.equal(c.controller.busy,true);c.advance(1);
 assert.equal(c.controller.busy,false);assert.equal(c.controller.data.durationMs,20000);assert.equal(c.stopped,1);assert.equal(c.node('#letterVoiceTimer').textContent,'00:20 / 00:20');
});
test('exactly 20 second upload is accepted',async()=>{
 const c=fixture({decode:async()=>({duration:20})});c.node('#letterVoiceFile').files=[new Blob(['audio'])];await c.node('#letterVoiceFile').onchange();assert.equal(c.controller.data.durationMs,20000);
});

test('recorded and uploaded previews use known duration and clear hides the shared player',async()=>{
 const c=fixture();await c.node('#letterVoiceRecord').onclick();c.advance(8000);c.node('#letterVoiceStop').onclick();
 assert.equal(c.previews.at(-1).durationMs,8000);assert.equal(c.previews.at(-1).hidden,false);
 c.controller.clear();assert.equal(c.previews.at(-1).hidden,true);assert.equal(c.previews.at(-1).durationMs,0);
 c.node('#letterVoiceFile').files=[new Blob(['audio'])];await c.node('#letterVoiceFile').onchange();
 assert.equal(c.previews.at(-1).durationMs,1000);assert.equal(c.previews.at(-1).hidden,false);
});
