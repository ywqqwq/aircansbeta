import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
const source=await readFile(new URL('../letter-voice.js',import.meta.url),'utf8');
function fixture({getUserMedia,decode,audioSession,supportedTypes}={}){
 const nodes=new Map(),recordings=[],previews=[],events={},urls=new Set();let stopped=0,requests=0,changes=0,now=1000,tick,loads=0;
 class Clock extends Date{static now(){return now;}}
 const node=id=>{if(!nodes.has(id))nodes.set(id,{dataset:{},textContent:'',value:'',hidden:false,disabled:false,pause(){},load(){loads++;},click(){},removeAttribute(key){delete this[key];}});return nodes.get(id);};
 const acquired={getTracks:()=>[{stop(){stopped++;}}]};
 class Recorder{
  static isTypeSupported(type){return !supportedTypes||supportedTypes.includes(type);}
  constructor(stream,options){this.state='inactive';this.mimeType=options.mimeType||'audio/webm';recordings.push(this);}
  start(){this.state='recording';}
  stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['audio'])});this.onstop?.();}
 }
 const window={AirVoicePlayer:{mount(audio,durationMs){previews.push({src:audio.src,hidden:audio.hidden,durationMs});}},MediaRecorder:Recorder,AudioContext:class{async decodeAudioData(bytes){return decode?decode(bytes):{duration:1};}async close(){}},addEventListener(name,fn){events[name]=fn;}};
 const document={hidden:false,addEventListener(name,fn){events[name]=fn;}};
 const navigator={audioSession,mediaDevices:{getUserMedia:()=>{requests++;return getUserMedia?getUserMedia(acquired):Promise.resolve(acquired);}}};
 runInNewContext(source,{window,document,navigator,MediaRecorder:Recorder,Blob,Date:Clock,setInterval:fn=>{tick=fn;return 1;},clearInterval(){},URL:{createObjectURL(){const url='blob:'+Math.random();urls.add(url);return url;},revokeObjectURL(url){urls.delete(url);}}});
 const controller=window.AirLetterVoice.mount({querySelector:node},()=>changes++);
 return {advance(ms){now+=ms;tick?.();},node,controller,recordings,previews,events,document,urls,get loads(){return loads;},get stopped(){return stopped;},get requests(){return requests;},get changes(){return changes;}};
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
test('recording stops automatically at 20 seconds and releases microphone',async()=>{
 const c=fixture();await c.node('#letterVoiceRecord').onclick();c.advance(19999);assert.equal(c.controller.busy,true);c.advance(1);
 assert.equal(c.controller.busy,false);assert.equal(c.controller.data.durationMs,20000);assert.equal(c.stopped,1);assert.equal(c.node('#letterVoiceTimer').textContent,'00:20 / 00:20');
});
test('re-recording replaces the old preview and revokes its object URL',async()=>{
 const c=fixture();await c.node('#letterVoiceRecord').onclick();c.advance(8000);c.node('#letterVoiceStop').onclick();
 const old=c.controller.data;assert.equal(c.previews.at(-1).durationMs,8000);assert.equal(c.node('#letterVoiceRecordLabel').textContent,'重新录音');
 await c.node('#letterVoiceRecord').onclick();assert.equal(c.controller.data,null);assert.equal(c.urls.size,0);assert.equal(c.previews.at(-1).hidden,true);
 c.advance(3000);c.node('#letterVoiceStop').onclick();assert.notEqual(c.controller.data,old);assert.equal(c.controller.data.durationMs,3000);assert.equal(c.urls.size,1);
});
test('recording over 1 MiB is stopped and cannot be submitted',async()=>{
 const c=fixture();await c.node('#letterVoiceRecord').onclick();c.recordings[0].ondataavailable({data:new Blob([new Uint8Array(1024*1024+1)])});
 assert.equal(c.controller.busy,false);assert.equal(c.controller.data,null);assert.equal(c.stopped,1);assert.match(c.node('#letterVoiceStatus').textContent,/1 MB/);
});

test('recording switches to capture, releases the mic before playback, and primes only the local preview',async()=>{
 const types=[];let c;const session={set type(value){if(value==='playback')assert.equal(c.stopped,1);types.push(value);}};
 c=fixture({audioSession:session});await c.node('#letterVoiceRecord').onclick();assert.equal(types.at(-1),'play-and-record');
 c.advance(3000);c.node('#letterVoiceStop').onclick();assert.equal(types.at(-1),'playback');assert.match(c.controller.data.blob.type,/^audio\/mp4/);assert.equal(c.loads,1);assert.equal(c.node('#letterVoicePreview').preload,'auto');
 c.controller.clear();assert.equal(types.at(-1),'auto');
 await c.node('#letterVoiceRecord').onclick();assert.equal(types.at(-1),'play-and-record');c.controller.suspend();assert.equal(types.at(-1),'auto');
});
test('permission failure restores audio session and browsers without MP4 keep WebM fallback',async()=>{
 const types=[];const c=fixture({audioSession:{set type(value){types.push(value);}},getUserMedia:async()=>{throw Object.assign(Error(),{name:'NotAllowedError'});}});
 await c.node('#letterVoiceRecord').onclick();assert.equal(types.at(-1),'auto');assert.equal(c.controller.data,null);assert.equal(c.loads,0);
 const fallback=fixture({supportedTypes:['audio/webm;codecs=opus']});await fallback.node('#letterVoiceRecord').onclick();fallback.node('#letterVoiceStop').onclick();assert.match(fallback.controller.data.blob.type,/^audio\/webm/);
});
test('unsupported or throwing audio-session APIs do not prevent recording',async()=>{
 const c=fixture({audioSession:{set type(value){throw Error('unavailable');}}});await c.node('#letterVoiceRecord').onclick();c.node('#letterVoiceStop').onclick();assert.ok(c.controller.data);assert.equal(c.stopped,1);
});
